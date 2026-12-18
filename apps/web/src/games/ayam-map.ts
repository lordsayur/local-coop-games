/**
 * Ayam Rush level data and pure maths (no three.js, so `e2e/ayam-map.mjs` can run it in plain Node).
 * Top view: x to the right, z toward the camera. A road runs along z in the middle; neighbours live either side:
 * team 0 (west) and team 1 (east). The east side is the west side turned half way round, so the game is fair.
 */
export const HALF_W = 17;
export const HALF_D = 11;
export const ROAD = 2.2; // half width
export const RADIUS = 0.4; // a player
export const HEN_R = 0.22;
/** Car lanes (x): lane 0 drives toward the camera (+z), lane 1 away from it. */
export const LANES = [-1.1, 1.1] as const;
export const CAR = { len: 3.6, wid: 1.7 };

export interface Box {
  x: number; // centre
  z: number;
  w: number; // full size along x / z
  d: number;
}
export interface Disc {
  x: number;
  z: number;
  r: number;
  kind: Prop;
}
export type Prop = "tree" | "crate" | "barrel" | "bush" | "post" | "lantern";

export const PEN_W = 4.2;
export const PEN_D = 3.2;
export const GATE = 1.8;
const FENCE = 0.14;
/** A coop: its centre, and `s`, the side of the gate (+1 = gate toward +x). Team 0 west, team 1 east. */
export const PENS = [
  { x: -6.2, z: -6.2, s: 1 },
  { x: 6.2, z: 6.2, s: -1 },
] as const;

/** Where a chicken counts as "in the coop" (inside the fence, behind the gate posts). */
export const penRect = (t: number, m = 0) => {
  const p = PENS[t];
  const a = p.x - p.s * 0.7; // the hutch fills the other end
  const b = p.x + p.s * (PEN_W / 2 - 0.2);
  return { x0: Math.min(a, b) - m, x1: Math.max(a, b) + m, z0: p.z - PEN_D / 2 + 0.15 - m, z1: p.z + PEN_D / 2 - 0.15 + m };
};
/** Which coop (0/1) the point is inside, or -1. `m` grows the area (a margin, for placing things clear of it). */
export const inPen = (x: number, z: number, m = 0) => PENS.findIndex((_, t) => {
  const r = penRect(t, m);
  return x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
});

const turn = <T extends { x: number; z: number }>(o: T): T => ({ ...o, x: -o.x, z: -o.z });

const penBoxes = (t: number): Box[] => {
  const { x, z, s } = PENS[t];
  const side = (PEN_D - GATE) / 2;
  return [
    { x: x - s * (PEN_W / 2), z, w: FENCE, d: PEN_D }, // back
    { x, z: z - PEN_D / 2, w: PEN_W, d: FENCE },
    { x, z: z + PEN_D / 2, w: PEN_W, d: FENCE },
    { x: x + s * (PEN_W / 2), z: z - GATE / 2 - side / 2, w: FENCE, d: side }, // the gate side, two posts' worth with a gap
    { x: x + s * (PEN_W / 2), z: z + GATE / 2 + side / 2, w: FENCE, d: side },
    { x: x - s * 1.4, z, w: 1.4, d: 1.8 }, // the hutch
  ];
};
const HOUSE: Box = { x: -12.85, z: 0, w: 5.7, d: 8 }; // concrete below, timber above, the veranda in front; its door faces the road (the model stands at x = -13.2)
const PARKED: Box = { x: -8.2, z: 1.4, w: 1.8, d: 3.6 };
export const HOUSES = [HOUSE, turn(HOUSE)];
export const PARKED_CARS = [PARKED, turn(PARKED)];
export const BOXES: Box[] = [...HOUSES, ...PARKED_CARS, ...penBoxes(0), ...penBoxes(1)];

const SIDE: Disc[] = [
  { kind: "tree", x: -9.3, z: -2.6, r: 0.38 }, { kind: "tree", x: -3.9, z: 8.4, r: 0.38 }, { kind: "tree", x: -12.6, z: 7.6, r: 0.38 },
  { kind: "crate", x: -4.5, z: -2, r: 0.5 }, { kind: "crate", x: -4.5, z: -2.95, r: 0.5 }, { kind: "crate", x: -3.7, z: -2.4, r: 0.5 },
  { kind: "barrel", x: -4.2, z: 2.2, r: 0.42 }, { kind: "barrel", x: -3.5, z: 3.1, r: 0.42 }, { kind: "barrel", x: -11, z: -8.4, r: 0.42 },
  { kind: "bush", x: -16.2, z: 6.5, r: 0.55 }, { kind: "bush", x: -16.2, z: -7, r: 0.55 }, { kind: "bush", x: -11.8, z: 9.6, r: 0.55 },
  { kind: "bush", x: -6.6, z: 10.2, r: 0.55 }, { kind: "bush", x: -10.2, z: -9.8, r: 0.55 }, { kind: "bush", x: -14.8, z: -9.6, r: 0.55 },
  { kind: "post", x: -9.6, z: 5.6, r: 0.12 }, { kind: "post", x: -4.8, z: 5.6, r: 0.12 }, // the clothesline
  { kind: "lantern", x: -3.6, z: -4.5, r: 0.2 }, { kind: "lantern", x: -3.6, z: -8, r: 0.2 },
];
export const DISCS: Disc[] = [...SIDE, ...SIDE.map(turn)];
/** The clothesline of each side: the posts (also in DISCS) and the height of the line. */
export const LINES = [{ x0: -9.6, x1: -4.8, z: 5.6 }, { x0: 9.6, x1: 4.8, z: -5.6 }];

/** Circle against boxes and discs: moves `p` out and returns the first thing it pushed against. */
export function walls(p: { x: number; z: number }, r: number): Box | Disc | undefined {
  let hit: Box | Disc | undefined;
  for (const b of BOXES) {
    const cx = Math.max(b.x - b.w / 2, Math.min(b.x + b.w / 2, p.x));
    const cz = Math.max(b.z - b.d / 2, Math.min(b.z + b.d / 2, p.z));
    const dx = p.x - cx;
    const dz = p.z - cz;
    const d = Math.hypot(dx, dz);
    if (d >= r) continue;
    hit ??= b;
    if (d < 1e-6) p.x += r; // dead centre: any way out
    else (p.x += (dx / d) * (r - d)), (p.z += (dz / d) * (r - d));
  }
  for (const o of DISCS) {
    const dx = p.x - o.x;
    const dz = p.z - o.z;
    const d = Math.hypot(dx, dz);
    if (d >= r + o.r) continue;
    hit ??= o;
    if (d < 1e-6) p.x += r + o.r;
    else (p.x += (dx / d) * (r + o.r - d)), (p.z += (dz / d) * (r + o.r - d));
  }
  p.x = Math.max(-HALF_W + 0.5, Math.min(HALF_W - 0.5, p.x));
  p.z = Math.max(-HALF_D + 0.5, Math.min(HALF_D - 0.5, p.z));
  return hit;
}

/** Is a circle at (x, z) of radius m clear of every solid thing? */
export const clear = (x: number, z: number, m: number) =>
  BOXES.every((b) => Math.hypot(x - Math.max(b.x - b.w / 2, Math.min(b.x + b.w / 2, x)), z - Math.max(b.z - b.d / 2, Math.min(b.z + b.d / 2, z))) > m) &&
  DISCS.every((o) => Math.hypot(x - o.x, z - o.z) > o.r + m);

export interface Patch {
  x: number;
  z: number;
  r: number;
}
export interface Rock extends Patch {
  tilt: number;
}
/** The random scenery of one round: water, mud and rocks of every size. */
export interface Field {
  puddles: Patch[];
  mud: Patch[];
  rocks: Rock[];
}

/** A small seeded generator, so the checks can reproduce a field. */
export const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export function makeField(seed: number): Field {
  const rnd = rng(seed);
  const all: Patch[] = [];
  let n = 0;
  const spot = (r: number, gap: number) => {
    for (let i = 0; i < 2000; i++) {
      const x = (rnd() * 2 - 1) * (HALF_W - 0.4 - r);
      const z = (rnd() * 2 - 1) * (HALF_D - 0.4 - r);
      // off the road, clear of solids, away from the coops and the spawn rows, and not on another patch
      if (Math.abs(x) < ROAD + r + 0.3 || !clear(x, z, r * 0.6 + 0.3) || inPen(x, z, 1.8 + r) >= 0) continue;
      if (Math.abs(x) < 7 && Math.abs(z - (x < 0 ? 1.8 : -1.8)) < 3) continue;
      if (all.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + r + gap)) continue;
      const p = { x, z, r };
      all.push(p);
      return p;
    }
    return undefined;
  };
  const make = (n: number, size: () => number, gap: number) => Array.from({ length: n }, () => spot(size(), gap)).filter((p): p is Patch => !!p);
  return {
    puddles: make(4, () => 0.8 + rnd() * 0.5, 0.3),
    mud: make(4, () => 0.95 + rnd() * 0.6, 0.3),
    rocks: make(11, () => (n++ < 3 ? 0.5 + rnd() * 0.3 : n === 5 ? 0.2 : 0.18 + Math.pow(rnd(), 1.6) * 0.27), 0.2).map((p) => ({ ...p, tilt: rnd() * 6.28 })), // three boulders, the rest small
  };
}

/** How fast you can go here: 1 on dry ground, less in a puddle, a lot less in mud. */
export function grip(f: Field, x: number, z: number): { k: number; kind: "dry" | "puddle" | "mud" } {
  if (f.mud.some((p) => Math.hypot(p.x - x, p.z - z) < p.r * 0.92)) return { k: 0.45, kind: "mud" };
  if (f.puddles.some((p) => Math.hypot(p.x - x, p.z - z) < p.r * 0.92)) return { k: 0.72, kind: "puddle" };
  return { k: 1, kind: "dry" };
}

/** The rock (if any) you are touching at (x, z): rocks are low and round, so close to the middle counts. */
export const rockAt = (f: Field, x: number, z: number, r = RADIUS * 0.6) => f.rocks.find((o) => Math.hypot(o.x - x, o.z - z) < o.r + r);

/** Is a car in `lane` at car-centre `cz` running over a circle at (x, z)? */
export const carHits = (lane: number, cz: number, x: number, z: number, r: number) =>
  Math.abs(x - LANES[lane]) < CAR.wid / 2 + r && Math.abs(z - cz) < CAR.len / 2 + r;
