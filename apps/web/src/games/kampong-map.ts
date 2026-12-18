// Coin Clash level: a Brunei kampong compound. Pure data and maths (no three.js), so the host file stays about
// rendering and this stays checkable (see e2e/map.mjs).
//
// Platforms are solid from the side and walkable on top. Roofs are steep and not walkable (see ROOFS).
// Tiers rise 0.8 (a jump clears 1.84): the stilt floors, the truck bed, the boat and the first crates are 0.8-0.95, then
// crates stack up in steps of 0.8 to the water-tower deck and the crate top at 3.2.
// Coin value follows how hard the spot is: the ground 1, the easy platforms 5, the few 10s on the hardest spots.
// A real crate is 0.8 m, so a "crate" block is a stack of them (the art tiles the block with 0.8 m crates).

export const HALF_W = 19;
export const HALF_D = 12;
export const RADIUS = 0.5;

export type Kind = "rumah" | "serambi" | "post" | "truck" | "cab" | "pondok" | "crate" | "tower" | "boat";

export interface Block {
  kind: Kind;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  v: number; // value of each coin on top
  n: number; // how many coins sit on top (0 = a stepping stone or a wall)
  at?: [number, number][]; // coin spots relative to the centre; default: end to end along the long side
}

const POSTS: Block[] = [-15.2, -12, -8.8].flatMap((x) => [-6.7, -2.3].map((z) => ({ kind: "post" as const, x, z, w: 0.4, d: 0.4, h: 3.6, v: 0, n: 0 })));

export const BLOCKS: Block[] = [
  // the Rumah Melayu: 8 x 7 on stilts. The enclosed rooms are a solid mass under the steep roof; the front serambi (veranda) is the stage.
  { kind: "rumah", x: 0, z: -5.2, w: 8, d: 4.6, h: 6.5, v: 0, n: 0 },
  { kind: "serambi", x: 0, z: -1.7, w: 8, d: 2.4, h: 0.8, v: 5, n: 2, at: [[-2.6, 0], [2.6, 0]] },
  // the bangsal (open timber carport) on the left: eight posts' worth of roof over the pickup truck, which is the way up
  ...POSTS,
  { kind: "truck", x: -13.15, z: -4.5, w: 2.5, d: 1.9, h: 0.95, v: 5, n: 1 }, // the load bed
  { kind: "cab", x: -11.2, z: -4.5, w: 1.4, d: 1.9, h: 1.7, v: 10, n: 1 },
  { kind: "truck", x: -10.05, z: -4.5, w: 0.9, d: 1.9, h: 0.95, v: 0, n: 0 }, // the bonnet
  // the pondok / gerai (village stall) on the right: a raised deck under a pitched roof
  { kind: "pondok", x: 11, z: -4.5, w: 5, d: 3.5, h: 0.8, v: 5, n: 2 },
  // crate steps up to the top of the water tower, far left
  { kind: "crate", x: -17.4, z: -1.8, w: 1.6, d: 1.6, h: 0.8, v: 0, n: 0 },
  { kind: "crate", x: -17.4, z: -3.6, w: 1.6, d: 1.6, h: 1.6, v: 0, n: 0 },
  { kind: "crate", x: -17.4, z: -5.4, w: 1.6, d: 1.6, h: 2.4, v: 5, n: 1 },
  { kind: "tower", x: -17.3, z: -8.6, w: 3, d: 2.6, h: 3.2, v: 10, n: 1, at: [[0, 0.5]] },
  // crate steps up to a 10 on the right
  { kind: "crate", x: 16, z: 3, w: 1.6, d: 1.6, h: 0.8, v: 0, n: 0 },
  { kind: "crate", x: 16, z: 1.2, w: 1.6, d: 1.6, h: 1.6, v: 0, n: 0 },
  { kind: "crate", x: 16, z: -0.6, w: 1.6, d: 1.6, h: 2.4, v: 5, n: 1 },
  { kind: "crate", x: 16, z: -2.4, w: 1.6, d: 1.6, h: 3.2, v: 10, n: 1 },
  // front: small stacks to hop on
  { kind: "crate", x: -7, z: 6.5, w: 1.6, d: 1.6, h: 0.8, v: 5, n: 1 },
  { kind: "crate", x: -8.8, z: 6.5, w: 1.6, d: 1.6, h: 1.6, v: 5, n: 1 },
  { kind: "crate", x: 6, z: 6.5, w: 1.6, d: 1.6, h: 0.8, v: 5, n: 1 },
  // the perahu pulled up on the sand at the river bank, behind the house
  { kind: "boat", x: 3, z: -10.4, w: 4.5, d: 1.5, h: 0.8, v: 5, n: 1 },
];

/** Roof volumes (eave to ridge): not collision, only for `hides`, so a player under a roof still gets the see-through outline. */
export const ROOFS = [
  { x: 0, z: -4, w: 9.2, d: 8.2, y0: 3.2, y1: 6.5 },
  { x: -12, z: -4.5, w: 8.2, d: 6.2, y0: 3.6, y1: 5.6 },
  { x: 11, z: -4.5, w: 6.2, d: 4.7, y0: 3.0, y1: 4.6 },
];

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
  { kind: "barrel", x: -6, z: 1.5 },
  { kind: "barrel", x: -5.4, z: 2.6 },
  { kind: "barrel", x: 15, z: 8.8 },
  { kind: "barrel", x: 7, z: 1 },
  { kind: "box", x: -4, z: 4.5 },
  { kind: "box", x: 4, z: 3 },
  { kind: "chicken", x: 14, z: 6 },
  { kind: "chicken", x: 12.5, z: 3 },
  { kind: "chicken", x: 6.5, z: 4.5 },
  { kind: "chicken", x: -2, z: 5.5 },
];

/** Distance from a point to a block's footprint (0 inside). */
export const gapTo = (o: Block, x: number, z: number) =>
  Math.hypot(x - Math.min(Math.max(x, o.x - o.w / 2), o.x + o.w / 2), z - Math.min(Math.max(z, o.z - o.d / 2), o.z + o.d / 2));

/** Height of the floor under a point: the tallest block it is (mostly) over. */
export const floorAt = (x: number, z: number, _y: number, _vy: number) => {
  let g = 0;
  for (const o of BLOCKS) if (gapTo(o, x, z) < RADIUS * 0.6) g = Math.max(g, o.h);
  return g;
};

/** Is the straight line from the camera `c` to the point `p` cut by a platform or a roof? (slab test on each box) */
export const hides = (c: { x: number; y: number; z: number }, p: { x: number; y: number; z: number }) =>
  [...BLOCKS.map((o) => ({ ...o, y0: 0.02, y1: o.h - 0.02 })), ...ROOFS].some((o) => {
    let t0 = 0;
    let t1 = 0.97; // stop just short of the player
    const lo = [o.x - o.w / 2 + 0.02, o.y0, o.z - o.d / 2 + 0.02];
    const hi = [o.x + o.w / 2 - 0.02, o.y1, o.z + o.d / 2 - 0.02];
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
