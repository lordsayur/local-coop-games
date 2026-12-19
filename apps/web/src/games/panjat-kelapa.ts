import { feedback, type Zones } from "../controls";
import type { Link } from "../net";
import type { Cleanup, Game } from "./index";
import { lazyHost } from "./lazy";
import { LIMBS, NAMES, clamp, isHand, isLeft, type Limb } from "./panjat-map";

// The three.js palms live in panjat-host.ts and load only on the big screen, so phones never download them.
const tree = lazyHost(() => import("./panjat-host").then((m) => m.tree));

/** A full drag, in deck heights: a thumb moved this far moves the limb as far as it reaches, in every layout. */
export const DRAG = 0.35;

/** What the host tells a phone besides `Feedback`: the limbs it drives (none: it cheers). */
export interface Role {
  limbs?: Limb[];
}

type Wire = Partial<Record<Limb, { x: number; y: number } | false>>;

/**
 * The limb pads. Press: that limb lets go of the tree; drag: where it reaches; lift: it grabs there. The host says
 * which limbs are yours (`{ limbs }`, again every few seconds, so a reloaded phone recovers):
 *   one limb   → one big pad on its side
 *   two limbs  → a pad each side (both hands, or both feet)
 *   four limbs → each side a hand pad, a "both" seam (hand and foot at once: two thumbs on the seams jump) and a foot pad
 *   none       → a word to cheer the climber on
 * Sends `{ [limb]: { x, y } | false }` for your limbs: the drag (-1..1, y down) while pressed, `false` when not. A press
 * goes at once (the host times it: a jump needs everyone together); a lift sends the final drag, then `false`.
 */
const limbPads = (zones: Zones, link: Link): Cleanup => {
  const btns = new Map<string, HTMLElement>(); // limb -> its own pad, for `flash`
  const [apply, quiet] = feedback(zones, btns);
  let mine: Limb[] | null = null;
  let made: HTMLElement[] = [];
  let state: Wire = {};
  let dirty = false;
  const flush = () => ((dirty = false), link.send({ ...state }));

  const pad = (limbs: Limb[], text: string, cls: string) => {
    const b = document.createElement("button");
    b.className = `limb ${cls}`;
    b.dataset.limbs = limbs.join(" ");
    b.setAttribute("aria-label", text);
    const label = document.createElement("span");
    label.textContent = text;
    b.append(label);
    let pid: number | null = null;
    let held: Limb[] = [];
    let x0 = 0;
    let y0 = 0;
    const drag = (e: PointerEvent) => {
      const k = DRAG * (zones.mid.parentElement?.clientHeight || innerHeight);
      const d = { x: clamp((e.clientX - x0) / k, -1, 1), y: clamp((e.clientY - y0) / k, -1, 1) };
      for (const l of held) state[l] = d;
      label.style.translate = `${d.x * 18}px ${d.y * 18}px`;
      dirty = true;
    };
    b.addEventListener("pointerdown", (e) => {
      if (pid !== null) return;
      held = limbs.filter((l) => state[l] === false); // a limb another pad holds stays with that pad
      if (!held.length) return;
      pid = e.pointerId;
      b.setPointerCapture(pid);
      x0 = e.clientX;
      y0 = e.clientY;
      for (const l of held) state[l] = { x: 0, y: 0 };
      b.classList.add("down");
      flush();
    });
    b.addEventListener("pointermove", (e) => {
      if (e.pointerId === pid) drag(e);
    });
    const lift = (e: PointerEvent) => {
      if (e.pointerId !== pid) return;
      if (e.type === "pointerup") drag(e);
      flush(); // where the thumb ended...
      for (const l of held) state[l] = false;
      flush(); // ...then let go
      pid = null;
      held = [];
      label.style.translate = "";
      b.classList.remove("down");
    };
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"] as const) b.addEventListener(ev, lift);
    b.addEventListener("contextmenu", (e) => e.preventDefault()); // no long-press menu mid-climb
    return b;
  };

  const build = (limbs: Limb[]) => {
    made.forEach((el) => el.remove());
    made = [];
    btns.clear();
    mine = limbs;
    state = Object.fromEntries(limbs.map((l) => [l, false]));
    const put = (zone: HTMLElement, el: HTMLElement) => (zone.append(el), made.push(el), el);
    if (!limbs.length) {
      const p = document.createElement("p");
      p.className = "hint";
      p.textContent = "Every limb is taken: cheer them on!";
      put(zones.right, p);
    } else if (limbs.length === 4)
      for (const [zone, hand, foot] of [[zones.left, "lh", "lf"], [zones.right, "rh", "rf"]] as const) {
        btns.set(hand, put(zone, pad([hand], NAMES[hand], "small")));
        put(zone, pad([hand, foot], "both", "seam"));
        btns.set(foot, put(zone, pad([foot], NAMES[foot], "small foot")));
      }
    else for (const l of limbs) btns.set(l, put(isLeft(l) ? zones.left : zones.right, pad([l], NAMES[l], isHand(l) ? "" : "foot")));
    flush();
  };

  link.onData = (raw) => {
    const r = raw as Role | null;
    if (r && typeof r === "object" && Array.isArray(r.limbs)) {
      const next = LIMBS.filter((l) => r.limbs!.includes(l)); // host data: only known limbs, in a fixed order
      if (next.join() !== mine?.join()) build(next);
    }
    apply(raw);
  };
  const timer = setInterval(() => dirty && flush(), 33); // drags at ~30 Hz

  return () => {
    link.onData = () => {};
    quiet();
    clearInterval(timer);
    made.forEach((el) => el.remove());
  };
};

export const panjatKelapa: Game = {
  id: "panjat-kelapa",
  title: "Panjat Kelapa",
  blurb: "Climb a coconut palm together: every phone is a hand or a foot. Press to let go, drag to reach, lift to grab, and never let two go at once. Weave past the ants, find the notches in the moss, and jump the zinc rat guard all at once. One climber for up to four, or race two teams side by side.",
  modes: [
    { id: "together", label: "One climber" },
    { id: "race", label: "Race" },
  ],
  lobby: { host: (root, room, opts) => tree(root, room, opts), controller: limbPads },
  play: { host: tree, controller: limbPads },
};
