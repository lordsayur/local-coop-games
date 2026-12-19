// Checks the Panjat Kelapa rules (no browser, no server): node apps/web/e2e/panjat-map.mjs
// Needs a Node that runs .ts directly (22.18+, or --experimental-strip-types). A greedy climber gets from the ground to the zinc
// guard, stalls under it (feet cannot pass), clears it only with a tight jump and goes on to the top; every ring pose holds; random
// walks never get stuck; balance, stings, moss, the crouch, a fizzle and falls behave; roles split right for 1 to 9 players.
import assert from "node:assert/strict";
import { ANTS, BAND, CROUCH_MAX, JUMP_MAX, LIMBS, MOSS, RINGS, RUNGS, SNAP, STUN, TOP, WARMUP, assign, climber, drain, height, jumpHeight, land, pelvis, press, reach, ready, regrip, release, ringFor, step, surface, target } from "../src/games/panjat-map.ts";

let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

// every ring pose holds on all four limbs, and each is higher than the last
RINGS.forEach((r, i) => {
  const at = regrip(r);
  for (const l of LIMBS) assert.equal(surface(l, at[l].x, at[l].y), "grip", `ring ${r}: ${l} is not on a hold`);
  if (i) assert.ok(pelvis(at) > pelvis(regrip(RINGS[i - 1])), "ring poses must climb");
});
// the tree: notches close enough to step through the moss, ants never on both halves at once
for (const m of MOSS) {
  const rs = [m.y0, ...RUNGS.filter((r) => r > m.y0 && r < m.y1), m.y1];
  assert.ok(rs.length > 2, "a moss band without notches");
  for (let i = 1; i < rs.length; i++) assert.ok(rs[i] - rs[i - 1] <= 0.6 + 1e-9, `notch gap ${rs[i - 1]}..${rs[i]} is too wide`);
}
for (const a of ANTS) for (const b of ANTS) if (a !== b && a.y0 < b.y1 && b.y0 < a.y1) assert.ok(a.x1 <= b.x0 || b.x1 <= a.x0, "ants cover both halves");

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
// all four pressed with these gaps (s) between presses, then let go swiping up: the events
function jump(c, gaps = [0, 0, 0, 0], swipe = 1) {
  const ev = [];
  LIMBS.forEach((l, i) => {
    if (gaps[i]) ev.push(...step(c, gaps[i]));
    ev.push(...(press(c, l, gaps.slice(0, i + 1).reduce((s, g) => s + g, 0)) ?? [{ e: "ignored" }]));
  });
  ev.push(...step(c, 0.05));
  for (const l of LIMBS) ev.push(...release(c, l, { x: 0, y: -swipe }));
  return ev;
}
const has = (ev, e) => ev.some((v) => v.e === e);
const feet = (c) => Math.min(c.at.lf.y, c.at.rf.y);

// the climb: ground -> stalls under the guard -> a loose jump falls back to the 6 m ring -> a tight jump clears it -> top
const c = climber(0);
let moves = climbUntilStuck(c);
assert.ok(feet(c) <= BAND.y0 + 1e-9 && pelvis(c.at) > 7, `the climber must stall right under the guard (P ${pelvis(c.at).toFixed(2)})`);
assert.ok(reach(c.at, "lf").y1 < BAND.y1 - SNAP, "feet must not be able to reach past the guard");
const stallP = pelvis(c.at);
let ev = jump(c, [0, 0.1, 0.1, 0.1]); // presses spread over 0.3 s: 0.96 m, short of the guard
assert.ok(has(ev, "crouch") && has(ev, "fall") && !has(ev, "jump"), `a loose jump must fall: ${JSON.stringify(ev)}`);
assert.equal(ev.find((v) => v.e === "fall").h, 6, "a fall from under the guard ends on the 6 m ring");
assert.ok(pelvis(c.at) < stallP, "a fall never lifts you");
for (let t = 0; t < 3; t += 0.1) step(c, 0.1); // the slide plays
moves += climbUntilStuck(c);
ev = jump(c); // all four at once: the full 1.6 m
const hop = ev.find((v) => v.e === "jump");
assert.ok(hop && hop.h >= 1.2, `a tight jump must clear the guard: ${JSON.stringify(ev)}`);
assert.ok(feet(c) >= BAND.y1 - 1e-9, `feet must land above the guard (${feet(c)})`);
assert.ok(!ready(c), "after a jump every limb has to move before the next");
for (let t = 0; t < 1; t += 0.1) step(c, 0.1);
const bal = c.bal;
ev = LIMBS.flatMap((l) => press(c, l, 0) ?? []);
assert.ok(has(ev, "fizzle") && !c.crouch && near(c.bal, bal - 0.3) && !Object.keys(c.free).length, "a jump before re-arming fizzles");
for (let t = 0; t < 1; t += 0.1) step(c, 0.1);
moves += climbUntilStuck(c);
assert.ok(height(c.at) >= TOP, `the climber must reach the top (${height(c.at).toFixed(2)} m)`);
assert.ok(moves <= 100, `too many moves to the top: ${moves}`);

// random climbers stalled under the guard always clear it with a full jump
for (let k = 0; k < 150; k++) {
  const r = climber(2);
  climbUntilStuck(r, true);
  assert.ok(feet(r) <= BAND.y0 + 1e-9, "a random climber got past the guard without jumping");
  const got = land(r.at, JUMP_MAX);
  assert.ok(got && Math.min(got.at.lf.y, got.at.rf.y) >= BAND.y1 - 1e-9, `stalled pose ${k} cannot clear the guard: ${JSON.stringify(r.at)}`);
}

// random walks (any drag, any limb) never reach a pose with no way up: a higher hold for some limb, or a jump that lands
const ups = (w) => LIMBS.some((l) => (best(w, l)?.to.y ?? -1) > w.at[l].y + 0.02) || !!land(w.at, JUMP_MAX);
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
// a crouch: no drain while everyone swipes, a fall if it is held too long; a dropped phone cancels it, no fall
{
  const b = climber(0);
  assert.ok(has(jump(b, [0, 0, 0, 0], 0), "fall"), "letting go without swiping falls");
  const d = climber(0);
  for (const l of LIMBS) press(d, l, 0);
  assert.ok(d.crouch);
  step(d, 0.5);
  assert.ok(d.bal === 1 && d.crouch, "a crouch does not drain");
  assert.ok(has(step(d, CROUCH_MAX), "fall"), "a crouch held too long falls");
  const e = climber(0);
  for (const l of LIMBS) press(e, l, 0);
  assert.ok(has(release(e, "lh", null), "abort") && !e.crouch && !Object.keys(e.free).length && e.bal === 1, "a cancelled crouch aborts");
  // four free but too loose for a crouch: a fall in a moment
  const f = climber(0);
  LIMBS.forEach((l, i) => (i && step(f, 0.12), press(f, l, i * 0.12)));
  assert.ok(!f.crouch && has(step(f, 0.2), "fall"), "presses spread over 0.36 s must fall");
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
  const m = climber(1); // hands on the 4.6 notch, moss all round
  press(m, "lh", 0);
  const was = { ...m.at.lh };
  assert.equal(release(m, "lh", { x: 0, y: -(4.85 - was.y) / 1.2 })[0].e, "slip");
  assert.deepEqual(m.at.lh, was, "a slip snaps back");
  assert.ok(near(m.bal, 0.85));
}
// rings: climbing past a ring pose makes it the checkpoint
assert.equal(ringFor(0.5), 0);
assert.equal(ringFor(pelvis(regrip(3)) + 0.1), 1);
assert.equal(ringFor(100), RINGS.length - 1);
// jump height: tight presses and full swipes go highest
assert.equal(jumpHeight(0, 1), JUMP_MAX);
assert.equal(jumpHeight(0.1, 1), JUMP_MAX);
assert.ok(near(jumpHeight(0.2, 1), 1.28) && near(jumpHeight(0.3, 1), 0.96) && near(jumpHeight(0, 0.5), 0.8));
assert.equal(jumpHeight(0.31, 1), 0);
assert.equal(jumpHeight(0, 0.1), 0);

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

console.log(`ok: ring poses, tree, climb to the top in ${moves} moves with one jump, guard needs a tight jump (150 stalls), 300 random walks, balance, crouch, stings, moss, rings, jump heights, roles for 1-9`);
