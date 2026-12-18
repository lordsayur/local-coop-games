// Coin Clash art. The kampong itself (buildings, boats, plants) is Blender models loaded from public/models (see tools/blender);
// the ground, the water, the fence and the scatter, plus the kids, coins and shovable props, are built here. Nothing here knows the rules.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { pastel } from "../kit";
import { BLOCKS, type Block, gapTo, HALF_D, HALF_W } from "./coin-clash-map";

export const hash = (n: number) => (((Math.sin(n * 127.1) * 43758.5453) % 1) + 1) % 1; // stable "random": scenery must not change between mounts

const cache = new Map<string, THREE.MeshStandardMaterial>();
/** One shared flat-shaded material per colour and finish, in the kit's pastel palette (`keep`: the colour as given, for skin and eyes). */
export const mat = (color: number, rough = 0.85, metal = 0, keep = false) => {
  const k = `${color}/${rough}/${metal}/${keep}`;
  let m = cache.get(k);
  if (!m) cache.set(k, (m = new THREE.MeshStandardMaterial({ color: keep ? color : pastel(color), roughness: rough, metalness: metal, flatShading: true })));
  return m;
};
/** Window panes, bulbs, headlights: their glow is turned up at night (and blooms). */
export const glow = new THREE.MeshStandardMaterial({ color: pastel(0xffe2a0), emissive: 0xffc06a, emissiveIntensity: 0.4, roughness: 0.5, flatShading: true });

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

/** Colour every triangle of a non-indexed geometry by a function of its centre. */
function paint(geo: THREE.BufferGeometry, f: (x: number, z: number, i: number) => number[]) {
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 3) {
    const x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const z = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    const [r, g, b] = f(x, z, i);
    c.copy(pastel(c.setRGB(r, g, b, THREE.SRGBColorSpace))); // the functions speak sRGB, like every hex colour here
    for (let k = 0; k < 3; k++) col.set([c.r, c.g, c.b], (i + k) * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
}

const tint = (geo: THREE.BufferGeometry, hex: number) => {
  let g = geo.index ? geo.toNonIndexed() : geo;
  g = g.clone();
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
  const c = pastel(hex);
  const arr = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < arr.length; i += 3) arr.set([c.r, c.g, c.b], i);
  g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  return g;
};
const tuftGeo = () =>
  mergeGeometries([0, 1, 2, 3].map((k) => tint(new THREE.ConeGeometry(0.04, 0.32, 3).translate(0, 0.16, 0).rotateZ((k - 1.5) * 0.3).rotateY(k * 1.7), k % 2 ? 0x5fae3f : 0x4a9a34)));
const flowerGeo = () => mergeGeometries([tint(new THREE.ConeGeometry(0.015, 0.25, 3).translate(0, 0.12, 0), 0x3f8a30), tint(new THREE.IcosahedronGeometry(0.07, 0).translate(0, 0.27, 0), 0xe8304f)]);
const rockGeo = () => tint(new THREE.DodecahedronGeometry(0.45, 0), 0x8a8f98);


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
  // skin tones, eyes, mouth and songkok keep their real colours: pastel would wash them out
  const skin = mat(SKINS[n % SKINS.length], 0.6, 0, true);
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
    put(body, new THREE.SphereGeometry(0.075, 8, 6), mat(0xffffff, 0.85, 0, true), sx * 0.12, 1.37, 0.27).scale.set(1, 1.2, 0.6);
    put(body, new THREE.SphereGeometry(0.042, 6, 4), mat(0x161616, 0.85, 0, true), sx * 0.12, 1.36, 0.31);
  }
  put(body, new THREE.BoxGeometry(0.12, 0.03, 0.03), mat(0x7a2a22, 0.85, 0, true), 0, 1.2, 0.31);
  put(body, new THREE.CylinderGeometry(0.27, 0.3, 0.19, 10), mat(0x15151a, 0.85, 0, true), 0, 1.64, -0.01, -0.08);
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

// ============================================================ the world ============================================================
// Buildings, boats, props and plants are Blender models (tools/blender, exported to public/models/*.glb): smooth-shaded low poly, one
// shared vertical gradient palette (the "atlas"), glowing windows and lamps in a separate "glow" material that the host lights up at night.
// The ground, the shore water, the fence and the scatter of plants are built here.
const NAMES = ["rumah", "bangsal", "pondok", "tower", "truck", "perahu", "crate", "titi", "bakul", "tempayan", "palm", "banana", "fern", "bush", "fencepost", "fencerail", "lamppost", "kayer_cream", "kayer_mint", "kayer_sky", "kayer_coral", "kayer_ochre"] as const;
type ModelName = (typeof NAMES)[number];
type Models = Record<ModelName, THREE.Object3D>;
const FOLIAGE = new Set<string>(["palm", "banana", "fern", "bush"]);
const atlas = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
const atlasDS = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, side: THREE.DoubleSide }); // leaves are single sheets
let loading: Promise<Models> | undefined;
/** Loads every model once (cached). The atlas texture is shared: its bands are 8 px tall, so no mipmaps (they would bleed colours). */
const models = () =>
  (loading ??= (async () => {
    const loader = new GLTFLoader();
    const out = {} as Models;
    await Promise.all(NAMES.map(async (n) => void (out[n] = (await loader.loadAsync(`${import.meta.env.BASE_URL}models/${n}.glb`)).scene)));
    let map: THREE.Texture | undefined;
    out.rumah.traverse((o) => {
      const m = o instanceof THREE.Mesh && (o.material as THREE.MeshStandardMaterial);
      if (m && m.map && !map) map = m.map;
    });
    if (!map) throw new Error("model atlas missing");
    // the kit's palette for every model: recolour the shared atlas once, pixel by pixel
    const img = map.image as HTMLImageElement | ImageBitmap;
    const cv = document.createElement("canvas");
    cv.width = img.width;
    cv.height = img.height;
    const g = cv.getContext("2d")!;
    g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, cv.width, cv.height);
    const k = new THREE.Color();
    const rgb = { r: 0, g: 0, b: 0 };
    for (let i = 0; i < px.data.length; i += 4) {
      pastel(k.setRGB(px.data[i] / 255, px.data[i + 1] / 255, px.data[i + 2] / 255, THREE.SRGBColorSpace)).getRGB(rgb, THREE.SRGBColorSpace);
      px.data.set([rgb.r * 255, rgb.g * 255, rgb.b * 255], i);
    }
    g.putImageData(px, 0, 0);
    map.image = cv;
    map.minFilter = THREE.LinearFilter;
    map.generateMipmaps = false;
    map.needsUpdate = true;
    atlas.map = atlasDS.map = map;
    for (const n of NAMES)
      out[n].traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.material = (o.material as THREE.Material).name === "glow" ? glow : FOLIAGE.has(n) ? atlasDS : atlas;
        o.castShadow = o.receiveShadow = true;
      });
    return out;
  })());

const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
const sm = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const WATER_Y = -0.5;
/** The shore line (z) at x: the sand slopes into the water here, a little wavy. Same formula in the water shader. */
const SHORE = (x: number) => -16 + 0.5 * Math.sin(x * 0.21 + 1) + 0.25 * Math.sin(x * 0.67);
const rimAt = (x: number, z: number) => Math.max(sm(HALF_W + 1.5, HALF_W + 6, Math.abs(x)), sm(HALF_D + 1.5, HALF_D + 6, z));
/** Height of the ground: flat in the yard, soft hills round it, a gentle beach down into the water at the back. */
export const groundY = (x: number, z: number) => {
  const d = SHORE(x) - z;
  const hills = (Math.sin(x * 0.11) + Math.sin(z * 0.13 + 1) + 0.5 * Math.sin((x + z) * 0.23)) * 0.16;
  const beach = d < 0 ? -0.5 * sm(-2.6, 0, d) : -0.5 - 1.4 * sm(0, 16, d);
  return hills * rimAt(x, z) * (1 - sm(-5, -2.6, d)) + beach;
};

// curved sandy paths (worn dirt), as control points; `k` is how sandy, `stones` lays stepping stones along it
const PATHS = (
  [
    { pts: [[0, 14], [-0.9, 10], [0.8, 6.5], [0.2, 3], [0, 0.8]], w: 1.3, k: 1 },
    { pts: [[-0.2, 6.6], [-4, 5.2], [-8, 3.2], [-11.4, 0.6], [-11.8, -1.6]], w: 0.9, k: 0.35, stones: true },
    { pts: [[0.9, 6.4], [5, 5.2], [9, 3.6], [11.2, 0.4], [11, -2.3]], w: 0.9, k: 0.35, stones: true },
    { pts: [[4.8, 1.4], [5.5, -2], [5.2, -7], [4.2, -9.2], [3.2, -9.5]], w: 0.85, k: 0.8 },
  ] as { pts: number[][]; w: number; k: number; stones?: boolean }[]
).map((p) => ({ ...p, line: new THREE.CatmullRomCurve3(p.pts.map(([x, z]) => new THREE.Vector3(x, 0, z))).getSpacedPoints(80) }));
/** 0..1: how sandy the yard is at a point (paths with soft edges, plus a swept patch before the house). */
const sandAt = (x: number, z: number) => {
  if (Math.abs(x) > 20 || z < -14 || z > 16) return 0;
  let s = 0.9 * (1 - sm(0.55, 1, (x / 5.5) ** 2 + ((z - 2.5) / 3) ** 2));
  for (const p of PATHS) {
    let m = 1e9;
    for (const q of p.line) m = Math.min(m, Math.hypot(x - q.x, z - q.z));
    s = Math.max(s, p.k * (1 - sm(p.w * 0.55, p.w * 1.15, m)));
  }
  return s;
};

/** One smooth, subdivided terrain mesh: vertex colours blend lush grass, swept sand paths and the beach (sand, wet sand, sea bed). */
function terrain() {
  const geo = new THREE.PlaneGeometry(190, 84, 211, 93);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, 8);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const [g0, g1, g2, sand, wet, bed] = [0x3f9e3a, 0x66bb4c, 0x2c8a3e, 0xe6cf98, 0xc7a874, 0x9e9b78].map(pastel);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, groundY(x, z));
    const d = SHORE(x) - z;
    c.copy(g0).lerp(g1, 0.5 + 0.5 * Math.sin(x * 0.23 + Math.sin(z * 0.31) * 2) * Math.sin(z * 0.19 + 1.3)).lerp(g2, rimAt(x, z) * 0.45);
    c.lerp(sand, clamp01(sandAt(x, z) + (hash(i) - 0.5) * 0.1));
    c.lerp(sand, sm(-4.5, -1.8, d));
    c.lerp(wet, sm(-0.8, 0.3, d)).lerp(bed, sm(0.3, 6, d));
    c.multiplyScalar(0.96 + hash(i * 1.7) * 0.08);
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  m.receiveShadow = true;
  return m;
}

/** Water: shallow turquoise to deep teal by distance from the shore, drifting ripples, glints, and a soft white foam line that breathes in and out. */
function water() {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uDay: { value: 1 }, uShallow: { value: pastel(0x58e0cc) }, uMid: { value: pastel(0x1fa7a8) }, uDeep: { value: pastel(0x0b5666) } }]),
    vertexShader: `varying vec3 vW;
#include <fog_pars_vertex>
void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`,
    fragmentShader: `uniform float uTime; uniform float uDay; uniform vec3 uShallow; uniform vec3 uMid; uniform vec3 uDeep; varying vec3 vW;
#include <fog_pars_fragment>
float shore(float x){ return -16.0 + 0.5 * sin(x * 0.21 + 1.0) + 0.25 * sin(x * 0.67); }
void main(){
  float d = shore(vW.x) - vW.z;
  float depth = smoothstep(0.0, 14.0, d);
  vec3 col = mix(mix(uShallow, uMid, smoothstep(0.0, 0.45, depth)), uDeep, smoothstep(0.4, 1.0, depth));
  col += 0.035 * sin(vW.x * 1.7 + uTime * 0.9) * sin(vW.z * 1.3 - uTime * 0.7);
  col += vec3(1.0, 0.95, 0.8) * pow(max(0.0, sin(vW.x * 3.1 + uTime * 1.3) * sin(vW.z * 2.7 - uTime * 1.1)), 10.0) * 0.5 * uDay;
  float breathe = 0.5 + 0.5 * sin(uTime * 1.2 + vW.x * 0.35);
  float edge = 0.3 + 0.7 * breathe + 0.12 * sin(vW.x * 2.3 + uTime);
  float foam = (1.0 - smoothstep(0.0, edge, d)) * (0.75 + 0.25 * sin(vW.x * 5.0 + uTime * 0.6));
  float line2 = smoothstep(0.12, 0.0, abs(d - (1.4 + 1.1 * breathe))) * 0.35;
  col = mix(col, vec3(1.0), clamp(foam + line2, 0.0, 1.0));
  col *= mix(vec3(0.2, 0.26, 0.45), vec3(1.0), uDay);
  gl_FragColor = vec4(col, max(mix(0.5, 1.0, smoothstep(0.0, 3.5, d)), foam));
#include <fog_fragment>
}`,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(600, 290).rotateX(-Math.PI / 2), mat);
  m.position.set(0, WATER_Y, -155);
  return { mesh: m, uniforms: mat.uniforms };
}

/** The mosque beyond the water village: plaster walls, a smooth golden dome and two minarets. */
function mosque() {
  const g = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: pastel(0xe8b923), roughness: 0.25, metalness: 0.9 });
  const z = -HALF_D - 44;
  box(g, 16, 5, 10, 0xf4f0e6, 0, -1, z);
  cyl(g, 4.2, 4.2, 1.2, 24, 0xf4f0e6, 0, 4, z);
  put(g, new THREE.SphereGeometry(4, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), gold, 0, 5.2, z);
  cyl(g, 0.15, 0.3, 1.6, 8, gold, 0, 9, z);
  for (const sx of [-1, 1]) {
    cyl(g, 0.9, 1.1, 14, 12, 0xf4f0e6, sx * 11, -1, z + 2);
    put(g, new THREE.SphereGeometry(1.1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), gold, sx * 11, 13, z + 2);
  }
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
  });
  return g;
}

interface Spot {
  x: number;
  y: number;
  z: number;
  ry?: number;
  s?: number;
  sy?: number;
  color?: number;
}
const o3 = new THREE.Object3D();
/** One InstancedMesh from the first mesh of a model, one matrix (and optional tint) per spot. */
function inst(src: THREE.Object3D, spots: Spot[], shadow = true) {
  let mesh!: THREE.Mesh;
  src.traverse((o) => {
    if (!mesh && o instanceof THREE.Mesh) mesh = o;
  });
  const m = new THREE.InstancedMesh(mesh.geometry, mesh.material, spots.length);
  const c = new THREE.Color();
  spots.forEach((p, i) => {
    o3.position.set(p.x, p.y, p.z);
    o3.rotation.set(0, p.ry ?? 0, 0);
    o3.scale.set(p.s ?? 1, p.sy ?? p.s ?? 1, p.s ?? 1);
    o3.updateMatrix();
    m.setMatrixAt(i, o3.matrix);
    if (p.color !== undefined) m.setColorAt(i, c.copy(pastel(p.color)));
  });
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}

export interface World {
  group: THREE.Group;
  /** Light positions for the lanterns (the host turns them on at night). */
  lamps: THREE.Vector3[];
  /** Day factor, 1 by day and 0 at night, for the water. */
  setDay(d: number): void;
  /** Advance the water (seconds). */
  tick(t: number): void;
}

/** The whole set. Async: it loads the models. */
export async function kampong(): Promise<World> {
  const M = await models();
  const g = new THREE.Group();
  const lamps: THREE.Vector3[] = [];
  const put_ = (n: ModelName, x: number, y: number, z: number, ry = 0, s = 1) => {
    const o = M[n].clone(true);
    o.position.set(x, y, z);
    o.rotation.y = ry;
    o.scale.setScalar(s);
    g.add(o);
    return o;
  };
  g.add(terrain());
  const w = water();
  g.add(w.mesh, mosque());

  // the compound: Rumah Melayu, bangsal with the pickup, pondok (gerai), the water tower and the perahu on the sand
  put_("rumah", 0, 0, -4);
  put_("bangsal", -12, 0, -4.5);
  put_("truck", -12, 0, -4.5);
  put_("pondok", 11, 0, -4.5);
  put_("tower", -17.3, 0, -8.6);
  put_("perahu", 3, groundY(3, -10.4), -10.4);
  lamps.push(new THREE.Vector3(1.9, 2.8, 0.2), new THREE.Vector3(-12, 4.2, -2.9), new THREE.Vector3(10.6, 2.8, -2.6));

  // crates: every "crate" block is a stack of real 0.8 m crates, tiled to match its collision exactly
  const crates: Spot[] = [];
  for (const o of BLOCKS)
    if (o.kind === "crate")
      for (let i = 0; i < Math.round(o.w / 0.8); i++)
        for (let j = 0; j < Math.round(o.d / 0.8); j++)
          for (let k = 0; k < Math.round(o.h / 0.8); k++) crates.push({ x: o.x - o.w / 2 + 0.4 + i * 0.8, y: k * 0.8, z: o.z - o.d / 2 + 0.4 + j * 0.8, color: [0xffffff, 0xf3dcc0, 0xe2c29a][Math.floor(hash(o.x * 7 + o.z * 3 + i + j * 2 + k * 5) * 3)] });
  g.add(inst(M.crate, crates));

  // lived-in clusters, turned a little off the axes (collision stays on the grid; these are small and decorative)
  const cluster: [ModelName, number, number, number, number?, number?][] = [
    ["tempayan", -1.7, 0.4, 0.3], ["tempayan", 1.8, 0.2, -0.5, 0.9], ["bakul", -2.4, 0.9, 0.5], ["bakul", 2.5, 0.8, -0.2],
    ["crate", 7.6, -1.9, 0.2, 0.75], ["crate", 8.5, -1.6, -0.3, 0.75], ["crate", 7.9, -1.8, 0.28, 0.75, 0.6], ["bakul", 12.3, -2.1, 0.6],
    ["tempayan", -15.1, -1.1, -0.2], ["bakul", -8.7, -1.3, 0.35], ["bakul", 6.2, -10.6, 0.4],
  ];
  for (const [n, x, z, ry, s = 1, y = 0] of cluster) put_(n, x, y, z, ry, s);

  // fence round the yard, low at the front, with a gate; two lamp posts
  const fx = HALF_W + 0.45;
  const fz = HALF_D + 0.45;
  const posts: Spot[] = [];
  const rails: Spot[] = [];
  const run = (ax: number, az: number, bx: number, bz: number, h: number) => {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 1.5);
    for (let i = 0; i <= n; i++) posts.push({ x: ax + ((bx - ax) * i) / n, y: 0, z: az + ((bz - az) * i) / n, ry: i, sy: h });
    for (let i = 0; i < n; i++) rails.push({ x: ax + ((bx - ax) * (i + 0.5)) / n, y: 0, z: az + ((bz - az) * (i + 0.5)) / n, ry: bx === ax ? Math.PI / 2 : 0, sy: h, s: Math.hypot(bx - ax, bz - az) / n / 1.5 });
  };
  run(-fx, -fz, fx, -fz, 1);
  run(-fx, -fz, -fx, fz, 0.8);
  run(fx, -fz, fx, fz, 0.8);
  run(-fx, fz, -1.8, fz, 0.55);
  run(1.8, fz, fx, fz, 0.55);
  g.add(inst(M.fencepost, posts.map((p) => ({ ...p, s: 1 }))), inst(M.fencerail, rails));
  for (const sx of [-1, 1]) {
    put_("lamppost", sx * 2.3, 0, fz + 0.5);
    lamps.push(new THREE.Vector3(sx * 2.3, 2.4, fz + 0.1));
  }

  // stepping stones along the two side paths
  const stones: Spot[] = [];
  for (const p of PATHS)
    if (p.stones) {
      const pts = p.line;
      for (let i = 6; i < pts.length - 5; i += 3) {
        const a = pts[i];
        const b = pts[i + 1];
        const nx = -(b.z - a.z);
        const nz = b.x - a.x;
        const l = Math.hypot(nx, nz) || 1;
        const off = (i % 2 ? 0.3 : -0.3) + (hash(i + p.pts[0][0]) - 0.5) * 0.2;
        stones.push({ x: a.x + (nx / l) * off, y: 0.02, z: a.z + (nz / l) * off, ry: hash(i * 3) * 6, s: 0.55 + hash(i) * 0.3, sy: 0.14, color: hash(i * 5) > 0.5 ? 0xb4b8bd : 0x969ca3 });
      }
    }
  g.add(inst(new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 1), new THREE.MeshStandardMaterial({ roughness: 0.95 })), stones));

  // Kampong Ayer: two rows of pastel stilt houses on pilings in the water, a plank walkway (titi) along the front row with piers to the shore, moored perahu
  const KAYER = ["kayer_cream", "kayer_mint", "kayer_sky", "kayer_coral", "kayer_ochre"] as const;
  for (let r = 0; r < 2; r++)
    for (let i = 0; i < (r ? 12 : 14); i++) {
      const x = -46 + i * (r ? 7.8 : 6.9) + (r ? 3.5 : 0) + (hash(i + r * 20) - 0.5) * 1.2;
      const z = (r ? -35 : -25) + (hash(i + 7 + r * 30) - 0.5) * 1.4;
      const o = put_(KAYER[(i * 2 + r) % 5], x, WATER_Y, z, (hash(i + r * 13) - 0.5) * 0.2, 0.82 + hash(i + r * 9 + 3) * 0.28);
      o.scale.y = 0.95 + hash(i + 4) * 0.12;
    }
  for (let i = 0; i < 17; i++) put_("titi", -44.8 + 5.6 * i, WATER_Y, -21.5);
  for (const x of [-14, 14, 33]) put_("titi", x, WATER_Y, -18.8, Math.PI / 2);
  for (const [x, ry] of [[-31, 0.05], [-7, -0.04], [22, 0.08], [41, 0]]) put_("perahu", x, WATER_Y - 0.08, -19.9, ry);

  // plants: tall curved coconut palms behind and beside the yard (none in front: they would hide the field), banana clusters, ferns, hibiscus bushes
  const at = (x: number, z: number, o: Partial<Spot> = {}): Spot => ({ x, y: groundY(x, z) - 0.05, z, ...o });
  const palms: Spot[] = [];
  for (let i = 0; i < 22; i++) palms.push(at(-52 + i * 4.9 + (hash(i) - 0.5) * 2.5, -13.2 - hash(i + 2) * 2.4, { ry: hash(i + 3) * 6.28, s: 0.7 + hash(i + 9) * 0.3 }));
  for (let i = 0; i < 16; i++) palms.push(at((i % 2 ? 1 : -1) * (26 + hash(i + 11) * 9), -12 + (i / 16) * 17 + hash(i + 5), { ry: hash(i + 13) * 6.28, s: 0.6 + hash(i + 17) * 0.3 }));
  g.add(inst(M.palm, palms.filter((p) => Math.abs(p.x) < 34)), inst(M.palm, palms.filter((p) => Math.abs(p.x) >= 34), false)); // the sun's shadow only reaches ±28
  const bananas: Spot[] = [];
  for (let i = 0; i < 12; i++) bananas.push(at((i % 2 ? 1 : -1) * (20.8 + hash(i + 40) * 3.2), -9 + hash(i + 41) * 17, { ry: hash(i + 42) * 6, s: 0.9 + hash(i) * 0.4 }));
  g.add(inst(M.banana, bananas, false));
  const ferns: Spot[] = [];
  for (let i = 0; i < 80; i++) {
    const side = i % 4;
    const t = hash(i + 50);
    ferns.push(at(side === 0 ? -18 + t * 36 : (side === 1 ? -1 : 1) * (HALF_W - 0.5 + (hash(i) - 0.3) * 2.2), side === 0 ? HALF_D + 0.9 + hash(i + 1) : side === 3 ? -HALF_D + 0.5 + hash(i + 2) : -HALF_D + t * HALF_D * 2, { ry: hash(i + 60) * 6.28, s: 0.7 + hash(i + 70) * 0.7 }));
  }
  g.add(inst(M.fern, ferns.filter((f) => Math.abs(f.x) > 2.6 || f.z < HALF_D), false));
  const bushes: Spot[] = [];
  for (let i = 0; i < 30; i++) {
    const t = hash(i + 80);
    bushes.push(i % 3 === 0 ? at(-HALF_W - 2 + t * (HALF_W * 2 + 4), HALF_D + 1.6 + hash(i) * 1.4, { ry: t * 6, s: 0.8 + hash(i + 1) * 0.6 }) : at((i % 3 === 1 ? -1 : 1) * (HALF_W + 1 + hash(i) * 0.8), -HALF_D + t * HALF_D * 2, { ry: t * 9, s: 0.8 + hash(i + 2) * 0.5 }));
  }
  g.add(inst(M.bush, bushes.filter((b) => Math.abs(b.x) > 3), false));

  // grass tufts and red flowers over the yard (not on sand, not against buildings), rocks outside
  const vc = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const scatter = (geo: THREE.BufferGeometry, spots: Spot[], shadow = false) => {
    const m = inst(new THREE.Mesh(geo, vc), spots, shadow);
    g.add(m);
  };
  const tufts: Spot[] = [];
  const flowers: Spot[] = [];
  for (let i = 0; i < 900 && tufts.length < 360; i++) {
    const x = (hash(i + 100) * 2 - 1) * (HALF_W - 0.3);
    const z = (hash(i + 200) * 2 - 1) * (HALF_D - 0.3);
    if (BLOCKS.some((o) => gapTo(o, x, z) < 0.5) || sandAt(x, z) > 0.2 || (Math.abs(x) < 2 && z > 1) || (Math.abs(x) < 5.2 && z > -7.8 && z < 0.8)) continue;
    (i % 6 ? tufts : flowers).push({ x, y: 0, z, s: 0.8 + hash(i + 300) * 0.6, ry: hash(i + 400) * 6 });
  }
  scatter(tuftGeo(), tufts);
  scatter(flowerGeo(), flowers);
  const rocks: Spot[] = [];
  for (let i = 0; i < 16; i++) {
    const x = (i % 2 ? 1 : -1) * (HALF_W + 1 + hash(i + 500) * 4);
    const z = -HALF_D + hash(i + 501) * HALF_D * 2;
    rocks.push({ x, y: groundY(x, z) + 0.05, z, s: 0.5 + hash(i + 502) * 0.8, ry: hash(i) * 6 });
  }
  scatter(rockGeo(), rocks, true);

  g.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) o.frustumCulled = false; // spread over a huge area: the bounds of one model would cull them
  });
  return {
    group: g,
    lamps,
    setDay: (d) => void (w.uniforms.uDay.value = d),
    tick: (t) => void (w.uniforms.uTime.value = t),
  };
}
