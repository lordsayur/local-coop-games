// Coin Clash art: every model is built here from three.js primitives, flat-shaded low-poly with small
// details (planks, battens, window frames, shutters, ridges, thatch fringe...). Static pieces are merged
// per material by `bake`, so the detail costs a few draw calls, not hundreds. Nothing here knows the rules.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BLOCKS, BRIDGES, type Block, type Bridge, gapTo, HALF_D, HALF_W } from "./coin-clash-map";

export const hash = (n: number) => (((Math.sin(n * 127.1) * 43758.5453) % 1) + 1) % 1; // stable "random": scenery must not change between mounts

const cache = new Map<string, THREE.MeshStandardMaterial>();
/** One shared flat-shaded material per colour and finish. */
export const mat = (color: number, rough = 0.85, metal = 0) => {
  const k = `${color}/${rough}/${metal}`;
  let m = cache.get(k);
  if (!m) cache.set(k, (m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, flatShading: true })));
  return m;
};
/** Window panes, bulbs, headlights: their glow is turned up at night (and blooms). */
export const glow = new THREE.MeshStandardMaterial({ color: 0xffe2a0, emissive: 0xffc06a, emissiveIntensity: 0.4, roughness: 0.5, flatShading: true });
const red = new THREE.MeshStandardMaterial({ color: 0xff3030, emissive: 0xff1010, emissiveIntensity: 0.8, flatShading: true });

const C = {
  wall: 0xe9c07a, batten: 0xc39150, trim: 0xf6ecd6, post: 0x6b4428, wood: 0xa8743f, plank: 0x9a6a3e, dark: 0x2a1f18,
  roof: 0xb8432c, roof2: 0xcc5636, ridge: 0x8c2f1f, zinc: 0x8495a2, zincDk: 0x5f6f7c, shutter: 0x2f9488, door: 0x6a3f22,
  thatch: 0xcfa554, thatchDk: 0x9e7a36, bamboo: 0xd8b77c, concrete: 0xcfc9bc, concreteDk: 0xa9a294,
  car: 0xd63a32, glass: 0x22313d, tire: 0x1e1e1e, chrome: 0xd5d9de, crate: [0xd9a066, 0xbf7a46, 0x9c5434], crateDk: 0x6e4325,
  tank: 0x2f78c4, rope: 0xd8c9a0, hull: 0xc23b2b, hullBand: 0xf2f0e8, wire: 0x9aa0a6, sign: 0xf4d03f,
};
const M = (c: number | THREE.Material) => (typeof c === "number" ? mat(c) : c);

type Obj = THREE.Object3D;
const put = (g: Obj, geo: THREE.BufferGeometry, m: number | THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
  const o = new THREE.Mesh(geo, M(m));
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  g.add(o);
  return o;
};
/** A box standing on y0. */
const box = (g: Obj, w: number, h: number, d: number, m: number | THREE.Material, x: number, y0: number, z: number, ry = 0) => put(g, new THREE.BoxGeometry(w, h, d), m, x, y0 + h / 2, z, 0, ry);
const cyl = (g: Obj, rt: number, rb: number, h: number, seg: number, m: number | THREE.Material, x: number, y0: number, z: number) =>
  put(g, new THREE.CylinderGeometry(rt, rb, h, seg), m, x, y0 + h / 2, z);

/**
 * One face of a block, as a group whose local +z points out of the face and x runs along it (0 = middle).
 * side: 0 front (+z, toward the camera), 1 right, 2 back, 3 left.
 */
const face = (g: Obj, o: { x: number; z: number; w: number; d: number }, side: number) => {
  const f = new THREE.Group();
  const s = [
    [o.x, o.z + o.d / 2, 0],
    [o.x + o.w / 2, o.z, Math.PI / 2],
    [o.x, o.z - o.d / 2, Math.PI],
    [o.x - o.w / 2, o.z, -Math.PI / 2],
  ][side];
  f.position.set(s[0], 0, s[1]);
  f.rotation.y = s[2];
  g.add(f);
  return { f, len: side % 2 ? o.d : o.w };
};

/** A window on a face: frame, glowing pane with a cross bar, open shutters, a sill and a carved vent panel above. */
const windowOn = (f: Obj, x: number, y: number, w: number, h: number, shutters = true) => {
  box(f, w + 0.18, h + 0.18, 0.06, C.post, x, y - 0.09, 0.03);
  box(f, w, h, 0.08, glow, x, y, 0.04);
  box(f, 0.05, h, 0.1, C.post, x, y, 0.05);
  box(f, w, 0.05, 0.1, C.post, x, y + h / 2 - 0.025, 0.05);
  box(f, w + 0.36, 0.06, 0.16, C.trim, x, y - 0.15, 0.08);
  box(f, w + 0.1, 0.16, 0.05, C.trim, x, y + h + 0.14, 0.03);
  for (let i = -1; i <= 1; i++) box(f, 0.08, 0.08, 0.07, C.post, x + i * w * 0.3, y + h + 0.18, 0.03);
  if (shutters) for (const s of [-1, 1]) box(f, w / 2, h, 0.05, C.shutter, x + s * (w * 0.75 + 0.12), y, 0.04);
};

/** Plank walls from y0 to y1 with vertical battens, corner posts and trim belts. */
const walls = (g: Obj, o: Block, y0: number, y1: number, wall: number, batten: number, posts = C.post) => {
  const h = y1 - y0;
  box(g, o.w, h, o.d, wall, o.x, y0, o.z);
  for (let side = 0; side < 4; side++) {
    const { f, len } = face(g, o, side);
    for (let x = -len / 2 + 0.35; x < len / 2 - 0.2; x += 0.5) box(f, 0.05, h, 0.04, batten, x, y0, 0.02);
  }
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(g, 0.18, h + 0.02, 0.18, posts, o.x + (sx * o.w) / 2, y0, o.z + (sz * o.d) / 2);
  for (const y of [y0, y1 - 0.1]) box(g, o.w + 0.08, 0.1, o.d + 0.08, C.trim, o.x, y, o.z);
};

/** A flat roof you can stand on: slab, fascia boards, corrugation ridges, a ridge cap; optional carved crossed boards on the gable corners. */
const roofSlab = (g: Obj, o: Block, top: number, over: number, color: number, ridge: number, carved = false) => {
  const w = o.w + 2 * over;
  const d = o.d + 2 * over;
  box(g, w, 0.2, d, color, o.x, top - 0.2, o.z);
  box(g, w + 0.06, 0.14, d + 0.06, C.trim, o.x, top - 0.34, o.z);
  const alongX = o.w >= o.d;
  const n = Math.floor((alongX ? w : d) / 0.34);
  for (let i = 0; i <= n; i++) {
    const t = -(alongX ? w : d) / 2 + 0.17 + i * 0.34;
    if (alongX) box(g, 0.05, 0.03, d, ridge, o.x + t, top, o.z);
    else box(g, w, 0.03, 0.05, ridge, o.x, top, o.z + t);
  }
  if (alongX) box(g, w, 0.05, 0.16, ridge, o.x, top, o.z);
  else box(g, 0.16, 0.05, d, ridge, o.x, top, o.z);
  if (carved)
    for (const sx of [-1, 1]) {
      const x = o.x + (sx * w) / 2;
      for (const r of [-0.55, 0.55]) put(g, new THREE.BoxGeometry(0.07, 0.6, 0.07), C.trim, x, top + 0.18, o.z + d / 2 - 0.05, 0, 0, r);
    }
};

/** Stilts and a dark crawl space under a raised floor, like a rumah panggung. */
const stilts = (g: Obj, o: Block, h: number) => {
  box(g, o.w - 0.4, h, o.d - 0.4, C.dark, o.x, 0, o.z);
  for (const [px, pz, len, along] of [
    [o.x, o.z + o.d / 2 - 0.1, o.w, 1],
    [o.x, o.z - o.d / 2 + 0.1, o.w, 1],
    [o.x - o.w / 2 + 0.1, o.z, o.d, 0],
    [o.x + o.w / 2 - 0.1, o.z, o.d, 0],
  ])
    for (let t = -len / 2 + 0.1; t <= len / 2 - 0.1 + 1e-6; t += (len - 0.2) / Math.max(1, Math.round(len / 1.4)))
      box(g, 0.16, h, 0.16, C.post, along ? px + t : px, 0, along ? pz : pz + t);
};

const crateTint = (h: number) => C.crate[h > 3 ? 2 : h > 1.5 ? 1 : 0];
/** A wooden crate of any size: planks with edge battens, cross braces and a lighter top (so height reads). */
const crate = (g: Obj, o: { x: number; z: number; w: number; d: number; h: number }, tint: number) => {
  box(g, o.w - 0.06, o.h - 0.06, o.d - 0.06, tint, o.x, 0.02, o.z);
  const b = 0.11;
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(g, b, o.h, b, C.crateDk, o.x + (sx * (o.w - b)) / 2, 0, o.z + (sz * (o.d - b)) / 2);
  for (const y of [0, o.h - b]) {
    for (const sz of [-1, 1]) box(g, o.w, b, b, C.crateDk, o.x, y, o.z + (sz * (o.d - b)) / 2);
    for (const sx of [-1, 1]) box(g, b, b, o.d, C.crateDk, o.x + (sx * (o.w - b)) / 2, y, o.z);
  }
  for (let side = 0; side < 4; side++) {
    const { f, len } = face(g, o as Block, side);
    for (let y = 0.35; y < o.h - 0.2; y += 0.35) box(f, len - 0.2, 0.025, 0.03, C.crateDk, 0, y, 0.01);
    for (let y0 = 0; y0 + 0.4 < o.h; y0 += 2.5) {
      const hh = Math.min(2.5, o.h - y0);
      put(f, new THREE.BoxGeometry(0.09, Math.hypot(len - 0.2, hh - 0.2), 0.04), C.crateDk, 0, y0 + hh / 2, 0.02, 0, 0, Math.atan2(len - 0.2, hh - 0.2) * (side % 2 ? 1 : -1));
    }
  }
  box(g, o.w - 0.2, 0.04, o.d - 0.2, 0xf0c890, o.x, o.h - 0.03, o.z);
};

/** The big static set: ground, fence, buildings, scenery, the water village behind. Bridge decks are separate (they swing). */
export function kampong() {
  const g = new THREE.Group();
  const lamps: THREE.Vector3[] = [];
  const lamp = (x: number, y: number, z: number, out: THREE.Vector3) => {
    cyl(g, 0.09, 0.09, 0.2, 8, glow, x, y - 0.1, z);
    box(g, 0.22, 0.05, 0.22, C.post, x, y + 0.1, z);
    lamps.push(new THREE.Vector3(x, y, z).add(out));
  };

  for (const o of BLOCKS) {
    if (o.kind === "house") {
      stilts(g, o, 0.45);
      walls(g, o, 0.45, o.h - 0.2, C.wall, C.batten);
      const fr = face(g, o, 0).f;
      box(fr, 1.3, 1.4, 0.06, C.post, 0, 1, 0.03);
      box(fr, 1.0, 1.25, 0.08, C.door, 0, 1, 0.04);
      box(fr, 0.06, 0.06, 0.1, 0xe0c060, 0.35, 1.6, 0.08);
      for (const x of [-2.6, 2.6]) windowOn(fr, x, 1.25, 0.95, 0.75);
      for (const side of [1, 3]) windowOn(face(g, o, side).f, 0, 1.0, 1.0, 0.75);
      for (const x of [-2.2, 2.2]) windowOn(face(g, o, 2).f, x, 1.0, 0.9, 0.7);
      roofSlab(g, o, o.h, 0.45, C.roof, C.ridge, true);
      lamp(1.4, 2.0, o.z + o.d / 2 + 0.08, new THREE.Vector3(0, 0.3, 0.8));
      // potted plants against the walls, where nobody can stand anyway
      for (const [px, pz] of [[-3.7, o.z + o.d / 2 + 0.3], [o.x + o.w / 2 + 0.3, o.z + 1.5], [o.x - o.w / 2 - 0.3, o.z - 1.5]]) {
        cyl(g, 0.2, 0.15, 0.3, 8, 0xb5603a, px, 0, pz);
        put(g, new THREE.IcosahedronGeometry(0.28, 0), 0x3d9a4a, px, 0.48, pz);
        put(g, new THREE.IcosahedronGeometry(0.08, 0), 0xe8304f, px + 0.12, 0.65, pz + 0.1);
      }
    } else if (o.kind === "loft") {
      walls(g, o, 2.5, o.h - 0.2, C.wall, C.batten);
      windowOn(face(g, o, 0).f, 0, 2.85, 0.9, 0.6);
      for (const side of [1, 3]) windowOn(face(g, o, side).f, 0, 2.85, 0.6, 0.5, false);
      roofSlab(g, o, o.h, 0.35, C.roof2, C.ridge, true);
    } else if (o.kind === "porch") {
      stilts(g, o, 0.86);
      box(g, o.w, 0.14, o.d, C.wood, o.x, 0.86, o.z);
      for (let x = -o.w / 2 + 0.25; x < o.w / 2; x += 0.3) box(g, 0.02, 0.012, o.d, C.plank, o.x + x, 1, o.z);
      box(g, o.w + 0.1, 0.12, 0.08, C.trim, o.x, 0.82, o.z + o.d / 2 + 0.02);
      // tangga: the front steps down to the yard
      for (let i = 0; i < 3; i++) box(g, 1.6, 0.08, 0.32, C.wood, o.x, 0.25 + i * 0.25, o.z + o.d / 2 + 0.75 - i * 0.28);
      for (const sx of [-0.85, 0.85]) put(g, new THREE.BoxGeometry(0.08, 1.05, 0.08), C.post, o.x + sx, 0.5, o.z + o.d / 2 + 0.45, -0.75, 0, 0);
    } else if (o.kind === "garage") {
      box(g, o.w, o.h - 0.2, o.d, C.concrete, o.x, 0, o.z);
      for (let y = 0.5; y < o.h - 0.3; y += 0.5) box(g, o.w + 0.02, 0.03, o.d + 0.02, C.concreteDk, o.x, y, o.z);
      const fr = face(g, o, 0).f;
      box(fr, o.w - 1.0, 1.95, 0.05, C.dark, 0, 0, 0.02);
      box(fr, o.w - 1.0, 0.75, 0.07, C.zinc, 0, 1.2, 0.04);
      for (let y = 1.25; y < 1.95; y += 0.12) box(fr, o.w - 1.0, 0.025, 0.09, C.zincDk, 0, y, 0.04);
      box(fr, o.w - 0.8, 0.12, 0.12, C.concreteDk, 0, 1.95, 0.06);
      windowOn(face(g, o, 3).f, 0, 1.1, 0.8, 0.6, false);
      roofSlab(g, o, o.h, 0.4, C.zinc, C.zincDk);
      lamp(o.x + 2.6, 2.0, o.z + o.d / 2 + 0.08, new THREE.Vector3(0, 0.2, 0.8));
    } else if (o.kind === "car") {
      const { x, z, w, d } = o;
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) {
          put(g, new THREE.CylinderGeometry(0.33, 0.33, 0.26, 12), C.tire, x + sx * (w / 2 - 0.08), 0.33, z + sz * (d / 2 - 0.7), 0, 0, Math.PI / 2);
          put(g, new THREE.CylinderGeometry(0.16, 0.16, 0.28, 8), C.chrome, x + sx * (w / 2 - 0.07), 0.33, z + sz * (d / 2 - 0.7), 0, 0, Math.PI / 2);
        }
      box(g, w - 0.2, 0.16, d - 0.3, C.dark, x, 0.12, z);
      box(g, w, 0.42, d, C.car, x, 0.25, z);
      box(g, w + 0.02, 0.05, d + 0.02, 0xa82a24, x, 0.5, z);
      box(g, w - 0.08, 0.27, d - 0.1, C.glass, x, 0.67, z);
      for (const sx of [-1, 1]) for (const zz of [-d / 2 + 0.08, -0.2, d / 2 - 0.08]) box(g, 0.08, 0.27, 0.12, C.car, x + sx * (w / 2 - 0.04), 0.67, z + zz);
      box(g, w, 0.07, d, C.car, x, 0.93, z);
      for (const zz of [-0.6, 0.6]) box(g, w - 0.3, 0.05, 0.06, C.chrome, x, 1.0, z + zz);
      for (const sz of [-1, 1]) box(g, w + 0.06, 0.16, 0.12, C.chrome, x, 0.2, z + sz * (d / 2 + 0.03));
      for (const sx of [-0.75, 0.75]) {
        box(g, 0.42, 0.16, 0.05, glow, x + sx, 0.4, z + d / 2 + 0.01);
        box(g, 0.32, 0.12, 0.05, red, x + sx, 0.42, z - d / 2 - 0.01);
      }
      box(g, 0.7, 0.14, 0.05, C.dark, x, 0.4, z + d / 2 + 0.01);
      box(g, 0.5, 0.12, 0.04, 0xf5f5f0, x, 0.22, z + d / 2 + 0.1);
      for (const sx of [-1, 1]) box(g, 0.16, 0.1, 0.06, C.car, x + sx * (w / 2 + 0.08), 0.72, z + d / 2 - 0.25);
    } else if (o.kind === "balai") {
      stilts(g, o, 0.7);
      box(g, o.w, 0.1, o.d, C.wood, o.x, 0.7, o.z);
      box(g, o.w - 0.1, o.h - 0.35 - 0.8, o.d - 0.1, C.bamboo, o.x, 0.8, o.z);
      for (let side = 0; side < 4; side++) {
        const { f, len } = face(g, o, side);
        for (let y = 0.95; y < o.h - 0.4; y += 0.22) box(f, len - 0.1, 0.035, 0.05, 0xb8975e, 0, y, -0.03);
      }
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(g, 0.2, o.h - 0.3, 0.2, C.post, o.x + (sx * o.w) / 2, 0, o.z + (sz * o.d) / 2);
      const fr = face(g, o, 0).f;
      box(fr, o.w - 1.2, 0.85, 0.05, C.dark, 0, 1.05, 0.0);
      for (const x of [-0.6, 0.6]) box(fr, 0.4, 0.5, 0.07, glow, x, 1.2, 0.02);
      // attap thatch: a thick slab with a hanging fringe all round
      const over = 0.5;
      const w = o.w + 2 * over;
      const d = o.d + 2 * over;
      box(g, w, 0.3, d, C.thatch, o.x, o.h - 0.3, o.z);
      box(g, w - 0.5, 0.04, d - 0.5, C.thatchDk, o.x, o.h - 0.02, o.z);
      for (let side = 0; side < 4; side++) {
        const { f, len } = face(g, { x: o.x, z: o.z, w, d }, side);
        for (let t = -len / 2 + 0.09; t < len / 2; t += 0.18) box(f, 0.13, 0.22 + hash(t * 31 + side) * 0.1, 0.04, hash(t * 7 + side) > 0.5 ? C.thatch : C.thatchDk, t, o.h - 0.5, 0.02);
      }
      lamp(o.x, 1.9, o.z + o.d / 2 + 0.08, new THREE.Vector3(0, 0.3, 0.8));
    } else if (o.kind === "warung") {
      box(g, o.w, o.h - 0.15, o.d, C.wood, o.x, 0, o.z);
      for (let side = 0; side < 4; side++) {
        const { f, len } = face(g, o, side);
        for (let y = 0.12; y < o.h - 0.2; y += 0.14) box(f, len, 0.02, 0.03, C.plank, 0, y, 0.01);
      }
      const fr = face(g, o, 0).f;
      box(fr, o.w - 0.6, 0.45, 0.04, C.dark, 0, 0.2, 0.01);
      for (let i = 0; i < 9; i++) cyl(fr, 0.05, 0.05, 0.2, 6, [0xe74c3c, 0x2ecc71, 0xf1c40f, 0x3498db][i % 4], -1.7 + i * 0.42, 0.22, 0.06);
      box(fr, o.w - 0.4, 0.05, 0.2, C.post, 0, 0.18, 0.08);
      // KEDAI signboard over the counter
      const cv = document.createElement("canvas");
      cv.width = 256;
      cv.height = 64;
      const cx = cv.getContext("2d")!;
      cx.fillStyle = "#f4d03f";
      cx.fillRect(0, 0, 256, 64);
      cx.fillStyle = "#7a2e14";
      cx.font = "bold 40px sans-serif";
      cx.textAlign = "center";
      cx.fillText("KEDAI", 128, 46);
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      put(fr, new THREE.BoxGeometry(2, 0.24, 0.05), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }), 0, 0.73, 0.05);
      for (let i = 0; i < 8; i++) put(g, new THREE.BoxGeometry(o.w / 8, 0.04, 0.6), i % 2 ? 0xffffff : 0xd8342c, o.x - o.w / 2 + (i + 0.5) * (o.w / 8), 0.9, o.z + o.d / 2 + 0.25, 0.35);
      roofSlab(g, o, o.h, 0.15, C.zinc, C.zincDk);
    } else if (o.kind === "dapur") {
      stilts(g, o, 0.3);
      walls(g, o, 0.3, o.h - 0.15, C.wood, C.plank);
      windowOn(face(g, o, 2).f, 0, 0.4, 0.6, 0.35, false);
      roofSlab(g, o, o.h, 0.25, C.zinc, C.zincDk);
      for (let i = 0; i < 6; i++) put(g, new THREE.CylinderGeometry(0.08, 0.08, 0.7, 6), 0x8a5a33, o.x + o.w / 2 + 0.25, 0.08 + (i % 3) * 0.15, o.z - 0.4 + Math.floor(i / 3) * 0.17 + (i % 3) * 0.05, Math.PI / 2, 0, 0);
    } else if (o.kind === "tank") {
      box(g, o.w - 0.3, 3.0, o.d - 0.3, C.concrete, o.x, 0, o.z);
      for (let y = 0.6; y < 3; y += 0.6) box(g, o.w - 0.28, 0.04, o.d - 0.28, C.concreteDk, o.x, y, o.z);
      const fr = face(g, o, 0).f;
      for (const sx of [-0.25, 0.25]) box(fr, 0.06, 3.0, 0.06, C.zincDk, sx, 0, -0.1);
      for (let y = 0.3; y < 3; y += 0.35) box(fr, 0.5, 0.04, 0.05, C.zincDk, 0, y, -0.1);
      cyl(g, o.w / 2, o.w / 2, 0.95, 14, mat(C.tank, 0.4, 0.1), o.x, 3.0, o.z);
      for (const y of [3.25, 3.7]) put(g, new THREE.TorusGeometry(o.w / 2 + 0.01, 0.03, 4, 14), 0x245e9a, o.x, y, o.z, Math.PI / 2);
      cyl(g, o.w / 2 - 0.05, o.w / 2, 0.05, 14, 0x245e9a, o.x, 3.95, o.z);
    } else if (o.kind === "coop") {
      box(g, o.w, o.h - 0.12, o.d, C.dark, o.x, 0, o.z);
      walls(g, o, 0, 0.35, C.wood, C.plank);
      const fr = face(g, o, 3).f;
      for (let t = -o.d / 2 + 0.15; t < o.d / 2; t += 0.18) box(fr, 0.015, 0.55, 0.02, C.wire, t, 0.35, 0.02);
      for (let y = 0.45; y < 0.9; y += 0.15) box(fr, o.d, 0.015, 0.02, C.wire, 0, y, 0.02);
      roofSlab(g, o, o.h, 0.2, C.zinc, C.zincDk);
      for (let i = 0; i < 10; i++) box(g, 0.25, 0.02, 0.04, 0xe6c66a, o.x - o.w / 2 - 0.4 - hash(i) * 0.6, 0.01, o.z - 1 + hash(i + 5) * 2, hash(i + 9) * 3);
    } else if (o.kind === "boat") {
      // an upturned perahu on two trestles
      for (const sz of [-1, 1])
        for (const sx of [-1, 1]) put(g, new THREE.BoxGeometry(0.08, 0.55, 0.08), C.post, o.x + sx * 0.5, 0.25, o.z + sz * o.d * 0.28, 0, 0, sx * 0.35);
      const hull = put(g, new THREE.SphereGeometry(1, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2), C.hull, o.x, 0.48, o.z);
      hull.scale.set(o.w / 2, 0.52, o.d / 2);
      const band = put(g, new THREE.CylinderGeometry(1, 1, 0.1, 12), C.hullBand, o.x, 0.5, o.z);
      band.scale.set(o.w / 2 + 0.02, 1, o.d / 2 + 0.02);
      box(g, 0.08, 0.06, o.d * 0.9, C.post, o.x, 0.98, o.z);
    } else if (o.kind === "crate") crate(g, o, crateTint(o.h));
  }

  // bridge posts and tie ropes (the decks themselves swing, see `decks`)
  for (const b of BRIDGES)
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const x = b.x + sx * (b.len / 2 + 0.15);
        const z = b.z + sz * (b.w / 2 + 0.12);
        box(g, 0.12, 0.6, 0.12, C.post, x, b.h, z);
        put(g, new THREE.SphereGeometry(0.08, 6, 4), C.post, x, b.h + 0.62, z);
      }

  // the ground: a meadow, the yard (grass with sandy paths), and a sandy bank down to the river behind
  const yard = new THREE.PlaneGeometry(HALF_W * 2 + 1.4, HALF_D * 2 + 1.4, (HALF_W * 2 + 1.4) / 0.8, (HALF_D * 2 + 1.4) / 0.8).toNonIndexed();
  yard.rotateX(-Math.PI / 2);
  const paths: [number, number, number, number][] = [
    [0, HALF_D + 1, 0, 2.6],
    [0, 8, -11, 1.2],
    [0, 8, 12, 4.4],
    [-4, 1.6, 4, 1.6],
  ];
  const segDist = (x: number, z: number, [ax, az, bx, bz]: [number, number, number, number]) => {
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
    return Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az));
  };
  paint(yard, (x, z, i) => {
    const p = Math.min(...paths.map((s) => segDist(x, z, s))) + (hash(i * 3.1) - 0.5) * 0.4;
    const shade = 0.9 + hash(i) * 0.2;
    return p < 1.0 ? [0.85 * shade, 0.73 * shade, 0.5 * shade] : p < 1.25 ? [0.6 * shade, 0.68 * shade, 0.36 * shade] : [0.36 * shade, 0.66 * shade, 0.28 * shade];
  });
  put(g, yard, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }), 0, 0, 0);
  const meadow = new THREE.PlaneGeometry(240, 120, 60, 30);
  meadow.rotateX(-Math.PI / 2);
  meadow.translate(0, 0, 60 - HALF_D - 6);
  const mp = meadow.attributes.position;
  for (let i = 0; i < mp.count; i++) {
    const z = mp.getZ(i);
    mp.setY(i, z < -HALF_D - 4 ? -1.2 : (hash(i + 1) - 0.5) * 0.5 - 0.12);
  }
  const mead = meadow.toNonIndexed();
  paint(mead, (_x, z, i) => {
    const s = 0.85 + hash(i) * 0.25;
    return z < -HALF_D - 3.5 ? [0.82 * s, 0.72 * s, 0.5 * s] : [0.3 * s, 0.56 * s, 0.24 * s];
  });
  put(g, mead, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }), 0, 0, 0);

  // fence round the yard (low at the front, so it never hides a player), with a gate and two lamp posts
  const fx = HALF_W + 0.45;
  const fz = HALF_D + 0.45;
  const fenceRun = (ax: number, az: number, bx: number, bz: number, h: number) => {
    const len = Math.hypot(bx - ax, bz - az);
    const ry = Math.atan2(bx - ax, bz - az);
    const n = Math.ceil(len / 1.5);
    for (let i = 0; i <= n; i++) {
      const x = ax + ((bx - ax) * i) / n;
      const z = az + ((bz - az) * i) / n;
      box(g, 0.12, h, 0.12, C.post, x, 0, z);
      put(g, new THREE.ConeGeometry(0.1, 0.16, 4), C.post, x, h + 0.08, z, 0, Math.PI / 4);
    }
    for (const y of [h * 0.35, h * 0.8]) box(g, 0.05, 0.08, len, C.wood, (ax + bx) / 2, y, (az + bz) / 2, ry);
  };
  fenceRun(-fx, -fz, fx, -fz, 1.0);
  fenceRun(-fx, -fz, -fx, fz, 0.8);
  fenceRun(fx, -fz, fx, fz, 0.8);
  fenceRun(-fx, fz, -1.8, fz, 0.55);
  fenceRun(1.8, fz, fx, fz, 0.55);
  for (const sx of [-1, 1]) {
    const x = sx * 2.3;
    cyl(g, 0.07, 0.09, 2.6, 6, 0x2b2b30, x, 0, fz + 0.5);
    box(g, 0.5, 0.05, 0.06, 0x2b2b30, x - sx * 0.2, 2.55, fz + 0.5);
    lamp(x - sx * 0.4, 2.45, fz + 0.5, new THREE.Vector3(0, 0, -0.4));
  }

  // Kampong Ayer: the water village on stilts across the river behind the yard, and a golden mosque dome beyond
  for (let i = 0; i < 16; i++) {
    const x = -42 + i * 5.6 + hash(i) * 2;
    const z = -HALF_D - 13 - hash(i + 3) * 9;
    const w = 3 + hash(i + 7) * 2;
    const d = 2.6 + hash(i + 11) * 1.4;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.14, 1.6, 0.14, C.post, x + (sx * w) / 2.3, -1.4, z + (sz * d) / 2.3);
    box(g, w + 0.6, 0.12, d + 0.6, C.wood, x, 0.2, z);
    box(g, w, 1.7, d, [C.wall, 0x7fb8c8, 0xf0e0c0, 0xd9a38a][i % 4], x, 0.32, z);
    const roof = put(g, new THREE.ConeGeometry(Math.hypot(w, d) / 2 + 0.4, 1.4, 4), [C.roof, 0x4c7fa8, C.roof2][i % 3], x, 2.72, z, 0, Math.PI / 4);
    roof.scale.set(1, 1, d / w);
    windowOn(face(g, { x, z, w, d }, 0).f, 0, 0.8, 0.6, 0.5, false);
    if (i < 15) box(g, 5.6, 0.08, 0.8, C.plank, x + 2.8, 0.15, z + d / 2 + 0.6);
  }
  const mz = -HALF_D - 40;
  box(g, 16, 5, 10, 0xf4f0e6, 0, -1, mz);
  cyl(g, 4.2, 4.2, 1.2, 16, 0xf4f0e6, 0, 4, mz);
  put(g, new THREE.SphereGeometry(4, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xe8b923, 0.25, 0.9), 0, 5.2, mz);
  cyl(g, 0.15, 0.3, 1.6, 6, mat(0xe8b923, 0.25, 0.9), 0, 9, mz);
  for (const sx of [-1, 1]) {
    cyl(g, 0.9, 1.1, 14, 8, 0xf4f0e6, sx * 11, -1, mz + 2);
    put(g, new THREE.SphereGeometry(1.1, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xe8b923, 0.25, 0.9), sx * 11, 13, mz + 2);
  }

  return { group: bake(g), lamps };
}

/** Colour every triangle of a non-indexed geometry by a function of its centre. */
function paint(geo: THREE.BufferGeometry, f: (x: number, z: number, i: number) => number[]) {
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 3) {
    const x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const z = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    const [r, g, b] = f(x, z, i);
    c.setRGB(r, g, b, THREE.SRGBColorSpace); // the functions speak sRGB, like every hex colour here
    for (let k = 0; k < 3; k++) col.set([c.r, c.g, c.b], (i + k) * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
}

/** Merge every mesh under `src` into one mesh per material (world transforms applied). */
export function bake(src: THREE.Object3D) {
  src.updateMatrixWorld(true);
  const by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  src.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    let geo = (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(o.matrixWorld);
    if (geo.index) geo = geo.toNonIndexed();
    for (const k of Object.keys(geo.attributes)) if (k !== "position" && k !== "normal" && k !== "color") geo.deleteAttribute(k);
    const m = o.material as THREE.Material;
    by.set(m, [...(by.get(m) ?? []), geo]);
    o.geometry.dispose();
  });
  const out = new THREE.Group();
  for (const [m, list] of by) {
    const mesh = new THREE.Mesh(mergeGeometries(list), m);
    mesh.castShadow = mesh.receiveShadow = true;
    out.add(mesh);
  }
  return out;
}

/** Swinging rope bridge decks: loose planks (no handrails) on two ropes. Each group rolls about its own length. */
export function decks(): THREE.Group[] {
  return BRIDGES.map((b: Bridge, bi) => {
    const deck = new THREE.Group();
    deck.position.set(b.x, b.h, b.z);
    const n = Math.round(b.len / 0.4);
    for (let k = 0; k < n; k++) {
      const p = put(deck, new THREE.BoxGeometry((b.len / n) * 0.8, 0.09, b.w * (0.92 + hash(k + bi * 20) * 0.08)), hash(k * 3 + bi) > 0.5 ? C.plank : C.wood, -b.len / 2 + (k + 0.5) * (b.len / n), -0.045, (hash(k + 9) - 0.5) * 0.06);
      p.rotation.y = (hash(k + 30) - 0.5) * 0.08;
      p.castShadow = p.receiveShadow = true;
    }
    for (const sz of [-1, 1]) put(deck, new THREE.BoxGeometry(b.len + 0.3, 0.05, 0.05), C.rope, 0, -0.12, sz * (b.w / 2 - 0.08)).castShadow = true;
    return deck;
  });
}

// --- instanced scenery: one vertex-coloured geometry each, scattered with stable hashes ---
const tint = (geo: THREE.BufferGeometry, hex: number) => {
  let g = geo.index ? geo.toNonIndexed() : geo;
  g = g.clone();
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
  const c = new THREE.Color(hex);
  const arr = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < arr.length; i += 3) arr.set([c.r, c.g, c.b], i);
  g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  return g;
};
const palmGeo = () => {
  const parts: THREE.BufferGeometry[] = [];
  let x = 0;
  let y = 0;
  let a = 0;
  for (let i = 0; i < 7; i++) {
    a += 0.05;
    const s = new THREE.CylinderGeometry(0.15 - i * 0.008, 0.19 - i * 0.008, 0.62, 6);
    s.rotateZ(-a);
    s.translate(x + Math.sin(a) * 0.31, y + Math.cos(a) * 0.31, 0);
    parts.push(tint(s, i % 2 ? 0x8a6a4a : 0x6f523a));
    x += Math.sin(a) * 0.6;
    y += Math.cos(a) * 0.6;
  }
  for (let k = 0; k < 9; k++) {
    const f = new THREE.ConeGeometry(0.32, 2.4, 3);
    f.scale(1, 1, 0.25);
    f.translate(0, 1.2, 0);
    f.rotateZ(-1.75 - hash(k) * 0.4);
    f.rotateY((k / 9) * Math.PI * 2 + hash(k + 4) * 0.3);
    f.translate(x, y, 0);
    parts.push(tint(f, [0x3f9a3a, 0x4fb04a, 0x37863a][k % 3]));
  }
  for (let k = 0; k < 4; k++) {
    const c = new THREE.IcosahedronGeometry(0.13, 0);
    c.translate(x + Math.cos(k * 1.6) * 0.16, y - 0.15, Math.sin(k * 1.6) * 0.16);
    parts.push(tint(c, k % 2 ? 0x6b8f2a : 0x7a5a2a));
  }
  return mergeGeometries(parts);
};
const bananaGeo = () => {
  const parts = [tint(new THREE.CylinderGeometry(0.1, 0.15, 1.3, 6).translate(0, 0.65, 0), 0x7c8f3a)];
  for (let k = 0; k < 7; k++) {
    const l = new THREE.BoxGeometry(0.45, 0.02, 1.5);
    l.translate(0, 0, 0.75);
    l.rotateX(-0.5 - hash(k) * 0.4);
    l.rotateY((k / 7) * Math.PI * 2);
    l.translate(0, 1.3, 0);
    parts.push(tint(l, k % 2 ? 0x6fcf4a : 0x58b83f));
  }
  return mergeGeometries(parts);
};
const bushGeo = () =>
  mergeGeometries([
    ...[0, 1, 2].map((k) => tint(new THREE.IcosahedronGeometry(0.5 - k * 0.08, 0).translate(Math.cos(k * 2.1) * 0.35, 0.35 + k * 0.1, Math.sin(k * 2.1) * 0.35), k ? 0x3d8f3f : 0x2f7a35)),
    ...[0, 1, 2, 3, 4].map((k) => tint(new THREE.IcosahedronGeometry(0.09, 0).translate(Math.cos(k * 1.3) * 0.45, 0.55 + hash(k) * 0.3, Math.sin(k * 1.3) * 0.45), k % 2 ? 0xe0338f : 0xf06aa8)),
  ]);
const tuftGeo = () =>
  mergeGeometries([0, 1, 2, 3].map((k) => tint(new THREE.ConeGeometry(0.04, 0.32, 3).translate(0, 0.16, 0).rotateZ((k - 1.5) * 0.3).rotateY(k * 1.7), k % 2 ? 0x5fae3f : 0x4a9a34)));
const flowerGeo = () => mergeGeometries([tint(new THREE.ConeGeometry(0.015, 0.25, 3).translate(0, 0.12, 0), 0x3f8a30), tint(new THREE.IcosahedronGeometry(0.07, 0).translate(0, 0.27, 0), 0xe8304f)]);
const rockGeo = () => tint(new THREE.DodecahedronGeometry(0.45, 0), 0x8a8f98);

export function scenery() {
  const vc = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
  const group = new THREE.Group();
  const o3 = new THREE.Object3D();
  const scatter = (geo: THREE.BufferGeometry, spots: [number, number, number, number][], shadow = true) => {
    const m = new THREE.InstancedMesh(geo, vc, spots.length);
    spots.forEach(([x, z, s, r], i) => {
      o3.position.set(x, 0, z);
      o3.rotation.set(0, r, 0);
      o3.scale.setScalar(s);
      o3.updateMatrix();
      m.setMatrixAt(i, o3.matrix);
    });
    m.castShadow = shadow;
    m.receiveShadow = true;
    group.add(m);
  };
  const blocked = (x: number, z: number, m: number) => BLOCKS.some((o) => gapTo(o, x, z) < m) || Math.abs(x) < 2 && z > 1;
  // palms behind and beside the yard (none in front: they would hide the field)
  const palms: [number, number, number, number][] = [];
  for (let i = 0; i < 34; i++) {
    const back = i < 20;
    const x = back ? -HALF_W - 4 + (i / 19) * (HALF_W * 2 + 8) + (hash(i) - 0.5) * 2 : (i % 2 ? 1 : -1) * (HALF_W + 1.6 + hash(i + 5) * 3);
    const z = back ? -HALF_D - 1.6 - hash(i + 2) * 2.2 : -HALF_D + ((i - 20) / 14) * (HALF_D * 2) + hash(i + 7);
    palms.push([x, z, 0.85 + hash(i + 9) * 0.45, hash(i + 3) * 6.28]);
  }
  scatter(palmGeo(), palms);
  const bananas: [number, number, number, number][] = [];
  for (let i = 0; i < 14; i++) bananas.push([(i % 2 ? 1 : -1) * (HALF_W + 1.2 + hash(i + 40) * 2.5), -HALF_D + hash(i + 41) * HALF_D * 2, 0.8 + hash(i) * 0.4, hash(i + 42) * 6]);
  scatter(bananaGeo(), bananas);
  const bushes: [number, number, number, number][] = [];
  for (let i = 0; i < 30; i++) {
    const t = hash(i + 60);
    const side = i % 3;
    bushes.push(side === 0 ? [-HALF_W - 1 + t * (HALF_W * 2 + 2), HALF_D + 1.3 + hash(i) * 1.2, 0.7 + hash(i + 1) * 0.6, t * 6] : [(side === 1 ? -1 : 1) * (HALF_W + 0.9 + hash(i) * 0.6), -HALF_D + t * HALF_D * 2, 0.7 + hash(i + 2) * 0.5, t * 9]);
  }
  scatter(bushGeo(), bushes.filter(([x]) => Math.abs(x) > 3));
  const tufts: [number, number, number, number][] = [];
  const flowers: [number, number, number, number][] = [];
  for (let i = 0; i < 700 && tufts.length < 360; i++) {
    const x = (hash(i + 100) * 2 - 1) * (HALF_W - 0.3);
    const z = (hash(i + 200) * 2 - 1) * (HALF_D - 0.3);
    if (blocked(x, z, 0.4)) continue;
    (i % 6 ? tufts : flowers).push([x, z, 0.8 + hash(i + 300) * 0.6, hash(i + 400) * 6]);
  }
  scatter(tuftGeo(), tufts, false);
  scatter(flowerGeo(), flowers, false);
  const rocks: [number, number, number, number][] = [];
  for (let i = 0; i < 16; i++) rocks.push([(i % 2 ? 1 : -1) * (HALF_W + 1 + hash(i + 500) * 4), -HALF_D + hash(i + 501) * HALF_D * 2, 0.5 + hash(i + 502) * 0.8, hash(i) * 6]);
  scatter(rockGeo(), rocks);
  return group;
}

/** The river behind the yard: shiny water that catches the sky. */
export function river() {
  const w = new THREE.Mesh(new THREE.PlaneGeometry(260, 90, 1, 1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2a6f80, roughness: 0.12, metalness: 0.2 }));
  w.position.set(0, -0.55, -HALF_D - 50);
  w.receiveShadow = true;
  return w;
}

// --- players: a kampong kid in a songkok, with swinging arms and legs ---
export interface Kid {
  root: THREE.Group;
  body: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
}
const SKINS = [0xe0ac69, 0xc68642, 0x9a6232, 0xf1c27d];
export function kid(shirtColor: THREE.ColorRepresentation, n: number, accent: number): Kid {
  const shirt = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.7, flatShading: true });
  const skin = mat(SKINS[n % SKINS.length], 0.6);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const limb = (x: number, y: number) => {
    const p = new THREE.Group();
    p.position.set(x, y, 0);
    body.add(p);
    return p;
  };
  const legL = limb(-0.13, 0.5);
  const legR = limb(0.13, 0.5);
  for (const leg of [legL, legR]) {
    put(leg, new THREE.CylinderGeometry(0.12, 0.11, 0.22, 7), 0x2d3f6e, 0, -0.08, 0);
    put(leg, new THREE.CylinderGeometry(0.065, 0.06, 0.24, 6), skin, 0, -0.3, 0);
    put(leg, new THREE.BoxGeometry(0.15, 0.09, 0.25), 0x2a2a2a, 0, -0.455, 0.04);
  }
  put(body, new THREE.CylinderGeometry(0.26, 0.31, 0.52, 8), shirt, 0, 0.76, 0);
  put(body, new THREE.BoxGeometry(0.16, 0.14, 0.04), accent, 0, 0.82, 0.29);
  put(body, new THREE.CylinderGeometry(0.1, 0.12, 0.1, 6), skin, 0, 1.05, 0);
  const armL = limb(-0.33, 0.96);
  const armR = limb(0.33, 0.96);
  for (const arm of [armL, armR]) {
    put(arm, new THREE.CylinderGeometry(0.085, 0.085, 0.2, 6), shirt, 0, -0.07, 0);
    put(arm, new THREE.CylinderGeometry(0.06, 0.055, 0.26, 6), skin, 0, -0.29, 0);
    put(arm, new THREE.IcosahedronGeometry(0.085, 0), skin, 0, -0.45, 0);
  }
  put(body, new THREE.IcosahedronGeometry(0.34, 1), skin, 0, 1.34, 0);
  for (const sx of [-1, 1]) {
    put(body, new THREE.IcosahedronGeometry(0.08, 0), skin, sx * 0.33, 1.33, 0);
    put(body, new THREE.SphereGeometry(0.075, 8, 6), 0xffffff, sx * 0.12, 1.37, 0.27).scale.set(1, 1.2, 0.6);
    put(body, new THREE.SphereGeometry(0.042, 6, 4), 0x161616, sx * 0.12, 1.36, 0.31);
  }
  put(body, new THREE.BoxGeometry(0.12, 0.03, 0.03), 0x7a2a22, 0, 1.2, 0.31);
  put(body, new THREE.CylinderGeometry(0.27, 0.3, 0.19, 10), 0x15151a, 0, 1.64, -0.01, -0.08);
  put(body, new THREE.CylinderGeometry(0.302, 0.302, 0.04, 10), accent, 0, 1.56, -0.01, -0.08);
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
  });
  return { root, body, armL, armR, legL, legR };
}

// --- coins: a rimmed disc with a raised centre, metallic, standing upright ---
let coinGeo: THREE.BufferGeometry | undefined;
export const coin = (m: THREE.Material) => {
  coinGeo ??= mergeGeometries(
    [
      new THREE.CylinderGeometry(0.38, 0.38, 0.08, 18).rotateX(Math.PI / 2),
      new THREE.TorusGeometry(0.37, 0.05, 5, 18),
      new THREE.CylinderGeometry(0.17, 0.17, 0.13, 6).rotateX(Math.PI / 2),
    ].map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      n.deleteAttribute("uv");
      return n;
    }),
  );
  const o = new THREE.Mesh(coinGeo, m);
  o.castShadow = true;
  return o;
};

// --- props: things you can shove around ---
export function prop(kind: string): THREE.Group {
  const g = new THREE.Group();
  if (kind === "ball") {
    // sepak takraw: woven rattan, light and dark strands
    const geo = new THREE.IcosahedronGeometry(0.3, 1).toNonIndexed();
    paint(geo, (_x, _z, i) => (Math.floor(i / 3) % 3 ? [0.85, 0.62, 0.3] : [0.5, 0.32, 0.14]));
    put(g, geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, flatShading: true }), 0, 0.3, 0);
  } else if (kind === "barrel") {
    cyl(g, 0.4, 0.4, 0.95, 12, mat(0x2f6fb5, 0.5, 0.2), 0, 0, 0);
    for (const y of [0.25, 0.7]) put(g, new THREE.TorusGeometry(0.405, 0.03, 4, 12), 0x245a95, 0, y, 0, Math.PI / 2);
    cyl(g, 0.37, 0.37, 0.03, 12, 0x245a95, 0, 0.95, 0);
    cyl(g, 0.06, 0.06, 0.05, 6, 0xdddddd, 0.2, 0.97, 0.1);
  } else if (kind === "box") crate(g, { x: 0, z: 0, w: 0.8, d: 0.8, h: 0.7 }, 0xd9a066);
  else {
    // ayam kampung
    put(g, new THREE.IcosahedronGeometry(0.22, 0), 0xf3efe6, 0, 0.32, 0).scale.set(0.9, 0.85, 1.2);
    put(g, new THREE.IcosahedronGeometry(0.12, 0), 0xf3efe6, 0, 0.55, 0.17);
    put(g, new THREE.ConeGeometry(0.04, 0.1, 4), 0xf2b134, 0, 0.53, 0.3, Math.PI / 2);
    put(g, new THREE.BoxGeometry(0.03, 0.09, 0.1), 0xd8262c, 0, 0.67, 0.16);
    put(g, new THREE.ConeGeometry(0.12, 0.22, 4), 0x8a4a22, 0, 0.42, -0.24, -2.3);
    for (const sx of [-1, 1]) put(g, new THREE.CylinderGeometry(0.015, 0.015, 0.16, 4), 0xf2b134, sx * 0.07, 0.09, 0);
  }
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
  });
  return g;
}
