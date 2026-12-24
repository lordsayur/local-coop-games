import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { clay, quality } from "../kit";
import { buddy, gait, sit, type Buddy, type Look } from "../kit/buddy";
import {
  DARK, GLOSS, GLOW, GRASS, LEAF, TIMBER, V, WOOD,
  bake, ball, banana, cable, car, cat, chicken, copies, cube, dye, fbm, fern, flock, frond, hibiscus, houseConcrete, houseStilts, hut, jar, kapcai, lump, mesh, papaya, pole, pool, put, rambutan, stall, tuft, turned, washing, well, wind,
} from "./ayam-art";
import { rng } from "./ayam-map";
import { ANTS, BAND, JOINTS, LEAN, MOSS, R0, RINGS, RUNG, RUNGS, SAG, TOP, TREE, clamp, trunk, type V2 } from "./panjat-map";
import { GOLD, VILLAGERS, boat, egret, mosque, person, pokok, ripples, rumah, shades, string } from "./tambang-art";

/**
 * Models for Panjat Kelapa: the palm that is climbed (a skinned trunk that bends, and fronds that swing after it) and the kampong round
 * it on a festival day: a roped ring of neighbours cheering, a rebana group in the balai, stalls, homes, padi, a grove, the river and Kampong
 * Ayer. The camera goes all the way round the palms, so the set has no back. Same tools and paints as Ayam Rush and Tambang Rush.
 */

type C = THREE.ColorRepresentation;
type V3 = [number, number, number];

/** Where the two palms stand (one climber uses the first), and which way each leans when nobody is on it: away from the other. */
export const PALMS: { x: number; z: number; rest: V2 }[] = [
  { x: -7.5, z: 0, rest: { x: -LEAN * 0.94, z: -LEAN * 0.34 } },
  { x: 7.5, z: 0, rest: { x: LEAN * 0.94, z: -LEAN * 0.34 } },
];
const RIM = 9.8; // the rope round both palms: the camera stays inside it, the crowd outside

// ---------------------------------------------------------------- the palm

/** The trunk's radius at height y: a gentle taper from a swollen foot. */
export const rad = (y: number) => 0.33 - 0.09 * clamp(y / TREE, 0, 1) + 0.2 * Math.exp(-Math.max(0, y) / 0.28);
export const SOFT = clay(0xffffff, { vertexColors: true, roughness: 0.75, sheen: 0, bump: 0.02, side: THREE.DoubleSide }); // leaves that the wind shader must leave alone
const TIN = clay(0xffffff, { vertexColors: true, roughness: 0.5, metalness: 0.3, sheen: 0, bump: 0.004 });
const NEST = new THREE.MeshBasicMaterial({ color: 0xc23a20, transparent: true, opacity: 0.45, depthWrite: false });

const mixed = (a: C, b: C) => {
  const [p, q, o] = [new THREE.Color(a), new THREE.Color(b), new THREE.Color()];
  return (k: number) => o.copy(p).lerp(q, clamp(k, 0, 1));
};
/** A skin round the trunk from y0 to y1 and a0 to a1 (radians; 0 faces +z): `r` its radius and `c` its colour at each point, `keep` = which cells exist (ragged edges). */
const sleeve = (y0: number, y1: number, rows: number, cols: number, r: (y: number, a: number) => number, c: (y: number, a: number) => THREE.Color, a0 = 0, a1 = Math.PI * 2, keep: (i: number, j: number) => boolean = () => true) => {
  const whole = a1 - a0 > Math.PI * 2 - 1e-6;
  const n = whole ? cols : cols + 1;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= rows; i++) for (let j = 0; j < n; j++) {
    const [y, a] = [y0 + ((y1 - y0) * i) / rows, a0 + ((a1 - a0) * j) / cols];
    const q = r(y, a);
    pos.push(q * Math.sin(a), y, q * Math.cos(a));
    col.push(...c(y, a).toArray());
  }
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    if (!keep(i, j)) continue;
    const [a, b] = [i * n + j, i * n + ((j + 1) % n)];
    idx.push(a, b, a + n, b, b + n, a + n);
  }
  const g = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)).setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
};
/** A coconut frond along +x from the origin: a rib that arches over, and narrow leaflets hanging off both sides of it. */
const leaf = (len: number, lift: number, droop: number, lo: C, hi: C, N = 24) => {
  const rib: THREE.Vector3[] = [new THREE.Vector3()];
  for (let i = 0; i < N; i++) {
    const a = lift - droop * ((i + 0.5) / N) ** 1.3;
    rib.push(rib[i].clone().add(new THREE.Vector3(Math.cos(a), Math.sin(a), 0).multiplyScalar(len / N)));
  }
  const pos: number[] = [];
  const col: number[] = [];
  const shade = mixed(lo, hi);
  const r = rng(Math.round(len * 100));
  for (let i = 2; i < N; i++) {
    const t = i / N;
    const [p, q] = [rib[i], rib[i + 1]];
    const dir = q.clone().sub(p).normalize();
    const L = len * 0.27 * Math.sin(Math.PI * (0.14 + 0.8 * t)) ** 0.7;
    for (const s of [-1, 1]) {
      const l = L * (0.88 + r() * 0.24);
      const w = 0.045 + 0.012 * r();
      const out = new THREE.Vector3(dir.x * 0.5, dir.y * 0.5 - 0.12, s);
      const b = p.clone().addScaledVector(out, l * 0.5);
      const e = p.clone().addScaledVector(out, l * 0.86).add(new THREE.Vector3(0, -l * (0.28 + 0.25 * t), 0));
      const [p1, b1] = [p.clone().addScaledVector(dir, w), b.clone().addScaledVector(dir, w * 1.3)];
      for (const v of [p, p1, b, p1, b1, b, b, b1, e]) pos.push(v.x, v.y, v.z);
      const [c0, c1] = [shade(0.15 + r() * 0.3).clone(), shade(0.6 + 0.4 * t).clone()];
      for (const v of [c0, c0, c1, c0, c1, c1, c1, c1, c1]) col.push(v.r, v.g, v.b);
    }
  }
  const g = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)).setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const tube = dye(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rib.filter((_, i) => i % 3 === 0)), 10, 0.028, 4), hi).toNonIndexed().deleteAttribute("uv");
  return mergeGeometries([g, tube]);
};
/** The trunk standing straight, foot at the origin: ringed bark, rope rings, moss and its notches, the zinc guard, ant nests, the crown's fibre and coconuts. */
const straight = () => {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material = V) => mesh(g, geo, m, 0, 0, 0);
  // leaf scars every 9-13 cm, a little crooked: a dark crack and a lip that catches the light
  const r = rng(31);
  const scars: number[] = [-0.1];
  while (scars[scars.length - 1] < TREE + 0.2) scars.push(scars[scars.length - 1] + 0.09 + r() * 0.045);
  let k = 0;
  const seg = (y: number, a: number) => {
    const v = y + 0.014 * Math.sin(a + Math.floor(y * 3)) + 0.006 * Math.sin(a * 3 + y);
    while (k > 0 && scars[k] > v) k--;
    while (k < scars.length - 2 && scars[k + 1] <= v) k++;
    return (v - scars[k]) / (scars[k + 1] - scars[k]);
  };
  const bark = mixed(0x86705a, 0xb8a084);
  const old = mixed(0x000000, 0xd0ccb0);
  const wet = new THREE.Color(0x66713f);
  const crack = new THREE.Color(0x4a3a2e);
  add(sleeve(-0.15, TREE + 0.1, quality.lite ? 270 : 430, 26, (y, a) => {
    const f = seg(y, a);
    return rad(y) + (f < 0.16 ? -0.006 : 0.011 * (1 - f)) + 0.006 * Math.sin(a * 5 + y * 2) * Math.exp(-y / 2);
  }, (y, a) => {
    const f = seg(y, a);
    const n = fbm(Math.sin(a) * 2 + y * 1.7 + 40, Math.cos(a) * 2 + y * 0.6 + 40);
    const c = bark(0.2 + n * 0.75 + (f < 0.4 ? 0.12 : 0));
    if (fbm(Math.sin(a) * 1.4 + 9, Math.cos(a) * 1.4 + y * 1.3) > 0.62) c.lerp(old(1), 0.45); // lichen
    c.lerp(wet, 0.55 * Math.exp(-Math.max(0, y) / 0.7)); // green at the damp foot
    return f < 0.16 ? c.lerp(crack, 0.75) : c;
  }));
  for (let i = 0; i < 16; i++) { // roots pushing out of the foot
    const a = i * 0.39 + r() * 0.2;
    const [s, c, l] = [Math.sin(a), Math.cos(a), 0.62 + r() * 0.2];
    cable(g, [s * 0.42, 0.16 + r() * 0.12, c * 0.42], [s * l, -0.05, c * l], -0.03, i % 2 ? 0x7a6450 : 0x927a62, 0.035);
  }
  // moss, thick and ragged, on the damp side; its notches are fresh-cut wood ("hold here") the whole way across it
  const green = mixed(0x3f6a2a, 0x9cc058);
  for (const m of MOSS) {
    const [a0, a1] = [m.x0 / R0, m.x1 / R0];
    const [rows, cols] = [Math.round((m.y1 - m.y0) / 0.05), 46];
    const edge = Array.from({ length: 200 }, () => r());
    add(sleeve(m.y0, m.y1, rows, cols, (y, a) => rad(y) + 0.016 + 0.022 * fbm(a * 4 + 9, y * 9), (y, a) => green(fbm(a * 3 + 20, y * 6) * 1.5 - 0.25), a0, a1,
      (i, j) => (i > 0 || edge[j] > 0.45) && (i < rows - 1 || edge[j + 50] > 0.45) && (j > 0 || edge[i + 100] > 0.5) && (j < cols - 1 || edge[i + 150] > 0.5)), SOFT);
    for (let i = 0; i < 9; i++) { // little ferns on it, clear of the notches
      const [a, y] = [a0 + 0.25 + ((i + r() * 0.6) / 9) * (a1 - a0 - 0.4), m.y0 + 0.28 + (i % 4) * 0.5];
      if (y > m.y1 - 0.1) continue;
      for (let q = 0; q < 4; q++) mesh(g, frond(0.17 + r() * 0.08, 0.022, 0.9 - q * 0.25, 1.9, 0x3f7a30, 0xa4d068, a - Math.PI / 2 + (q - 1.5) * 0.5, 0, true), SOFT, Math.sin(a) * rad(y), y, Math.cos(a) * rad(y));
    }
    const cut = mixed(0xb98a55, 0xf0cf98);
    for (const y of RUNGS) if (y > m.y0 && y < m.y1)
      add(sleeve(y - RUNG * 1.15, y + RUNG * 0.95, 3, cols, (v) => rad(v) + (v > y ? 0.028 : 0.036), (v, a) => cut(0.35 + (v - y) * 7 + fbm(a * 5, y * 9) * 0.5), a0 + 0.06, a1 - 0.06));
  }
  // the rat guard: crimped zinc sheet, a rolled rim at each end, rivets down the seam, rust at the bottom
  const zinc = mixed(0x9a6242, 0xb3aea2);
  add(sleeve(BAND.y0, BAND.y1, 12, 72, (y, a) => rad(y) + 0.034 + 0.005 * Math.sin(a * 24), (y, a) => zinc((y - BAND.y0) * 4 - 0.1 + fbm(a * 3, y * 4))), TIN);
  for (const y of [BAND.y0, BAND.y1]) add(dye(new THREE.TorusGeometry(rad(y) + 0.036, 0.017, 6, 36).rotateX(Math.PI / 2).translate(0, y, 0), 0xa8a498), TIN);
  for (let i = 0; i < 8; i++) ball(g, 0.014, 0x6d6a66, Math.sin(2.2) * (rad(7) + 0.04), BAND.y0 + 0.12 + i * 0.165, Math.cos(2.2) * (rad(7) + 0.04), [1, 1, 1], { n: 6, m: TIN });
  // rope rings: three turns, a knot and its tail, and a red rag to show how high
  for (const y of RINGS) if (y > 0) {
    for (let i = -1; i <= 1; i++) add(dye(new THREE.TorusGeometry(rad(y) + 0.026, 0.026, 6, 32).rotateX(Math.PI / 2 + i * 0.02).translate(0, y + i * 0.044, 0), i ? 0xc9a263 : 0xdcb87c));
    for (const a of [0.9, 4]) {
      const [s, c] = [Math.sin(a), Math.cos(a)];
      ball(g, 0.055, 0xc9a263, s * (rad(y) + 0.045), y, c * (rad(y) + 0.045), [1, 1.2, 1], { n: 8 });
      cable(g, [s * (rad(y) + 0.05), y, c * (rad(y) + 0.05)], [s * (rad(y) + 0.05) + 0.03, y - 0.3, c * (rad(y) + 0.05)], 0, 0xd0a868, 0.016);
      mesh(g, dye(new THREE.PlaneGeometry(0.13, 0.26), 0xd84a36), SOFT, s * (rad(y) + 0.075), y - 0.15, c * (rad(y) + 0.075), [0, a, 0.1]);
    }
  }
  // kerengga nests: the red of a warned-off stretch, and leaves the ants have sewn into balls
  for (const n of ANTS) {
    const [a0, a1] = [n.x0 / R0, n.x1 / R0];
    const o = add(sleeve(n.y0, n.y1, 6, 20, (y) => rad(y) + 0.018, () => new THREE.Color(1, 1, 1), a0, a1), NEST);
    o.castShadow = o.receiveShadow = false;
    for (let i = 0; i < 3; i++) {
      const [a, y] = [a0 + (a1 - a0) * (0.22 + i * 0.28), n.y0 + (n.y1 - n.y0) * (0.35 + (i % 2) * 0.35)];
      const [s, c] = [Math.sin(a) * (rad(y) + 0.03), Math.cos(a) * (rad(y) + 0.03)];
      lump(g, 0.085, 0x5a4a24, 0x9aa04a, s, y, c, [1, 1.15, 1], SOFT, 1);
      for (let q = 0; q < 5; q++) mesh(g, frond(0.14, 0.03, 0.5, 1.6, 0x6a5a2c, 0xa8a850, q * 1.26 + i, 0), SOFT, s, y + 0.02, c);
    }
  }
  // the crown's foot: brown fibre, the stubs of old fronds, bunches of coconuts all round
  const fibre = mixed(0x5a4028, 0x9a7448);
  add(sleeve(TREE - 0.42, TREE + 0.42, 14, 26, (y, a) => rad(TREE) + 0.02 + 0.07 * Math.sin(((y - TREE + 0.42) / 0.84) * Math.PI) + 0.015 * Math.sin(a * 13 + y * 20), (y, a) => fibre(fbm(a * 6, y * 12) * 1.3 - 0.1)));
  for (let i = 0; i < 12; i++) {
    const a = i * 2.4;
    cube(g, 0.15, 0.34, 0.07, i % 2 ? 0x8a7a48 : 0x7a6238, Math.sin(a) * 0.32, TREE - 0.3 + (i % 3) * 0.12, Math.cos(a) * 0.32, { rot: [0.45 * Math.cos(a), a, -0.45 * Math.sin(a)], r: 0.02 });
  }
  const husk = [0x7f9f3c, 0xa8b048, 0xc98a3c];
  for (let b = 0; b < 6; b++) {
    const a = b * 1.047 + 0.5;
    const [s, c] = [Math.sin(a), Math.cos(a)];
    cable(g, [s * 0.2, TREE + 0.2, c * 0.2], [s * 0.44, TOP + 0.35, c * 0.44], -0.08, 0xc9a84a, 0.026);
    for (let i = 0; i < 5; i++) {
      const [q, h] = [a + ((i % 3) - 1) * 0.34, TOP + 0.12 + (i > 2 ? 0.24 : (i % 2) * 0.06)];
      ball(g, 0.135, husk[(b + (i > 2 ? 1 : 0)) % 3], Math.sin(q) * 0.42, h, Math.cos(q) * 0.42, [1, 1.18, 1], { n: 12, m: GLOSS, top: 0xaab04c });
    }
  }
  return bake(g);
};

/** Bone weights by height: each point follows the two joints it is between, as `at` below does. */
const skinned = (geo: THREE.BufferGeometry) => {
  const p = geo.attributes.position;
  const [ix, w] = [new Uint16Array(p.count * 4), new Float32Array(p.count * 4)];
  for (let i = 0; i < p.count; i++) {
    const [j, k] = joint(p.getY(i));
    ix.set([j, j + 1], i * 4);
    w.set([1 - k, k], i * 4);
  }
  return geo.setAttribute("skinIndex", new THREE.BufferAttribute(ix, 4)).setAttribute("skinWeight", new THREE.BufferAttribute(w, 4));
};
const STEP = TREE / JOINTS;
const joint = (y: number): [number, number] => {
  const k = clamp(y / STEP, 0, JOINTS);
  const j = Math.min(JOINTS - 1, Math.floor(k));
  return [j, k - j];
};

export type Palm = ReturnType<typeof palms>[number];
/**
 * Both palms. Each stands on its own curve (`trunk` in the map): it leans, sways in the wind, and bends under its climber, more the higher they
 * are, on a spring, so a grab sets it swinging and a fall lets it whip back. `at` and `turn` put things on the bent trunk.
 */
export function palms(scene: THREE.Scene) {
  const body = straight();
  for (const m of body.children as THREE.Mesh[]) skinned(m.geometry);
  const blades = [leaf(3.5, 0.75, 1.75, 0x35702c, 0x9ac650), leaf(3.1, 0.35, 1.5, 0x3f7a30, 0xb0c858)];
  return PALMS.map((home, n) => {
    const root = new THREE.Group();
    const bones = Array.from({ length: JOINTS + 1 }, () => new THREE.Bone());
    for (const b of bones) b.matrixWorldAutoUpdate = false; // not in the scene: `update` writes their world matrices itself
    const skeleton = new THREE.Skeleton(bones, bones.map((_, i) => new THREE.Matrix4().makeTranslation(0, -i * STEP, 0)));
    for (const src of body.children as THREE.Mesh[]) {
      const m = new THREE.SkinnedMesh(src.geometry, src.material);
      m.bind(skeleton, new THREE.Matrix4());
      m.castShadow = src.castShadow;
      m.receiveShadow = src.receiveShadow;
      m.frustumCulled = false;
      root.add(m);
    }
    // the fronds: the old ones hang, the young stand up in the middle
    const fronds = Array.from({ length: 26 }, (_, i) => {
      const u = i / 25;
      return { ry: i * 2.4 + n, tip: -0.75 + u * 1.5, s: (u > 0.85 ? 0.72 : 1) * (0.92 + ((i * 7) % 5) * 0.04), y: TREE + 0.05 + u * 0.35, ph: i * 1.7 };
    });
    const crowns = blades.map((g, k) => {
      const im = new THREE.InstancedMesh(g, SOFT, fronds.length / 2);
      im.castShadow = im.receiveShadow = true;
      im.frustumCulled = false;
      for (let i = 0; i < im.count; i++) im.setColorAt(i, new THREE.Color().setScalar(0.86 + ((i * 5 + k) % 7) * 0.045));
      root.add(im);
      return im;
    });
    scene.add(root);

    const pos = bones.map(() => new THREE.Vector3());
    const rot = bones.map(() => new THREE.Quaternion());
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];
    const m = new THREE.Matrix4();
    const crown = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler(0, 0, 0, "YZX");
    const now = { x: 0, z: 0, vx: 0, vz: 0 }; // how far the load has bent the crown, m, and how fast it moves
    const self = {
      root,
      /** The world point `out` metres off the bark at trunk space (x, y); `out` -rad(y) is the middle of the trunk. */
      at(x: number, y: number, out: number, v: THREE.Vector3) {
        const [j, k] = joint(y);
        const r = rad(y) + out;
        const [lx, lz] = [r * Math.sin(x / R0), r * Math.cos(x / R0)];
        a.set(lx, y - j * STEP, lz).applyQuaternion(rot[j]).add(pos[j]);
        b.set(lx, y - (j + 1) * STEP, lz).applyQuaternion(rot[j + 1]).add(pos[j + 1]);
        return v.copy(a).lerp(b, k);
      },
      /** The trunk's tilt at height y. */
      turn(y: number, out: THREE.Quaternion) {
        const [j, k] = joint(y);
        return out.slerpQuaternions(rot[j], rot[j + 1], k);
      },
      /** Shove the crown (m/s): a grab, a fall. */
      kick(x: number, z: number) {
        now.vx += x;
        now.vz += z;
      },
      /** How far the crown stands off its foot, m. */
      over: () => Math.hypot(pos[JOINTS].x - home.x, pos[JOINTS].z - home.z),
      /** One frame. `y`: the climber's height (0: nobody on it), `x` the side it is on. */
      update(dt: number, t: number, y: number, x: number) {
        // most of the weight goes the way the palm already leans, the rest pulls to the climber's own side
        const n1 = Math.hypot(home.rest.x, home.rest.z);
        const [wx, wz] = [(home.rest.x / n1) * 0.8 + Math.sin(x / R0) * 0.38, (home.rest.z / n1) * 0.8 + Math.cos(x / R0) * 0.38];
        for (let left = dt; left > 0; left -= 0.02) {
          const h = Math.min(left, 0.02);
          now.vx += ((wx * SAG - now.x) * 16 - now.vx * 1.3) * h;
          now.vz += ((wz * SAG - now.z) * 16 - now.vz * 1.3) * h;
          now.x += now.vx * h;
          now.z += now.vz * h;
        }
        const gust = 0.6 + 0.4 * Math.sin(t * 0.23 + n * 2);
        const p = trunk(home.rest, now, y, { x: (0.16 * Math.sin(t * 0.9 + n) + 0.07 * Math.sin(t * 2.1)) * gust, z: 0.12 * Math.sin(t * 0.7 + 1 + n * 2) * gust });
        p.forEach((v, i) => {
          pos[i].set(home.x + v[0], v[1], home.z + v[2]);
          const [u, w] = [p[Math.max(0, i - 1)], p[Math.min(JOINTS, i + 1)]];
          rot[i].setFromUnitVectors(up, a.set(w[0] - u[0], w[1] - u[1], w[2] - u[2]).normalize());
          bones[i].matrixWorld.compose(pos[i], rot[i], one);
        });
        crown.copy(bones[JOINTS].matrixWorld);
        const k = clamp(y / TREE, 0, 1) ** 2;
        const near = clamp((y - 6.5) / 2.5, 0, 1); // a climber under the crown: the fronds on its side lift out of the camera's way
        fronds.forEach((f, i) => {
          // each swings about its own foot, late: it trails behind the way the crown is going
          const lag = clamp((now.vx * Math.cos(f.ry) - now.vz * Math.sin(f.ry)) * k * 0.11, -0.35, 0.35);
          const facing = Math.cos(f.ry - (x / R0 + 0.25 - Math.PI / 2)); // 1: it hangs right over the climber
          const tip = f.tip + Math.max(0, 0.85 - f.tip) * near * clamp((facing + 0.15) * 1.8, 0, 1);
          e.set(0.06 * Math.sin(t * 1.7 + f.ph), f.ry + 0.03 * Math.sin(t * 0.8 + f.ph), tip - lag * 0.6 + (0.045 * Math.sin(t * 1.25 + f.ph) + 0.02 * Math.sin(t * 4.1 + f.ph * 2)) * gust);
          m.compose(a.set(0, f.y - TREE, 0), q.setFromEuler(e), b.setScalar(f.s)).premultiply(crown);
          crowns[i % 2].setMatrixAt(i >> 1, m);
        });
        for (const c of crowns) c.instanceMatrix.needsUpdate = true;
      },
    };
    self.update(0, 0, 0, 0);
    return self;
  });
}

// ---------------------------------------------------------------- the kampong

/** A point `d` metres outside the segment between the palms, `s` (0..1) of the way round it from the south-west, clockwise seen from above; and the way in. */
const round = (s: number, d: number): [number, number, number] => {
  const w = PALMS[1].x - PALMS[0].x;
  const half = Math.PI * d;
  let u = (((s % 1) + 1) % 1) * (2 * w + 2 * half);
  if (u < half) return [PALMS[0].x - Math.sin((u / half) * Math.PI) * d, Math.cos((u / half) * Math.PI) * d, Math.PI - (u / half) * Math.PI];
  if ((u -= half) < w) return [PALMS[0].x + u, -d, 0];
  if ((u -= w) < half) return [PALMS[1].x + Math.sin((u / half) * Math.PI) * d, -Math.cos((u / half) * Math.PI) * d, -(u / half) * Math.PI];
  return [PALMS[1].x - (u - half), d, Math.PI];
};
/** How far (x, z) is from the line between the palms. */
const off = (x: number, z: number) => Math.hypot(Math.max(0, Math.abs(x) - PALMS[1].x), z);

const RIVER = 25; // its west bank
const FAR = 60; // and the east
const ROAD_X = -31;
const PADI = { x0: -23, z0: 17, w: 14, d: 9.5, nx: 3, nz: 3 };
const HOMES: [number, number, number][] = [[-11, -19, 0], [9, -19.5, 0]];
const SPUR: [number, number, number, number][] = [[-31, -11, -7, -11.5], [-9, -14, -4, -10], [9, -14, 5, -10], [16, -2, 28, -4], [-20, -3, -10, -1]]; // trodden paths

/** Grass worn to sand: under the palms, round the rope, along the paths. */
const worn = (x: number, z: number) => {
  let k = 1.25 - Math.min(Math.hypot(x - PALMS[0].x, z), Math.hypot(x - PALMS[1].x, z)) / 3.4;
  k = Math.max(k, 1 - Math.abs(off(x, z) - RIM - 1.6) / 2);
  for (const [ax, az, bx, bz] of SPUR) {
    const [dx, dz] = [bx - ax, bz - az];
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    k = Math.max(k, 1.2 - Math.hypot(x - ax - dx * t, z - az - dz * t) / 1.1);
  }
  for (const [hx, hz] of HOMES) k = Math.max(k, 1.3 - Math.hypot((x - hx) / 5, (z - hz - 1) / 3.6) * 0.9);
  return k;
};
const dry = (x: number, z: number) => worn(x, z) + (fbm(x * 0.9 + 50, z * 0.9 + 50) - 0.5) * 1.1 > 0.5;

const LAND = { x: -27, z: -2, w: 104, d: 124 }; // the painted ground: it ends at the river
const ground = () => {
  const [W, H] = [832, 992]; // 12.5 cm a pixel
  const px = new Uint8Array(W * H * 4);
  const grass = mixed(0x5c8a35, 0x9cbc52);
  const sand = mixed(0xb08f62, 0xe2c896);
  const tar = mixed(0x5c5a58, 0x807a70);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const [x, z] = [LAND.x + (i / W - 0.5) * LAND.w, LAND.z + (0.5 - j / H) * LAND.d];
    const fine = fbm(x * 2.6 + 9, z * 2.6 + 70);
    const broad = fbm(x * 0.16 + 30, z * 0.16 + 90);
    const c = grass(broad * 1.3 - 0.35 + (fine - 0.5) * 0.7);
    const k = clamp((worn(x, z) + (fbm(x * 0.9 + 50, z * 0.9 + 50) - 0.5) * 1.1 - 0.35) * 3.2, 0, 1);
    if (k > 0) c.lerp(sand(fine * 1.2 - 0.1), k);
    const r = Math.abs(x - ROAD_X) + (fine - 0.5) * 0.5;
    if (r < 3) c.lerp(r < 2.4 ? tar(fine) : sand(fine), 0.92);
    if (r < 2.3 && Math.abs(x - ROAD_X) < 0.07 && ((z % 3) + 3) % 3 < 1.5) c.setRGB(0.8, 0.76, 0.6);
    c.convertLinearToSRGB();
    px.set([c.r * 255, c.g * 255, c.b * 255, 255], (j * W + i) * 4);
  }
  const t = new THREE.DataTexture(px, W, H);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  const g = new THREE.PlaneGeometry(LAND.w, LAND.d).rotateX(-Math.PI / 2);
  const o = new THREE.Mesh(g, clay(0xffffff, { map: t, roughness: 0.95, sheen: 0, bump: 0.07 }));
  o.position.set(LAND.x, 0, LAND.z);
  o.receiveShadow = true;
  return o;
};
/** The river: silty green, ripples that drift downstream (`flow`). */
const river = () => {
  const n = ripples();
  const d = n.image.data as unknown as Uint8Array;
  for (let i = 0; i < d.length; i += 4) d[i + 2] = 255; // only the slopes: a normal map
  n.repeat.set(5, 26);
  const m = new THREE.MeshPhysicalMaterial({ color: 0x5c7f68, roughness: 0.16, normalMap: n, normalScale: new THREE.Vector2(0.24, 0.24) });
  const o = new THREE.Mesh(new THREE.PlaneGeometry(FAR - RIVER + 2, 220).rotateX(-Math.PI / 2), m);
  o.position.set((RIVER + FAR) / 2, 0.01, 0);
  o.receiveShadow = true;
  return { o, flow: (t: number) => n.offset.set(t * 0.006, t * 0.03) };
};

/** A coconut palm of the grove, half size (the copies are twice as big: the wind shader bends by height). It all sways as one. */
const grove = (seed: number) => {
  const g = new THREE.Group();
  const r = rng(seed);
  const [lean, H] = [0.9 + r() * 0.5, 4.6];
  const p = trunk({ x: lean * 2.4, z: 0 }, { x: 0, z: 0 }, 0, { x: 0, z: 0 }).filter((_, i) => i % 3 === 0).map(([x, y, z]) => new THREE.Vector3(x, y, z).multiplyScalar(H / TREE));
  const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p), 26, 0.12, 7);
  const v = geo.attributes.position;
  const col = new Float32Array(v.count * 3);
  for (let i = 0; i < v.count; i++) {
    const row = Math.floor(i / 8);
    col.set(new THREE.Color(row % 2 ? 0xa8917a : 0x7a6450).toArray(), i * 3);
  }
  mesh(g, geo.setAttribute("color", new THREE.BufferAttribute(col, 3)), LEAF, 0, 0, 0);
  const top = p[p.length - 1];
  for (let i = 0; i < 17; i++) mesh(g, leaf(1.75, 0.95 - (i / 17) * 1.35, 1.6, 0x35702c, 0x9cc250, 13).rotateY(i * 2.4), LEAF, top.x, top.y, top.z);
  for (let i = 0; i < 7; i++) ball(g, 0.085, i % 3 ? 0x8aa040 : 0xc08a40, top.x + Math.cos(i * 0.9) * 0.16, top.y - 0.12 - (i % 2) * 0.08, Math.sin(i * 0.9) * 0.16, [1, 1.15, 1], { n: 7, m: LEAF });
  return g;
};
/** A water buffalo, facing +z. */
const kerbau = (g: THREE.Object3D, x: number, z: number, ry: number, down = false) => {
  const p = new THREE.Group();
  p.position.set(x, down ? -0.42 : 0, z);
  p.rotation.y = ry;
  const [c, d] = [0x5f5650, 0x443c3a];
  ball(p, 0.62, c, 0, 1.05, -0.1, [0.85, 0.82, 1.45], { n: 14 });
  ball(p, 0.45, c, 0, 1.2, 0.6, [0.85, 0.9, 0.9]);
  ball(p, 0.27, d, 0, 1.18, 1.18, [0.8, 0.85, 1.35], { rot: [0.35, 0, 0] });
  ball(p, 0.14, 0x7d6f68, 0, 1.03, 1.48, [1, 0.8, 0.8]);
  for (const s of [-1, 1]) {
    mesh(p, dye(new THREE.TorusGeometry(0.34, 0.055, 6, 12, 1.9), 0x3a3432), GLOSS, s * 0.16, 1.42, 0.8, [-1.05, 0, s > 0 ? -0.6 : Math.PI + 0.6 - 1.9]);
    ball(p, 0.12, c, s * 0.3, 1.22, 1.0, [1.5, 0.5, 0.7], { n: 7 });
    for (const e of [-0.65, 0.5]) pole(p, 0.1, 0.13, 0.75, d, s * 0.3, 0, e, { n: 7 });
  }
  cable(p, [0, 1.25, -0.95], [0.08, 0.5, -1.1], -0.05, d, 0.03);
  g.add(p);
};
/** A bamboo pole with an oil lamp's warmth at the top. */
const torch = (g: THREE.Object3D, x: number, z: number, h: number) => {
  pole(g, 0.05, 0.04, h, 0xb8a45a, x, 0, z, { n: 6, top: 0xd4c47c });
  for (let i = 1; i < h / 0.6; i++) pole(g, 0.056, 0.056, 0.03, 0x8a7a40, x, i * 0.6, z, { n: 6 });
  mesh(g, new THREE.SphereGeometry(0.13, 9, 7), GLOW, x, h + 0.08, z).scale.set(1, 1.25, 1);
  pool(g, x, 0.05, z, 2.8);
};

/** The same shape with far fewer triangles, for figures only seen from ten metres: corners in the same small cell and of the same colour become one. */
const coarse = (g: THREE.Group, cell: number) => {
  const out = new THREE.Group(); // without the emptied joints
  for (const o of bake(g).children) {
    if (!(o instanceof THREE.Mesh)) continue;
    const [p, c] = [o.geometry.attributes.position, o.geometry.attributes.color];
    const ids = new Map<string, number>();
    const sum: number[][] = [];
    const of = Array.from({ length: p.count }, (_, i) => {
      const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v / cell)).join() + [c.getX(i), c.getY(i), c.getZ(i)].map((v) => Math.round(v * 12)).join();
      const id = ids.get(key) ?? sum.push([0, 0, 0, 0, 0, 0, 0]) - 1;
      ids.set(key, id);
      [p.getX(i), p.getY(i), p.getZ(i), c.getX(i), c.getY(i), c.getZ(i), 1].forEach((v, k) => (sum[id][k] += v));
      return id;
    });
    const idx: number[] = [];
    for (let i = 0; i < of.length; i += 3) if (of[i] !== of[i + 1] && of[i + 1] !== of[i + 2] && of[i] !== of[i + 2]) idx.push(of[i], of[i + 1], of[i + 2]);
    const geo = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(sum.flatMap((s) => [s[0] / s[6], s[1] / s[6], s[2] / s[6]]), 3)).setAttribute("color", new THREE.Float32BufferAttribute(sum.flatMap((s) => [s[3] / s[6], s[4] / s[6], s[5] / s[6]]), 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, o.material);
    out.add(m);
  }
  return out;
};
/** Lay each copy out in the pose it is in now, and draw only those: `up(i)` picks the second pose, `where(i)` its place. */
const poses = (two: THREE.InstancedMesh[][], n: number, up: (i: number) => boolean, where: (i: number) => THREE.Matrix4) => {
  const k = [0, 0];
  for (let i = 0; i < n; i++) {
    const [p, m] = [+up(i), where(i)];
    for (const im of two[p]) im.setMatrixAt(k[p], m);
    k[p]++;
  }
  two.forEach((ims, p) => ims.forEach((im) => ((im.count = k[p]), (im.instanceMatrix.needsUpdate = true))));
};

/** Neighbours, none standing further south than `south`: each kind is two poses (watching, and arms up), every copy instanced; `cheer` sets them jumping. */
const crowd = (root: THREE.Object3D, south: number) => {
  const watch = (b: Buddy) => ((b.chest.rotation.x = -0.12), (b.armL.rotation.z = 0.1), (b.armR.rotation.z = -0.1), (b.foreL.rotation.x = b.foreR.rotation.x = -0.35));
  const POSES: ((b: Buddy) => void)[] = [
    watch,
    (b) => (watch(b), (b.armR.rotation.x = -2.5), (b.foreR.rotation.x = -0.2)), // pointing up at the climber
    (b) => (watch(b), (b.armL.rotation.x = b.armR.rotation.x = -1.1), (b.foreL.rotation.x = b.foreR.rotation.x = -1.1)), // clapping
  ];
  const yay = (b: Buddy) => ((b.chest.rotation.x = -0.18), (b.armL.rotation.x = b.armR.rotation.x = -2.85), (b.armL.rotation.z = 0.3), (b.armR.rotation.z = -0.3), (b.foreL.rotation.x = b.foreR.rotation.x = -0.3));
  const EXTRA: Look[] = [{ shirt: 0x4f9a8a, shorts: 0x5a3d4a, hem: 0.28 }, { shirt: 0xe8dcc0, shorts: 0x3a4a6a, hem: 0.28, towel: 0xd86a4a }, { shirt: 0xb86a9a, shorts: 0x3a3a44, cap: 0xe8c850 }];
  const looks = [...VILLAGERS.slice(0, 3), ...EXTRA]; // each look costs a draw in both poses
  const r = rng(404);
  const spots = looks.map(() => [] as { x: number; z: number; ry: number; s: number; ph: number }[]);
  const N = 54;
  for (let i = 0; i < N; i++) {
    const [x, z, ry] = round((i + r() * 0.5) / N, RIM + 0.75 + (i % 3) * 0.7 + r() * 0.3);
    if (z > south || (z < 0 && Math.abs(x) < 3.2)) continue; // the balai's guests want to see as well
    spots[i % looks.length].push({ x, z, ry: ry + (r() - 0.5) * 0.5, s: i % 5 === 2 ? 0.66 : 0.9 + r() * 0.08, ph: r() * 6.3 });
  }
  const kinds = looks.map((look, k) => ({
    at: spots[k],
    two: [POSES[k % 3], yay].map((pose) => {
      const g = new THREE.Group();
      person(g, 0, 0, 0, 0, look, pose);
      const c = copies(coarse(g, 0.026), spots[k].map((p) => put(p.x, p.z, p.ry, p.s)));
      root.add(c);
      return c.children as THREE.InstancedMesh[];
    }),
  }));
  const heat = [0, 0]; // how excited each palm's side is, 0-1
  return {
    cheer: (i: number, k = 1) => void (heat[i] = Math.max(heat[i], k)),
    update(dt: number, t: number) {
      heat.forEach((h, i) => (heat[i] = Math.max(0, h - dt * 0.4)));
      for (const { at, two } of kinds) {
        const hot = (i: number) => heat[at[i].x < 0 ? 0 : 1];
        poses(two, at.length,
          (i) => (hot(i) > 0.15 ? Math.sin(t * 5 + at[i].ph) > -0.75 : Math.sin(t * 0.55 + at[i].ph * 3) > 0.965), // now and then someone waves
          (i) => put(at[i].x, at[i].z, at[i].ry + 0.06 * Math.sin(t * 0.8 + at[i].ph), at[i].s, Math.max(0, Math.sin(t * 9 + at[i].ph)) * 0.32 * hot(i)));
      }
    },
  };
};
/** The rebana group in the balai: four sitting drummers, hand up, hand down. */
const drummers = (root: THREE.Object3D, x: number, z: number) => {
  const at = [-1.05, -0.35, 0.35, 1.05].map((dx) => put(x + dx, z + 0.25 - Math.abs(dx) * 0.25, -dx * 0.25));
  const two = [0, 1].map((k) => {
    const g = new THREE.Group();
    person(g, 0, 0, 0, 0, { shirt: 0x3f8a6a, shorts: 0x2f5a4a, hem: 0.28, cap: 0x2a2a30 }, (b) => {
      sit(b, 0.5);
      b.armL.rotation.x = -0.85;
      b.foreL.rotation.x = -0.9;
      b.armR.rotation.x = k ? -1.25 : -0.7;
      b.foreR.rotation.x = k ? -1.1 : -1.0;
    });
    mesh(g, dye(new THREE.CylinderGeometry(0.27, 0.22, 0.12, 18), 0x8a5230), WOOD, 0, 0.98, 0.42, [1.15, 0, 0]);
    mesh(g, dye(new THREE.CylinderGeometry(0.255, 0.255, 0.02, 18), 0xf0e2c0), V, 0, 1.01, 0.48, [1.15, 0, 0]);
    const c = copies(coarse(g, 0.026), at);
    root.add(c);
    return c.children as THREE.InstancedMesh[];
  });
  return (t: number) => poses(two, at.length, (i) => (t * 2.2 + (i % 2) * 0.5) % 1 < 0.45, (i) => at[i]); // two lines that answer each other
};
/** A wau bulan, the moon kite, on its string from a child's hand. */
const wau = (root: THREE.Object3D, from: V3, c: C, trim: C, ph: number) => {
  const g = new THREE.Group();
  const wing = new THREE.Shape().moveTo(-1.5, 0).quadraticCurveTo(0, 1.0, 1.5, 0).quadraticCurveTo(0, 0.1, -1.5, 0);
  mesh(g, dye(new THREE.ShapeGeometry(wing, 10), c), SOFT, 0, 0.5, 0);
  const moon = new THREE.Shape().absarc(0, 0, 0.75, Math.PI * 1.05, Math.PI * 1.95, false).quadraticCurveTo(0, -0.55, -0.74, -0.12);
  mesh(g, dye(new THREE.ShapeGeometry(moon, 14), c), SOFT, 0, -0.25, 0);
  for (const [x, y, s] of [[0, 0.78, 0.14], [-0.7, 0.62, 0.09], [0.7, 0.62, 0.09], [0, -0.75, 0.11]]) mesh(g, dye(new THREE.CircleGeometry(s, 8), trim), SOFT, x, y, 0.015);
  cube(g, 0.04, 2.0, 0.03, 0xd8c890, 0, -1.0, -0.02);
  for (const s of [-1, 1]) mesh(g, dye(new THREE.PlaneGeometry(0.07, 1.1), trim), SOFT, s * 0.62, -1.0, 0, [0, 0, s * 0.12]);
  bake(g);
  g.scale.setScalar(1.35);
  root.add(g);
  const pts = Array.from({ length: 14 }, () => new THREE.Vector3());
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xf4efe0, transparent: true, opacity: 0.55 }));
  line.frustumCulled = false;
  root.add(line);
  const p = line.geometry.attributes.position;
  return (t: number) => {
    const [x, y, z] = [from[0] + 9 * Math.sin(t * 0.17 + ph) + 4, from[1] + 17 + 1.6 * Math.sin(t * 0.5 + ph), from[2] + 17 + 3 * Math.sin(t * 0.23 + ph * 2)];
    g.position.set(x, y, z);
    g.rotation.set(-0.45, Math.PI + 0.35 * Math.sin(t * 0.4 + ph), 0.22 * Math.sin(t * 1.3 + ph));
    for (let i = 0; i < 14; i++) {
      const k = i / 13;
      p.setXYZ(i, from[0] + (x - from[0]) * k, from[1] + (y - from[1]) * k - 7 * k * (1 - k), from[2] + (z - from[2]) * k);
    }
    p.needsUpdate = true;
  };
};

const built: Partial<Record<"palms" | "field", ReturnType<typeof build>>> = {};
/** The whole set. Built once and moved from the lobby to each round: it is a lot of small pieces. */
export function kampong(scene: THREE.Scene, use: "palms" | "field" = "palms") {
  const set = (built[use] ??= build(use === "field"));
  scene.add(set.root);
  return set;
}
/** `open`: a clear field for Kikik, seen from the south only: no mats, nobody and no bunting on the near side, no tall palms or stray kites under its strings. */
function build(open: boolean) {
  const root = new THREE.Group();
  const set = new THREE.Group(); // everything that stands still: one mesh per material
  const r = rng(77);
  const at = (x: number, z: number, ry: number, make: (g: THREE.Group) => void, s = 1, y = 0) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry;
    g.scale.setScalar(s);
    make(g);
    set.add(g);
  };
  root.add(ground());
  const water = river();
  root.add(water.o);

  // --- the ring: a rope on bamboo, pennants and bulbs overhead, lamps ---
  const FLAGS: C[] = [0xf2c21f, 0xf8f4ea, 0xd8483a, 0x3f8ac0, 0x4fa86a];
  const POSTS = 28;
  for (let i = 0; i < POSTS; i++) {
    const [x, z] = round(i / POSTS, RIM);
    const [x1, z1] = round((i + 1) / POSTS, RIM);
    const tall = i % 2 === 0 && !(open && z > -4); // a low rope only, where the camera looks over it
    if (tall) torch(set, x, z, 3.3);
    else pole(set, 0.045, 0.04, 1.05, 0xb8a45a, x, 0, z, { n: 6, top: 0xd4c47c });
    for (const h of [0.55, 0.95]) cable(set, [x, h, z], [x1, h, z1], 0.07, 0xd9b77a, 0.02);
    if (tall) {
      const [x2, z2] = round((i + 2) / POSTS, RIM);
      string(set, [x, 3.2, z], [x2, 3.2, z2], 0.45, i % 4 ? undefined : FLAGS);
    }
  }
  // at each palm's foot: a sisal mat, a coil of rope, a basket and the coconuts that came down before
  if (!open) for (const p of PALMS) {
    pole(set, 1.5, 1.5, 0.05, 0xc9ae74, p.x, 0, p.z, { n: 28 });
    for (const q of [0.75, 1.15, 1.46]) mesh(set, dye(new THREE.TorusGeometry(q, 0.028, 5, 36).rotateX(Math.PI / 2), 0xa8854e), V, p.x, 0.05, p.z);
    for (let i = 0; i < 3; i++) mesh(set, dye(new THREE.TorusGeometry(0.3 - i * 0.02, 0.045, 6, 18).rotateX(Math.PI / 2), 0xd0a868), V, p.x - 2.1, 0.05 + i * 0.075, p.z - 1.2);
    turned(set, [[0, 0], [0.34, 0], [0.46, 0.38], [0.42, 0.38], [0.34, 0.12], [0, 0.12]], 0xb98a4c, p.x + 2.1, 0, p.z - 1.5, V, 0xd8b070);
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      if (i < 5) ball(set, 0.15, i % 2 ? 0x8aa040 : 0xb07a40, p.x + 2.1 + Math.cos(a) * 0.18, 0.36 + (i === 4 ? 0.16 : 0), p.z - 1.5 + Math.sin(a) * 0.18, [1, 1.12, 1], { n: 9 });
      else ball(set, 0.15, i % 2 ? 0x8aa040 : 0x9a6a3c, p.x + 2.1 + Math.cos(a) * 0.8, 0.14, p.z - 1.5 + Math.sin(a) * 0.7, [1.1, 1, 1], { n: 9 });
    }
  }

  // --- homes and the balai to the north, stalls to the west, a jetty to the east ---
  at(HOMES[0][0], HOMES[0][1], 0, (g) => houseConcrete(g, 0x5f8fb8, -1), 0.95);
  at(HOMES[1][0], HOMES[1][1], 0, (g) => houseStilts(g, 0xe0a83c, 1), 0.95);
  const balai = hut();
  balai.position.set(0, 0, -13.6);
  root.add(balai);
  at(0, -13.35, 0, (g) => cube(g, 2.9, 0.42, 0.7, 0xb98552, 0, 0, 0, { m: WOOD, lie: true }));
  const FARMS: [number, number, number, number][] = [[-24, -33, 0.3, 3], [-6, -36, 0, 7], [9, -38, -0.2, 12], [21, -27, -0.5, 5], [-42, -14, 1.5, 9], [-41, 3, 1.6, 4], [-42, 20, 1.5, 14]];
  for (const [x, z, ry, seed] of FARMS) at(x, z, ry, (g) => {
    rumah(g, 5.6, 4.8, seed);
    cube(g, 6, 0.16, 5.2, 0xa8845f, 0, -0.16, 0, { m: WOOD });
    for (const px of [-2.6, 0, 2.6]) for (const pz of [-2.2, 2.2]) pole(g, 0.13, 0.11, 1.1, DARK, px, -1.2, pz, { n: 7 });
    for (let i = 0; i < 4; i++) cube(g, 1.1, 0.09, 0.3, TIMBER, seed % 2 ? -1 : 1, -0.28 - i * 0.26, 2.75 + i * 0.26, { m: WOOD, lie: true });
  }, 1.15, 1.3);
  at(-20.5, -5.5, 0.25, (g) => stall(g, 1), 1.1);
  at(-21, 0.2, 0, (g) => stall(g, 4), 1.1);
  at(-20.2, 5.8, -0.3, (g) => stall(g, 9), 1.1);
  at(18.2, -9.5, 0.5, (g) => void g.add(well()));
  at(-18.6, -13.5, 0.7, (g) => kapcai(g, 0xc0503a));
  at(-17.5, -13.8, 0.9, (g) => kapcai(g, 0x3f6a9a));
  at(4.6, -15.2, -0.4, (g) => kapcai(g, 0x3f8a6a));
  for (const [x, z] of [[-4.6, -17.5], [-3.7, -17.9], [15.4, -17.6]]) jar(set, x, 0, z);
  const line = (x0: number, x1: number, z: number, seed: number) => {
    for (const x of [x0, x1]) pole(set, 0.05, 0.05, 2.1, TIMBER, x, 0, z, { n: 6 });
    cable(set, [x0, 2.05, z], [x1, 2.05, z], 0.08, 0xe8e0d0, 0.012);
    const wash = new THREE.Group(); // the pivot is the line: it all swings together
    for (let i = 0; i < Math.floor((x1 - x0) / 0.95); i++) wash.add(washing(i + seed)), wash.children[i].position.x = x0 + 0.6 + i * 0.95;
    bake(wash).position.set(0, 1.98, z);
    root.add(wash);
    return wash;
  };
  const clothes = [line(15.8, 20.4, -15.5, 0), line(-23.5, -18.2, -20.5, 3)];
  cat(set, 1.4, 0.42, -13.2, 0xd98a3a);
  cat(set, -14.6, 1.0, 11, 0x3a3438); // asleep on the drinks crate
  at(-14.6, 11, 0.5, (g) => cube(g, 0.8, 0.9, 0.8, 0xc99a66, 0, 0, 0, { m: WOOD }));

  // --- the padi to the south: bunds, water, rice in rows, a buffalo, a scarecrow, the little hut ---
  const wetland = clay(0x54685a, { roughness: 0.12, sheen: 0, bump: 0.004 });
  const rice: THREE.Matrix4[] = [];
  const ripe: number[] = [];
  for (let i = 0; i < PADI.nx; i++) for (let j = 0; j < PADI.nz; j++) {
    const [x, z] = [PADI.x0 + (i + 0.5) * PADI.w, PADI.z0 + (j + 0.5) * PADI.d];
    const o = mesh(root, new THREE.PlaneGeometry(PADI.w - 0.5, PADI.d - 0.5).rotateX(-Math.PI / 2), wetland, x, 0.04, z);
    o.castShadow = false;
    cube(set, PADI.w + 0.3, 0.24, 0.55, 0x7a6a42, x, 0, z - PADI.d / 2, { r: 0.12, top: 0x86a048 });
    cube(set, 0.55, 0.24, PADI.d + 0.3, 0x7a6a42, x - PADI.w / 2, 0, z, { r: 0.12, top: 0x86a048 });
    if (i === PADI.nx - 1) cube(set, 0.55, 0.24, PADI.d + 0.3, 0x7a6a42, x + PADI.w / 2, 0, z, { r: 0.12, top: 0x86a048 });
    if (j === PADI.nz - 1) cube(set, PADI.w + 0.3, 0.24, 0.55, 0x7a6a42, x, 0, z + PADI.d / 2, { r: 0.12, top: 0x86a048 });
    if (i === 1 && j === 1) continue; // the buffalo's field: ploughed, not planted
    const step = quality.lite ? 0.85 : 0.62;
    for (let u = 0.8; u < PADI.w - 0.6; u += step) for (let v = 0.8; v < PADI.d - 0.6; v += step) {
      rice.push(put(x - PADI.w / 2 + u + r() * 0.12, z - PADI.d / 2 + v + r() * 0.12, r() * 6.3, 1.7 + r() * 0.5));
      ripe.push((i + j) % 3 === 2 ? 1 : 0);
    }
  }
  const blades = tuft();
  const stalks = new THREE.InstancedMesh(blades, GRASS, rice.length);
  const tint = new THREE.Color();
  rice.forEach((m, i) => (stalks.setMatrixAt(i, m), stalks.setColorAt(i, ripe[i] ? tint.setRGB(1.5, 1.0 + r() * 0.1, 0.55) : tint.setRGB(0.75 + r() * 0.15, 1.12, 0.6))));
  stalks.receiveShadow = true;
  stalks.frustumCulled = false;
  root.add(stalks);
  const mudX = PADI.x0 + PADI.w * 1.5;
  const mudZ = PADI.z0 + PADI.d * 1.5;
  kerbau(set, mudX - 2.2, mudZ - 1, 2.2);
  kerbau(set, mudX + 3, mudZ + 1.4, -1.2, true);
  at(PADI.x0 + PADI.w * 0.6, PADI.z0 + 4.4, 2.8, (g) => { // orang-orangan
    pole(g, 0.05, 0.05, 1.9, TIMBER, 0, 0, 0, { n: 6 });
    pole(g, 0.035, 0.035, 1.5, TIMBER, 0, 0.55, 0, { n: 5, rot: [0, 0, Math.PI / 2] });
    cube(g, 0.55, 0.65, 0.12, 0xc85a4a, 0, 0.75, 0, { r: 0.04 });
    for (const s of [-1, 1]) cube(g, 0.42, 0.2, 0.1, 0xc85a4a, s * 0.45, 1.2, 0, { r: 0.03 });
    ball(g, 0.17, 0xe8d8a8, 0, 1.62, 0);
    mesh(g, dye(new THREE.ConeGeometry(0.42, 0.26, 16), 0xd9b565), V, 0, 1.84, 0);
  }, 1.15);
  at(PADI.x0 + PADI.w * 2 + 0.4, PADI.z0 + PADI.d * 2, 0.3, (g) => { // dangau
    for (const x of [-1.1, 1.1]) for (const z of [-0.9, 0.9]) pole(g, 0.07, 0.07, 2.5, DARK, x, 0, z, { n: 6 });
    cube(g, 2.5, 0.1, 2.1, 0xb98552, 0, 0.8, 0, { m: WOOD });
    for (const s of [-1, 1]) cube(g, 3, 0.09, 1.55, 0xb09a5c, 0, 2.6, s * 0.62, { m: WOOD, rot: [s * 0.55, 0, 0] });
  }, 1.1);

  // --- the river: mud, a jetty, Kampong Ayer on the far side, the town mosque behind it ---
  for (let z = -62; z < 62; z += 1.9) {
    if (Math.abs(z + 4) > 1.8) lump(set, 1.25 + r() * 0.5, 0x5f5a3a, 0x7f9a4a, RIVER + r() * 0.5, -0.2, z, [0.9, 0.42, 1.1], V, 1);
    lump(set, 1.5 + r() * 0.5, 0x5a5a38, 0x7a9448, FAR + 0.5 + r() * 0.5, -0.2, z, [1, 0.5, 1.1], V, 1);
  }
  cube(set, 9.5, 0.12, 1.9, 0xc09a6c, 28.6, 0.62, -4, { m: WOOD });
  for (let i = 0; i < 4; i++) for (const s of [-0.85, 0.85]) pole(set, 0.1, 0.09, 1.9, 0x4a4234, 25.6 + i * 2.4, -0.4, -4 + s, { n: 7, top: 0x9a8468 });
  person(set, 32.6, 0.74, -4.4, Math.PI / 2, VILLAGERS[2], (b) => (sit(b, 0.05), (b.armR.rotation.x = -0.9)));
  for (const [x, z, ry] of [[27.4, -1.6, 0.2], [30.5, -6.6, -0.1]]) at(x, z, ry, (g) => { // tied up at the jetty
    const b = boat(0xf2b84b, 0x3f7f7a);
    b.g.remove(b.bench2);
    g.add(b.g);
  });
  cube(set, 90, 0.5, 220, 0x5f8038, FAR + 45, -0.45, 0);
  cube(set, 1.5, 0.14, 108, 0xb99468, 50.6, 1.0, 0, { m: WOOD, lie: true });
  for (let z = -52; z <= 52; z += 2.6) for (const s of [-0.6, 0.6]) pole(set, 0.09, 0.08, 1.5, 0x4a4234, 50.6 + s, -0.4, z, { n: 6 });
  for (let i = 0; i < 9; i++) at(55, -48 + i * 11.6 + (i % 2) * 1.4, -Math.PI / 2, (g) => {
    rumah(g, 7.2, 6, i + 40);
    cube(g, 8.4, 0.14, 7.4, 0xa8845f, 0, -0.14, 0, { m: WOOD });
    for (const px of [-3.6, -1.2, 1.2, 3.6]) for (const pz of [-3, 0.2, 3.2]) pole(g, 0.15, 0.12, 1.8, 0x3a3a2e, px, -1.7, pz, { n: 7, top: 0x96806a });
  }, 1.05, 1.1);
  at(82, -26, Math.PI, mosque, 1.7, 0.1);

  // --- what grows ---
  const free = (x: number, z: number, d: number) =>
    !(open && z > 2 && Math.abs(x) < 27) && off(x, z) > RIM + 3.4 && x < RIVER - 2 && Math.abs(x - ROAD_X) > 3.6 + d && !(x > PADI.x0 - 1 && x < PADI.x0 + PADI.w * PADI.nx + 1 && z > PADI.z0 - 1.5 && z < PADI.z0 + PADI.d * PADI.nz + 1) &&
    ![...HOMES.map(([a, b]) => [a, b]), ...FARMS.map(([a, b]) => [a, b])].some(([a, b]) => Math.hypot(x - a, z - b) < 5.4 + d) && Math.hypot(x, z + 13.6) > 4 + d && !(x < -16 && x > -25 && Math.abs(z) < 9 + d) && Math.hypot(x - 18, z + 12) > 4.5;
  const scatter = (n: number, d: number, s0: number, s1: number, zone: (x: number, z: number) => boolean = () => true) => {
    const out: THREE.Matrix4[] = [];
    for (let tries = 0; out.length < n && tries < n * 40; tries++) {
      const [x, z] = [-64 + r() * 87, -58 + r() * 114];
      if (free(x, z, d) && zone(x, z)) out.push(put(x, z, r() * 6.3, s0 + r() * (s1 - s0)));
    }
    return out;
  };
  const near = (x: number, z: number) => Math.hypot(x, z) < 36;
  const clear = (x: number, z: number) => !open || z < -44 || (Math.abs(x) > 27 && z < 4); // palms this tall would stand among the strings
  for (const k of [1, 2]) root.add(shades(copies(grove(k), [...scatter(8, 1, 1.7, 2.4, (x, z) => near(x, z) && clear(x, z)), ...scatter(13, 1, 1.8, 2.6, clear)]), k));
  root.add(shades(copies(banana(), scatter(20, 0.6, 1, 1.4, near)), 3), shades(copies(papaya(), scatter(9, 0.5, 1, 1.3, near)), 4), shades(copies(rambutan(), scatter(9, 1.5, 1, 1.35)), 5));
  root.add(copies(hibiscus(), [...scatter(20, 0, 1, 1.4, near), ...[-15.6, -13.8, 5.2, 13.4].map((x, i) => put(x, -14.9, i, 1.15))]));
  root.add(copies(fern(), scatter(90, 0, 0.8, 1.4, near), false));
  const woods: THREE.Matrix4[] = [];
  for (let i = 0; i < 190; i++) {
    const a = r() * Math.PI * 2;
    const q = 66 + r() * 42;
    const [x, z] = [Math.cos(a) * q - 4, Math.sin(a) * q];
    if (x > RIVER - 3 && x < FAR + 9) continue; // the river runs on
    if (x > 60 && Math.hypot(x - 82, z + 26) < 17) continue; // the mosque
    woods.push(put(x, z, r() * 6.3, 1 + r() * 0.8));
  }
  root.add(shades(copies(pokok(), woods, false), 6));
  const hills = new THREE.Group();
  for (let i = 0; i < 15; i++) {
    const a = i * 0.42 + 0.1;
    lump(hills, 34 + (i % 4) * 9, 0x54786a, 0x7a9c84, Math.cos(a) * 185, -5, Math.sin(a) * 185, [1.5, 0.75, 1.2], V, 3);
  }
  root.add(bake(hills));
  for (const o of root.children[root.children.length - 1].children) o.castShadow = false;
  // grass in clumps, thinning into the sand
  const N = quality.lite ? 3200 : 7000;
  const grass = new THREE.InstancedMesh(blades, GRASS, N);
  let n = 0;
  for (let tries = 0; n < N && tries < N * 5; tries++) {
    const [x, z] = [(r() - 0.5) * 62 - 3, (r() - 0.5) * 46 - 6];
    if (x > RIVER - 1 || Math.abs(x - ROAD_X) < 3 || z > PADI.z0 - 0.6 || dry(x, z) || fbm(x * 0.35, z * 0.35) < r() * 0.62) continue;
    grass.setMatrixAt(n, put(x, z, r() * 6.3, 0.6 + r() * 0.6));
    grass.setColorAt(n++, tint.setHSL(0.2 + r() * 0.08, 0.35, 0.68 + r() * 0.25));
  }
  grass.count = n;
  grass.receiveShadow = true;
  grass.frustumCulled = false;
  root.add(grass);

  // --- what moves ---
  const people = crowd(root, open ? 1 : 99);
  const drum = drummers(root, 0, -13.35);
  const kids: V3[] = [[-13, 1.5, 14.6], [12.5, 1.5, 14.9]];
  if (!open) for (const [i, [x, , z]] of kids.entries()) {
    person(set, x, 0, z, 0.2, VILLAGERS[i * 3], (b) => ((b.root.scale.setScalar(0.8)), (b.armL.rotation.x = b.armR.rotation.x = -2.1), (b.chest.rotation.x = -0.15)));
  }
  root.add(bake(set));
  const kites = open ? [] : [wau(root, kids[0], 0xd8483a, 0xf2c84b, 0), wau(root, kids[1], 0x3f7fc0, 0xf4ecd8, 2.4)];
  const cars = [car(0xd8603f), car(0x4f8fb8, true)].map((g, i) => {
    const lane = i % 2 ? 1 : -1;
    g.scale.setScalar(1.1);
    g.rotation.y = lane > 0 ? 0 : Math.PI;
    g.position.set(ROAD_X + lane * 1.15, 0, i * 50 - 40);
    g.traverse((o) => (o.castShadow = false)); // past the reach of the sun's shadow
    root.add(g);
    return { g, lane, v: 6 + i };
  });
  const taxis = ([[0xd8483a, 0xf2c84b, 34, 4.6], [0x3f8ac0, 0xf4ecd8, 44, -3.6]] as const).map(([bow, stripe, x, v], i) => {
    const { g } = boat(bow, stripe, true);
    person(g, 0, 0, -1.75, 0, VILLAGERS[i + 1], (b) => sit(b, 0.42));
    bake(g.children[g.children.length - 1]);
    g.scale.setScalar(1.15);
    g.position.set(x, 0, i * 34 - 22);
    g.rotation.y = v > 0 ? 0 : Math.PI;
    root.add(g);
    return { g, v };
  });
  const hens = Array.from({ length: 9 }, (_, i) => {
    const h = chicken(i);
    root.add(h.root);
    const a = r() * 6.3;
    h.root.position.set(PALMS[i % 2].x + Math.cos(a) * 5, 0, Math.sin(a) * 5);
    return { h, i, tx: h.root.position.x, tz: h.root.position.z, wait: r() * 4 };
  });
  const flocks = flock(root, hens.map((h) => h.h));
  const strolls = ([[-31 + 3.6, -26, -31 + 3.6, 16], [17.5, -4, 31, -4.2]] as const).map(([x0, z0, x1, z1], i) => {
    const b = buddy(VILLAGERS[(i * 2 + 1) % VILLAGERS.length]);
    b.root.traverse((o) => (o.castShadow = false)); // a dozen small draws saved
    root.add(b.root);
    return { b, x0, z0, x1, z1, len: Math.hypot(x1 - x0, z1 - z0), s: i * 1.7, y: i === 1 ? 0.74 : 0 };
  });
  root.add(copies(egret(), ([[mudX - 2.4, mudZ - 1.1, 1.62], [mudX - 4, mudZ + 1.5, 0.02], [mudX + 1.2, mudZ - 2.4, 0.02], [-16, 30, 0.02], [8, 22, 0.02], [RIVER + 1.4, 11, 0.02], [RIVER + 1.8, 13, 0.02]] as const).map(([x, z, y], i) => put(x, z, i * 2 - 1, 1.2, y))));
  const flight = copies(egret(true), Array.from({ length: 5 }, () => put(0, -200)));
  root.add(flight);
  const swift = new THREE.Group(); // swiftlets round the crowns
  mesh(swift, dye(new THREE.ConeGeometry(0.07, 0.36, 5).rotateX(Math.PI / 2), 0x2f2a30), V, 0, 0, 0);
  for (const s of [-1, 1]) cube(swift, 0.42, 0.015, 0.1, 0x2f2a30, s * 0.24, 0, -0.02, { rot: [0, s * 0.55, 0] });
  const swifts = copies(swift, Array.from({ length: 12 }, () => put(0, 0)), false);
  if (!open) root.add(swifts); // over the field they would read as torn kites
  // fireflies, only after dark
  const F = 90;
  const seat = Array.from({ length: F }, (_, i) => (i % 3 ? round(r(), RIM + 3 + r() * 6) : round(r(), 3 + r() * 5)));
  const flies = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(F * 3), 3)), new THREE.PointsMaterial({ color: 0xd8ff7a, size: 0.13, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  flies.frustumCulled = false;
  root.add(flies);

  const [m, q, e, v, s3] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Euler(), new THREE.Vector3(), new THREE.Vector3()];
  const lay = (g: THREE.Group, i: number) => (g.children as THREE.InstancedMesh[]).forEach((c) => c.setMatrixAt(i, m));
  const done = (g: THREE.Group) => (g.children as THREE.InstancedMesh[]).forEach((c) => (c.instanceMatrix.needsUpdate = true));
  return {
    root,
    /** Palm i's side of the crowd goes wild (`k` 0-1). */
    cheer: people.cheer,
    /** Where the stalls' charcoal grills smoke. */
    grills: [[-20.7, 0.75, -4.3], [-21.6, 0.75, 1.3], [-21.1, 0.75, 6.7]] as V3[],
    /** Every frame: leaves, people, animals, traffic (`dusk` 0-1). */
    update(dt: number, t: number, dusk: number) {
      wind.value = t;
      GOLD.emissiveIntensity = dusk * 0.26;
      water.flow(t);
      people.update(dt, t);
      drum(t);
      for (const k of kites) k(t);
      clothes.forEach((c, i) => (c.rotation.x = 0.16 * Math.sin(t * 1.6 + i * 0.7) + 0.06 * Math.sin(t * 3.7 + i)));
      for (const c of cars) {
        c.g.position.z += c.lane * c.v * dt;
        if (c.g.position.z * c.lane > 62) c.g.position.z = -c.lane * 62;
      }
      taxis.forEach((b, i) => {
        b.g.position.z += b.v * dt;
        if (b.g.position.z * Math.sign(b.v) > 75) b.g.position.z = -Math.sign(b.v) * 75;
        b.g.position.y = 0.04 * Math.sin(t * 1.7 + i);
        b.g.rotation.z = 0.03 * Math.sin(t * 1.3 + i * 2);
      });
      for (const o of hens) {
        const p = o.h.root.position;
        const [dx, dz] = [o.tx - p.x, o.tz - p.z];
        const d = Math.hypot(dx, dz);
        const walk = o.wait <= 0 && d > 0.1;
        if (walk) {
          const go = Math.min(d, dt * 0.9);
          p.x += (dx / d) * go;
          p.z += (dz / d) * go;
          o.h.root.rotation.y = Math.atan2(dx, dz);
        } else if ((o.wait -= dt) <= 0) {
          const [a, l] = [r() * 6.3, 2.4 + r() * 5.6]; // somewhere else inside the rope, off the mat
          (o.tx = PALMS[o.i % 2].x + Math.cos(a) * l), (o.tz = Math.sin(a) * l), (o.wait = 1.5 + r() * 4);
          if (d <= 0.1) o.wait = 0.01;
        }
        const w = walk ? Math.sin(t * 13 + o.i) * 0.6 : 0;
        o.h.legL.rotation.x = w;
        o.h.legR.rotation.x = -w;
        o.h.head.rotation.x = walk ? Math.sin(t * 13) * 0.12 : Math.max(0, Math.sin(t * 5 + o.i * 2)) * 1.1; // pecking
      }
      flocks.update();
      for (const w of strolls) {
        w.s += (dt * 1.05) / w.len;
        const back = Math.floor(w.s) % 2 === 1;
        const k = back ? 1 - (w.s % 1) : w.s % 1;
        const ph = (w.s * w.len * 2) / 0.36;
        w.b.root.position.set(w.x0 + (w.x1 - w.x0) * k, w.y && w.x0 + (w.x1 - w.x0) * k > 23.9 ? w.y : 0, w.z0 + (w.z1 - w.z0) * k);
        w.b.root.rotation.y = Math.atan2(w.x1 - w.x0, w.z1 - w.z0) + (back ? Math.PI : 0);
        const [sw, j] = [Math.sin(ph) * 0.45, gait(ph, 0.35)];
        w.b.legL.rotation.x = sw;
        w.b.legR.rotation.x = -sw;
        w.b.armL.rotation.x = -sw * 0.8;
        w.b.armR.rotation.x = sw * 0.8;
        w.b.shinL.rotation.x = j.kneeL;
        w.b.shinR.rotation.x = j.kneeR;
      }
      const u = ((t + 9) % 30) / 17; // seventeen seconds across the padi, then an empty sky
      for (let i = 0; i < 5; i++) {
        const k = Math.abs(i - 2);
        m.compose(v.set(58 - u * 125 + k * 1.7, 13 + Math.sin(t * 1.3 + i) * 0.3, 26 - u * 60 + (i - 2) * 1.6), q.setFromEuler(e.set(0, -2.02, Math.sin(t * 5 + i) * 0.12)), s3.set(1.7, 1.7 * (1 + 0.8 * Math.sin(t * 7 + i * 1.3)), 1.7));
        lay(flight, i);
      }
      done(flight);
      flight.visible = u < 1 && !open;
      for (let i = 0; i < 12; i++) {
        const [a, l] = [t * (0.75 + (i % 4) * 0.09) * (i % 2 ? 1 : -1) + i * 1.9, 5 + (i % 5) * 1.6];
        m.compose(v.set(PALMS[i % 2].x + Math.cos(a) * l, 13.5 + (i % 4) * 0.9 + Math.sin(t * 0.9 + i) * 1.3, Math.sin(a) * l), q.setFromEuler(e.set(0, i % 2 ? -a : Math.PI - a, i % 2 ? 0.5 : -0.5)), s3.set(1 - 0.25 * Math.abs(Math.sin(t * 11 + i)), 1, 1));
        lay(swifts, i);
      }
      done(swifts);
      swifts.visible = dusk < 0.7;
      (flies.material as THREE.PointsMaterial).opacity = dusk * (0.75 + 0.25 * Math.sin(t * 2.3));
      flies.visible = dusk > 0.02;
      const p = flies.geometry.attributes.position;
      seat.forEach(([x, z], i) => p.setXYZ(i, x + Math.sin(t * 0.5 + i) * 0.9, 0.9 + (i % 7) * 0.35 + Math.sin(t * 0.8 + i * 2) * 0.4, z + Math.cos(t * 0.4 + i * 3) * 0.9));
      p.needsUpdate = true;
    },
  };
}
