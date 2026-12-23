/**
 * Tambang Rush, the level as data plus pure maths (no three.js): the river, the land, the five Kampong Ayer villages, the
 * tambing (jetties), the low titi, boat handling, the current, fares, the cruise ship. x runs across the screen (land at
 * -x, the far bank at +x), z down the screen (the current flows toward +z). 1 unit = 1 m. Checked by e2e/tambang-map.mjs.
 */

/** The near edge of the river on screen is HALF_W to either side; the camera sees wider further off, and the far bank follows it. */
export const HALF_W = 50;
export const HALF_D = 40;
/** The wharf edge: land west of it. */
export const LAND_X = -43;
/** The far bank slants away with the camera's view: mangrove and nipah east of this line. */
export const BANK_K = 0.28;
export const bankX = (z: number) => 58 - BANK_K * z;
/** The cruise ship sails this line, close to the town; the villages have the rest of the river. */
export const LANE_X = -25;
export const SHIP = { len: 20, wid: 4.7, v: 4 };

/** An axis-aligned box: centre and size along x (w) and z (d). */
export interface Box {
  x: number;
  z: number;
  w: number; // full size along x / z
  d: number;
}
export type Building = "house" | "shop" | "surau" | "school" | "shed" | "racks";
/** A deck on stilts with one building, pushed to `side` (-1 west, +1 east): the other side is open deck, where the tambing and the titi start. */
export interface Deck extends Box {
  side: number;
  kind: Building;
}
/** Somewhere a customer can ask for. Its colour (never a team colour or hazard red) and its mark are on its sign, its jetties and every customer who wants to go there. */
export interface Place {
  name: string;
  mark: string;
  color: number;
  decks: Deck[];
  sign: [x: number, y: number, z: number];
}
const DECK_W = 8;
const DECK_D = 6;
const GAP = 9; // open water between the two decks of a village, under its titi
/** A village: two decks well apart, joined by a low titi at x, z. `f` +1: the north deck stands to the west and faces east; -1: the other way round. */
const village = (name: string, mark: string, color: number, x: number, z: number, f: number, north: Building, south: Building): Place => {
  const deck = (n: number, kind: Building): Deck => ({ x: x + n * f * 2.7, z: z + (n * (GAP + DECK_D)) / 2, w: DECK_W, d: DECK_D, side: n * f, kind });
  return { name, mark, color, decks: [deck(-1, north), deck(1, south)], sign: [x - f * 5.4, 6.4, z - (GAP + DECK_D) / 2] };
};
/** Five villages, spread over the whole river. */
export const VILLAGES: Place[] = [
  village("Sikuna", "▲", 0xff9f43, -3, -21.5, 1, "house", "shop"),
  village("Kedayan", "■", 0x7fd8e8, 2, 23, -1, "surau", "house"),
  village("Saba", "●", 0xff8fc8, 23, -8, -1, "shed", "house"),
  village("Tamoi", "◆", 0x5fd6a4, 50, -22.5, -1, "school", "house"),
  village("Peramu", "★", 0xc9b6f2, 36, 25.5, 1, "house", "racks"),
];
/** Everywhere a customer can go: the villages, then the town (`TOWN`). */
export const TOWN = VILLAGES.length;
export const PLACES: Place[] = [...VILLAGES, { name: "Darat", mark: "♥\uFE0E", color: 0xfff3df, decks: [], sign: [LAND_X - 4.6, 6, -1] }];

/** A jetty: `x, z` is where a boat stops beside it (in the water), `pier` the solid deck, `face` the way it points (-1 west, +1 east). */
export interface Tambing {
  place: number; // in PLACES
  x: number;
  z: number;
  pier: Box;
  face: number;
}
const PIER = 2.2; // how far a pier sticks out
const BERTH = 1.9; // from the pier's end to where a boat's centre stops
const tambing = (place: number, edge: number, z: number, face: number): Tambing => ({ place, x: edge + face * (PIER + BERTH), z, pier: { x: edge + (face * PIER) / 2, z, w: PIER, d: 2.2 }, face });
/** Two on the land, and one on the open side of every deck: each place has two, and either will do. */
export const TAMBING: Tambing[] = [
  ...[-17, 15].map((z) => tambing(TOWN, LAND_X, z, 1)),
  ...VILLAGES.flatMap((v, i) => v.decks.map((d) => tambing(i, d.x - (d.side * d.w) / 2, d.z, -d.side))),
];
/** Low walkways between the two decks of each village: a boat passes under gently, a fast one hits it. */
export const TITI: Box[] = VILLAGES.map((v) => ({ x: (v.decks[0].x + v.decks[1].x) / 2, z: (v.decks[0].z + v.decks[1].z) / 2, w: 1.3, d: GAP }));
export const TITI_SLOW = 3.5;
export const LAND: Box = { x: LAND_X - 30, z: 0, w: 60, d: HALF_D * 2 + 4 };
/** Boats tied up along the wharf and behind some of the houses: solid, and only there to look at. Bow along the longer side. */
export const MOORED: Box[] = [
  { x: LAND_X + 0.8, z: -1.5, w: 1.6, d: 5.6 },
  { x: LAND_X + 0.8, z: 25, w: 1.6, d: 5.6 },
  { x: LAND_X + 0.8, z: -28, w: 1.6, d: 5.6 },
  ...[[0, 1, 1], [1, 0, -1], [2, 0, -1], [4, 1, 1]].map(([v, k, n]): Box => {
    const d = VILLAGES[v].decks[k];
    return { x: d.x + d.side * 1.2, z: d.z + n * (d.d / 2 + 0.95), w: 5.4, d: 1.6 }; // along the back or the front of its deck
  }),
];
/** Everything a boat bumps into, besides the far bank and the edges of the screen. */
export const SOLIDS: Box[] = [LAND, ...VILLAGES.flatMap((v) => v.decks), ...TAMBING.map((t) => t.pier), ...MOORED];

const BANK_L = Math.hypot(1, BANK_K);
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
  const over = (p.x - bankX(p.z)) / BANK_L + r; // how far past the slanted bank
  if (over > 0) (p.x -= over / BANK_L), (p.z -= (over * BANK_K) / BANK_L), (hit = { nx: -1 / BANK_L, nz: -BANK_K / BANK_L });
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
  let d = (bankX(z) - x) / BANK_L;
  for (const b of SOLIDS) {
    const [dx, dz] = [Math.abs(x - b.x) - b.w / 2, Math.abs(z - b.z) - b.d / 2];
    d = Math.min(d, Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0));
  }
  return d;
};

/** The current, m/s toward +z: strong along the town, lazy among the villages (where rubbish piles up). */
export const flow = (x: number) => (x < -12 ? 0.7 : 0.35);

// --- boats ---
export const VMAX = 9.5;
export const BOOST = 13.5;
const ACCEL = 6;
const COAST = 2.6; // slowing with the stick let go
const BRAKE = 13; // ...and with the brake held: from full speed to a stop in about 4 m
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
 * `brake` stops it dead whatever the stick says (it still turns), and holds it against the current.
 */
export function steer(b: Hull, ix: number, iz: number, top: number, dt: number, brake = false) {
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
  const want = thr > 0.15 && !brake ? thr * top : 0;
  fwd += fwd < want ? Math.min(want - fwd, (brake ? BRAKE : ACCEL) * dt) : -Math.min(fwd - want, (brake ? BRAKE : thr > 0.15 ? ACCEL : COAST) * dt);
  side *= Math.exp(-(brake ? GRIP * 2 : GRIP) * dt);
  b.vx = fwd * fx + side * fz;
  b.vz = fwd * fz - side * fx;
  b.x += b.vx * dt;
  b.z += (b.vz + (brake ? 0 : flow(b.x) * 0.6)) * dt; // the current carries you a little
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
/** From a tambing to the nearer of a place's two. */
export const tripTo = (from: Tambing, place: number) => Math.min(...TAMBING.filter((t) => t.place === place).map((t) => Math.hypot(t.x - from.x, t.z - from.z)));
/** Fare in B$, set by the trip's length, in half dollars: a short hop is about B$3, right across the river about B$8. */
export const fare = (from: Tambing, place: number) => Math.round((1 + tripTo(from, place) / 12.5) * 2) / 2;
/** Where a customer at tambing `from` wants to go: any other place at least 20 m off (an index into PLACES). `rnd` in [0, 1). */
export function destination(from: number, rnd: number): number {
  const ok = PLACES.map((_, i) => i).filter((i) => i !== TAMBING[from].place && tripTo(TAMBING[from], i) >= 20);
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
/** Where a new piece enters upstream (the top edge), anywhere from bank to bank: r in [0, 1). */
export const junkX = (r: number) => LAND_X + 2 + r * (bankX(-HALF_D) - LAND_X - 5);
