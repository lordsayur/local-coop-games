/**
 * Tambang Rush, the level as data plus pure maths (no three.js): the river, the land, the five Kampong Ayer groups, the
 * tambing (jetties), the low titi, boat handling, the current, fares, the cruise ship. x runs across the screen (land at
 * -x, the villages at +x), z down the screen (the current flows toward +z). 1 unit = 1 m. Checked by e2e/tambang-map.mjs.
 */

export const HALF_W = 50;
export const HALF_D = 28;
/** The wharf edge: land west of it. */
export const LAND_X = -40;
/** The far bank: mangrove and nipah east of it. */
export const BANK_X = 48;
/** The main channel runs from the wharf to the first row of villages; the cruise ship sails its centre line. */
export const RIVER_X1 = 10;
export const LANE_X = -14;
export const SHIP = { len: 34, wid: 8, v: 4 };

/** An axis-aligned box: centre and size along x (w) and z (d). */
export interface Box {
  x: number;
  z: number;
  w: number;
  d: number;
}
export interface Village extends Box {
  name: string;
  color: number;
}
/** Five groups of stilt houses, channels between and behind them. Their colours are never a team colour or hazard red. */
export const VILLAGES: Village[] = [
  { name: "Sikuna", color: 0xff9f43, x: 14, z: -13.5, w: 8, d: 12 },
  { name: "Kedayan", color: 0x7fd8e8, x: 14, z: 12.5, w: 8, d: 12 },
  { name: "Saba", color: 0xff8fc8, x: 34, z: -19, w: 8, d: 9 },
  { name: "Tamoi", color: 0x5fd6a4, x: 34, z: 0, w: 8, d: 9 },
  { name: "Peramu", color: 0xc9b6f2, x: 34, z: 18.5, w: 8, d: 9 },
];
export const LAND_COLOR = 0xfff3df;

/** A jetty: `x, z` is where a boat stops beside it (in the water), `pier` the solid deck, `face` the way it points (-1 west, +1 east). */
export interface Tambing {
  name: string;
  village: number; // -1 = the land
  x: number;
  z: number;
  pier: Box;
  face: number;
  color: number;
}
const PIER = 2.2; // how far a pier sticks out
const BERTH = 1.9; // from the pier's end to where a boat's centre stops
const tambing = (name: string, village: number, edge: number, z: number, face: number, color: number): Tambing => ({
  name,
  village,
  x: edge + face * (PIER + BERTH),
  z,
  pier: { x: edge + (face * PIER) / 2, z, w: PIER, d: 2.2 },
  face,
  color,
});
/** Two on the land, and every village has one on its west face and one on its east face. */
export const TAMBING: Tambing[] = [
  ...[-10, 10].map((z, i) => tambing(`Darat ${i + 1}`, -1, LAND_X, z, 1, LAND_COLOR)),
  ...VILLAGES.flatMap((v, i) => {
    const [west, east] = [[-13.2, -9.3], [12.8, 8.8], [-17, -21.4], [-2.4, 1.9], [20.4, 16.1]][i]; // z of each: beside open deck, and staggered so berths facing across a channel never meet
    return [tambing(`${v.name} W`, i, v.x - v.w / 2, west, -1, v.color), tambing(`${v.name} E`, i, v.x + v.w / 2, east, 1, v.color)];
  }),
];
/** Low walkways over the channels between groups: a boat passes under gently, a fast one hits it. */
export const TITI: Box[] = [
  { x: 31, z: -9.5, w: 1.3, d: 10 },
  { x: 37, z: 9.25, w: 1.3, d: 9.5 },
  { x: 17, z: -0.5, w: 1.3, d: 14 },
];
export const TITI_SLOW = 3.5;
export const LAND: Box = { x: (LAND_X - HALF_W - 2) / 2, z: 0, w: HALF_W - (-LAND_X) + 2, d: HALF_D * 2 + 4 };
const BANK: Box = { x: BANK_X + 5, z: 0, w: 10, d: HALF_D * 2 + 4 };
/** Boats tied up along the wharf and the decks: solid, and only there to look at. Bow along the longer side. */
export const MOORED: Box[] = [
  { x: LAND_X + 0.8, z: 0.4, w: 1.6, d: 5.6 },
  { x: LAND_X + 0.8, z: 20.5, w: 1.6, d: 5.6 },
  { x: LAND_X + 0.8, z: -21, w: 1.6, d: 5.6 },
  { x: 12.6, z: -20.3, w: 5.6, d: 1.6 },
  { x: 13.2, z: 19.3, w: 5.6, d: 1.6 },
  { x: 38.8, z: -16.9, w: 1.6, d: 4 },
  { x: 38.8, z: -2.6, w: 1.6, d: 4 },
];
/** Everything a boat bumps into, besides the edges of the field. */
export const SOLIDS: Box[] = [LAND, BANK, ...VILLAGES, ...TAMBING.map((t) => t.pier), ...MOORED];

export const inBox = (b: Box, x: number, z: number, pad = 0) => Math.abs(x - b.x) < b.w / 2 + pad && Math.abs(z - b.z) < b.d / 2 + pad;

/**
 * Push a circle out of the solids and the field's edges. Returns the normal of the last thing it touched (pointing
 * away from it), or null when it touched nothing.
 */
export function push(p: { x: number; z: number }, r: number, extra: Box[] = []): { nx: number; nz: number } | null {
  let hit: { nx: number; nz: number } | null = null;
  for (const b of extra.length ? [...SOLIDS, ...extra] : SOLIDS) {
    const cx = Math.max(b.x - b.w / 2, Math.min(b.x + b.w / 2, p.x));
    const cz = Math.max(b.z - b.d / 2, Math.min(b.z + b.d / 2, p.z));
    const dx = p.x - cx;
    const dz = p.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-9) {
      const d = Math.sqrt(d2);
      p.x = cx + (dx / d) * r;
      p.z = cz + (dz / d) * r;
      hit = { nx: dx / d, nz: dz / d };
    } else {
      // the centre is inside: out along the shortest side
      const o = [b.x + b.w / 2 - p.x, p.x - (b.x - b.w / 2), b.z + b.d / 2 - p.z, p.z - (b.z - b.d / 2)];
      const k = o.indexOf(Math.min(...o));
      hit = [{ nx: 1, nz: 0 }, { nx: -1, nz: 0 }, { nx: 0, nz: 1 }, { nx: 0, nz: -1 }][k];
      if (k === 0) p.x = b.x + b.w / 2 + r;
      else if (k === 1) p.x = b.x - b.w / 2 - r;
      else if (k === 2) p.z = b.z + b.d / 2 + r;
      else p.z = b.z - b.d / 2 - r;
    }
  }
  if (p.x > HALF_W - r) (p.x = HALF_W - r), (hit = { nx: -1, nz: 0 });
  if (p.z < -HALF_D + r) (p.z = -HALF_D + r), (hit = { nx: 0, nz: 1 });
  if (p.z > HALF_D - r) (p.z = HALF_D - r), (hit = { nx: 0, nz: -1 });
  return hit;
}
/** Open water: no solid within r. */
export const clear = (x: number, z: number, r: number) => {
  const p = { x, z };
  return !push(p, r) && Math.abs(p.x - x) < 1e-9 && Math.abs(p.z - z) < 1e-9;
};
/** The low titi a point is under, if any. */
export const titiAt = (x: number, z: number) => TITI.find((t) => inBox(t, x, z, 0.4));

/** Metres from a point to the nearest solid, negative inside one (as deep as it is in): the water art draws shallows and foam from it. */
export const shore = (x: number, z: number) => {
  let d = 99;
  for (const b of SOLIDS) {
    const [dx, dz] = [Math.abs(x - b.x) - b.w / 2, Math.abs(z - b.z) - b.d / 2];
    d = Math.min(d, Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0));
  }
  return d;
};

/** The current, m/s toward +z: strong in the main channel, lazy among the villages (where rubbish piles up). */
export const flow = (x: number) => (x < RIVER_X1 ? 0.7 : 0.22);

// --- boats ---
export const VMAX = 9.5;
export const BOOST = 13.5;
const ACCEL = 6;
const COAST = 2.6; // slowing with the stick let go
const YAW = 2.3; // fastest turn, rad/s
const GRIP = 3.2; // how quickly sideways drift dies
/** Bow and stern circles: a boat is 5.8 m long and 1.8 wide. */
export const HULL_R = 0.95;
export const HULL_OFF = 1.8;

export interface Hull {
  x: number;
  z: number;
  h: number; // heading: forward is (sin h, cos h)
  vx: number;
  vz: number;
  w: number; // yaw rate
}
export const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/**
 * One step of a boat. The stick says where to head (direction) and how hard (length); the boat swings toward it at a
 * limited rate that needs way on, keeps some of its old course as drift, and eases its speed toward `top` x throttle.
 */
export function steer(b: Hull, ix: number, iz: number, top: number, dt: number) {
  const thr = Math.min(1, Math.hypot(ix, iz));
  let fx = Math.sin(b.h);
  let fz = Math.cos(b.h);
  const way = b.vx * fx + b.vz * fz;
  let w = 0;
  if (thr > 0.15) w = Math.max(-YAW, Math.min(YAW, angDiff(Math.atan2(ix, iz), b.h) * 3.5)) * Math.min(1, 0.3 + Math.abs(way) / 3);
  b.w += (w - b.w) * Math.min(1, dt * 8);
  b.h += b.w * dt;
  fx = Math.sin(b.h);
  fz = Math.cos(b.h);
  // the old velocity in the new heading's frame: what is not ahead any more is drift
  let fwd = b.vx * fx + b.vz * fz;
  let side = b.vx * fz - b.vz * fx;
  const want = thr > 0.15 ? thr * top : 0;
  fwd += fwd < want ? Math.min(want - fwd, ACCEL * dt) : -Math.min(fwd - want, (thr > 0.15 ? ACCEL : COAST) * dt);
  side *= Math.exp(-GRIP * dt);
  b.vx = fwd * fx + side * fz;
  b.vz = fwd * fz - side * fx;
  b.x += b.vx * dt;
  b.z += (b.vz + flow(b.x) * 0.6) * dt; // the current carries you a little
}
/** Bow (+1) or stern (-1) circle centre. */
export const end = (b: Hull, s: number) => ({ x: b.x + Math.sin(b.h) * HULL_OFF * s, z: b.z + Math.cos(b.h) * HULL_OFF * s });

/** Keep a hull out of the solids: both circles pushed out, the speed into the wall mostly lost. Returns that speed. */
export function hullWalls(b: Hull, extra: Box[] = []): number {
  let worst = 0;
  for (const s of [1, -1]) {
    const c = end(b, s);
    const ox = c.x;
    const oz = c.z;
    const n = push(c, HULL_R, extra);
    if (!n) continue;
    b.x += c.x - ox;
    b.z += c.z - oz;
    const into = -(b.vx * n.nx + b.vz * n.nz);
    if (into > 0) {
      b.vx += n.nx * into * 1.3;
      b.vz += n.nz * into * 1.3;
      worst = Math.max(worst, into);
    }
  }
  return worst;
}

// --- customers ---
export const SEATS = 2;
export const BENCH_SEATS = 4;
/** Fare in B$, set by the trip's length, in half dollars: a short hop is about B$3, land to the back channel about B$8. */
export function fare(from: Tambing, to: Tambing): number {
  return Math.round((1 + Math.hypot(to.x - from.x, to.z - from.z) / 12.5) * 2) / 2;
}
/** Where a customer at `from` wants to go: another group (or the other bank), at least 28 m off. `rnd` in [0, 1). */
export function destination(from: number, rnd: number): number {
  const a = TAMBING[from];
  const ok = TAMBING.map((_, i) => i).filter((i) => TAMBING[i].village !== a.village && Math.hypot(TAMBING[i].x - a.x, TAMBING[i].z - a.z) >= 28);
  return ok[Math.floor(rnd * ok.length) % ok.length];
}
/** The tambing a boat at x, z is berthed at (within reach of its stop point), or -1. */
export const berthAt = (x: number, z: number, reach = 2.7) => TAMBING.findIndex((t) => Math.hypot(t.x - x, t.z - z) < reach);
/** The tambing nearest a swimmer. */
export const nearestTambing = (x: number, z: number) => {
  let best = 0;
  TAMBING.forEach((t, i) => Math.hypot(t.x - x, t.z - z) < Math.hypot(TAMBING[best].x - x, TAMBING[best].z - z) && (best = i));
  return best;
};
/** The AI taxis keep to open water: the land and the river face of the first row of villages. */
export const AI_STOPS = TAMBING.map((_, i) => i).filter((i) => TAMBING[i].village < 0 || (TAMBING[i].face < 0 && TAMBING[i].village < 2));

// --- the cruise ship ---
/** The ship's hull as a box, at centre z. */
export const shipBox = (z: number): Box => ({ x: LANE_X, z, w: SHIP.wid, d: SHIP.len });
/** Where it enters (dir +1 sails toward +z) and where it is gone. */
export const shipStart = (dir: number) => -dir * (HALF_D + SHIP.len / 2 + 9);
export const shipGone = (z: number, dir: number) => dir * z > HALF_D + SHIP.len / 2 + 9;
/** A wake line left behind at z, `age` s old: crossing it fast throws a passenger. */
export const inWake = (wz: number, age: number, x: number, z: number) => Math.abs(z - wz) < 0.9 && Math.abs(x - LANE_X) < SHIP.wid / 2 + 1 + age * 1.6;
export const WAKE_LIFE = 4;
export const WAKE_FAST = 3.5;

// --- rubbish ---
export type Junk = "bag" | "bottle" | "box" | "frond" | "clump" | "log" | "drum";
export const JUNK_R: Record<Junk, number> = { bag: 0.3, bottle: 0.2, box: 0.35, frond: 0.45, clump: 1.3, log: 0.7, drum: 0.45 };
export const BIG = new Set<Junk>(["log", "drum"]);
/** A random new piece of rubbish, mostly small. */
export const junkKind = (r: number): Junk => (["bag", "bag", "bottle", "bottle", "box", "frond", "frond", "clump", "log", "drum"] as Junk[])[Math.floor(r * 10) % 10];
/** Where a new piece enters upstream (top edge), thicker toward the villages: x from r in [0, 1). */
export const junkX = (r: number) => {
  const lanes = [[LAND_X + 2, RIVER_X1 - 1, 1], [19, 29, 1.2], [39.8, BANK_X - 1, 1.2]] as const; // the river, then the two back channels
  const total = lanes.reduce((s, l) => s + (l[1] - l[0]) * l[2], 0);
  let u = r * total;
  for (const [a, b, k] of lanes) {
    if (u < (b - a) * k) return a + u / k;
    u -= (b - a) * k;
  }
  return 0;
};
