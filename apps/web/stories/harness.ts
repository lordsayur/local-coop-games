import type { Cleanup, Game, Result } from "../src/games";
import { newSession, Room, type Link, type Player } from "../src/net";
import "./harness.css";

/** One simulated phone: the game's real controller on screen, plus a driver that uses it like a thumb would. */
export interface Pad {
  player: Player;
  el: HTMLElement;
  /** Push the i-th stick (left to right) to x,y in -1..1 (y down); stays held until `rest`. */
  stick(i: number, x: number, y: number): void;
  rest(i: number): void;
  down(label: string): void;
  up(label: string): void;
  /** Press and release a button by its declared label (what the game named it, even while it shows another word). */
  tap(label: string, ms?: number): Promise<void>;
  /**
   * Put a finger on a limb pad (`data-limbs`, e.g. "lh", or a seam "lh lf") at its centre, or move the one already
   * there, to dx,dy deck heights from where it went down (y down). Each pad is its own finger. Held until `letgo`.
   */
  limb(limbs: string, dx: number, dy: number): void;
  /** Lift the finger from a limb pad, where it is now. */
  letgo(limbs: string): void;
}
export interface Scene {
  el: HTMLElement;
  room: Room;
  pads: Pad[];
  /** Set once the game calls `finish`. */
  results?: Result[];
  title?: string;
}
export interface SceneOptions {
  players: number;
  mode?: string;
  /** "play" starts a round right away (no 5 s countdown); "lobby" shows the pre-game arena. */
  phase?: "lobby" | "play";
}

// ponytail: a scripted pointer has no real pointer id to capture, which the browser rejects;
// a real mouse still captures. Test and story pages only.
const capture = Element.prototype.setPointerCapture;
Element.prototype.setPointerCapture = function (id) {
  try {
    capture.call(this, id);
  } catch {
    /* scripted pointer */
  }
};

const ptr = (el: Element, type: string, x: number, y: number, id = 100) =>
  el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: "touch", isPrimary: id === 100, clientX: x, clientY: y, bubbles: true }));

let stop: Cleanup | undefined;
/** Stop the current scene's game loop and controllers. Wired to Storybook's `beforeEach` in preview.ts. */
export const teardown = () => (stop?.(), (stop = undefined));
/** For stories that are not a game scene (the kit): stop this when the story goes away. */
export const own = (c: Cleanup) => (teardown(), (stop = c));
/** The scene a story rendered into `canvasElement`. */
export const sceneOf = (canvas: HTMLElement) => (canvas.querySelector(".sb-scene") as (HTMLElement & { scene: Scene }) | null)!.scene;

/**
 * The story wrapper for any game: the real big-screen view fed by a real `Room` (no network: seats are
 * test players), and one phone per player running the game's real controller. Their input takes the same
 * path as a phone's: controller -> link.send -> room.onInput -> game. Click a phone to give it the
 * keyboard (WASD); drag its stick and buttons with the mouse.
 */
export function scene(game: Game, o: SceneOptions): Scene {
  teardown();
  const key = `story:${game.id}`;
  newSession(key); // never restore a saved room: a story starts the same every time
  const room = new Room(key);
  const play = (o.phase ?? "play") === "play";
  room.phase = play ? "playing" : "lobby";
  const opts = { mode: o.mode ?? game.modes?.[0]?.id ?? "" };

  const el = document.createElement("div");
  el.className = "sb-scene";
  el.innerHTML = `<div class="host sb-host" data-phase="${room.phase}"><div class="topbar sb-bar"><span class="slot"></span></div><div class="stage"></div></div><div class="sb-pads"></div>`;
  const stage = el.querySelector<HTMLElement>(".stage")!;
  const padsBox = el.querySelector<HTMLElement>(".sb-pads")!;
  const s: Scene = { el, room, pads: [] };
  Object.assign(el, { scene: s });

  const cleanups: Cleanup[] = [];
  const links = new Map<string, Link>();
  room.send = (p, d) => links.get(p.id)?.onData(d); // what the game tells a phone reaches its pad (seats here have no connection)
  const controller = (play ? game.play : (game.lobby ?? game.play)).controller;
  for (let i = 0; i < o.players; i++) {
    const p = room.addBot();
    p.inRound = play;
    const link: Link = {
      send: (d) => room.onInput(p, d), // read at call time: the game replaces onInput
      onState: () => {},
      setName: () => {},
      setReady: () => {},
      onData: () => {},
      onStatus: () => {},
      wake: () => {},
      suspend: () => {},
      close: () => {},
    };
    links.set(p.id, link);
    const phone = document.createElement("section");
    phone.className = "play sb-phone";
    phone.dataset.keys = "";
    phone.innerHTML = `<header style="background:${p.color};color:#111"><b></b><small>click for WASD</small></header><div class="deck"><div class="zone left"></div><div class="zone mid"></div><div class="zone right"></div></div>`;
    phone.querySelector("b")!.textContent = p.name; // names are untrusted everywhere else; keep the habit
    const zones = { left: phone.querySelector<HTMLElement>(".left")!, mid: phone.querySelector<HTMLElement>(".mid")!, right: phone.querySelector<HTMLElement>(".right")! };
    phone.addEventListener("pointerdown", () => {
      padsBox.querySelectorAll(".active").forEach((e) => e.classList.remove("active"));
      phone.classList.add("active");
    });
    padsBox.append(phone);
    cleanups.push(controller(zones, link, { t: "welcome", game: game.id, index: p.index, color: p.color }));

    const sticks = () => [...phone.querySelectorAll<HTMLElement>(".stick")];
    const button = (label: string) => phone.querySelector<HTMLElement>(`.pad-btn[data-label="${label}"]`)!; // the declared label: a game may rename it on screen
    const at = (b: HTMLElement, x: number, y: number): [number, number] => {
      const r = b.getBoundingClientRect();
      return [r.left + r.width / 2 + (x * r.width) / 2, r.top + r.height / 2 + (y * r.height) / 2];
    };
    const held = new Set<Element>();
    const limbPad = (limbs: string) => phone.querySelector<HTMLElement>(`.limb[data-limbs="${limbs}"]`)!;
    const fingers = new Map<Element, { id: number; from: [number, number]; at: [number, number] }>(); // a finger per limb pad
    const pad: Pad = {
      player: p,
      el: phone,
      stick(i, x, y) {
        const b = sticks()[i];
        ptr(b, held.has(b) ? "pointermove" : "pointerdown", ...at(b, x, y));
        held.add(b);
      },
      rest(i) {
        const b = sticks()[i];
        ptr(b, "pointerup", ...at(b, 0, 0));
        held.delete(b);
      },
      down: (label) => ptr(button(label), "pointerdown", 0, 0),
      up: (label) => ptr(button(label), "pointerup", 0, 0),
      async tap(label, ms = 80) {
        pad.down(label);
        await new Promise((r) => setTimeout(r, ms));
        pad.up(label);
      },
      limb(limbs, dx, dy) {
        const b = limbPad(limbs);
        let f = fingers.get(b);
        if (!f) {
          const from = at(b, 0, 0);
          f = { id: 101 + [...phone.querySelectorAll(".limb")].indexOf(b), from, at: from };
          fingers.set(b, f);
          ptr(b, "pointerdown", ...from, f.id);
        }
        const h = phone.querySelector<HTMLElement>(".deck")!.clientHeight;
        f.at = [f.from[0] + dx * h, f.from[1] + dy * h];
        ptr(b, "pointermove", ...f.at, f.id);
      },
      letgo(limbs) {
        const b = limbPad(limbs);
        const f = fingers.get(b);
        if (!f) return;
        fingers.delete(b);
        ptr(b, "pointerup", ...f.at, f.id);
      },
    };
    s.pads.push(pad);
  }
  padsBox.firstElementChild?.classList.add("active");

  // The game's view builds once its element is on the page (it measures its stage).
  const finish = (results: Result[], title?: string) => {
    s.results = results;
    s.title = title;
    const box = document.createElement("div");
    box.className = "sb-results";
    box.innerHTML = "<h2></h2><ol></ol>";
    box.querySelector("h2")!.textContent = title ?? "Round over";
    for (const r of results) {
      const li = document.createElement("li");
      li.textContent = `${room.players.get(r.id)?.name ?? "?"}: ${r.detail}${r.winner ? " (winner)" : ""}`;
      box.querySelector("ol")!.append(li);
    }
    el.querySelector(".sb-host")!.append(box);
  };
  const timer = setTimeout(() => {
    const off = play ? game.play.host(stage, room, finish, opts) : game.lobby?.host(stage, room, opts);
    if (off) cleanups.push(off);
  }, 0);
  stop = () => {
    clearTimeout(timer);
    cleanups.forEach((c) => c());
    room.close();
    newSession(key);
  };
  return s;
}
