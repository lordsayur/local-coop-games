// Checks the Coin Clash level data (no browser, no server): node apps/web/e2e/map.mjs
// Needs a Node that runs .ts directly (22.18+). Tiers must be climbable, coins reachable and unburied, bridges meeting platforms.
import assert from "node:assert/strict";
import { BLOCKS, BRIDGES, HALF_D, HALF_W, PROP_SPEC, PROPS, coinSpots, floorAt, gapTo, hides } from "../src/games/coin-clash-map.ts";

const gap = (a, b) => Math.hypot(Math.max(0, Math.abs(a.x - b.x) - (a.w + b.w) / 2), Math.max(0, Math.abs(a.z - b.z) - (a.d + b.d) / 2));
const inside = (o, x, z, m = 0) => Math.abs(x - o.x) < o.w / 2 - m && Math.abs(z - o.z) < o.d / 2 - m;

for (const o of BLOCKS) {
  // a jump clears 1.84 and covers about 2.5 m on the flat: every block above 1.5 needs one a tier lower within 2.5 m
  if (o.h > 1.5) assert.ok(BLOCKS.some((p) => p !== o && Math.abs(p.h - (o.h - 1.5)) < 0.01 && gap(o, p) <= 2.5), `${o.kind} at ${o.x},${o.z} (h ${o.h}) cannot be climbed`);
  assert.equal(coinSpots(o).length, o.n, `${o.kind} at ${o.x},${o.z}: wrong coin count`);
  for (const [x, z] of coinSpots(o)) {
    assert.ok(inside(o, x, z, 0.3), `coin at ${x},${z} is off its platform`);
    assert.ok(!BLOCKS.some((p) => p.h > o.h && inside(p, x, z, -0.3)), `coin at ${x},${z} is buried in a taller block`);
  }
}
for (const b of BRIDGES) {
  for (const x of [b.x - b.len / 2, b.x + b.len / 2]) assert.ok(BLOCKS.some((o) => o.h === b.h && inside(o, x + (x < b.x ? 0.01 : -0.01), b.z) || (o.h === b.h && Math.abs(Math.abs(x - o.x) - o.w / 2) < 0.01 && inside(o, o.x, b.z))), `a bridge end at x ${x} meets no platform of height ${b.h}`);
}
const b = BRIDGES[0];
assert.equal(floorAt(b.x, b.z, 0, 0), 0, "under a bridge is the ground");
assert.equal(floorAt(b.x, b.z, b.h, 0), b.h, "on a bridge is its deck");
assert.equal(floorAt(b.x, b.z, b.h, 5), 0, "rising through a bridge from below must not snap to it");
assert.equal(floorAt(b.x, b.z + 2, b.h, 0), 0, "off the side of a bridge you fall");
for (const p of PROPS) {
  const r = PROP_SPEC[p.kind].r;
  assert.ok(Math.abs(p.x) < HALF_W - r && Math.abs(p.z) < HALF_D - r, `${p.kind} at ${p.x},${p.z} is outside the yard`);
  assert.ok(BLOCKS.every((o) => gapTo(o, p.x, p.z) > r), `${p.kind} at ${p.x},${p.z} starts inside a platform`);
  assert.ok(p.z < HALF_D - 2.5, `${p.kind} at ${p.x},${p.z} is in the spawn row`);
}
const cam = { x: 0, y: 30, z: 20 };
assert.equal(hides(cam, { x: 0.5, y: 0.7, z: -6.9 }), true, "behind the house is hidden from the camera");
assert.equal(hides(cam, { x: 0, y: 0.7, z: 10.8 }), false, "open ground in front is not");
assert.equal(hides(cam, { x: 0, y: 4.7, z: -4 }), false, "standing on the loft roof is not");
console.log(`ok: ${BLOCKS.length} platforms, ${BRIDGES.length} bridges, ${BLOCKS.reduce((n, o) => n + o.n, 0)} platform coins`);
