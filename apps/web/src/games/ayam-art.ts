import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { clay, tone } from "../kit";
import { BOULDER, BOXES, CAR, GATE, HALF_D, PEN_D, PEN_W, PENS, ROAD, type Field } from "./ayam-map";

/** Models for Ayam Rush, built from boxes and spheres in the kit's clay look (the kit has no house, car or chicken). */

export const box = (w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0, r = 0.03) => {
  const o = new THREE.Mesh(r > 0 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.2, h / 2.2, d / 2.2)) : new THREE.BoxGeometry(w, h, d), m);
  o.position.set(x, y + h / 2, z);
  o.castShadow = o.receiveShadow = true;
  return o;
};
const ball = (r: number, m: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => {
  const o = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), m);
  o.position.set(x, y, z);
  o.scale.set(sx, sy, sz);
  o.castShadow = true;
  return o;
};
/** A small canvas painted once: planks, tile courses. */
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
const glass = clay(0x35505e, { roughness: 0.2, sheen: 0, bump: 0 });
const darkWood = clay(tone(0x6b4a30), { roughness: 0.8 });
const zinc = clay(0x9fb4be, { roughness: 0.45, metalness: 0.3, sheen: 0, bump: 0.01 });
const ink = clay(0x2e2530, { roughness: 0.4, sheen: 0, bump: 0 });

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
      g.add(box(1.0, 1.0, 0.1, glass, sx * sz, 1.1, D / 2 + 0.02));
      for (let b = 0; b < 4; b++) g.add(box(0.03, 1.0, 0.04, trim, sx * sz - 0.375 + b * 0.25, 1.1, D / 2 + 0.1, 0));
      g.add(box(1.15, 0.08, 0.14, trim, sx * sz, 0.98, D / 2 + 0.06));
    }
  // upper windows with open shutters, and a door to the veranda
  for (const x of [-2.6, -1.2, 1.2, 2.6]) {
    g.add(box(0.8, 1.0, 0.1, glass, x, 3.5, 2.07));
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

/** A coop: fence all round with a gate gap, straw, a roofed hutch against the back wall, and a mat in the team colour at the gate. Local +x is the gate side. */
export function coop(team: number): THREE.Group {
  const g = new THREE.Group();
  const post = clay(tone(0x8a6140), { roughness: 0.85 });
  const wire = clay(0xdfe8ec, { roughness: 0.5, metalness: 0.2, sheen: 0, bump: 0, transparent: true, opacity: 0.55 });
  const straw = new THREE.Mesh(new THREE.CircleGeometry(1, 24), clay(0xe3c477, { roughness: 1, bump: 0.08 }));
  straw.rotation.x = -Math.PI / 2;
  straw.scale.set(PEN_W / 2 - 0.1, PEN_D / 2 - 0.1, 1);
  straw.position.set(0, 0.02, 0);
  straw.receiveShadow = true;
  g.add(straw);
  // the fence, from the same boxes the game collides with (these are in world space: take away the coop's own offset)
  const { x: cx, z: cz, s } = PENS[team];
  for (const b of BOXES) {
    if (Math.abs(b.x - cx) > PEN_W / 2 + 0.2 || Math.abs(b.z - cz) > PEN_D / 2 + 0.2 || b.w > PEN_W + 1 || (b.w === 1.4 && b.d === 1.8)) continue;
    const m = box(b.w, 0.9, b.d, wire, b.x - cx, 0, b.z - cz, 0);
    m.castShadow = false;
    g.add(m, box(b.w + 0.04, 0.07, b.d + 0.04, post, b.x - cx, 0.9, b.z - cz, 0.01));
    const n = Math.max(1, Math.round(Math.max(b.w, b.d) / 0.9));
    for (let i = 0; i <= n; i++) {
      const t = (i / n - 0.5) * Math.max(b.w, b.d);
      g.add(box(0.12, 1.05, 0.12, post, b.x - cx + (b.w > b.d ? t : 0), 0, b.z - cz + (b.w > b.d ? 0 : t), 0.02));
    }
  }
  // the hutch: slatted, tin roof, a dark pop-hole
  const hx = -s * 1.4;
  const slat = clay(0xffffff, { map: planks(2, 1), roughness: 0.8 });
  g.add(box(1.4, 1.2, 1.8, slat, hx, 0, 0, 0.03));
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.1, 2.2), zinc);
  roof.position.set(hx, 1.4, 0);
  roof.rotation.z = -s * 0.18;
  roof.castShadow = true;
  g.add(roof);
  g.add(box(0.05, 0.6, 0.6, ink, hx + s * 0.72, 0.1, 0, 0)); // the dark pop-hole facing the gate
  // the team mat outside the gate, and a post with the team flag on the roof
  const mat = new THREE.Mesh(new THREE.CircleGeometry(GATE / 2 + 0.3, 24), clay(tone(TEAM_COLORS[team]), { roughness: 0.9, bump: 0.04 }));
  mat.rotation.x = -Math.PI / 2;
  mat.position.set(s * (PEN_W / 2 + 0.9), 0.03, 0);
  mat.receiveShadow = true;
  g.add(mat);
  return bake(g);
}
/** Blue against yellow: tells apart for colour-blind players too, and red stays free for hazards. */
export const TEAM_COLORS = [0x4f8fe8, 0xffc53d];
export const TEAM_NAMES = ["Biru", "Kuning"];
/** Each team's hat, a second cue besides the colour: a wide conical terendak (Biru) or a songkok (Kuning). */
export function hat(team: number): THREE.Mesh {
  const m = clay(tone(TEAM_COLORS[team]).offsetHSL(0, 0.05, team ? -0.06 : 0.06), { roughness: 0.6 });
  const o = team ? new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.32, 0.28, 20), m) : new THREE.Mesh(new THREE.ConeGeometry(0.58, 0.34, 20), m);
  o.position.y = team ? 1.66 : 1.76;
  o.castShadow = true;
  return o;
}

/** A car of any colour, 3.6 m long, front toward +z, wheels on y = 0. */
export function car(color: number): THREE.Group {
  const g = new THREE.Group();
  const paintM = clay(tone(color), { roughness: 0.45, clearcoat: 0.6, clearcoatRoughness: 0.3 });
  const tyre = clay(0x2e2530, { roughness: 0.9, sheen: 0, bump: 0 });
  const lampM = new THREE.MeshStandardMaterial({ color: 0xfff1b0, emissive: 0xfff1b0, emissiveIntensity: 1.5 });
  const tail = clay(0xe0505a, { roughness: 0.5 });
  g.add(box(CAR.wid, 0.7, CAR.len, paintM, 0, 0.35, 0, 0.25));
  g.add(box(CAR.wid - 0.2, 0.62, 1.9, paintM, 0, 1.0, -0.2, 0.22));
  g.add(box(CAR.wid - 0.12, 0.42, 1.7, glass, 0, 1.08, -0.2, 0.15));
  for (const sx of [-1, 1]) {
    for (const z of [-1.1, 1.1]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.28, 14), tyre);
      w.rotation.z = Math.PI / 2;
      w.position.set(sx * (CAR.wid / 2 - 0.05), 0.36, z);
      w.castShadow = true;
      g.add(w);
    }
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), lampM);
    lamp.position.set(sx * 0.6, 0.55, CAR.len / 2 - 0.04);
    lamp.scale.z = 0.5;
    g.add(lamp);
    g.add(box(0.3, 0.14, 0.08, tail, sx * 0.62, 0.5, -CAR.len / 2 + 0.01, 0.02));
  }
  return bake(g);
}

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
const FEATHERS = [0xfff6e6, 0xf6e7c8, 0xfffaf2]; // cream and white: they read against grass, road and both team colours
export function chicken(i: number): Hen {
  const col = FEATHERS[i % FEATHERS.length];
  const fur = clay(tone(col), { roughness: 0.85, bump: 0.05 });
  const red = clay(0xe0505a, { roughness: 0.6 });
  const gold = clay(0xf0a73a, { roughness: 0.6 });
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  body.add(ball(0.22, fur, 0, 0.32, 0, 0.9, 0.85, 1.25));
  body.add(ball(0.12, fur, 0, 0.36, -0.28, 0.5, 0.9, 1)); // tail
  const tail = ball(0.1, clay(tone(col).offsetHSL(0, 0, -0.1), { roughness: 0.85 }), 0, 0.5, -0.32, 0.3, 1.1, 0.7);
  tail.rotation.x = -0.5;
  body.add(tail);
  const head = new THREE.Group();
  head.position.set(0, 0.5, 0.2);
  body.add(head);
  head.add(ball(0.11, fur, 0, 0.06, 0.03));
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.1, 6), gold);
  beak.rotation.x = Math.PI / 2;
  beak.position.set(0, 0.05, 0.14);
  head.add(beak, ball(0.07, red, 0, 0.2, 0.0, 0.6, 1, 1.5), ball(0.04, red, 0, -0.03, 0.12, 1, 1.4, 1)); // a big red comb: a chicken at a glance
  for (const sx of [-1, 1]) head.add(ball(0.022, ink, sx * 0.07, 0.09, 0.08));
  const wing = (sx: number) => {
    const p = new THREE.Group();
    p.position.set(sx * 0.2, 0.38, 0.02);
    p.add(ball(0.12, fur, sx * 0.04, -0.03, -0.04, 0.35, 0.8, 1.2));
    body.add(p);
    return p;
  };
  const leg = (sx: number) => {
    const p = new THREE.Group();
    p.position.set(sx * 0.08, 0.17, 0);
    const l = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.17, 5), gold);
    l.position.y = -0.085;
    p.add(l, ball(0.035, gold, 0, -0.17, 0.04, 1.2, 0.5, 1.8));
    body.add(p);
    return p;
  };
  return { root, body, head, wingL: wing(-1), wingR: wing(1), legL: leg(-1), legR: leg(1) };
}

/** A T-shirt on a hanger pivot: the pivot is the line; the shirt hangs 0.75 m below it. */
export function shirt(color: number): THREE.Group {
  const p = new THREE.Group();
  const m = clay(tone(color), { roughness: 0.9, bump: 0.01, side: THREE.DoubleSide });
  p.add(box(0.5, 0.62, 0.03, m, 0, -0.72, 0, 0.01));
  for (const sx of [-1, 1]) {
    const s = box(0.22, 0.2, 0.03, m, sx * 0.34, -0.38 - 0.04, 0, 0.01);
    s.rotation.z = -sx * 0.5;
    p.add(s);
  }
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
  // the instances get white copies of the materials (the instance colour is the colour); the originals stay as they
  // are: some are shared (the eyes' ink is also the coop's pop-hole)
  const white = new Map<THREE.Material, THREE.MeshPhysicalMaterial>();
  const whiteOf = (src: THREE.MeshPhysicalMaterial) => {
    let m = white.get(src);
    if (!m) {
      m = src.clone(); // clone() does not carry the clay shader hook: put it back
      m.onBeforeCompile = src.onBeforeCompile;
      m.customProgramCacheKey = src.customProgramCacheKey;
      m.color.set(0xffffff);
      white.set(src, m);
    }
    return m;
  };
  const draws = parts[0].map((m0, k) => {
    const im = new THREE.InstancedMesh(m0.geometry, whiteOf(m0.material as THREE.MeshPhysicalMaterial), hens.length);
    parts.forEach((a, j) => im.setColorAt(j, (a[k].material as THREE.MeshPhysicalMaterial).color));
    im.castShadow = m0.castShadow;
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

/** The raised diorama field: earth slab with a grass cap, a road with curbs and a dashed centre line, tufts. */
export function base(scene: THREE.Scene, baseW = 54, baseD = 40) {
  const earth = new THREE.Mesh(new RoundedBoxGeometry(baseW, 1.6, baseD, 4, 0.35), clay(0x94544a, { roughness: 0.9, bump: 0.05 }));
  earth.position.y = -0.9;
  const turf = new THREE.Mesh(new RoundedBoxGeometry(baseW + 0.3, 0.32, baseD + 0.3, 4, 0.15), clay(0x61a34d, { roughness: 0.85, bump: 0.04 }));
  turf.position.y = -0.17;
  earth.receiveShadow = turf.receiveShadow = true;
  const road = new THREE.Mesh(new THREE.BoxGeometry(ROAD * 2, 0.06, baseD + 0.3), clay(0x4a4650, { roughness: 0.95, bump: 0.06 }));
  road.position.y = 0.0;
  road.receiveShadow = true;
  scene.add(earth, turf, road);
  const kerb = clay(0xd9d2c4, { roughness: 0.9 });
  for (const sx of [-1, 1]) scene.add(box(0.28, 0.14, baseD + 0.3, kerb, sx * (ROAD + 0.14), 0, 0, 0.03));
  const dashes: THREE.Matrix4[] = [];
  for (let z = -baseD / 2 + 1; z < baseD / 2; z += 2.2) dashes.push(new THREE.Matrix4().setPosition(0, 0.05, z));
  const dash = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.02, 1.0), clay(0xfff3df, { roughness: 0.8, bump: 0 }), dashes.length);
  dashes.forEach((m, i) => dash.setMatrixAt(i, m));
  scene.add(dash);
  // tufts of grass, clear of the road and anything solid
  const blade = (ry: number, tilt: number) => new THREE.ConeGeometry(0.045, 0.32, 4).translate(0, 0.16, 0).rotateZ(tilt).rotateY(ry);
  const tufts = new THREE.InstancedMesh(mergeGeometries([blade(0, 0.25), blade(2.1, 0.3), blade(4.2, 0.2)]), clay(0x74b85a, { roughness: 0.8, bump: 0 }), 900);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  let n = 0;
  for (let tries = 0; n < 900 && tries < 5000; tries++) {
    const x = (rnd() * 2 - 1) * (baseW / 2 - 0.4);
    const z = (rnd() * 2 - 1) * (baseD / 2 - 0.4);
    if (Math.abs(x) < ROAD + 0.4 || BOXES.some((b) => Math.abs(x - b.x) < b.w / 2 + 0.3 && Math.abs(z - b.z) < b.d / 2 + 0.3)) continue;
    const k = 0.6 + rnd() * 0.8;
    tufts.setMatrixAt(n++, m.compose(new THREE.Vector3(x, 0, z), q.setFromAxisAngle(up, rnd() * 6.3), new THREE.Vector3(k, k, k)));
  }
  tufts.count = n;
  tufts.receiveShadow = true;
  scene.add(tufts);
  return { earth, turf };
}

/**
 * The ground the weather changes, plus the rocks. Each low spot has a water disc and a mud disc, both hidden while dry;
 * call the returned `update()` each frame to size them from the spots' water and mud levels.
 */
export function patches(scene: THREE.Scene, f: Field) {
  const water = new THREE.MeshPhysicalMaterial({ color: 0x6fb6e0, roughness: 0.04, metalness: 0, clearcoat: 1, transparent: true, opacity: 0.82 });
  const mud = clay(0x6b4a33, { roughness: 0.5, bump: 0.12, sheen: 0.2 });
  const stone = clay(tone(0xb8b2a8), { roughness: 0.9, bump: 0.06, flatShading: true });
  const rimMat = new THREE.MeshBasicMaterial({ color: tone(0xfff3df), transparent: true, opacity: 0.55, depthWrite: false });
  const flat = (p: { x: number; z: number }, m: THREE.Material, y: number, i: number) => {
    const o = new THREE.Mesh(new THREE.CircleGeometry(1, 28), m);
    o.rotation.x = -Math.PI / 2;
    o.rotation.z = i;
    o.position.set(p.x, y, p.z);
    o.receiveShadow = true;
    o.visible = false;
    scene.add(o);
    return o;
  };
  const discs = f.spots.map((p, i) => ({ p, mud: flat(p, mud, 0.02, i + 1), water: flat(p, water, 0.035, i + 11), squash: 0.7 + 0.25 * Math.sin(i * 7) }));
  f.rocks.forEach((p) => {
    const o = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 0), stone);
    o.scale.set(p.r, p.r * 0.8, p.r * 0.9);
    o.position.set(p.x, p.r * 0.35, p.z);
    o.rotation.set(0.2, p.tilt, 0.1);
    o.castShadow = o.receiveShadow = true;
    scene.add(o);
    if (p.r < BOULDER) return;
    const rim = new THREE.Mesh(new THREE.RingGeometry(p.r * 1.05, p.r * 1.3, 24), rimMat); // a pale rim marks the ones that trip you
    rim.rotation.x = -Math.PI / 2;
    rim.position.set(p.x, 0.03, p.z);
    scene.add(rim);
  });
  return {
    update() {
      for (const d of discs) {
        for (const [m, level] of [[d.mud, d.p.mud], [d.water, d.p.water]] as const) {
          m.visible = level > 0.02;
          m.scale.set(d.p.r * level, d.p.r * level * d.squash, 1); // not quite round
        }
      }
    },
  };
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

export const ROAD_END = HALF_D + 3;
