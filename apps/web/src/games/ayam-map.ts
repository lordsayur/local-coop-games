/**
 * Ayam Rush level data and pure maths (no three.js, so `e2e/ayam-map.mjs` can run it in plain Node).
 * Top view: x to the right, z toward the camera. A road runs along z in the middle; neighbours live either side:
 * team 0 (west) and team 1 (east), four a side. The east side is the west side turned half way round, so the game is fair:
 * the props, the random ground (`makeField`) and where the chickens start (`henSpawns`) all are.
 * The field is the whole screen: the camera frames exactly this rectangle.
 */
export const HALF_W = 22;
export const HALF_D = 15.5;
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
  { x: -8.5, z: -9.5, s: 1 },
  { x: 8.5, z: 9.5, s: -1 },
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
/** The house model is built 8 x 5 m and drawn at HOUSE_SCALE, its door (and veranda) toward the road. */
export const HOUSE_SCALE = 0.7;
export const HOUSE_AT = [{ x: -18.2, z: -6 }, { x: 18.2, z: 6 }];
const HOUSE: Box = { x: -17.98, z: -6, w: 3.95, d: 6 }; // concrete below, timber above, the veranda in front
const PARKED: Box = { x: -13, z: 3, w: 1.8, d: 3.6 };
export const HOUSES = [HOUSE, turn(HOUSE)];
export const PARKED_CARS = [PARKED, turn(PARKED)];
export const BOXES: Box[] = [...HOUSES, ...PARKED_CARS, ...penBoxes(0), ...penBoxes(1)];

/** The balai of each side: an open hut on four posts (the posts are in DISCS; you walk under the roof). */
export const BALAI = [{ x: -17, z: 10 }, { x: 17, z: -10 }];
const POSTS = [-1.2, 1.2].flatMap((dx) => [-1.2, 1.2].map((dz): Disc => ({ kind: "post", x: -17 + dx, z: 10 + dz, r: 0.13 })));

const SIDE: Disc[] = [
  { kind: "tree", x: -12, z: -3.5, r: 0.38 }, { kind: "tree", x: -5.5, z: 11, r: 0.38 }, { kind: "tree", x: -20.2, z: 1.5, r: 0.38 },
  { kind: "tree", x: -10, z: 13, r: 0.38 }, { kind: "tree", x: -20.5, z: -12.5, r: 0.38 },
  { kind: "crate", x: -5.2, z: -3, r: 0.5 }, { kind: "crate", x: -5.2, z: -3.95, r: 0.5 }, { kind: "crate", x: -4.4, z: -3.4, r: 0.5 },
  { kind: "crate", x: -14.5, z: -12.8, r: 0.5 },
  { kind: "barrel", x: -5, z: 4.5, r: 0.42 }, { kind: "barrel", x: -4.3, z: 5.4, r: 0.42 }, { kind: "barrel", x: -14, z: -11.5, r: 0.42 },
  { kind: "bush", x: -21, z: 8, r: 0.55 }, { kind: "bush", x: -21, z: -2.5, r: 0.55 }, { kind: "bush", x: -14, z: 13.6, r: 0.55 },
  { kind: "bush", x: -8, z: 13.8, r: 0.55 }, { kind: "bush", x: -12.5, z: -14, r: 0.55 }, { kind: "bush", x: -21.2, z: -9.5, r: 0.55 },
  { kind: "bush", x: -3.2, z: -13.5, r: 0.55 },
  { kind: "post", x: -16.5, z: 5.2, r: 0.12 }, { kind: "post", x: -11.5, z: 5.2, r: 0.12 }, // the clothesline
  { kind: "lantern", x: -5.8, z: -7.7, r: 0.2 }, { kind: "lantern", x: -5.8, z: -11.3, r: 0.2 }, // the coop gate
  ...POSTS,
];
export const DISCS: Disc[] = [...SIDE, ...SIDE.map(turn)];
/** The clothesline of each side: the posts (also in DISCS) and the height of the line. */
export const LINES = [{ x0: -16.5, x1: -11.5, z: 5.2 }, { x0: 16.5, x1: 11.5, z: -5.2 }];
/** Where each team starts: a row by its own side of the road. */
export const spawn = (team: number, k: number) => ({ x: team ? 7.5 : -7.5, z: (team ? -1 : 1) * (0.3 + 1.4 * (k % 4)) });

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
/** A low spot in the ground: rain fills it with water (0-1, how much of its size), and as the water soaks away it leaves mud. */
export interface Spot extends Patch {
  water: number;
  mud: number;
  wait: number; // seconds of rain before this one starts to fill
}
/** The random ground of one round: rocks of every size, and the low spots the weather fills. Dry at the start. */
export interface Field {
  spots: Spot[];
  rocks: Rock[];
}

/** A small seeded generator, so the checks can reproduce a field. */
export const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Rocks this big or bigger trip you; smaller ones are only pebbles to look at. */
export const BOULDER = 0.45;

/** Is (x, z) a fair place for something random on the west side: off the road, clear of solids, coops and the spawn rows? */
const yard = (x: number, z: number, r: number, m: number) =>
  x < -(ROAD + r + 0.3) && x > -(HALF_W - 0.4 - r) && Math.abs(z) < HALF_D - 0.4 - r && clear(x, z, m) && inPen(x, z, 1.8 + r) < 0 &&
  !(x < -5.5 && x > -9.5 && z > -1 && z < 6);

/** The random ground of one round. Only the west half is random: the east half is it turned round, so both teams get the same ground. */
export function makeField(seed: number): Field {
  const rnd = rng(seed);
  const west: Patch[] = [];
  const spot = (r: number, gap: number) => {
    for (let i = 0; i < 2000; i++) {
      const x = -(ROAD + 0.3 + r + rnd() * (HALF_W - ROAD - 0.7 - 2 * r));
      const z = (rnd() * 2 - 1) * (HALF_D - 0.4 - r);
      if (!yard(x, z, r, r * 0.6 + 0.3) || west.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + r + gap)) continue;
      const p = { x, z, r };
      west.push(p);
      return [p];
    }
    return [];
  };
  const make = (n: number, size: (i: number) => number, gap: number) => Array.from({ length: n }, (_, i) => spot(size(i), gap)).flat();
  const spots = make(4, () => 1 + rnd() * 0.8, 0.4).map((p) => ({ ...p, water: 0, mud: 0, wait: rnd() * 8 }));
  const rocks = make(7, (i) => (i < 2 ? 0.5 + rnd() * 0.3 : 0.18 + Math.pow(rnd(), 1.6) * 0.2), 0.2).map((p) => ({ ...p, tilt: rnd() * 6.28 })); // two boulders a side, the rest pebbles
  return { spots: [...spots, ...spots.map(turn)], rocks: [...rocks, ...rocks.map(turn)] };
}

/** Where the chickens start: seven in the west yards, the same seven turned round in the east, and one in the middle of the road. */
export function henSpawns(seed: number): { x: number; z: number }[] {
  const rnd = rng(seed ^ 0x5eed);
  const west: { x: number; z: number }[] = [];
  for (let i = 0; west.length < 7 && i < 4000; i++) {
    const x = -(3.2 + rnd() * (HALF_W - 5.2));
    const z = (rnd() * 2 - 1) * (HALF_D - 1.5);
    if (!yard(x, z, 0.3, 0.8) || Math.hypot(x + 7.5, z - Math.min(4.5, Math.max(0.3, z))) < 3.5 || west.some((h) => Math.hypot(h.x - x, h.z - z) < 2.2)) continue;
    west.push({ x, z });
  }
  return [...west, ...west.map(turn), { x: 0, z: 0 }]; // between the two lanes: cars never touch x = 0
}

/** Where the i-th chicken in a coop roosts: a 4 x 5 grid, 0.55 m apart, so you can count a coop at a glance. */
export function penSlot(team: number, i: number) {
  const p = PENS[team];
  const r = penRect(team);
  const cx = (r.x0 + r.x1) / 2;
  const s = p.s;
  return { x: cx + s * ((i % 4) - 1.5) * 0.55, z: p.z + s * ((Math.floor(i / 4) % 5) - 2) * 0.55 };
}

/** The chance a chicken hops out of the way of a dive that starts `d` m away: none up close, at most 0.6 from far off. */
export const dodgeChance = (d: number) => 0.6 * Math.min(1, Math.max(0, (d - 1.6) / 1.6));

/** The weather, one step: while it rains each spot fills (after its own short wait); when it stops, the water soaks away and leaves as much mud. */
export function soak(f: Field, raining: boolean, dt: number) {
  for (const s of f.spots) {
    if (raining) {
      s.wait -= dt;
      if (s.wait <= 0) s.water = Math.min(1, s.water + dt / 9);
    } else {
      const d = Math.min(s.water, dt / 5);
      s.water -= d;
      s.mud = Math.min(1, s.mud + d * 1.1);
      if (s.water <= 0) s.wait = (Math.abs(s.x) * 7.13 + Math.abs(s.z) * 3.7) % 8; // the next shower fills them in a new order
    }
  }
}

/** How fast you can go here: 1 on dry ground, less in a puddle, a lot less in mud (mud under a puddle is still mud). */
export function grip(f: Field, x: number, z: number): { k: number; kind: "dry" | "puddle" | "mud" } {
  const inside = (s: Spot, level: number) => level > 0.15 && Math.hypot(s.x - x, s.z - z) < s.r * level * 0.92;
  if (f.spots.some((s) => inside(s, s.mud))) return { k: 0.45, kind: "mud" };
  if (f.spots.some((s) => inside(s, s.water))) return { k: 0.72, kind: "puddle" };
  return { k: 1, kind: "dry" };
}

/** The boulder (if any) you are touching at (x, z): low and round, so close to the middle counts. Pebbles never trip you. */
export const rockAt = (f: Field, x: number, z: number, r = RADIUS * 0.6) => f.rocks.find((o) => o.r >= BOULDER && Math.hypot(o.x - x, o.z - z) < o.r + r);

/** Is a car in `lane` at car-centre `cz` running over a circle at (x, z)? */
export const carHits = (lane: number, cz: number, x: number, z: number, r: number) =>
  Math.abs(x - LANES[lane]) < CAR.wid / 2 + r && Math.abs(z - cz) < CAR.len / 2 + r;
