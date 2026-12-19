/**
 * Panjat Kelapa rules and the tree as data (no three.js, no imports, so `e2e/panjat-map.mjs` runs it in plain Node).
 * Trunk space: x across the face the camera sees (m, 0 = middle, + = screen right), y up the trunk (m, 0 = ground).
 * A climber is four anchors, where each limb holds. Pressing a limb's pad frees it: it holds nothing until the pad is
 * let go, then it grabs where the drag put it, or snaps back to its old hold if that spot gives no grip. The pelvis
 * follows the anchors, so the body only moves when a limb grabs. Two or more free limbs drain the balance; at zero the
 * climber slides down to a rope ring. All four pressed together (within CROUCH s) is a crouch: everyone swipes up and
 * lets go, and the climber jumps, higher the tighter the presses were.
 */
export type Limb = "lh" | "rh" | "lf" | "rf";
export const LIMBS: readonly Limb[] = ["lh", "rh", "lf", "rf"];
export const NAMES: Record<Limb, string> = { lh: "Left hand", rh: "Right hand", lf: "Left foot", rf: "Right foot" };
export const isHand = (l: Limb) => l[1] === "h";
export const isLeft = (l: Limb) => l[0] === "l";

export interface Pt {
  x: number;
  y: number;
}
export type Pose = Record<Limb, Pt>;
export interface Rect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export const TREE = 12; // the trunk ends here, under the crown
export const TOP = 11.6; // a hand this high grabs a coconut: the climb is won
export const RINGS = [0, 3, 6, 9]; // rope rings: a fall ends on one
export const ROUND = 180; // seconds
/** Rest offsets: how far above (hands) or below (feet) the pelvis a relaxed limb holds. */
export const OFF: Record<Limb, number> = { lh: 1.25, rh: 1.25, lf: -0.7, rf: -0.7 };
export const X = 0.35; // half the width of the face a limb can reach
/** How far a full drag (a unit stick) moves a limb: across, and up. */
export const DRAG_X = 0.35;
export const DRAG_Y = 1.2;
export const SNAP = 0.12; // a grab this close (in height) to a hold takes the hold
export const SLIP = 0.15; // balance lost when a limb snaps back from no grip
export const STING = 0.2; // ... from an ant nest, and that limb cannot let go again for STUN s
export const STUN = 1.2;
export const CROUCH = 0.3; // all four pressed within this many seconds = a crouch
export const CROUCH_MAX = 1; // a crouch held longer than this falls
export const JUMP_MAX = 1.6; // m, at perfect sync and full swipes
export const MIN_LAND = 0.3; // a jump that cannot land at least this high falls
export const FIZZLE = 0.3; // balance lost by a crouch before every limb has moved since the last jump
export const JUMP_TIME = 0.5; // s in the air (the host draws the arc; no input meanwhile)
export const MOVED = 0.1; // a grab this far from the old hold counts as a move (re-arms the jump)

/** Weaver-ant (kerengga) nests: a limb put here is stung. Half the face each, alternating sides: a slalom.
 *  The first 3 m (to the first rope ring) are clean bark: a warm-up for the pads before anything bites. */
export const WARMUP = 3;
export const ANTS: Rect[] = [
  { x0: 0, x1: X, y0: 8.0, y1: 8.5 },
  { x0: -X, x1: 0, y0: 8.55, y1: 8.9 },
  { x0: 0, x1: X, y0: 10.4, y1: 10.8 },
  { x0: -X, x1: 0, y0: 10.9, y1: 11.3 },
];
/** Wet moss: it holds only on the notches carved through it (RUNGS, ±RUNG). */
export const MOSS = [
  { y0: 3.4, y1: 5.4 },
  { y0: 9.4, y1: 10.3 },
];
export const RUNGS = [3.6, 4.1, 4.6, 5.1, 9.6, 10.1];
export const RUNG = 0.05;
/** The zinc rat guard (a real kampong trick against rats): feet slide off it, hands can hug it. Feet cannot reach past it, so the team has to jump. */
export const BAND = { y0: 6.3, y1: 7.7 };

export type Surface = "grip" | "slip" | "sting";
const EPS = 1e-9;
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** What a limb finds at (x, y): a hold, nothing to hold (it snaps back), or ants. */
export function surface(l: Limb, x: number, y: number): Surface {
  if (ANTS.some((a) => x >= a.x0 - EPS && x <= a.x1 + EPS && y >= a.y0 - EPS && y <= a.y1 + EPS)) return "sting";
  // edges hold (EPS: a height summed from steps can land a hair inside a band)
  if (MOSS.some((m) => y > m.y0 + EPS && y < m.y1 - EPS) && !RUNGS.some((r) => Math.abs(y - r) <= RUNG + EPS)) return "slip";
  if (!isHand(l) && y > BAND.y0 + EPS && y < BAND.y1 - EPS) return "slip";
  return "grip";
}

/** The pelvis height: the mean of the anchors less their rest offsets. */
export const pelvis = (at: Pose) => LIMBS.reduce((s, l) => s + at[l].y - OFF[l], 0) / 4;
/** How high the climber is: the higher hand (the HUD and the results show this). */
export const height = (at: Pose) => Math.max(at.lh.y, at.rh.y);

/** Where limb `l` may grab, from the pelvis now. Limbs stretch to reach (no rule keeps held limbs in reach: it deadlocks). */
export function reach(at: Pose, l: Limb): Rect {
  const p = pelvis(at);
  const [y0, y1] = isHand(l) ? [p + 0.4, Math.min(TREE, p + 1.55)] : [Math.max(0, p - 0.85), Math.max(0, p - 0.15)];
  const [x0, x1] = isLeft(l) ? [-X, 0.25] : [-0.25, X];
  return { x0, x1, y0, y1 };
}

/** The nearest height within `r` of y (and inside lo..hi) where limb `l` holds at x, or null. */
export function snap(l: Limb, x: number, y: number, r = SNAP, lo = -Infinity, hi = Infinity): number | null {
  for (let k = 0; k <= Math.round(r * 100); k++)
    for (const s of k ? [1, -1] : [1]) {
      const v = y + (s * k) / 100;
      if (v >= lo - EPS && v <= hi + EPS && surface(l, x, v) === "grip") return v;
    }
  return null;
}

export interface Climber {
  at: Pose;
  /** Pressed limbs and when (s): a free limb holds nothing. */
  free: Partial<Record<Limb, number>>;
  /** Seconds before a stung limb can let go again. */
  stun: Record<Limb, number>;
  /** Has grabbed somewhere new since the last jump. All four = a crouch is allowed. */
  set: Record<Limb, boolean>;
  /** 1 steady .. 0 falls. */
  bal: number;
  crouch: null | { age: number; spread: number; up: Partial<Record<Limb, number>> };
  /** Seconds of a jump or a fall still playing: no input, no drain. */
  busy: number;
}
export type Ev = {
  e: "grip" | "slip" | "sting" | "crouch" | "fizzle" | "abort" | "jump" | "fall" | "ring" | "top";
  l?: Limb;
  h?: number;
};

const each = <T>(v: T): Record<Limb, T> => ({ lh: v, rh: v, lf: v, rf: v });

/** The pose after sliding down to a rope ring: feet on the ring, hands as high as is relaxed where both hold (away from ants). */
export function regrip(ring: number): Pose {
  for (let k = 0; k <= 105; k++) {
    const y = ring + 1.95 - k / 100; // ring + 1.95: hands at rest above feet on the ring
    const lx = [-0.2, -0.1, 0.1, 0.2].find((x) => surface("lh", x, y) === "grip");
    const rx = [0.2, 0.1, -0.1, -0.2].find((x) => surface("rh", x, y) === "grip");
    if (lx !== undefined && rx !== undefined) return { lh: { x: lx, y }, rh: { x: rx, y }, lf: { x: -0.15, y: ring }, rf: { x: 0.15, y: ring } };
  }
  throw new Error(`no hold above the ring at ${ring} m`);
}
const POSES = RINGS.map(regrip);
const POSE_P = POSES.map(pelvis);

/** The ring a fall from pelvis height p ends on (its index): the highest whose pose is below p (a fall never lifts you), else the ground. */
export const ringFor = (p: number) => {
  for (let i = RINGS.length - 1; i > 0; i--) if (POSE_P[i] < p - 0.05) return i;
  return 0;
};

const copy = (at: Pose): Pose => ({ lh: { ...at.lh }, rh: { ...at.rh }, lf: { ...at.lf }, rf: { ...at.rf } });

/** A fresh climber on a ring (its index; 0 = the ground), steady, a jump ready. */
export const climber = (ring = 0): Climber => ({ at: copy(POSES[ring]), free: {}, stun: each(0), set: each(true), bal: 1, crouch: null, busy: 0 });

/** Balance change per second for these free limbs: steady recovers, one is fine, two depend on which, more fall fast. */
export function drain(free: Limb[]): number {
  if (free.length === 0) return 1;
  if (free.length === 1) return 0;
  if (free.length === 2) {
    const [a, b] = free;
    if (isHand(a) && isHand(b)) return -2.5;
    if (!isHand(a) && !isHand(b)) return -0.6;
    return isLeft(a) === isLeft(b) ? -1.5 : -0.8;
  }
  return free.length === 3 ? -3 : -6;
}

/** Jump height (m) from the press spread (s) and the mean upward swipe (0..1). 0 = no jump (too loose, or nobody pushed). */
export function jumpHeight(spread: number, swipe: number): number {
  if (spread > CROUCH + EPS || swipe < 0.15) return 0;
  const sync = spread <= 0.1 ? 1 : 1 - 2 * (spread - 0.1);
  return JUMP_MAX * sync * Math.min(1, swipe);
}

/** Where a free limb would grab for a drag (unit stick, y down): from its hold, clamped to its reach, snapped to a hold nearby. */
export function target(c: Climber, l: Limb, d: Pt): Pt {
  const b = reach(c.at, l);
  const a = c.at[l];
  const x = clamp(a.x + d.x * DRAG_X, b.x0, b.x1);
  const y = clamp(a.y - d.y * DRAG_Y, b.y0, b.y1);
  return { x, y: snap(l, x, y, SNAP, b.y0, b.y1) ?? y };
}

/** The highest h' <= h at which all four limbs, moved up h', hold (each may snap a little and shift up to 0.2 across). */
export function land(at: Pose, h: number): { h: number; at: Pose } | null {
  for (let k = Math.round(h * 100); k >= Math.round(MIN_LAND * 100); k--) {
    const next = {} as Pose;
    const ok = LIMBS.every((l) => {
      const p = at[l];
      for (const dx of [0, 0.1, -0.1, 0.2, -0.2]) {
        const x = clamp(p.x + dx, isLeft(l) ? -X : -0.25, isLeft(l) ? 0.25 : X);
        const y = snap(l, x, Math.min(TREE, p.y + k / 100), SNAP, -Infinity, TREE);
        if (y !== null) return (next[l] = { x, y }), true;
      }
      return false;
    });
    if (ok) return { h: k / 100, at: next };
  }
  return null;
}

function fall(c: Climber, ev: Ev[]) {
  const p = pelvis(c.at);
  const i = ringFor(p);
  Object.assign(c, { at: copy(POSES[i]), free: {}, crouch: null, bal: 1, stun: each(0), set: each(true), busy: Math.min(2, 0.7 + 0.12 * Math.max(0, p - POSE_P[i])) });
  ev.push({ e: "fall", h: RINGS[i] });
}

/** After the anchors moved up: a new checkpoint ring, or the top. */
function after(c: Climber, was: number, ev: Ev[]) {
  const now = ringFor(pelvis(c.at));
  if (now > was) ev.push({ e: "ring", h: RINGS[now] });
  if (height(c.at) >= TOP - EPS) ev.push({ e: "top" });
}

/** Everyone has let go of the crouch: jump, landing as high as the jump allows, or fall if it can't. */
function launch(c: Climber, ev: Ev[]) {
  const cr = c.crouch!;
  c.crouch = null;
  const swipe = LIMBS.reduce((s, l) => s + (cr.up[l] ?? 0), 0) / 4;
  const h = jumpHeight(cr.spread, swipe);
  const got = h > 0 ? land(c.at, h) : null;
  if (!got) return fall(c, ev);
  const was = ringFor(pelvis(c.at));
  Object.assign(c, { at: got.at, set: each(false), bal: 1, busy: JUMP_TIME });
  ev.push({ e: "jump", h: got.h });
  after(c, was, ev);
}

/**
 * A limb's pad went down at time t (s). Returns the events, or null if the press does not count (busy, stung, held, crouching):
 * the host then ignores that pad until it is let go.
 */
export function press(c: Climber, l: Limb, t: number): Ev[] | null {
  if (c.busy > 0 || c.crouch || c.free[l] !== undefined || c.stun[l] > 0) return null;
  c.free[l] = t;
  const ts = LIMBS.map((k) => c.free[k]);
  if (ts.some((v) => v === undefined)) return [];
  const spread = Math.max(...(ts as number[])) - Math.min(...(ts as number[]));
  if (spread > CROUCH + EPS) return []; // four free, no crouch: a fall in a moment
  if (LIMBS.every((k) => c.set[k])) return (c.crouch = { age: 0, spread, up: {} }), [{ e: "crouch" }];
  c.free = {}; // a jump before every limb has moved since the last one: they all snap back
  c.bal -= FIZZLE;
  return [{ e: "fizzle" }];
}

/**
 * A limb's pad came up with its final drag (unit stick, y down), or null to cancel (phone dropped, limb changed owner):
 * a cancelled limb keeps its old hold, and a cancelled crouch ends with no jump and no fall.
 */
export function release(c: Climber, l: Limb, d: Pt | null): Ev[] {
  if (c.free[l] === undefined) return [];
  delete c.free[l];
  const ev: Ev[] = [];
  if (c.crouch) {
    if (!d) return (c.crouch = null), (c.free = {}), [{ e: "abort" }];
    c.crouch.up[l] = clamp(-d.y, 0, 1);
    if (!Object.keys(c.free).length) launch(c, ev);
    return ev;
  }
  if (!d) return ev;
  const to = target(c, l, d);
  const s = surface(l, to.x, to.y);
  if (s === "slip") (c.bal -= SLIP), ev.push({ e: "slip", l });
  else if (s === "sting") (c.bal -= STING), (c.stun[l] = STUN), ev.push({ e: "sting", l });
  else {
    const was = ringFor(pelvis(c.at));
    if (Math.hypot(to.x - c.at[l].x, to.y - c.at[l].y) >= MOVED - EPS) c.set[l] = true;
    c.at[l] = to;
    ev.push({ e: "grip", l });
    after(c, was, ev);
  }
  return ev;
}

/** Time passes: balance drains or recovers, stings wear off, a crouch held too long or no balance left is a fall. */
export function step(c: Climber, dt: number): Ev[] {
  const ev: Ev[] = [];
  if (c.busy > 0) return (c.busy = Math.max(0, c.busy - dt)), ev;
  for (const l of LIMBS) c.stun[l] = Math.max(0, c.stun[l] - dt);
  if (c.crouch) {
    if ((c.crouch.age += dt) > CROUCH_MAX) fall(c, ev);
    return ev;
  }
  if (c.bal <= 0) return fall(c, ev), ev;
  c.bal = Math.min(1, c.bal + drain(LIMBS.filter((l) => c.free[l] !== undefined)) * dt);
  if (c.bal <= 0) fall(c, ev);
  return ev;
}

/** A jump is allowed: every limb has grabbed somewhere new since the last one. */
export const ready = (c: Climber) => LIMBS.every((l) => c.set[l]);

export interface Seat {
  id: string;
  index: number; // Player.index: survives a host reload, unlike join order
  on: boolean; // connected
}
export interface Roles {
  climbers: 1 | 2;
  team: Map<string, number>;
  limbs: Map<string, Limb[]>;
}
/** How a climber's four limbs are shared by its connected players (more than four: the rest cheer). */
const SPLITS: Limb[][][] = [[], [[...LIMBS]], [["lh", "rh"], ["lf", "rf"]], [["lh"], ["rh"], ["lf", "rf"]], [["lh"], ["rh"], ["lf"], ["rf"]]];

/**
 * Who climbs what: one climber, or two (a race, or five players or more, who cannot share four limbs). Teams alternate in seat
 * order; each climber's limbs are split among its connected players: 1 all four, 2 hands | feet, 3 lh | rh | feet, 4 one each.
 */
export function assign(seats: Seat[], race: boolean): Roles {
  const s = [...seats].sort((a, b) => a.index - b.index);
  const climbers = s.length >= 5 || (race && s.length >= 2) ? 2 : 1;
  const team = new Map<string, number>();
  const limbs = new Map<string, Limb[]>();
  for (let c = 0; c < climbers; c++) {
    const members = s.filter((_, k) => k % climbers === c);
    const on = members.filter((m) => m.on);
    const split = SPLITS[Math.min(4, on.length)];
    for (const m of members) team.set(m.id, c), limbs.set(m.id, []);
    on.forEach((m, k) => limbs.set(m.id, split[k] ?? []));
  }
  return { climbers, team, limbs };
}
