import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { clay, tone } from "./index";

/**
 * A player figure: a slim young kampong man, 1.75 m tall and seven heads high, in a t-shirt, shorts and selipar.
 * Every joint a game may swing is a pivot. Rotation x: a limb + = back, - = forward; a knee bends with +, an elbow with -.
 */
export interface Buddy {
  root: THREE.Group; // feet on y = 0, facing +z
  body: THREE.Group; // everything: bobs while walking, tips over
  chest: THREE.Group; // all above the hips (its origin, `HIP` up); a game's own hat goes in here
  armL: THREE.Group;
  armR: THREE.Group;
  foreL: THREE.Group; // elbow
  foreR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  shinL: THREE.Group; // knee
  shinR: THREE.Group;
}

/** A game's outfit. Every colour is toned here. */
export interface Look {
  shirt: THREE.ColorRepresentation; // the t-shirt
  shorts?: THREE.ColorRepresentation;
  strap?: THREE.ColorRepresentation; // the selipar's strap and underside (the top is white)
  skin?: THREE.ColorRepresentation;
  /** Height of the shorts' hem over the ground, m: 0.55 rolled up over the knee, 0.44 at the knee, 0.28 three-quarter. */
  hem?: number;
  stripes?: THREE.ColorRepresentation; // bands round the t-shirt and sleeves
  cap?: THREE.ColorRepresentation; // a peaked cap (leave it out for a game's own hat)
  hat?: boolean; // the game puts its own hat on: the hair lies flat under it
  towel?: THREE.ColorRepresentation; // a good towel round the neck
  sling?: boolean; // a rope across the chest and a parang in its sheath at the hip: a climber's kit
}

/** Joint heights and limb lengths, m: a game that aims a hand or a foot, or seats a figure, needs them. */
export const HIP = 0.9;
export const SHOULDER = 1.39;
export const THIGH = 0.43;
export const SHIN = 0.42; // knee to the middle of the foot
export const UPPER = 0.28;
export const FORE = 0.32; // elbow to the middle of the hand

/** Knees and elbows for a walk whose legs swing as sin(phase): the leg coming forward folds. `k`: 0 standing, 1 running. */
export const gait = (phase: number, k: number) => ({
  kneeL: k * (0.25 + 1.05 * Math.max(0, -Math.cos(phase))),
  kneeR: k * (0.25 + 1.05 * Math.max(0, Math.cos(phase))),
  elbow: -0.15 - 1.15 * k,
});

/** Sit it down: thighs forward, feet on the floor, the hips at height `y`. Call after setting the root's scale. */
export function sit(b: Buddy, y: number) {
  b.root.position.y = y - HIP * b.root.scale.y;
  b.legL.rotation.x = b.legR.rotation.x = -1.45;
  b.shinL.rotation.x = b.shinR.rotation.x = 1.3;
}

type Ring = [y: number, rx: number, rz: number, z?: number];
interface Loft {
  n?: number; // points round it
  rows?: number;
  from?: number; // only this stretch of it...
  to?: number;
  grow?: number; // ...this much fatter: a stripe, a hem
  fold?: (a: number, y: number) => number; // cloth: radius multiplier at angle a (0 = front)
}
/** A smooth closed skin through oval rings listed bottom to top: a trunk, a sleeve, a calf. */
const loft = (rings: Ring[], o: Loft = {}) => {
  const { n = 14, rows = 7, from = rings[0][0], to = rings[rings.length - 1][0], grow = 0, fold } = o;
  const at = (y: number) => {
    let i = 0;
    while (i < rings.length - 2 && y > rings[i + 1][0]) i++;
    const [p, q] = [rings[i], rings[i + 1]];
    const u = Math.min(1, Math.max(0, (y - p[0]) / (q[0] - p[0])));
    const [a, b] = [rings[i - 1] ?? p, rings[i + 2] ?? q];
    const cr = (k: 1 | 2 | 3) => {
      const [p0, p1, p2, p3] = [a[k] ?? 0, p[k] ?? 0, q[k] ?? 0, b[k] ?? 0];
      return p1 + 0.5 * u * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0)));
    };
    return [cr(1), cr(2), cr(3)];
  };
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const y = from + ((to - from) * i) / rows;
    const [rx, rz, z] = at(y);
    for (let j = 0; j < n; j++) {
      const a = (j / n) * Math.PI * 2;
      const f = fold ? fold(a, y) : 1;
      pos.push(Math.sin(a) * (rx * f + grow), y, Math.cos(a) * (rz * f + grow) + z);
      if (i < rows) {
        const [p, q] = [i * n + j, i * n + ((j + 1) % n)];
        idx.push(p, q, p + n, q, q + n, p + n);
      }
    }
  }
  const mid = (y: number) => (pos.push(0, y, at(y)[2]), pos.length / 3 - 1);
  const [lo, hi] = [mid(from), mid(to)];
  for (let j = 0; j < n; j++) {
    const k = (j + 1) % n;
    idx.push(lo, k, j, hi, rows * n + j, rows * n + k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
};
const sstep = (x: number, a: number, b: number) => THREE.MathUtils.smoothstep(x, a, b);
/** Bend a unit sphere, point by point, into something else. */
const mould = (ws: number, hs: number, f: (v: THREE.Vector3) => THREE.Vector3) => {
  const g = new THREE.SphereGeometry(1, ws, hs);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) f(v.fromBufferAttribute(p, i)), p.setXYZ(i, v.x, v.y, v.z);
  g.computeVertexNormals();
  return g;
};
const HEAD = [1.627, 0.012]; // its middle: height, forward
const DROP = Math.PI / 2;
/** A point of the unit sphere on the head: cheekbones, a tapering jaw, a forward chin, eye sockets, a full back of the skull. */
const skull = (v: THREE.Vector3) => {
  const { x, y, z } = v;
  const front = Math.max(0, z);
  const jaw = sstep(-y, 0.15, 1);
  const sock = Math.exp(-(((Math.abs(x) - 0.4) / 0.2) ** 2) - ((y - 0.04) / 0.16) ** 2) * front;
  const cheek = Math.exp(-(((Math.abs(x) - 0.62) / 0.25) ** 2) - ((y + 0.22) / 0.22) ** 2) * front;
  v.x = x * 0.079 * (1 - 0.14 * jaw) * (1 + 0.05 * cheek);
  v.y = HEAD[0] + y * 0.123;
  v.z = HEAD[1] + z * (z > 0 ? 0.09 : y < -0.2 ? 0.1 - 0.05 * sstep(-y, 0.2, 0.9) : 0.103) + 0.022 * jaw * (0.4 + front) - 0.009 * sock + 0.004 * cheek;
  return v;
};
const HAIR = 0x1d181c;
const WHITE = 0xf3eee4;
const LEATHER = 0x5a3b28;

type Part = Exclude<keyof Buddy, "root">;
const cache = new Map<string, Map<Part, THREE.BufferGeometry>>(); // per outfit: passengers come and go in the middle of a round

const tailor = (look: Look) => {
  const { shirt, shorts = 0xb39a6c, strap = 0x3f78d8, skin = 0xc68a5e, hem = 0.44 } = look;
  const trim = new THREE.Color(shirt).multiplyScalar(0.72);
  const covered = look.hat || look.cap !== undefined;
  const parts = new Map<Part, THREE.BufferGeometry[]>();
  const m4 = new THREE.Matrix4();
  const e = new THREE.Euler();
  const q = new THREE.Quaternion();
  /** One piece of `to`, placed, coloured; `shade` darkens or lightens it from point to point (folds, strands of hair). */
  const add = (to: Part, geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, x = 0, y = 0, z = 0, s: number[] = [1, 1, 1], r: number[] = [0, 0, 0], shade?: (x: number, y: number, z: number) => number) => {
    geo.deleteAttribute("uv");
    geo.applyMatrix4(m4.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(r[0], r[1], r[2])), new THREE.Vector3(s[0], s[1], s[2])));
    const c = tone(color);
    const p = geo.attributes.position;
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const k = shade ? shade(p.getX(i), p.getY(i), p.getZ(i)) : 1;
      col.set([c.r * k, c.g * k, c.b * k], i * 3);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    parts.set(to, [...(parts.get(to) ?? []), geo]);
  };
  const ball = (r = 1, ws = 10, hs = 8) => new THREE.SphereGeometry(r, ws, hs);
  const rod = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 1, 5);
  const cord = (r: number, ...pts: number[][]) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), 6, r, 4);

  // --- the chest (heights over the ground; moved to its pivot at the end): t-shirt, neck, head ---
  const TRUNK: Ring[] = [[0.835, 0.171, 0.131], [0.93, 0.159, 0.119], [1.05, 0.143, 0.103], [1.18, 0.155, 0.107, 0.004], [1.3, 0.172, 0.112, 0.008], [1.37, 0.176, 0.1, 0.002], [1.415, 0.152, 0.082, -0.004], [1.442, 0.11, 0.07, -0.006], [1.468, 0.064, 0.06, -0.006]];
  const drape = (a: number, y: number) => 1 + 0.045 * sstep(-y, -1.25, -0.85) * Math.sin(a * 6 + 1) + 0.016 * Math.sin(a * 3 + y * 26); // it hangs in folds from the chest
  const crease = (x: number, y: number, z: number) => 0.93 + 0.14 * Math.sin(Math.atan2(x, z) * 6 + 1) * sstep(-y, -1.25, -0.85) + 0.06 * Math.sin(y * 40 + x * 22);
  add("chest", loft(TRUNK, { n: 24, rows: 14, fold: drape }), shirt, 0, 0, 0, undefined, undefined, crease);
  add("chest", loft(TRUNK, { n: 24, rows: 1, from: 0.836, to: 0.854, grow: 0.003, fold: drape }), trim);
  if (look.stripes !== undefined) for (const y of [0.93, 1.02, 1.11, 1.2, 1.29]) add("chest", loft(TRUNK, { n: 24, rows: 2, from: y, to: y + 0.036, grow: 0.003, fold: drape }), look.stripes);
  add("chest", new THREE.TorusGeometry(0.062, 0.0105, 6, 20), trim, 0, 1.464, -0.003, [1.02, 1, 1], [DROP + 0.16, 0, 0]); // crew neck
  add("chest", loft([[1.42, 0.056, 0.054, -0.008], [1.49, 0.047, 0.05, -0.004], [1.57, 0.05, 0.055, 0]], { n: 12, rows: 4 }), skin, 0, 0, 0, undefined, undefined, (_x, y) => (y > 1.5 ? 0.84 : 0.96)); // the neck, darker under the jaw
  add("chest", mould(24, 16, skull), skin, 0, 0, 0, undefined, undefined, (x, y, z) => 1 + 0.05 * sstep(y, 1.6, 1.7) - 0.1 * sstep(-y, -1.56, -1.5) * (z > 0.02 ? 0.5 : 1) - 0.05 * sstep(Math.abs(x), 0.05, 0.08));
  const [ey, ez] = [1.632, 0.0885];
  const lip = new THREE.Color(skin).lerp(new THREE.Color(0x9c4a44), 0.5);
  const lid = new THREE.Color(skin).multiplyScalar(0.8);
  for (const s of [-1, 1]) {
    add("chest", ball(0.03, 10, 8), skin, s * 0.0795, 1.618, 0.004, [0.32, 1, 0.62], [0, s * 0.25, s * 0.08]); // ears
    add("chest", ball(0.017, 8, 6), lid, s * 0.0855, 1.62, 0.007, [0.3, 1, 0.6], [0, s * 0.25, 0]);
    add("chest", ball(0.0165, 12, 8), 0xf7f2ea, s * 0.0315, ey, ez, [1, 0.6, 0.55], [0, s * 0.28, 0]); // eyes: the white, a brown iris, a glint, lids
    add("chest", ball(0.0088, 10, 8), 0x2a1710, s * 0.0305, ey, ez + 0.0065, [1, 1.05, 0.6]);
    add("chest", ball(0.0026, 5, 4), 0xffffff, s * 0.0305 + 0.003, ey + 0.004, ez + 0.0116);
    add("chest", cord(0.0033, [s * 0.0145, ey - 0.001, ez + 0.008], [s * 0.03, ey + 0.0105, ez + 0.008], [s * 0.049, ey - 0.0005, ez - 0.003]), 0x21171a); // lash line
    add("chest", cord(0.0042, [s * 0.013, ey + 0.0225, ez + 0.0115], [s * 0.032, ey + 0.031, ez + 0.0085], [s * 0.054, ey + 0.0235, ez - 0.006]), HAIR); // brows
    add("chest", ball(0.0095, 8, 6), skin, s * 0.0125, 1.592, 0.108, [1, 0.8, 1]); // nostrils
  }
  add("chest", loft([[1.588, 0.0135, 0.012, 0.113], [1.6, 0.012, 0.016, 0.11], [1.62, 0.0085, 0.014, 0.1], [1.65, 0.0095, 0.012, 0.092]], { n: 10, rows: 6 }), skin); // nose
  add("chest", cord(0.0046, [-0.028, 1.5695, 0.0935], [-0.012, 1.565, 0.1055], [0, 1.563, 0.1075], [0.012, 1.565, 0.1055], [0.028, 1.5715, 0.0935]), lip); // lips: a half smile
  add("chest", ball(0.0062, 10, 6), lip, 0, 1.557, 0.1035, [2.7, 1, 0.8]);
  // the hair: the same skull, pushed out above the hairline and sunk under the skin below it; short sides, a swept top
  const top = covered ? 0.006 : 0.024;
  add("chest", mould(30, 16, (v) => {
    const { x, y, z } = v;
    const line = z > 0 ? 0.1 + 0.46 * sstep(z, 0.35, 0.8) : 0.1 - 0.62 * sstep(-z, 0.1, 0.9); // temples, brow, nape
    const on = sstep(y, line - 0.07, line + 0.07);
    const crown = sstep(y, 0.45, 0.85);
    const strand = 1 + 0.16 * Math.sin(Math.atan2(x, z) * 17 + y * 5);
    const out = (0.0055 + (top + (covered ? 0 : 0.02 * sstep(z, 0, 0.7))) * crown) * strand;
    const d = v.clone();
    return skull(v).addScaledVector(d, on * out - (1 - on) * 0.014);
  }), HAIR, 0, 0, 0, undefined, undefined, (x, y, z) => 1.1 + 0.5 * Math.sin(Math.atan2(x, z - 0.01) * 17 + y * 40) * sstep(y, 1.6, 1.72));
  if (!covered)
    for (let i = 0; i < 9; i++) {
      const u = i / 8 - 0.5; // locks combed up off the brow and over to one side
      add("chest", cord(0.0095, [u * 0.1, 1.712 - u * u * 0.09, 0.082 - u * u * 0.12], [u * 0.112 + 0.006, 1.757 - u * u * 0.08, 0.077 - u * u * 0.1], [u * 0.108 + 0.02, 1.776 - u * u * 0.07, 0.035], [u * 0.1 + 0.026, 1.766 - u * u * 0.06, -0.02]), HAIR, 0, 0, 0, undefined, undefined, () => 1 + (i % 3) * 0.35);
    }
  if (look.cap !== undefined) {
    const dark = new THREE.Color(look.cap).multiplyScalar(0.8);
    const DOME: Ring[] = [[1.664, 0.0915, 0.116, 0.002], [1.71, 0.09, 0.113, 0.002], [1.745, 0.077, 0.095], [1.772, 0.048, 0.06], [1.782, 0.006, 0.008]];
    add("chest", loft(DOME, { n: 20, rows: 9 }), look.cap, 0, 0, 0, undefined, undefined, (x, _y, z) => (Math.abs(Math.sin(Math.atan2(x, z) * 3)) < 0.16 ? 0.84 : 1)); // six panels
    add("chest", loft(DOME, { n: 20, rows: 1, from: 1.664, to: 1.68, grow: 0.002 }), dark);
    add("chest", mould(18, 8, (v) => v.set(v.x * 0.074, v.y * 0.007 - v.x * v.x * 0.018, Math.max(-0.2, v.z) * 0.085)), dark, 0, 1.672, 0.112, undefined, [0.14, 0, 0]); // its peak
    add("chest", ball(0.009, 6, 5), dark, 0, 1.784, 0);
  }
  if (look.towel !== undefined) {
    add("chest", new THREE.TorusGeometry(0.083, 0.024, 7, 20), look.towel, 0, 1.452, -0.012, [1.08, 1, 1.15], [DROP + 0.3, 0, 0], (x, y) => 0.95 + 0.08 * Math.sin(x * 90 + y * 60));
    for (const s of [-1, 1]) {
      const END: Ring[] = [[1.13 + s * 0.03, 0.038, 0.009, 0.126], [1.25, 0.036, 0.01, 0.13], [1.36, 0.031, 0.014, 0.122], [1.43, 0.026, 0.02, 0.082]];
      const f = (a: number, y: number) => 1 + 0.1 * Math.sin(a * 4 + y * 30);
      add("chest", loft(END, { n: 12, rows: 8, fold: f }), look.towel, s * 0.074, 0, 0); // its ends over the chest, a blue band on each
      for (const k of [0.022, 0.042]) add("chest", loft(END, { n: 12, rows: 1, from: END[0][0] + k, to: END[0][0] + k + 0.01, grow: 0.0025, fold: f }), 0x3f6fae, s * 0.074, 0, 0);
    }
  }
  if (look.sling)
    for (let i = 0; i < 3; i++) add("chest", new THREE.TorusGeometry(0.262 + i * 0.008, 0.0115, 4, 26).rotateX(DROP), 0xb99463, 0.012, 1.19 - i * 0.02, 0.002, [1, 1, 0.53 + i * 0.02], [0, 0, 0.98 + i * 0.045], (x, y) => 0.88 + 0.16 * Math.sin((x - y) * 160)); // a coil of rope, shoulder to hip

  // --- the hips ---
  const HIPS: Ring[] = [[0.79, 0.09, 0.07], [0.83, 0.135, 0.1], [0.9, 0.138, 0.1], [0.94, 0.126, 0.09]];
  add("body", loft(HIPS, { n: 16, rows: 4 }), shorts);
  if (look.sling) {
    add("body", loft(HIPS, { n: 18, rows: 2, from: 0.862, to: 0.895, grow: 0.036 }), LEATHER); // a belt over the shirt, the parang on it
    add("body", loft([[-0.2, 0.012, 0.022], [0, 0.015, 0.034], [0.17, 0.014, 0.03]], { n: 8, rows: 4 }), 0x7a5232, -0.186, 0.76, -0.02, undefined, [0.3, 0, -0.12]); // its sheath...
    for (const k of [-0.1, 0.1]) add("body", loft([[-0.012, 0.018, 0.037], [0.012, 0.018, 0.037]], { n: 8, rows: 1 }), 0xc9a45e, -0.186 + k * 0.1, 0.76 + k, -0.02 + k * 0.3, undefined, [0.3, 0, -0.12]);
    add("body", rod(0.015, 0.09), 0x35231a, -0.158, 0.985, 0.05, undefined, [0.45, 0, -0.12]); // ...and its handle
  }

  // --- arms: a loose short sleeve, a lean arm, a hand; a watch on the left ---
  const SLEEVE: Ring[] = [[-0.18, 0.06, 0.069], [-0.1, 0.055, 0.063], [-0.03, 0.053, 0.06], [0.008, 0.045, 0.054], [0.03, 0.016, 0.022]];
  const flap = (a: number, y: number) => 1 + 0.06 * sstep(-y, 0.02, 0.17) * Math.sin(a * 4 + 2);
  for (const [arm, fore, s] of [["armL", "foreL", -1], ["armR", "foreR", 1]] as const) {
    add(arm, loft(SLEEVE, { n: 14, rows: 8, fold: flap }), shirt, 0, 0, 0, undefined, [0, 0, s * 0.03], (_x, y) => 0.95 + 0.06 * Math.sin(y * 55));
    add(arm, loft(SLEEVE, { n: 14, rows: 1, from: -0.179, to: -0.162, grow: 0.0025, fold: flap }), trim, 0, 0, 0, undefined, [0, 0, s * 0.03]);
    if (look.stripes !== undefined) for (const y of [-0.055, -0.125]) add(arm, loft(SLEEVE, { n: 14, rows: 1, from: y, to: y + 0.032, grow: 0.0025, fold: flap }), look.stripes, 0, 0, 0, undefined, [0, 0, s * 0.03]);
    add(arm, loft([[-UPPER - 0.02, 0.022, 0.024], [-0.25, 0.033, 0.036], [-0.2, 0.035, 0.039], [-0.1, 0.039, 0.043]], { n: 10, rows: 5 }), skin);
    add(fore, loft([[-0.262, 0.019, 0.025], [-0.2, 0.024, 0.029], [-0.09, 0.034, 0.038], [-0.01, 0.033, 0.036], [0.028, 0.02, 0.022]], { n: 10, rows: 8 }), skin);
    add(fore, loft([[-0.352, 0.012, 0.034], [-0.31, 0.017, 0.041], [-0.27, 0.017, 0.032], [-0.245, 0.017, 0.024]], { n: 10, rows: 4 }), skin); // palm
    for (let i = 0; i < 4; i++) {
      const len = [0.036, 0.046, 0.042, 0.03][i];
      add(fore, rod(0.0085, len), skin, -s * 0.006, -0.355 - len / 2, 0.027 - i * 0.018, undefined, [0, 0, -s * 0.22], () => 0.95 + (i % 2) * 0.06); // fingers, a little curled
    }
    add(fore, rod(0.0095, 0.04), skin, -s * 0.004, -0.305, 0.05, undefined, [-0.55, 0, 0]);
    if (s < 0) {
      add(fore, loft([[-0.232, 0.0265, 0.0325], [-0.212, 0.0275, 0.0335]], { n: 12, rows: 1 }), 0x2a2a30);
      add(fore, ball(0.017, 10, 6), 0xd8d2c6, -0.0265, -0.222, 0, [0.35, 1, 1]);
    }
  }

  // --- legs: the shorts down to the hem, a bare shin, a foot in selipar ---
  const knee = HIP - THIGH;
  const cloth = (a: number, y: number) => 1 + 0.045 * Math.sin(a * 4 + y * 14);
  const wrinkle = (x: number, y: number, z: number) => 0.94 + 0.08 * Math.sin(y * 46 + Math.atan2(x, z) * 2);
  const hemTo = Math.max(hem - HIP, -THIGH - 0.02);
  const pant = new THREE.Color(shorts).multiplyScalar(0.8);
  for (const [leg, shin, s] of [["legL", "shinL", -1], ["legR", "shinR", 1]] as const) {
    const THIGHS: Ring[] = [[-THIGH - 0.03, 0.066, 0.073], [-0.3, 0.075, 0.082], [-0.14, 0.078, 0.092], [-0.05, 0.068, 0.092], [0.01, 0.055, 0.078], [0.045, 0.03, 0.04]];
    add(leg, loft(THIGHS, { n: 14, rows: 7, from: hemTo, fold: cloth }), shorts, 0, 0, 0, undefined, undefined, wrinkle);
    if (hem > knee) add(leg, loft(THIGHS, { n: 16, rows: 2, from: hemTo - 0.004, to: hemTo + (hem > 0.5 ? 0.045 : 0.018), grow: hem > 0.5 ? 0.007 : 0.003, fold: cloth }), pant); // the hem, or a rolled cuff
    add(leg, loft([[-0.06, 0.018, 0.034], [0.05, 0.018, 0.042]], { n: 8, rows: 2 }), pant, s * 0.066, -0.17, 0.008); // a pocket
    add(leg, loft([[-THIGH - 0.02, 0.043, 0.046], [-0.32, 0.052, 0.058], [-0.2, 0.06, 0.068]], { n: 12, rows: 4 }), skin);
    add(shin, loft([[-0.41, 0.03, 0.036, 0.002], [-0.35, 0.029, 0.034, -0.002], [-0.25, 0.038, 0.043, -0.01], [-0.14, 0.048, 0.053, -0.014], [-0.04, 0.043, 0.046], [0.035, 0.035, 0.04, 0.002]], { n: 11, rows: 8 }), skin, 0, 0, 0, undefined, undefined, (_x, y, z) => (y > -0.05 && z > 0.02 ? 0.93 : 1)); // calf, ankle, a knee
    if (hem < knee) {
      const CUFF: Ring[] = [[hem - knee, 0.069, 0.075], [-0.06, 0.066, 0.072], [0.05, 0.062, 0.07]];
      add(shin, loft(CUFF, { n: 14, rows: 4, fold: cloth }), shorts, 0, 0, 0, undefined, undefined, wrinkle);
      add(shin, loft(CUFF, { n: 16, rows: 1, from: hem - knee, to: hem - knee + 0.018, grow: 0.003, fold: cloth }), pant);
    }
    const g = -knee; // the ground, from the knee
    add(shin, loft([[-0.068, 0.018, 0.016, 0.006], [-0.04, 0.032, 0.03], [0.02, 0.034, 0.036, -0.008], [0.08, 0.04, 0.023, 0.004], [0.13, 0.044, 0.014, 0.011], [0.158, 0.034, 0.01, 0.014]], { n: 12, rows: 8 }), skin, 0, g + 0.05, 0, undefined, [DROP, 0, 0]); // the foot, heel to ball
    for (let i = 0; i < 5; i++) add(shin, ball([0.0155, 0.012, 0.0115, 0.0105, 0.0095][i], 5, 4), skin, -s * (0.028 - i * 0.0148), g + 0.035, 0.168 - i * i * 0.0022, [0.95, 0.8, 1.35]);
    const sole = (a: number) => 1 - 0.13 * (1 - Math.cos(a)) / 2 + 0.03 * Math.cos(2 * a);
    const SOLE: Ring[] = [[0, 0.051, 0.134, 0.052], [0.024, 0.05, 0.133, 0.052]];
    add(shin, loft(SOLE, { n: 20, rows: 1, to: 0.014, fold: sole }), strap, 0, g, 0); // coloured under...
    add(shin, loft(SOLE, { n: 20, rows: 1, from: 0.0135, grow: -0.001, fold: sole }), WHITE, 0, g, 0); // ...white on top
    for (const k of [-1, 1]) add(shin, cord(0.0065, [-s * 0.012, g + 0.024, 0.138], [k * 0.02 - s * 0.006, g + 0.07, 0.1], [k * 0.043, g + 0.056, 0.05], [k * 0.047, g + 0.018, 0.012]), strap); // the thong strap
  }

  const out = new Map<Part, THREE.BufferGeometry>();
  for (const [k, geos] of parts) out.set(k, mergeGeometries(geos));
  out.get("chest")!.translate(0, -HIP, 0);
  return out;
};

/** A new figure in this outfit: one mesh per moving part (vertex colours, one material). */
export function buddy(look: Look): Buddy {
  const key = JSON.stringify(look);
  const geos = cache.get(key) ?? tailor(look);
  cache.set(key, geos);
  const mat = clay(0xffffff, { roughness: 0.66, vertexColors: true, sheen: 0.25, sheenColor: 0x9a9a9a, bump: 0 });
  const pivot = (to: THREE.Object3D, x: number, y: number) => {
    const p = new THREE.Group();
    p.position.set(x, y, 0);
    to.add(p);
    return p;
  };
  const root = new THREE.Group();
  const body = pivot(root, 0, 0);
  const chest = pivot(body, 0, HIP);
  const [armL, armR] = [-0.172, 0.172].map((x) => pivot(chest, x, SHOULDER - HIP));
  const [foreL, foreR] = [armL, armR].map((a) => pivot(a, 0, -UPPER));
  const [legL, legR] = [-0.078, 0.078].map((x) => pivot(body, x, HIP));
  const [shinL, shinR] = [legL, legR].map((l) => pivot(l, 0, -THIGH));
  const b: Buddy = { root, body, chest, armL, armR, foreL, foreR, legL, legR, shinL, shinR };
  for (const [k, geo] of geos) {
    const o = new THREE.Mesh(geo, mat);
    o.castShadow = o.receiveShadow = true;
    b[k].add(o);
  }
  return b;
}
