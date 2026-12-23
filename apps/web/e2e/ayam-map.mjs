// Checks the Ayam Rush level data (no browser, no server): node apps/web/e2e/ayam-map.mjs
// Needs a Node that runs .ts directly (22.18+). The street is fair (east = west turned round), coops are reachable and
// roomy, nothing solid sits on the road, a random field never blocks a gate or buries the spawn rows, and rain makes
// puddles that dry into mud.
import assert from "node:assert/strict";
import { BOULDER, BOXES, CAR, DISCS, GATE, HALF_D, HALF_W, HENS_A_SIDE, HOUSE_AT, LANES, PENS, PEN_D, PEN_W, ROAD, WILD, carHits, clear, grip, inPen, dodgeChance, henSpawns, makeField, penRect, penSlot, rockAt, soak, spawn, view, edge, walls } from "../src/games/ayam-map.ts";

// fair: every box and disc has a twin turned half way round the centre
const near = (a, b) => Math.abs(a.x + b.x) < 1e-9 && Math.abs(a.z + b.z) < 1e-9;
for (const b of BOXES) assert.ok(BOXES.some((o) => near(b, o) && o.w === b.w && o.d === b.d), `box ${JSON.stringify(b)} has no twin`);
const wild = new Set(WILD);
for (const d of DISCS) if (!wild.has(d)) assert.ok(DISCS.some((o) => near(d, o) && o.kind === d.kind), `disc ${JSON.stringify(d)} has no twin`);
// ...and what grows past the yards is mirrored left to right, as the camera's view is
for (const d of WILD) {
  assert.ok(WILD.some((o) => o.x === -d.x && o.z === d.z && o.kind === d.kind && o.r === d.r), `wild ${JSON.stringify(d)} has no twin`);
  assert.ok(Math.abs(d.x) > HALF_W || Math.abs(d.z) > HALF_D, `a wild ${d.kind} grows in a yard`);
}
assert.ok(WILD.filter((d) => Math.abs(d.z) < HALF_D && Math.abs(d.x) < edge(d.z)).length >= 16, "the ground past the yards is bare");
// the road is open: no solid thing in either lane or beside it
for (const b of BOXES) assert.ok(Math.abs(b.x) - b.w / 2 > ROAD, `a box is on the road: ${JSON.stringify(b)}`);
for (const d of DISCS) assert.ok(Math.abs(d.x) - d.r > ROAD, `a ${d.kind} is on the road`);
// each coop: in the middle of the street, its gate away from the road; you can walk in (a 0.8 m player through the gap), and it holds a dozen chickens
PENS.forEach((p, t) => {
  assert.ok(p.z === 0 && Math.sign(p.s) === Math.sign(p.x), "the coops stand back to back in the middle, gates to their own yards");
  assert.ok(GATE > 1.2, "the gate is wide enough for a carrier");
  const gate = { x: p.x + p.s * (PEN_W / 2 + 0.3), z: p.z };
  assert.ok(clear(gate.x, gate.z, 0.4), "the way in is blocked");
  const inside = { x: p.x + p.s * 0.8, z: p.z };
  assert.equal(inPen(inside.x, inside.z), t);
  assert.ok(clear(inside.x, inside.z, 0.4), "nowhere to stand inside");
  const r = penRect(t);
  assert.ok((r.x1 - r.x0) * (r.z1 - r.z0) > 6, "coop floor is too small");
  assert.ok(Math.abs(p.x) - PEN_W / 2 > ROAD && Math.abs(p.z) + PEN_D / 2 < HALF_D, "the coop pokes onto the road or off the field");
  // walking at the gate from the yard gets you in
  const q = { x: gate.x + p.s * 2, z: p.z };
  for (let i = 0; i < 80; i++) (q.x -= p.s * 0.05), walls(q, 0.4);
  assert.equal(inPen(q.x, q.z), t, "walking straight at the gate must end inside the coop");
});
// walls keep you on the field and out of houses
const p = { x: -14, z: HOUSE_AT[0].z };
for (let i = 0; i < 100; i++) (p.x -= 0.1), walls(p, 0.4);
assert.ok(p.x > HOUSE_AT[0].x + 3, "a house is not solid");
// four a side: every spawn spot is clear and on its own side
for (const t of [0, 1]) for (let k = 0; k < 4; k++) {
  const s = spawn(t, k);
  assert.ok(clear(s.x, s.z, 0.45) && (t ? s.x > ROAD : s.x < -ROAD), `spawn ${t}/${k} is blocked`);
}
Object.assign(p, { x: 99, z: -99 });
walls(p, 0.4);
assert.ok(p.x < edge(p.z) && p.x > HALF_W && p.z >= view.z0, "the edge of the screen is the only boundary: past the yards, not past the view");
// cars: a car in its lane hits a player on the road and misses one in the yard
assert.ok(carHits(0, 0, LANES[0], 1, 0.3) && !carHits(0, 0, -6, 0, 0.3) && !carHits(0, 0, LANES[0], CAR.len, 0.3));
// random fields: many seeds, always enough of everything, nothing on the road, coops or solids; dry until it rains
for (let seed = 1; seed <= 300; seed++) {
  const f = makeField(seed);
  assert.ok(f.spots.length >= 10 && f.rocks.length >= 18, `seed ${seed}: too few spots or rocks`);
  for (const q of [...f.spots, ...f.rocks]) {
    assert.ok(Math.abs(q.x) > ROAD + q.r, `seed ${seed}: on the road`);
    assert.ok(clear(q.x, q.z, q.r * 0.6), `seed ${seed}: on a solid`);
    assert.equal(inPen(q.x, q.z, q.r), -1, `seed ${seed}: in a coop`);
    assert.ok(Math.abs(q.x) + q.r < HALF_W && Math.abs(q.z) + q.r < HALF_D, `seed ${seed}: off the field`);
  }
  assert.ok(f.rocks.some((r) => r.r < 0.3) && f.rocks.filter((r) => r.r >= BOULDER).length === 6, `seed ${seed}: want pebbles and six boulders`);
  // fair: the random ground and the chickens are the same on both sides, turned round
  for (const k of ["spots", "rocks"]) for (const q of f[k]) assert.ok(f[k].some((o) => near(q, o) && o.r === q.r), `seed ${seed}: a ${k} has no twin`);
  assert.ok(f.spots.every((q) => f.spots.some((o) => near(q, o) && o.wait === q.wait)), `seed ${seed}: puddles fill in a different order`);
  const hs = henSpawns(seed);
  assert.equal(hs.length, HENS_A_SIDE * 2 + 1, `seed ${seed}: want ${HENS_A_SIDE * 2 + 1} chickens`);
  for (const h of hs) assert.ok(hs.some((o) => near(h, o)), `seed ${seed}: a chicken has no twin`);
  for (const h of hs.slice(0, -1)) assert.ok(Math.abs(h.x) > 3 && clear(h.x, h.z, 0.8) && inPen(h.x, h.z) < 0, `seed ${seed}: a chicken starts in a bad spot`);
  assert.ok(!carHits(0, 0, hs.at(-1).x, 0, 0.1) && !carHits(1, 0, hs.at(-1).x, 0, 0.1), "the middle chicken starts between the lanes");
  // only boulders trip
  const big = f.rocks.find((r) => r.r >= BOULDER);
  const small = f.rocks.find((r) => r.r < BOULDER);
  assert.ok(rockAt(f, big.x, big.z) && !rockAt(f, small.x, small.z), `seed ${seed}: pebbles must not trip`);
  const s = f.spots[0];
  assert.equal(grip(f, s.x, s.z).kind, "dry", "the ground starts dry");
  for (let t = 0; t < 20; t += 0.1) soak(f, true, 0.1); // a 20 s shower fills every spot
  assert.ok(f.spots.every((q) => q.water === 1 && q.mud === 0), `seed ${seed}: rain must fill every spot`);
  assert.equal(grip(f, s.x, s.z).kind, "puddle");
  for (let t = 0; t < 8; t += 0.1) soak(f, false, 0.1); // then it stops: the water soaks away into mud
  assert.ok(f.spots.every((q) => q.water === 0 && q.mud > 0.95), `seed ${seed}: puddles must dry into mud`);
  assert.equal(grip(f, s.x, s.z).kind, "mud");
  assert.ok(grip(f, s.x, s.z).k < 0.72);
  assert.equal(grip(f, 0, 0).kind, "dry");
}
// coops: twenty roosts each, inside the coop, clear of each other and the hutch, the same on both sides
for (const t of [0, 1]) for (let i = 0; i < 20; i++) {
  const q = penSlot(t, i);
  assert.equal(inPen(q.x, q.z), t, `roost ${t}/${i} is outside the coop`);
  assert.ok(clear(q.x, q.z, 0.15), `roost ${t}/${i} is in the hutch or a fence`);
  for (let j = 0; j < i; j++) assert.ok(Math.hypot(penSlot(t, j).x - q.x, penSlot(t, j).z - q.z) > 0.5, "roosts overlap");
  assert.ok(near(q, penSlot(1 - t, i)), "roosts are not mirrored");
}
// nobody gets shut in: walking (a 0.8 m wide player) from the road reaches both coops, every spawn spot and every open metre of the field
{
  const S = 0.25;
  const key = (i, j) => i * 1000 + j;
  const free = (i, j) => j * S >= view.z0 && j * S <= view.z1 - 0.5 && Math.abs(i * S) <= edge(j * S) - 0.5 && clear(i * S, j * S, 0.4);
  const seen = new Set([key(0, 0)]);
  for (const q = [[0, 0]]; q.length; ) {
    const [i, j] = q.pop();
    for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) if (!seen.has(key(a, b)) && free(a, b)) seen.add(key(a, b)), q.push([a, b]);
  }
  let open = 0;
  for (let i = -45 / S; i <= 45 / S; i++) for (let j = -25 / S; j <= 25 / S; j++) open += free(i, j) ? 1 : 0;
  assert.ok(seen.size > open * 0.995, `${open - seen.size} of ${open} open cells are shut in`);
  const at = (x, z) => seen.has(key(Math.round(x / S), Math.round(z / S)));
  PENS.forEach((c) => assert.ok(at(c.x + c.s, c.z), "a coop cannot be walked into"));
  for (const t of [0, 1]) for (let k = 0; k < 4; k++) assert.ok(at(spawn(t, k).x, spawn(t, k).z), "a spawn spot is shut in");
}
// a dive from close up is never dodged; from far it is, at most 0.3
assert.equal(dodgeChance(0), 0);
assert.equal(dodgeChance(1.6), 0);
for (let d = 1.6; d < 6; d += 0.1) assert.ok(dodgeChance(d + 0.1) >= dodgeChance(d) && dodgeChance(d) <= 0.3);
assert.equal(dodgeChance(10), 0.3);
assert.equal(dodgeChance(10, true), 0.85); // the golden one
console.log("ok: fair street, fair ground and chickens, roosts, dodges, open road, reachable coops, 300 random fields, rain then mud");
