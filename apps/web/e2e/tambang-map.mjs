// Checks the Tambang Rush level data and boat maths (no browser, no server): node apps/web/e2e/tambang-map.mjs
// Needs a Node that runs .ts directly (22.18+). Every tambing is a berth in open water that a boat can reach from every
// other, destinations are far enough and never the same group, fares grow with distance, the walls stop a boat, and the ship lane is clear water.
import assert from "node:assert/strict";
import { HALF_D, HALF_W, HULL_R, LANE_X, LAND_X, MOORED, PLACES, SHIP, TAMBING, TITI, TOWN, VILLAGES, VMAX, bankX, berthAt, clear, destination, end, fare, hullWalls, inWake, junkX, push, shipBox, steer, titiAt, tripTo } from "../src/games/tambang-map.ts";

assert.equal(VILLAGES.length, 5, "five Kampong Ayer villages");
assert.equal(TAMBING.length, 12, "two tambing for every place");
PLACES.forEach((p, i) => assert.equal(TAMBING.filter((t) => t.place === i).length, 2, `${p.name} needs two tambing`));
for (const k of ["name", "mark", "color"]) assert.equal(new Set(PLACES.map((p) => p[k])).size, PLACES.length, `two places share a ${k}`);
VILLAGES.forEach((_, i) => assert.deepEqual(TAMBING.filter((t) => t.place === i).map((t) => t.face).sort(), [-1, 1], `village ${i} has a tambing on both sides`));

// spread out: decks far apart, in all four corners of the river and its middle
const gap = (a, b) => Math.hypot(Math.max(0, Math.abs(a.x - b.x) - (a.w + b.w) / 2), Math.max(0, Math.abs(a.z - b.z) - (a.d + b.d) / 2));
const decks = VILLAGES.flatMap((v, i) => v.decks.map((d) => ({ ...d, i })));
for (const a of decks) for (const b of decks) if (a !== b) assert.ok(gap(a, b) >= (a.i === b.i ? 9 : 12), `decks of ${VILLAGES[a.i].name} and ${VILLAGES[b.i].name} are only ${gap(a, b).toFixed(1)} m apart`);
for (const d of decks) {
  assert.ok(Math.abs(d.z) + d.d / 2 < HALF_D - 3.5, "no way round a deck at the screen's edge");
  assert.ok(bankX(d.z + d.d / 2) - d.x - d.w / 2 > 3.5, "no way round a deck at the far bank");
}
// the river is used from bank to bank and from the top of the screen to the bottom
const zs = TAMBING.map((t) => t.z);
assert.ok(Math.max(...zs) - Math.min(...zs) > HALF_D * 1.5, "the tambing leave the top or the bottom of the screen empty");
assert.ok(TAMBING.some((t) => bankX(t.z) - t.x < 10), "nothing to do by the far bank");

// every berth is open water a whole boat fits in, and berths are apart
for (const t of TAMBING) {
  assert.ok(clear(t.x, t.z, HULL_R + 0.2), `${PLACES[t.place].name}: the berth is not open water`);
  assert.equal(berthAt(t.x, t.z), TAMBING.indexOf(t));
  for (const o of TAMBING) if (o !== t) assert.ok(Math.hypot(o.x - t.x, o.z - t.z) > 5.4, `${PLACES[t.place].name} and ${PLACES[o.place].name} berths overlap`);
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
for (const t of TAMBING) assert.ok(seen.has(key(ci(t.x), cj(t.z))), `${PLACES[t.place].name} cannot be reached by boat`);
// the titi stand over water a boat can reach (they are shortcuts, not walls)
for (const b of TITI) assert.ok(seen.has(key(ci(b.x), cj(b.z))), `the titi at ${b.x},${b.z} is not over open water`);
assert.ok(titiAt(TITI[0].x, TITI[0].z));

// destinations: never where they already are, at least 20 m off, every tambing has at least four; fares grow with distance
for (let i = 0; i < TAMBING.length; i++) {
  const seen = new Set();
  for (let r = 0; r < 1; r += 0.02) seen.add(destination(i, r));
  assert.ok(seen.size >= 4, `${PLACES[TAMBING[i].place].name} sends customers to only ${seen.size} places`);
  for (const d of seen) assert.ok(d !== TAMBING[i].place && tripTo(TAMBING[i], d) >= 20);
}
const from = TAMBING[0];
const f = PLACES.map((_, i) => fare(from, i)).slice(0, TOWN);
assert.ok(fare(from, 3) > fare(from, 0), "a longer trip pays more");
assert.ok(f.every((x) => x * 2 === Math.round(x * 2)), "fares are in half dollars");
assert.ok(Math.max(...f) <= 9.5 && Math.min(...f) >= 2.5, `fares ${f}`);

// a boat keeps going after the stick is let go, then stops
{
  const b = { x: -20, z: -15, h: 0, vx: 0, vz: 0, w: 0 };
  for (let i = 0; i < 180; i++) steer(b, 0, 1, VMAX, 1 / 60);
  assert.ok(Math.abs(b.vz - VMAX) < 0.5, "reaches top speed in 3 s");
  for (let i = 0; i < 300; i++) steer(b, 0, 0, VMAX, 1 / 60);
  assert.ok(Math.hypot(b.vx, b.vz) < 0.2, "coasts to a stop");
}
// the brake: from full speed to a stop within a boat's length, throttle or not, and it holds against the current
{
  const b = { x: -20, z: -15, h: 0, vx: 0, vz: VMAX, w: 0 };
  const z0 = b.z;
  for (let i = 0; i < 60; i++) steer(b, 0, 1, VMAX, 1 / 60, true);
  assert.ok(Math.hypot(b.vx, b.vz) < 0.01, "the brake stops it in a second");
  assert.ok(b.z - z0 < 5.8, `braking took ${(b.z - z0).toFixed(1)} m`);
  const z1 = b.z;
  for (let i = 0; i < 120; i++) steer(b, 0, 0, VMAX, 1 / 60, true);
  assert.ok(Math.abs(b.z - z1) < 0.01, "a braked boat drifts");
}
// the far bank slants: a boat driven at it stops at the mud, anywhere along it
for (const z of [-30, 0, 30]) {
  const b = { x: bankX(z) - 5, z, h: Math.PI / 2, vx: 0, vz: 0, w: 0 };
  for (let i = 0; i < 240; i++) steer(b, 1, 0, VMAX, 1 / 60), hullWalls(b);
  assert.ok(end(b, 1).x < bankX(end(b, 1).z), "the bow is through the far bank");
}
// a boat driven into the land stops at the wharf
{
  const b = { x: LAND_X + 4, z: 5, h: -Math.PI / 2, vx: 0, vz: 0, w: 0 };
  for (let i = 0; i < 240; i++) steer(b, -1, 0, VMAX, 1 / 60), hullWalls(b);
  assert.ok(end(b, 1).x >= LAND_X + HULL_R - 0.05, "the bow is through the wharf");
}
// the ship lane is open water end to end, and a wake line widens as it ages
for (let z = -HALF_D + 4; z < HALF_D - 4; z += 1) assert.ok(clear(LANE_X, z, SHIP.wid / 2), `the ship lane is blocked at z ${z}`);
assert.ok(!push({ x: LANE_X, z: 0 }, 1, [shipBox(40)]), "a ship off the field blocks nothing");
assert.ok(!inWake(0, 0, LANE_X + 6, 0) && inWake(0, 3, LANE_X + 6, 0));
// room beside the ship to get out of her way, on both sides; nothing moored in a berth
assert.ok(LANE_X - SHIP.wid / 2 - LAND_X >= 12 && Math.min(...decks.map((d) => d.x - d.w / 2)) - LANE_X >= 12, "the river is tight beside the ship");
for (const m of MOORED) for (const t of TAMBING) assert.ok(Math.hypot(Math.max(0, Math.abs(m.x - t.x) - m.w / 2), Math.max(0, Math.abs(m.z - t.z) - m.d / 2)) > 1.5, `a moored boat is in ${PLACES[t.place].name}'s berth`);
for (const r of [0, 0.25, 0.5, 0.75, 0.999]) assert.ok(clear(junkX(r), -HALF_D + 1, 0.4), `rubbish enters inside something at ${junkX(r)}`);
console.log("tambang-map: ok");
