// Checks the Coin Clash level data (no browser, no server): node apps/web/e2e/coin-map.mjs
// Needs a Node that runs .ts directly (22.18+). Jumps are simulated with the host's own constants, so the gaps are proven, not eyeballed.
import assert from "node:assert/strict";
import {
  AIR, BLOCKS, BODY, CAP, CLOSED, FOOT, GATES, GRAVITY, HALF_D, HALF_W, HOMES, JUMP, OPEN, PLATES, RADIUS, SPEED, SPOTS, STEP, TIER, WATER_JUMP,
  HAMMER, PISTON, SWEEP, floorAt, gapTo, hammerAt, hammerHit, pistonAt, piece, punchHit, solids, sweepAngle, sweepHit, walls,
} from "../src/games/coin-clash-map.ts";

// --- the jump simulator: the farthest edge-to-edge gap you can cross up `rise`, running or from standing, stick held ---
const reachOf = (rise, v0, jump = JUMP) => {
  if (jump ** 2 / (2 * GRAVITY) + STEP < rise - 1e-9) return -1; // too high to climb
  let x = 0, y = 0, vx = v0, vy = jump, best = -1;
  const h = 0.02;
  for (let t = 0; t < 3; t += h) {
    vx += (SPEED - vx) * Math.min(1, AIR * h);
    x += vx * h;
    vy -= GRAVITY * h;
    y += vy * h;
    if (y + STEP >= rise) best = x; // the last moment a top this high would catch you
    if (vy < 0 && y < rise - STEP - 0.5) break;
  }
  return best + 2 * FOOT; // you take off up to FOOT past your edge, and land up to FOOT short of theirs
};
const near = (v, want, why) => assert.ok(Math.abs(v - want) < 0.3, `${why}: ${v.toFixed(2)} m, expected about ${want}`); // the host steps by frame time: a few cm either way
near(reachOf(0, SPEED), 5.4, "level running jump");
near(reachOf(1.6, SPEED), 4.1, "up 1.6 running");
near(reachOf(0, 0), 4.0, "level standing jump");
assert.ok(reachOf(2.4, SPEED) < 0, "up 2.4 cannot be climbed alone");

// --- pieces: inside the field, no stray overlaps ---
const foot = (o) => (o.kind === "ball" ? { ...o, round: true, w: 2 * CAP, d: 2 * CAP } : o);
const ext = (o) => [o.x - o.w / 2, o.x + o.w / 2, o.z - o.d / 2, o.z + o.d / 2];
for (const o of BLOCKS) {
  const [x0, x1, z0, z1] = ext(o);
  assert.ok(x0 >= -HALF_W - 1e-9 && x1 <= HALF_W + 1e-9 && z0 >= -HALF_D - 1e-9 && z1 <= HALF_D + 1e-9, `${o.id} sticks out of the field`);
}
const between = (a, b) => Math.hypot(Math.max(0, Math.abs(a.x - b.x) - (a.w + b.w) / 2), Math.max(0, Math.abs(a.z - b.z) - (a.d + b.d) / 2));
for (const a of BLOCKS)
  for (const b of BLOCKS) {
    if (a.id >= b.id || between(a, b) > 0) continue;
    // touching pieces are meant: a stair at its deck, a bridge on its tower, a punch wall at its ledge, the hub on the crown
    const ok = /STAIRS/.test(a.id + b.id) || a.kind === "bridge" || b.kind === "bridge" || a.kind === "beam" || b.kind === "beam" || /WALL|HUB|CROWN/.test(a.id + b.id) || /^(HOME|JETI)/.test(a.id) && /^(HOME|JETI)/.test(b.id);
    assert.ok(ok || a.round || b.round, `${a.id} and ${b.id} overlap`);
  }

// --- every coin sits on its named piece ---
assert.equal(SPOTS.length, 27, "27 coin spots");
for (const s of SPOTS) {
  const o = piece(s.on);
  assert.ok(gapTo(foot(o), s.x, s.z) === 0, `coin ${s.on} (${s.x},${s.z}) is off its piece`);
  assert.ok(!o.noTop && o.kind !== "stairs" && o.kind !== "plate", `${s.on} cannot be stood on`);
  assert.ok(o.id.startsWith("HOME") === false, "no coin on HOME");
  const f = floorAt(s.x, s.z, o.h + 0.1, OPEN);
  assert.ok(Math.abs(f - o.h) < 1e-6, `coin ${s.on} floor ${f} is not ${o.h}`);
}

// --- links: from piece a to piece b, by how hard the jump is (running / standing reach from the simulator) ---
const walkable = (o) => !o.noTop;
const link = (a, b) => {
  const g = between(foot(a), foot(b)) === 0 ? 0 : (() => {
    const fa = foot(a), fb = foot(b);
    if (fa.round || fb.round) {
      const [rd, bx] = fa.round ? [fa, fb] : [fb, fa];
      return bx.round ? Math.max(0, Math.hypot(rd.x - bx.x, rd.z - bx.z) - rd.w / 2 - bx.w / 2) : Math.max(0, gapTo(bx, rd.x, rd.z) - rd.w / 2);
    }
    return between(fa, fb);
  })();
  const rise = +(b.h - a.h).toFixed(2);
  if (g <= 0.35 && rise <= STEP) return "walk";
  const run = reachOf(rise, SPEED);
  const still = reachOf(rise, 0);
  if (run < 0) return null;
  if (g <= Math.min(2, still / 2 + 0.4)) return "easy";
  if (g <= still - 0.3) return "hard"; // makeable from a standstill
  if (g <= run - 0.2) return "expert"; // needs a run-up
  return null;
};
const links = [];
for (const a of BLOCKS) for (const b of BLOCKS) if (a !== b && walkable(a) && walkable(b)) {
  const c = a.round && b.round && /CROWN|HUB/.test(a.id + b.id) ? "walk" : link(a, b);
  if (c) links.push([a.id, b.id, c]);
}
const WET_REACH = WATER_JUMP ** 2 / (2 * GRAVITY) + STEP;
assert.ok(WET_REACH >= TIER && WET_REACH < 2 * TIER, `out of the water you reach ${WET_REACH}: a 0.8 deck, never a 1.6 top`);
const reach = ({ gates, level, skip = [] }) => {
  const ok = (c) => c === "walk" || c === "easy" || (level >= 1 && c === "hard") || (level >= 2 && c === "expert");
  const open = (id) => !skip.includes(id) && (gates || piece(id).kind !== "bridge" || piece(id).gate === undefined); // a team bridge is only there while its plate is down
  const got = new Set();
  const q = [];
  for (const o of BLOCKS) if (walkable(o) && o.h <= WET_REACH && open(o.id)) (got.add(o.id), q.push(o.id)); // climb out of the river
  while (q.length) {
    const a = q.pop();
    for (const [f, t, c] of links) if (f === a && !got.has(t) && open(t) && ok(c)) (got.add(t), q.push(t));
  }
  return got;
};
const all = BLOCKS.filter(walkable).map((o) => o.id);
const missing = (r) => all.filter((id) => !r.has(id));
assert.deepEqual(missing(reach({ gates: false, level: 2 })), ["BRIDGE_W", "BRIDGE_E"], "with the bridges in, only the bridges themselves are out of reach");
assert.deepEqual(missing(reach({ gates: true, level: 0 })), [], "with the bridges out, every piece is reachable by easy links alone");
assert.ok(reach({ gates: false, level: 2, skip: ["BEAM_W", "BEAM_E"] }).has("CROWN"), "the crown is reachable without the beams");
assert.ok(reach({ gates: false, level: 2, skip: ["HBRIDGE"] }).has("CROWN"), "the crown is reachable without the hammer bridge");
for (const g of GATES) assert.ok(g.w >= 7, `${g.id} is too short to be a jump (${g.w} m)`);
assert.ok(between(piece("SIDE3_W"), piece("CROWN")) >= 7, "the crown is too far from the bridge head to jump");
// the bridges reach the crown (or the bridge head), and each is driven by the plate of its side
for (const g of GATES) assert.equal(PLATES[g.gate].gate, g.gate, "a plate drives its own side's bridge");
// every top that is solo-unreachable from the water is high: nothing on the way up is higher than a 1.6 hop from a deck you can climb onto
for (const o of BLOCKS) if (o.rec) assert.equal(o.h, TIER, `${o.id}: recovery decks are one tier`);

// --- falling in: how far to wade to a deck (you are 1.8 tall, so a 1.6 beam is a wall in the water) ---
{
  const S = 0.25;
  const NX = Math.round((2 * HALF_W) / S);
  const NZ = Math.round((2 * HALF_D) / S);
  const cx = (i) => -HALF_W + S * (i + 0.5);
  const cz = (j) => -HALF_D + S * (j + 0.5);
  const solid = solids(CLOSED).filter((o) => o.kind !== "stairs" && o.h > STEP && !(o.t && o.h - o.t >= BODY));
  const blocked = (x, z) => Math.abs(x) > HALF_W - RADIUS || Math.abs(z) > HALF_D - RADIUS || solid.some((o) => gapTo(o, x, z) < RADIUS);
  const dest = BLOCKS.filter((o) => o.rec || o.kind === "stairs");
  const D = new Float64Array(NX * NZ).fill(Infinity);
  const free = new Uint8Array(NX * NZ);
  for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
    const x = cx(i), z = cz(j);
    free[i * NZ + j] = +!blocked(x, z);
    if (dest.some((o) => gapTo(o, x, z) < RADIUS + 0.3)) D[i * NZ + j] = 0; // within reach of a deck's edge: climb out
  }
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
      const k = i * NZ + j;
      if (!free[k] && D[k] !== 0) continue;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= NX || b >= NZ) continue;
        const n = a * NZ + b;
        if (!free[n] && D[n] !== 0) continue;
        const c = D[n] + S * (di && dj ? 1.414 : 1);
        if (c < D[k] - 1e-9) (D[k] = c), (changed = true);
      }
    }
  }
  let worst = 0;
  for (let k = 0; k < D.length; k++) if (free[k] && isFinite(D[k])) worst = Math.max(worst, D[k]);
  for (let k = 0; k < D.length; k++) assert.ok(!free[k] || isFinite(D[k]), "somewhere in the river you could never get out");
  assert.ok(worst <= 10.5, `the longest wade to a deck is ${worst.toFixed(1)} m`);
  console.log(`longest wade to a deck ${worst.toFixed(1)} m (${(worst / (SPEED * 0.5)).toFixed(1)} s)`);
}

// --- the ground under your feet ---
const beam = piece("BEAM_W");
assert.equal(floorAt(beam.x, 0, 1.7), TIER * 2, "the beam holds you up");
assert.equal(floorAt(beam.x + 0.5, 0, 1.7), 0, "a step off the beam is the river");
assert.equal(floorAt(beam.x, 0, 1.0), 0, "under the beam is the river bed");
assert.equal(floorAt(-7, -8, 3.3, CLOSED), 0, "no bridge, no floor");
assert.equal(floorAt(-7, -8, 3.3, OPEN), 3.2, "a bridge runs 9 m from its tower to the crown");
assert.equal(floorAt(-6.4, 6.5, 2), 1.6, "a takraw ball holds you on its top");
assert.equal(floorAt(-6.4 + 0.8, 6.5, 2), 0, "and not on its side");
assert.equal(floorAt(piece("WALL_W").x, 2, 3.2), 0, "you cannot stand on the punch wall");
const stairsW = piece("HOME_STAIRS_W");
assert.equal(floorAt(stairsW.x + 0.7, stairsW.z, 0), 0.2, "the stairs start with a step you walk onto");
assert.equal(floorAt(stairsW.x - 0.7, stairsW.z, 0.6), TIER, "and climb to the deck");
const wader = { x: beam.x + 0.2, y: 0, z: 0 };
assert.ok(walls(wader, OPEN), "wading under the 1.6 beam is blocked: you are taller than the gap");
for (const [i, h] of HOMES.entries()) {
  for (let n = i; n < 12; n += 2) {
    const k = Math.floor(n / 2);
    const x = h.x + (i ? 1 : -1) * (-1.1 + 1.1 * (k % 3));
    const z = 8.4 + 1.2 * (Math.floor(k / 3) % 2);
    assert.equal(floorAt(x, z, h.h, CLOSED), h.h, `seat ${n} starts on its deck`);
  }
}
// --- obstacles: pure functions of the clock ---
for (const i of [0, 1, 2, 3])
  for (const t of [0.3, 1.7, 2.35]) {
    const [u, v] = [pistonAt(i, t), pistonAt(i, t + PISTON.T)];
    assert.ok(u.phase === v.phase && Math.abs(u.e - v.e) < 1e-6, "a piston repeats every cycle");
  }
assert.ok(Math.abs(hammerAt(0, 1) .x - hammerAt(0, 1 + HAMMER.T).x) < 1e-9, "a hammer repeats every period");
assert.ok(sweepAngle(SWEEP.at + 10) > sweepAngle(SWEEP.at) + (2 * Math.PI * 10) / SWEEP.day, "the sweeper speeds up after sunset");
// where each can hit: only its own course (walk each piece's top over a full cycle)
const hits = { sweep: new Set(), hammer: new Set(), punch: new Set() };
for (const o of BLOCKS) {
  if (o.noTop || o.kind === "stairs" || o.kind === "ball") continue;
  for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
    const p = { x: o.x + (i / 4 - 1) * (o.w / 2), y: o.h, z: o.z + (j / 4 - 1) * (o.d / 2) };
    for (let t = 0; t < 14.4; t += 0.1) {
      if (sweepHit(t, p, Infinity)) hits.sweep.add(o.id);
      if (hammerHit(t, p)) hits.hammer.add(o.id);
      if (punchHit(t, p)) hits.punch.add(o.id);
    }
  }
}
assert.deepEqual([...hits.hammer], ["HBRIDGE"], "the hammers reach only their bridge");
assert.deepEqual([...hits.punch].sort(), ["LEDGE_E", "LEDGE_W"], "the pistons reach only the punch-wall ledges");
assert.ok([...hits.sweep].every((id) => ["CROWN", "BRIDGE_W", "BRIDGE_E"].includes(id)), `the sweeper reaches only the crown and the end of the bridges, not ${[...hits.sweep]}`);
// a run is makeable: along the ledge at full speed, and over the hammer bridge, there are start times that pass untouched (and some that do not)
const survives = (hit, from, to, v, t0, x) => {
  for (let k = 0; ; k++) {
    const z = from + Math.sign(to - from) * v * k * 0.01;
    if ((to - from) * (to - z) < 0) return true;
    if (hit(t0 + k * 0.01, { x, y: 1.6, z })) return false;
  }
};
const window = (hit, from, to, v, x, T) => {
  let safe = 0;
  for (let t0 = 0; t0 < T; t0 += 0.05) safe += survives(hit, from, to, v, t0, x);
  return (safe * 0.05) / T;
};
const punchSafe = window(punchHit, 5.8, -1.3, SPEED, -13, PISTON.T);
const hammerSafe = window(hammerHit, 5.5, -2, SPEED, 0, HAMMER.T);
assert.ok(punchSafe > 0.4 && punchSafe < 0.8, `a full-speed run of the punch wall passes ${(punchSafe * 100) | 0}% of the time: a window, not a gift or a wall`);
assert.ok(hammerSafe > 0.35 && hammerSafe < 0.8, `a full-speed run over the hammers passes ${(hammerSafe * 100) | 0}% of the time`);
assert.ok(window(punchHit, 5.8, -1.3, 3.5, -13, PISTON.T) > punchSafe, "going slower passes more often: you can wait");
// the sweeper: standing at its rim you are hit once a turn; a jump well timed clears it, with room to spare
const jumpHit = (t0, x, t = t0) => {
  for (let k = 0; k < 90; k++) {
    const u = k * 0.01;
    if (sweepHit(t + u, { x, y: 3.2 + JUMP * u - 11 * u * u, z: -8 }, Infinity)) return true;
  }
  return false;
};
let clear = 0;
for (let t0 = 0; t0 < SWEEP.day; t0 += 0.01) clear += !jumpHit(t0, 2.5);
assert.ok(clear * 0.01 > 0.3, `a jump at the sweeper's rim clears it for ${(clear * 0.01).toFixed(2)} s of start times: about a third of a second is the least a phone can hit`);
let stand = 0;
for (let t = 0; t < SWEEP.day * 2; t += 0.01) stand += !!sweepHit(t, { x: 2.5, y: 3.2, z: -8 }, Infinity);
assert.ok(stand > 0, "standing at the rim, the arm finds you");
console.log(`punch run ${(punchSafe * 100) | 0}% safe, hammer run ${(hammerSafe * 100) | 0}% safe, sweeper jump window ${(clear * 0.01).toFixed(2)} s`);
console.log(`ok: ${BLOCKS.length} pieces, ${SPOTS.length} coin spots, ${links.length} links; bridges ${GATES.map((g) => g.w.toFixed(1)).join(" and ")} m`);
