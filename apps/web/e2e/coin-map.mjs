// Checks the Coin Clash level data (no browser, no server): node apps/web/e2e/coin-map.mjs
// Needs a Node that runs .ts directly (22.18+). Every coin must be reachable, the vault must need its bridge, the pillar a leap or a head.
import assert from "node:assert/strict";
import { BLOCKS, GATE, HALF_D, HALF_W, HEAD, SPOTS, STEP, floorAt, solids, walls } from "../src/games/coin-clash-map.ts";

const JUMP = 1.84; // jump height, and 4.9 m of air on the flat at full speed
const gap = (a, b) => Math.hypot(Math.max(0, Math.abs(a.x - b.x) - (a.w + b.w) / 2), Math.max(0, Math.abs(a.z - b.z) - (a.d + b.d) / 2));
const reach = (from, to, open) => {
  if (to.gate && !open) return false;
  const up = to.h - from.h;
  const g = gap(from, to);
  if (up <= STEP) return g <= 0.05 || g < 4.4; // walk on or jump across (4.9 m less the edge give)
  return up <= JUMP - 0.04 && g < 2; // a jump up needs a short run-up gap
};
// flood fill from the ground through the solids (stairs as steps), with and without the gate
const climb = (open, boost = false) => {
  const all = solids(open ? 1 : 0);
  const ground = { x: 0, z: 0, w: HALF_W * 2, d: HALF_D * 2, h: 0 };
  const got = new Set([ground]);
  const q = [ground];
  if (boost) for (const o of all) if (o.h <= HEAD + JUMP - 0.04 && !got.has(o)) got.add(o), q.push(o); // off a friend's head
  while (q.length) {
    const a = q.pop();
    for (const b of all) if (!got.has(b) && (a === ground ? b.h <= JUMP - 0.04 || b.h <= STEP : reach(a, b, open))) got.add(b), q.push(b);
  }
  return got;
};
const top = (s) => [...solids(1)].filter((o) => Math.abs(floorAt(s.x, s.z, 99) - o.h) < 1e-9 && Math.abs(s.x - o.x) <= o.w / 2 && Math.abs(s.z - o.z) <= o.d / 2);
const alone = climb(false);
const bridge = climb(true);
for (const s of SPOTS) {
  const on = top(s);
  assert.ok(on.length, `coin ${s.x},${s.z} is not on anything`);
  assert.ok(on.some((o) => bridge.has(o)) || on.some((o) => climb(true, true).has(o)), `coin ${s.x},${s.z} (${s.v}) cannot be reached`);
}
const vault = BLOCKS.find((o) => o.z === -10);
const centre = BLOCKS.find((o) => o.x === 0 && o.z === -1.6);
const pillar = BLOCKS.find((o) => o.x === 0 && o.z === 5);
assert.ok(!alone.has(vault), "the vault must need its bridge");
assert.ok(bridge.has(vault), "the bridge reaches the vault");
assert.ok(gap(centre, vault) > 5.5, "the vault is too far to jump to");
assert.ok(pillar.h > JUMP && !BLOCKS.some((o) => o !== pillar && o.h >= pillar.h - STEP && gap(o, pillar) < 2), "the pillar needs a boost or a long leap");
assert.ok(gap(centre, pillar) < 5.4, "the leap from the centre tower to the pillar can be made");
assert.equal(GATE.d, gap(centre, vault), "the bridge spans the gap exactly");
assert.equal(floorAt(2.75, -1.6, 3.3), 3.2, "the beam holds you up");
assert.equal(floorAt(2.75, -1.6 + 0.4, 3.3), 0, "a step off the beam is a fall");
assert.equal(floorAt(2.75, -1.6, 1), 0, "under the beam is the ground");
assert.equal(floorAt(0, -5.8, 3.3, 0), 0, "no bridge, no floor");
assert.equal(floorAt(13, 0.8, 0), 0.2, "the first stair is a step up");
const p = { x: 2.75, y: 0, z: -1.6 };
assert.equal(walls(p), undefined, "you walk under the beam");
console.log(`ok: ${BLOCKS.length} pieces, ${SPOTS.length} tower coins, every coin reachable`);
