/**
 * Kikik: the rules as data and pure maths, no drawing (Brunei's kite game: whose string gets cut?). Fliers walk a field at
 * the bottom of the screen, their kites fly beyond them: the wind blows away from the camera (-z), more or less to one side.
 * Metres, seconds, radians. The checks (`e2e/kikik-map.mjs`) play it without a browser.
 */

export interface V3 {
  x: number;
  y: number;
  z: number;
}
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export const ROUND = 180;
export const RELAUNCH = 5; // seconds on the ground after a cut
export const SAFE = 2.5; // a kite going up (and every kite at the start) cannot touch or be touched
export const FIELD = { x: 13, z0: -5.5, z1: 4.5 }; // where a flier may walk
export const WALK = 4.5;
/** The one camera: `y`, `z` where it stands on a wide screen, looking up by `pitch`: fliers along the bottom, sky above. */
export const CAM = { y: 5, z: 32, fov: 49, pitch: 0.17 };
export const HAND = 2.5; // the string leaves the hand this high (figures are drawn a little over life size)
/** String out, m. It starts at START; MAX is the whole spool, so nobody can let out for ever. */
export const MIN = 9;
export const START = 17;
export const MAX = 28;
export const PULL = 2.6; // m/s
export const GIVE = 3.6;

// ---------------------------------------------------------------- the wind

/** Three layers of wind over each other: `top` is where each ends, `flag` the height of its flag, v0-v1 its strengths (m/s). */
export const LAYERS = [
  { name: "Low", top: 11.5, flag: 8, v0: 3, v1: 5.5 },
  { name: "Middle", top: 18.5, flag: 15, v0: 4, v1: 7.5 },
  { name: "High", top: 99, flag: 22, v0: 5.5, v1: 9.5 }, // the wind grows with height (over land, about height to the power 1/7; here much more, to be felt)
];
export const SWING = 0.95; // the most a layer blows to the side of straight away, radians
/** `a`: which way it blows, 0 = straight away from the camera, + = to the right; `v` m/s. Both glide to `ta`, `tv`; new ones every `t` s. */
export interface Wind {
  a: number;
  v: number;
  ta: number;
  tv: number;
  t: number;
}
const BLEND = 1.2; // half the height over which one layer turns into the next
export function windAt(w: Wind[], y: number): { a: number; v: number } {
  let { a, v } = w[0];
  for (let i = 1; i < w.length; i++) {
    const u = clamp((y - LAYERS[i - 1].top + BLEND) / (2 * BLEND), 0, 1);
    const k = u * u * (3 - 2 * u);
    a += (w[i].a - a) * k;
    v += (w[i].v - v) * k;
  }
  return { a, v };
}
/** Neighbouring layers never blow the same way: changing height always moves the kite sideways. */
export function gust(w: Wind[], i: number, rnd: () => number) {
  const L = LAYERS[i];
  const near = [w[i - 1], w[i + 1]].filter(Boolean);
  let a = 0;
  for (let n = 0; n < 12; n++) {
    a = (rnd() * 2 - 1) * SWING;
    if (near.every((o) => Math.abs(o.ta - a) > 0.45)) break;
  }
  Object.assign(w[i], { ta: a, tv: L.v0 + rnd() * (L.v1 - L.v0), t: 14 + rnd() * 12 });
}
export function winds(rnd: () => number): Wind[] {
  const w = LAYERS.map((_, i) => ({ a: 0, v: 5, ta: i % 2 ? 9 : -9, tv: 5, t: 0 }));
  w.forEach((o, i) => (gust(w, i, rnd), (o.a = o.ta), (o.v = o.tv)));
  return w;
}

// ---------------------------------------------------------------- the string

export const POINTS = 25; // samples along a string, the kite first
/** The string's thickness is kept per metre OF STRING, counted from the kite: pull in and the worn part comes back to your hand. */
export const CELLS = MAX + 1;
/** Rubbing: thickness lost per second at a touch = WEAR * (REST + how fast both strings run through it, m/s) / (1 + COOL * its own speed). A new string is 1 thick. */
export const WEAR = 0.09;
export const REST = 0.8;
const COOL = 0.25; // how much less a string takes per m/s of its own speed
const RUN_MAX = 6;
/** Strings that cross on the screen touch only when they are also this near each other in depth, m; else one passes over the other. Once touching they cling a little longer. */
export const CATCH = 2.5;
const CLING = 1;
/** A kite left alone (no walking, no string work) sinks where the wind is weaker than HOLD m/s, the weaker the faster; it lands after about 1 / (SINK * what is missing) s. */
export const HOLD = 7;
export const SINK = 0.018;
export const LIFT = 0.45; // of the way back up, per second of walking or working the string

export interface Flier {
  id: string;
  team: number; // -1: everyone for themselves
  x: number;
  z: number;
  vx: number;
  vz: number;
  kite: V3;
  len: number; // string out
  thick: number[]; // CELLS of 0..1
  line: V3[]; // POINTS, as drawn and as it touches
  sink: number; // 0 flying as the wind has it .. 1 on the ground
  slack: number; // 0 taut .. 1 loose
  up: boolean; // in the air
  t: number; // on the ground: seconds until it goes up again
  rise: boolean; // going up by itself, until START or a button
  safe: number;
  cuts: number;
  lost: number;
  // hands on the controls
  ix: number;
  iz: number;
  pull: boolean;
  give: boolean;
}
export interface Touch {
  a: Flier;
  b: Flier;
  da: number; // metres of string from a's kite to the touch
  db: number;
  ra: number; // how fast each string runs through it, m/s
  rb: number;
  at: V3; // on a's string
  t: number; // how long they have been touching
}
export type Ev = { type: "touch"; touch: Touch } | { type: "cut"; who: Flier; by: Flier; at: V3; d: number } | { type: "launch"; who: Flier } | { type: "land"; who: Flier };
export interface World {
  wind: Wind[];
  fliers: Flier[];
  touches: Map<string, Touch>;
  misses: { a: Flier; b: Flier; at: V3; gap: number }[]; // crossed on the screen, but one passes over the other
  t: number;
  eye: V3; // where the camera stands: strings touch where the players SEE them cross
  still?: boolean; // tests: the wind holds
}
export const world = (rnd: () => number = Math.random): World => ({ wind: winds(rnd), fliers: [], touches: new Map(), misses: [], t: 0, eye: { x: 0, y: CAM.y, z: CAM.z } });

export function flier(id: string, team: number, x: number, z: number, w: World): Flier {
  const f: Flier = {
    id, team, x, z, vx: 0, vz: 0, kite: { x, y: 0, z }, len: START, thick: Array(CELLS).fill(1), line: Array.from({ length: POINTS }, () => ({ x, y: 0, z })),
    sink: 0, slack: 0, up: true, t: 0, rise: false, safe: SAFE, cuts: 0, lost: 0, ix: 0, iz: 0, pull: false, give: false,
  };
  f.kite.y = HAND + 14; // already up: find the height where the wind holds it
  for (let i = 0; i < 40; i++) Object.assign(f.kite, rest(f, w));
  lay(f);
  return f;
}
/** Where fliers start: side by side, in two rows when there are many. */
export const spot = (i: number, n: number) => ({ x: n < 2 ? -4 : -11.5 + (23 * i) / (n - 1), z: n > 4 && i % 2 ? -1.5 : 3 });

/** The string's angle over the ground: steeper in more wind; pulling makes the kite climb, letting out makes it sink back. */
export const pitch = (v: number, pull: boolean, give: boolean) => ((clamp(44 + (v - 3) * 2.8, 44, 62) + (give ? -10 : pull ? 13 : 0)) * Math.PI) / 180;
/** Where the wind at its height wants the kite. */
function rest(f: Flier, w: World): V3 {
  const { a, v } = windAt(w.wind, f.kite.y);
  const e = pitch(v, f.pull && f.len > MIN, f.give && f.len < MAX) * (1 - 0.95 * f.sink);
  const flat = Math.cos(e) * f.len;
  return { x: f.x + Math.sin(a) * flat, y: HAND + Math.sin(e) * f.len, z: f.z - Math.cos(a) * flat };
}
function lay(f: Flier) {
  const dip = f.len * (0.03 + 0.07 * f.slack);
  for (let i = 0; i < POINTS; i++) {
    const u = i / (POINTS - 1);
    const p = f.line[i];
    p.x = f.kite.x + (f.x - f.kite.x) * u;
    p.y = f.kite.y + (HAND - f.kite.y) * u - dip * 4 * u * (1 - u);
    p.z = f.kite.z + (f.z - f.kite.z) * u;
  }
}
export const thinnest = (f: Flier) => {
  let m = 1;
  for (let i = 0; i < f.len; i++) m = Math.min(m, f.thick[i]);
  return m;
};

/** Where two strings cross on the screen, as metres of string from each kite, and `gap`: how much nearer to the camera b's is there, m. null = nowhere. */
export function crossing(a: Flier, b: Flier, eye: V3): { da: number; db: number; i: number; u: number; gap: number } | null {
  const N = POINTS;
  const flat = (f: Flier) => f.line.map((p) => [(p.x - eye.x) / (eye.z - p.z), (p.y - eye.y) / (eye.z - p.z)]);
  const [P, Q] = [flat(a), flat(b)];
  const box = (R: number[][]) => [Math.min(R[0][0], R[N - 1][0]), Math.max(R[0][0], R[N - 1][0])]; // a string never doubles back sideways
  const [bp, bq] = [box(P), box(Q)];
  if (bp[1] < bq[0] || bq[1] < bp[0]) return null;
  for (let i = 0; i < N - 1; i++) {
    const [px, py] = P[i];
    const [rx, ry] = [P[i + 1][0] - px, P[i + 1][1] - py];
    for (let j = 0; j < N - 1; j++) {
      const [qx, qy] = Q[j];
      const [sx, sy] = [Q[j + 1][0] - qx, Q[j + 1][1] - qy];
      const d = rx * sy - ry * sx;
      if (Math.abs(d) < 1e-12) continue;
      const u = ((qx - px) * sy - (qy - py) * sx) / d;
      const v = ((qx - px) * ry - (qy - py) * rx) / d;
      if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
      const da = ((i + u) / (N - 1)) * a.len;
      const db = ((j + v) / (N - 1)) * b.len;
      if (a.len - da < 1 || b.len - db < 1) continue; // at the hand: one flier in front of another, not a fight
      const z = (f: Flier, k: number, q: number) => f.line[k].z + (f.line[k + 1].z - f.line[k].z) * q;
      return { da, db, i, u, gap: z(b, j, v) - z(a, i, u) };
    }
  }
  return null;
}

const rivals = (a: Flier, b: Flier) => a.team < 0 || a.team !== b.team;
const STEP = 0.05;
/** Move the world on by `dt` s and say what happened. */
export function step(w: World, dt: number, rnd: () => number = Math.random): Ev[] {
  const out: Ev[] = [];
  for (let left = dt; left > 1e-6; left -= STEP) tick(w, Math.min(left, STEP), rnd, out);
  return out;
}
function tick(w: World, h: number, rnd: () => number, out: Ev[]) {
  w.t += h;
  if (!w.still)
    w.wind.forEach((o, i) => {
      if ((o.t -= h) <= 0) gust(w.wind, i, rnd);
      o.a += clamp(o.ta - o.a, -0.3 * h, 0.3 * h); // it turns slowly: the flags warn you
      o.v += clamp(o.tv - o.v, -0.8 * h, 0.8 * h);
    });
  const fs = w.fliers;
  for (const f of fs) {
    const k = 1 - Math.exp(-h * 10);
    f.vx += (f.ix * WALK - f.vx) * k;
    f.vz += (f.iz * WALK - f.vz) * k;
    f.x = clamp(f.x + f.vx * h, -FIELD.x, FIELD.x);
    f.z = clamp(f.z + f.vz * h, FIELD.z0, FIELD.z1);
  }
  for (const a of fs) for (const b of fs) { // shoulders, not ghosts
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const d = Math.hypot(dx, dz);
    if (a.id >= b.id || d >= 1) continue;
    const [nx, nz] = d > 0.01 ? [dx / d, dz / d] : [1, 0];
    const push = (1 - d) / 2;
    (a.x -= nx * push), (a.z -= nz * push), (b.x += nx * push), (b.z += nz * push);
  }
  for (const f of fs) {
    if (!f.up) {
      if ((f.t -= h) > 0) continue;
      Object.assign(f, { up: true, len: 3, rise: true, safe: SAFE, slack: 0, sink: 0, kite: { x: f.x, y: HAND + 2, z: f.z - 2 } });
      f.thick.fill(1); // a new string
      out.push({ type: "launch", who: f });
    }
    if (f.rise) {
      f.len = Math.min(START, f.len + 9 * h);
      f.rise = f.len < MIN || (f.len < START && !f.pull && !f.give);
    }
    if (!f.rise && f.pull !== f.give) f.len = clamp(f.len + (f.give ? GIVE : -PULL) * h, MIN, MAX);
    f.safe = Math.max(0, f.safe - h);
    const { v } = windAt(w.wind, f.kite.y);
    const busy = f.rise || Math.hypot(f.vx, f.vz) > 1 || (f.give && f.len < MAX) || (f.pull && f.len > MIN);
    f.sink = Math.max(0, f.sink + (busy ? -LIFT : Math.max(0, HOLD - v) * SINK) * h);
    if (f.sink >= 1) {
      Object.assign(f, { up: false, t: RELAUNCH, lost: f.lost + 1 });
      out.push({ type: "land", who: f });
      continue;
    }
    const goal = rest(f, w);
    const k = 1 - Math.exp(-h * (0.3 + 0.13 * v)); // it trails after the hand; more wind, a livelier kite
    for (const c of ["x", "y", "z"] as const) f.kite[c] += (goal[c] - f.kite[c]) * k;
    const [dx, dy, dz] = [f.kite.x - f.x, f.kite.y - HAND, f.kite.z - f.z];
    const d = Math.hypot(dx, dy, dz);
    if (d > f.len) (f.kite.x = f.x + (dx / d) * f.len), (f.kite.y = HAND + (dy / d) * f.len), (f.kite.z = f.z + (dz / d) * f.len); // the string holds it
    const loose = f.give && f.len < MAX ? 1 : clamp((f.len - d) / 2, 0, 1);
    f.slack += (loose - f.slack) * (1 - Math.exp(-h * 5));
    lay(f);
  }
  // --- strings on strings ---
  const live = new Set<string>();
  w.misses = [];
  for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) {
    const [a, b] = [fs[i], fs[j]];
    if (!a.up || !b.up || a.safe > 0 || b.safe > 0 || !rivals(a, b)) continue;
    const x = crossing(a, b, w.eye);
    if (!x) continue;
    const key = `${a.id}|${b.id}`;
    let c = w.touches.get(key);
    const [p, q] = [a.line[x.i], a.line[x.i + 1]];
    const at = { x: p.x + (q.x - p.x) * x.u, y: p.y + (q.y - p.y) * x.u, z: p.z + (q.z - p.z) * x.u };
    if (Math.abs(x.gap) > CATCH + (c ? CLING : 0)) {
      w.misses.push({ a, b, at, gap: x.gap });
      continue;
    }
    live.add(key);
    if (!c) {
      c = { a, b, da: x.da, db: x.db, ra: 0, rb: 0, at, t: 0 };
      w.touches.set(key, c);
      out.push({ type: "touch", touch: c });
    }
    const run = (d: number) => (Math.abs(d) > 1.5 ? 0 : Math.min(RUN_MAX, Math.abs(d) / h)); // a jump is another crossing, not a run
    const k = 1 - Math.exp(-h * 12);
    c.ra += (run(x.da - c.da) - c.ra) * k;
    c.rb += (run(x.db - c.db) - c.rb) * k;
    Object.assign(c, { da: x.da, db: x.db, at, t: c.t + h });
    // one that runs takes it a little everywhere, and stays cooler for it; one that stands still takes it all in one place
    const rub = WEAR * (REST + c.ra + c.rb) * h;
    a.thick[Math.floor(x.da)] -= rub / (1 + COOL * c.ra);
    b.thick[Math.floor(x.db)] -= rub / (1 + COOL * c.rb);
  }
  for (const key of w.touches.keys()) if (!live.has(key)) w.touches.delete(key);
  for (const [key, c] of w.touches) {
    const [ca, cb] = [c.a.thick[Math.floor(c.da)] <= 0, c.b.thick[Math.floor(c.db)] <= 0];
    if (ca || cb) w.touches.delete(key);
    if (ca && c.a.up) cut(c.a, c.b, c.at, c.da, out);
    if (cb && c.b.up) cut(c.b, c.a, c.at, c.db, out);
  }
}
function cut(who: Flier, by: Flier, at: V3, d: number, out: Ev[]) {
  Object.assign(who, { up: false, t: RELAUNCH, lost: who.lost + 1 });
  by.cuts++;
  out.push({ type: "cut", who, by, at, d });
}

/**
 * A simple rival for a player who is alone. It picks the wind layer that blows its kite furthest from `foe`'s, stands so that
 * the strings cross, then lets out and pulls in, with pauses.
 */
export function think(f: Flier, foe: Flier, w: World) {
  const c = [...w.touches.values()].find((c) => c.a === f || c.b === f);
  const lazy = w.t % 5 < 2; // it rests now and then: beatable
  if (c) {
    const [lo, hi] = f.len < 12.5 ? [MIN, 12] : f.len < 20 ? [13, 19] : [21, MAX]; // works its string without leaving its wind
    if (lazy) f.pull = f.give = false;
    else if (f.pull ? f.len <= lo + 0.2 : f.give ? f.len >= hi - 0.2 : true) (f.give = f.pull || f.len < (lo + hi) / 2), (f.pull = !f.give);
    f.iz = 0;
    f.ix = clamp(((foe.x - (f.kite.x - foe.kite.x) / 2 - f.x) / 4), -0.4, 0.4); // and holds the cross
    return;
  }
  const theirs = foe.kite.x - foe.x;
  let [len, gap] = [START, 0];
  LAYERS.forEach((_, i) => {
    const l = [10, 16, 26][i];
    const d = Math.sin(w.wind[i].a) * Math.cos(pitch(w.wind[i].v, false, false)) * l - theirs;
    if (Math.abs(d) > Math.abs(gap)) [len, gap] = [l, d];
  });
  f.give = f.len < len - 1;
  f.pull = f.len > len + 1;
  f.ix = lazy ? 0 : clamp((foe.x - gap / 2 - f.x) / 2, -0.7, 0.7); // the hand on one side, the kite on the other
  const miss = w.misses.find((m) => m.a === f || m.b === f); // its string passes over or under: step nearer or further
  f.iz = clamp(miss ? (miss.a === f ? miss.gap : -miss.gap) / 2 : (foe.z - f.z) / 3, -0.6, 0.6);
}
