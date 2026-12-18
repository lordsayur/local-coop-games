// Checks the Kampong Clash level data (no browser, no server): node apps/web/e2e/map.mjs
// Needs a Node that runs .ts directly (22.18+). Tiers must be climbable, coins reachable and unburied.
import assert from "node:assert/strict";
import { BLOCKS, HALF_D, HALF_W, PROP_SPEC, PROPS, coinSpots, floorAt, gapTo, hides } from "../src/games/kampong-map.ts";

const gap = (a, b) => Math.hypot(Math.max(0, Math.abs(a.x - b.x) - (a.w + b.w) / 2), Math.max(0, Math.abs(a.z - b.z) - (a.d + b.d) / 2));
const inside = (o, x, z, m = 0) => Math.abs(x - o.x) < o.w / 2 - m && Math.abs(z - o.z) < o.d / 2 - m;

for (const o of BLOCKS) {
  // a jump clears 1.84 and covers about 2.5 m on the flat: every block above 1.5 needs one 0.3..1.5 lower within 2.5 m
  // (solid masses, a house or a post, are walls and are not meant to be climbed)
  if (o.h > 1.5 && o.n + o.v > 0) assert.ok(BLOCKS.some((p) => p !== o && o.h - p.h >= 0.3 && o.h - p.h <= 1.5 && p.h >= o.h - 1.5 && gap(o, p) <= 2.5), `${o.kind} at ${o.x},${o.z} (h ${o.h}) cannot be climbed`);
  assert.equal(coinSpots(o).length, o.n, `${o.kind} at ${o.x},${o.z}: wrong coin count`);
  for (const [x, z] of coinSpots(o)) {
    assert.ok(inside(o, x, z, 0.3), `coin at ${x},${z} is off its platform`);
    assert.ok(!BLOCKS.some((p) => p.h > o.h && inside(p, x, z, -0.3)), `coin at ${x},${z} is buried in a taller block`);
  }
}
for (const p of PROPS) {
  const r = PROP_SPEC[p.kind].r;
  assert.ok(Math.abs(p.x) < HALF_W - r && Math.abs(p.z) < HALF_D - r, `${p.kind} at ${p.x},${p.z} is outside the yard`);
  assert.ok(BLOCKS.every((o) => gapTo(o, p.x, p.z) > r), `${p.kind} at ${p.x},${p.z} starts inside a platform`);
  assert.ok(p.z < HALF_D - 2.5, `${p.kind} at ${p.x},${p.z} is in the spawn row`);
}
const cam = { x: 0, y: 30, z: 20 };
assert.equal(hides(cam, { x: 0.5, y: 0.7, z: -9.5 }), true, "behind the house is hidden from the camera");
assert.equal(hides(cam, { x: 0, y: 0.7, z: 10.8 }), false, "open ground in front is not");
assert.equal(hides(cam, { x: 0, y: 1.5, z: -1.7 }), true, "under the house's steep roof is hidden too");
assert.equal(floorAt(0, -1.7, 0, 0), 0.8, "the serambi floor is 0.8 up");
assert.equal(floorAt(-12.9, -4.5, 0, 0), 0.95, "the truck bed is the step into the bangsal");
for (const o of BLOCKS.filter((o) => o.kind === "crate")) assert.ok(o.w <= 1.6 + 1e-9 && o.d <= 1.6 + 1e-9, "a crate block is at most a 2 x 2 stack of 0.8 m crates");
console.log(`ok: ${BLOCKS.length} platforms, ${BLOCKS.reduce((n, o) => n + o.n, 0)} platform coins`);
