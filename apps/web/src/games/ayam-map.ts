/**
 * Ayam Rush level data and pure maths (no three.js, so `e2e/ayam-map.mjs` can run it in plain Node).
 * Top view: x to the right, z toward the camera. A road runs along z in the middle; neighbours live either side:
 * team 0 (west) and team 1 (east), four a side. The east side is the west side turned half way round, so the game is fair:
 * the props, the random ground (`makeField`) and where the chickens start (`henSpawns`) all are.
 * The camera is the only boundary: you can go wherever it shows (`view`). It always frames at least this rectangle, where
 * the yards are; the ground past it (`WILD`) is the same for both teams too, mirrored left to right.
 */
export const HALF_W = 27;
export const HALF_D = 20;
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
export type Prop = "tree" | "crate" | "barrel" | "bush" | "post" | "lantern" | "pole" | "rambutan" | "banana" | "papaya" | "jar" | "well";

export const PEN_W = 4.8;
export const PEN_D = 3.8;
export const GATE = 2;
/** The hutch against the back wall of a coop: its size, and how far from the coop's centre it stands. */
export const HUTCH = { w: 1.4, d: 2, off: 1.65 };
const FENCE = 0.14;
/**
 * A coop: its centre, and `s`, the side of the gate (+1 = gate toward +x). Team 0 west, team 1 east. They stand back to back
 * across the middle of the road, gates to their own yards: a raider has to go all the way round.
 */
export const PENS = [
  { x: -6.6, z: 0, s: -1 },
  { x: 6.6, z: 0, s: 1 },
] as const;

/** Where a chicken counts as "in the coop" (inside the fence, behind the gate posts). */
export const penRect = (t: number, m = 0) => {
  const p = PENS[t];
  const a = p.x - p.s * 0.9; // the hutch fills the other end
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
    { x: x - s * HUTCH.off, z, w: HUTCH.w, d: HUTCH.d },
  ];
};
/** The house models are built 8 x 5 m and drawn at HOUSE_SCALE, their front (and stairs) toward the road. */
export const HOUSE_SCALE = 0.8;
export const HOUSE_AT = [{ x: -22, z: -12 }, { x: 22, z: 12 }];
const HOUSE: Box = { x: -21.75, z: -12, w: 4.6, d: 6.7 }; // the walls and the veranda in front: the same block for both house styles
const STAIRS: Box = { x: -18.75, z: -12, w: 1.4, d: 1.6 };
const PARKED: Box = { x: -16.5, z: -3, w: 1.8, d: 3.6 };
const KAPCAI: Box = { x: -19.6, z: -5.4, w: 0.7, d: 1.7 }; // the motorbike
const STALL: Box = { x: -5.6, z: 8, w: 2, d: 3 }; // a roadside stall, its counter toward the road
export const HOUSES = [HOUSE, turn(HOUSE)];
export const PARKED_CARS = [PARKED, turn(PARKED)];
export const KAPCAIS = [KAPCAI, turn(KAPCAI)];
export const STALLS = [STALL, turn(STALL)];
/** Odd lengths of old fence, `n` pieces of FENCE_LEN each: something to dodge round and to corner a chicken against, never a wall round the place. */
export const FENCE_LEN = 1.9;
const RUNS = [
  { x: -4.7, z: -15.8, n: 2, along: "z" }, // by the road, north
  { x: -12.5, z: 18.3, n: 2, along: "x" }, // behind the vegetables
  { x: -28.2, z: -7.5, n: 3, along: "z" }, // what is left of the one that went round the land
  { x: -10.6, z: -15.6, n: 2, along: "x" },
];
export const FENCES = [...RUNS, ...RUNS.map(turn)];
const fenceBox = (f: (typeof FENCES)[number]): Box => ({ x: f.x, z: f.z, w: f.along === "x" ? f.n * FENCE_LEN : FENCE, d: f.along === "x" ? FENCE : f.n * FENCE_LEN });
export const BOXES: Box[] = [...HOUSES, STAIRS, turn(STAIRS), ...PARKED_CARS, ...KAPCAIS, ...STALLS, ...FENCES.map(fenceBox), ...penBoxes(0), ...penBoxes(1)];

/** The balai of each side: an open hut on four posts (the posts are in DISCS; you walk under the roof). */
export const BALAI = [{ x: -21, z: 8.5 }, { x: 21, z: -8.5 }];
export const BALAI_R = 1.4; // half the distance between its posts
const POSTS = [-BALAI_R, BALAI_R].flatMap((dx) => [-BALAI_R, BALAI_R].map((dz): Disc => ({ kind: "post", x: -21 + dx, z: 8.5 + dz, r: 0.13 })));
/** The poles beside the road (x = -POLE_X carries electricity, +POLE_X telephone), at these z; the wires run on past both ends of the street. */
export const POLE_X = 3.4;
export const POLE_Z = [-13, 0, 13];
/** A vegetable plot on each side, only to look at: you run through it. */
export const PLOTS = [{ x: -12.5, z: 16.4, w: 5, d: 2.6 }, { x: 12.5, z: -16.4, w: 5, d: 2.6 }];

const many = (kind: Prop, r: number, at: [number, number][]): Disc[] => at.map(([x, z]) => ({ kind, x, z, r }));
// West side. Kept open on purpose: the ground in front of the coop's gate, where the team starts (x -15.5 to -9, z -4 to 4), and the middle of the yard (x -15 to -7, z 6-11).
// The tall things stand where the east house (their twins' neighbour, seen from the camera) would hide a chicken anyway.
const SIDE: Disc[] = [
  ...many("tree", 0.38, [[-14.6, -7], [-14.8, -17.5], [-6.3, -5.6], [-25.3, 3.6], [-15.9, 13.3], [-7.2, 15.6], [-25.2, -18.3]]), // coconut palms
  ...many("rambutan", 0.36, [[-20.6, 18], [-18.9, -18]]),
  ...many("banana", 0.5, [[-23.7, -6.4], [-21.8, -3.4], [-25.9, 0.2], [-25.6, 15.8]]),
  ...many("papaya", 0.18, [[-17.3, -8], [-8.4, 12.7]]),
  ...many("crate", 0.5, [[-9.8, -11.2], [-9.8, -12.2], [-9, -11.7], [-17.4, -15.2]]),
  ...many("barrel", 0.42, [[-11.9, -6], [-11, -5.4], [-14, -10.4]]),
  ...many("jar", 0.4, [[-17.5, -10.4], [-16.9, 15.6]]),
  ...many("well", 0.8, [[-18.6, 14.6]]),
  ...many("bush", 0.55, [[-26.2, -4.6], [-26.2, 6.6], [-23.6, 12.7], [-10.4, 19], [-4.8, 18.6], [-11.4, -18.8], [-5.4, -18], [-16.6, 18.9], [-26.2, 11.2], [-22.2, -19]]),
  ...many("post", 0.12, [[-24, 1.6], [-18.6, 1.6]]), // the clothesline
  ...many("lantern", 0.2, [[-9.2, -1.7], [-9.2, 1.7]]), // the coop gate
  ...many("pole", 0.17, POLE_Z.map((z) => [-POLE_X, z])),
  ...POSTS,
];
export const DISCS: Disc[] = [...SIDE, ...SIDE.map(turn)];
/** The crates and barrels: they can be carried off and thrown, so these discs move during a round. */
export const PROPS = DISCS.filter((d) => d.kind === "crate" || d.kind === "barrel");
const PROPS_AT = PROPS.map((d) => [d.x, d.z]);
/** Every round starts with them back in their places. */
export const resetProps = () => PROPS.forEach((d, i) => ([d.x, d.z] = PROPS_AT[i]));
/** The clothesline of each side: the posts are in DISCS. */
export const LINES = [{ x0: -24, x1: -18.6, z: 1.6 }, { x0: 24, x1: 18.6, z: -1.6 }];
/** Where each team starts: a zigzag in front of its own coop, far enough apart to read the names. */
export const spawn = (team: number, k: number) => ({ x: (team ? 1 : -1) * (k % 2 ? 13.9 : 11.5), z: (team ? -1 : 1) * (-2.85 + 1.9 * (k % 4)) });

/**
 * The ground the camera shows, and so the ground you can stand on: wide (half width `w0`) at the far edge `z0`, narrow
 * (`w1`) at the near edge `z1`. The host works it out from the real screen; until then it is a 16:9 one.
 */
export const view = { z0: -19.9, w0: 37.5, z1: 21.8, w1: 26.5 };
/** Half the width of the ground on screen at `z`. */
export const edge = (z: number) => view.w1 + ((view.w0 - view.w1) * (view.z1 - z)) / (view.z1 - view.z0);
const RIM = 0.5;
/** The edge of the screen stops everyone and everything. */
export const keepIn = (p: { x: number; z: number }) => {
  p.z = Math.max(view.z0, Math.min(view.z1 - RIM, p.z)); // z0 already leaves room for a head
  const w = edge(p.z) - RIM;
  p.x = Math.max(-w, Math.min(w, p.x));
};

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
  keepIn(p);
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

/**
 * What grows past the yards, as far out as any screen shows: spaced so you can run between, and solid like everything else.
 * The camera sees equally much of it on both sides, so it is mirrored left to right (the yards are turned half way round).
 */
export const WILD: Disc[] = [];
{
  const r = rng(12);
  for (let i = 0; i < 5000 && WILD.length < 170; i++) {
    const [x, z, k] = [-(5.8 + r() * 38), (r() * 2 - 1) * 27, r()];
    if (-x > 38 - 0.3 * z) continue; // past the edge of even a very wide screen
    if ((x > -HALF_W - 0.6 && Math.abs(z) < HALF_D + 2) || (z > 12 && k > 0.55)) continue; // not in the yards, and nothing tall right in front of the camera
    const [kind, rad] = ([["bush", 0.55, 0.3], ["banana", 0.5, 0.5], ["papaya", 0.18, 0.62], ["rambutan", 0.36, 0.76], ["tree", 0.38, 1]] as const).find((o) => k <= o[2])!;
    if (!clear(x, z, rad + 1.7) || WILD.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + rad + 1.9)) continue;
    WILD.push({ kind, x, z, r: rad }, { kind, x: -x, z, r: rad });
  }
  DISCS.push(...WILD);
}

/** Rocks this big or bigger trip you; smaller ones are only pebbles to look at. */
export const BOULDER = 0.45;

/** Is (x, z) a fair place for something random on the west side: off the road, clear of solids, coops and the spawn rows? */
const yard = (x: number, z: number, r: number, m: number) =>
  x < -(ROAD + r + 0.3) && x > -(HALF_W - 0.4 - r) && Math.abs(z) < HALF_D - 0.4 - r && clear(x, z, m) && inPen(x, z, 1.8 + r) < 0 &&
  !(x < -8.5 && x > -15.8 && Math.abs(z) < 4.2);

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
  const spots = make(6, () => 1 + rnd() * 0.8, 0.4).map((p) => ({ ...p, water: 0, mud: 0, wait: rnd() * 8 }));
  const rocks = make(12, (i) => (i < 3 ? 0.5 + rnd() * 0.3 : 0.18 + Math.pow(rnd(), 1.6) * 0.2), 0.2).map((p) => ({ ...p, tilt: rnd() * 6.28 })); // three boulders a side, the rest pebbles
  return { spots: [...spots, ...spots.map(turn)], rocks: [...rocks, ...rocks.map(turn)] };
}

/** Chickens on each side at the start; one more stands in the middle of the road. */
export const HENS_A_SIDE = 9;
/** Where the chickens start: nine in the west yards, the same nine turned round in the east, and one in the middle of the road. */
export function henSpawns(seed: number): { x: number; z: number }[] {
  const rnd = rng(seed ^ 0x5eed);
  const west: { x: number; z: number }[] = [];
  for (let i = 0; west.length < HENS_A_SIDE && i < 6000; i++) {
    const x = -(3.2 + rnd() * (HALF_W - 5.2));
    const z = (rnd() * 2 - 1) * (HALF_D - 1.5);
    if (!yard(x, z, 0.3, 0.8) || Math.hypot(x + Math.min(13.9, Math.max(11.5, -x)), z - Math.min(2.85, Math.max(-2.85, z))) < 3 || west.some((h) => Math.hypot(h.x - x, h.z - z) < 2.2)) continue;
    west.push({ x, z });
  }
  return [...west, ...west.map(turn), { x: 0, z: 0 }]; // between the two lanes: cars never touch x = 0
}

/** Where the i-th chicken in a coop roosts: a 4 x 5 grid, 0.62 m apart, so you can count a coop at a glance. */
export function penSlot(team: number, i: number) {
  const p = PENS[team];
  const r = penRect(team);
  const cx = (r.x0 + r.x1) / 2;
  const s = p.s;
  return { x: cx + s * ((i % 4) - 1.5) * 0.62, z: p.z + s * ((Math.floor(i / 4) % 5) - 2) * 0.62 };
}

/** The chance a chicken hops out of the way of a dive that starts `d` m away: none up close, at most 0.3 from far off. The golden one is harder: safe to grab only under 1.1 m, 0.85 from far off. */
export const dodgeChance = (d: number, gold = false) => (gold ? 0.85 : 0.3) * Math.min(1, Math.max(0, (d - (gold ? 1.1 : 1.6)) / 1.6));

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
