// Coin Clash level: a Brunei kampong. Pure data and maths (no three.js), so the host file stays about
// rendering and this stays checkable (see e2e/map.mjs).
//
// Platforms are solid from the side and walkable on top. Tiers rise 1.5 (a jump clears 1.84):
//   h 1    from the ground      h 2.5  from an h 1 platform      h 4  from an h 2.5 platform
// Coin value follows how hard the spot is: the ground 1 and the easy platforms 5 are plentiful; the few 10s sit on
// the hardest spots (the loft roof, the top of the crate tower, the water tank, the far crate, the bridges).

export const HALF_W = 19;
export const HALF_D = 12;
export const RADIUS = 0.5;

export type Kind = "porch" | "house" | "loft" | "garage" | "car" | "balai" | "warung" | "dapur" | "crate" | "tank" | "coop" | "boat";

export interface Block {
  kind: Kind;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  v: number; // value of each coin on top
  n: number; // how many coins sit on top (0 = a stepping stone)
  at?: [number, number][]; // coin spots relative to the centre; default: end to end along the long side
}

export const BLOCKS: Block[] = [
  // the house in the middle: porch -> roof -> loft roof
  { kind: "porch", x: 0, z: 0.5, w: 6, d: 3, h: 1, v: 5, n: 2 },
  { kind: "house", x: 0, z: -3.5, w: 8, d: 5, h: 2.5, v: 5, n: 3, at: [[-3, 0], [3, 0], [0, 1.6]] },
  { kind: "loft", x: 0, z: -4, w: 4, d: 2.5, h: 4, v: 10, n: 2 },
  // the garage on the left, with the car parked in front as a step
  { kind: "garage", x: -11, z: -4.5, w: 6, d: 4, h: 2.5, v: 5, n: 2 },
  { kind: "car", x: -11, z: -0.8, w: 2.4, d: 3.4, h: 1, v: 0, n: 0 },
  // the balai (raised hut) on the right, reached by a crate
  { kind: "balai", x: 10.5, z: -4.5, w: 4, d: 3.5, h: 2.5, v: 5, n: 2 },
  { kind: "crate", x: 11.5, z: -1, w: 2, d: 2, h: 1, v: 0, n: 0 },
  // front: a crate tower going up on the left, a gap to jump to the warung (shop) on the right
  { kind: "crate", x: -6, z: 6.5, w: 3, d: 2, h: 1, v: 5, n: 1 },
  { kind: "crate", x: -8.4, z: 6.5, w: 1.6, d: 1.6, h: 2.5, v: 5, n: 1 },
  { kind: "crate", x: -10.2, z: 6.5, w: 1.4, d: 1.4, h: 4, v: 10, n: 1 },
  { kind: "crate", x: 5.5, z: 6.5, w: 3, d: 2, h: 1, v: 5, n: 1 },
  { kind: "warung", x: 12, z: 6, w: 5, d: 3, h: 1, v: 5, n: 2 },
  // behind the house: the dapur (kitchen), crates, and the water tank in the far corner
  { kind: "dapur", x: 0, z: -9, w: 5, d: 2.2, h: 1, v: 5, n: 1 },
  { kind: "crate", x: -7, z: -9.4, w: 3, d: 2, h: 1, v: 5, n: 1 },
  { kind: "crate", x: 7.5, z: -9.4, w: 3, d: 2, h: 1, v: 5, n: 1 },
  { kind: "crate", x: 10.5, z: -9.6, w: 1.6, d: 1.6, h: 2.5, v: 10, n: 1 },
  { kind: "crate", x: -13, z: -9.5, w: 2, d: 2, h: 1, v: 0, n: 0 },
  { kind: "crate", x: -15.2, z: -9.5, w: 1.8, d: 1.8, h: 2.5, v: 5, n: 1 },
  { kind: "tank", x: -17.3, z: -9.5, w: 1.8, d: 1.8, h: 4, v: 10, n: 1 },
  // the sides: a chicken coop, and an upturned perahu (boat) on trestles
  { kind: "coop", x: 16.5, z: 1, w: 2.6, d: 3, h: 1, v: 5, n: 1 },
  { kind: "boat", x: -16.5, z: 2, w: 2, d: 4.6, h: 1, v: 5, n: 1 },
];

/** A rope bridge along x with no handrails: it rolls from side to side and slides you off. One coin of 10 at its middle. */
export interface Bridge {
  x: number;
  z: number;
  len: number;
  w: number;
  h: number;
  phase: number;
}
export const BRIDGES: Bridge[] = [
  { x: -6, z: -4.2, len: 4, w: 1.3, h: 2.5, phase: 0 }, // garage roof <-> house roof
  { x: 6.25, z: -4.2, len: 4.5, w: 1.3, h: 2.5, phase: 2.1 }, // house roof <-> balai
];
export const BRIDGE_COIN = 10;
export const SLIDE = 12; // sideways speed per radian of roll: a still player slips off in about a second

/** Loose things on the ground that players (and pushes) shove around. They stay on the ground. */
export type PropKind = "ball" | "barrel" | "box" | "chicken";
export const PROP_SPEC: Record<PropKind, { r: number; mass: number; bounce: number; drag: number }> = {
  ball: { r: 0.3, mass: 0.3, bounce: 0.8, drag: 0.7 }, // a sepak takraw ball: light, rolls far
  barrel: { r: 0.42, mass: 2, bounce: 0.3, drag: 3 },
  box: { r: 0.42, mass: 1.4, bounce: 0.2, drag: 5 },
  chicken: { r: 0.28, mass: 0.5, bounce: 0.3, drag: 6 }, // wanders, and runs from players
};
export const PROPS: { kind: PropKind; x: number; z: number }[] = [
  { kind: "ball", x: 2, z: 4 },
  { kind: "ball", x: -3, z: 3.5 },
  { kind: "barrel", x: -15, z: -4 },
  { kind: "barrel", x: -15.6, z: -2.9 },
  { kind: "barrel", x: 15, z: 8.8 },
  { kind: "barrel", x: 8, z: 1 },
  { kind: "box", x: -4, z: 4.5 },
  { kind: "box", x: 4, z: 3 },
  { kind: "chicken", x: 15, z: -1 },
  { kind: "chicken", x: 14, z: 3.5 },
  { kind: "chicken", x: 13.5, z: -3 },
  { kind: "chicken", x: -2, z: 5 },
];

/** Roll of a bridge at time `t` seconds (radians; positive tips the +z side down). */
export const swing = (b: Bridge, t: number) => 0.22 * Math.sin(t * 1.5 + b.phase);

/** The bridge a player at (x, z, y) is standing on, if any. */
export const bridgeAt = (x: number, z: number, y: number) =>
  BRIDGES.find((b) => Math.abs(x - b.x) <= b.len / 2 && Math.abs(z - b.z) <= b.w / 2 + 0.3 && y >= b.h - 0.12 && y <= b.h + 0.05);

/** Distance from a point to a block's footprint (0 inside). */
export const gapTo = (o: Block, x: number, z: number) =>
  Math.hypot(x - Math.min(Math.max(x, o.x - o.w / 2), o.x + o.w / 2), z - Math.min(Math.max(z, o.z - o.d / 2), o.z + o.d / 2));

/**
 * Height of the floor under a point. Blocks: the tallest one it is (mostly) over. Bridges are only
 * floor for someone at or above them and not rising, so you can walk and jump up through one from below.
 */
export const floorAt = (x: number, z: number, y: number, vy: number) => {
  let g = 0;
  for (const o of BLOCKS) if (gapTo(o, x, z) < RADIUS * 0.6) g = Math.max(g, o.h);
  if (vy <= 0)
    for (const b of BRIDGES)
      if (Math.abs(x - b.x) <= b.len / 2 + 0.1 && Math.abs(z - b.z) <= b.w / 2 + 0.3 && y >= b.h - 0.12) g = Math.max(g, b.h);
  return g;
};

/** Is the straight line from the camera `c` to the point `p` cut by a platform? (slab test on each box) */
export const hides = (c: { x: number; y: number; z: number }, p: { x: number; y: number; z: number }) =>
  BLOCKS.some((o) => {
    let t0 = 0;
    let t1 = 0.97; // stop just short of the player
    const lo = [o.x - o.w / 2 + 0.02, 0.02, o.z - o.d / 2 + 0.02];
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

/** Where a block's coins go: explicit spots, else end to end along the long side (pickups are 0.9 wide, so keep them apart). */
export const coinSpots = (o: Block): [number, number][] =>
  o.at
    ? o.at.map(([x, z]) => [o.x + x, o.z + z])
    : Array.from({ length: o.n }, (_, i) => {
        const f = o.n < 2 ? 0 : (i / (o.n - 1) - 0.5) * ((o.w >= o.d ? o.w : o.d) - 0.8);
        return (o.w >= o.d ? [o.x + f, o.z] : [o.x, o.z + f]) as [number, number];
      });
