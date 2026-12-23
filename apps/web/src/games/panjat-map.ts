/**
 * Panjat Kelapa rules and the tree as data (no three.js, no imports, so `e2e/panjat-map.mjs` runs it in plain Node).
 * Trunk space: x round the trunk (m, 0 = the side the climb starts on, + = to the climber's right; it goes on counting past a whole
 * turn, `GIRTH`), y up the trunk (m, 0 = ground). Limbs reach round the body's own middle (`mid`), so dragging them sideways, one
 * after the other, takes the climber round the tree. The trunk itself is curved and bends (`trunk`); trunk space bends with it.
 * A climber is four anchors, where each limb holds. Pressing a limb's pad frees it: it holds nothing until the pad is
 * let go, then it grabs where the drag put it, or snaps back to its old hold if that spot gives no grip. The pelvis
 * follows the anchors, so the body only moves when a limb grabs. Two or more free limbs drain the balance; at zero the
 * climber slides down to a rope ring. Coins hang on the bark, somewhere new every round (`coins`): a limb that grabs there takes one.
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
export const R0 = 0.3; // x / R0 = the angle round the trunk
export const GIRTH = 2 * Math.PI * R0; // once round
export const X = 0.42; // how far to its own side of the body's middle a limb can reach...
export const CROSS = 0.25; // ...and past the middle, to the other side
/** How far a full drag (a unit stick) moves a limb: across, and up. */
export const DRAG_X = 0.5;
export const DRAG_Y = 1.2;
export const SNAP = 0.12; // a grab this close (in height) to a hold takes the hold
export const SLIP = 0.15; // balance lost when a limb snaps back from no grip
export const STING = 0.2; // ... from an ant nest, and that limb cannot let go again for STUN s
export const STUN = 1.2;

/** Weaver-ant (kerengga) nests: a limb put here is stung. In pairs, one half after the other: from the front, a slalom. Each pair leaves
 *  one side of the trunk free, for climbers who go round. x0..x1 is an arc (it may pass the back; see `inArc`).
 *  The first 3 m (to the first rope ring) are clean bark: a warm-up for the pads before anything bites. */
export const WARMUP = 3;
export const ANTS: Rect[] = [
  { x0: 0, x1: 0.6, y0: 8.0, y1: 8.3 },
  { x0: -0.6, x1: 0, y0: 8.4, y1: 8.7 },
  { x0: 0, x1: 0.9, y0: 10.4, y1: 10.7 },
  { x0: -0.35, x1: 0, y0: 10.8, y1: 11.1 },
];
/** Wet moss: it holds only on the notches carved through it (RUNGS, ±RUNG). It leaves a dry strip of bark, half a metre wide, that
 *  holds everywhere: on the climber's right in the lower band, a little further round in the upper one. */
export const MOSS: Rect[] = [
  { x0: 1.05, x1: 0.55 + GIRTH, y0: 3.6, y1: 4.4 },
  { x0: 1.4, x1: 0.9 + GIRTH, y0: 9.4, y1: 10.2 },
];
export const RUNGS = [4, 9.8];
export const RUNG = 0.05;
/** The zinc rat guard (a real kampong trick against rats): feet slide off it, hands can hug it. It is short: feet step right over it. */
export const BAND = { y0: 6.45, y1: 6.85 };

export type Surface = "grip" | "slip" | "sting";
const EPS = 1e-9;
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** x is on the arc x0..x1 (x0 <= x1), whichever turn it was counted on. */
export const inArc = (x: number, x0: number, x1: number) => {
  const d = (((x - x0 + EPS) % GIRTH) + GIRTH) % GIRTH;
  return d <= x1 - x0 + 2 * EPS;
};
/** Inside a moss band (its edges hold; EPS: a height summed from steps can land a hair inside a band). */
export const mossy = (x: number, y: number) => MOSS.some((m) => y > m.y0 + EPS && y < m.y1 - EPS && inArc(x, m.x0, m.x1));

/** What a limb finds at (x, y): a hold, nothing to hold (it snaps back), or ants. */
export function surface(l: Limb, x: number, y: number): Surface {
  if (ANTS.some((a) => inArc(x, a.x0, a.x1) && y >= a.y0 - EPS && y <= a.y1 + EPS)) return "sting";
  if (mossy(x, y) && !RUNGS.some((r) => Math.abs(y - r) <= RUNG + EPS)) return "slip";
  if (!isHand(l) && y > BAND.y0 + EPS && y < BAND.y1 - EPS) return "slip";
  return "grip";
}

/** The pelvis height: the mean of the anchors less their rest offsets. */
export const pelvis = (at: Pose) => LIMBS.reduce((s, l) => s + at[l].y - OFF[l], 0) / 4;
/** Where round the trunk the body is: the mean of the anchors. */
export const mid = (at: Pose) => LIMBS.reduce((s, l) => s + at[l].x, 0) / 4;
/** How far across limb `l` may hold, for a body whose middle is at `m`. */
const across = (l: Limb, m: number): [number, number] => (isLeft(l) ? [m - X, m + CROSS] : [m - CROSS, m + X]);
/** How high the climber is: the higher hand (the HUD and the results show this). */
export const height = (at: Pose) => Math.max(at.lh.y, at.rh.y);

/** Where limb `l` may grab, from the pelvis now. Limbs stretch to reach (no rule keeps held limbs in reach: it deadlocks). */
export function reach(at: Pose, l: Limb): Rect {
  const p = pelvis(at);
  const [y0, y1] = isHand(l) ? [p + 0.4, Math.min(TREE, p + 1.55)] : [Math.max(0, p - 0.85), Math.max(0, p - 0.15)];
  const [x0, x1] = across(l, mid(at));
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
  /** 1 steady .. 0 falls. */
  bal: number;
  /** Seconds of a fall still playing: no input, no drain. */
  busy: number;
}
export type Ev = {
  e: "grip" | "slip" | "sting" | "fall" | "ring" | "top";
  l?: Limb;
  h?: number;
};

const each = <T>(v: T): Record<Limb, T> => ({ lh: v, rh: v, lf: v, rf: v });

/** The pose after sliding down to a rope ring, on the side `m` of the trunk: feet on the ring, hands as high as is relaxed where both hold (away from ants). */
export function regrip(ring: number, m = 0): Pose {
  for (let k = 0; k <= 105; k++) {
    const y = ring + 1.95 - k / 100; // ring + 1.95: hands at rest above feet on the ring
    const lx = [-0.2, -0.1, 0.1, 0.2].find((x) => surface("lh", m + x, y) === "grip");
    const rx = [0.2, 0.1, -0.1, -0.2].find((x) => surface("rh", m + x, y) === "grip");
    if (lx !== undefined && rx !== undefined) return { lh: { x: m + lx, y }, rh: { x: m + rx, y }, lf: { x: m - 0.15, y: ring }, rf: { x: m + 0.15, y: ring } };
  }
  throw new Error(`no hold above the ring at ${ring} m`);
}
const POSES = RINGS.map((r) => regrip(r));
const POSE_P = POSES.map(pelvis);

/** The ring a fall from pelvis height p ends on (its index): the highest whose pose is below p (a fall never lifts you), else the ground. */
export const ringFor = (p: number) => {
  for (let i = RINGS.length - 1; i > 0; i--) if (POSE_P[i] < p - 0.05) return i;
  return 0;
};

const copy = (at: Pose): Pose => ({ lh: { ...at.lh }, rh: { ...at.rh }, lf: { ...at.lf }, rf: { ...at.rf } });

/** A fresh climber on a ring (its index; 0 = the ground), steady. */
export const climber = (ring = 0): Climber => ({ at: copy(POSES[ring]), free: {}, stun: each(0), bal: 1, busy: 0 });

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

/** Where a free limb would grab for a drag (unit stick, y down): from its hold, clamped to its reach, snapped to a hold nearby. */
export function target(c: Climber, l: Limb, d: Pt): Pt {
  const b = reach(c.at, l);
  const a = c.at[l];
  const x = clamp(a.x + d.x * DRAG_X, b.x0, b.x1);
  const y = clamp(a.y - d.y * DRAG_Y, b.y0, b.y1);
  return { x, y: snap(l, x, y, SNAP, b.y0, b.y1) ?? y };
}

function fall(c: Climber, ev: Ev[]) {
  const p = pelvis(c.at);
  let i = ringFor(p);
  let at = regrip(RINGS[i], mid(c.at)); // straight down, on the side it was climbing...
  while (i > 0 && pelvis(at) > p - 0.05) at = regrip(RINGS[--i], mid(c.at)); // ...where the hands may hold a little higher than in front: never lift it
  Object.assign(c, { at, free: {}, bal: 1, stun: each(0), busy: Math.min(2, 0.7 + 0.12 * Math.max(0, p - pelvis(at))) });
  ev.push({ e: "fall", h: RINGS[i] });
}

/** After the anchors moved up: a new checkpoint ring, or the top. */
function after(c: Climber, was: number, ev: Ev[]) {
  const now = ringFor(pelvis(c.at));
  if (now > was) ev.push({ e: "ring", h: RINGS[now] });
  if (height(c.at) >= TOP - EPS) ev.push({ e: "top" });
}

/**
 * A limb's pad went down at time t (s). Returns the events, or null if the press does not count (falling, stung, held):
 * the host then ignores that pad until it is let go.
 */
export function press(c: Climber, l: Limb, t: number): Ev[] | null {
  if (c.busy > 0 || c.free[l] !== undefined || c.stun[l] > 0) return null;
  c.free[l] = t;
  return [];
}

/**
 * A limb's pad came up with its final drag (unit stick, y down), or null to cancel (phone dropped, limb changed owner):
 * a cancelled limb keeps its old hold.
 */
export function release(c: Climber, l: Limb, d: Pt | null): Ev[] {
  if (c.free[l] === undefined) return [];
  delete c.free[l];
  const ev: Ev[] = [];
  if (!d) return ev;
  const to = target(c, l, d);
  const s = surface(l, to.x, to.y);
  if (s === "slip") (c.bal -= SLIP), ev.push({ e: "slip", l });
  else if (s === "sting") (c.bal -= STING), (c.stun[l] = STUN), ev.push({ e: "sting", l });
  else {
    const was = ringFor(pelvis(c.at));
    c.at[l] = to;
    ev.push({ e: "grip", l });
    after(c, was, ev);
  }
  return ev;
}

/** Time passes: balance drains or recovers, stings wear off, no balance left is a fall. */
export function step(c: Climber, dt: number): Ev[] {
  const ev: Ev[] = [];
  if (c.busy > 0) return (c.busy = Math.max(0, c.busy - dt)), ev;
  for (const l of LIMBS) c.stun[l] = Math.max(0, c.stun[l] - dt);
  if (c.bal <= 0) return fall(c, ev), ev;
  c.bal = Math.min(1, c.bal + drain(LIMBS.filter((l) => c.free[l] !== undefined)) * dt);
  if (c.bal <= 0) fall(c, ev);
  return ev;
}

// --- the coins ---
export const COINS = 12; // a round
export const TAKE = 0.24; // m: a limb that grabs this close to a coin takes it
export const TOP_POINTS = 5; // what a hand on the coconuts is worth, in coins
/** Where a round's coins hang: one every 70 cm or so, each some way round the trunk from the last, always on bark a hand can hold. `rnd` gives 0..1. */
export function coins(rnd: () => number): Pt[] {
  const out: Pt[] = [];
  let x = 0;
  while (out.length < COINS) {
    x += (rnd() * 2 - 1) * 0.8;
    const y = snap("lh", x, 2.6 + out.length * 0.72 + (rnd() - 0.5) * 0.3);
    if (y !== null) out.push({ x, y });
  }
  return out;
}
/** A limb holding at `at` takes coin `p` (coins count x round the trunk: whichever turn). */
export const takes = (at: Pt, p: Pt) => {
  const dx = Math.abs(at.x - p.x) % GIRTH;
  return Math.hypot(Math.min(dx, GIRTH - dx), at.y - p.y) <= TAKE;
};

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

// --- the trunk's curve ---
export interface V2 {
  x: number;
  z: number;
}
export const LEAN = 1.8; // m: how far the crown of an empty palm stands off its foot
export const SAG = 3.8; // m: how far a climber at the very top pulls the crown further (`trunk`'s load is in these)
export const JOINTS = 24; // the trunk is worked out at this many + 1 heights

/** How steeply a load at height `a` bends the trunk at `y` (0..1.5: a beam held at its foot, 1 m of tip travel per m of load and height). */
const flex = (y: number, a: number) => (1.5 * (y < a ? 2 * a * y - y * y : a * a)) / (TREE * TREE);
/**
 * The middle of the trunk from the ground up, `JOINTS` + 1 points [x, y, z] at equal steps along it. An empty palm leans out from its foot
 * along `rest` (metres at the crown) and straightens up, as palms do; `load` (metres at the crown) bends it like a rod with a weight at height
 * `at`, so the higher the climber the more it gives; `wind` pushes on the crown. It bends but never stretches.
 */
export function trunk(rest: V2, load: V2, at: number, wind: V2): [number, number, number][] {
  const d = TREE / JOINTS;
  const p: [number, number, number][] = [[0, 0, 0]];
  for (let i = 0; i < JOINTS; i++) {
    const y = (i + 0.5) * d;
    const [r, f, w] = [(2 / TREE) * (1 - y / TREE), flex(y, clamp(at, 0, TREE)) / TREE, flex(y, TREE) / TREE];
    let x = rest.x * r + load.x * f + wind.x * w;
    let z = rest.z * r + load.z * f + wind.z * w;
    const n = Math.hypot(x, z);
    if (n > 0.8) (x *= 0.8 / n), (z *= 0.8 / n); // never past 53 degrees, whatever the spring does
    const [px, py, pz] = p[i];
    p.push([px + x * d, py + Math.sqrt(1 - x * x - z * z) * d, pz + z * d]);
  }
  return p;
}
