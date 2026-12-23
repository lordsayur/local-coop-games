// Checks the Panjat Kelapa rules (no browser, no server): node apps/web/e2e/panjat-map.mjs
// Needs a Node that runs .ts directly (22.18+, or --experimental-strip-types). A greedy climber gets from the ground to the top
// past every obstacle, stepping over the zinc guard; every ring pose holds; random walks never get stuck; every coin can be grabbed; balance,
// stings, moss and falls behave; roles split right for 1 to 9 players.
import assert from "node:assert/strict";
import { ANTS, BAND, COINS, GIRTH, JOINTS, LEAN, LIMBS, MOSS, RINGS, RUNGS, STUN, TOP, TREE, WARMUP, assign, climber, coins, drain, height, inArc, mid, pelvis, press, reach, regrip, release, ringFor, step, surface, takes, target, trunk } from "../src/games/panjat-map.ts";

let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

// every ring pose holds on all four limbs, and each is higher than the last
for (let m = -GIRTH; m <= GIRTH; m += 0.05) RINGS.forEach((r, i) => {
  const at = regrip(r, m); // on every side of the trunk
  for (const l of LIMBS) assert.equal(surface(l, at[l].x, at[l].y), "grip", `ring ${r}: ${l} is not on a hold`);
  if (i) assert.ok(pelvis(at) > pelvis(regrip(RINGS[i - 1], m)), "ring poses must climb");
});
// the tree: notches close enough to step through the moss, ants never on both halves at once
for (const m of MOSS) {
  const rs = [m.y0, ...RUNGS.filter((r) => r > m.y0 && r < m.y1), m.y1];
  assert.ok(rs.length > 2, "a moss band without notches");
  for (let i = 1; i < rs.length; i++) assert.ok(rs[i] - rs[i - 1] <= 0.6 + 1e-9, `notch gap ${rs[i - 1]}..${rs[i]} is too wide`);
}
for (const a of ANTS) for (const b of ANTS) if (a !== b && a.y0 < b.y1 && b.y0 < a.y1) assert.ok(a.x1 <= b.x0 || b.x1 <= a.x0, "ants overlap");

// one side of the trunk is free of moss, one of each pair of nests: at least a body's width
const free = (rs) => {
  let run = 0;
  let best = 0;
  for (let x = 0; x < GIRTH * 2; x += 0.01) best = Math.max(best, (run = rs.some((a) => inArc(x, a.x0, a.x1)) ? 0 : run + 0.01));
  return best;
};
for (const rs of [[MOSS[0]], [MOSS[1]], ANTS.slice(0, 2), ANTS.slice(2)]) assert.ok(free(rs) > 0.48 && free(rs) < GIRTH, `no way round: ${free(rs).toFixed(2)} m`);
assert.ok(inArc(0.1, 0, 0.2) && inArc(0.1 - GIRTH, 0, 0.2) && inArc(0.1 + 3 * GIRTH, 0, 0.2) && !inArc(-0.1, 0, 0.2), "arcs wrap");

// the best upward grab for limb l: drags across and up, the highest hold wins (random: any hold within 5 cm of the best)
function best(c, l, random = false) {
  const all = [];
  for (let dy = -1; dy <= -0.19; dy += 0.2) for (let dx = -1; dx <= 1.001; dx += 0.25) {
    const d = { x: dx, y: dy };
    const to = target(c, l, d);
    if (surface(l, to.x, to.y) === "grip") all.push({ to, d });
  }
  if (!all.length) return null;
  const top = Math.max(...all.map((o) => o.to.y));
  const good = all.filter((o) => o.to.y >= top - (random ? 0.05 : 1e-9));
  return good[random ? Math.floor(rnd() * good.length) : 0];
}
// one move (a limb pressed and let go alone, so balance holds): the limb that gains most, or a random one that gains
function climbStep(c, random = false) {
  const picks = [];
  for (const l of LIMBS) {
    const b = best(c, l, random);
    const gain = b ? b.to.y - c.at[l].y : 0;
    if (gain > 0.02) picks.push({ l, d: b.d, gain });
  }
  if (!picks.length) return false;
  const pick = random ? picks[Math.floor(rnd() * picks.length)] : picks.sort((a, b) => b.gain - a.gain)[0];
  assert.deepEqual(press(c, pick.l, 0), []);
  assert.equal(release(c, pick.l, pick.d)[0]?.e, "grip", `the hold chosen for ${pick.l} must grip`);
  step(c, 0.05);
  return true;
}
const climbUntilStuck = (c, random = false) => {
  let n = 0;
  while (n < 300 && climbStep(c, random)) n++;
  return n;
};
const has = (ev, e) => ev.some((v) => v.e === e);
// the climb: ground to top on the front, one limb at a time
const c = climber(0);
const moves = climbUntilStuck(c);
assert.ok(height(c.at) >= TOP, `the climber must reach the top (${height(c.at).toFixed(2)} m)`);
assert.ok(moves <= 100, `too many moves to the top: ${moves}`);
assert.ok(BAND.y1 - BAND.y0 < 0.55, "feet must be able to step over the guard");
for (let k = 0; k < 100; k++) {
  const r = climber(k % 4);
  climbUntilStuck(r, true);
  assert.ok(height(r.at) >= TOP, `random climber ${k} got no further than ${height(r.at).toFixed(2)} m`);
}

// coins: always where a hand holds, spread up the trunk, and a climber from the ring below gets to every one
let coinMoves = 0;
for (let k = 0; k < 60; k++) {
  const all = coins(rnd);
  assert.equal(all.length, COINS);
  const w = climber(0);
  all.forEach((p, i) => {
    assert.equal(surface("lh", p.x, p.y), "grip");
    assert.ok(p.y > 2.2 && p.y < TOP - 0.4 && (!i || p.y > all[i - 1].y), `coin ${i} at ${p.y}`);
    let n = 0;
    while (!LIMBS.some((l) => takes(w.at[l], p))) {
      assert.ok(n++ < 80, `coin ${i} of set ${k} cannot be reached: ${JSON.stringify([p, w.at])}`);
      // the limb and drag that bring the body under the coin, or a hand onto it
      const l = ["lh", "lf", "rh", "rf"][n % 4];
      const hand = l[1] === "h";
      let [pick, score] = [null, Infinity];
      for (let dx = -1; dx <= 1; dx += 0.25) for (let dy = -1; dy <= 1; dy += 0.1) {
        const to = target(w, l, { x: dx, y: dy });
        if (surface(l, to.x, to.y) !== "grip") continue;
        const d = Math.hypot(to.x - p.x, (to.y - (hand ? p.y : p.y - 1.9)) * 1) + rnd() * 0.03;
        if (d < score) (score = d), (pick = { x: dx, y: dy });
      }
      if (!pick) continue;
      press(w, l, 0);
      release(w, l, pick);
      step(w, 0.1);
    }
    coinMoves += n;
  });
}
assert.ok(takes({ x: 0.1 + GIRTH, y: 5 }, { x: 0, y: 5 }) && !takes({ x: 0.4, y: 5 }, { x: 0, y: 5 }), "a coin is the same coin on every turn");

// random walks (any drag, any limb) never reach a pose with no way up: a higher hold for some limb
const ups = (w) => LIMBS.some((l) => (best(w, l)?.to.y ?? -1) > w.at[l].y + 0.02);
for (let k = 0; k < 300; k++) {
  const w = climber(Math.floor(rnd() * RINGS.length));
  for (let i = 0; i < 60; i++) {
    const l = LIMBS[Math.floor(rnd() * 4)];
    const before = pelvis(w.at);
    if (!press(w, l, 0)) continue;
    release(w, l, { x: rnd() * 2 - 1, y: rnd() * 2 - 1 });
    const evs = step(w, 0.3);
    if (has(evs, "fall") && before > 1) assert.ok(pelvis(w.at) < before, "a fall lifted the climber");
    while (w.busy > 0) step(w, 0.5);
    assert.ok(ups(w), `stuck at ${JSON.stringify(w.at)}`);
  }
}

// going round: every limb dragged sideways in turn takes the body right round the tree, both ways, and it stays level and balanced
for (const [ring, way] of [[0, 1], [0, -1], [1, 1], [2, -1], [3, 1]]) {
  const w = climber(ring);
  let n = 0;
  for (const p0 = pelvis(w.at); Math.abs(mid(w.at)) < GIRTH; n++) {
    assert.ok(n < 60, `ring ${ring}: stuck going round at ${mid(w.at).toFixed(2)} m`);
    const l = (way > 0 ? ["rh", "rf", "lh", "lf"] : ["lh", "lf", "rh", "rf"])[n % 4];
    const at = w.at[l].x;
    press(w, l, 0);
    for (const dy of [0, 0.1, -0.1, 0.2, -0.2, 0.3, -0.3]) {
      const to = target(w, l, { x: way, y: dy });
      if (surface(l, to.x, to.y) !== "grip" && dy !== -0.3) continue;
      release(w, l, { x: way, y: dy });
      break;
    }
    assert.ok((w.at[l].x - at) * way > -0.12, "a sideways drag went the wrong way");
    step(w, 0.2);
    assert.ok(Math.abs(pelvis(w.at) - p0) < 1 && w.bal > 0, "going round lost height or balance");
  }
  if (!ring) assert.ok(n <= 24, `once round takes ${n} moves`);
}
// a fall slides straight down, on the side the climber was on
{
  const w = climber(3);
  for (const l of LIMBS) w.at[l].x += 0.9;
  const m = mid(w.at);
  for (const l of ["lh", "rh"]) press(w, l, 0);
  while (!has(step(w, 0.05), "fall"));
  assert.ok(near(mid(w.at), m, 0.11), "a fall must keep to its side");
}
// the trunk: foot fixed, never stretched, and the higher the climber the further the crown goes over
{
  const rest = { x: LEAN, z: 0 };
  const calm = { x: 0, z: 0 };
  const tip = (p) => p[JOINTS][0];
  const bare = trunk(rest, calm, 0, calm);
  assert.ok(tip(bare) > LEAN * 0.9 && tip(bare) < LEAN * 1.1 && bare[JOINTS][1] > TREE * 0.95);
  let last = tip(bare);
  for (let a = 1; a <= TREE; a++) {
    const p = trunk(rest, { x: 3, z: 0 }, a, calm);
    assert.deepEqual(p[0], [0, 0, 0]);
    for (let i = 1; i < p.length; i++) assert.ok(near(Math.hypot(...p[i].map((v, k) => v - p[i - 1][k])), TREE / JOINTS), "the trunk stretched");
    assert.ok(tip(p) > last, `a climber at ${a} m must bend it more`);
    last = tip(p);
  }
  assert.ok(last > LEAN + 2, `the bend must show: ${last.toFixed(1)} m`);
  assert.ok(trunk(rest, { x: 99, z: 99 }, TREE, calm).flat().every(Number.isFinite), "a wild spring must not break it");
}

// balance
assert.equal(drain([]), 1);
assert.equal(drain(["lh"]), 0);
assert.equal(drain(["lh", "rh"]), -2.5);
assert.equal(drain(["lf", "rf"]), -0.6);
assert.equal(drain(["lh", "lf"]), -1.5);
assert.equal(drain(["lh", "rf"]), -0.8);
assert.equal(drain(["lh", "rh", "lf"]), -3);
assert.equal(drain([...LIMBS.slice(0, 3), "rf"]), -6);
{
  const b = climber(1);
  press(b, "lh", 0);
  press(b, "rh", 0);
  let t = 0;
  while (!has(step(b, 0.02), "fall")) assert.ok((t += 0.02) < 1, "both hands off must fall");
  assert.ok(t > 0.36 && t < 0.42, `both hands off falls in about 0.4 s (${t})`);
  assert.ok(b.busy > 0 && !press(b, "lh", 1), "no input while the fall plays");
}
assert.ok(ANTS.every((a) => a.y0 >= WARMUP) && MOSS.every((m) => m.y0 >= WARMUP) && BAND.y0 >= WARMUP, "nothing bites in the first 3 m");
// ants sting (the limb snaps back and is stunned), moss without a notch snaps back
{
  const s = climber(2); // left hand at 7.95, the 8.0-8.5 nest above it on the right
  const lh = { ...s.at.lh };
  assert.equal(release(s, "lh", { x: 0, y: 0 }).length, 0, "a limb not pressed does nothing");
  press(s, "lh", 0);
  const d = { x: 1, y: -(8.2 - lh.y) / 1.2 };
  assert.equal(surface("lh", target(s, "lh", d).x, target(s, "lh", d).y), "sting");
  assert.equal(release(s, "lh", d)[0].e, "sting");
  assert.deepEqual(s.at.lh, lh, "a stung hand snaps back");
  assert.equal(press(s, "lh", 0.1), null, "a stung hand cannot let go");
  step(s, STUN + 0.05);
  assert.deepEqual(press(s, "lh", 2), [], "the sting wears off");
  const m = climber(1);
  for (const l of ["lh", "rh"]) m.at[l].y = 4; // hands on a notch, moss all round
  press(m, "lh", 0);
  const was = { ...m.at.lh };
  assert.equal(release(m, "lh", { x: 0, y: -(4.22 - was.y) / 1.2 })[0].e, "slip");
  assert.deepEqual(m.at.lh, was, "a slip snaps back");
  assert.ok(near(m.bal, 0.85));
}
// rings: climbing past a ring pose makes it the checkpoint
assert.equal(ringFor(0.5), 0);
assert.equal(ringFor(pelvis(regrip(3)) + 0.1), 1);
assert.equal(ringFor(100), RINGS.length - 1);
// roles
const seats = (n, off = []) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, index: i, on: !off.includes(i) }));
const limbsOf = (r, i) => r.limbs.get(`p${i}`).join(" ");
for (let n = 1; n <= 9; n++)
  for (const race of [false, true]) {
    const r = assign(seats(n), race);
    assert.equal(r.climbers, n >= 5 || (race && n >= 2) ? 2 : 1, `${n} players, race ${race}`);
    for (let t = 0; t < r.climbers; t++) {
      const got = [...r.limbs].filter(([id]) => r.team.get(id) === t).flatMap(([, ls]) => ls);
      assert.deepEqual([...got].sort(), [...LIMBS].sort(), `${n} players: climber ${t} must have each limb once`);
    }
  }
let r = assign(seats(1), true);
assert.equal(limbsOf(r, 0), "lh rh lf rf");
r = assign(seats(2), false);
assert.ok(r.climbers === 1 && limbsOf(r, 0) === "lh rh" && limbsOf(r, 1) === "lf rf", "two on one climber: hands | feet");
r = assign(seats(2), true);
assert.ok(r.climbers === 2 && limbsOf(r, 0) === "lh rh lf rf" && limbsOf(r, 1) === "lh rh lf rf", "two racing: all four each");
r = assign(seats(3), false);
assert.ok(limbsOf(r, 0) === "lh" && limbsOf(r, 1) === "rh" && limbsOf(r, 2) === "lf rf");
r = assign(seats(3), true);
assert.ok(r.team.get("p0") === 0 && r.team.get("p1") === 1 && limbsOf(r, 1) === "lh rh lf rf" && limbsOf(r, 2) === "lf rf");
r = assign(seats(5), false);
assert.ok(r.climbers === 2 && limbsOf(r, 4) === "lf rf" && limbsOf(r, 3) === "lf rf", "five: 3 + 2");
r = assign(seats(9), true);
assert.equal([...r.limbs.values()].filter((ls) => !ls.length).length, 1, "the ninth player cheers");
r = assign(seats(4, [1]), false);
assert.ok(limbsOf(r, 1) === "" && limbsOf(r, 0) === "lh" && limbsOf(r, 2) === "rh" && limbsOf(r, 3) === "lf rf" && r.team.get("p1") === 0, "a drop re-splits");
const shuffled = seats(6).reverse();
assert.deepEqual([...assign(shuffled, true).limbs].sort(), [...assign(seats(6), true).limbs].sort(), "seat order, not list order");

console.log(`ok: ring poses, tree, to the top in ${moves} moves, 100 random climbs, ${COINS} coins x 60 (${(coinMoves / 60 / COINS).toFixed(1)} moves each), 300 random walks, round the trunk both ways, the curve, balance, stings, moss, rings, roles for 1-9`);
