import type { Cleanup } from "./games";
import type { Link } from "./net";

/** The three areas of a landscape phone. The shell fills `mid` with the name/Ready panel while players gather. */
export interface Zones {
  left: HTMLElement;
  mid: HTMLElement;
  right: HTMLElement;
}

export interface ButtonDef {
  id: string;
  label: string;
}

/**
 * What the host receives as `onInput` data: one entry per control, by id. A stick is
 * `{ x, y }` (-1..1, y down), a button is `true` while held. `null` = the phone dropped.
 */
export type InputState = Record<string, { x: number; y: number } | boolean>;

/**
 * What a game may tell one phone (`room.send(player, feedback)`), every part optional: `label` renames buttons by id
 * (Pounce → Throw), `flash` blinks a button, `note` shows a word for a moment ("Tackled!"), `tint` washes the pad in a
 * colour (your team), `buzz` vibrates for that many ms (Android only: iPhones have no vibration, the flash is the cue).
 */
export interface Feedback {
  label?: Record<string, string>;
  flash?: string;
  note?: string;
  tint?: string;
  buzz?: number;
}

/**
 * Shows what the host tells this phone (`Feedback`) on the deck: puts a note in `zones.mid` and returns `[apply, stop]`.
 * `apply(raw)` shows one message (host data: still only ever text and a checked colour; `btns` are the controls a label or
 * flash can name), `stop` removes the note and the tint. For `controls()` and for a game's own controller.
 */
export function feedback(zones: Zones, btns: ReadonlyMap<string, HTMLElement>): [apply: (raw: unknown) => void, stop: Cleanup] {
  const deck = zones.mid.parentElement;
  const note = document.createElement("b");
  note.className = "pad-note";
  note.setAttribute("role", "status");
  zones.mid.append(note);
  const apply = (raw: unknown) => {
    const f = raw as Feedback | null;
    if (!f || typeof f !== "object") return;
    if (f.label && typeof f.label === "object")
      for (const [id, text] of Object.entries(f.label)) {
        const b = btns.get(id);
        if (b && typeof text === "string" && b.textContent !== text) (b.textContent = text.slice(0, 12)), b.setAttribute("aria-label", text.slice(0, 12));
      }
    const fb = typeof f.flash === "string" ? btns.get(f.flash) : undefined;
    if (fb) fb.classList.remove("flash"), void fb.offsetWidth, fb.classList.add("flash"); // restart the blink
    if (typeof f.note === "string") (note.textContent = f.note.slice(0, 24)), note.classList.remove("show"), void note.offsetWidth, note.classList.add("show");
    if (typeof f.tint === "string" && /^#[0-9a-f]{6}$/i.test(f.tint)) deck?.style.setProperty("--tint", f.tint);
    if (typeof f.buzz === "number" && f.buzz > 0) navigator.vibrate?.(Math.min(400, f.buzz));
  };
  return [apply, () => (deck?.style.removeProperty("--tint"), note.remove())];
}

/**
 * A finger movement on the screen as the controller sees it: a portrait phone draws the controller
 * turned a quarter (style.css), so "right" on the pad is "down" on the glass.
 */
export function unturn(el: HTMLElement, dx: number, dy: number): { x: number; y: number } {
  const play = el.closest(".play");
  const turned = !!play && new DOMMatrix(getComputedStyle(play).transform).b > 0.5;
  return turned ? { x: dy, y: -dx } : { x: dx, y: dy };
}

/**
 * A controller of sticks and buttons. Where things go is decided here, not per game, so every
 * game feels the same under the thumbs:
 *   one stick               → left
 *   one stick + buttons     → stick left, buttons right
 *   two sticks              → one each side
 *   two sticks + buttons    → one each side, buttons in the middle
 *   buttons only            → right
 * Convention for every game: the first stick is movement (left thumb), the second is aiming (right
 * thumb), so list `sticks: ["move", "aim"]` in that order. The first stick also answers to WASD / arrow keys, for testing on a desktop.
 */
export function controls({ sticks = [], buttons = [] }: { sticks?: [] | [string] | [string, string]; buttons?: ButtonDef[] }) {
  return (zones: Zones, link: Link): Cleanup => {
    const state: InputState = {};
    const made: HTMLElement[] = [];
    const cleanups: Cleanup[] = [];
    let dirty = true; // the first tick sends everything at rest
    const flush = () => {
      dirty = false;
      link.send({ ...state });
    };
    const put = (zone: HTMLElement, el: HTMLElement) => (zone.append(el), made.push(el));
    const btns = new Map<string, HTMLButtonElement>();
    // the phone was locked or another app opened mid-press: the lift may never be reported
    const letGo: (() => void)[] = [];
    const hidden = () => document.hidden && letGo.forEach((f) => f());
    document.addEventListener("visibilitychange", hidden);
    cleanups.push(() => document.removeEventListener("visibilitychange", hidden));

    const stick = (id: string, keyboard: boolean) => {
      const base = document.createElement("div");
      base.className = "stick";
      const knob = document.createElement("div");
      knob.className = "knob";
      base.append(knob);
      state[id] = { x: 0, y: 0 };
      const set = (x: number, y: number) => {
        state[id] = { x, y };
        dirty = true;
        const travel = base.getBoundingClientRect().width * 0.2;
        knob.style.transform = `translate(${x * travel}px, ${y * travel}px)`;
      };

      let pid: number | null = null;
      const move = (e: PointerEvent) => {
        const r = base.getBoundingClientRect();
        const d = unturn(base, (e.clientX - (r.left + r.width / 2)) / (r.width / 2), (e.clientY - (r.top + r.height / 2)) / (r.height / 2));
        const len = Math.hypot(d.x, d.y) || 1;
        const k = Math.min(1, len) / len;
        set(d.x * k, d.y * k);
      };
      base.addEventListener("pointerdown", (e) => {
        if (pid !== null) return; // a second finger or palm does not take the stick from the thumb
        pid = e.pointerId;
        base.setPointerCapture(pid);
        move(e);
      });
      base.addEventListener("pointermove", (e) => {
        if (e.pointerId === pid) move(e);
      });
      const release = (e: PointerEvent) => {
        if (e.pointerId !== pid) return;
        pid = null;
        set(0, 0);
      };
      for (const ev of ["pointerup", "pointercancel", "lostpointercapture"] as const) base.addEventListener(ev, release);
      letGo.push(() => ((pid = null), set(0, 0)));

      if (keyboard) {
        const keys = new Set<string>();
        const fromKeys = () => {
          const x = +(keys.has("arrowright") || keys.has("d")) - +(keys.has("arrowleft") || keys.has("a"));
          const y = +(keys.has("arrowdown") || keys.has("s")) - +(keys.has("arrowup") || keys.has("w"));
          const len = Math.hypot(x, y) || 1;
          set(x / len, y / len);
        };
        const key = (down: boolean) => (e: KeyboardEvent) => {
          if ((e.target as HTMLElement).tagName === "INPUT") return; // typing a name is not driving
          // Storybook shows many pads on one page: only the active one hears the keyboard (a phone has no [data-keys])
          if (down && base.closest("[data-keys]") && !base.closest(".active")) return;
          down ? keys.add(e.key.toLowerCase()) : keys.delete(e.key.toLowerCase());
          fromKeys();
        };
        const kd = key(true);
        const ku = key(false);
        addEventListener("keydown", kd);
        addEventListener("keyup", ku);
        cleanups.push(() => (removeEventListener("keydown", kd), removeEventListener("keyup", ku)));
      }
      return base;
    };

    const cluster = () => {
      const box = document.createElement("div");
      box.className = `buttons n${buttons.length}`;
      for (const def of buttons) {
        const b = document.createElement("button");
        b.className = "pad-btn";
        b.textContent = def.label;
        b.setAttribute("aria-label", def.label);
        b.dataset.label = def.label; // the declared name stays put when the game relabels it (tests find it by this)
        btns.set(def.id, b);
        state[def.id] = false;
        const set = (down: boolean) => {
          state[def.id] = down;
          b.classList.toggle("down", down);
          flush(); // now, not at the next tick: a quick tap must not be lost between two ticks
        };
        b.addEventListener("pointerdown", (e) => (b.setPointerCapture(e.pointerId), set(true)));
        for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(ev, () => set(false));
        b.addEventListener("contextmenu", (e) => e.preventDefault()); // no long-press menu mid-game
        letGo.push(() => state[def.id] && set(false));
        box.append(b);
      }
      return box;
    };

    if (sticks.length === 2) {
      put(zones.left, stick(sticks[0], true));
      put(zones.right, stick(sticks[1], false));
      if (buttons.length) put(zones.mid, cluster());
    } else if (sticks.length === 1) {
      put(zones.left, stick(sticks[0], true));
      if (buttons.length) put(zones.right, cluster());
    } else if (buttons.length) put(zones.right, cluster());

    const [apply, quiet] = feedback(zones, btns);
    link.onData = apply;

    // ~30 Hz, only when something changed; releasing always sends the neutral state. What is held is
    // repeated twice a second: a new round or a reconnect made the host forget it.
    let quietTicks = 0;
    const held = () => Object.values(state).some((v) => (typeof v === "object" ? v.x || v.y : v));
    const timer = setInterval(() => {
      if (!dirty && !(++quietTicks >= 15 && held())) return;
      quietTicks = 0;
      flush();
    }, 33);

    return () => {
      link.onData = () => {};
      quiet();
      clearInterval(timer);
      cleanups.forEach((c) => c());
      made.forEach((el) => el.remove());
    };
  };
}
