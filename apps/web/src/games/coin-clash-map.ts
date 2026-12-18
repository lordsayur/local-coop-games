// Coin Clash level: towers of kit blocks joined by narrow beams. Pure data and maths (no three.js), so the host stays
// about rendering and this stays checkable (e2e/coin-map.mjs).
//
// A jump rises 1.84 and carries about 4.9 m on the flat, so every tier is 0.8 (one kit block) above the last.
// Each side: stairs -> 0.8 -> 1.6, a 1.5 m gap up to 2.4, then 3.2, and a beam across to the centre tower.
// Behind the centre tower, the vault is 6.4 m away: too far to jump. Its bridge only runs while someone stands on a
// plate on the ground (one stays down, a teammate goes up). In front, a lone 2.4 pillar: a long leap down from the
// centre tower, or a jump off a friend's head (heads are walkable).
// Coin value follows the risk: the ground 1, 0.8 to 2.4 is 5, the 3.2 tops, the beams, the pillar and the vault 10.

export const HALF_W = 15;
export const HALF_D = 11;
export const RADIUS = 0.45;
export const STEP = 0.36; // walk straight up anything this low: stair steps, plates
export const FOOT = 0.2; // you still stand on an edge while your centre is this far past it
export const HEAD = 1.7; // standing on someone's head puts your feet this high above theirs
export const TIER = 0.8;

export type Kind = "block" | "stairs" | "beam" | "plate";
export interface Block {
  kind: Kind;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number; // top
  t?: number; // thickness, for things that float (beams); default: down to the ground
  gate?: boolean; // the vault bridge: only there while a plate is down
}

const side = (s: 1 | -1): Block[] => [
  { kind: "stairs", x: 13 * s, z: 0.2, w: 1.2, d: 1.6, h: 0.8 }, // climbs toward the back (-z)
  { kind: "block", x: 13 * s, z: -1.6, w: 2, d: 2, h: 0.8 },
  { kind: "block", x: 11 * s, z: -1.6, w: 2, d: 2, h: 1.6 },
  { kind: "block", x: 7.5 * s, z: -1.6, w: 2, d: 2, h: 2.4 }, // 1.5 m gap: the first real jump
  { kind: "block", x: 5.5 * s, z: -1.6, w: 2, d: 2, h: 3.2 },
  { kind: "beam", x: 2.75 * s, z: -1.6, w: 3.5, d: 0.3, h: 3.2, t: 0.16 },
  { kind: "block", x: 8 * s, z: 5, w: 2, d: 2, h: 0.8 }, // a low step near the spawn
  { kind: "plate", x: 4 * s, z: 7.5, w: 1.1, d: 1.1, h: 0.35 },
];

export const BLOCKS: Block[] = [
  ...side(-1),
  ...side(1),
  { kind: "block", x: 0, z: -1.6, w: 2, d: 2, h: 3.2 }, // the centre tower
  { kind: "block", x: 0, z: -10, w: 2, d: 2, h: 3.2 }, // the vault
  { kind: "beam", x: 0, z: -5.8, w: 0.6, d: 6.4, h: 3.2, t: 0.16, gate: true },
  { kind: "block", x: 0, z: 5, w: 2, d: 2, h: 2.4 }, // the lone pillar
];
export const GATE = BLOCKS.find((o) => o.gate)!;
export const PLATES = BLOCKS.filter((o) => o.kind === "plate");

/** Fixed coins (worth more than the ground ones, and they come back a while after they are taken). */
export const SPOTS: { x: number; z: number; v: number }[] = [
  ...[-1, 1].flatMap((s) => [
    { x: 11 * s, z: -1.6, v: 5 },
    { x: 7.5 * s, z: -1.6, v: 5 },
    { x: 8 * s, z: 5, v: 5 },
    { x: 5.5 * s, z: -1.6, v: 10 },
    { x: 2.75 * s, z: -1.6, v: 10 }, // mid-beam
  ]),
  { x: 0, z: -1.6, v: 10 },
  { x: 0, z: 5, v: 10 },
  { x: -0.5, z: -10, v: 10 },
  { x: 0.5, z: -10, v: 10 },
];

/** Stairs are four 0.2 steps for the physics (the art draws one piece). Step i is 0.4 deep, rising toward -z. */
const steps = (o: Block): Block[] =>
  [0, 1, 2, 3].map((i) => ({ kind: "block", x: o.x, z: o.z + o.d / 2 - 0.2 - 0.4 * i, w: o.w, d: 0.4, h: 0.2 * (i + 1) }));

/** The solid boxes this frame, with the gate bridge run out `gate` of the way (0..1) from the centre tower. */
export const solids = (gate = 1): Block[] =>
  BLOCKS.flatMap((o) => {
    if (o.kind === "stairs") return steps(o);
    if (!o.gate) return [o];
    if (gate <= 0.01) return [];
    const front = o.z + o.d / 2; // the centre tower's end
    return [{ ...o, d: o.d * gate, z: front - (o.d * gate) / 2 }];
  });

const bottom = (o: Block) => (o.t ? o.h - o.t : 0);

/** Distance from a point to a block's footprint (0 inside). */
export const gapTo = (o: Block, x: number, z: number) =>
  Math.hypot(x - Math.min(Math.max(x, o.x - o.w / 2), o.x + o.w / 2), z - Math.min(Math.max(z, o.z - o.d / 2), o.z + o.d / 2));

/** Height of the floor under feet at (x, y, z): the highest top below the feet (or a step up). Tops above are ceilings you pass. */
export const floorAt = (x: number, z: number, y: number, gate = 1) => {
  let g = 0;
  for (const o of solids(gate)) if (o.h <= y + STEP && gapTo(o, x, z) < FOOT) g = Math.max(g, o.h);
  return g;
};

/** Keep a body (feet at y, 1.8 tall) out of the sides of whatever it overlaps in height. Returns the push-out normal, if any. */
export const walls = (p: { x: number; y: number; z: number }, gate = 1, r = RADIUS) => {
  let nx = 0;
  let nz = 0;
  if (p.x < -HALF_W + r) (p.x = -HALF_W + r), (nx = 1);
  if (p.x > HALF_W - r) (p.x = HALF_W - r), (nx = -1);
  if (p.z < -HALF_D + r) (p.z = -HALF_D + r), (nz = 1);
  if (p.z > HALF_D - r) (p.z = HALF_D - r), (nz = -1);
  for (const o of solids(gate)) {
    if (p.y >= o.h - STEP || p.y + 1.8 <= bottom(o)) continue; // on top (or stepping up), or passing under
    const cx = Math.min(Math.max(p.x, o.x - o.w / 2), o.x + o.w / 2);
    const cz = Math.min(Math.max(p.z, o.z - o.d / 2), o.z + o.d / 2);
    const dx = p.x - cx;
    const dz = p.z - cz;
    const dist = Math.hypot(dx, dz);
    if (dist < r && dist > 0) {
      p.x += (dx / dist) * (r - dist);
      p.z += (dz / dist) * (r - dist);
      nx = dx / dist;
      nz = dz / dist;
    }
  }
  return nx || nz ? [nx, nz] : undefined;
};

/** Is the straight line from the camera `c` to the point `p` cut by a block? (slab test on each box) */
export const hides = (c: { x: number; y: number; z: number }, p: { x: number; y: number; z: number }, gate = 1) =>
  solids(gate).some((o) => {
    let t0 = 0;
    let t1 = 0.97; // stop just short of the player
    const lo = [o.x - o.w / 2 + 0.02, bottom(o) + 0.02, o.z - o.d / 2 + 0.02];
    const hi = [o.x + o.w / 2 - 0.02, o.h - 0.02, o.z + o.d / 2 - 0.02];
    const a = [c.x, c.y, c.z];
    const d = [p.x - c.x, p.y - c.y, p.z - c.z];
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-9) {
        if (a[i] < lo[i] || a[i] > hi[i]) return false;
        continue;
      }
      const u = (lo[i] - a[i]) / d[i];
      const v = (hi[i] - a[i]) / d[i];
      t0 = Math.max(t0, Math.min(u, v));
      t1 = Math.min(t1, Math.max(u, v));
      if (t0 > t1) return false;
    }
    return true;
  });
