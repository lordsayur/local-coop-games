// Checks the Tambang Rush level data and boat maths (no browser, no server): node apps/web/e2e/tambang-map.mjs
// Needs a Node that runs .ts directly (22.18+). Every tambing is a berth in open water that a boat can reach from every
// other, destinations are far enough and never the same group, fares grow with distance, a hard fast turn is over the
// throw limit while a slow one is not, the walls stop a boat, and the ship lane is clear water.
import assert from "node:assert/strict";
import { AI_STOPS, HALF_D, HALF_W, HULL_R, LANE_X, LAND_X, SHIP, TAMBING, TITI, VILLAGES, VMAX, berthAt, clear, destination, end, fare, hullWalls, inWake, junkX, push, shipBox, steer, throwLimit, titiAt } from "../src/games/tambang-map.ts";

assert.equal(VILLAGES.length, 5, "five Kampong Ayer groups");
assert.equal(TAMBING.length, 15, "five on land, two per village");
VILLAGES.forEach((_, i) => {
  const faces = TAMBING.filter((t) => t.village === i).map((t) => t.face).sort();
  assert.deepEqual(faces, [-1, 1], `village ${i} has a tambing on both sides`);
});

// every berth is open water a whole boat fits in, and berths are apart
for (const t of TAMBING) {
  assert.ok(clear(t.x, t.z, HULL_R + 0.2), `${t.name}: the berth is not open water`);
  assert.equal(berthAt(t.x, t.z), TAMBING.indexOf(t));
  for (const o of TAMBING) if (o !== t) assert.ok(Math.hypot(o.x - t.x, o.z - t.z) > 4, `${t.name} and ${o.name} berths overlap`);
}

// reachable: flood the water on a 0.5 m grid (cells a hull fits in, titi are open) from the first berth
const S = 0.5;
const key = (i, j) => i * 1000 + j;
const ok = (i, j) => clear(-HALF_W + i * S, -HALF_D + j * S, HULL_R);
const ci = (x) => Math.round((x + HALF_W) / S);
const cj = (z) => Math.round((z + HALF_D) / S);
const seen = new Set([key(ci(TAMBING[0].x), cj(TAMBING[0].z))]);
const todo = [[ci(TAMBING[0].x), cj(TAMBING[0].z)]];
while (todo.length) {
  const [i, j] = todo.pop();
  for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const n = key(i + a, j + b);
    if (!seen.has(n) && ok(i + a, j + b)) seen.add(n), todo.push([i + a, j + b]);
  }
}
for (const t of TAMBING) assert.ok(seen.has(key(ci(t.x), cj(t.z))), `${t.name} cannot be reached by boat`);
// the titi stand over water a boat can reach (they are shortcuts, not walls)
for (const b of TITI) assert.ok(seen.has(key(ci(b.x), cj(b.z))), `the titi at ${b.x},${b.z} is not over open water`);
assert.ok(titiAt(TITI[0].x, TITI[0].z));

// destinations: never the same group, at least 25 m, every tambing has some; fares grow with distance
for (let i = 0; i < TAMBING.length; i++)
  for (const r of [0, 0.3, 0.6, 0.99]) {
    const d = destination(i, r);
    assert.ok(d >= 0 && d < TAMBING.length, `${TAMBING[i].name} has nowhere to send customers`);
    assert.notEqual(TAMBING[d].village, TAMBING[i].village);
    assert.ok(Math.hypot(TAMBING[d].x - TAMBING[i].x, TAMBING[d].z - TAMBING[i].z) >= 25);
  }
const f = TAMBING.map((t) => fare(TAMBING[0], t));
assert.ok(fare(TAMBING[0], TAMBING.at(-1)) > fare(TAMBING[0], TAMBING[5]), "a longer trip pays more");
assert.ok(f.every((x) => x * 2 === Math.round(x * 2)), "fares are in half dollars");
assert.ok(Math.max(...f) <= 9 && Math.min(...f.filter((x, i) => TAMBING[i].village >= 0)) >= 3, `fares ${f}`);

// handling: full speed then a hard turn throws (over the limit), a slow turn does not
const run = (speed, steps = 120) => {
  const b = { x: -5, z: 0, h: 0, vx: 0, vz: 0, w: 0 };
  for (let i = 0; i < steps; i++) steer(b, 0, speed, VMAX, 1 / 60);
  let worst = 0;
  for (let i = 0; i < 40; i++) worst = Math.max(worst, steer(b, speed, 0, VMAX, 1 / 60));
  return worst;
};
assert.ok(run(1) > throwLimit(1, false), `a full-speed hard turn should throw (${run(1).toFixed(1)})`);
assert.ok(run(0.3) < throwLimit(2, false), `a slow turn must not throw (${run(0.3).toFixed(1)})`);
// a boat keeps going after the stick is let go, then stops
{
  const b = { x: -5, z: -15, h: 0, vx: 0, vz: 0, w: 0 };
  for (let i = 0; i < 180; i++) steer(b, 0, 1, VMAX, 1 / 60);
  assert.ok(Math.abs(b.vz - VMAX) < 0.5, "reaches top speed in 3 s");
  for (let i = 0; i < 300; i++) steer(b, 0, 0, VMAX, 1 / 60);
  assert.ok(Math.hypot(b.vx, b.vz) < 0.2, "coasts to a stop");
}
// a boat driven into the land stops at the wharf
{
  const b = { x: LAND_X + 4, z: -4, h: -Math.PI / 2, vx: 0, vz: 0, w: 0 };
  for (let i = 0; i < 240; i++) steer(b, -1, 0, VMAX, 1 / 60), hullWalls(b);
  assert.ok(end(b, 1).x >= LAND_X + HULL_R - 0.05, "the bow is through the wharf");
}
// the ship lane is open water end to end, and a wake line widens as it ages
for (let z = -HALF_D + 4; z < HALF_D - 4; z += 1) assert.ok(clear(LANE_X, z, SHIP.wid / 2), `the ship lane is blocked at z ${z}`);
assert.ok(!push({ x: LANE_X, z: 0 }, 1, [shipBox(40)]), "a ship off the field blocks nothing");
assert.ok(!inWake(0, 0, LANE_X + 7, 0) && inWake(0, 3, LANE_X + 7, 0));
// the AI taxis only run between stops in plain sight of each other across the river
for (const a of AI_STOPS) assert.ok(TAMBING[a].x < 8, "an AI stop is off the main river");
for (const r of [0, 0.25, 0.5, 0.75, 0.999]) assert.ok(clear(junkX(r), -HALF_D + 1, 0.4), `rubbish enters inside something at ${junkX(r)}`);
console.log("tambang-map: ok");
