import * as THREE from "three";
import { clay, tone } from "../kit";
import { GLOW, pool, bake, box, planks, tiles } from "./ayam-art";
import { HALF_D, HALF_W, LAND_X, SHIP, TITI, type Junk, type Tambing, type Village } from "./tambang-map";

/** Models for Tambang Rush, boxes and extrusions in the kit's clay look: the river, the wharf, stilt villages, boats, the ship, rubbish. */

const wood = clay(0x8a6040, { roughness: 0.85 });
const pileMat = clay(0x5b3f2c, { roughness: 0.9 });
const white = clay(0xf6f2ea, { roughness: 0.6 });
const ink = clay(0x2e2530, { roughness: 0.4, sheen: 0, bump: 0 });
const zinc = clay(0x9fb4be, { roughness: 0.45, metalness: 0.3, sheen: 0, bump: 0.01, side: THREE.DoubleSide });
const deckMat = () => clay(0xffffff, { map: planks(4, 4), roughness: 0.8, bump: 0.04 });
const WALLS = [0xf7d9a8, 0xbfe3c9, 0xf6c3c3, 0xc9d8f2, 0xf3e6b0, 0xe2c9f0, 0xfff3df];

/** Water: a big plane rippled in the vertex shader (no CPU work), glossy so it mirrors the sky; plus the diorama's cut sides. */
export function water(scene: THREE.Scene) {
  const W = HALF_W - LAND_X + 0.8;
  const D = HALF_D * 2 + 1.6;
  const time = { value: 0 };
  const mat = new THREE.MeshPhysicalMaterial({ color: tone(0x3f8c84), roughness: 0.1, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.2 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nfloat wv(vec2 p){return 0.05*sin(p.x*0.55+uTime*1.3)+0.04*sin(p.y*0.8-uTime*1.7+p.x*0.3)+0.025*sin((p.x+p.y)*1.4+uTime*2.3);}")
      .replace("#include <beginnormal_vertex>", "float h0=wv(position.xz);\nvec3 objectNormal=normalize(vec3(-(wv(position.xz+vec2(0.1,0.0))-h0)*10.0,1.0,-(wv(position.xz+vec2(0.0,0.1))-h0)*10.0));\n#ifdef USE_TANGENT\nvec3 objectTangent=vec3(tangent.xyz);\n#endif")
      .replace("#include <begin_vertex>", "vec3 transformed=vec3(position);\ntransformed.y+=h0;");
  };
  const geo = new THREE.PlaneGeometry(W, D, 160, 92).rotateX(-Math.PI / 2).translate(LAND_X + W / 2, 0, 0);
  const surface = new THREE.Mesh(geo, mat);
  surface.receiveShadow = true;
  // the diorama: a block of murky river under the surface, on an earth slab
  const body = box(W, 1.4, D, clay(0x2f6e68, { roughness: 0.3, bump: 0 }), LAND_X + W / 2, -1.45, 0, 0.05);
  const slab = box(HALF_W * 2 + 4.4, 0.7, D + 0.6, clay(0x94544a, { roughness: 0.9, bump: 0.05 }), -2.2 + 0.4, -2.1, 0, 0.25);
  scene.add(surface, body, slab);
  return { surface, update: (t: number) => (time.value = t) };
}

/** The town bank: a concrete wharf with a kerb, a road, a row of two-storey shophouses facing the river. */
export function land(scene: THREE.Scene) {
  const g = new THREE.Group();
  const x0 = -HALF_W - 2.2;
  const w = LAND_X - x0;
  const D = HALF_D * 2 + 1.6;
  g.add(box(w, 2.4, D, clay(0x94544a, { roughness: 0.9, bump: 0.05 }), x0 + w / 2, -1.8, 0, 0.2));
  g.add(box(w - 3, 0.3, D, clay(0x61a34d, { roughness: 0.85, bump: 0.04 }), x0 + (w - 3) / 2, 0.6, 0, 0.1));
  g.add(box(3.2, 0.35, D, clay(0xcfc6b4, { roughness: 0.95, bump: 0.08 }), LAND_X - 1.6, 0.6, 0, 0.05)); // the wharf
  g.add(box(0.3, 0.25, D, clay(0xe8e0d0, { roughness: 0.9 }), LAND_X - 0.15, 0.95, 0, 0.04)); // its kerb
  g.add(box(3, 0.06, D, clay(0x4a4650, { roughness: 0.95, bump: 0.06 }), -35.2, 0.9, 0, 0)); // the road
  for (let z = -HALF_D + 1.5; z < HALF_D; z += 2.4) g.add(box(0.12, 0.02, 1.1, clay(0xfff3df, { roughness: 0.8, bump: 0 }), -35.2, 0.96, z, 0));
  for (let i = 0; i < 7; i++) {
    const z = -HALF_D + 3.2 + i * 6.6;
    const c = WALLS[i % WALLS.length];
    const wall = clay(tone(c), { roughness: 0.85 });
    g.add(box(3.2, 4.6, 6.2, wall, -39, 0.9, z, 0.05));
    g.add(box(0.2, 1.9, 5.6, ink, -37.35, 0.9, z, 0)); // the five-foot way, dark under the upper floor
    for (const dz of [-1.8, 0, 1.8]) g.add(box(0.12, 1.0, 1.1, (i + dz) % 3 ? GLOW : clay(0x35505e, { roughness: 0.2, sheen: 0, bump: 0 }), -37.35, 3.1, z + dz, 0)); // upstairs windows, most of them lit at night
    pool(g, -35.6, 0.98, z, 2.4);
    g.add(box(3.4, 0.45, 6.4, clay(0xfff3df, { roughness: 0.7 }), -39, 5.5, z, 0.04)); // parapet
    g.add(box(0.15, 0.5, 4, clay(tone(WALLS[(i + 3) % WALLS.length]), { roughness: 0.7 }), -37.3, 2.35, z, 0.02)); // the shop sign
  }
  scene.add(bake(g));
}

/** A Kampong Ayer group: a plank deck on stilts covering its box, four houses on it with zinc or tile roofs. */
export function village(v: Village, seed: number): THREE.Group {
  const g = new THREE.Group();
  g.add(box(v.w, 0.22, v.d, deckMat(), v.x, 0.9, v.z, 0.03));
  let s = seed * 9301 + 49297;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (const [qx, qz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const hw = v.w * 0.36 + rnd() * 0.5;
    const hd = v.d * 0.34 + rnd() * 0.6;
    const x = v.x + qx * (v.w / 4 + 0.15);
    const z = v.z + qz * (v.d / 4 + 0.1);
    const wall = clay(tone(WALLS[Math.floor(rnd() * WALLS.length)]), { roughness: 0.85, map: planks(hw / 1.2, 1.4, ["#ffffff", "#f4f4f4", "#fafafa", "#efefef"]) });
    const hgt = 1.7 + rnd() * 0.4;
    g.add(box(hw, hgt, hd, wall, x, 1.12, z, 0.04));
    g.add(box(0.9, 1.5, 0.08, clay(0x6b4a30, { roughness: 0.8 }), x, 1.12, z + qz * (hd / 2 + 0.02), 0)); // the door, toward the channel
    for (const sx of [-1, 1]) g.add(box(0.7, 0.62, 0.08, GLOW, x + sx * hw * 0.32, 1.65, z + hd / 2 + 0.02, 0)); // windows to the front, lit in the evening
    g.add(box(0.08, 0.62, 0.8, GLOW, x + qx * (hw / 2 + 0.02), 1.65, z, 0));
    // a gable roof along x, zinc or clay tile
    const tile = rnd() < 0.5;
    const roof = tile ? clay(0xffffff, { map: tiles(hw / 1.2, 2), roughness: 0.75, side: THREE.DoubleSide }) : zinc;
    const half = hd / 2 + 0.35;
    const pitch = 0.5;
    for (const side of [-1, 1]) {
      const r = box(hw + 0.5, 0.08, half / Math.cos(pitch), roof, 0, 0, 0, 0);
      r.position.set(x, 1.12 + hgt + Math.tan(pitch) * half * 0.5 - 0.04, z + (side * half) / 2);
      r.rotation.x = side * pitch;
      g.add(r);
    }
  }
  // potted plants and a washing line on the deck's free cross
  for (let i = 0; i < 4; i++) g.add(box(0.35, 0.35, 0.35, clay(0xc4623a, { roughness: 0.8 }), v.x + (rnd() - 0.5) * 0.8, 1.12, v.z + (i - 1.5) * (v.d / 4.5), 0.06), box(0.5, 0.4, 0.5, clay(0x5fae4a, { roughness: 0.8 }), v.x + (rnd() - 0.5) * 0.8, 1.45, v.z + (i - 1.5) * (v.d / 4.5), 0.2));
  return bake(g);
}

/** A tambing: a plank deck on its pier box, with tyres on the berth side and a post for the sign. */
export function pier(t: Tambing): THREE.Group {
  const g = new THREE.Group();
  const p = t.pier;
  g.add(box(p.w + (t.village < 0 ? 0 : 0.3), 0.18, p.d, deckMat(), p.x - t.face * (t.village < 0 ? 0 : 0.15), 0.78, p.z, 0.03));
  for (const dz of [-0.55, 0.55]) {
    const tyre = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.09, 8, 16), ink);
    tyre.position.set(p.x + t.face * (p.w / 2 + 0.05), 0.55, p.z + dz);
    tyre.rotation.y = Math.PI / 2;
    g.add(tyre);
  }
  g.add(box(0.1, 1.4, 0.1, wood, p.x, 0.95, p.z - p.d / 2 + 0.1, 0.02));
  g.add(box(0.12, 0.45, 0.9, clay(tone(t.color), { roughness: 0.7 }), p.x, 2.0, p.z - p.d / 2 + 0.1, 0.03));
  g.add(box(0.2, 0.26, 0.2, GLOW, p.x, 2.48, p.z - p.d / 2 + 0.1, 0.04)); // a lamp on the post: the berths are easy to find at night
  pool(g, p.x + t.face * 1.2, 0.2, p.z, 3.4);
  return bake(g);
}
/** Every pile under every deck in one draw: decks' edges every 1.4 m, pier corners, titi ends. */
export function piles(scene: THREE.Scene, villages: Village[], tambing: Tambing[]) {
  const at: [number, number][] = [];
  for (const v of villages)
    for (let k = 0; k <= 1; k += 1 / Math.round(v.w / 1.4)) for (const sz of [-1, 1]) at.push([v.x - v.w / 2 + k * v.w, v.z + (sz * v.d) / 2]);
  for (const v of villages)
    for (let k = 1 / Math.round(v.d / 1.4); k < 1; k += 1 / Math.round(v.d / 1.4)) for (const sx of [-1, 1]) at.push([v.x + (sx * v.w) / 2, v.z - v.d / 2 + k * v.d]);
  for (const t of tambing) for (const sz of [-1, 1]) at.push([t.pier.x + (t.face * t.pier.w) / 2, t.pier.z + (sz * t.pier.d) / 2 * 0.85]);
  const m = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.13, 2.2, 7).translate(0, -0.3, 0), pileMat, at.length);
  at.forEach(([x, z], i) => m.setMatrixAt(i, new THREE.Matrix4().setPosition(x, 0, z)));
  m.castShadow = true;
  scene.add(m);
}
/** A low titi over a channel: planks and a hand rail, high enough for a slow boat with ducked heads. */
export function titi(scene: THREE.Scene) {
  const g = new THREE.Group();
  for (const b of TITI) {
    const along = b.w > b.d;
    g.add(box(b.w, 0.12, b.d, wood, b.x, 1.4, b.z, 0.02));
    for (const s of [-1, 1]) g.add(box(along ? b.w : 0.06, 0.5, along ? 0.06 : b.d, wood, b.x + (along ? 0 : s * (b.w / 2 - 0.05)), 1.52, b.z + (along ? s * (b.d / 2 - 0.05) : 0), 0));
  }
  scene.add(bake(g));
}
/** Where passengers sit (x, z in the boat, facing forward): the front bench, then the extra bench. */
export const SEAT_AT: [number, number][] = [[-0.33, 0.55], [0.33, 0.55], [-0.33, -0.45], [0.33, -0.45]];
const HULL_SHAPE = (() => {
  const s = new THREE.Shape();
  s.moveTo(-0.75, -2.3);
  s.lineTo(0.75, -2.3);
  s.lineTo(0.78, 0.6);
  s.quadraticCurveTo(0.7, 1.9, 0, 2.35);
  s.quadraticCurveTo(-0.7, 1.9, -0.78, 0.6);
  s.closePath();
  return s;
})();
const slabOf = (shape: THREE.Shape, depth: number, y: number, k = 1) =>
  new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 2, curveSegments: 10 }).rotateX(Math.PI / 2).scale(k, 1, k).translate(0, y + depth, 0);

/**
 * A water taxi, 4.6 m long, facing +z: white hull, a gunwale stripe in `stripe`, a covered bow in `bow` (the colour you
 * read from far away), plank floor, a bench (and a named "bench2" the power-up shows), an outboard. Origin at the waterline.
 */
export function boat(bow: number, stripe: number): { g: THREE.Group; bench2: THREE.Object3D } {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(slabOf(HULL_SHAPE, 0.55, -0.25), white);
  const band = new THREE.Mesh(slabOf(HULL_SHAPE, 0.1, 0.2, 1.04), clay(tone(stripe), { roughness: 0.6 }));
  const floor = new THREE.Mesh(slabOf(HULL_SHAPE, 0.02, 0.3, 0.86), deckMat());
  hull.castShadow = band.castShadow = true;
  g.add(hull, band, floor);
  const cover = box(1.15, 0.4, 0.9, clay(tone(bow), { roughness: 0.55 }), 0, 0.3, 1.55, 0.12);
  g.add(cover);
  g.add(box(1.0, 0.05, 0.06, clay(0x35505e, { roughness: 0.2, sheen: 0, bump: 0 }), 0, 0.7, 1.08, 0)); // windscreen
  g.add(box(1.35, 0.1, 0.34, wood, 0, 0.45, SEAT_AT[0][1], 0.03));
  g.add(box(0.5, 0.1, 0.4, wood, 0, 0.45, -1.75, 0.03)); // the driver's seat
  g.add(box(0.34, 0.55, 0.42, ink, 0, 0.3, -2.45, 0.08)); // outboard
  g.add(box(0.1, 0.6, 0.1, ink, 0, -0.3, -2.5, 0));
  g.add(box(0.05, 0.7, 0.05, ink, 0, 0.3, -1.38, 0), box(0.16, 0.18, 0.16, GLOW, 0, 1.0, -1.38, 0.03)); // the taxi's lamp
  pool(g, 0, 0.14, 0.6, 4.2);
  bake(g);
  const bench2 = box(1.35, 0.1, 0.34, wood, 0, 0.45, SEAT_AT[2][1], 0.03);
  bench2.name = "bench2";
  bench2.visible = false;
  g.add(bench2);
  return { g, bench2 };
}

/** The cruise ship, facing +z, 30 m: a white hull with a blue band, three decks of windows, lifeboats, a funnel. */
export function ship(): THREE.Group {
  const g = new THREE.Group();
  const L = SHIP.len / 2;
  const W = SHIP.wid / 2;
  const s = new THREE.Shape();
  s.moveTo(-W, -L);
  s.lineTo(W, -L);
  s.lineTo(W, L - 7);
  s.quadraticCurveTo(W * 0.9, L - 1.5, 0, L);
  s.quadraticCurveTo(-W * 0.9, L - 1.5, -W, L - 7);
  s.closePath();
  const hull = new THREE.Mesh(slabOf(s, 2.8, -0.8), white);
  const band = new THREE.Mesh(slabOf(s, 0.45, 1.2, 1.01), clay(0x2f5fa8, { roughness: 0.5 }));
  const red = new THREE.Mesh(slabOf(s, 0.5, -0.9, 1.005), clay(0xb8443c, { roughness: 0.6 }));
  g.add(hull, band, red);
  const decks: [number, number, number, number][] = [[W * 2 - 0.8, 2.0, 20, 2.0], [W * 2 - 1.6, 1.8, 15, 4.0], [W * 2 - 2.4, 1.4, 6, 5.8]];
  decks.forEach(([w, h, d, y], i) => {
    const z = i === 2 ? 4 : 0;
    g.add(box(w, h, d, white, 0, y, z, 0.15));
    for (const sx of [-1, 1]) g.add(box(0.06, h * 0.35, d - 1, GLOW, sx * (w / 2 + 0.01), y + h * 0.45, z, 0));
  });
  for (const sx of [-1, 1]) for (const z of [-6, -2, 2, 6]) g.add(box(0.7, 0.55, 2.2, clay(0xff8a3d, { roughness: 0.6 }), sx * (W - 0.55), 4.1, z, 0.2));
  const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 2.6, 14), clay(0x2f5fa8, { roughness: 0.5 }));
  funnel.position.set(0, 7.1, -5);
  funnel.castShadow = true;
  g.add(funnel, box(1.9, 0.5, 1.9, white, 0, 8.3, -5, 0.2));
  return bake(g);
}

/** Rubbish: one shape and material per kind, for instancing. */
export function junkParts(): Record<Junk, { geo: THREE.BufferGeometry; mat: THREE.Material }> {
  const m = (c: number, o: THREE.MeshPhysicalMaterialParameters = {}) => clay(c, { roughness: 0.7, ...o });
  return {
    bag: { geo: new THREE.SphereGeometry(0.3, 9, 6).scale(1, 0.35, 0.8), mat: m(0xf3f3ee, { roughness: 0.3 }) },
    bottle: { geo: new THREE.CylinderGeometry(0.08, 0.08, 0.42, 8).rotateZ(Math.PI / 2), mat: m(0x8fd8a8, { roughness: 0.15 }) },
    box: { geo: new THREE.BoxGeometry(0.6, 0.22, 0.45), mat: m(0xfbfbf6, { roughness: 0.95 }) },
    frond: { geo: new THREE.BoxGeometry(1.1, 0.04, 0.28), mat: m(0x7aa84a) },
    clump: { geo: new THREE.IcosahedronGeometry(1, 1).scale(1.3, 0.16, 1.3), mat: m(0x4f8a3a, { flatShading: true }) },
    log: { geo: new THREE.CylinderGeometry(0.25, 0.28, 2.2, 9).rotateZ(Math.PI / 2), mat: m(0x7a5236, { roughness: 0.9 }) },
    drum: { geo: new THREE.CylinderGeometry(0.4, 0.4, 0.9, 12).rotateZ(Math.PI / 2), mat: m(0x3f6fb0, { roughness: 0.5 }) },
  };
}

/** The extra-bench power-up: a crate with a bench on it, floating in a glowing ring. */
export function crate(): THREE.Group {
  const g = new THREE.Group();
  g.add(box(0.9, 0.6, 0.9, clay(0xffffff, { map: planks(1, 1), roughness: 0.8 }), 0, -0.15, 0, 0.06));
  g.add(box(1.0, 0.1, 0.34, clay(0xffd661, { roughness: 0.6 }), 0, 0.5, 0, 0.03));
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.25, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: tone(0xffd661), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
  ring.name = "ring";
  ring.position.y = 0.08;
  g.add(ring);
  return g;
}
