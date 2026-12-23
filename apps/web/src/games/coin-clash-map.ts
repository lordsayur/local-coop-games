// Coin Clash level: a knee-deep river (Kampong Ayer) where everything worth having stands on a platform. Pure data
// and maths (no three.js), so the host stays about rendering and this stays checkable (e2e/coin-map.mjs).
//
// Each side has three ways up to the crown at the back, the risk set by the jump, never by luck:
// - the edge road (long, easy): HOME, the punch-wall ledge, three towers (2.4, 3.2, 4.0), then the team bridge;
// - the beam (short, hard): a low deck, a post, a 5.6 m balance beam, a post, a skip jump onto the crown;
// - the middle course (shared): two giant takraw balls, the hammer bridge, the balai, the crown and its hub.
// A fall is a splash, never a daze: wade to one of the seven low decks (0.8, with stairs) and climb back.
// Jumps follow the camera: precision along x (left-right on screen), depth jumps 1.5 m or less onto deep landings.
// The numbers come from the jump table in the plan; e2e/coin-map.mjs keeps them honest.

export const HALF_W = 15;
export const HALF_D = 11;
export const RADIUS = 0.45;
export const STEP = 0.36; // walk straight up anything this low: stair steps, plates
export const FOOT = 0.2; // you still stand on an edge while your centre is this far past it
export const HEAD = 1.7; // standing on someone's head puts your feet this high above theirs
export const BODY = 1.8; // how tall a player is, for walls: a beam at 1.6 is a wall to someone wading under it
export const TIER = 0.8;
// movement: the host runs these, the check simulates jumps with them
export const SPEED = 6;
export const GRIP = 30; // how fast you reach the stick's speed on the ground (1/s)...
export const AIR = 4; // ...and in the air: a jump is a commitment
export const GRAVITY = 22;
export const JUMP = 9; // peak 1.84 above the floor (2.2 with the step-up), about 5.5 m of air at full speed
export const WATER = 0.3; // the river's surface; its bed is y = 0
export const WET = 0.2; // feet lower than this are wading
export const WADE = 0.5; // speed while wading
export const WATER_JUMP = 6.5; // out of the water you climb 0.96 + STEP: onto a 0.8 deck, never a 1.6 top

export type Kind = "block" | "stairs" | "beam" | "bridge" | "plate" | "ball";
export type Dir = "+x" | "-x" | "+z" | "-z";
export interface Block {
  id: string;
  kind: Kind;
  x: number;
  z: number;
  w: number; // size along x (a round piece: its diameter)
  d: number; // size along z
  h: number; // top
  t?: number; // thickness, for things that float (beams, bridges); default: down to the river bed
  round?: boolean; // a disc
  noTop?: boolean; // nothing stands on it (the punch wall)
  gate?: number; // a team bridge or its plate: 0 west, 1 east
  rec?: boolean; // a low deck to climb back onto out of the river
  dir?: Dir; // stairs: the way they climb
}

const box = (id: string, kind: Kind, x0: number, x1: number, z0: number, z1: number, h: number, o: Partial<Block> = {}): Block => ({
  id,
  kind,
  x: (x0 + x1) / 2,
  z: (z0 + z1) / 2,
  w: Math.abs(x1 - x0),
  d: Math.abs(z1 - z0),
  h,
  ...o,
});
const disc = (id: string, x: number, z: number, r: number, h: number): Block => ({ id, kind: "block", x, z, w: 2 * r, d: 2 * r, h, round: true });
/** A giant takraw ball: 0.9 m from its middle, centre 0.7 up, so its top is 1.6. */
const ball = (id: string, x: number, z: number): Block => ({ id, kind: "ball", x, z, w: 1.8, d: 1.8, h: 1.6, round: true });

// the west half; the east is the same turned round (x -> -x)
const WEST: Block[] = [
  box("HOME", "block", -14.5, -10.5, 7.5, 10.5, 0.8, { rec: true }), // where you start
  box("HOME_STAIRS", "stairs", -10.5, -8.9, 8.9, 10.1, 0.8, { dir: "-x" }),
  box("JETI", "block", -11, -9, 5.5, 7.5, 1.6), // a hop up from HOME; the middle course starts here
  ball("BALL1", -6.4, 6.5),
  ball("BALL2", -3.8, 6.5),
  box("LEDGE", "block", -14, -12.8, -1.25, 6, 1.6), // the edge road, along the punch wall
  box("WALL", "block", -14.7, -14, -1.25, 6, 3, { noTop: true }),
  box("SIDE2", "block", -14.5, -12.5, -5.25, -2.75, 2.4),
  box("SIDE3", "block", -14.5, -12, -9.25, -6.75, 3.2), // the bridge head
  box("SIDE4", "block", -10.5, -8.5, -11, -9.2, 4), // the edge road's top; a daring leap from here reaches the crown
  box("BRIDGE", "bridge", -12, -2.9, -8.6, -7.4, 3.2, { t: 0.16, gate: 0 }), // 9 m: runs while its plate is down
  box("JETTY_M", "block", -7.5, -5.5, 2, 4, 0.8, { rec: true }),
  box("JETTY_M_STAIRS", "stairs", -9.1, -7.5, 2.4, 3.6, 0.8, { dir: "+x" }),
  box("P1", "block", -4.7, -3.3, 2, 3.4, 1.6),
  box("BEAM", "beam", -4.15, -3.85, -3.6, 2, 1.6, { t: 0.16 }), // the balance beam: you stand while within 0.35 of its line
  box("P2", "block", -4.7, -3.3, -5, -3.6, 1.6),
  box("JETTY_B", "block", -12, -10, -5.5, -4.3, 0.8, { rec: true }), // the rock pile; a +1.6 hop up to SIDE2
  box("JETTY_B_STAIRS", "stairs", -11.6, -10.4, -4.3, -2.7, 0.8, { dir: "-z" }),
  box("PLATE", "plate", -8.55, -7.45, -6.05, -4.95, 0.35, { gate: 0 }),
];
const CENTRE: Block[] = [
  box("TUGU", "block", -1.2, 1.2, 5.5, 7.5, 1.6),
  box("JETTY_F", "block", -1.2, 1.2, 9, 10.2, 0.8, { rec: true }),
  box("JETTY_F_STAIRS_W", "stairs", -2.8, -1.2, 9, 10.2, 0.8, { dir: "+x" }),
  box("JETTY_F_STAIRS_E", "stairs", 1.2, 2.8, 9, 10.2, 0.8, { dir: "-x" }),
  box("HBRIDGE", "bridge", -0.4, 0.4, -2, 5.5, 1.6, { t: 0.2 }), // the hammer bridge
  box("BALAI", "block", -1.5, 1.5, -3.8, -2, 1.6),
  disc("CROWN", 0, -8, 3, 3.2), // the summit, its back rim on the back fence
  disc("HUB", 0, -8, 0.9, 4),
];
const flip = (d?: Dir): Dir | undefined => (d === "+x" ? "-x" : d === "-x" ? "+x" : d);
export const BLOCKS: Block[] = [
  ...WEST.map((o) => ({ ...o, id: `${o.id}_W` })),
  ...WEST.map((o) => ({ ...o, id: `${o.id}_E`, x: -o.x, dir: flip(o.dir), gate: o.gate === undefined ? undefined : 1 })),
  ...CENTRE,
];
/** A piece by its id (`SIDE3_W`, `CROWN`...). */
export const piece = (id: string) => {
  const o = BLOCKS.find((b) => b.id === id);
  if (!o) throw new Error(`no piece ${id}`);
  return o;
};
export const GATES = [piece("BRIDGE_W"), piece("BRIDGE_E")];
export const PLATES = [piece("PLATE_W"), piece("PLATE_E")];
export const HOMES = [piece("HOME_W"), piece("HOME_E")];
export const BALLS = BLOCKS.filter((o) => o.kind === "ball");

/** Seconds a coin of each value takes to come back after it is taken. */
export const RESPAWN: Record<number, number> = { 2: 6, 5: 10, 10: 15 };
const WEST_SPOTS: [string, number, number, number][] = [
  ["JETI", -10, 6.5, 2],
  ["P1", -4, 2.7, 2],
  ["BALL2", -3.8, 6.5, 5],
  ["LEDGE", -13.4, 1.6, 5], // halfway along the punch wall
  ["BEAM", -4, -0.8, 5], // halfway along the beam
  ["P2", -4, -4.3, 5],
  ["SIDE2", -13.5, -4, 5],
  ["SIDE3", -13.25, -8, 5],
  ["SIDE4", -9.5, -10.1, 10],
  ["BRIDGE", -7.45, -8, 10], // hangs over the water until the bridge runs
];
/** Every coin spot (`on`: the piece it sits on). Value by height and risk; none on HOME, none hidden from the camera. */
export const SPOTS: { on: string; x: number; z: number; v: number }[] = [
  ...WEST_SPOTS.flatMap(([on, x, z, v]) => [
    { on: `${on}_W`, x, z, v },
    { on: `${on}_E`, x: -x, z, v },
  ]),
  { on: "TUGU", x: 0, z: 6.5, v: 2 },
  { on: "HBRIDGE", x: 0, z: 1.9, v: 5 }, // between the hammers
  { on: "BALAI", x: 0, z: -2.9, v: 2 },
  { on: "CROWN", x: 0, z: -5.9, v: 10 }, // 2.1 out from the middle, clear of the strip the hub hides
  { on: "CROWN", x: -1.82, z: -9.05, v: 10 },
  { on: "CROWN", x: 1.82, z: -9.05, v: 10 },
  { on: "HUB", x: 0, z: -8, v: 10 },
];

export const OPEN = [1, 1];
export const CLOSED = [0, 0];

/** Stairs are four steps for the physics (the art draws one piece), the lowest at the low end, climbing toward `dir`. */
const steps = (o: Block): Block[] => {
  const alongX = o.dir === "+x" || o.dir === "-x";
  const run = alongX ? o.w : o.d;
  const up = o.dir === "+x" || o.dir === "+z" ? 1 : -1;
  return [0, 1, 2, 3].map((i) => {
    const c = up * (run / 8 + (run / 4) * i - run / 2);
    return { id: o.id, kind: "block", x: alongX ? o.x + c : o.x, z: alongX ? o.z : o.z + c, w: alongX ? run / 4 : o.w, d: alongX ? o.d : run / 4, h: (o.h / 4) * (i + 1) };
  });
};

let cacheKey = "";
let cache: Block[] = [];
/** The solid pieces, each team bridge run out `gates[i]` of the way (0..1) from its tower. Do not change the result. */
export const solids = (gates: readonly number[] = OPEN): Block[] => {
  const key = gates.join();
  if (key === cacheKey) return cache;
  cacheKey = key;
  return (cache = BLOCKS.flatMap((o) => {
    if (o.kind === "stairs") return steps(o);
    if (o.kind !== "bridge" || o.gate === undefined) return [o];
    const f = gates[o.gate] ?? 0;
    if (f <= 0.01) return [];
    const w = o.w * f; // it grows from its outer end: the tower away from the middle
    return [{ ...o, w, x: o.x + (Math.sign(o.x) * (o.w - w)) / 2 }];
  }));
};

const bottom = (o: Block) => (o.t ? o.h - o.t : 0);

/** Distance from a point to a piece's footprint (0 inside). */
export const gapTo = (o: Block, x: number, z: number) =>
  o.round
    ? Math.max(0, Math.hypot(x - o.x, z - o.z) - o.w / 2)
    : Math.hypot(x - Math.min(Math.max(x, o.x - o.w / 2), o.x + o.w / 2), z - Math.min(Math.max(z, o.z - o.d / 2), o.z + o.d / 2));

export const CAP = 0.6; // a takraw ball holds you only this near its top: land off it and you slip
/** The height of a ball's top under (x, z), or -1 off its cap. */
const capAt = (o: Block, x: number, z: number) => {
  const r = o.w / 2;
  const d = Math.hypot(x - o.x, z - o.z);
  return d <= CAP ? o.h - r + Math.sqrt(r * r - d * d) : -1;
};

/** Height of the floor under feet at (x, y, z): the highest top below the feet (or a step up); 0 is the river bed. */
export const floorAt = (x: number, z: number, y: number, gates: readonly number[] = OPEN) => {
  let g = 0;
  for (const o of solids(gates)) {
    if (o.noTop) continue;
    const top = o.kind === "ball" ? capAt(o, x, z) : gapTo(o, x, z) < FOOT ? o.h : -1;
    if (top > g && top <= y + STEP) g = top;
  }
  return g;
};

/** Keep a body (feet at y, BODY tall) out of the sides of whatever it overlaps in height. Returns the push-out normal, if any. */
export const walls = (p: { x: number; y: number; z: number }, gates: readonly number[] = OPEN, r = RADIUS) => {
  let nx = 0;
  let nz = 0;
  if (p.x < -HALF_W + r) (p.x = -HALF_W + r), (nx = 1);
  if (p.x > HALF_W - r) (p.x = HALF_W - r), (nx = -1);
  if (p.z < -HALF_D + r) (p.z = -HALF_D + r), (nz = 1);
  if (p.z > HALF_D - r) (p.z = HALF_D - r), (nz = -1);
  for (const o of solids(gates)) {
    if (o.kind === "ball") {
      if (p.y >= o.h - o.w / 2 + 0.2) continue; // above its waist a ball does not wall you: it shoves you off (ballSlip)
    } else if (p.y >= (o.noTop ? o.h : o.h - STEP) || p.y + BODY <= bottom(o)) continue; // on top (or stepping up), or passing under
    let dx = p.x - o.x;
    let dz = p.z - o.z;
    let reach = r + o.w / 2;
    if (!o.round) {
      dx = p.x - Math.min(Math.max(p.x, o.x - o.w / 2), o.x + o.w / 2);
      dz = p.z - Math.min(Math.max(p.z, o.z - o.d / 2), o.z + o.d / 2);
      reach = r;
    }
    const dist = Math.hypot(dx, dz);
    if (dist < reach && dist > 0) {
      p.x += (dx / dist) * (reach - dist);
      p.z += (dz / dist) * (reach - dist);
      nx = dx / dist;
      nz = dz / dist;
    }
  }
  return nx || nz ? [nx, nz] : undefined;
};

/** Feet on a takraw ball but off its cap: the way it shoves you off (outward), else undefined. */
export const ballSlip = (p: { x: number; y: number; z: number }) => {
  for (const o of BALLS) {
    const dx = p.x - o.x;
    const dz = p.z - o.z;
    const d = Math.hypot(dx, dz);
    if (d > CAP && d < o.w / 2 + 0.25 && p.y > o.h - o.w / 2 + 0.2 && p.y < o.h + 0.05) return [dx / d, dz / d] as const;
  }
  return undefined;
};

/** Is the straight line from the camera `c` to the point `p` cut by a piece? (slab test on each box; a disc as a box between its inner and outer squares) */
export const hides = (c: { x: number; y: number; z: number }, p: { x: number; y: number; z: number }, gates: readonly number[] = OPEN) =>
  solids(gates).some((o) => {
    let t0 = 0;
    let t1 = 0.97; // stop just short of the player
    const hw = o.round ? o.w * 0.425 : o.w / 2;
    const hd = o.round ? o.d * 0.425 : o.d / 2;
    const lo = [o.x - hw + 0.02, bottom(o) + 0.02, o.z - hd + 0.02];
    const hi = [o.x + hw - 0.02, o.h - 0.02, o.z + hd - 0.02];
    const a = [c.x, c.y, c.z];
    const d = [p.x - c.x, p.y - c.y, p.z - c.z];
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-9) {
        if (a[i] < lo[i] || a[i] > hi[i]) return false;
        continue;
      }
      const u = (lo[i] - a[i]) / d[i];
      const v = (hi[i] - a[i]) / d[i];
      t0 = Math.max(t0, Math.min(u, v));
      t1 = Math.min(t1, Math.max(u, v));
      if (t0 > t1) return false;
    }
    return true;
  });

// --- Wipeout obstacles: each is a pure function of round time `t` (seconds), so a check can prove a run is makeable ---
// A hit is a knock through the same channel as a push (kx/kz speed, a hop vy, off-balance seconds): nothing can pin or crush you.

export interface Knock {
  kx: number;
  kz: number;
  vy: number;
  stagger: number;
  what: "sweep" | "hammer" | "punch" | "slip";
  note: string;
}
/** Seconds you are safe after any obstacle hit. */
export const COOL = 0.6;

// the sweeper: one padded arm turning over the crown (r 0.9 to 3.0), a little faster after sunset
export const CROWN_C = { x: 0, z: -8 };
export const SWEEP = { from: 0.9, to: 3.0, reach: 0.575, low: 1.65, high: 3.75, day: 4.5, night: 3.6, at: 80, ramp: 2, K: 15, vy: 5 };
/** The arm's angle (radians; 0 points +x, turning toward +z): the integral of its speed, which ramps up over `SWEEP.ramp` s from `fast`. */
export const sweepAngle = (t: number, fast = SWEEP.at) => {
  const w1 = (2 * Math.PI) / SWEEP.day;
  const w2 = (2 * Math.PI) / SWEEP.night;
  if (t <= fast) return w1 * t;
  const u = Math.min(t - fast, SWEEP.ramp);
  const a = w1 * fast + w1 * u + ((w2 - w1) / (2 * SWEEP.ramp)) * u * u;
  return t - fast <= SWEEP.ramp ? a : a + w2 * (t - fast - SWEEP.ramp);
};
const segDist = (px: number, pz: number, ax: number, az: number, bx: number, bz: number) => {
  const dx = bx - ax;
  const dz = bz - az;
  const u = Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - (ax + u * dx), pz - (az + u * dz));
};
export const sweepHit = (t: number, p: { x: number; y: number; z: number }, fast = SWEEP.at): Knock | null => {
  if (p.y <= SWEEP.low || p.y >= SWEEP.high) return null; // over the arm (a jump), or under it
  const a = sweepAngle(t, fast);
  const c = Math.cos(a);
  const s = Math.sin(a);
  const x0 = CROWN_C.x + c * SWEEP.from;
  const z0 = CROWN_C.z + s * SWEEP.from;
  const x1 = CROWN_C.x + c * SWEEP.to;
  const z1 = CROWN_C.z + s * SWEEP.to;
  if (segDist(p.x, p.z, x0, z0, x1, z1) >= SWEEP.reach) return null;
  return { kx: -s * SWEEP.K, kz: c * SWEEP.K, vy: SWEEP.vy, stagger: 0.5, what: "sweep", note: "Swept!" }; // along the way the arm is turning
};

// the hammers over the hammer bridge: two padded cube heads on rods, swinging across it (x), a quarter turn apart
export const HAMMER = { z: [3.6, 0.2], phase: [0, Math.PI / 2], T: 3.2, amp: (55 * Math.PI) / 180, rod: 2.6, pivot: 5.1, half: 0.4, K: 18, vy: 6 };
export const hammerAt = (i: number, t: number) => {
  const w = (2 * Math.PI) / HAMMER.T;
  const ph = w * t + HAMMER.phase[i];
  const a = HAMMER.amp * Math.sin(ph);
  const da = HAMMER.amp * w * Math.cos(ph); // angular speed
  return { a, x: HAMMER.rod * Math.sin(a), y: HAMMER.pivot - HAMMER.rod * Math.cos(a), vx: HAMMER.rod * Math.cos(a) * da };
};
export const hammerHit = (t: number, p: { x: number; y: number; z: number }): Knock | null => {
  for (let i = 0; i < 2; i++) {
    const h = hammerAt(i, t);
    if (Math.abs(p.z - HAMMER.z[i]) >= HAMMER.half + RADIUS) continue;
    if (Math.abs(p.x - h.x) >= HAMMER.half + RADIUS) continue;
    if (p.y >= h.y + HAMMER.half || p.y + BODY <= h.y - HAMMER.half) continue;
    const dir = Math.abs(h.vx) < 0.3 ? Math.sign(p.x - h.x) || 1 : Math.sign(h.vx); // the way the head is going
    return { kx: dir * HAMMER.K, kz: 0, vy: HAMMER.vy, stagger: 0.6, what: "hammer", note: "Bonk!" };
  }
  return null;
};

// the punch wall: four padded pistons along each ledge, a 3 s cycle, each 0.45 s after the last (a wave toward the back)
export const PISTON = { z: [4.2, 2.45, 0.7, -1.05], face: 14, T: 3, offset: 0.45, stroke: 1.1, lo: 2.0, hi: 2.7, half: 0.4, K: 15, vy: 4 };
/** Piston i's face push-out `e` (m, negative while it pulls back) and its phase at time t. */
export const pistonAt = (i: number, t: number) => {
  const u = (((t - i * PISTON.offset) % PISTON.T) + PISTON.T) % PISTON.T;
  if (u < 1.5) return { e: 0, phase: "rest" as const };
  if (u < 2.1) return { e: -0.2 * Math.sin(((u - 1.5) / 0.6) * (Math.PI / 2)), phase: "wind" as const }; // pulls back, lamp red, a creak
  if (u < 2.2) return { e: -0.2 + ((u - 2.1) / 0.1) * (PISTON.stroke + 0.2), phase: "punch" as const };
  if (u < 2.5) return { e: PISTON.stroke, phase: "hold" as const };
  return { e: PISTON.stroke * (1 - (u - 2.5) / 0.5), phase: "back" as const };
};
export const punchHit = (t: number, p: { x: number; y: number; z: number }): Knock | null => {
  const side = p.x < 0 ? 1 : -1; // the east wall is the west turned round
  const x = p.x * -side; // how far you are from the middle, as if this were the west wall: its face is at PISTON.face - e
  if (p.y >= PISTON.hi || p.y + BODY <= PISTON.lo) return null;
  for (let i = 0; i < PISTON.z.length; i++) {
    const k = pistonAt(i, t);
    if (k.phase !== "punch" && k.phase !== "hold") continue;
    if (Math.abs(p.z - PISTON.z[i]) >= PISTON.half + RADIUS) continue;
    if (x < PISTON.face && x + RADIUS > PISTON.face - k.e) return { kx: side * PISTON.K, kz: 0, vy: PISTON.vy, stagger: 0.5, what: "punch", note: "Punched!" };
  }
  return null;
};
