import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { clay, tone } from "./index";

/** A player figure: a kampong man in a t-shirt, knee shorts and selipar, with arms and legs on pivots for a game to swing. */
export interface Buddy {
  root: THREE.Group; // feet on y = 0, facing +z
  body: THREE.Group; // bobs while walking
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
}

/** A game's outfit. Every colour is toned here. */
export interface Look {
  shirt: THREE.ColorRepresentation; // the t-shirt
  shorts?: THREE.ColorRepresentation;
  strap?: THREE.ColorRepresentation; // the selipar's strap and underside (the top is white)
  skin?: THREE.ColorRepresentation;
  /** Height of the shorts' hem over the ground, m: 0.27 rolled up over the knee, 0.15 three-quarter. */
  hem?: number;
  stripes?: THREE.ColorRepresentation; // bands round the t-shirt and sleeves
  cap?: THREE.ColorRepresentation; // a peaked cap (leave it out for a game's own hat)
  towel?: THREE.ColorRepresentation; // a good towel round the neck
  moustache?: boolean;
  sling?: boolean; // a rope across the chest and a parang in its sheath at the hip: a climber's kit
}

const ink = clay(0x2e2530, { roughness: 0.35, sheen: 0, bump: 0 });
const HAIR = 0x2b2226;
const WHITE = 0xf3eee4;

/** A new figure, 1.75 m tall: the body, face and each limb are one mesh apiece (vertex colours, one material). */
export function buddy(look: Look): Buddy {
  const { shirt, shorts = 0xb39a6c, strap = 0x3f78d8, skin = 0xd09468, hem = 0.2 } = look;
  const mat = clay(0xffffff, { roughness: 0.62, vertexColors: true, sheen: 0.35, sheenColor: 0x9a9a9a });
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const pivot = (x: number, y: number) => {
    const p = new THREE.Group();
    p.position.set(x, y, 0);
    body.add(p);
    return p;
  };
  const legL = pivot(-0.15, 0.42);
  const legR = pivot(0.15, 0.42);
  const armL = pivot(-0.38, 1.0);
  const armR = pivot(0.38, 1.0);

  // pieces gathered per [part, material], merged at the end
  const parts = new Map<THREE.Object3D, Map<THREE.Material, THREE.BufferGeometry[]>>();
  const m4 = new THREE.Matrix4();
  const e = new THREE.Euler();
  const add = (to: THREE.Object3D, geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, x: number, y: number, z: number, s: number[] = [1, 1, 1], r: number[] = [0, 0, 0], m: THREE.Material = mat) => {
    geo.applyMatrix4(m4.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(e.set(r[0], r[1], r[2])), new THREE.Vector3(s[0], s[1], s[2])));
    const c = tone(color);
    const n = geo.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const byMat = parts.get(to) ?? new Map<THREE.Material, THREE.BufferGeometry[]>();
    byMat.set(m, [...(byMat.get(m) ?? []), geo]);
    parts.set(to, byMat);
  };
  const T = [1.05, 1, 0.92]; // the torso is a little broader than deep
  const sph = (r: number, ws = 16, hs = 12) => new THREE.SphereGeometry(r, ws, hs);
  const dome = (r: number) => new THREE.SphereGeometry(r, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  const tube = (r1: number, r2: number, h: number, open = false) => new THREE.CylinderGeometry(r1, r2, h, 20, 1, open);

  // --- body: t-shirt, shorts, head ---
  add(body, new THREE.CapsuleGeometry(0.3, 0.26, 6, 20), shirt, 0, 0.86, 0, T);
  add(body, tube(0.305, 0.325, 0.08), shirt, 0, 0.68, 0, T); // the hem hangs loose over the shorts
  add(body, new THREE.TorusGeometry(0.245, 0.035, 8, 24), new THREE.Color(shirt).multiplyScalar(0.8), 0, 1.17, 0, [1, 1, 1], [Math.PI / 2, 0, 0]); // crew neck
  add(body, tube(0.3, 0.33, 0.27), shorts, 0, 0.535, 0, T);
  if (look.stripes !== undefined) for (const y of [0.76, 0.87, 0.98]) add(body, tube(0.306, 0.306, 0.045, true), look.stripes, 0, y, 0, T);
  add(body, sph(0.33, 26, 18), skin, 0, 1.38, 0, [1, 0.95, 1]); // the head
  for (const sx of [-1, 1]) {
    add(body, sph(0.07, 10, 8), skin, sx * 0.32, 1.36, -0.01, [0.5, 1, 0.8]); // ears
    add(body, sph(0.06, 10, 8), 0xff8a8a, sx * 0.2, 1.29, 0.26, [1, 0.6, 0.4]); // blush
    add(body, sph(0.05, 12, 8), 0, sx * 0.12, 1.39, 0.29, [1, 1.3, 0.6], [0, 0, 0], ink); // eyes
    add(body, new THREE.CapsuleGeometry(0.018, 0.07, 3, 6), 0, sx * 0.12, 1.48, 0.285, [1, 1, 1], [0, 0, Math.PI / 2 - sx * 0.15], ink); // brows
    if (look.moustache) add(body, new THREE.CapsuleGeometry(0.022, 0.07, 3, 6), 0, sx * 0.05, 1.285, 0.318, [1, 1, 0.7], [0, -sx * 0.3, Math.PI / 2 + sx * 0.35], ink);
  }
  add(body, sph(0.045, 10, 8), skin, 0, 1.33, 0.33); // nose
  add(body, new THREE.TorusGeometry(0.06, 0.013, 6, 12, Math.PI), 0, 0, 1.25, 0.296, [1, 0.8, 1], [0.25, 0, Math.PI], ink); // a smile
  add(body, dome(0.345), HAIR, 0, 1.39, -0.02, [1, 0.97, 1], [-0.3, 0, 0]); // short hair, combed back off the brow
  if (look.cap !== undefined) {
    add(body, dome(0.335), look.cap, 0, 1.45, -0.01, [1.06, 0.88, 1.06]);
    add(body, sph(0.14, 14, 8), look.cap, 0, 1.5, 0.3, [1.4, 0.22, 1.3]); // its peak
  }
  if (look.towel !== undefined) {
    add(body, new THREE.TorusGeometry(0.25, 0.055, 8, 22), look.towel, 0, 1.15, 0, [1.05, 1, 0.95], [Math.PI / 2 + 0.18, 0, 0]);
    for (const sx of [-1, 1]) add(body, new THREE.CapsuleGeometry(0.05, 0.16, 4, 8), look.towel, sx * 0.13, 0.99, 0.27, [1.5, 1, 0.5], [-0.25, 0, sx * 0.08]); // its ends over the chest
  }
  if (look.sling) {
    add(body, new THREE.TorusGeometry(0.36, 0.028, 6, 30).rotateX(Math.PI / 2), 0xb08a55, 0, 0.88, 0, [1, 1, 0.8], [0, 0, 0.75]); // a coil of rope, shoulder to hip
    add(body, new THREE.BoxGeometry(0.07, 0.34, 0.11), 0x7a5232, -0.34, 0.55, -0.02, [1, 1, 1], [0, 0, -0.35]); // the parang's sheath
    add(body, new THREE.CapsuleGeometry(0.03, 0.09, 3, 8), 0x3d2b20, -0.27, 0.76, -0.02, [1, 1, 1], [0, 0, -0.35]); // ...and its handle
  }

  // --- arms: a short sleeve, a bare arm, a hand ---
  for (const arm of [armL, armR]) {
    add(arm, sph(0.118), shirt, 0, 0.02, 0); // the shoulder
    add(arm, tube(0.118, 0.125, 0.18), shirt, 0, -0.07, 0);
    if (look.stripes !== undefined) add(arm, tube(0.124, 0.124, 0.04, true), look.stripes, 0, -0.08, 0);
    add(arm, new THREE.CapsuleGeometry(0.07, 0.2, 4, 10), skin, 0, -0.25, 0);
    add(arm, sph(0.085), skin, 0, -0.38, 0);
  }

  // --- legs: the shorts down to the hem, a bare shin, selipar ---
  const top = 0.03;
  const bot = hem - 0.42;
  for (const leg of [legL, legR]) {
    add(leg, tube(0.13, 0.135, top - bot), shorts, 0, (top + bot) / 2, 0);
    add(leg, new THREE.CapsuleGeometry(0.068, Math.max(0.01, bot + 0.36), 4, 10), skin, 0, (bot - 0.36) / 2, 0);
    add(leg, sph(0.075, 12, 8), skin, 0, -0.385, 0.05, [1, 0.5, 1.5]); // the foot
    add(leg, tube(0.085, 0.085, 0.015), strap, 0, -0.4125, 0.04, [1, 1, 1.7]); // the sole: coloured under...
    add(leg, tube(0.085, 0.085, 0.015), WHITE, 0, -0.3975, 0.04, [1, 1, 1.7]); // ...white on top
    add(leg, new THREE.TorusGeometry(0.068, 0.016, 6, 12, Math.PI), strap, 0, -0.39, 0.06, [1, 0.6, 1], [-0.35, 0, 0]); // the strap over the foot
  }

  for (const [to, byMat] of parts)
    for (const [m, geos] of byMat) {
      const o = new THREE.Mesh(mergeGeometries(geos), m);
      o.castShadow = o.receiveShadow = true;
      to.add(o);
    }
  return { root, body, armL, armR, legL, legR };
}
