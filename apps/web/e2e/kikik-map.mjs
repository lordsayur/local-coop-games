// Checks Kikik's rules and kite physics (no browser, no server): node apps/web/e2e/kikik-map.mjs
// Needs a Node that runs .ts directly (22.18+, or --experimental-strip-types). Every string length keeps the kite in the sky the
// camera sees, height changes move it sideways, a running string beats a still one, rounds have fights, and a lone player has a fair rival.
import assert from "node:assert/strict";
import { CAM, CATCH, FIELD, HOLD, HAND, LAYERS, MAX, MIN, RELAUNCH, SAFE, START, SWING, crossing, flier, spot, step, think, thinnest, windAt, world } from "../src/games/kikik-map.ts";

const rng = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const DT = 1 / 60;
const run = (w, s, each = () => {}) => {
  const ev = [];
  for (let t = 0; t < s; t += DT) each(t), ev.push(...step(w, DT, w.rnd));
  return ev;
};
const calm = (winds) => {
  const w = world(rng(7));
  w.still = true;
  winds.forEach(([a, v], i) => Object.assign(w.wind[i], { a, v, ta: a, tv: v }));
  return w;
};
const add = (w, id, x, z, len, team = -1) => {
  const f = flier(id, team, x, z, w);
  Object.assign(f, { len, safe: 0 });
  w.fliers.push(f);
  return f;
};

// --- the sky: at any length, in any wind, from any corner, the kite is up and inside a 16:9 screen ---
const [FOV, PITCH] = [(CAM.fov * Math.PI) / 180, CAM.pitch];
let worst = 0;
for (const len of [MIN, START, MAX]) for (const a of [-SWING, 0, SWING]) for (const v of [3, 9.5]) for (const x of [-FIELD.x, FIELD.x]) for (const z of [FIELD.z0, FIELD.z1]) {
  const w = calm([[a, v], [a, v], [a, v]]);
  const f = add(w, "a", x, z, len);
  run(w, 12, () => (f.sink = 0));
  const where = `len ${len} wind ${a}/${v} at ${x},${z}`;
  assert.ok(f.kite.y > HAND + 4, `${where}: the kite is on the ground`);
  const up = Math.atan2(f.kite.y - w.eye.y, w.eye.z - f.kite.z) - PITCH;
  worst = Math.max(worst, up);
  assert.ok(Math.abs(up) < FOV / 2 - 0.02, `${where}: off the top or bottom (${up.toFixed(2)})`);
  const depth = (w.eye.z - f.kite.z) * Math.cos(PITCH) + (f.kite.y - w.eye.y) * Math.sin(PITCH);
  assert.ok(Math.abs(f.kite.x) / depth < Math.tan(FOV / 2) * (16 / 9), `${where}: off the side`);
}

console.log(`highest kite ${((worst / (FOV / 2)) * 100).toFixed(0)}% of the way to the top edge`);
// --- string length picks the layer; neighbouring layers differ ---
for (const [len, i] of [[10, 0], [16.5, 1], [27, 2]]) {
  const w = calm([[0, 4], [0, 6], [0, 8]]);
  const f = add(w, "a", 0, 0, len);
  run(w, 10, () => (f.sink = 0));
  assert.equal(LAYERS.findIndex((l) => f.kite.y < l.top), i, `${len} m of string should fly in layer ${i}, not at ${f.kite.y.toFixed(1)} m`);
}
for (let s = 1; s < 60; s++) {
  const w = world(rng(s * 991));
  for (const i of [0, 1]) assert.ok(Math.abs(w.wind[i].a - w.wind[i + 1].a) > 0.25, "two layers blow the same way");
}
assert.ok(windAt(calm([[0, 3], [0, 5], [0, 9]]).wind, 25).v > 8.9);

// --- pulling lifts, letting out sinks, at once ---
{
  const at = (key) => {
    const w = calm([[0, 6], [0, 6], [0, 6]]);
    const f = add(w, "a", 0, 0, 20);
    run(w, 8, () => (f.sink = 0));
    const e0 = Math.atan2(f.kite.y - HAND, f.z - f.kite.z);
    if (key) f[key] = true;
    run(w, 1);
    return Math.atan2(f.kite.y - HAND, f.z - f.kite.z) - e0;
  };
  assert.ok(at("pull") > 0.05, "pulling does not lift the kite");
  assert.ok(at("give") < -0.05, "letting out does not sink it");
}

// --- cutting: strings of 10.5 m and 16 m lean apart in this wind, the hands stand the other way round ---
const duel = (a, b, teams = [-1, -1], gx = 3, lens = [10.5, 16]) => {
  const w = calm([[-0.7, 5], [0.7, 6], [0.7, 8]]);
  const p = add(w, "a", gx, 2, lens[0], teams[0]);
  const q = add(w, "b", -gx, 2, lens[1], teams[1]);
  run(w, 0.5); // let the lines lie
  let first;
  let t = 0;
  for (; t < 25 && !first; t += DT) {
    p.sink = q.sink = 0;
    for (const [f, key] of [[p, a], [q, b]]) {
      if (!key) continue;
      if (f.len > 26 || !(f.give || f.pull)) f.give = f.len < 26; // "run": out and in again, as a player does
      f.pull = !f.give;
      if (f.pull && f.len < 15) f.give = !(f.pull = false);
    }
    first = step(w, DT).find((e) => e.type === "cut");
  }
  return { w, p, q, t, lost: first?.who.id, first };
};
{
  const { lost, t, q, w, p } = duel("", "run");
  assert.equal(lost, "a", "a running string must beat one that stands still");
  console.log(`a still string is cut in ${t.toFixed(1)} s`);
  assert.ok(t > 3 && t < 16, `a cut takes ${t.toFixed(1)} s`);
  for (const [gx, ...lens] of [[2, 9.5, 15], [2, 10.5, 17], [3, 9.5, 17], [3, 11.5, 16]]) assert.equal(duel("", "run", [-1, -1], gx, lens).lost, "a", `the string that stands still wins at ${[gx, lens]}`);
  assert.equal(q.cuts, 1);
  // down, then up again on a new string that nobody can touch at first
  assert.equal(p.up, false);
  run(w, RELAUNCH + 0.1);
  assert.ok(p.up && p.safe > SAFE - 0.2 && thinnest(p) === 1, "no new string after the wait");
}
{
  const still = duel("", "");
  assert.ok(!still.lost || still.t > 12, "two strings at rest must take their time");
  assert.equal(duel("", "run", [0, 0]).lost, undefined, "team-mates cut each other");
}
// wear stays where it is on the string
{
  const { p, q } = duel("", "run");
  const worst = p.thick.indexOf(Math.min(...p.thick));
  assert.ok(p.thick.filter((k) => k < 0.95).length < q.thick.filter((k) => k < 0.95).length && worst > 0, "a running string must spread its wear over more of itself");
}
// strings that only look crossed: far apart in depth, one passes over the other; step level and they catch
{
  const w = calm([[-0.7, 5], [0.7, 6], [0.7, 8]]);
  const [a, b] = [add(w, "a", 3, FIELD.z1, 10.5), add(w, "b", -3, FIELD.z0 + 2, 16)];
  run(w, 4, () => (a.sink = b.sink = 0));
  assert.equal(w.touches.size, 0, "strings touch across the depth of the field");
  assert.ok(w.misses.length === 1 && Math.abs(w.misses[0].gap) > CATCH, "the pass is not told");
  a.z = b.z;
  run(w, 3, () => (a.sink = b.sink = 0));
  assert.equal(w.touches.size, 1, "level strings that cross must touch");
}

// --- a kite left alone sinks in a weak wind, the weaker the faster; strong wind holds it; walking or more string saves it ---
{
  const lands = (v) => {
    const w = calm([[0, v], [0, v], [0, v]]);
    add(w, "a", 0, 0, START);
    for (let t = 0; t < 120; t += DT) if (step(w, DT).some((e) => e.type === "land")) return t;
    return Infinity;
  };
  const [weak, mid, strong] = [lands(3), lands(5), lands(HOLD)];
  console.log(`left alone: down after ${weak.toFixed(0)} s in 3 m/s, ${mid.toFixed(0)} s in 5 m/s`);
  assert.ok(weak > 8 && weak < mid && mid < 60 && strong === Infinity);
  for (const save of [{ ix: 0.6 }, { give: true }]) {
    const w = calm([[0, 4], [0, 4], [0, 4]]);
    const f = add(w, "a", -8, 0, 14);
    run(w, 8);
    const [y0, s0] = [f.kite.y, f.sink];
    Object.assign(f, save);
    run(w, 2.5);
    assert.ok(s0 > 0.3 && f.sink === 0 && f.kite.y > y0 + 1, `${Object.keys(save)[0]} does not lift a sinking kite`);
  }
}

// no crossing in parallel
{
  const w = calm([[0, 5], [0, 5], [0, 5]]);
  const [a, b] = [add(w, "a", -4, 2, 17), add(w, "b", 4, 2, 17)];
  run(w, 5);
  assert.equal(crossing(a, b, w.eye), null);
}

// --- whole rounds ---
const round = (n, seed, drive) => {
  const w = world(rng(seed));
  w.rnd = rng(seed + 1);
  for (let i = 0; i < n; i++) w.fliers.push(flier(`p${i}`, -1, spot(i, n).x, spot(i, n).z, w));
  return { w, cuts: run(w, 180, () => drive(w)).filter((e) => e.type === "cut").length };
};
for (const [n, lo, hi] of [[4, 3, 30], [8, 14, 80]]) {
  let sum = 0;
  for (let s = 1; s <= 4; s++) sum += round(n, s * 77, (w) => w.fliers.forEach((f) => {
    const foe = w.fliers.filter((o) => o !== f && o.up).sort((a, b) => Math.abs(a.x - f.x) - Math.abs(b.x - f.x))[0];
    if (foe) think(f, foe, w);
  })).cuts;
  console.log(`${n} fliers: ${(sum / 4).toFixed(1)} cuts a round`);
  assert.ok(sum / 4 >= lo && sum / 4 <= hi, `${n} fliers: ${sum / 4} cuts a round`);
}
{
  // alone against the village kid: someone who only keeps the string running holds their own
  let [me, kid] = [0, 0];
  for (let s = 1; s <= 8; s++) {
    const { w } = round(2, s * 131, (w) => {
      const [h, k] = w.fliers;
      think(k, h, w);
      h.ix = h.sink > 0.1 && !w.touches.size ? Math.sin(w.t * 0.7) * 0.5 : 0; // a step now and then keeps the kite up
      if (!w.touches.size) h.pull = h.give = false;
      else if (h.pull ? h.len < MIN + 2 : h.give ? h.len > MAX - 1 : true) (h.give = !h.give), (h.pull = !h.give);
    });
    me += w.fliers[0].cuts, (kid += w.fliers[1].cuts);
  }
  console.log(`alone: ${me / 8} cuts to the kid's ${kid / 8}`);
  assert.ok(me + kid >= 8, "alone there is no fight");
  assert.ok(me > kid * 0.6, "the village kid is too strong");
}
console.log("ok");
