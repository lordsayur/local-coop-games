import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { clay, quality, tone } from "../kit";
import {
  BALAI, BALAI_R, BOULDER, BOXES, CAR, DISCS, GATE, HALF_D, HALF_W, HOUSE_AT, HOUSE_SCALE, HUTCH, KAPCAIS, PEN_D, PEN_W, PENS, PLOTS, POLE_X, POLE_Z, ROAD, STALLS, rng,
  type Field,
} from "./ayam-map";

/**
 * Models for Ayam Rush: a Brunei kampong street. Everything is built here from simple solids in the kit's clay look and
 * coloured per vertex, so a whole street of static things bakes down to one mesh per material (`bake`).
 */

type C = THREE.ColorRepresentation;
type V3 = [number, number, number];

// ---------------------------------------------------------------- textures and materials

/** A small canvas painted once: planks, tile courses, zinc, wire. `rx`, `ry` = repeats per metre (see `metres`). */
const paint = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, rx: number, ry: number) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 4;
  return t;
};
// The textures are near white: the vertex colour under them says what the plank or the sheet is painted.
const plankTex = paint(256, 256, (g) => {
  const r = rng(11);
  for (let i = 0; i < 8; i++) {
    const v = 205 + r() * 50;
    g.fillStyle = `rgb(${v},${v * 0.97},${v * 0.93})`;
    g.fillRect(i * 32, 0, 32, 256);
    for (let k = 0; k < 9; k++) {
      g.fillStyle = `rgba(70,45,25,${0.05 + r() * 0.12})`; // the grain
      g.fillRect(i * 32 + 3 + r() * 26, r() * 200, 1 + r(), 30 + r() * 90);
    }
    g.fillStyle = "#4a3a2e";
    g.fillRect(i * 32, 0, 3, 256);
    g.fillRect(i * 32, (i * 97) % 256, 32, 2); // where two boards meet
  }
}, 1 / 1.4, 1 / 2.8);
const tileTex = paint(128, 128, (g) => {
  g.fillStyle = "#6b5a52";
  g.fillRect(0, 0, 128, 128);
  const r = rng(5);
  for (let row = 0; row < 4; row++)
    for (let i = -1; i < 5; i++) {
      const v = 200 + r() * 55;
      g.fillStyle = `rgb(${v},${v * 0.95},${v * 0.92})`;
      g.beginPath();
      g.roundRect(i * 32 + (row % 2) * 16 + 1, row * 32 - 6, 30, 34, [0, 0, 13, 13]);
      g.fill();
    }
}, 1 / 1.3, 1 / 1.3);
const ribs = paint(256, 256, (g) => {
  for (let x = 0; x < 256; x++) {
    const v = 205 + 48 * Math.sin((x / 256) * Math.PI * 2 * 16);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(x, 0, 1, 256);
  }
  const r = rng(23);
  for (let i = 0; i < 60; i++) {
    g.fillStyle = `rgba(${150 + r() * 40},${70 + r() * 30},30,${0.05 + r() * 0.16})`; // rust runs down the ribs
    g.fillRect(r() * 256, r() * 256, 4 + r() * 26, 20 + r() * 90);
  }
  g.fillStyle = "#6666";
  for (const y of [0, 128]) g.fillRect(0, y, 256, 3); // where the sheets overlap
}, 1 / 2.2, 1 / 2.4);
const wireTex = paint(64, 64, (g) => {
  g.strokeStyle = "#e6edf0";
  g.lineWidth = 3;
  g.beginPath();
  for (const [a, b, c, d] of [[0, 16, 16, 0], [16, 0, 48, 0], [48, 0, 64, 16], [0, 16, 0, 16], [0, 16, 16, 32], [64, 16, 48, 32], [16, 32, 48, 32], [16, 32, 0, 48], [48, 32, 64, 48], [0, 48, 16, 64], [64, 48, 48, 64]]) g.moveTo(a, b), g.lineTo(c, d);
  g.stroke();
}, 4, 4);

const V = clay(0xffffff, { vertexColors: true, roughness: 0.85, sheen: 0, bump: 0.05 }); // anything matte: concrete, painted wood, cloth, fruit
const WOOD = clay(0xffffff, { vertexColors: true, map: plankTex, roughness: 0.82, sheen: 0, bump: 0.05 });
const TILE = clay(0xffffff, { vertexColors: true, map: tileTex, roughness: 0.78, sheen: 0, bump: 0.05 });
const ZINC = clay(0xffffff, { vertexColors: true, map: ribs, roughness: 0.55, metalness: 0.25, sheen: 0, bump: 0.01 });
const GLOSS = clay(0xffffff, { vertexColors: true, roughness: 0.35, sheen: 0, bump: 0, clearcoat: 0.5, clearcoatRoughness: 0.3 }); // car paint, glass, glazed jars
const WIRE = clay(0xffffff, { map: wireTex, roughness: 0.6, metalness: 0.2, sheen: 0, bump: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide });
/** Window panes and lamp bulbs: dark glass by day, warm light in the evening (`lamps`). */
export const GLOW = new THREE.MeshStandardMaterial({ color: 0x4a5a5e, roughness: 0.25, emissive: 0xffc067, emissiveIntensity: 0 });
/** Turn a scene's lamps and windows (`GLOW`, `pool`) on: 0 (day) to 1. */
export const lamps = (k: number) => {
  GLOW.emissiveIntensity = k * 3.2;
  POOL.opacity = k * 0.24; // the eye has opened up by then: a little goes far
};
/** The light a lamp throws on the ground: a warm disc that fades to nothing (cheaper than a real light, and there in lite too). */
const POOL = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
export const pool = (g: THREE.Object3D, x: number, y: number, z: number, r: number) => {
  const geo = new THREE.CircleGeometry(r, 28).rotateX(-Math.PI / 2);
  const col = new Float32Array(geo.attributes.position.count * 3);
  col.set(new THREE.Color(0xffb866).toArray(), 0); // the middle; the rim stays black, which adds nothing
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const o = mesh(g, geo, POOL, x, y, z);
  o.castShadow = o.receiveShadow = false;
};

const wind = { value: 0 };
/** Leaves and grass move in the wind: the higher a point is over its own root, the more. Keeps the clay surface. */
const breezy = <T extends THREE.MeshPhysicalMaterial>(m: T, amp: number): T => {
  const clayHook = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    clayHook.call(m, sh, r);
    sh.uniforms.windT = wind;
    sh.vertexShader = "uniform float windT;\n" + sh.vertexShader.replace("#include <project_vertex>", `
  float bend = ${amp.toFixed(3)} * position.y * position.y;
  transformed.x += bend * (sin(windT * 1.3 + vClayPos.x * 0.35 + vClayPos.z * 0.2) + 0.35 * sin(windT * 3.7 + vClayPos.x * 1.7));
  transformed.z += bend * 0.6 * sin(windT * 1.1 + vClayPos.z * 0.4);
#include <project_vertex>`);
  };
  m.customProgramCacheKey = () => `clay-wind-${amp}`;
  return m;
};
const GRASS = breezy(clay(0xffffff, { vertexColors: true, roughness: 0.85, sheen: 0, bump: 0, side: THREE.DoubleSide }), 0.35);
const LEAF = breezy(clay(0xffffff, { vertexColors: true, roughness: 0.7, sheen: 0, bump: 0.02, side: THREE.DoubleSide }), 0.012);

// ---------------------------------------------------------------- solids

/** Give a geometry one colour, or a gradient from `c` at its lowest point to `c2` at its highest. */
const dye = (geo: THREE.BufferGeometry, c: C, c2?: C) => {
  const a = new THREE.Color(c);
  const b = c2 === undefined ? a : new THREE.Color(c2);
  const p = geo.attributes.position;
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox!;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const k = c2 === undefined ? 0 : (p.getY(i) - min.y) / (max.y - min.y || 1);
    col.set([a.r + (b.r - a.r) * k, a.g + (b.g - a.g) * k, a.b + (b.b - a.b) * k], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return geo;
};
/** Lay the texture on in metres, face by face, so a plank is a plank on every wall. `lie`: turn it (boards along the wall). */
const metres = (src: THREE.BufferGeometry, lie = false) => {
  const geo = src.index ? src.toNonIndexed() : src;
  const p = geo.attributes.position;
  const uv = new Float32Array(p.count * 2);
  const [a, b, c, n] = [0, 1, 2, 3].map(() => new THREE.Vector3());
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i), b.fromBufferAttribute(p, i + 1), c.fromBufferAttribute(p, i + 2);
    n.copy(b).sub(a).cross(c.clone().sub(a));
    const [x, y, z] = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
    [a, b, c].forEach((q, k) => {
      const [u, v] = y >= x && y >= z ? [q.x, q.z] : x >= z ? [q.z, q.y] : [q.x, q.y];
      uv.set(lie ? [v, u] : [u, v], (i + k) * 2);
    });
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return geo;
};
const mesh = (g: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rot: V3 = [0, 0, 0]) => {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.rotation.set(...rot);
  o.castShadow = o.receiveShadow = true;
  g.add(o);
  return o;
};
interface Box3 {
  m?: THREE.Material;
  r?: number; // rounding
  rot?: V3;
  lie?: boolean;
  top?: C; // a second colour at the top
}
/** A box standing on `y`. */
const cube = (g: THREE.Object3D, w: number, h: number, d: number, c: C, x = 0, y = 0, z = 0, o: Box3 = {}) => {
  const { m = V, r = 0, rot, lie, top } = o;
  let geo: THREE.BufferGeometry = r ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.2, h / 2.2, d / 2.2)) : new THREE.BoxGeometry(w, h, d);
  if ("map" in m && m.map) geo = metres(geo, lie);
  return mesh(g, dye(geo, c, top), m, x, y + h / 2, z, rot);
};
/** A post, trunk, jar or tyre: a cylinder standing on `y`. */
const pole = (g: THREE.Object3D, r0: number, r1: number, h: number, c: C, x: number, y: number, z: number, o: { m?: THREE.Material; rot?: V3; n?: number; top?: C } = {}) =>
  mesh(g, dye(new THREE.CylinderGeometry(r1, r0, h, o.n ?? 8), c, o.top), o.m ?? V, x, y + h / 2, z, o.rot);
const ball = (g: THREE.Object3D, r: number, c: C, x: number, y: number, z: number, s: V3 = [1, 1, 1], o: { m?: THREE.Material; top?: C; n?: number; rot?: V3 } = {}) => {
  const n = o.n ?? 10;
  const geo = n <= 6 ? mergeVertices(new THREE.IcosahedronGeometry(r, 0).deleteAttribute("uv").deleteAttribute("normal")) : new THREE.SphereGeometry(r, n, Math.ceil(n * 0.7)); // small things (fruit, petals, eyes): twenty faces do
  if (n <= 6) geo.computeVertexNormals();
  const b = mesh(g, dye(geo, c, o.top), o.m ?? V, x, y, z, o.rot);
  b.scale.set(...s);
  return b;
};
/** A lathe: a jar, a pot, a well wall. `prof` = [radius, height] from the bottom up. */
const turned = (g: THREE.Object3D, prof: [number, number][], c: C, x: number, y: number, z: number, m: THREE.Material = V, top?: C) =>
  mesh(g, dye(new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r, h)), 16), c, top), m, x, y, z);
/** A lump: leaves, stones. An icosphere pushed in and out, darker underneath. */
const lump = (g: THREE.Object3D, r: number, lo: C, hi: C, x: number, y: number, z: number, s: V3 = [1, 0.8, 1], m: THREE.Material = LEAF, detail = 2) => {
  const ico = new THREE.IcosahedronGeometry(r, detail);
  ico.deleteAttribute("uv").deleteAttribute("normal"); // joined corners: a soft surface, not facets
  const geo = mergeVertices(ico);
  const p = geo.attributes.position;
  const seed = x * 3.1 + z * 5.7 + y;
  for (let i = 0; i < p.count; i++) {
    const [px, py, pz] = [p.getX(i), p.getY(i), p.getZ(i)];
    const k = 1 + 0.13 * Math.sin(px * 7 / r * 0.6 + seed) * Math.cos(pz * 6 / r * 0.6 + seed * 2) + 0.07 * Math.sin(py * 11 / r * 0.6 + seed);
    p.setXYZ(i, px * k, py * k, pz * k);
  }
  geo.computeVertexNormals();
  const o = mesh(g, dye(geo, lo, hi), m, x, y, z);
  o.scale.set(...s);
  return o;
};
/** A rope or a wire that sags `sag` metres between two points. */
const cable = (g: THREE.Object3D, a: V3, b: V3, sag: number, c: C = 0x2b2a2e, r = 0.034) => {
  const [A, B] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
  const pts = Array.from({ length: 13 }, (_, i) => A.clone().lerp(B, i / 12).setY(THREE.MathUtils.lerp(a[1], b[1], i / 12) - sag * 4 * (i / 12) * (1 - i / 12)));
  const o = mesh(g, dye(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, r, 4), c), V, 0, 0, 0);
  o.castShadow = false; // thinner than a shadow texel: it would only flicker
  return o;
};

/**
 * One mesh per material for a model whose parts never move on their own (a house, a coop, a car, a shirt): the same
 * look in a fraction of the draw calls. A named mesh (the balai roof the game fades) keeps its own.
 */
export function bake<T extends THREE.Object3D>(g: T, deep = true): T {
  g.updateMatrixWorld(true);
  const inv = g.matrixWorld.clone().invert();
  const rel = new THREE.Matrix4();
  const by = new Map<string, { mat: THREE.Material; cast: boolean; receive: boolean; geos: THREE.BufferGeometry[] }>();
  const done: THREE.Mesh[] = [];
  const each = (f: (o: THREE.Object3D) => void) => (deep ? g.traverse(f) : [...g.children].forEach(f)); // shallow: leave moving pivots (arms, legs) alone
  each((o) => {
    if (!(o instanceof THREE.Mesh) || o.name || Array.isArray(o.material)) return;
    const geo = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(rel.multiplyMatrices(inv, o.matrixWorld));
    for (const k of Object.keys(geo.attributes)) if (k !== "position" && k !== "normal" && k !== "uv" && !(k === "color" && o.material.vertexColors)) geo.deleteAttribute(k); // a vertex-coloured material keeps its colours
    if (!geo.attributes.uv) geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    geo.clearGroups();
    const key = `${o.material.uuid}:${+o.castShadow}${+o.receiveShadow}`;
    const e = by.get(key) ?? { mat: o.material, cast: o.castShadow, receive: o.receiveShadow, geos: [] as THREE.BufferGeometry[] };
    e.geos.push(geo);
    by.set(key, e);
    done.push(o);
  });
  for (const o of done) o.removeFromParent();
  for (const e of by.values()) {
    const m = new THREE.Mesh(mergeGeometries(e.geos), e.mat);
    m.castShadow = e.cast;
    m.receiveShadow = e.receive;
    g.add(m);
  }
  return g;
}
/** Many copies of one baked model, one draw per material. */
const copies = (model: THREE.Group, at: THREE.Matrix4[], cast = true) => {
  const g = new THREE.Group();
  for (const c of bake(model).children as THREE.Mesh[]) {
    const im = new THREE.InstancedMesh(c.geometry, c.material, at.length);
    at.forEach((m, i) => im.setMatrixAt(i, m));
    im.castShadow = cast;
    im.receiveShadow = true;
    im.frustumCulled = false;
    g.add(im);
  }
  return g;
};
const put = (x: number, z: number, ry = 0, s = 1, y = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(s, s, s));

// ---------------------------------------------------------------- the houses

// the sky fills every shadow with blue: these are mixed warm, so walls in the shade still look like lime and old paint
const CREAM = 0xe8cd98;
const TIMBER = 0x9a6a42;
const DARK = 0x5a3d29;
const GREY = 0xa08f78;
const RUST = 0xb0705a;
const WHITE = 0xf2dfb8;

/** A gable roof with its ridge along x: two slabs, a ridge cap, barge boards, and a vented sunburst panel (tebar layar) in each end. */
const gable = (g: THREE.Object3D, w: number, d: number, x: number, y: number, z: number, rise: number, m: THREE.Material, c: C, trim: C, over = 0.5) => {
  const a = Math.atan2(rise, d / 2);
  const run = d / 2 + over;
  const L = run / Math.cos(a);
  for (const s of [-1, 1]) {
    cube(g, w + over * 2, 0.1, L, c, x, y + rise - (run / 2) * Math.tan(a) - 0.05, z + (s * run) / 2, { m, rot: [s * a, 0, 0] });
    cube(g, w + over * 2, 0.16, 0.05, trim, x, y - over * Math.tan(a) - 0.12, z + s * run); // the eaves board...
    const n = Math.round((w + over * 2) / 0.26);
    for (let i = 0; i < n; i++) mesh(g, dye(new THREE.ConeGeometry(0.11, 0.16, 4), trim), V, x - w / 2 - over + 0.13 + i * 0.26, y - over * Math.tan(a) - 0.18, z + s * run, [Math.PI, Math.PI / 4, 0]).scale.set(1, 1, 0.3); // ...and its carved teeth
  }
  cube(g, w + over * 2 + 0.1, 0.12, 0.34, trim, x, y + rise - 0.02, z, { r: 0.04 });
  for (const e of [-1, 1]) {
    const tri = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, rise)]), { depth: 0.08, bevelEnabled: false });
    mesh(g, dye(metres(tri.rotateY(Math.PI / 2)), DARK), WOOD, x + e * (w / 2 - 0.04) - 0.04, y, z);
    for (let i = -4; i <= 4; i++) {
      const t = (i / 4) * 1.25;
      const len = Math.min(rise * 0.86, (rise * 0.9) / Math.max(0.2, Math.cos(t) + Math.abs(Math.sin(t)) * (rise / (d / 2)))); // rays fan out from the middle of the tie beam
      cube(g, 0.05, len, 0.09, WHITE, x + e * (w / 2 + 0.06), y + (len / 2) * Math.cos(t) - len / 2 + 0.05, z + (len / 2) * Math.sin(t), { rot: [t, 0, 0] });
    }
    cube(g, 0.1, 0.14, d, trim, x + e * (w / 2 + 0.06), y - 0.05, z);
    for (const s of [-1, 1]) cube(g, 0.07, 0.2, L, trim, x + e * (w / 2 + over), y + rise - (run / 2) * Math.tan(a) - 0.1, z + (s * run) / 2, { rot: [s * a, 0, 0] });
    mesh(g, dye(new THREE.ConeGeometry(0.07, 0.5, 6), trim), V, x + e * (w / 2 + over), y + rise + 0.28, z); // tunjuk langit, the finial
  }
};
/** A window in a wall that faces +z (ry 0) or ±x (ry ±90°): frame, pane that lights up in the evening, glass louvres (nako) or open shutters. */
const window_ = (g: THREE.Object3D, x: number, y: number, z: number, ry: number, w: number, h: number, shutter?: C) => {
  const p = new THREE.Group();
  p.position.set(x, y, z);
  p.rotation.y = ry;
  g.add(p);
  mesh(p, new THREE.BoxGeometry(w, h, 0.06), GLOW, 0, h / 2, 0.01);
  for (const s of [-1, 1]) cube(p, 0.08, h + 0.12, 0.14, WHITE, s * (w / 2 + 0.03), -0.06, 0.03);
  cube(p, w + 0.24, 0.09, 0.2, WHITE, 0, -0.09, 0.06);
  cube(p, w + 0.24, 0.09, 0.2, WHITE, 0, h, 0.06);
  if (shutter === undefined) for (let i = 0; i < 5; i++) cube(p, w, 0.03, 0.12, 0xc9d6d4, 0, (i + 0.5) * (h / 5), 0.08, { rot: [0.7, 0, 0] });
  else {
    for (const s of [-1, 1]) {
      cube(p, w / 2, h, 0.05, shutter, s * (w / 2 + w / 4 + 0.07), 0, 0.12, { rot: [0, s * 0.35, 0] });
      for (let i = 0; i < 4; i++) cube(p, w / 2 - 0.12, 0.04, 0.07, DARK, s * (w / 2 + w / 4 + 0.07), 0.12 + (i * h) / 4.2, 0.13, { rot: [0, s * 0.35, 0] });
    }
    for (let i = 0; i < 4; i++) cube(p, 0.03, h * 0.42, 0.04, WHITE, -w / 2 + ((i + 0.5) * w) / 4, 0, 0.07); // a little rail across the lower half
  }
};
const door = (g: THREE.Object3D, x: number, y: number, z: number, c: C) => {
  cube(g, 1.24, 2.02, 0.1, WHITE, x, y, z);
  cube(g, 1.04, 1.92, 0.14, c, x, y, z);
  for (const s of [-1, 1]) for (const k of [0.2, 1.05]) cube(g, 0.36, 0.65, 0.17, DARK, x + s * 0.25, y + k, z);
  ball(g, 0.05, 0xd9b04a, x + 0.42, y + 0.95, z + 0.1, [1, 1, 1], { n: 6 });
};
/** A rail along x with turned balusters. */
const rail = (g: THREE.Object3D, x0: number, x1: number, y: number, z: number, c: C, along: "x" | "z" = "x") => {
  const len = Math.abs(x1 - x0);
  const at = (t: number): [number, number] => (along === "x" ? [x0 + (x1 - x0) * t, z] : [z, x0 + (x1 - x0) * t]);
  const n = Math.max(2, Math.round(len / 0.3));
  for (let i = 0; i <= n; i++) pole(g, 0.035, 0.035, 0.72, c, at(i / n)[0], y, at(i / n)[1], { n: 5 });
  const [mx, mz] = at(0.5);
  for (const [h, t] of [[0.72, 0.08], [0.08, 0.05]]) cube(g, along === "x" ? len + 0.08 : t, 0.07, along === "x" ? t : len + 0.08, c, mx, y + h, mz);
};
const pot = (g: THREE.Object3D, x: number, y: number, z: number, flower: C, s = 1) => {
  turned(g, [[0, 0], [0.13 * s, 0], [0.19 * s, 0.24 * s], [0.21 * s, 0.24 * s], [0.19 * s, 0.29 * s], [0, 0.27 * s]], 0xb5613c, x, y, z);
  lump(g, 0.25 * s, 0x2f6b2c, 0x6fae48, x, y + 0.46 * s, z, [1, 0.9, 1], LEAF, 1);
  for (let i = 0; i < 5; i++) ball(g, 0.055 * s, flower, x + Math.cos(i * 1.3) * 0.19 * s, y + (0.52 + (i % 3) * 0.07) * s, z + Math.sin(i * 1.3) * 0.19 * s, [1, 1, 1], { n: 5 });
};
/** A water jar (tempayan), brown glaze with a paler neck, and its wooden lid. */
const jar = (g: THREE.Object3D, x: number, y: number, z: number, s = 1) => {
  turned(g, [[0, 0], [0.24 * s, 0], [0.4 * s, 0.34 * s], [0.38 * s, 0.58 * s], [0.25 * s, 0.76 * s], [0.29 * s, 0.84 * s], [0, 0.82 * s]], 0x6e3f24, x, y, z, GLOSS, 0xb07a45);
  pole(g, 0.27 * s, 0.27 * s, 0.05, TIMBER, x, y + 0.84 * s, z, { n: 12 });
  ball(g, 0.05, DARK, x, y + 0.92 * s, z, [1, 1, 1], { n: 6 });
};
const selipar = (g: THREE.Object3D, x: number, y: number, z: number, c: C, ry: number) => {
  for (const s of [-1, 1]) ball(g, 0.11, c, x + s * 0.09 * Math.cos(ry), y + 0.02, z - s * 0.09 * Math.sin(ry), [0.55, 0.22, 1.2], { n: 7, rot: [0, ry, 0] });
};
/** A TV aerial on the roof. */
const aerial = (g: THREE.Object3D, x: number, y: number, z: number) => {
  pole(g, 0.03, 0.03, 1.9, GREY, x, y, z, { n: 5 });
  cube(g, 1.1, 0.04, 0.04, 0xc8ccd0, x, y + 1.8, z);
  for (let i = 0; i < 6; i++) cube(g, 0.025, 0.025, 0.75 - i * 0.07, 0xc8ccd0, x - 0.5 + i * 0.2, y + 1.82, z);
};

/**
 * Biru's home: a concrete ground floor with a painted dado, timber above under a clay-tile roof, a veranda, a porch over
 * the steps, and a kitchen with a zinc roof at the end the camera sees. 8 m wide, 5 m deep, front toward +z.
 */
const houseConcrete = (g: THREE.Object3D, accent: C, k: number) => {
  const M = -k * 1.05; // the main body, off centre: the kitchen fills the other end
  cube(g, 8.2, 0.34, 5.1, 0xa08c6e, 0, 0, 0, { r: 0.03 });
  cube(g, 8, 2.35, 4.9, CREAM, 0, 0.34, 0, { r: 0.03, top: 0xf3dcae });
  cube(g, 8.04, 0.7, 4.94, accent, 0, 0.34, 0);
  // upstairs
  cube(g, 6.2, 0.14, 5.3, WHITE, M, 2.69, 0);
  cube(g, 5.9, 2.25, 4, 0xb98552, M, 2.83, -0.45, { m: WOOD, lie: true });
  for (const s of [-1, 1]) for (const z of [-2.45, 1.55]) cube(g, 0.16, 2.25, 0.16, DARK, M + s * 2.95, 2.83, z);
  cube(g, 6.1, 0.1, 1.55, TIMBER, M, 2.8, 2.3, { m: WOOD });
  rail(g, M - 3, M + 3, 2.9, 3.02, WHITE);
  for (const s of [-1, 1]) rail(g, 1.6, 3.02, 2.9, M + s * 3, WHITE, "z"), cube(g, 0.14, 2.3, 0.14, WHITE, M + s * 3, 2.8, 3.0);
  gable(g, 6.1, 5.7, M, 5.08, 0.25, 1.95, TILE, 0xc8683f, accent, 0.45);
  window_(g, M - 1.9, 3.5, 1.57, 0, 0.8, 1.05, accent);
  window_(g, M + 1.9, 3.5, 1.57, 0, 0.8, 1.05, accent);
  door(g, M, 2.9, 1.58, 0x7a4a2c);
  // the ground floor: door behind the porch, louvred windows, pillars under the veranda
  door(g, 0, 0.34, 2.47, 0x6a8f7a);
  for (const x of [-2.9, -1.5, 1.5, 2.9]) window_(g, x, 1.2, 2.46, 0, 0.9, 1.05);
  for (const x of [M - 2.9, M + 2.9]) pole(g, 0.13, 0.13, 2.35, WHITE, x, 0.34, 2.95, { n: 10 });
  // the ends of the house, which is what the camera sees: windows up and down, the kitchen's lean-to roof, the water tank
  window_(g, M + k * 2.96, 3.55, -1.2, k * (Math.PI / 2), 0.8, 1, accent);
  window_(g, M + k * 2.96, 3.55, 0.4, k * (Math.PI / 2), 0.8, 1, accent);
  for (const z of [-1.4, 1.1]) window_(g, k * 4.02, 1.25, z, k * (Math.PI / 2), 1, 0.95);
  cube(g, 2.6, 0.09, 5.6, 0xc9bda4, k * 3.2, 2.95, 0, { m: ZINC, rot: [0, 0, -k * 0.16] });
  cube(g, 0.9, 0.09, 1.7, RUST, k * 3.3, 2.98, -1.1, { m: ZINC, rot: [0, 0, -k * 0.16] }); // a patch where it rusted through
  for (const s of [-1, 1]) cube(g, 0.08, 0.5, 0.08, GREY, k * 2.7 + s * 0.4, 3, -1.9);
  pole(g, 0.5, 0.5, 0.85, 0x6f97a0, k * 2.8, 3.45, -1.9, { n: 14, m: GLOSS });
  aerial(g, M - k * 1.5, 6.6, 0.4);
  cube(g, 0.75, 0.5, 0.3, 0xe8e6de, k * 4.15, 2.3, -0.2, { r: 0.05, rot: [0, Math.PI / 2, 0] }); // air conditioner
  cube(g, 0.3, 0.42, 0.12, 0x9fa8a6, -2.2, 1.5, 2.52); // the electricity meter
  // the porch: three steps between low walls, a little roof on two posts
  for (let i = 0; i < 3; i++) cube(g, 1.7, 0.14, 0.5, 0xb9ad9c, 0, 0.02 + i * 0.13, 4.55 - i * 0.55, { r: 0.02 });
  for (const s of [-1, 1]) cube(g, 0.16, 0.5, 1.75, CREAM, s * 0.95, 0, 4.0, { r: 0.03 }), pole(g, 0.06, 0.06, 2.05, WHITE, s * 0.95, 0.5, 4.7, { n: 6 });
  cube(g, 2.3, 0.08, 2.1, 0xc8683f, 0, 2.55, 4.05, { m: TILE, rot: [0.16, 0, 0] });
  mesh(g, new THREE.SphereGeometry(0.12, 8, 6), GLOW, 0.8, 2.15, 2.62);
  pool(g, 0, 0.06, 4.6, 3.4);
  selipar(g, -0.4, 0.3, 3.6, 0x3f78d8, 0.3);
  selipar(g, 0.25, 0.17, 4.1, 0xd98a3a, -0.4);
  [0xe85a8a, 0xf2b83a, 0xf4eee0].forEach((f, i) => pot(g, -3.6 + i * 0.75, 0, 2.85, f, 1.1));
  [0xf2b83a, 0xe85a8a].forEach((f, i) => pot(g, 2.0 + i * 0.8, 0, 2.85, f, 1.2));
};

/**
 * Kuning's home: all timber, raised on posts (rumah tiang) under a steep zinc roof, a roofed veranda (serambi) reached by
 * wooden stairs, firewood and jars in the shade underneath, a lower kitchen at the end the camera sees. Same block as Biru's.
 */
const houseStilts = (g: THREE.Object3D, accent: C, k: number) => {
  const M = -k * 1.05;
  const F = 1.55; // the floor
  for (const x of [-2.8, 0, 2.8]) for (const z of [-2.2, 0.2, 2.8]) pole(g, 0.26, 0.2, 0.3, 0xb7a587, M + x, 0, z, { n: 8 }), cube(g, 0.2, F - 0.25, 0.2, DARK, M + x, 0.25, z);
  for (const x of [2.3, 3.9]) for (const z of [-2.2, 1.6]) pole(g, 0.24, 0.19, 0.3, 0xb7a587, k * x, 0, z, { n: 8 }), cube(g, 0.17, 1.0, 0.17, DARK, k * x, 0.25, z);
  for (const z of [-2.2, 0.2, 2.8]) cube(g, 6, 0.18, 0.14, DARK, M, F - 0.22, z);
  cube(g, 6.2, 0.12, 5.6, TIMBER, M, F, 0.35, { m: WOOD });
  cube(g, 5.8, 2.2, 4, 0xa8703f, M, F + 0.12, -0.45, { m: WOOD, top: 0xbd8450 });
  for (const s of [-1, 1]) for (const z of [-2.45, 1.55]) cube(g, 0.18, 2.2, 0.18, DARK, M + s * 2.9, F + 0.12, z);
  cube(g, 5.9, 0.12, 4.1, WHITE, M, F + 0.12, -0.45);
  // the serambi
  for (const s of [-1, 1]) {
    rail(g, s * 0.95, M + s * 3, F + 0.12, 3.05, WHITE); // open where the stairs come up
    rail(g, 1.6, 3.05, F + 0.12, M + s * 3, WHITE, "z");
    cube(g, 0.14, 2.2, 0.14, DARK, M + s * 3, F + 0.12, 3.05);
    cube(g, 0.14, 2.2, 0.14, DARK, s * 0.95, F + 0.12, 3.05);
  }
  for (let i = 0; i < 20; i++) cube(g, 0.05, 0.24, 0.04, WHITE, M - 2.85 + i * 0.3, F + 2.05, 3.05, { rot: [0, 0, i % 2 ? 0.5 : -0.5] }); // lattice under the eaves
  gable(g, 6, 5.7, M, F + 2.3, 0.3, 2.55, ZINC, 0xb9786a, WHITE, 0.5);
  window_(g, M - 1.95, F + 0.75, 1.57, 0, 0.8, 1.15, accent);
  window_(g, M + 1.95, F + 0.75, 1.57, 0, 0.8, 1.15, accent);
  door(g, 0, F + 0.12, 1.58, accent);
  for (const z of [-1.4, 0.5]) window_(g, M + k * 2.92, F + 1.0, z, k * (Math.PI / 2), 0.75, 0.95, accent);
  // the kitchen: lower, weathered boards, an old zinc roof with patches and a smoke pipe
  cube(g, 2.2, 0.1, 4.2, TIMBER, k * 3.05, 1.2, -0.3, { m: WOOD });
  cube(g, 2.05, 1.75, 4, 0xb3a28c, k * 3.05, 1.3, -0.3, { m: WOOD });
  for (const z of [-1.4, 0.6]) window_(g, k * 4.1, 1.85, z, k * (Math.PI / 2), 0.75, 0.75, 0x8fae9a);
  cube(g, 2.75, 0.09, 5, 0xcfc2a6, k * 3.2, 3.2, -0.2, { m: ZINC, rot: [0, 0, -k * 0.24] });
  cube(g, 0.9, 0.09, 1.5, RUST, k * 3.0, 3.29, 0.8, { m: ZINC, rot: [0, 0, -k * 0.24] });
  cube(g, 0.7, 0.09, 1.2, 0x9a5238, k * 3.7, 3.12, -1.5, { m: ZINC, rot: [0, 0, -k * 0.24] });
  pole(g, 0.11, 0.11, 1.0, 0x77716c, k * 2.75, 3.2, -1.7, { n: 8 });
  aerial(g, M + k * 1.6, F + 4.2, 0.2);
  // in the shade underneath: firewood, jars, a chicken basket
  for (let r = 0; r < 4; r++) for (let i = 0; i < 9 - r; i++) pole(g, 0.085, 0.085, 1.1, i % 3 ? 0x8a6243 : 0x6b4a33, M - k * 1.4 + (i - (8 - r) / 2) * 0.18, 0.1 + r * 0.16 - 0.55 + 0.08, 1.9, { n: 6, rot: [Math.PI / 2, 0, 0] });
  jar(g, k * 3.1, 0, 1.0, 1);
  jar(g, k * 3.5, 0, 0.1, 0.75);
  // wooden stairs with a rail each side
  for (let i = 0; i < 6; i++) cube(g, 1.7, 0.08, 0.34, TIMBER, 0, 0.16 + i * 0.26, 4.72 - i * 0.29, { m: WOOD, lie: true });
  for (const s of [-1, 1]) {
    cube(g, 0.1, 0.22, 2.35, DARK, s * 0.88, 0.68, 3.98, { rot: [0.73, 0, 0] });
    cube(g, 0.07, 0.07, 2.35, WHITE, s * 0.92, 1.5, 3.98, { rot: [0.73, 0, 0] });
    for (const [z, y] of [[4.75, 0], [3.95, 0.7], [3.15, 1.4]]) cube(g, 0.09, 1.0, 0.09, DARK, s * 0.92, y, z);
  }
  mesh(g, new THREE.SphereGeometry(0.12, 8, 6), GLOW, 1.0, F + 1.9, 2.9);
  pool(g, 0, 0.06, 4.6, 3.4);
  selipar(g, -0.35, 0.24, 4.7, 0xe8e6de, 0.2);
  selipar(g, 0.4, 0.5, 4.42, 0x4f9a6a, -0.3);
  [0xe85a8a, 0xf2b83a, 0xe85a8a].forEach((f, i) => pot(g, 1.6 + i * 0.85, 0, 3.0, f, 1.15));
  [0xf4eee0, 0xe0793a].forEach((f, i) => pot(g, -3.4 + i * 0.85, 0, 3.0, f, 1.1));
};

// ---------------------------------------------------------------- the yard

/** Blue against yellow: tells apart for colour-blind players too, and red stays free for hazards. */
export const TEAM_COLORS = [0x4f8fe8, 0xffc53d];
export const TEAM_NAMES = ["Biru", "Kuning"];
/** Each team's hat, a second cue besides the colour: a wide conical terendak (Biru) or a songkok (Kuning). */
export function hat(team: number): THREE.Mesh {
  const c = tone(TEAM_COLORS[team]).offsetHSL(0, 0.05, team ? -0.06 : 0.06);
  const m = clay(0xffffff, { roughness: 0.6, vertexColors: true, bump: 0 });
  // turned like a pot, in the chest's space (its origin is the hips): woven rings on the terendak, a velvet band on the songkok
  const rows = team
    ? [[0.088, 0], [0.093, 0.004], [0.092, 0.03], [0.091, 0.031], [0.085, 0.112], [0.078, 0.12], [0, 0.123]]
    : [[0.1, 0.012], [0.3, -0.036], [0.312, -0.032], [0.3, -0.024], ...Array.from({ length: 11 }, (_, i) => [0.28 * (1 - i / 11) + (i % 2 ? 0.004 : 0), 0.0 + (i / 11) * 0.15 - (i % 2 ? 0.004 : 0)]), [0.014, 0.158], [0, 0.172]];
  const geo = new THREE.LatheGeometry(rows.map(([r, y]) => new THREE.Vector2(r, y)), 28);
  const n = geo.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const row = i % rows.length;
    const k = team ? (row === 1 || row === 2 ? 0.7 : 1) : row > 3 && row % 2 ? 0.86 : 1.04;
    col.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const o = new THREE.Mesh(geo, m);
  o.scale.z = team ? 1.22 : 1; // a songkok is as long as the head
  o.position.set(0, team ? 0.782 : 0.79, team ? 0.004 : 0);
  o.rotation.x = team ? -0.06 : 0;
  o.castShadow = o.receiveShadow = true;
  return o;
}

/** A coop (reban): rough posts and chicken wire round a straw floor, a raised slatted hutch with nest boxes, feed and water, and a mat in the team colour at the gate. */
const coop = (g: THREE.Object3D, team: number) => {
  const { x: cx, z: cz, s } = PENS[team];
  const r = rng(team + 3);
  // straw, scattered: an uneven floor and loose stalks
  mesh(g, dye(new THREE.ShapeGeometry(blob(1, 5)).rotateX(-Math.PI / 2), 0xd9b768), V, 0, 0.03, 0).scale.set(PEN_W / 2 - 0.05, 1, PEN_D / 2 - 0.05);
  for (let i = 0; i < 90; i++) cube(g, 0.3 + r() * 0.2, 0.015, 0.025, i % 3 ? 0xe9cf86 : 0xb8924a, (r() - 0.5) * (PEN_W - 0.5), 0.035, (r() - 0.5) * (PEN_D - 0.4), { rot: [0, r() * 3.1, 0] });
  // the fence, from the same boxes the game collides with (these are in world space: take away the coop's own offset)
  for (const b of BOXES) {
    if (Math.abs(b.x - cx) > PEN_W / 2 + 0.2 || Math.abs(b.z - cz) > PEN_D / 2 + 0.2 || (b.w === HUTCH.w && b.d === HUTCH.d)) continue;
    const [bx, bz, alongX] = [b.x - cx, b.z - cz, b.w > b.d];
    const len = Math.max(b.w, b.d);
    const w = mesh(g, metres(new THREE.PlaneGeometry(len, 0.86)), WIRE, bx, 0.46, bz, [0, alongX ? 0 : Math.PI / 2, 0]);
    w.castShadow = false;
    for (const y of [0.1, 0.88]) cube(g, alongX ? len + 0.1 : 0.07, 0.07, alongX ? 0.07 : len + 0.1, 0x9c7650, bx, y, bz);
    const n = Math.max(1, Math.round(len / 0.95));
    for (let i = 0; i <= n; i++) {
      const t = (i / n - 0.5) * len;
      pole(g, 0.075, 0.06, 1.05 + r() * 0.14, 0x7d5b3c, bx + (alongX ? t : 0), 0, bz + (alongX ? 0 : t), { n: 6, rot: [(r() - 0.5) * 0.08, 0, (r() - 0.5) * 0.08], top: 0xa9825a });
    }
  }
  // the hutch on short legs: slats, a dark doorway with a ramp, nest boxes, a rusty roof
  const hx = -s * HUTCH.off;
  for (const dx of [-0.6, 0.6]) for (const dz of [-0.85, 0.85]) cube(g, 0.1, 0.35, 0.1, DARK, hx + dx, 0, dz);
  cube(g, HUTCH.w, 0.95, HUTCH.d, 0xa67c50, hx, 0.32, 0, { m: WOOD });
  cube(g, 0.06, 0.6, 0.55, 0x2a2026, hx + s * 0.69, 0.38, 0.45);
  for (let i = 0; i < 5; i++) cube(g, 0.05, 0.62, 0.05, 0xd9b98a, hx + s * 0.72, 0.42, -0.75 + i * 0.19);
  cube(g, 0.75, 0.05, 0.42, TIMBER, hx + s * 0.98, 0.16, 0.45, { rot: [0, 0, -s * 0.5] });
  for (const z of [-0.5, 0, 0.5]) ball(g, 0.08, 0xf6e8cf, hx + s * 0.2, 1.36, z, [1, 1.25, 1], { n: 7 }); // eggs on the shelf under the roof
  for (const dz of [-0.9, 0.9]) cube(g, 0.08, 0.5, 0.08, DARK, hx + s * 0.6, 1.25, dz), cube(g, 0.08, 0.22, 0.08, DARK, hx - s * 0.6, 1.25, dz);
  cube(g, 2.0, 0.07, 2.5, 0xcbbfa6, hx, 1.62, 0, { m: ZINC, rot: [0, 0, s * 0.2] });
  cube(g, 0.8, 0.07, 0.9, RUST, hx + s * 0.3, 1.72, 0.7, { m: ZINC, rot: [0, 0, s * 0.2] });
  // feed in half a tyre, water in a blue drinker
  mesh(g, dye(new THREE.TorusGeometry(0.24, 0.07, 6, 16), 0x3a363a), V, s * 0.3, 0.07, -PEN_D / 2 + 0.45, [Math.PI / 2, 0, 0]);
  mesh(g, dye(new THREE.CircleGeometry(0.22, 12), 0xe0b04a), V, s * 0.3, 0.07, -PEN_D / 2 + 0.45, [-Math.PI / 2, 0, 0]);
  turned(g, [[0, 0], [0.24, 0], [0.24, 0.07], [0.15, 0.09], [0.15, 0.36], [0.05, 0.46], [0, 0.46]], 0x4f93b8, s * 0.3, 0.03, PEN_D / 2 - 0.45, GLOSS);
  // the team mat outside the gate and the team pennants over the hutch
  const mat = mesh(g, dye(new THREE.ShapeGeometry(blob(1, team + 1)).rotateX(-Math.PI / 2), tone(TEAM_COLORS[team])), V, s * (PEN_W / 2 + 0.95), 0.035, 0);
  mat.scale.setScalar(GATE / 2 + 0.3);
  pole(g, 0.04, 0.04, 2.9, 0xd9b98a, hx - s * 0.75, 0, -1.05, { n: 6 });
  for (let i = 0; i < 3; i++) cube(g, 0.75 - i * 0.2, 0.17, 0.03, tone(TEAM_COLORS[team]), hx - s * 0.75 + s * (0.4 - i * 0.1), 2.72 - i * 0.17, -1.05);
};

/** A balai: an open hut, a two-tier tile roof on four posts, a carved fringe, a bench. The roof is one mesh named "roof" (the game fades it). */
const hut = () => {
  const g = new THREE.Group();
  const R = BALAI_R;
  for (const dx of [-R, R]) for (const dz of [-R, R]) pole(g, 0.2, 0.16, 0.2, 0xb7a587, dx, 0, dz), cube(g, 0.18, 2.5, 0.18, DARK, dx, 0.1, dz);
  for (const s of [-R, R]) cube(g, R * 2 + 0.5, 0.15, 0.14, TIMBER, 0, 2.5, s), cube(g, 0.14, 0.15, R * 2 + 0.5, TIMBER, s, 2.5, 0);
  cube(g, 1.9, 0.08, 0.5, 0xb98552, 0, 0.45, -0.95, { m: WOOD, lie: true });
  for (const s of [-0.8, 0.8]) cube(g, 0.1, 0.45, 0.4, DARK, s, 0, -0.95);
  const roof = new THREE.Group();
  const M = TILE.clone();
  M.onBeforeCompile = TILE.onBeforeCompile;
  M.customProgramCacheKey = TILE.customProgramCacheKey;
  M.transparent = true;
  const tier = (r: number, h: number, y: number, r1: number) => {
    const geo = new THREE.CylinderGeometry(r1 * Math.SQRT2, r * Math.SQRT2, h, 4, 1).rotateY(Math.PI / 4);
    mesh(roof, dye(metres(geo), 0xc8683f), M, 0, y + h / 2, 0);
  };
  tier(R + 0.75, 0.75, 2.62, 0.95);
  tier(1.15, 0.75, 3.5, 0.06);
  const n = 14;
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) for (const f of [0, 1]) {
    const t = ((i + 0.5) / n - 0.5) * (R + 0.72) * 2;
    const [x, z] = f ? [t, s * (R + 0.72)] : [s * (R + 0.72), t];
    mesh(roof, dye(metres(new THREE.ConeGeometry(0.13, 0.2, 4)), WHITE), M, x, 2.56, z, [Math.PI, 0, 0]);
  }
  const one = bake(roof).children[0] as THREE.Mesh;
  one.name = "roof";
  g.add(one);
  return bake(g);
};

/** A roadside stall (gerai), its counter toward +x: striped awning, bananas on a line, coconuts and durians, a sign, a little charcoal grill at the end. */
const stall = (g: THREE.Object3D, seed: number) => {
  const r = rng(seed);
  cube(g, 0.9, 0.95, 2.7, 0xb98552, 0.4, 0, 0, { m: WOOD });
  cube(g, 1.05, 0.07, 2.85, 0xd9b98a, 0.42, 0.95, 0, { m: WOOD, lie: true });
  for (const x of [-0.85, 0.85]) for (const z of [-1.4, 1.4]) pole(g, 0.05, 0.05, x > 0 ? 2.15 : 2.5, 0xc9a86a, x, 0, z, { n: 6 });
  for (let i = 0; i < 10; i++) {
    cube(g, 2.5, 0.05, 0.33, i % 2 ? 0x4f9a6a : WHITE, 0, 2.3, -1.485 + i * 0.33, { rot: [0, 0, -0.2] });
    mesh(g, dye(new THREE.CircleGeometry(0.165, 8, Math.PI, Math.PI), i % 2 ? 0x4f9a6a : WHITE), V, 1.23, 2.07, -1.485 + i * 0.33, [0, Math.PI / 2, 0]);
  }
  for (let i = 0; i < 9; i++) ball(g, 0.15, i % 3 ? 0x6fa040 : 0x9aa648, 0.35 + (i % 2) * 0.26, 1.13 + (i > 5 ? 0.2 : 0), -1.15 + (i % 6) * 0.22, [1, 1.1, 1], { n: 8 }); // green coconuts
  for (let i = 0; i < 5; i++) mesh(g, dye(new THREE.IcosahedronGeometry(0.16, 1), 0x8a9440, 0xb5b04e), V, 0.4 + r() * 0.2, 1.15, 0.45 + i * 0.2, [i, i, 0]).scale.set(1, 1.2, 1); // durians
  for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) mesh(g, dye(new THREE.CapsuleGeometry(0.035, 0.17, 2, 5), 0xf0c63a), V, 0.75 + (k % 2) * 0.05, 1.78 + (k > 1 ? 0.12 : 0), -0.95 + i * 0.6 + (k % 2) * 0.07 - 0.03, [0.3 - (k % 2) * 0.6, 0, 0.25]); // hands of bananas
  cube(g, 0.06, 0.42, 1.5, 0xf2e2b8, 0.9, 0.36, -0.2);
  for (let i = 0; i < 4; i++) cube(g, 0.02, 0.06, 0.9 - (i % 2) * 0.3, 0x6b4a33, 0.94, 0.44 + i * 0.08, -0.2); // the writing, too small to read
  cube(g, 0.45, 0.6, 0.5, 0x5a5560, -0.55, 0, 1.0); // the grill
  cube(g, 0.4, 0.04, 0.45, 0xd9622e, -0.55, 0.6, 1.0);
  for (let i = 0; i < 4; i++) cube(g, 0.5, 0.03, 0.035, 0xa8683a, -0.55, 0.66, 0.85 + i * 0.1);
  pole(g, 0.16, 0.18, 0.42, 0xd8483a, -0.5, 0, -0.5, { n: 10 }); // plastic stools
  pole(g, 0.16, 0.18, 0.42, 0x4f93b8, -0.55, 0, 0.1, { n: 10 });
};

/** A well: a stone ring, two posts, a little roof, a bucket on a rope. */
const well = () => {
  const g = new THREE.Group();
  turned(g, [[0.82, 0], [0.8, 0.75], [0.62, 0.75], [0.62, 0.3], [0, 0.3]], 0xa08c6e, 0, 0, 0, V, 0xc9b48e);
  mesh(g, dye(new THREE.CircleGeometry(0.62, 18), 0x24414a), GLOSS, 0, 0.45, 0, [-Math.PI / 2, 0, 0]);
  for (let i = 0; i < 26; i++) cube(g, 0.24, 0.17, 0.08, i % 3 ? 0xb7a27e : 0x957f60, Math.cos((i / 13) * Math.PI * 2) * 0.79, 0.12 + Math.floor(i / 13) * 0.3, Math.sin((i / 13) * Math.PI * 2) * 0.79, { rot: [0, Math.PI / 2 - (i / 13) * Math.PI * 2, 0], r: 0.03 });
  for (const s of [-1, 1]) cube(g, 0.12, 1.9, 0.12, DARK, s * 0.75, 0.1, 0);
  pole(g, 0.07, 0.07, 1.6, TIMBER, 0, 0.85, 0, { rot: [0, 0, Math.PI / 2] });
  for (const s of [-1, 1]) cube(g, 2.0, 0.06, 0.85, 0xa67c50, 0, 2.05, s * 0.33, { m: WOOD, rot: [s * 0.6, 0, 0] });
  cable(g, [0.1, 1.6, 0], [0.1, 1.05, 0], 0, 0xd9c79a, 0.02);
  pole(g, 0.13, 0.17, 0.26, 0x7c8b92, 0.1, 0.8, 0, { n: 10 });
  return g;
};

/** A kapcai (the family's little motorbike), front toward +z, leaning on its stand. */
const kapcai = (g: THREE.Object3D, c: C) => {
  for (const z of [-0.58, 0.58]) {
    mesh(g, dye(new THREE.TorusGeometry(0.27, 0.06, 7, 18), 0x2e2a30), V, 0, 0.33, z, [0, Math.PI / 2, 0]);
    pole(g, 0.06, 0.06, 0.14, 0xb9c0c4, 0, 0.26, z, { rot: [0, 0, Math.PI / 2] });
    mesh(g, dye(new THREE.TorusGeometry(0.33, 0.045, 5, 10, 1.7), c), GLOSS, 0, 0.35, z, [0, Math.PI / 2, 0.75]);
  }
  cube(g, 0.2, 0.3, 0.55, 0x55525c, 0, 0.3, 0, { r: 0.05 }); // the engine
  cube(g, 0.24, 0.26, 0.75, c, 0, 0.55, -0.35, { m: GLOSS, r: 0.09 });
  cube(g, 0.34, 0.5, 0.1, WHITE, 0, 0.35, 0.3, { m: GLOSS, r: 0.04, rot: [-0.35, 0, 0] }); // leg shield
  cube(g, 0.26, 0.1, 0.72, 0x2e2a30, 0, 0.8, -0.28, { r: 0.05 });
  pole(g, 0.045, 0.045, 0.75, 0xb9c0c4, 0, 0.4, 0.46, { rot: [-0.35, 0, 0] });
  cube(g, 0.68, 0.05, 0.05, 0x2e2a30, 0, 1.04, 0.32);
  ball(g, 0.1, 0xfff1c0, 0, 0.94, 0.42, [1, 1, 0.7], { n: 8, m: GLOSS });
  for (const s of [-1, 1]) pole(g, 0.01, 0.01, 0.2, 0xb9c0c4, s * 0.24, 1.06, 0.3, { n: 4 }), ball(g, 0.055, 0x9fb4be, s * 0.25, 1.28, 0.3, [1, 0.8, 0.4], { n: 6, m: GLOSS });
  mesh(g, dye(new THREE.CylinderGeometry(0.17, 0.19, 0.34, 9), 0xc9a060), V, 0, 0.98, -0.66); // a basket on the rack
};

/** The street's lamp and its electricity: timber poles on the west, telephone poles on the east, wires sagging from pole to pole, one drop to each house. */
const wires = (g: THREE.Object3D) => {
  const H = 6.6;
  const T = 5.6;
  const P = POLE_X;
  const zs = [-POLE_Z[2] * 2, ...POLE_Z, POLE_Z[2] * 2]; // the outer two stand off the screen: only their wires show
  const [arm, tarm] = [[-0.75, -0.28, 0.28, 0.75], [-0.35, 0.35]];
  zs.forEach((z, i) => {
    pole(g, 0.17, 0.11, H + 0.35, 0x6f5840, -P, 0, z, { n: 9, top: 0x9a8468 });
    cube(g, 1.8, 0.13, 0.13, DARK, -P, H - 0.12, z);
    cube(g, 1.2, 0.1, 0.1, DARK, -P, H - 0.95, z);
    for (const s of [-1, 1]) cube(g, 0.05, 0.75, 0.05, GREY, -P + s * 0.26, H - 0.75, z + 0.07, { rot: [0, 0, -s * 0.75] }); // braces
    for (const dx of arm) turned(g, [[0, 0], [0.06, 0], [0.09, 0.05], [0.05, 0.08], [0.08, 0.13], [0.04, 0.18], [0, 0.18]], 0xf4eee0, -P + dx, H + 0.01, z, GLOSS); // white insulators
    cube(g, 0.3, 0.2, 0.02, 0xf2c84b, -P, 1.7, z + 0.16); // the danger plate
    pole(g, 0.14, 0.09, T + 0.3, 0x86705a, P, 0, z, { n: 8, top: 0xa8947a });
    cube(g, 0.95, 0.1, 0.1, DARK, P, T - 0.1, z);
    for (const dx of tarm) pole(g, 0.05, 0.04, 0.13, 0x4a6b58, P + dx, T, z, { n: 6 });
    const n = zs[i + 1];
    if (n === undefined) return;
    for (const dx of arm) cable(g, [-P + dx, H + 0.17, z], [-P + dx, H + 0.17, n], 0.55 + Math.abs(dx) * 0.12);
    cable(g, [-P, H - 0.85, z], [-P, H - 0.85, n], 0.75, 0x3a3438, 0.045);
    for (const dx of tarm) cable(g, [P + dx, T + 0.12, z], [P + dx, T + 0.12, n], 0.7 + dx * 0.2);
    cable(g, [P, T - 0.35, z], [P, T - 0.35, n], 0.9, 0x3a3438, 0.048);
  });
  // the transformer, on the middle pole
  pole(g, 0.33, 0.33, 0.85, 0x8c979a, -P - 0.42, H - 2.3, 0, { n: 14 });
  pole(g, 0.35, 0.35, 0.08, 0x6d787c, -P - 0.42, H - 1.47, 0, { n: 14 });
  for (const s of [-0.14, 0.14]) turned(g, [[0.05, 0], [0.07, 0.06], [0.04, 0.1], [0.06, 0.15], [0, 0.2]], 0x7a4a34, -P - 0.42 + s, H - 1.4, 0, GLOSS), cable(g, [-P - 0.42 + s, H - 1.2, 0], [-P - 0.28 + s * 3, H + 0.1, 0], 0.06);
  for (let i = 0; i < 7; i++) cube(g, 0.03, 0.6, 0.12, 0x7b868a, -P - 0.42 + Math.cos(i) * 0.35, H - 2.15, Math.sin(i) * 0.35, { rot: [0, -i, 0] });
  cube(g, 0.32, 0.45, 0.2, 0xb9beb8, P, 1.3, 0.2, { r: 0.03 }); // the telephone box
  // street lamps lean over the road, one from each side
  for (const s of [-1, 1]) {
    pole(g, 0.035, 0.035, 1.5, GREY, -s * (P - 0.65), 4.05, s * -13, { n: 5, rot: [0, 0, Math.PI / 2 + s * 0.2] });
    cube(g, 0.55, 0.1, 0.24, GREY, -s * (P - 1.45), 4.95, s * -13, { r: 0.04 });
    mesh(g, new THREE.SphereGeometry(0.12, 8, 6), GLOW, -s * (P - 1.45), 4.93, s * -13).scale.set(1.7, 0.6, 0.8);
    pool(g, -s * (P - 1.45), 0.05, s * -13, 3.6);
  }
  // the stay wire, with its yellow guard, and the drops to the houses (the east one crosses the road)
  cable(g, [-P, H - 0.5, 13], [-P - 1.7, 0, 15.2], 0, GREY, 0.02);
  pole(g, 0.05, 0.05, 1.4, 0xf2c84b, -P - 1.44, 0.05, 14.86, { n: 5, rot: [0.33, 0, -0.26] });
  const roof = (t: number): V3 => [HOUSE_AT[t].x + (t ? -2.6 : 2.6), 4.35, HOUSE_AT[t].z + (t ? 0.8 : -0.8)];
  cable(g, [-P - 0.6, H - 0.85, -13], roof(0), 0.8);
  cable(g, [-P + 0.6, H - 0.85, 13], [P, T - 0.6, 13], 0.3);
  cable(g, [P, T - 0.6, 13], roof(1), 0.8);
  cable(g, [P, T - 0.5, -13], [-P, H - 1.6, -13], 0.3, 0x3a3438);
  cable(g, [-P, H - 1.6, -13], [roof(0)[0], roof(0)[1] - 0.25, roof(0)[2] + 0.5], 0.8, 0x3a3438);
};

// ---------------------------------------------------------------- plants

/** A long leaf that arches over: `len` long, `wid` wide, folded along the middle, root at the origin, pointing along +x and `lift` radians up. */
const frond = (len: number, wid: number, lift: number, droop: number, lo: C, hi: C, ry: number, y: number, split = false) => {
  const N = 7;
  const pos: number[] = [];
  const at = (i: number) => {
    const t = i / N;
    const a = lift - droop * t * t;
    return new THREE.Vector3(len * t * Math.cos(a * 0.8), y + len * t * Math.sin(a), 0);
  };
  for (let i = 0; i < N; i++) {
    const [p, q] = [at(i), at(i + 1)];
    const w = (t: number) => wid * Math.sin(Math.min(1, t * 1.5 + 0.12) * Math.PI * (t > 0.6 ? 0.5 + (t - 0.6) * 1.2 : 0.5));
    const [w0, w1] = [w(i / N), split ? w(i / N) * 0.35 : i === N - 1 ? 0.02 : w((i + 1) / N)];
    for (const s of [-1, 1]) {
      const A = [p.x, p.y, 0], B = [q.x, q.y, 0], c = [p.x, p.y - w0 * 0.35, s * w0], d = [q.x, q.y - w1 * 0.35, s * w1];
      pos.push(...(s > 0 ? [...A, ...c, ...B, ...B, ...c, ...d] : [...A, ...B, ...c, ...B, ...d, ...c]));
    }
  }
  const geo = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.rotateY(ry);
  geo.computeVertexNormals();
  return dye(geo, lo, hi);
};
const banana = () => {
  const g = new THREE.Group();
  for (const [x, z, s, a] of [[0, 0, 1, 0], [0.42, 0.2, 0.75, 1.1], [-0.3, 0.35, 0.6, 2.3]]) {
    pole(g, 0.15 * s, 0.1 * s, 1.7 * s, 0x8a9a52, x, 0, z, { top: 0xa9bf62, m: LEAF });
    for (let i = 0; i < 7; i++) mesh(g, frond(1.75 * s, 0.33 * s, 1.15 - (i % 3) * 0.22, 1.5, 0x4f8a35, 0x9ccb58, a + (i * Math.PI * 2) / 7, 1.6 * s), LEAF, x, 0, z);
  }
  for (let i = 0; i < 12; i++) mesh(g, dye(new THREE.CapsuleGeometry(0.04, 0.14, 2, 5), 0xc9cf4a), LEAF, 0.26 + Math.cos(i * 1.05) * 0.1, 1.15 + Math.floor(i / 6) * 0.16, Math.sin(i * 1.05) * 0.1, [0, 0, 0.3]);
  ball(g, 0.09, 0x7a2f4f, 0.28, 0.92, 0, [1, 1.5, 1], { n: 7, m: LEAF });
  return g;
};
const papaya = () => {
  const g = new THREE.Group();
  pole(g, 0.13, 0.08, 3, 0x9a8f74, 0, 0, 0, { top: 0xa9b07a, m: LEAF });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    mesh(g, frond(1.15, 0.05, 0.75 - (i % 2) * 0.4, 0.6, 0x8aa85a, 0x9cba62, a, 3), LEAF, 0, 0, 0);
    for (let k = -1; k <= 1; k++) mesh(g, frond(0.6, 0.16, 0.1, 0.7, 0x3f7a30, 0x7ab64c, a + k * 0.65, 3.0 + (i % 2 ? 0.25 : 0.62), true), LEAF, Math.cos(a) * 0.95, 0, -Math.sin(a) * 0.95);
  }
  for (let i = 0; i < 6; i++) ball(g, 0.12, i % 3 ? 0x6f9a3e : 0xe8a83a, Math.cos(i * 1.05) * 0.17, 2.72 - (i % 2) * 0.2, Math.sin(i * 1.05) * 0.17, [1, 1.45, 1], { n: 7, m: LEAF });
  return g;
};
/** A rambutan tree in fruit: a spreading crown of leafy lumps, dark below and bright on top. */
const rambutan = () => {
  const g = new THREE.Group();
  pole(g, 0.32, 0.2, 1.9, 0x6b5038, 0, 0, 0, { top: 0x8a6c4e });
  for (let i = 0; i < 4; i++) pole(g, 0.12, 0.07, 1.5, 0x7a5d42, Math.cos(i * 1.57) * 0.42, 1.5, Math.sin(i * 1.57) * 0.42, { rot: [Math.sin(i * 1.57) * 0.65, 0, -Math.cos(i * 1.57) * 0.65], n: 6 });
  const r = rng(8);
  lump(g, 1.25, 0x2f6529, 0x7db84e, 0, 3.7, 0, [1.05, 0.8, 1.05]);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const [x, z, y] = [Math.cos(a) * 1.25, Math.sin(a) * 1.25, 2.95 + (i % 3) * 0.22];
    lump(g, 0.85, 0x2c5f28, 0x6da844, x, y, z, [1, 0.8, 1]);
    for (let k = 0; k < 6; k++) {
      const b = a + (r() - 0.5) * 1.3;
      ball(g, 0.075, k % 3 ? 0xd23c34 : 0xe88a3a, Math.cos(b) * 1.92, y - 0.1 + r() * 0.4, Math.sin(b) * 1.92, [1, 1, 1], { n: 6, m: LEAF });
    }
  }
  return g;
};
/** A hibiscus bush in flower. */
const hibiscus = () => {
  const g = new THREE.Group();
  for (const [x, y, z, s] of [[0, 0.5, 0, 0.55], [0.42, 0.36, 0.12, 0.4], [-0.36, 0.38, 0.2, 0.42], [0.05, 0.36, -0.36, 0.4]]) lump(g, s, 0x2b5f2a, 0x74b04a, x, y, z);
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const h = 0.45 + (i % 4) * 0.16;
    const q = 0.62 - (h - 0.45) * 0.55;
    for (let k = 0; k < 4; k++) ball(g, 0.06, i % 3 ? 0xe8506a : 0xf6b4c0, Math.cos(a) * q + Math.cos(k * 1.57) * 0.055, h, Math.sin(a) * q + Math.sin(k * 1.57) * 0.055, [1, 0.6, 1], { n: 5, m: LEAF });
    ball(g, 0.035, 0xf2c84b, Math.cos(a) * q, h + 0.04, Math.sin(a) * q, [1, 1, 1], { n: 5, m: LEAF });
  }
  return g;
};
const fern = () => {
  const g = new THREE.Group();
  for (let i = 0; i < 9; i++) mesh(g, frond(0.75 + (i % 3) * 0.15, 0.09, 1.0 - (i % 2) * 0.3, 1.5, 0x33702c, 0x8fc552, (i / 9) * Math.PI * 2, 0.05, true), LEAF, 0, 0, 0);
  return g;
};

// ---------------------------------------------------------------- the ground

const RND = Float32Array.from({ length: 65536 }, rng(4)); // a table: the ground asks for this millions of times
const noise = (x: number, y: number) => {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = x - i;
  const v = y - j;
  const f = u * u * (3 - 2 * u);
  const g = v * v * (3 - 2 * v);
  const at = (a: number, b: number) => RND[((b & 255) << 8) | (a & 255)];
  return (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - g) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * g;
};
const fbm = (x: number, y: number) => noise(x, y) * 0.55 + noise(x * 2.1 + 7, y * 2.1) * 0.3 + noise(x * 4.3, y * 4.3 + 3) * 0.15;
/** An uneven round outline, radius about `r`: puddles, mats, straw. */
const blob = (r: number, seed: number) => {
  const pts = Array.from({ length: 30 }, (_, i) => {
    const a = (i / 30) * Math.PI * 2;
    const k = r * (0.95 + 0.07 * Math.sin(a * 3 + seed) + 0.05 * Math.sin(a * 5 + seed * 2.3));
    return new THREE.Vector2(Math.cos(a) * k, Math.sin(a) * k);
  });
  return new THREE.Shape(pts);
};
/** Where feet and wheels wore the grass away on the west side (the east is it turned round): swept yards [x, z, rx, rz], and paths [half width, x, z, x, z, ...]. */
const YARDS = [[-18.6, -11.6, 4.2, 4.6], [-10.2, -12.5, 4, 3.4], [-6.8, -12.4, 2.4, 1.8], [-21, 8.5, 3, 2.7], [-18.4, 14.4, 2, 1.8], [-5.4, 8.2, 2.6, 3], [-16.4, -3, 2.2, 3], [-8.4, 3.4, 1.3, 3.6]];
const PATHS = [
  [0.75, -17, -10, -14, -8.6, -9, -8.2, -2, -7.6],
  [1.15, -16.4, -2.4, -12, 0.4, -6, 0.6, -2, 0.2],
  [0.5, -18, -9, -18.6, -3, -20.6, 2, -21, 8],
  [0.55, -21, 9, -16, 9.8, -11, 9.4, -6, 9],
  [0.5, -18.4, 14, -16.5, 11.6, -14, 9.8],
  [0.5, -12.5, 9.6, -12.4, 15],
];
const [GW, GD] = [88, 68]; // the painted ground reaches past every edge of the screen
const wear = (x: number, z: number) => {
  let d = Math.abs(Math.abs(x) - ROAD) - 0.55; // the sandy shoulder of the road
  const wob = (fbm(x * 0.55 + 40, z * 0.55 + 40) - 0.5) * 1.9 + (noise(x * 2.6, z * 2.6) - 0.5) * 0.5;
  if (x > 0) (x = -x), (z = -z);
  for (const [a, b, rx, rz] of YARDS) d = Math.min(d, (Math.hypot((x - a) / rx, (z - b) / rz) - 1) * Math.min(rx, rz));
  for (const [w, ...p] of PATHS)
    for (let i = 0; i + 3 < p.length; i += 2) {
      const [ax, az, bx, bz] = p.slice(i, i + 4);
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
      d = Math.min(d, Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az)) - w);
    }
  return THREE.MathUtils.smoothstep(-(d + wob), -0.35, 0.45);
};
const CELL = 0.25;
const COLS = Math.round(GW / CELL) + 1;
let worn: Float32Array | undefined;
/** How bare the ground is at (x, z): 0 grass, 1 trodden sand. Worked out once, on a 25 cm grid. */
const bare = (x: number, z: number) => {
  if (!worn) {
    worn = new Float32Array(COLS * (Math.round(GD / CELL) + 1));
    for (let i = 0; i < worn.length; i++) worn[i] = wear((i % COLS) * CELL - GW / 2, Math.floor(i / COLS) * CELL - GD / 2);
  }
  const [u, v] = [(x + GW / 2) / CELL, (z + GD / 2) / CELL];
  const [i, j] = [Math.min(COLS - 2, Math.floor(u)), Math.min(worn.length / COLS - 2, Math.floor(v))];
  const [f, g, o] = [u - i, v - j, j * COLS + i];
  return (worn[o] * (1 - f) + worn[o + 1] * f) * (1 - g) + (worn[o + COLS] * (1 - f) + worn[o + COLS + 1] * f) * g;
};
const mixRgb = (a: number[], b: number[], k: number) => a.map((v, i) => v + (b[i] - v) * k);
/** The painted ground: uneven grass, swept sand, leaf litter, and a soft dark patch where each thing meets the earth. */
const groundMap = () => {
  const [W, H] = [2048, 1584];
  const [w, h] = [W / 2.75, H / 2.75].map(Math.round);
  const small = document.createElement("canvas");
  (small.width = w), (small.height = h);
  const sg = small.getContext("2d")!;
  const img = sg.createImageData(w, h);
  const [G1, G2, G3, S1, S2, S3] = [[92, 138, 52], [126, 166, 66], [70, 112, 46], [214, 180, 128], [190, 148, 100], [232, 204, 156]];
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const [x, z] = [(i / w - 0.5) * GW, (j / h - 0.5) * GD];
      const [n, q] = [fbm(x * 0.22, z * 0.22), noise(x * 1.4 + 9, z * 1.4)];
      const b = bare(x, z);
      const grass = mixRgb(mixRgb(G1, G2, THREE.MathUtils.smoothstep(n, 0.35, 0.68)), G3, (1 - n) * 0.5 + q * 0.18);
      const sand = mixRgb(mixRgb(S1, S2, THREE.MathUtils.smoothstep(fbm(x * 0.5 + 20, z * 0.5), 0.35, 0.7)), S3, q * 0.4);
      const c = mixRgb(grass, sand, b);
      const edge = b * (1 - b) * 0.55; // the trodden edge is darker and drier
      const o = (j * w + i) * 4;
      for (let k = 0; k < 3; k++) img.data[o + k] = c[k] * (1 - edge * [0.25, 0.32, 0.45][k]);
      img.data[o + 3] = 255;
    }
  sg.putImageData(img, 0, 0);
  const c = document.createElement("canvas");
  (c.width = W), (c.height = H);
  const g = c.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(small, 0, 0, W, H);
  const [px, py] = [(x: number) => (x / GW + 0.5) * W, (z: number) => (z / GD + 0.5) * H];
  const r = rng(77);
  g.lineWidth = 1.5;
  for (let i = 0; i < 26000; i++) {
    const [x, z] = [(r() - 0.5) * (HALF_W * 2 + 14), (r() - 0.5) * (HALF_D * 2 + 14)];
    const b = bare(x, z);
    if (b > 0.6) {
      if (i % 3) continue;
      g.fillStyle = ["#8a6a4488", "#f4e2bb99", "#6f8a3a77", "#a0704888"][i % 4]; // grit, and the odd dry leaf
      g.beginPath();
      g.ellipse(px(x), py(z), 1 + r() * 1.8, 1 + r(), r() * 3, 0, 7);
      g.fill();
    } else {
      g.strokeStyle = ["#a9c65a66", "#4a7a3266", "#c2d47055", "#3f6c2c66"][i % 4];
      g.beginPath();
      g.moveTo(px(x), py(z));
      g.lineTo(px(x) + (r() - 0.5) * 6, py(z) - 3 - r() * 6);
      g.stroke();
    }
  }
  // contact shade: soft and dark under everything that stands there
  const shade = (x: number, z: number, rx: number, rz: number, k: number) => {
    g.save();
    g.translate(px(x), py(z));
    g.scale((rx * W) / GW, (rz * H) / GD);
    const f = g.createRadialGradient(0, 0, 0.35, 0, 0, 1);
    f.addColorStop(0, `rgba(40,42,24,${k})`);
    f.addColorStop(1, "rgba(40,42,24,0)");
    g.fillStyle = f;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  };
  for (const d of DISCS) shade(d.x, d.z, d.r + (d.kind === "tree" || d.kind === "rambutan" ? 1.1 : 0.45), d.r + (d.kind === "tree" || d.kind === "rambutan" ? 1.1 : 0.45), 0.4);
  for (const b of BOXES) if (Math.min(b.w, b.d) > 0.5) shade(b.x, b.z, b.w * 0.75 + 0.5, b.d * 0.75 + 0.5, 0.5);
  // the vegetable plots: dark raised beds
  for (const p of PLOTS) for (let k = -1; k <= 1; k++) {
    g.fillStyle = "#6b4a30";
    g.beginPath();
    g.roundRect(px(p.x - p.w / 2), py(p.z + k * 0.9 - 0.32), (p.w * W) / GW, (0.64 * H) / GD, 8);
    g.fill();
    g.fillStyle = "#8a6440aa";
    g.fillRect(px(p.x - p.w / 2) + 4, py(p.z + k * 0.9 - 0.3), (p.w * W) / GW - 8, 5);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};
/** The road: sun-bleached tarmac, patched and cracked, its edges broken and half under sand, the centre line almost gone. */
const roadMap = () => {
  const [W, H, M] = [256, 2048, ROAD * 2 + 1.4]; // M: metres across, sand edge and all
  const c = document.createElement("canvas");
  (c.width = W), (c.height = H);
  const g = c.getContext("2d", { willReadFrequently: true })!; // its edges are read back below: keep it off the GPU
  const r = rng(31);
  const u = (x: number) => (x / M + 0.5) * W;
  g.fillStyle = "#8a7c67";
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 9000; i++) (g.fillStyle = ["#a3957d55", "#6a5e4e55", "#b0a08544", "#5a504444"][i % 4]), g.fillRect(r() * W, r() * H, 1 + r() * 3, 1 + r() * 3);
  for (const x of [-1.65, -0.55, 0.55, 1.65]) (g.fillStyle = "#5f544528"), g.fillRect(u(x) - 13, 0, 26, H); // where the wheels run
  for (let i = 0; i < 9; i++) (g.fillStyle = i % 2 ? "#75695799" : "#7f725e"), g.beginPath(), g.roundRect(u(-1.7 + r() * 2.6), i * 225 + r() * 90, 30 + r() * 40, 24 + r() * 36, 9), g.fill(); // patches
  g.strokeStyle = "#4a464499";
  for (let i = 0; i < 26; i++) {
    let [x, y] = [r() * W, r() * H];
    g.lineWidth = 0.8 + r();
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 7; k++) g.lineTo((x += (r() - 0.5) * 26), (y += 4 + r() * 18));
    g.stroke();
  }
  for (let y = 0; y < H; y += 74) for (let k = 0; k < 40; k++) if (r() < 0.62) (g.fillStyle = "#efe7d6b0"), g.fillRect(u(0) - 4 + r() * 6, y + k, 3 + r() * 2, 1.4); // worn dashes
  // the edges: eaten away unevenly, with sand blown over them
  const img = g.getImageData(0, 0, W, H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const e = ROAD + 0.12 - Math.abs((x / W - 0.5) * M) + (fbm((x < W / 2 ? 0 : 50) + x * 0.02, y * 0.035) - 0.5) * 1.1;
      const o = (y * W + x) * 4;
      const s = THREE.MathUtils.smoothstep(0.75 - e, 0, 0.8) * 0.75;
      [205, 172, 124].forEach((v, k) => (img.data[o + k] += (v - img.data[o + k]) * s));
      img.data[o + 3] = 255 * THREE.MathUtils.smoothstep(e, 0, 0.14);
    }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return { t, M };
};
/** Is (x, z) on open ground: off the road and clear of the walls? (Grass may grow round a post.) */
const open = (x: number, z: number) => Math.abs(x) > ROAD + 0.35 && !BOXES.some((b) => Math.abs(x - b.x) < b.w / 2 + 0.12 && Math.abs(z - b.z) < b.d / 2 + 0.12);

const ground = (scene: THREE.Object3D) => {
  const turf = new THREE.Mesh(new THREE.PlaneGeometry(GW, GD).rotateX(-Math.PI / 2), clay(0xffffff, { map: groundMap(), roughness: 0.95, sheen: 0, bump: 0.07 }));
  turf.receiveShadow = true;
  const { t, M } = roadMap();
  const road = new THREE.Mesh(new THREE.PlaneGeometry(M, GD).rotateX(-Math.PI / 2), clay(0xffffff, { map: t, roughness: 0.92, sheen: 0, bump: 0.05, transparent: true, depthWrite: false }));
  road.position.y = 0.02;
  road.renderOrder = -1; // under the puddles, marks and shadows, which are see-through too
  road.receiveShadow = true;
  scene.add(turf, road);

  // grass in clumps, thicker along the fence and round the feet of things; a few flowers; dry leaves on the sand
  const blade = (ry: number, lean: number, hgt: number) => {
    const [w, l] = [0.045, lean * hgt];
    const geo = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([-w, 0, 0, w, 0, 0, w * 0.7, hgt * 0.55, l * 0.35, -w, 0, 0, w * 0.7, hgt * 0.55, l * 0.35, -w * 0.7, hgt * 0.55, l * 0.35, -w * 0.7, hgt * 0.55, l * 0.35, w * 0.7, hgt * 0.55, l * 0.35, 0, hgt, l], 3));
    geo.rotateY(ry);
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(new Array(27).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); // lit like the ground it grows from
    return dye(geo, 0x6a9a3c, 0xb4d468);
  };
  const clump = mergeGeometries([0, 1.05, 2.1, 3.14, 4.2, 5.25].map((a, i) => blade(a, 0.4 + (i % 3) * 0.2, 0.26 + (i % 2) * 0.1)));
  const r = rng(7);
  const N = quality.lite ? 2600 : 4600;
  const tufts = new THREE.InstancedMesh(clump, GRASS, N);
  const tint = new THREE.Color();
  let n = 0;
  for (let tries = 0; n < N && tries < N * 8; tries++) {
    const [x, z] = [(r() - 0.5) * (HALF_W * 2 + 12), (r() - 0.5) * (HALF_D * 2 + 12)];
    const rim = Math.max(Math.abs(x) - HALF_W, Math.abs(z) - HALF_D); // over -1: by the fence
    const lush = rim > -1 || DISCS.some((d) => d.kind !== "post" && Math.hypot(d.x - x, d.z - z) < d.r + 0.55) ? 1 : fbm(x * 0.4, z * 0.4) - 0.12;
    if (!open(x, z) || bare(x, z) > 0.35 || r() > lush) continue;
    tufts.setMatrixAt(n, put(x, z, r() * 6.3, (rim > -1 ? 1.1 : 0.7) + r() * 0.7));
    tufts.setColorAt(n++, tint.setHSL(0.2 + r() * 0.08, 0.35, 0.7 + r() * 0.25));
  }
  tufts.count = n;
  tufts.receiveShadow = true;
  const F = 260;
  const flower = new THREE.InstancedMesh(mergeGeometries([0, 1.26, 2.5, 3.77, 5.0].map((a) => new THREE.CircleGeometry(0.05, 5).rotateX(-1.2).translate(0, 0.2, 0.05).rotateY(a))), clay(0xffffff, { sheen: 0, bump: 0, side: THREE.DoubleSide }), F);
  const leaves = new THREE.InstancedMesh(new THREE.CircleGeometry(0.1, 5).scale(1, 1, 0.5).rotateX(-1.45), clay(0xffffff, { sheen: 0, bump: 0, side: THREE.DoubleSide }), F);
  for (const [im, sandy, cols] of [[flower, false, [0xfff6e0, 0xf6d24a, 0xf4b8d0]], [leaves, true, [0xb5733a, 0xd09a4a, 0x8a5a34]]] as const) {
    let k = 0;
    for (let tries = 0; k < F && tries < 9000; tries++) {
      const [x, z] = [(r() - 0.5) * HALF_W * 2, (r() - 0.5) * HALF_D * 2];
      if (!open(x, z) || (sandy ? bare(x, z) < 0.5 : bare(x, z) > 0.2 || fbm(x * 0.3 + 60, z * 0.3) < 0.52)) continue;
      im.setMatrixAt(k, put(x, z, r() * 6.3, 0.9 + r() * 0.6, sandy ? 0.035 : 0));
      im.setColorAt(k++, tint.set(cols[k % 3]));
    }
    im.count = k;
    im.receiveShadow = true;
    scene.add(im);
  }
  scene.add(tufts);
};

// ---------------------------------------------------------------- things that move

/** Pull the top of a box in: a cabin, a windscreen. */
const taper = (geo: THREE.BufferGeometry, kx: number, kz: number, dz = 0) => {
  const p = geo.attributes.position;
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox!;
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) - min.y) / (max.y - min.y);
    p.setX(i, p.getX(i) * (1 - kx * t));
    p.setZ(i, p.getZ(i) * (1 - kz * t) + dz * t);
  }
  geo.computeVertexNormals();
  return geo;
};
/** A car of any colour, 3.6 m long, front toward +z, wheels on y = 0: a boxy family saloon, or a pickup with a load of fruit. */
export function car(color: number, pickup = false): THREE.Group {
  const g = new THREE.Group();
  const c = tone(color);
  const [W, L] = [CAR.wid, CAR.len];
  const [pane, chrome, black] = [0x33464e, 0xc3c9cc, 0x2a272d];
  cube(g, W, 0.42, L - 0.1, c, 0, 0.36, 0, { m: GLOSS, r: 0.12 });
  cube(g, W - 0.06, 0.16, L - 0.2, c, 0, 0.72, 0, { m: GLOSS, r: 0.07 });
  cube(g, W + 0.02, 0.07, L - 0.3, black, 0, 0.56, 0); // the rubbing strip
  const cab = pickup ? { z: 0.2, l: 1.25 } : { z: -0.25, l: 2.0 };
  mesh(g, dye(taper(new RoundedBoxGeometry(W - 0.16, 0.6, cab.l, 2, 0.08), 0.16, 0.26), pane), GLOSS, 0, 1.12, cab.z);
  mesh(g, dye(new RoundedBoxGeometry(W - 0.38, 0.09, cab.l * 0.76, 2, 0.04), c), GLOSS, 0, 1.43, cab.z); // the roof...
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 0, 1]) cube(g, 0.07, 0.62, 0.08, c, sx * (W / 2 - 0.15), 0.82, cab.z + sz * cab.l * 0.42, { m: GLOSS, rot: [-sz * 0.4, 0, sx * 0.2] }); // ...and its pillars
    cube(g, 0.02, 0.3, 0.02, black, sx * (W / 2 + 0.002), 0.5, cab.z + 0.1);
    cube(g, 0.03, 0.04, 0.16, chrome, sx * (W / 2 + 0.01), 0.7, cab.z - 0.15);
    cube(g, 0.16, 0.13, 0.06, c, sx * (W / 2 + 0.08), 0.92, cab.z + cab.l * 0.42, { m: GLOSS, r: 0.03 }); // mirrors
    for (const z of [-1.1, 1.1]) {
      pole(g, 0.35, 0.35, 0.24, black, sx * (W / 2 - 0.08), 0.23, z, { rot: [0, 0, Math.PI / 2], n: 16 });
      pole(g, 0.18, 0.18, 0.27, chrome, sx * (W / 2 - 0.08), 0.215, z, { rot: [0, 0, Math.PI / 2], n: 10 });
      mesh(g, dye(new THREE.TorusGeometry(0.4, 0.045, 5, 12, Math.PI), c), GLOSS, sx * (W / 2 - 0.01), 0.37, z, [0, Math.PI / 2, 0]);
    }
    cube(g, 0.36, 0.17, 0.06, 0xfff4cf, sx * 0.58, 0.58, L / 2 - 0.05, { m: GLOSS, r: 0.03 });
    cube(g, 0.26, 0.2, 0.06, 0xb8332e, sx * 0.62, 0.55, -L / 2 + 0.05, { m: GLOSS, r: 0.03 });
  }
  cube(g, 0.75, 0.14, 0.05, black, 0, 0.59, L / 2 - 0.05);
  for (const s of [-1, 1]) cube(g, W - 0.04, 0.13, 0.14, chrome, 0, 0.33, s * (L / 2 - 0.04), { m: GLOSS, r: 0.05 }), cube(g, 0.5, 0.13, 0.02, s > 0 ? 0xf4eee0 : 0xf2c84b, 0, 0.36, s * (L / 2 + 0.04));
  if (pickup) {
    cube(g, W - 0.2, 0.04, 1.35, 0x3a363a, 0, 0.88, -1.05);
    for (const s of [-1, 1]) cube(g, 0.08, 0.32, 1.4, c, s * (W / 2 - 0.06), 0.85, -1.05, { m: GLOSS });
    for (const z of [-0.36, -1.73]) cube(g, W - 0.1, 0.32, 0.08, c, 0, 0.85, z, { m: GLOSS });
    for (let i = 0; i < 14; i++) mesh(g, dye(new THREE.IcosahedronGeometry(0.2, 1), 0x8a9440, 0xb8b45a), V, -0.5 + (i % 4) * 0.33, 1.02 + (i > 9 ? 0.24 : 0), -1.5 + Math.floor((i % 10) / 4) * 0.4, [i, i * 2, 0]); // durians for the market
  } else {
    for (const s of [-1, 1]) cube(g, 0.04, 0.05, 1.2, chrome, s * 0.45, 1.48, cab.z); // roof rack
    for (const z of [-0.4, 0.4]) cube(g, 1.0, 0.04, 0.05, chrome, 0, 1.53, cab.z + z);
  }
  return bake(g);
}
/** The neighbours' cat, asleep on a warm bonnet. */
const cat = (g: THREE.Object3D, x: number, y: number, z: number, c: C) => {
  ball(g, 0.2, c, x, y + 0.1, z, [1.25, 0.65, 0.95]);
  ball(g, 0.11, c, x + 0.2, y + 0.13, z + 0.1);
  for (const s of [-0.05, 0.06]) mesh(g, dye(new THREE.ConeGeometry(0.04, 0.09, 4), c), V, x + 0.2 + s, y + 0.25, z + 0.1);
  mesh(g, dye(new THREE.TorusGeometry(0.19, 0.03, 5, 12, 2.6), WHITE), V, x, y + 0.05, z + 0.02, [Math.PI / 2, 0, 0.4]);
};

/** A chicken, 0.5 m tall, facing +z, standing on y = 0. Wings and legs are pivots for the game to swing. */
export interface Hen {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  wingL: THREE.Group;
  wingR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
}
// Village hens: a pale body reads against grass, rust neck and wings and a dark tail read against sand; never a team colour.
const HEN = [0xffffff, 0xffe9c8, 0xf6d3a6].map((c) => clay(c, { vertexColors: true, roughness: 0.85, sheen: 0, bump: 0.05 }));
let henGeo: Record<"body" | "head" | "wing" | "leg", THREE.BufferGeometry> | undefined;
/** Each part of a hen is one mesh, coloured per vertex: the whole flock is six draws (`flock`). */
const GOLDEN = clay(new THREE.Color(1.3, 0.85, 0.02), { vertexColors: true, roughness: 0.3, sheen: 0, bump: 0, emissive: new THREE.Color(1, 0.5, 0), emissiveIntensity: 0.3 }); // it shines, by night too
const henParts = () => {
  const [PALE, RUSTY, TAIL, RED, GOLD] = [0xfff3dc, 0xc97834, 0x27413c, 0xd8342e, 0xeaa03a];
  const m = HEN[0];
  const one = (f: (g: THREE.Group) => void) => {
    const g = new THREE.Group();
    f(g);
    return (bake(g).children[0] as THREE.Mesh).geometry;
  };
  return {
    body: one((g) => {
      ball(g, 0.22, PALE, 0, 0.31, 0, [0.88, 0.86, 1.2], { m, n: 12 });
      ball(g, 0.16, 0xf2d4a0, 0, 0.4, -0.1, [0.85, 0.6, 1.2], { m }); // the saddle
      ball(g, 0.13, PALE, 0, 0.36, 0.17, [0.95, 1.15, 0.8], { m });
      ball(g, 0.14, 0xffffff, 0, 0.22, -0.12, [0.95, 0.7, 1], { m }); // fluff
      for (let i = 0; i < 5; i++) mesh(g, dye(new THREE.CapsuleGeometry(0.035, 0.22, 2, 5), TAIL, 0x3f6a5e), m, (i - 2) * 0.035, 0.52 + (i % 2) * 0.05, -0.31 - (i % 2) * 0.03, [-0.75 - Math.abs(i - 2) * 0.12, 0, (2 - i) * 0.16]).scale.set(0.7, 1, 1.4);
    }),
    head: one((g) => {
      ball(g, 0.1, RUSTY, 0, -0.03, -0.01, [1, 1.25, 1], { m, top: 0xe8a85a }); // the hackle
      ball(g, 0.1, PALE, 0, 0.08, 0.03, [0.95, 1, 1.05], { m });
      mesh(g, dye(new THREE.ConeGeometry(0.035, 0.1, 6), GOLD), m, 0, 0.07, 0.16, [Math.PI / 2, 0, 0]);
      for (let i = 0; i < 4; i++) ball(g, 0.045, RED, 0, 0.18 + (i === 1 || i === 2 ? 0.035 : 0), 0.1 - i * 0.055, [0.45, 1.25, 0.8], { m, n: 7 }); // a big red comb: a chicken at a glance
      for (const s of [-1, 1]) ball(g, 0.03, RED, s * 0.022, -0.01, 0.12, [0.7, 1.5, 0.8], { m, n: 6 }), ball(g, 0.024, 0xf6c04a, s * 0.078, 0.1, 0.075, [0.6, 1, 1], { m, n: 6 }), ball(g, 0.016, 0x1c1a20, s * 0.088, 0.1, 0.08, [0.6, 1, 1], { m, n: 5 });
    }),
    wing: one((g) => {
      ball(g, 0.12, RUSTY, 0.03, -0.03, -0.03, [0.32, 0.8, 1.15], { m, top: 0xe0a05a });
      for (let i = 0; i < 3; i++) mesh(g, dye(new THREE.CapsuleGeometry(0.026, 0.12, 2, 5), i ? 0x8a4f28 : TAIL), m, 0.04, -0.07 + i * 0.035, -0.15, [Math.PI / 2 - 0.25, 0, 0]);
    }),
    leg: one((g) => {
      ball(g, 0.05, PALE, 0, 0, 0, [0.9, 1.1, 1], { m, n: 7 });
      pole(g, 0.014, 0.016, 0.17, GOLD, 0, -0.17, 0, { m, n: 5 });
      for (const a of [-0.55, 0, 0.55, Math.PI]) mesh(g, dye(new THREE.BoxGeometry(0.022, 0.08, 0.018), GOLD), m, Math.sin(a) * 0.04, -0.165, Math.cos(a) * 0.04, [Math.PI / 2, 0, -a]);
    }),
  };
};
export function chicken(i: number, gold = false): Hen {
  const geo = (henGeo ??= henParts());
  const m = gold ? GOLDEN : HEN[i % HEN.length];
  const root = new THREE.Group();
  const part = (to: THREE.Group, g: THREE.BufferGeometry, x: number, y: number, z: number) => {
    const p = new THREE.Group();
    p.position.set(x, y, z);
    const o = new THREE.Mesh(g, m);
    o.castShadow = o.receiveShadow = true;
    p.add(o);
    to.add(p);
    return p;
  };
  const body = part(root, geo.body, 0, 0, 0);
  return {
    root, body,
    head: part(body, geo.head, 0, 0.5, 0.2),
    wingL: part(body, geo.wing, -0.22, 0.38, 0.02), wingR: part(body, geo.wing, 0.16, 0.38, 0.02),
    legL: part(body, geo.leg, -0.08, 0.17, 0), legR: part(body, geo.leg, 0.08, 0.17, 0),
  };
}

/** Washing on a line: the pivot is the line, the cloth hangs below it. A T-shirt, a checked sarong, short trousers or a towel. */
export function washing(i: number): THREE.Group {
  const p = new THREE.Group();
  const c = [0xe07a5a, 0x5fb89a, 0xf4e6c4, 0x6f9fc8, 0xb79bd8, 0xf0c060][(i * 5) % 6];
  const kind = i % 4;
  if (kind === 0) {
    cube(p, 0.5, 0.62, 0.03, c, 0, -0.72, 0);
    for (const s of [-1, 1]) cube(p, 0.24, 0.2, 0.03, c, s * 0.33, -0.36, 0, { rot: [0, 0, -s * 0.5] });
    cube(p, 0.2, 0.05, 0.035, WHITE, 0, -0.14, 0);
  } else if (kind === 1) {
    cube(p, 0.72, 1.0, 0.03, 0x7a4a5a, 0, -1.03, 0); // kain pelikat
    for (let k = 0; k < 4; k++) cube(p, 0.05, 1.0, 0.036, k % 2 ? 0xe8d8b0 : 0x3f6a6a, -0.27 + k * 0.18, -1.03, 0), cube(p, 0.72, 0.045, 0.036, k % 2 ? 0x3f6a6a : 0xe8d8b0, 0, -0.95 + k * 0.23, 0);
  } else if (kind === 2) {
    cube(p, 0.46, 0.18, 0.04, c, 0, -0.22, 0);
    for (const s of [-1, 1]) cube(p, 0.21, 0.42, 0.04, c, s * 0.125, -0.6, 0);
  } else {
    cube(p, 0.42, 0.75, 0.03, WHITE, 0, -0.78, 0);
    for (const y of [-0.72, -0.62]) cube(p, 0.42, 0.05, 0.036, c, 0, y, 0);
  }
  for (const s of [-1, 1]) cube(p, 0.03, 0.1, 0.05, 0xd9b98a, s * 0.17, -0.07, 0);
  return bake(p);
}

/**
 * Every chicken in one draw per body part, not one per part per chicken. The models stay as invisible pivots the
 * game animates; call `update()` each frame after moving them, and it copies where each part is into the instances.
 */
export function flock(scene: THREE.Scene, hens: Hen[]) {
  const parts = hens.map((h) => {
    const a: THREE.Mesh[] = [];
    h.root.traverse((o) => o instanceof THREE.Mesh && a.push(o));
    return a;
  });
  // the instances get a white copy of the material (the instance colour is the hen's tint)
  const src = HEN[0];
  const white = src.clone(); // clone() does not carry the clay shader hook: put it back
  white.onBeforeCompile = src.onBeforeCompile;
  white.customProgramCacheKey = src.customProgramCacheKey;
  const draws = parts[0].map((m0, k) => {
    const im = new THREE.InstancedMesh(m0.geometry, white, hens.length);
    parts.forEach((a, j) => im.setColorAt(j, (a[k].material as THREE.MeshPhysicalMaterial).color));
    im.castShadow = im.receiveShadow = true;
    im.frustumCulled = false; // the flock is all over the street
    scene.add(im);
    return im;
  });
  for (const a of parts) for (const m of a) m.visible = false; // the models are only pivots now
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const shown = (m: THREE.Object3D, root: THREE.Object3D) => {
    for (let p = m.parent; p && p !== root.parent; p = p.parent) if (!p.visible) return false;
    return true;
  };
  return {
    update() {
      hens.forEach((h, j) => {
        h.root.updateMatrixWorld(true);
        parts[j].forEach((m, k) => draws[k].setMatrixAt(j, shown(m, h.root) ? m.matrixWorld : zero));
      });
      for (const d of draws) d.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Mynahs on the wires: they shuffle about, and fly up when a horn or thunder goes off, then settle again. */
const birds = (scene: THREE.Object3D) => {
  const g = new THREE.Group();
  ball(g, 0.1, 0x3a2f2c, 0, 0.1, 0, [0.8, 0.85, 1.35], { n: 8 });
  ball(g, 0.065, 0x241f22, 0, 0.2, 0.11, [1, 1, 1], { n: 8 });
  mesh(g, dye(new THREE.ConeGeometry(0.022, 0.07, 5), 0xf0b83a), V, 0, 0.19, 0.19, [Math.PI / 2, 0, 0]);
  cube(g, 0.08, 0.02, 0.18, 0x241f22, 0, 0.08, -0.2);
  for (const s of [-1, 1]) cube(g, 0.05, 0.1, 0.18, 0x54433c, s * 0.075, 0.07, -0.02);
  const r = rng(99);
  const seats = Array.from({ length: 12 }, (_, i) => {
    const t = 0.12 + r() * 0.76; // along the span between two poles, on one of the outer wires
    const west = i % 3 !== 0;
    const dx = west ? (i % 2 ? 0.75 : -0.75) : 0.35;
    const span = i % 2;
    const sag = (west ? 0.64 : 0.77) * 4 * t * (1 - t);
    return { x: (west ? -POLE_X : POLE_X) + dx, y: (west ? 6.77 : 5.72) - sag, z: POLE_Z[span] + t * 13, a: (r() < 0.5 ? 1 : -1) * (Math.PI / 2 + (r() - 0.5) * 0.7), late: r() * 0.4, dir: r() * 6.3 };
  });
  const im = copies(g, seats.map((s) => put(s.x, s.z, s.a, 1.6, s.y)));
  scene.add(im);
  let up = 9; // seconds since they took off
  const m = new THREE.Matrix4();
  const e = new THREE.Euler();
  const q = new THREE.Quaternion();
  return {
    scare: () => void (up > 5 && (up = 0)),
    update(dt: number, t: number) {
      up += dt;
      seats.forEach((s, i) => {
        const u = Math.min(1, Math.max(0, (up - s.late) / 4.4));
        const fly = Math.sin(u * Math.PI);
        const a = s.dir + u * 5;
        const hop = u >= 1 ? Math.max(0, Math.sin(t * 0.9 + i * 2.1) - 0.97) * 3 : 0;
        const s0 = 1.6;
        m.compose(new THREE.Vector3(s.x + Math.cos(a) * fly * 4, s.y + fly * 2.2 + hop, s.z + Math.sin(a) * fly * 4), q.setFromEuler(e.set(0, u > 0 && u < 1 ? -a : s.a + hop * 4, 0)), new THREE.Vector3(s0 * (1 + fly * Math.abs(Math.sin(t * 22 + i)) * 1.8), s0, s0));
        for (const c of im.children as THREE.InstancedMesh[]) c.setMatrixAt(i, m);
      });
      for (const c of im.children as THREE.InstancedMesh[]) c.instanceMatrix.needsUpdate = true;
    },
  };
};

/**
 * The ground the weather changes, plus the rocks. Each low spot has a water disc and a mud disc, both hidden while dry;
 * call the returned `update()` each frame to size them from the spots' water and mud levels.
 */
export function patches(scene: THREE.Scene, f: Field) {
  const water = new THREE.MeshPhysicalMaterial({ color: 0x8fb4b8, roughness: 0.04, metalness: 0, clearcoat: 1, transparent: true, opacity: 0.8 });
  const mud = clay(0x6b4a33, { roughness: 0.5, bump: 0.12, sheen: 0.2 });
  const rimMat = new THREE.MeshBasicMaterial({ color: tone(0xfff3df), transparent: true, opacity: 0.6, depthWrite: false });
  const flat = (p: { x: number; z: number }, m: THREE.Material, y: number, i: number) => {
    const o = new THREE.Mesh(new THREE.ShapeGeometry(blob(1, i)).rotateX(-Math.PI / 2), m);
    o.position.set(p.x, y, p.z);
    o.receiveShadow = true;
    o.visible = false;
    scene.add(o);
    return o;
  };
  const discs = f.spots.map((p, i) => ({ p, mud: flat(p, mud, 0.03, i + 1), water: flat(p, water, 0.045, i + 11), squash: 0.7 + 0.25 * Math.sin(i * 7) }));
  const stones = new THREE.Group();
  f.rocks.forEach((p) => {
    const big = p.r >= BOULDER;
    lump(stones, p.r, 0x7f6f58, 0xc4b08e, p.x, p.r * 0.35, p.z, [1, 0.8, 0.9], V, big ? 2 : 1).rotation.set(0.2, p.tilt, 0.1);
    if (!big) return;
    lump(stones, p.r * 0.62, 0x5f7f3a, 0x8fae52, p.x - p.r * 0.12, p.r * 0.72, p.z - p.r * 0.1, [1, 0.42, 1], V, 1); // moss
    const rim = new THREE.Mesh(new THREE.RingGeometry(p.r * 1.05, p.r * 1.25, 24), rimMat); // a pale rim marks the ones that trip you
    rim.rotation.x = -Math.PI / 2;
    rim.position.set(p.x, 0.04, p.z);
    scene.add(rim);
  });
  scene.add(bake(stones));
  return {
    update() {
      for (const d of discs) {
        for (const [m, level] of [[d.mud, d.p.mud], [d.water, d.p.water]] as const) {
          m.visible = level > 0.02;
          m.scale.set(d.p.r * level, 1, d.p.r * level * d.squash); // not quite round
        }
      }
    },
  };
}

// ---------------------------------------------------------------- the street

/** Where the smoke of each stall's grill rises. */
export const GRILLS = STALLS.map((s, t) => ({ x: s.x + (t ? 0.55 : -0.55), z: s.z + (t ? -1 : 1) }));

let built: ReturnType<typeof build> | undefined;
/** The whole set: ground, homes, yards, wires, plants. Built once and moved from the lobby to each round: it is a lot of small pieces. */
export function street(scene: THREE.Scene) {
  built ??= build();
  scene.add(built.root);
  for (const r of built.roofs) r.material.opacity = 1;
  return built;
}
/** `roofs` are the balai roofs (the game fades them). */
function build() {
  const scene = new THREE.Group();
  ground(scene);
  const set = new THREE.Group();
  const at = (x: number, z: number, ry: number, build: (g: THREE.Group) => void, s = 1) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    g.scale.setScalar(s);
    build(g);
    set.add(g);
  };
  const roofs: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] = [];
  for (const t of [0, 1]) {
    // the camera sees the end of the house that points at it: local -x on the west side, +x on the east
    at(HOUSE_AT[t].x, HOUSE_AT[t].z, t ? -Math.PI / 2 : Math.PI / 2, (g) => (t ? houseStilts(g, 0xe0a83c, 1) : houseConcrete(g, 0x5f8fb8, -1)), HOUSE_SCALE);
    at(PENS[t].x, PENS[t].z, 0, (g) => coop(g, t));
    at(STALLS[t].x, STALLS[t].z, t ? Math.PI : 0, (g) => stall(g, t + 1));
    at(KAPCAIS[t].x, KAPCAIS[t].z, t ? Math.PI : 0, (g) => kapcai(g, t ? 0x3f8a6a : 0x8a5ab0));
    const b = hut();
    b.position.set(BALAI[t].x, 0, BALAI[t].z);
    b.rotation.y = t ? Math.PI : 0;
    const roof = b.getObjectByName("roof") as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    roofs.push(roof);
    scene.add(b);
  }
  at(0, 0, 0, wires);
  DISCS.filter((d) => d.kind === "well").forEach((d, i) => at(d.x, d.z, i ? Math.PI + 0.5 : 0.5, (g) => void g.add(well())));
  DISCS.filter((d) => d.kind === "jar").forEach((d) => at(d.x, d.z, 0, (g) => jar(g, 0, 0, 0)));
  cat(set, -16.7, 0.8, -1.9, 0xd98a3a); // on Biru's bonnet; Kuning's cat has the bench in their balai
  cat(set, 21.4, 0.53, -7.55, 0x3a3438);
  scene.add(bake(set));

  // plants: the solid ones where the map says, more of everything beyond the fence, where the kampong goes on
  const r = rng(12);
  const wild: THREE.Matrix4[][] = [[], [], [], [], []];
  for (let i = 0; i < 150; i++) {
    const side = i % 4;
    const out = 1.5 + r() * 7;
    const [x, z] = side < 2 ? [(side ? 1 : -1) * (HALF_W + out), (r() - 0.5) * (HALF_D * 2 + 14)] : [(r() - 0.5) * (HALF_W * 2 + 14), (side === 2 ? -1 : 1) * (HALF_D + out)];
    if (Math.abs(x) < 5.5 || (side === 3 && out < 3)) continue; // the road runs on, and nothing tall right in front of the camera
    wild[Math.floor(r() * 5)].push(put(x, z, r() * 6.3, 0.85 + r() * 0.5));
  }
  const by = (kind: string, s = 1) => DISCS.filter((d) => d.kind === kind).map((d, i) => put(d.x, d.z, i * 1.9, s));
  scene.add(
    ...([[banana, by("banana")], [papaya, by("papaya")], [rambutan, by("rambutan")], [hibiscus, by("bush", 1.15)]] as const).flatMap(([make, own], i) => {
      const model = make();
      return [copies(model, own), copies(model, wild[i], false)]; // beyond the fence nothing casts a shadow: it would fall off the field
    }),
  );
  const ferns = [...wild[4]];
  for (const d of DISCS) if (["tree", "rambutan", "well", "banana", "jar"].includes(d.kind)) for (let i = 0; i < 3; i++) {
    const a = r() * 6.3;
    ferns.push(put(d.x + Math.cos(a) * (d.r + 0.18), d.z + Math.sin(a) * (d.r + 0.18), r() * 6, 0.55 + r() * 0.35));
  }
  scene.add(copies(fern(), ferns, false));
  const greens = new THREE.Group();
  lump(greens, 0.17, 0x3a7a30, 0xa4d468, 0, 0.16, 0, [1, 0.9, 1], LEAF, 1);
  for (let i = 0; i < 5; i++) mesh(greens, frond(0.36, 0.09, 0.9, 1.1, 0x4a8a38, 0xb4dc78, i * 1.26, 0.03), LEAF, 0, 0, 0);
  scene.add(copies(greens, PLOTS.flatMap((p) => [-1, 0, 1].flatMap((k) => Array.from({ length: 9 }, (_, i) => put(p.x - p.w / 2 + 0.35 + i * 0.54, p.z + k * 0.9, i * 2.1 + k, 0.85 + ((i * 7) % 5) * 0.09))))));
  const mynahs = birds(scene);
  return {
    root: scene,
    roofs,
    scare: mynahs.scare,
    /** Every frame: wind in the leaves, birds, and the lamps (`dusk` 0-1). */
    update(dt: number, t: number, dusk: number) {
      wind.value = t;
      mynahs.update(dt, t);
      lamps(dusk);
    },
  };
}

// ---------------------------------------------------------------- shared with other games

// Panjat Kelapa's backdrop and Tambang Rush's boats and villages are built from these older, simpler pieces: keep their look.
export const box = (w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0, r = 0.03) => {
  const o = new THREE.Mesh(r > 0 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.2, h / 2.2, d / 2.2)) : new THREE.BoxGeometry(w, h, d), m);
  o.position.set(x, y + h / 2, z);
  o.castShadow = o.receiveShadow = true;
  return o;
};
export const planks = (rx: number, ry: number, base = ["#a97449", "#9c6a42", "#b07d51", "#946339"]) =>
  paint(128, 64, (g) => {
    for (let i = 0; i < 8; i++) {
      g.fillStyle = base[i % base.length];
      g.fillRect(i * 16, 0, 16, 64);
      g.fillStyle = "#5b3a22";
      g.fillRect(i * 16, 0, 2, 64);
      g.fillStyle = "#0002";
      g.fillRect(i * 16 + 7, (i * 23) % 50, 1, 9); // a grain mark
    }
  }, rx, ry);
export const tiles = (rx: number, ry: number) =>
  paint(64, 64, (g) => {
    for (let i = 0; i < 4; i++) {
      g.fillStyle = i % 2 ? "#c4623a" : "#cf6e43";
      g.fillRect(0, i * 16, 64, 16);
      g.fillStyle = "#7d3a22";
      g.fillRect(0, i * 16 + 13, 64, 3);
    }
  }, rx, ry);

const concrete = clay(0xdcd3c1, { roughness: 0.95, bump: 0.08 });
const plinth = clay(0xa89f8e, { roughness: 0.95, bump: 0.08 });
const trim = clay(0xfff3df, { roughness: 0.7 });
const darkWood = clay(tone(0x6b4a30), { roughness: 0.8 });
const zinc = clay(0x9fb4be, { roughness: 0.45, metalness: 0.3, sheen: 0, bump: 0.01 });

/**
 * A Brunei kampong house: a concrete ground floor (painted, with a plinth, grilled windows and the door), a timber
 * upper floor that sticks out over a veranda with a rail, shutters, and a clay-tile gable roof. 8 m wide, 5 m deep,
 * front toward +z, standing on y = 0, origin in the middle of the footprint.
 */
export function house(accent: number): THREE.Group {
  const g = new THREE.Group();
  const W = 8;
  const D = 5;
  const wood = clay(0xffffff, { map: planks(W / 1.4, 1.8), roughness: 0.8, bump: 0.05 });
  const roofMat = clay(0xffffff, { map: tiles(W / 1.2, 2), roughness: 0.75, bump: 0.05, side: THREE.DoubleSide });
  const paintMat = clay(tone(accent), { roughness: 0.8 });
  g.add(box(W + 0.2, 0.4, D + 0.2, plinth, 0, 0, 0, 0.02));
  g.add(box(W, 2.2, D, concrete, 0, 0.4, 0, 0.02)); // ground floor, to y 2.6
  g.add(box(W + 0.3, 0.14, D + 0.3, trim, 0, 2.6, 0)); // the slab
  g.add(box(W + 0.5, 2.5, 4.6, wood, 0, 2.74, -0.25, 0.04)); // upper floor, to 5.24, sticks out at the sides
  // the veranda in front of the timber floor
  g.add(box(W, 0.12, 1.3, darkWood, 0, 2.74, D / 2));
  for (let i = 0; i <= 8; i++) g.add(box(0.07, 0.85, 0.07, trim, -W / 2 + (i * W) / 8, 2.86, D / 2 + 0.62, 0.01));
  g.add(box(W, 0.07, 0.1, trim, 0, 3.7, D / 2 + 0.62, 0.01));
  // ground-floor door, grilled windows
  g.add(box(1.2, 2.0, 0.12, darkWood, 0, 0.4, D / 2 + 0.03));
  g.add(box(1.5, 0.12, 0.2, paintMat, 0, 2.45, D / 2 + 0.06)); // door canopy
  for (const sx of [-1, 1])
    for (const sz of [1.9, 3.1]) {
      g.add(box(1.0, 1.0, 0.1, GLOW, sx * sz, 1.1, D / 2 + 0.02));
      for (let b = 0; b < 4; b++) g.add(box(0.03, 1.0, 0.04, trim, sx * sz - 0.375 + b * 0.25, 1.1, D / 2 + 0.1, 0));
      g.add(box(1.15, 0.08, 0.14, trim, sx * sz, 0.98, D / 2 + 0.06));
    }
  // upper windows with open shutters, and a door to the veranda
  for (const x of [-2.6, -1.2, 1.2, 2.6]) {
    g.add(box(0.8, 1.0, 0.1, GLOW, x, 3.5, 2.07));
    for (const sx of [-1, 1]) g.add(box(0.4, 1.0, 0.05, paintMat, x + sx * 0.6, 3.5, 2.12, 0.01));
  }
  g.add(box(1.0, 1.9, 0.1, darkWood, 0, 2.86, 2.07));
  // the roof: a gable over the timber floor, tile courses, a ridge cap and a vent
  const roofShape = new THREE.Shape([new THREE.Vector2(-D / 2 - 0.7, 0), new THREE.Vector2(D / 2 + 0.7, 0), new THREE.Vector2(0, 2.1)]);
  const roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: W + 1.4, bevelEnabled: false });
  roofGeo.translate(0, 0, -(W + 1.4) / 2);
  roofGeo.rotateY(Math.PI / 2);
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.y = 5.2;
  roof.castShadow = roof.receiveShadow = true;
  g.add(roof, box(W + 1.6, 0.14, 0.35, paintMat, 0, 7.25, 0, 0.02));
  g.add(box(0.7, 0.7, 0.7, concrete, 2.4, 7.0, -0.8)); // chimney
  // the water tank and the dish, the little things that make a house look lived in
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.9, 14), clay(0x7fb8d8, { roughness: 0.5 }));
  tank.position.set(-2.8, 7.0, -0.9);
  tank.castShadow = true;
  g.add(tank);
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), clay(0xf2eee6));
  dish.position.set(3.2, 5.2, D / 2 + 0.1);
  dish.rotation.x = 1.0;
  g.add(dish, box(0.08, 0.5, 0.08, zinc, 3.2, 4.9, D / 2 + 0.05));
  const ac = box(0.9, 0.55, 0.4, trim, -3.3, 1.3, D / 2 + 0.2);
  g.add(ac);
  return bake(g);
}

/** A balai: an open hut, a tile roof on four posts 2.4 m apart, with a lantern hanging in the middle. Centre on y = 0. */
export function balai(): THREE.Group {
  const g = new THREE.Group();
  const post = clay(tone(0x8a6140), { roughness: 0.85 });
  for (const dx of [-1.2, 1.2]) for (const dz of [-1.2, 1.2]) g.add(box(0.2, 2.5, 0.2, post, dx, 0, dz, 0.03));
  g.add(box(2.8, 0.14, 2.8, post, 0, 2.45, 0, 0.03));
  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.6, 1.3, 4), clay(0xffffff, { map: tiles(4, 2), roughness: 0.75 }));
  roof.rotation.y = Math.PI / 4;
  roof.position.y = 3.2;
  roof.castShadow = true;
  roof.name = "roof"; // the game fades it while someone is under it
  (roof.material as THREE.Material).transparent = true;
  g.add(roof, box(1.6, 0.45, 0.5, post, 0, 0, -0.6, 0.04)); // a bench
  return bake(g); // posts, beams and bench in one mesh; the roof stays its own
}

// Tambang Rush's river, villages and boats are built with the same tools and paints as the street.
export {
  CREAM, DARK, GLOSS, GREY, LEAF, RUST, TILE, TIMBER, V, WHITE, WOOD, ZINC,
  aerial, ball, banana, cable, cat, copies, cube, door, dye, fern, frond, gable, hibiscus, jar, lump, mesh, metres, paint, pole, pot, put, rail, stall, turned, wind, window_,
};
