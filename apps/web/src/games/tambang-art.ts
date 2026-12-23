import * as THREE from "three";
import { clay, tone } from "../kit";
import { buddy, gait, sit, type Buddy, type Look } from "../kit/buddy";
import {
  DARK, GLOSS, GLOW, GREY, LEAF, RUST, TILE, TIMBER, V, WHITE, WOOD, ZINC,
  aerial, bake, ball, banana, cable, car, cat, copies, cube, door, dye, fern, frond, gable, hibiscus, jar, lump, mesh, metres, paint, pole, pool, pot, put, rail, stall, turned, washing, wind, window_,
} from "./ayam-art";
import { rng } from "./ayam-map";
import { BANK_X, HALF_D, HALF_W, LAND_X, MOORED, SHIP, TAMBING, TITI, VILLAGES, shore, type Box, type Junk, type Tambing, type Village } from "./tambang-map";

/**
 * Models for Tambang Rush: the Brunei river between the town waterfront (golden-domed mosque, shophouses, promenade) and
 * Kampong Ayer (timber houses on stilts, titian, power lines), with mangrove on the far bank. Same tools and paints as
 * Ayam Rush's street; everything that stands still is baked to one mesh per material.
 */

type C = THREE.ColorRepresentation;
type V3 = [number, number, number];

/** The top of the village decks, the piers and the wharf. */
export const DECK = 1.1;
export const PIER_Y = 0.92;
const WHARF = 0.95;
const MARBLE = 0xf1e8d6;
const GOLD = clay(0xe8ac32, { roughness: 0.28, metalness: 0.75, sheen: 0, bump: 0, emissive: 0xff8412, emissiveIntensity: 0 }); // floodlit after dark

// ---------------------------------------------------------------- the water

const FW = HALF_W * 2; // the shore and foam maps cover the field
const FD = HALF_D * 2;
const bytes = (w: number, h: number, data: Uint8Array<ArrayBuffer>, format: THREE.PixelFormat) => {
  const t = new THREE.DataTexture(data, w, h, format);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
};
/** Ripples that tile: the slope of the surface in r and g, its height in b, and broad soft blotches in a. */
const ripples = () => {
  const N = 256;
  const r = rng(77);
  const waves = Array.from({ length: 22 }, (_, i) => {
    const k = 2 + Math.floor((i / 22) * 13);
    const a = r() * Math.PI * 2;
    return { kx: Math.round(Math.cos(a) * k), ky: Math.round(Math.sin(a) * k), p: r() * 6.3, a: 1 / (k + 1) };
  });
  const broad = Array.from({ length: 9 }, () => ({ kx: Math.round((r() - 0.5) * 8), ky: Math.round((r() - 0.5) * 8), p: r() * 6.3 }));
  const h = new Float32Array(N * N);
  const T = (Math.PI * 2) / N;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let s = 0;
    for (const w of waves) s += w.a * (1 - Math.abs(Math.sin((w.kx * x + w.ky * y) * T * 0.5 * 2 + w.p)) * 1.6); // sharp crests, round troughs
    h[y * N + x] = s;
  }
  const [lo, hi] = h.reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [9, -9]);
  const d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const at = (i: number, j: number) => h[((j + N) % N) * N + ((i + N) % N)];
    let b = 0;
    for (const w of broad) b += Math.sin((w.kx * x + w.ky * y) * T + w.p);
    d.set([128 + (at(x + 1, y) - at(x - 1, y)) * 420, 128 + (at(x, y + 1) - at(x, y - 1)) * 420, ((at(x, y) - lo) / (hi - lo)) * 255, 128 + b * 22].map((v) => Math.max(0, Math.min(255, v))), (y * N + x) * 4);
  }
  const t = bytes(N, N, d, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  return t;
};
/** How far each spot is from the nearest solid, -2..8 m in a byte. */
const shoreMap = () => {
  const [w, h] = [FW * 4, FD * 4];
  const d = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) d[j * w + i] = Math.max(0, Math.min(255, ((shore((i + 0.5) / 4 - HALF_W, (j + 0.5) / 4 - HALF_D) + 2) / 10) * 255));
  return bytes(w, h, d, THREE.RedFormat);
};

/**
 * The river: rippled in the shaders, green-brown and paler over the shallows, dark under the decks, with foam lapping at
 * every pile and bank. `foam(x, z, r, a)` leaves foam on the water (wakes, splashes) that spreads and fades by itself.
 */
export function water(scene: THREE.Scene) {
  const u = {
    uTime: { value: 0 }, uRip: { value: ripples() }, uShore: { value: shoreMap() }, uFoam: { value: null as THREE.Texture | null },
    uDeep: { value: new THREE.Color(0x1f5a47) }, uMid: { value: new THREE.Color(0x43836a) }, uShal: { value: new THREE.Color(0x8f8450) }, uFroth: { value: new THREE.Color(0xeef6ee) },
  };
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.2, metalness: 0, envMapIntensity: 0.7 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying vec2 vW;\nfloat wv(vec2 p){return 0.05*sin(p.x*0.55+uTime*1.3)+0.04*sin(p.y*0.8-uTime*1.7+p.x*0.3)+0.02*sin((p.x+p.y)*1.4+uTime*2.3);}")
      .replace("#include <begin_vertex>", "vec3 transformed=vec3(position);\nvW=position.xz;\ntransformed.y+=wv(position.xz);");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
varying vec2 vW;
uniform float uTime;
uniform sampler2D uRip, uShore, uFoam;
uniform vec3 uDeep, uMid, uShal, uFroth;`)
      .replace("#include <color_fragment>", `
  vec2 fuv = vW / vec2(${FW.toFixed(1)}, ${FD.toFixed(1)}) + 0.5;
  vec4 r1 = texture2D(uRip, vW / 11.0 + vec2(0.012, -0.05) * uTime);
  vec4 r2 = texture2D(uRip, vW.yx / 6.3 + vec2(-0.06, 0.018) * uTime);
  float streak = texture2D(uRip, vec2(vW.x / 38.0, vW.y / 130.0 - uTime * 0.006)).a;
  float d = texture2D(uShore, clamp(fuv, 0.002, 0.998)).r * 10.0 - 2.0 + (r1.a - 0.5) * 0.9;
  vec3 wet = mix(uDeep, uMid, clamp(streak * 1.1 - 0.12 + (r1.b - 0.5) * 0.35, 0.0, 1.0));
  float bank = min(vW.x - ${(LAND_X + 0.01).toFixed(2)}, ${(BANK_X + 0.01).toFixed(2)} - vW.x) + (r1.a - 0.5) * 3.0 + (streak - 0.5) * 4.0;
  wet = mix(uShal, wet, smoothstep(-1.5, 6.5, bank) * 0.85 + 0.15 * smoothstep(-0.5, 3.0, d)); // silt along the banks
  wet *= mix(0.42, 1.0, smoothstep(-1.1, 0.5, d)); // under the decks
  wet += vec3(0.05, 0.09, 0.075) * smoothstep(0.62, 0.95, r1.b * 0.5 + r2.b * 0.55); // light through the crests
  float lap = 0.45 + 0.3 * sin(uTime * 0.9 + r1.a * 14.0);
  float froth = smoothstep(0.16, 0.0, abs(d - lap)) * smoothstep(0.35, 0.6, r2.b) * 0.65;
  float wake = fuv.x > 0.0 && fuv.x < 1.0 && fuv.y > 0.0 && fuv.y < 1.0 ? texture2D(uFoam, fuv).r : 0.0;
  froth = max(froth, smoothstep(0.32, 0.72, wake * 1.25 + (r1.b + r2.b - 1.0) * 0.55 * smoothstep(0.0, 0.25, wake)));
  froth = max(froth, wake * 0.28);
  diffuseColor.rgb = mix(wet, uFroth, froth);`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(roughness, 0.8, froth);")
      .replace("#include <normal_fragment_maps>", `
  vec2 slope = (r1.xy + r2.yx - 1.0) * 0.42 * (1.0 - froth * 0.6);
  normal = normalize(normal - (viewMatrix * vec4(slope.x, 0.0, slope.y, 0.0)).xyz);`);
  };
  const surface = new THREE.Mesh(new THREE.PlaneGeometry(FW + 50, FD + 90, 150, 146).rotateX(-Math.PI / 2), mat);
  surface.receiveShadow = true;
  scene.add(surface);

  // the foam: a coarse grid the wakes are stamped into; each step it spreads a little and fades
  const [w, h] = [FW * 2, FD * 2];
  let a = new Float32Array(w * h);
  let b = new Float32Array(w * h);
  const px = new Uint8Array(w * h);
  const tex = bytes(w, h, px, THREE.RedFormat);
  u.uFoam.value = tex;
  let due = 0;
  return {
    foam(x: number, z: number, r: number, k: number) {
      const [cx, cz, cr] = [(x + HALF_W) * 2 - 0.5, (z + HALF_D) * 2 - 0.5, r * 2];
      for (let j = Math.max(0, Math.ceil(cz - cr)); j <= Math.min(h - 1, cz + cr); j++)
        for (let i = Math.max(0, Math.ceil(cx - cr)); i <= Math.min(w - 1, cx + cr); i++) {
          const f = k * (1 - Math.hypot(i - cx, j - cz) / cr);
          if (f > a[j * w + i]) a[j * w + i] = f;
        }
    },
    update(dt: number, t: number) {
      u.uTime.value = t;
      due += dt;
      if (due < 0.05) return;
      const keep = Math.exp(-0.62 * due);
      const mix = Math.min(0.24, due * 1.6);
      due = 0;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const n = j * w + i;
        const side = (a[i ? n - 1 : n] + a[i < w - 1 ? n + 1 : n] + a[j ? n - w : n] + a[j < h - 1 ? n + w : n]) / 4;
        b[n] = (a[n] + (side - a[n]) * mix) * keep;
        px[n] = Math.min(255, b[n] * 255);
      }
      [a, b] = [b, a];
      tex.needsUpdate = true;
    },
    dispose() {
      for (const k of [u.uRip, u.uShore, u.uFoam]) k.value?.dispose();
      mat.dispose();
    },
  };
}

// ---------------------------------------------------------------- small shared pieces

/** A lamp's light on the water: a pool drawn out toward the camera, as a reflection is. */
const glimmer = (g: THREE.Object3D, x: number, z: number, r = 2.4) => {
  pool(g, x, 0.2, z + r * 0.7, r);
  dim(g).scale.set(0.6, 1, 1.9);
};
/** Water gives back less of a lamp's light than planks do: turn the last pool down. */
const dim = (g: THREE.Object3D) => {
  const o = g.children[g.children.length - 1] as THREE.Mesh;
  const c = o.geometry.attributes.color.array as Float32Array;
  for (let i = 0; i < c.length; i++) c[i] *= 0.24;
  return o;
};
/** A sagging wire with something hung on it: warm bulbs, or pennants in `flags`' colours. */
const string = (g: THREE.Object3D, a: V3, b: V3, sag: number, flags?: C[]) => {
  cable(g, a, b, sag, 0x4a4038, 0.022);
  const n = Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / (flags ? 0.55 : 0.8));
  const ry = -Math.atan2(b[2] - a[2], b[0] - a[0]);
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const [x, y, z] = [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t);
    const drop = y - sag * 4 * t * (1 - t);
    if (flags) mesh(g, dye(new THREE.ConeGeometry(0.17, 0.36, 3).scale(1, 1, 0.12), flags[i % flags.length]), V, x, drop - 0.19, z, [Math.PI, ry, 0]);
    else mesh(g, new THREE.SphereGeometry(0.13, 7, 5), GLOW, x, drop - 0.08, z).castShadow = false;
  }
};
/** A hipped roof tier: a square pyramid cut at `top` half width. */
const hip = (g: THREE.Object3D, w: number, d: number, h: number, top: number, x: number, y: number, z: number, m: THREE.Material, c: C) => {
  const geo = new THREE.CylinderGeometry(top * Math.SQRT2, Math.SQRT2 / 2, h, 4, 1).rotateY(Math.PI / 4).scale(w, 1, d);
  mesh(g, dye(metres(geo), c), m, x, y + h / 2, z);
};
/** An onion dome from its foot at `y`, radius r, with a finial. */
const dome = (g: THREE.Object3D, r: number, x: number, y: number, z: number, m: THREE.Material, c: C) => {
  turned(g, [[r * 0.94, 0], [r * 1.02, r * 0.22], [r, r * 0.5], [r * 0.86, r * 0.84], [r * 0.6, r * 1.14], [r * 0.3, r * 1.34], [r * 0.08, r * 1.5], [0, r * 1.56]], c, x, y, z, m);
  pole(g, r * 0.05 + 0.02, 0.015, r * 0.6 + 0.2, 0xfff0c0, x, y + r * 1.45, z, { m: GOLD, n: 6 });
  ball(g, r * 0.08 + 0.03, 0xfff0c0, x, y + r * 1.75, z, [1, 1, 1], { m: GOLD, n: 8 });
};
const SKIN = clay(0xffffff, { roughness: 0.66, vertexColors: true, sheen: 0, bump: 0 }); // everyone who never moves shares it, so they bake together
/** Someone who stays where they are: posed once, then part of the set. */
const person = (g: THREE.Object3D, x: number, y: number, z: number, ry: number, look: Look, pose?: (b: Buddy) => void) => {
  const b = buddy(look);
  b.root.scale.setScalar(1.15);
  b.armL.rotation.z = -0.08;
  b.armR.rotation.z = 0.08;
  pose?.(b);
  b.root.traverse((o) => o instanceof THREE.Mesh && (o.material = SKIN));
  b.root.position.x = x;
  b.root.position.y += y;
  b.root.position.z = z;
  b.root.rotation.y = ry;
  g.add(b.root);
};
/** Sitting on the edge with a line in the water. */
const angler = (g: THREE.Object3D, x: number, y: number, z: number, ry: number, look: Look) => {
  person(g, x, y, z, ry, look, (b) => {
    sit(b, 0.12);
    b.armR.rotation.x = -0.9;
    b.foreR.rotation.x = -0.5;
  });
  const [s, c] = [Math.sin(ry), Math.cos(ry)];
  cable(g, [x + s * 0.4, y + 0.7, z + c * 0.4], [x + s * 2.2, y + 1.7, z + c * 2.2], 0, 0xb98552, 0.025);
  cable(g, [x + s * 2.2, y + 1.7, z + c * 2.2], [x + s * 2.4, 0.05, z + c * 2.4], 0, 0xe8e6de, 0.008);
  ball(g, 0.08, 0xe0503a, x + s * 2.4, 0.08, z + c * 2.4, [1, 1, 1], { n: 6 });
  pole(g, 0.13, 0.15, 0.28, 0x4f93b8, x + c * 0.6, y, z - s * 0.6, { n: 9 });
};

// ---------------------------------------------------------------- boats

const L = 5.8; // a perahu, stern to bow
const beam = (t: number) => 0.84 * (t < 0.5 ? 0.8 + 0.2 * Math.sin((t / 0.5) * (Math.PI / 2)) : Math.max(0.03, 1 - ((t - 0.5) / 0.5) ** 2.3));
const sheer = (t: number) => 0.44 + 0.1 * Math.max(0, 0.2 - t) + 0.62 * Math.max(0, (t - 0.5) / 0.5) ** 2.3; // the bow sweeps up
const keel = (t: number) => -0.32 + 0.55 * Math.max(0, (t - 0.7) / 0.3) ** 2;
const along = (t: number, u: number) => -L / 2 + L * t + 0.35 * u * Math.max(0, (t - 0.65) / 0.35) ** 2; // and leans out over the water
/** A skin over a grid of points, facing the way i x j turns. */
const skin = (ni: number, nj: number, at: (i: number, j: number) => V3, flip = false) => {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= ni; i++) for (let j = 0; j <= nj; j++) pos.push(...at(i / ni, j / nj));
  for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) {
    const [a, b, c, d] = [i * (nj + 1) + j, (i + 1) * (nj + 1) + j, i * (nj + 1) + j + 1, (i + 1) * (nj + 1) + j + 1];
    idx.push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c]));
  }
  const g = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
};
/** One colour band of the hull, from u0 (keel 0) up to u1 (gunwale 1), both sides; `inset` > 0 is the inside. */
const strake = (g: THREE.Object3D, u0: number, u1: number, c: C, m: THREE.Material = GLOSS, inset = 0) => {
  for (const s of [-1, 1])
    mesh(g, dye(skin(18, 3, (t, k) => {
      const u = u0 + (u1 - u0) * k;
      return [s * Math.max(0.01, beam(t) * (1 - (1 - u) ** 2.4) - inset), keel(t) + (sheer(t) - keel(t)) * u ** 1.25, along(t, u)];
    }, s > 0 !== inset > 0), c), m, 0, 0, 0);
};
/** A deck or the bottom boards: from side to side, t0 to t1 along the boat. */
const boards = (g: THREE.Object3D, t0: number, t1: number, y: (t: number) => number, k: number, c: C, m: THREE.Material) => {
  const geo = skin(8, 4, (t, s) => {
    const q = t0 + (t1 - t0) * t;
    return [(s * 2 - 1) * beam(q) * k, y(q) + 0.05 * (1 - (s * 2 - 1) ** 2), along(q, 1)];
  });
  mesh(g, dye(m === WOOD ? metres(geo) : geo, c), m, 0, 0, 0);
};
/** Where passengers sit (x, z in the boat, facing forward): the front bench, then the extra bench. */
export const SEAT_AT: [number, number][] = [[-0.33, 0.85], [0.33, 0.85], [-0.33, -0.35], [0.33, -0.35]];
export const DRIVER_Z = -1.75;
export const BOW_Z = L / 2;
/** A perahu tambang, facing +z, origin at the waterline: a long plank hull in painted bands, the bow swept up. `roof`: a canvas awning on posts. */
const perahu = (g: THREE.Object3D, bow: C, stripe: C, roof?: [C, C]) => {
  strake(g, 0, 0.42, 0x7a3a30);
  strake(g, 0.42, 0.68, 0xf6efdc);
  strake(g, 0.68, 0.94, stripe);
  strake(g, 0.94, 1, 0xf6efdc);
  strake(g, 0.3, 1, 0xb98a58, V, 0.06);
  for (const s of [-1, 1]) mesh(g, dye(skin(18, 1, (t, k) => [s * Math.max(0.005, beam(t) + 0.03 - k * 0.1), sheer(t) + 0.02, along(t, 1)], s > 0), TIMBER), V, 0, 0, 0); // the gunwale
  cube(g, beam(0) * 1.9, 0.62, 0.08, 0xf6efdc, 0, -0.16, -L / 2, { m: GLOSS }); // the transom
  boards(g, 0.02, 0.76, () => 0.13, 0.84, 0xc99a66, WOOD);
  boards(g, 0.7, 0.995, (t) => sheer(t) + 0.02, 0.97, bow, GLOSS); // the painted foredeck: whose boat it is
  boards(g, 0.695, 0.72, (t) => sheer(t) + 0.045, 1, 0xf6efdc, GLOSS);
  boards(g, 0.86, 0.885, (t) => sheer(t) + 0.045, 1, 0xf6efdc, GLOSS);
  boards(g, 0, 0.1, (t) => sheer(t) + 0.01, 0.96, bow, GLOSS);
  cube(g, 0.1, 0.34, 0.12, DARK, 0, sheer(1) - 0.1, along(1, 1) - 0.12, { r: 0.03 }); // the stem post
  for (let i = 0; i < 7; i++) cube(g, beam(0.12 + i * 0.09) * 1.7, 0.05, 0.05, DARK, 0, 0.15, -L / 2 + L * (0.12 + i * 0.09)); // ribs
  cube(g, 1.5, 0.08, 0.42, 0xd9ab74, 0, 0.42, SEAT_AT[0][1], { m: WOOD, lie: true });
  cube(g, 1.42, 0.08, 0.42, 0xd9ab74, 0, 0.36, DRIVER_Z, { m: WOOD, lie: true });
  for (const [x] of SEAT_AT.slice(0, 2)) cube(g, 0.5, 0.06, 0.36, 0xe0793a, x, 0.49, SEAT_AT[0][1], { r: 0.03 }); // cushions
  // the outboard, its fuel can, a coil of rope, a bailer
  cube(g, 0.36, 0.42, 0.46, 0x2f3338, 0, 0.55, -L / 2 - 0.2, { m: GLOSS, r: 0.1 });
  cube(g, 0.37, 0.08, 0.47, 0xd8dde0, 0, 0.66, -L / 2 - 0.2, { m: GLOSS, r: 0.03 });
  cube(g, 0.14, 0.85, 0.2, 0x3a3f45, 0, -0.28, -L / 2 - 0.2);
  pole(g, 0.03, 0.03, 0.6, 0x2f3338, 0.12, 0.45, -L / 2 + 0.2, { rot: [Math.PI / 2 - 0.2, 0, 0], n: 6 });
  cube(g, 0.24, 0.3, 0.34, 0xc8402f, 0.42, 0.15, -2.35, { r: 0.05, m: GLOSS });
  mesh(g, dye(new THREE.TorusGeometry(0.17, 0.045, 5, 12), 0xe6cf9a), V, 0, sheer(0.78) + 0.1, along(0.78, 1), [Math.PI / 2 - 0.12, 0, 0]);
  pole(g, 0.1, 0.13, 0.18, 0x4f93b8, -0.42, 0.15, -2.35, { n: 8 });
  if (!roof) return;
  for (const s of [-1, 1]) for (const z of [-1.0, 0.25, 1.5]) pole(g, 0.028, 0.028, 1.2, 0xd8dde0, s * 0.7, 0.4, z, { n: 5 });
  for (let i = 0; i < 10; i++) {
    const a = (i / 9 - 0.5) * 1.5;
    cube(g, 0.21, 0.05, 2.9, roof[i % 2], Math.sin(a) * 1.18, 0.72 + Math.cos(a) * 1.1, 0.25, { rot: [0, 0, -a] });
  }
};

/** A water taxi: `bow` colours the foredeck (what you read from far away), `stripe` the hull. A named "bench2" is the power-up's seat. */
export function boat(bow: number, stripe: number, ai = false): { g: THREE.Group; bench2: THREE.Object3D } {
  const g = new THREE.Group();
  perahu(g, tone(bow), tone(stripe), ai ? [0x4f86b8, 0xf2e6cc] : undefined);
  pole(g, 0.025, 0.025, 0.95, 0x3a3f45, 0.62, 0.35, -2.55, { n: 5 });
  mesh(g, new THREE.SphereGeometry(0.1, 8, 6), GLOW, 0.62, 1.34, -2.55); // the taxi's lamp
  pool(g, 0, 0.18, 0.8, 4.2);
  dim(g);
  bake(g);
  const b2 = new THREE.Group();
  cube(b2, 1.5, 0.08, 0.42, 0xffd661, 0, 0.42, SEAT_AT[2][1], { m: WOOD, lie: true });
  b2.visible = false;
  g.add(b2);
  return { g, bench2: b2 };
}

/** The river cruiser, facing +z: a white hull with a blue sheer line, cabin decks with balconies, a sun deck with a pool, a bridge, lifeboats. */
export function ship(): THREE.Group {
  const g = new THREE.Group();
  const [H, W] = [SHIP.len / 2, SHIP.wid / 2];
  const outline = (k: number) => {
    const s = new THREE.Shape();
    s.moveTo(-W * k + 0.5, -H * k);
    s.lineTo(W * k - 0.5, -H * k);
    s.quadraticCurveTo(W * k, -H * k, W * k, -H * k + 1.5);
    s.lineTo(W * k, H * k - 9);
    s.quadraticCurveTo(W * 0.95 * k, H * k - 2.5, 0, H * k);
    s.quadraticCurveTo(-W * 0.95 * k, H * k - 2.5, -W * k, H * k - 9);
    s.lineTo(-W * k, -H * k + 1.5);
    s.quadraticCurveTo(-W * k, -H * k, -W * k + 0.5, -H * k);
    return s;
  };
  const slab = (k: number, y: number, h: number, c: C, m: THREE.Material = GLOSS) =>
    mesh(g, dye(new THREE.ExtrudeGeometry(outline(k), { depth: h, bevelEnabled: false, curveSegments: 10 }).rotateX(Math.PI / 2).translate(0, h, 0), c), m, 0, y, 0);
  slab(0.97, -0.8, 1.1, 0xa8443a);
  slab(0.985, 0.3, 1.5, 0xf6f1e6);
  slab(1, 1.8, 0.4, 0x2f63a8);
  slab(1, 2.2, 0.35, 0xf6f1e6);
  slab(0.965, 2.5, 0.08, 0xc99a66, WOOD); // the teak deck
  for (let i = 0; i < 15; i++) for (const s of [-1, 1]) mesh(g, new THREE.CylinderGeometry(0.2, 0.2, 0.08, 10).rotateZ(Math.PI / 2), GLOW, s * (W * 0.985), 1.15, -13.5 + i * 1.55); // portholes
  // two cabin decks: windows between balcony dividers, a rail round each
  for (const [k, w, d, y, z] of [[0, 6.4, 21, 2.58, -3.2], [1, 5.6, 17, 4.55, -3.6]]) {
    cube(g, w, 1.85, d, 0xf9f4e9, 0, y, z, { r: 0.18 });
    cube(g, w + 0.5, 0.12, d + 0.7, 0xf6f1e6, 0, y + 1.85, z, { r: 0.05 });
    const n = Math.round(d / 1.4);
    for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
      const at = z - d / 2 + ((i + 0.5) * d) / n;
      mesh(g, new THREE.BoxGeometry(0.06, 0.85, 0.95), GLOW, s * (w / 2 + 0.01), y + 0.95, at);
      cube(g, 0.35, 1.3, 0.06, 0x2f63a8, s * (w / 2 + 0.14), y, at + d / n / 2);
    }
    for (const x of [-1.8, -0.6, 0.6, 1.8]) mesh(g, new THREE.BoxGeometry(0.9, 0.85, 0.06), GLOW, x, y + 0.95, z - d / 2 - 0.01), mesh(g, new THREE.BoxGeometry(0.9, 0.85, 0.06), GLOW, x, y + 0.95, z + d / 2 + 0.01);
    if (!k) for (const s of [-1, 1]) rail(g, z - d / 2, z + d / 2, y + 1.95, s * (w / 2 + 0.12), 0xf6f1e6, "z");
  }
  // the bridge, looking over the bow
  cube(g, 5.4, 1.5, 2.6, 0xf9f4e9, 0, 6.5, 3.2, { r: 0.2 });
  mesh(g, new THREE.BoxGeometry(5.0, 0.6, 0.1), GLOW, 0, 7.4, 4.48);
  cube(g, 6.2, 0.14, 3.1, 0x2f63a8, 0, 8.0, 3.2, { r: 0.05 });
  pole(g, 0.09, 0.05, 2.4, 0xd8dde0, 0, 8.1, 2.8, { n: 6 });
  cube(g, 1.8, 0.09, 0.2, 0xd8dde0, 0, 9.3, 2.8);
  ball(g, 0.35, 0xf6f1e6, 1.7, 8.45, 2.6);
  // the sun deck: a pool, loungers under parasols, strings of bulbs from the funnel
  cube(g, 2.8, 0.2, 3.8, 0xf6f1e6, 0, 6.5, -1.4, { r: 0.08 });
  cube(g, 2.4, 0.05, 3.4, 0x58c4d8, 0, 6.68, -1.4, { m: GLOSS });
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
    cube(g, 0.45, 0.16, 1.1, i % 2 ? 0xe0793a : 0xf2c84b, s * 2.05, 6.52, -3 + i * 1.3, { r: 0.05 });
    if (i % 2) continue;
    pole(g, 0.03, 0.03, 1.3, WHITE, s * 2.4, 6.5, -2.4 + i * 1.3, { n: 5 });
    mesh(g, dye(new THREE.ConeGeometry(0.75, 0.35, 8), i ? 0xe05a4a : 0x4f9ad0), V, s * 2.4, 7.9, -2.4 + i * 1.3);
  }
  pole(g, 1.15, 0.9, 2.4, 0x2f63a8, 0, 6.5, -7.2, { m: GLOSS, n: 18 });
  pole(g, 0.99, 0.95, 0.5, 0xf2b83a, 0, 7.7, -7.2, { m: GLOSS, n: 18 });
  pole(g, 0.93, 0.93, 0.25, 0x2a2c30, 0, 8.9, -7.2, { n: 18 });
  for (const s of [-1, 1]) string(g, [s * 0.6, 8.8, -7.2], [s * 2.4, 8.3, 2], 0.5), string(g, [s * 0.4, 8.6, -7.8], [s * 2.6, 6.8, -11.6], 0.3);
  // lifeboats in their davits, the bow deck's winch and anchors
  for (const s of [-1, 1]) for (const z of [-10, -6.4, -2.8, 0.8]) {
    ball(g, 0.5, 0xf08038, s * (W - 0.35), 4.05, z, [0.85, 0.75, 2.2], { m: GLOSS });
    for (const e of [-0.8, 0.8]) cube(g, 0.08, 0.95, 0.08, 0xf6f1e6, s * (W - 0.35), 4.0, z + e);
  }
  for (const s of [-1, 1]) pole(g, 0.28, 0.28, 0.5, 0x5a6670, s * 0.8, 2.58, 11.5, { n: 10 }), cube(g, 0.14, 0.5, 0.3, 0x3a4048, s * 2.6, 0.9, 12.6);
  pole(g, 0.05, 0.03, 2.2, 0xd8dde0, 0, 2.5, H - 1.4, { n: 5 });
  string(g, [0, 4.6, H - 1.4], [0, 9.6, 2.8], 0.4, [0xe05a4a, 0xf2c84b, 0x4f9ad0, 0xf6f1e6]);
  for (const s of [-1, 1]) for (const z of [-11, -4, 3]) { pool(g, s * (W + 0.8), 0.22, z, 3.6); dim(g); }
  return bake(g);
}

// ---------------------------------------------------------------- Kampong Ayer

// old paint over timber, and the colours the zinc comes in
const PAINTS: C[] = [0x8fc4b4, 0xe9c98a, 0xd99a86, 0x9ab6d4, 0xe6dcb8, 0xc4a6c8, 0xa9c48a, 0xd8b06a];
const ROOFS: C[] = [0x4f86bc, 0xc0523e, 0x4f9a78, 0xd8a860, 0x3f8a9a, 0xb8705a, 0x7a9ab8];
const SHUT: C[] = [0x3f7f7a, 0xb8503f, 0x3f6a9a, 0x5a8a4a, 0xd08a3a];

/** A Kampong Ayer house: timber walls in old paint, a gable roof, a roofed veranda with a rail toward the camera. w along x, d along z, on the deck. */
const rumah = (g: THREE.Object3D, w: number, d: number, seed: number) => {
  const r = rng(seed * 31 + 5);
  const some = <T>(a: T[]) => a[Math.floor(r() * a.length)];
  const [wall, roof, shut] = [some(PAINTS), ROOFS[seed % ROOFS.length], some(SHUT)];
  const [B, H] = [d - 1.15, 2.1];
  const bz = -0.575;
  const face = bz + B / 2;
  cube(g, w, H, B, wall, 0, 0, bz, { m: WOOD, lie: true });
  cube(g, w + 0.05, 0.45, B + 0.05, tone(shut), 0, 0, bz, { m: WOOD, lie: true });
  for (const s of [-1, 1]) for (const e of [-1, 1]) cube(g, 0.14, H, 0.14, WHITE, s * (w / 2), 0, bz + (e * B) / 2);
  const m = seed % 5 === 2 ? TILE : ZINC;
  const turned_ = seed % 3 === 0; // the ridge runs toward the camera: its carved gable end looks out over the veranda
  const top = new THREE.Group();
  top.position.set(0, H, bz);
  top.rotation.y = turned_ ? Math.PI / 2 : 0;
  g.add(top);
  gable(top, turned_ ? B : w, turned_ ? w : B, 0, 0, 0, turned_ ? 1.6 : 1.3, m, m === TILE ? 0xc0603c : roof, WHITE, 0.42);
  if (m === ZINC && !turned_ && seed % 4 === 1) cube(g, 0.95, 0.05, 1.0, RUST, w * 0.22, H + 0.62, bz + B * 0.27, { m: ZINC, rot: [Math.atan2(1.3, B / 2), 0, 0] });
  const dx = seed % 2 ? -w * 0.18 : w * 0.18;
  door(g, dx, 0, face + 0.02, shut);
  for (const x of [-1, 1]) if (Math.abs(x * w * 0.36 - dx) > 1.1) window_(g, x * w * 0.36, 0.75, face + 0.02, 0, 0.75, 0.95, shut);
  for (const s of [-1, 1]) window_(g, s * (w / 2 + 0.02), 0.8, bz, (s * Math.PI) / 2, 0.75, 0.9, shut);
  // the veranda: a lower roof on posts, the rail open at the steps
  const front = d / 2 - 0.12;
  cube(g, w + 0.5, 0.07, 1.25, m === TILE ? 0xb9a487 : tone(roof), 0, H - 0.52, front - 0.35, { m: ZINC, rot: [0.24, 0, 0] });
  for (const x of [-w / 2 + 0.05, -w / 6, w / 6, w / 2 - 0.05]) cube(g, 0.09, H - 0.62, 0.09, WHITE, x, 0, front);
  rail(g, -w / 2, dx - 0.6, 0, front, WHITE);
  rail(g, dx + 0.6, w / 2, 0, front, WHITE);
  selip(g, dx + 0.2, 0.02, front - 0.35, some(SHUT));
  for (let i = 0; i < 3; i++) pot(g, (i - 1) * 1.1 + (r() - 0.5) * 0.4 - dx, 0, front - 0.32, some<C>([0xe85a8a, 0xf2b83a, 0xf4eee0, 0xe0503a]), 0.85);
  // what stands on and under every roof here
  if (seed % 2) pole(g, 0.46, 0.46, 0.95, 0x3f7fb0, -w / 2 - 0.02, H + 0.2, bz - B / 2 + 0.35, { n: 14, m: GLOSS }), pole(g, 0.2, 0.2, 0.1, 0x3570a0, -w / 2 - 0.02, H + 1.15, bz - B / 2 + 0.35, { n: 10 });
  else mesh(g, dye(new THREE.SphereGeometry(0.42, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2.6), 0xe4e2da), GLOSS, w / 2 - 0.4, H + (turned_ ? 0.75 : 1.05), bz + 0.5, [2.3, 0.4, 0]); // a satellite dish
  if (seed % 3 === 1) aerial(g, w * 0.3, H + 0.7, bz - 0.3);
  cube(g, 0.7, 0.42, 0.28, 0xe8e6de, w / 2 + 0.16, 1.35, bz - B * 0.32, { r: 0.04, rot: [0, Math.PI / 2, 0] });
  mesh(g, new THREE.SphereGeometry(0.1, 7, 5), GLOW, dx + 0.75, H - 0.75, front - 0.1);
  pool(g, dx, 0.03, front, 2.6);
};
const selip = (g: THREE.Object3D, x: number, y: number, z: number, c: C) => {
  for (const s of [-1, 1]) ball(g, 0.11, c, x + s * 0.09, y + 0.02, z, [0.55, 0.22, 1.2], { n: 7 });
};
/** The kedai runcit: a house with its front thrown open, a striped awning, crates of fruit, drinks, gas bottles. */
const shop = (g: THREE.Object3D, w: number, d: number, seed: number) => {
  rumah(g, w, d, seed);
  const f = d / 2;
  for (let i = 0; i < 12; i++) cube(g, w / 12, 0.05, 1.35, i % 2 ? 0xd8503f : WHITE, -w / 2 + ((i + 0.5) * w) / 12, 1.78, f - 0.25, { rot: [0.3, 0, 0] });
  cube(g, 2.6, 0.5, 0.08, 0xf2c84b, -0.6, 2.05, f - 0.7, { rot: [-0.25, 0, 0] });
  for (let i = 0; i < 5; i++) cube(g, 0.3, 0.22, 0.03, 0xa83a30, -1.5 + i * 0.45, 2.18, f - 0.62, { rot: [-0.25, 0, 0] });
  for (let i = 0; i < 4; i++) {
    cube(g, 0.62, 0.32, 0.5, TIMBER, -1.9 + i * 0.75, 0, f - 0.15, { m: WOOD });
    for (let k = 0; k < 7; k++) ball(g, 0.1, [0xe8a23a, 0x8fb848, 0xd0483a, 0xe8d04a][i], -2.1 + i * 0.75 + (k % 3) * 0.19, 0.36, f - 0.28 + Math.floor(k / 3) * 0.17, [1, 1, 1], { n: 6 });
  }
  for (let i = 0; i < 3; i++) pole(g, 0.17, 0.17, 0.55, i % 2 ? 0x4f9a6a : 0xe0793a, w / 2 + 0.3, 0, f - 0.9 - i * 0.42, { n: 10, m: GLOSS });
};
/** The village surau: white walls, green trim, a two-tier roof with a small gold dome, and a little minaret with loudspeakers. */
const surau = (g: THREE.Object3D, w: number, d: number) => {
  const D = d - 0.5;
  cube(g, w, 2.3, D, MARBLE, 0, 0, 0, { r: 0.04 });
  cube(g, w + 0.05, 0.35, D + 0.05, 0x4f9a7a, 0, 0, 0);
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * (w / 5.2);
    mesh(g, new THREE.BoxGeometry(0.5, 1.0, 0.08), GLOW, x, 1.15, D / 2 + 0.02);
    mesh(g, new THREE.CylinderGeometry(0.25, 0.25, 0.08, 14).rotateX(Math.PI / 2), GLOW, x, 1.65, D / 2 + 0.02);
    for (const s of [-1, 1]) cube(g, 0.09, 1.75, 0.12, 0xfaf4e4, x + s * 0.34, 0.35, D / 2 + 0.05);
  }
  hip(g, w + 0.9, D + 0.9, 0.95, 0.24, 0, 2.3, 0, TILE, 0x3f8f78);
  cube(g, w * 0.5, 0.4, D * 0.5, MARBLE, 0, 3.1, 0);
  hip(g, w * 0.5 + 0.7, D * 0.5 + 0.7, 0.7, 0.2, 0, 3.5, 0, TILE, 0x3f8f78);
  pole(g, 0.62, 0.62, 0.3, MARBLE, 0, 4.1, 0, { n: 16 });
  dome(g, 0.62, 0, 4.35, 0, GOLD, 0xffffff);
  pole(g, 0.42, 0.36, 4.7, MARBLE, w / 2 + 0.75, 0, -D / 2 + 0.6, { n: 8 });
  pole(g, 0.62, 0.62, 0.14, 0x4f9a7a, w / 2 + 0.75, 4.1, -D / 2 + 0.6, { n: 8 });
  for (const s of [-1, 1]) mesh(g, dye(new THREE.ConeGeometry(0.17, 0.35, 8), 0xb8bcc0), V, w / 2 + 0.75 + s * 0.45, 4.5, -D / 2 + 0.6, [0, 0, (s * Math.PI) / 2]);
  dome(g, 0.42, w / 2 + 0.75, 4.7, -D / 2 + 0.6, GOLD, 0xffffff);
};
/** The water-village school: a long cream building with a blue roof and a row of louvred windows. The flag stands on the open deck. */
const school = (g: THREE.Object3D, w: number, d: number) => {
  const D = d - 0.9;
  cube(g, w, 2.3, D, 0xf2dfa0, 0, 0, -0.35, { m: WOOD, lie: true });
  cube(g, w + 0.04, 0.6, D + 0.04, 0x4f86b8, 0, 0, -0.35);
  gable(g, w, D, 0, 2.3, -0.35, 1.2, ZINC, 0x4f86b8, WHITE, 0.45);
  for (let i = 0; i < 4; i++) if (i !== 1) window_(g, -w / 2 + (i + 0.5) * (w / 4), 0.95, D / 2 - 0.33, 0, 0.85, 0.9);
  door(g, -w / 2 + 1.5 * (w / 4), 0, D / 2 - 0.33, 0x4f86b8);
  cube(g, 2.4, 0.42, 0.06, 0x3a5f8a, 0.4, 2.0, D / 2 - 0.18);
  cube(g, 1.9, 0.09, 0.03, WHITE, 0.4, 2.17, D / 2 - 0.13);
};
/** The boat builder's shed: a rusty roof on posts, planks and tools beneath. */
const shed = (g: THREE.Object3D, w: number, d: number) => {
  for (const x of [-w / 2, 0, w / 2]) for (const z of [-d / 2 + 0.3, d / 2 - 0.3]) cube(g, 0.16, 2.3, 0.16, DARK, x, 0, z);
  gable(g, w, d - 0.5, 0, 2.3, 0, 1.15, ZINC, 0xa87a5e, 0xc9b28c, 0.35);
  for (let i = 0; i < 9; i++) cube(g, 3.6, 0.07, 0.26, i % 2 ? 0xd2a06a : 0xb98552, -0.4, 0.1 + Math.floor(i / 3) * 0.09, 0.9 + (i % 3) * 0.3, { m: WOOD, lie: true });
  cube(g, 1.8, 0.8, 0.7, TIMBER, 1.2, 0, -0.9, { m: WOOD });
  pole(g, 0.3, 0.3, 0.85, 0x3f6fb0, -w / 2 + 0.5, 0, 1.2, { n: 12, m: GLOSS });
};
/** A plank perahu on trestles, half built: bare ribs, no paint. */
const halfBuilt = (g: THREE.Object3D) => {
  for (const z of [-1, 1]) cube(g, 1.3, 0.12, 0.14, DARK, 0, 0.42, z), cube(g, 0.12, 0.42, 0.14, DARK, -0.45, 0, z), cube(g, 0.12, 0.42, 0.14, DARK, 0.45, 0, z);
  const h = new THREE.Group();
  h.position.y = 0.75;
  h.scale.setScalar(0.62);
  strake(h, 0, 0.62, 0xcf9d68, V);
  strake(h, 0.05, 0.62, 0xb98552, V, 0.07);
  for (let i = 1; i < 10; i++) for (const s of [-1, 1]) cube(h, 0.07, 0.8, 0.09, 0xe0b684, s * beam(i / 11) * 0.95, -0.2, -L / 2 + (L * i) / 11, { rot: [0, 0, -s * 0.22] });
  cube(h, 0.1, 0.12, L, 0xe0b684, 0, -0.34, 0);
  g.add(h);
};
/** Fish split and drying on a bamboo rack, silver in rows. */
const rack = (g: THREE.Object3D, w: number, d: number) => {
  for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) pole(g, 0.045, 0.04, 0.85, 0xd2b070, x, 0, z, { n: 5 });
  for (let i = 0; i <= 5; i++) cube(g, w + 0.2, 0.035, 0.05, 0xd2b070, 0, 0.8, -d / 2 + (i * d) / 5);
  cube(g, w, 0.015, d, 0x7f8f7a, 0, 0.835, 0);
  for (let i = 0; i < 6; i++) for (let k = 0; k < 4; k++) ball(g, 0.13, (i + k) % 4 ? 0xdcd6c4 : 0xe6b48a, -w / 2 + ((i + 0.5) * w) / 6, 0.88, -d / 2 + ((k + 0.5) * d) / 4, [0.5, 0.18, 1.25], { n: 6, rot: [0, 0.2 * ((i % 3) - 1), 0] });
};
/** A crab trap: a wire box on a frame, rope coiled on top. */
const trap = (g: THREE.Object3D, x: number, y: number, z: number, c: C) => {
  for (const [w, h, d, dx, dy, dz] of [[0.7, 0.05, 0.05, 0, 0, 0.24], [0.7, 0.05, 0.05, 0, 0, -0.24], [0.7, 0.05, 0.05, 0, 0.3, 0.24], [0.7, 0.05, 0.05, 0, 0.3, -0.24], [0.05, 0.35, 0.05, 0.33, 0, 0.24], [0.05, 0.35, 0.05, -0.33, 0, 0.24], [0.05, 0.05, 0.5, 0.33, 0.3, 0], [0.05, 0.05, 0.5, -0.33, 0.3, 0]]) cube(g, w, h, d, DARK, x + dx, y + dy, z + dz);
  cube(g, 0.62, 0.27, 0.42, c, x, y + 0.03, z);
};
/** The open side of a row of decking: laundry, nets, jars, pots, traps. */
const clutter = (g: THREE.Object3D, k: number, seed: number) => {
  const r = rng(seed * 17 + 3);
  if (k === 0) {
    for (const z of [-1.3, 1.3]) cube(g, 0.09, 2.0, 0.09, DARK, 0.5, 0, z), cube(g, 0.5, 0.07, 0.07, DARK, 0.5, 1.93, z);
    cable(g, [0.5, 1.98, -1.3], [0.5, 1.98, 1.3], 0.06, 0xe8e6de, 0.018);
    for (let i = 0; i < 4; i++) {
      const w = washing(Math.floor(r() * 12));
      w.position.set(0.5, 1.93, -0.95 + i * 0.63);
      w.rotation.y = Math.PI / 2 + 0.25;
      g.add(w);
    }
  } else if (k === 1) {
    lump(g, 0.55, 0x2f7f86, 0x6fb8a8, 0.45, 0.12, 0.8, [1.1, 0.42, 0.95], V, 2); // a heap of green net and its floats
    for (let i = 0; i < 7; i++) ball(g, 0.075, i % 2 ? 0xe8853a : 0xf4eee0, 0.45 + Math.cos(i) * 0.45, 0.3, 0.8 + Math.sin(i) * 0.4, [1, 1, 1], { n: 6 });
    trap(g, 0.4, 0, -0.5, 0x8a9a86);
    trap(g, 0.45, 0.36, -0.55, 0x7a8a96);
    trap(g, 0.4, 0, -1.2, 0x9a8a76);
  } else {
    jar(g, 0.55, 0, -1.1, 0.85);
    jar(g, 0.6, 0, -0.25, 0.65);
    cube(g, 0.8, 0.07, 0.8, 0xb98552, 0.35, 0.42, 1.0, { m: WOOD }), cube(g, 0.12, 0.42, 0.12, DARK, 0.35, 0, 1.0);
    pole(g, 0.12, 0.09, 0.16, 0xd8dde0, 0.3, 0.49, 0.95, { n: 9, m: GLOSS });
    for (const z of [0.35, 1.65]) pole(g, 0.17, 0.15, 0.36, z > 1 ? 0xd8483a : 0x4f93b8, 0.4, 0, z, { n: 10 });
  }
};
/** What stands on each row of decking of each group, north to south, and which way it is pushed: the other side of the row is open deck (berths and titi start there). */
const ROWS: { kind: "house" | "shop" | "surau" | "school" | "shed" | "racks"; side: number }[][] = [
  [{ kind: "house", side: -1 }, { kind: "house", side: 1 }, { kind: "shop", side: -1 }],
  [{ kind: "house", side: -1 }, { kind: "surau", side: 1 }, { kind: "house", side: -1 }],
  [{ kind: "shed", side: -1 }, { kind: "house", side: 1 }],
  [{ kind: "house", side: 1 }, { kind: "school", side: -1 }],
  [{ kind: "house", side: -1 }, { kind: "racks", side: 1 }],
];
const rowsOf = (v: Village, i: number) => ROWS[i].map((o, k) => ({ ...o, d: v.d / ROWS[i].length, z: v.z - v.d / 2 + ((k + 0.5) * v.d) / ROWS[i].length }));

/** A Kampong Ayer group on its stilts: decks laid at slightly different times, a house or a landmark on each row, life on the open side. */
const village = (g: THREE.Object3D, v: Village, i: number) => {
  const r = rng(i + 41);
  const put_ = (x: number, z: number, build: (p: THREE.Group) => void, ry = 0) => {
    const p = new THREE.Group();
    p.position.set(x, DECK, z);
    p.rotation.y = ry;
    build(p);
    g.add(p);
  };
  rowsOf(v, i).forEach((row, k) => {
    const seed = i * 3 + k + 1;
    const [w, open] = [5.1, -row.side];
    const hx = v.x + row.side * (v.w / 2 - w / 2 - 0.25);
    const [ox, ow] = [v.x + open * (v.w / 2 - 1.3), 2.6]; // the open deck: 2.6 m of it
    cube(g, v.w - ow, 0.14, row.d, [0xb08a62, 0xa8845f, 0xbc9468][k % 3], v.x - (open * ow) / 2, DECK - 0.14, row.z, { m: WOOD });
    cube(g, ow, 0.14, row.d, [0xc9a273, 0xb99468, 0xd0aa7c][(k + i) % 3], ox, DECK - 0.12 - r() * 0.04, row.z, { m: WOOD, lie: true });
    const build = { house: rumah, shop, surau, school, shed, racks: rumah }[row.kind];
    put_(hx, row.z, (p) => build(p, row.kind === "surau" ? 4 : w, row.d - 0.35, seed));
    const near = (z: number) => TAMBING.some((t) => t.village === i && t.face === open && Math.abs(t.z - z) < 1.5);
    const edge = v.x + open * (v.w / 2 - 0.08);
    for (let z = row.z - row.d / 2; z < row.z + row.d / 2 - 0.3; z += 0.75) if (!near(z) && !near(z + 0.75)) rail(g, z, Math.min(z + 0.75, row.z + row.d / 2), DECK, edge, WHITE, "z");
    // things on the open deck: away from the berth's gangway
    const berth = TAMBING.find((t) => t.village === i && t.face === open && Math.abs(t.z - row.z) < row.d / 2);
    if (row.kind === "shed") put_(ox, row.z + 0.1, halfBuilt);
    else if (row.kind === "racks") for (const s of [-1, 1]) put_(ox + 0.1, row.z + s * 1.45, (p) => rack(p, 1.7, 1.05));
    else if (row.kind === "school") put_(ox - 0.5, row.z - 1.2, flag);
    else if (!berth || row.d > 4.2) put_(ox - open * 0.9, row.z, (p) => clutter(p, berth ? 2 : seed % 3, seed), open > 0 ? 0 : Math.PI);
    for (let n = 0; n < 2; n++) pot(g, ox - open * 1.05, DECK, row.z + (n - 0.5) * 2.6, r() < 0.5 ? 0xe85a8a : 0xf2b83a, 0.8);
  });
  // trim along the front and back, a ladder down to the water
  for (const s of [-1, 1]) cube(g, v.w + 0.1, 0.2, 0.12, DARK, v.x, DECK - 0.24, v.z + (s * v.d) / 2), cube(g, 0.12, 0.2, v.d + 0.1, DARK, v.x + (s * v.w) / 2, DECK - 0.24, v.z);
  for (const s of [-0.28, 0.28]) cube(g, 0.07, 1.7, 0.07, TIMBER, v.x - 0.6 + s, -0.45, v.z + v.d / 2 + 0.1);
  for (let n = 0; n < 4; n++) cube(g, 0.56, 0.05, 0.1, TIMBER, v.x - 0.6, 0.05 + n * 0.28, v.z + v.d / 2 + 0.1);
  // the group's colour on pennants from corner to corner: which village this is, from across the room
  const c = tone(v.color);
  const [x0, x1, zf] = [v.x - v.w / 2 + 0.15, v.x + v.w / 2 - 0.15, v.z + v.d / 2 - 0.12];
  for (const x of [x0, x1]) pole(g, 0.05, 0.04, 3.1, 0xd9c49a, x, DECK, zf, { n: 6 });
  string(g, [x0, DECK + 3, zf], [x1, DECK + 3, zf], 0.35, [c, 0xf6efdc]);
};
/** The flag at the school: Brunei's yellow with its white and black bands. */
const flag = (g: THREE.Object3D) => {
  cube(g, 0.7, 0.16, 0.7, MARBLE, 0, 0, 0);
  pole(g, 0.05, 0.035, 4.6, 0xe8e6de, 0, 0.1, 0, { n: 7, m: GLOSS });
  ball(g, 0.07, 0xffffff, 0, 4.75, 0, [1, 1, 1], { m: GOLD, n: 8 });
  const [W, H] = [1.7, 0.95];
  const cloth = (pts: [number, number][], c: C, z: number) => {
    for (const s of [-1, 1]) {
      const geo = new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x * W, y * H))));
      const o = mesh(g, dye(s < 0 ? geo.rotateY(Math.PI).scale(-1, 1, 1).translate(0, 0, 0) : geo, c), LEAF, 0.05, 3.6, s * z);
      o.castShadow = s > 0;
    }
  };
  cloth([[0, 0], [1, 0], [1, 1], [0, 1]], 0xf2c21f, 0.002);
  cloth([[0, 1], [0, 0.72], [1, 0.16], [1, 0.46]], 0xf8f4ea, 0.008);
  cloth([[0, 0.72], [0, 0.46], [1, 0], [1, 0.16]], 0x26242a, 0.008);
};

/** A tambing: planks on piles, tyres to land against, a name board in the village's colour, a lamp, steps to the boats. */
const pier = (g: THREE.Object3D, t: Tambing) => {
  const { x, z, w, d } = t.pier;
  const c = tone(t.color);
  const out = x + t.face * (w / 2);
  cube(g, w + 0.2, 0.14, d, 0xcfa878, x - t.face * 0.1, PIER_Y - 0.14, z, { m: WOOD });
  for (const s of [-1, 1]) cube(g, w, 0.16, 0.1, DARK, x, PIER_Y - 0.26, z + (s * d) / 2);
  cube(g, 0.1, 0.18, d + 0.1, c, out, PIER_Y - 0.17, z); // the painted edge a boat comes alongside
  cube(g, 0.3, 0.02, d, c, out - t.face * 0.22, PIER_Y, z);
  for (const s of [-0.65, 0, 0.65]) mesh(g, dye(new THREE.TorusGeometry(0.23, 0.09, 7, 14), 0x34313a), V, out + t.face * 0.09, 0.5, z + s, [0, Math.PI / 2, 0]);
  for (const s of [-1, 1]) {
    pole(g, 0.11, 0.1, 1.9, 0x6b4f3a, out - t.face * 0.12, -0.5, z + s * (d / 2 - 0.08), { n: 8, top: 0x9a7a58 });
    pole(g, 0.13, 0.13, 0.14, c, out - t.face * 0.12, 1.36, z + s * (d / 2 - 0.08), { n: 8 });
  }
  // the board, facing the river's players (the camera), and its lamp
  const bz = z - d / 2 + 0.1;
  for (const s of [-0.62, 0.62]) cube(g, 0.09, 1.75, 0.09, DARK, x + s, PIER_Y, bz);
  cube(g, 1.6, 0.52, 0.1, c, x, PIER_Y + 1.2, bz, { r: 0.04 });
  cube(g, 1.35, 0.3, 0.12, 0xf6efdc, x, PIER_Y + 1.31, bz, { r: 0.03 });
  cube(g, 1.85, 0.08, 0.5, 0x9a5a48, x, PIER_Y + 1.8, bz, { m: ZINC, rot: [0.15, 0, 0] });
  mesh(g, new THREE.SphereGeometry(0.14, 8, 6), GLOW, out - t.face * 0.12, 1.66, bz);
  pool(g, x, PIER_Y + 0.03, z, 1.6);
  glimmer(g, out + t.face * 1.1, z, 2.6);
  for (let i = 0; i < 2; i++) cube(g, 0.3, 0.07, 0.8, TIMBER, out + t.face * (0.12 + i * 0.18), 0.58 - i * 0.26, z + d / 2 - 0.45, { m: WOOD });
};
/** A low titi: planks that climb from deck to deck, a rail each side, and black-and-yellow boards that say mind your head. */
const titi = (g: THREE.Object3D, b: Box) => {
  const [half, Y, ramp] = [b.d / 2, 1.72, 1.5];
  cube(g, b.w, 0.12, b.d - ramp * 2, 0xc9a273, b.x, Y - 0.12, b.z, { m: WOOD, lie: true });
  for (const e of [-1, 1]) {
    const a = Math.atan2(Y - DECK, ramp);
    cube(g, b.w, 0.12, ramp / Math.cos(a) + 0.08, 0xb98f62, b.x, (Y + DECK) / 2 - 0.12, b.z + e * (half - ramp / 2), { m: WOOD, lie: true, rot: [e * a, 0, 0] });
    for (const s of [-1, 1]) pole(g, 0.12, 0.1, 3.1, 0x4f3c30, b.x + s * 0.58, -0.7, b.z + e * (half - ramp), { n: 8, top: 0x9a7a58 });
    mesh(g, new THREE.SphereGeometry(0.13, 8, 6), GLOW, b.x + 0.58, 2.55, b.z + e * (half - ramp));
    glimmer(g, b.x, b.z + e * (half - ramp), 2);
  }
  for (const s of [-1, 1]) {
    rail(g, b.z - half + ramp, b.z + half - ramp, Y, b.x + s * (b.w / 2 - 0.05), WHITE, "z");
    const n = Math.round((b.d - ramp * 2) / 0.45);
    for (let i = 0; i < n; i++) cube(g, 0.05, 0.24, (b.d - ramp * 2) / n, i % 2 ? 0x2f2b30 : 0xf2c02f, b.x + s * (b.w / 2 + 0.02), Y - 0.28, b.z - half + ramp + ((i + 0.5) * (b.d - ramp * 2)) / n);
  }
};
/** Every pile in one draw: dark and weedy at the waterline, bleached above. */
const piles = () => {
  const at: THREE.Matrix4[] = [];
  for (const v of VILLAGES) {
    const [nx, nz] = [Math.round(v.w / 1.6), Math.round(v.d / 1.5)];
    for (let i = 0; i <= nx; i++) for (let k = 0; k <= nz; k++) if (i === 0 || i === nx || k === nz || k === 0) at.push(put(v.x - v.w / 2 + 0.1 + (i / nx) * (v.w - 0.2), v.z - v.d / 2 + 0.1 + (k / nz) * (v.d - 0.2), i + k * 2, 1 + ((i * 7 + k * 3) % 5) * 0.05));
  }
  const g = new THREE.Group();
  pole(g, 0.15, 0.12, 1.75, 0x33392c, 0, -0.85, 0, { n: 8, top: 0x96806a });
  pole(g, 0.17, 0.16, 0.3, 0x4f6a3a, 0, -0.05, 0, { n: 8 });
  return copies(g, at);
};
/** The power line that hops from group to group on concrete poles, and strings of bulbs over the titian. */
const wires = (g: THREE.Object3D) => {
  const at: [number, number][] = [[17.7, -19], [17.7, -7.8], [17.7, 7], [17.7, 18.1], [30.3, -14.9], [30.3, -4.1], [37.7, 4.1], [37.7, 14.3]];
  for (const [x, z] of at) {
    pole(g, 0.13, 0.09, 6.2, 0xa8a090, x, 0, z, { n: 8, top: 0xcfc6b2 });
    cube(g, 1.3, 0.1, 0.1, DARK, x, 5.9, z);
    for (const s of [-0.55, 0.55]) turned(g, [[0, 0], [0.07, 0.02], [0.04, 0.08], [0.06, 0.13], [0, 0.17]], 0xf4eee0, x + s, 6.0, z, GLOSS);
    mesh(g, new THREE.SphereGeometry(0.13, 8, 6), GLOW, x, 4.3, z + 0.35);
    cube(g, 0.05, 0.05, 0.4, GREY, x, 4.4, z + 0.18);
    pool(g, x, DECK + 0.04, z, 2.6);
  }
  for (const [a, b] of [[0, 1], [1, 2], [2, 3], [1, 5], [4, 5], [5, 6], [6, 7], [0, 4]]) for (const s of [-0.55, 0.55]) cable(g, [at[a][0] + s, 6.15, at[a][1]], [at[b][0] + s, 6.15, at[b][1]], 0.7 + s * 0.1);
  for (const b of TITI) for (const s of [-1, 1]) string(g, [b.x + s * 0.6, 3.0, b.z - b.d / 2 + 1.5], [b.x + s * 0.6, 3.0, b.z + b.d / 2 - 1.5], 0.35);
  for (const b of TITI) for (const s of [-1, 1]) for (const e of [-1, 1]) pole(g, 0.04, 0.035, 1.35, 0xd9c49a, b.x + s * 0.6, 1.7, b.z + e * (b.d / 2 - 1.5), { n: 5 });
};

// ---------------------------------------------------------------- the town bank

const PAVE = clay(0xffffff, {
  vertexColors: true, roughness: 0.9, sheen: 0, bump: 0.02,
  map: paint(256, 256, (g) => {
    const r = rng(3);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      const k = (i + j) % 4 === 0 ? [206, 138, 98] : (i - j + 8) % 4 === 0 ? [186, 172, 140] : [238, 216, 176];
      const v = 0.92 + r() * 0.1;
      g.fillStyle = `rgb(${k.map((c) => c * v)})`;
      g.fillRect(i * 32 + 1, j * 32 + 1, 30, 30);
    }
  }, 1 / 3.2, 1 / 3.2),
});
const flat = (g: THREE.Object3D, w: number, d: number, c: C, x: number, y: number, z: number, m: THREE.Material = V) => cube(g, w, 0.3, d, c, x, y - 0.3, z, { m });

/** A two-storey shophouse facing the river (+z before it is turned): an arcade below, shutters above, a tiled roof, a signboard. */
const shophouse = (g: THREE.Object3D, w: number, seed: number) => {
  const wall = [0xf0d9a0, 0xa9d0c0, 0xeab8a4, 0xb8cce0, 0xf2e6c4, 0xd8c0dc, 0xe6c78a][seed % 7];
  const accent = SHUT[(seed * 2) % SHUT.length];
  const [D, H] = [5.6, 5];
  cube(g, w, H, D, wall, 0, 0, 0, { r: 0.03, top: 0xfff2d4 });
  cube(g, w - 0.5, 2.1, 0.1, 0x4a4038, 0, 0.1, D / 2 + 0.01); // the shops, in the arcade's shade
  for (const x of [-w / 3.4, 0, w / 3.4]) mesh(g, new THREE.BoxGeometry(w / 4.4, 1.3, 0.06), GLOW, x, 1.0, D / 2 + 0.08);
  cube(g, w, 0.22, 1.5, MARBLE, 0, 2.45, D / 2 + 0.7);
  for (const x of [-w / 2 + 0.2, 0, w / 2 - 0.2]) pole(g, 0.17, 0.15, 2.45, MARBLE, x, 0, D / 2 + 1.25, { n: 10 });
  cube(g, w * 0.72, 0.62, 0.1, tone(accent), 0, 2.72, D / 2 + 1.4, { r: 0.04 });
  for (let i = 0; i < 6; i++) cube(g, 0.26, 0.26, 0.03, 0xfff2d4, (i - 2.5) * 0.45, 2.9, D / 2 + 1.46);
  for (const x of [-w / 3.2, 0, w / 3.2]) window_(g, x, 3.5, D / 2 + 0.01, 0, 0.8, 1.05, accent);
  gable(g, w, D, 0, H, 0, 1.5, TILE, seed % 3 === 1 ? 0x5f8f9a : 0xc4643e, MARBLE, 0.3);
  cube(g, 0.8, 0.5, 0.7, 0xd8dcd8, w * 0.25, H + 0.75, D * 0.3, { r: 0.04 });
  pole(g, 0.45, 0.45, 0.9, 0x3f7fb0, -w * 0.28, H + 0.85, D * 0.24, { n: 12, m: GLOSS });
  pool(g, 0, 0.04, D / 2 + 1.6, 3.2);
};

/** The mosque on the waterfront: white marble on a terrace, a great gold dome, a tall minaret, small domes at the corners, palms and a pool. */
const mosque = (g: THREE.Object3D) => {
  cube(g, 14, 0.5, 14, MARBLE, -2, 0, 0, { r: 0.05 });
  cube(g, 13.2, 0.06, 13.2, 0xe2d6bc, -2, 0.5, 0);
  for (let i = 0; i < 3; i++) cube(g, 0.45, 0.42 - i * 0.14, 4, MARBLE, 5.1 + i * 0.3, 0, 1);
  cube(g, 7.6, 3.8, 7.6, 0xfaf5e8, -1, 0.5, -0.6, { r: 0.05 });
  for (let k = 0; k < 2; k++) for (let i = 0; i < 5; i++) {
    const s = (i - 2) * 1.4;
    const p = new THREE.Group(); // an arch: k 0 to the river, k 1 to the camera
    p.position.set(k ? -1 + s : 2.82, 0.5, k ? 3.22 : -0.6 + s);
    p.rotation.y = k ? 0 : Math.PI / 2;
    mesh(p, new THREE.BoxGeometry(0.8, 1.9, 0.08), GLOW, 0, 1.25, 0.02);
    mesh(p, new THREE.CylinderGeometry(0.4, 0.4, 0.08, 16).rotateX(Math.PI / 2), GLOW, 0, 2.2, 0.02);
    for (const e of [-1, 1]) cube(p, 0.2, 2.9, 0.26, MARBLE, e * 0.68, 0, 0.1);
    mesh(p, dye(new THREE.TorusGeometry(0.5, 0.09, 6, 14, Math.PI), MARBLE), V, 0, 2.2, 0.12);
    g.add(p);
  }
  cube(g, 8.1, 0.3, 8.1, MARBLE, -1, 4.25, -0.6);
  for (let i = 0; i < 14; i++) for (const s of [-1, 1]) cube(g, 0.3, 0.34, 0.16, 0xfaf5e8, -1 - 3.75 + i * 0.577, 4.55, -0.6 + s * 3.95), cube(g, 0.16, 0.34, 0.3, 0xfaf5e8, -1 + s * 3.95, 4.55, -0.6 - 3.75 + i * 0.577);
  pole(g, 2.75, 2.65, 1.2, 0xfaf5e8, -1, 4.5, -0.6, { n: 24 });
  for (let i = 0; i < 12; i++) mesh(g, new THREE.BoxGeometry(0.4, 0.6, 0.06), GLOW, -1 + Math.sin(i * 0.5236) * 2.7, 5.1, -0.6 + Math.cos(i * 0.5236) * 2.7, [0, i * 0.5236, 0]);
  dome(g, 2.6, -1, 5.65, -0.6, GOLD, 0xffffff);
  for (const x of [-4.4, 2.4]) for (const z of [-4, 2.8]) pole(g, 0.5, 0.5, 0.9, 0xfaf5e8, x, 4.5, z, { n: 10 }), dome(g, 0.5, x, 5.4, z, GOLD, 0xffffff);
  // the minaret, by the river steps
  const [mx, mz] = [3.7, 5.2];
  cube(g, 1.9, 3, 1.9, 0xfaf5e8, mx, 0.5, mz, { r: 0.05 });
  pole(g, 0.8, 0.68, 6, 0xfaf5e8, mx, 3.5, mz, { n: 12 });
  for (const y of [3.45, 6.4, 9.3]) pole(g, 1.05, 1.15, 0.22, MARBLE, mx, y, mz, { n: 12 });
  pole(g, 0.5, 0.5, 1.2, 0xfaf5e8, mx, 9.5, mz, { n: 10 });
  for (let i = 0; i < 4; i++) mesh(g, new THREE.BoxGeometry(0.3, 1.1, 0.06), GLOW, mx + Math.sin(i * 1.571) * 0.76, 5.2, mz + Math.cos(i * 1.571) * 0.76, [0, i * 1.571, 0]);
  dome(g, 0.62, mx, 10.7, mz, GOLD, 0xffffff);
  // the reflecting pool and clipped hedges
  cube(g, 4.6, 0.16, 1.7, MARBLE, -1.5, 0.52, 5.4, { r: 0.04 });
  cube(g, 4.2, 0.03, 1.3, 0x4fa8b0, -1.5, 0.67, 5.4, { m: GLOSS });
  for (let i = 0; i < 6; i++) lump(g, 0.42, 0x2f6b2c, 0x6fae48, 4.4, 0.75, -6.2 + i * 1.05, [1, 0.8, 1], LEAF, 1);
  pool(g, 3.5, 0.6, 0, 5);
};
const parasol = (g: THREE.Object3D, x: number, z: number, c: C) => {
  pole(g, 0.04, 0.04, 2.1, 0xe8e6de, x, WHARF, z, { n: 6 });
  for (let i = 0; i < 8; i++) mesh(g, dye(new THREE.ConeGeometry(1.15, 0.5, 1, 1, true, (i * Math.PI) / 4, Math.PI / 4), i % 2 ? WHITE : c), LEAF, x, WHARF + 2.15, z);
  pole(g, 0.5, 0.5, 0.07, 0xb98552, x, WHARF + 0.72, z, { n: 14 });
  for (let i = 0; i < 3; i++) pole(g, 0.18, 0.16, 0.42, i % 2 ? 0x4f93b8 : 0xd8483a, x + Math.cos(i * 2.1 + 0.4) * 0.85, WHARF, z + Math.sin(i * 2.1 + 0.4) * 0.85, { n: 9 });
};
/** A lamp post of the promenade: two globes on a curled arm. */
const lampPost = (g: THREE.Object3D, x: number, z: number) => {
  pole(g, 0.14, 0.1, 0.4, 0x2f5a5a, x, WHARF, z, { n: 8 });
  pole(g, 0.055, 0.045, 3.1, 0x2f5a5a, x, WHARF + 0.3, z, { n: 8 });
  cube(g, 0.06, 0.06, 1.1, 0x2f5a5a, x, WHARF + 3.2, z);
  for (const s of [-0.5, 0.5]) mesh(g, new THREE.SphereGeometry(0.19, 10, 8), GLOW, x, WHARF + 3.05, z + s);
  pool(g, x, WHARF + 0.04, z, 2.8);
  glimmer(g, LAND_X + 1.2, z, 2.2);
};
/** The west bank, north to south: the mosque's terrace, shophouses, a road, and a tiled promenade with stalls, tables and the taxi stands. */
const town = (g: THREE.Object3D) => {
  const D = FD + 80;
  flat(g, 46, D, 0x7aa04e, LAND_X - 9.6 - 23, WHARF - 0.06, 0);
  flat(g, 4.6, D, 0xffffff, LAND_X - 2.3, WHARF, 0, PAVE);
  flat(g, 3.8, D, 0x5c5860, LAND_X - 6.7, WHARF - 0.1, 0);
  flat(g, 3.2, D, 0xffffff, LAND_X - 10.15, WHARF, 0, PAVE);
  for (const x of [-4.68, -8.6]) cube(g, 0.16, 0.18, D, 0xd8ccb4, LAND_X + x, WHARF - 0.12, 0);
  for (let z = -HALF_D - 6; z < HALF_D + 6; z += 2.6) cube(g, 0.12, 0.02, 1.2, WHITE, LAND_X - 6.7, WHARF - 0.1, z);
  // the river wall: stone blocks, weed at the waterline, a kerb, bollards
  for (let z = -HALF_D - 8, i = 0; z < HALF_D + 8; z += 1.5, i++) {
    cube(g, 0.35, 0.72, 1.44, i % 2 ? 0xb8a88a : 0xc6b698, LAND_X - 0.12, 0.2, z, { r: 0.04 });
    cube(g, 0.38, 0.9, 1.5, 0x5f6f48, LAND_X - 0.12, -0.72, z);
  }
  cube(g, 0.5, 0.14, D, MARBLE, LAND_X - 0.22, WHARF - 0.06, 0);
  const stands = TAMBING.filter((t) => t.village < 0);
  const free = (z: number, r: number) => stands.every((t) => Math.abs(t.z - z) > r);
  for (let z = -HALF_D; z <= HALF_D; z += 1.75) {
    if (!free(z + 0.87, 2.4)) continue;
    pole(g, 0.13, 0.11, 0.55, 0x2f5a5a, LAND_X - 0.3, WHARF, z, { n: 9 });
    pole(g, 0.15, 0.15, 0.08, 0xf2c84b, LAND_X - 0.3, WHARF + 0.42, z, { n: 9 });
    if (free(z + 1.75, 2.4)) cable(g, [LAND_X - 0.3, WHARF + 0.4, z], [LAND_X - 0.3, WHARF + 0.4, z + 1.75], 0.16, 0x8a8f90, 0.03);
  }
  // a taxi stand behind each landing: a blue roof on white posts, benches in the shade
  for (const t of stands) {
    const x = LAND_X - 2.2;
    for (const dx of [-1.1, 1.1]) for (const dz of [-1.7, 1.7]) pole(g, 0.09, 0.08, 2.4, MARBLE, x + dx, WHARF, t.z + dz, { n: 8 });
    hip(g, 3.3, 4.5, 0.8, 0.2, x, WHARF + 2.4, t.z, TILE, 0x3f7fa8);
    hip(g, 1.5, 2.1, 0.55, 0.03, x, WHARF + 3.3, t.z, TILE, 0x3f7fa8);
    cube(g, 1.2, 0.28, 1.8, MARBLE, x, WHARF + 3.1, t.z);
    cube(g, 0.5, 0.08, 2.6, 0xb98552, x - 0.7, WHARF + 0.42, t.z, { m: WOOD });
    for (const dz of [-1, 1]) cube(g, 0.4, 0.42, 0.1, DARK, x - 0.7, WHARF, t.z + dz);
    cube(g, 0.1, 0.5, 2.6, 0xf2c84b, x + 1.75, WHARF + 2.05, t.z, { r: 0.03 });
    for (let i = 0; i < 6; i++) cube(g, 0.03, 0.24, 0.24, 0x2f4a6a, x + 1.81, WHARF + 2.18, t.z - 0.95 + i * 0.38);
    pool(g, x, WHARF + 0.04, t.z, 2.8);
  }
  for (const z of [-43, -34, -25, -16, -5, 5, 15.5, 25]) lampPost(g, LAND_X - 0.95, z);
  for (const [a, b] of [[-5, 5], [15.5, 25], [-25, -16], [-34, -25], [-43, -34]]) string(g, [LAND_X - 0.95, WHARF + 3.3, a], [LAND_X - 0.95, WHARF + 3.3, b], 0.5);
  const seat = (x: number, z: number, ry: number, k: number) => {
    const p = new THREE.Group();
    p.position.set(x, WHARF, z);
    p.rotation.y = ry;
    stall(p, k);
    g.add(p);
  };
  seat(LAND_X - 3.1, 1.8, 0, 3);
  seat(LAND_X - 3.1, 19.5, 0, 4);
  [[-2.1, -2.6, 0xe05a4a], [-3.5, -4.6, 0x4f9a6a], [-2.0, 23, 0xe0a03a], [-3.4, 25.5, 0x4f86b8], [-2.2, -14.6, 0xe05a4a]].forEach(([x, z, c]) => parasol(g, LAND_X + x, z, c));
  for (const z of [-19.5, -7, 13.8, 6.4]) { // benches that look at the river
    cube(g, 0.45, 0.07, 1.5, 0xb98552, LAND_X - 1.5, WHARF + 0.4, z, { m: WOOD });
    cube(g, 0.07, 0.45, 1.5, 0xb98552, LAND_X - 1.75, WHARF + 0.5, z, { m: WOOD });
    for (const s of [-0.6, 0.6]) cube(g, 0.4, 0.4, 0.08, 0x2f5a5a, LAND_X - 1.55, WHARF, z + s);
  }
  const at = (x: number, z: number, ry: number, build: (p: THREE.Group) => void) => {
    const p = new THREE.Group();
    p.position.set(x, WHARF, z);
    p.rotation.y = ry;
    build(p);
    g.add(p);
  };
  at(LAND_X - 14.4, -17.5, 0, mosque);
  for (let i = 0; i < 7; i++) at(LAND_X - 13.6, -6.6 + i * 6.1, Math.PI / 2, (p) => shophouse(p, 5.7, i));
  // the boats that stay tied up
  MOORED.forEach((b, i) => {
    const p = new THREE.Group();
    const longX = b.w > b.d;
    p.position.set(b.x, 0, b.z);
    p.rotation.y = (longX ? Math.PI / 2 : 0) + (i % 2 ? Math.PI : 0);
    p.scale.setScalar((Math.max(b.w, b.d) / L) * 0.94);
    perahu(p, [0x3f8f8a, 0xd8803a, 0x5a78b8, 0xb84a40, 0x6a9a4a, 0x8a5a9a, 0xd8a83a][i], [0xf2c84b, 0x3f7fa8, 0xd8503f, 0x4f9a8a, 0xe8dcc0, 0xe08a4a, 0x3f6a9a][i], i % 3 === 0 ? [[0xd8683a, 0xf2e6cc], [0x3f8a78, 0xf2e6cc], [0x4f86b8, 0xf2e6cc]][i / 3] as [C, C] : undefined);
    g.add(p);
  });
};

// ---------------------------------------------------------------- the far bank and the life on the river

/** Bakau, the mangrove: a crown of leafy lumps on a trunk held up by arching roots. */
const bakau = () => {
  const g = new THREE.Group();
  for (let i = 0; i < 9; i++) {
    const a = i * 0.7;
    const R = 0.8 + (i % 3) * 0.25;
    const pts = [[0.05, 1.5 - (i % 3) * 0.25], [R * 0.55, 1.05], [R * 0.9, 0.4], [R, -0.5]].map(([r, y]) => new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
    mesh(g, dye(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 6, 0.05, 4), 0x5a4636, 0x8a7258), V, 0, 0, 0);
  }
  pole(g, 0.17, 0.12, 2.2, 0x7a624a, 0, 1.0, 0, { n: 7 });
  lump(g, 1.25, 0x23552a, 0x6fa648, 0, 3.4, 0, [1.05, 0.75, 1.05], LEAF, 2);
  for (let i = 0; i < 5; i++) lump(g, 0.85, 0x1f4f28, 0x5f9a42, Math.cos(i * 1.26) * 1.15, 2.75 + (i % 2) * 0.35, Math.sin(i * 1.26) * 1.15, [1, 0.72, 1], LEAF, 1);
  return g;
};
/** Nipah: a palm with no trunk, its fronds straight up out of the mud. */
const nipah = () => {
  const g = new THREE.Group();
  for (let i = 0; i < 11; i++) mesh(g, frond(2.9 + (i % 3) * 0.5, 0.3, 1.25 - (i % 4) * 0.16, 0.95, 0x3f6f2c, 0x9cc254, i * 2.4, 0, true), LEAF, Math.cos(i * 2.4) * 0.12, 0, -Math.sin(i * 2.4) * 0.12);
  ball(g, 0.2, 0x7a4a2c, 0.3, 0.6, 0.2, [1, 1.1, 1], { n: 8 });
  return g;
};
/** A tall forest tree behind them. */
const pokok = () => {
  const g = new THREE.Group();
  pole(g, 0.35, 0.2, 4.6, 0x7f6a52, 0, 0, 0, { n: 8, top: 0xa89274 });
  lump(g, 1.7, 0x24592c, 0x76ac4c, 0, 5.8, 0, [1.1, 0.75, 1.1], LEAF, 2);
  for (let i = 0; i < 6; i++) lump(g, 1.15, 0x205028, 0x639c44, Math.cos(i * 1.05) * 1.7, 4.8 + (i % 3) * 0.4, Math.sin(i * 1.05) * 1.7, [1, 0.7, 1], LEAF, 1);
  return g;
};
/** A proboscis monkey (bekantan), at home in this mangrove: a big nose, a pot belly, a long pale tail. Facing +z. */
const monkey = (g: THREE.Object3D, x: number, y: number, z: number, ry: number) => {
  const p = new THREE.Group();
  p.position.set(x, y, z);
  p.rotation.y = ry;
  p.scale.setScalar(1.5);
  ball(p, 0.26, 0xb8683a, 0, 0.3, 0, [0.95, 1.2, 0.9]);
  ball(p, 0.2, 0xe6c49a, 0, 0.26, 0.1, [0.9, 1.05, 0.85]);
  ball(p, 0.17, 0xa8582f, 0, 0.72, 0.02);
  ball(p, 0.125, 0xe0a884, 0, 0.69, 0.09);
  ball(p, 0.055, 0xd88f6c, 0, 0.62, 0.22, [0.9, 1.6, 0.9], { n: 8 });
  for (const s of [-1, 1]) {
    ball(p, 0.018, 0x241c1c, s * 0.055, 0.73, 0.2, [1, 1, 1], { n: 5 });
    pole(p, 0.05, 0.05, 0.42, 0xb8a894, s * 0.23, 0.12, 0.14, { n: 6, rot: [-0.5, 0, s * 0.2] });
    pole(p, 0.065, 0.05, 0.4, 0xb8a894, s * 0.16, -0.12, 0.24, { n: 6, rot: [-1.1, 0, 0] });
  }
  cable(p, [0, 0.12, -0.2], [0.1, -0.75, -0.3], 0.05, 0xf0e8d8, 0.035);
  g.add(p);
};
/** An egret, facing +z: standing on one spot or, with `wing`, gliding. */
const egret = (wing = false) => {
  const g = new THREE.Group();
  const w = 0xfbf8f0;
  ball(g, 0.15, w, 0, 0.55, 0, [0.8, 0.8, 1.5], { n: 9 });
  cable(g, [0, 0.6, 0.15], [0, wing ? 0.68 : 1.0, wing ? 0.42 : 0.3], wing ? 0.03 : -0.02, w, 0.035);
  ball(g, 0.06, w, 0, wing ? 0.7 : 1.03, wing ? 0.45 : 0.33, [0.8, 0.8, 1.2], { n: 7 });
  mesh(g, dye(new THREE.ConeGeometry(0.022, 0.22, 5), 0xf0b03a), V, 0, wing ? 0.69 : 1.02, wing ? 0.6 : 0.48, [Math.PI / 2, 0, 0]);
  if (wing) for (const s of [-1, 1]) cube(g, 0.75, 0.025, 0.26, w, s * 0.45, 0.6, 0, { rot: [0, s * 0.25, s * 0.22] });
  else for (const s of [-0.05, 0.05]) pole(g, 0.012, 0.012, 0.45, 0x3a3630, s, 0, 0, { n: 4 });
  return g;
};
/** Give each copy its own shade, so a hundred trees are not one tree. */
const shades = (g: THREE.Group, seed: number) => {
  const r = rng(seed);
  const c = new THREE.Color();
  for (const m of g.children as THREE.InstancedMesh[]) for (let i = 0; i < m.count; i++) m.setColorAt(i, c.setRGB(0.82 + r() * 0.34, 0.86 + r() * 0.24, 0.72 + r() * 0.35));
  return g;
};
const farBank = (root: THREE.Object3D, set: THREE.Object3D) => {
  const r = rng(2026);
  flat(set, 60, FD + 80, 0x4f6a3a, BANK_X + 31.5, 0.35, 0);
  for (let z = -HALF_D - 16; z < HALF_D + 14; z += 1.7) lump(set, 1.35 + r() * 0.5, 0x5a4a36, 0x8a7a52, BANK_X + 1.5 + r() * 0.5, -0.25, z, [1, 0.45, 1.1], V, 1); // the mud
  const at: THREE.Matrix4[][] = [[], [], [], []];
  for (let z = -HALF_D - 14; z < HALF_D + 10; z += 1.9) {
    const k = Math.round(z / 1.9);
    if (k % 3) at[0].push(put(BANK_X + 2.2 + r() * 1.1, z + r() * 0.8, r() * 6.3, 0.95 + r() * 0.35));
    else at[1].push(put(BANK_X + 1.3 + r() * 0.5, z, r() * 6.3, 0.85 + r() * 0.35, 0.05));
    for (let i = 0; i < 6; i++) at[i % 3 === 0 ? 1 : 2].push(put(BANK_X + 5.2 + i * 3 + r() * 1.6, z + r() * 1.6, r() * 6.3, 0.85 + r() * 0.45, 0.2));
    for (let i = 0; i < 2; i++) at[3].push(put(BANK_X + 1.2 + r() * 1.6, z + r() * 1.7, r() * 6, 0.7 + r() * 0.5, 0.2));
  }
  [bakau, nipah, pokok, fern].forEach((make, i) => root.add(shades(copies(make(), at[i], i < 2), i + 5)));
  for (const [z, x, y] of [[-20.5, 1.7, 4.2], [-19.2, 2.2, 4.4], [5.4, 1.8, 4.3], [21.5, 1.9, 4.2]]) monkey(set, BANK_X + x, y, z, -1.5 + r() * 0.8);
};

/** More Kampong Ayer upstream, past the edge of the field: houses on their own decks, joined by a titian. */
const upstream = (g: THREE.Object3D) => {
  cube(g, 40, 0.14, 1.2, 0xb99468, 26, DECK - 0.14, -HALF_D - 4.4, { m: WOOD });
  rail(g, 6, 46, DECK, -HALF_D - 3.85, WHITE);
  [8.5, 15.5, 22.6, 31, 38.4, 45].forEach((x, i) => {
    const p = new THREE.Group();
    p.position.set(x, DECK, -HALF_D - 7.6 - (i % 2) * 0.8);
    rumah(p, 5, 4.2, i + 21);
    cube(p, 6, 0.14, 6, 0xa8845f, 0, -0.14, 0, { m: WOOD });
    g.add(p);
    for (const dx of [-2.8, -1, 1, 2.8]) pole(g, 0.14, 0.12, 1.8, 0x33392c, x + dx, -0.85, -HALF_D - 3.9, { n: 8, top: 0x96806a });
  });
};

const VILLAGERS: Look[] = [
  { shirt: 0xf2727a, shorts: 0x4a4650 }, { shirt: 0x5fb8a4, shorts: 0x2f5fa8, cap: 0xf4eee0 }, { shirt: 0xf4e6c4, shorts: 0x6b5a45, stripes: 0x4f86b8 },
  { shirt: 0xc9b6f2, shorts: 0x4a4650 }, { shirt: 0xf0b050, shorts: 0x3a5a4a, cap: 0x3a5a8a }, { shirt: 0x8fc060, shorts: 0x6b5a45 },
];
const people = (g: THREE.Object3D) => {
  const lean = (b: Buddy) => ((b.armL.rotation.x = b.armR.rotation.x = -0.75), (b.foreL.rotation.x = b.foreR.rotation.x = -0.8), (b.chest.rotation.x = 0.2));
  angler(g, LAND_X - 0.5, WHARF, -13.4, Math.PI / 2, VILLAGERS[1]);
  angler(g, LAND_X - 0.5, WHARF, 16.8, Math.PI / 2, VILLAGERS[4]);
  angler(g, 11.6, DECK, 6.6, Math.PI, VILLAGERS[2]);
  angler(g, 36, DECK, 22.9, 0, VILLAGERS[5]);
  angler(g, 37.9, DECK, -14.8, Math.PI / 2, VILLAGERS[0]);
  person(g, LAND_X - 2.4, WHARF, 2.9, -1.4, VILLAGERS[3], lean); // buying at the stall
  person(g, LAND_X - 2.3, WHARF, 20.4, -1.7, VILLAGERS[5], lean);
  person(g, LAND_X - 4.1, WHARF, 1.5, Math.PI / 2, VILLAGERS[1]);
  person(g, LAND_X - 4.1, WHARF, 19.2, Math.PI / 2, VILLAGERS[2]);
  const onBench = (b: Buddy) => sit(b, 0.5);
  person(g, LAND_X - 1.5, WHARF, -7.3, Math.PI / 2, VILLAGERS[0], onBench);
  person(g, LAND_X - 1.5, WHARF, -6.7, Math.PI / 2, VILLAGERS[4], onBench);
  person(g, LAND_X - 1.5, WHARF, 6.2, Math.PI / 2, VILLAGERS[3], onBench);
  cat(g, 11.2, DECK, -12.4, 0xd98a3a);
  cat(g, 37.3, DECK, 1.4, 0x3a3438);
  cat(g, LAND_X - 1.5, WHARF + 0.46, 14.2, 0xe6d8c0);
};

let built: ReturnType<typeof build> | undefined;
/** Everything on the banks and the decks. Built once and moved from the lobby to each round: it is a lot of small pieces. */
export function scenery(scene: THREE.Scene) {
  built ??= build();
  scene.add(built.root);
  return built;
}
function build() {
  const root = new THREE.Group();
  const set = new THREE.Group();
  town(set);
  VILLAGES.forEach((v, i) => village(set, v, i));
  TAMBING.forEach((t) => pier(set, t));
  TITI.forEach((b) => titi(set, b));
  wires(set);
  upstream(set);
  farBank(root, set);
  people(set);
  root.add(bake(set), piles());
  root.add(copies(hibiscus(), [-22.5, -11.8, 8, 12.2, 27].map((z, i) => put(LAND_X - 4.1, z, i, 1.05, WHARF)))); // the promenade's planting
  // the town's trees, north of the mosque and behind the shops
  const r = rng(63);
  const shade: THREE.Matrix4[] = [];
  for (let i = 0; i < 46; i++) {
    const [x, z] = [LAND_X - 13 - r() * 34, -HALF_D - 26 + r() * 25];
    if (z > -26.5 && x > -66) continue;
    shade.push(put(x, z, r() * 6.3, 0.62 + r() * 0.35, WHARF));
  }
  for (let i = 0; i < 9; i++) shade.push(put(LAND_X - 19.5 - r() * 3, -4 + i * 5.2, r() * 6, 0.6 + r() * 0.25, WHARF));
  root.add(shades(copies(pokok(), shade), 8));
  root.add(copies(banana(), [[-59, -8.6], [-58.4, 1], [-59, 13]].map(([x, z], i) => put(x, z, i * 2, 1.2, WHARF))));
  const standing: [number, number, number][] = [[BANK_X + 0.6, 0.2, -9], [BANK_X + 0.7, 0.2, 12], [BANK_X + 0.5, 0.2, 13.4], [17.95, DECK + 0.78, -16.8], [30.05, DECK + 0.78, 14.6]];
  root.add(copies(egret(), standing.map(([x, y, z], i) => put(x, z, i * 2 - 1, 1.25, y))));
  // a flight of egrets that crosses the river now and then
  const flight = copies(egret(true), Array.from({ length: 5 }, () => put(0, -200)));
  root.add(flight);
  // traffic on the road, and people walking the titian and the promenade
  const cars = [car(0xd8603f), car(0x4f8fb8, true), car(0xf0e6d0)].map((g, i) => {
    const lane = i % 2 ? 1 : -1;
    g.scale.setScalar(1.1);
    g.rotation.y = lane > 0 ? 0 : Math.PI;
    g.position.set(LAND_X - 6.7 + lane * 0.95, WHARF - 0.1, i * 19 - 20);
    root.add(g);
    return { g, lane, v: 4.6 + i * 0.7 };
  });
  const strolls = [...TITI.map((b, i) => ({ x: b.x, z: b.z, half: b.d / 2 - 1.6, y: 1.72, v: 0.9 + i * 0.12 })), { x: LAND_X - 3.9, z: -15, half: 9, y: WHARF, v: 1.1 }].map((p, i) => {
    const b = buddy(VILLAGERS[(i * 2 + 1) % VILLAGERS.length]);
    b.root.scale.setScalar(1.15);
    root.add(b.root);
    return { ...p, b, s: i * 3.1 };
  });
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  return {
    root,
    /** Every frame: leaves, traffic, walkers, birds, and the floodlit domes (`dusk` 0-1). */
    update(dt: number, t: number, dusk: number) {
      wind.value = t;
      GOLD.emissiveIntensity = dusk * 0.26;
      for (const c of cars) {
        c.g.position.z += c.lane * c.v * dt;
        if (c.g.position.z * c.lane > HALF_D + 14) c.g.position.z = -c.lane * (HALF_D + 14);
      }
      for (const w of strolls) {
        w.s += (dt * w.v) / w.half;
        const back = Math.floor(w.s) % 2 === 1; // there, then back
        const k = w.s % 1;
        const ph = (w.s * w.half * 2) / 0.36;
        w.b.root.position.set(w.x + (back ? 0.22 : -0.22), w.y, w.z + (back ? 1 - 2 * k : 2 * k - 1) * w.half);
        w.b.root.rotation.y = back ? Math.PI : 0;
        const [sw, j] = [Math.sin(ph) * 0.45, gait(ph, 0.35)];
        w.b.legL.rotation.x = sw;
        w.b.legR.rotation.x = -sw;
        w.b.armL.rotation.x = -sw * 0.8;
        w.b.armR.rotation.x = sw * 0.8;
        w.b.shinL.rotation.x = j.kneeL;
        w.b.shinR.rotation.x = j.kneeR;
        w.b.foreL.rotation.x = w.b.foreR.rotation.x = -0.35;
      }
      const u = ((t + 14) % 34) / 16; // sixteen seconds across, then the sky is empty for a while
      for (const c of flight.children as THREE.InstancedMesh[]) {
        for (let i = 0; i < 5; i++) {
          const k = Math.abs(i - 2);
          c.setMatrixAt(i, m.compose(new THREE.Vector3(62 - u * 130 + k * 1.7, 9 + Math.sin(t * 1.3 + i) * 0.3, -14 + u * 20 + (i - 2) * 1.6), q.setFromEuler(e.set(0, -1.72, Math.sin(t * 5 + i) * 0.12)), new THREE.Vector3(1.7, 1.7 * (1 + 0.8 * Math.sin(t * 7 + i * 1.3)), 1.7)));
        }
        c.instanceMatrix.needsUpdate = true;
        c.visible = u < 1;
      }
    },
  };
}

// ---------------------------------------------------------------- what floats

/** Rubbish: one mesh per kind, for instancing. */
export function junkParts(): Record<Junk, { geo: THREE.BufferGeometry; mat: THREE.Material }> {
  const one = (build: (g: THREE.Group) => void) => {
    const g = new THREE.Group();
    build(g);
    const m = bake(g).children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    return { geo: m.geometry, mat: m.material };
  };
  return {
    bag: one((g) => {
      lump(g, 0.3, 0xd8dcd6, 0xfbfaf4, 0, 0, 0, [1.1, 0.45, 0.85], V, 2);
      for (const s of [-1, 1]) mesh(g, dye(new THREE.TorusGeometry(0.1, 0.025, 4, 8, Math.PI), 0xf6f4ec), V, s * 0.1, 0.1, 0.05, [0.4, 0.5 * s, 0]);
    }),
    bottle: one((g) => {
      pole(g, 0.085, 0.085, 0.34, 0x8fd0a8, 0, -0.17, 0, { m: V, rot: [0, 0, Math.PI / 2], n: 10 });
      pole(g, 0.08, 0.03, 0.1, 0xa8dcbc, 0.22, -0.05, 0, { m: V, rot: [0, 0, -Math.PI / 2], n: 10 });
      pole(g, 0.036, 0.036, 0.05, 0x3f78c8, 0.29, -0.025, 0, { m: V, rot: [0, 0, Math.PI / 2], n: 8 });
      pole(g, 0.088, 0.088, 0.13, 0xd8483a, 0, -0.065, 0, { m: V, rot: [0, 0, Math.PI / 2], n: 10 });
    }),
    box: one((g) => {
      cube(g, 0.62, 0.16, 0.45, 0xf6f4ea, 0, -0.08, 0, { r: 0.03 });
      cube(g, 0.52, 0.02, 0.35, 0xd8d4c4, 0, 0.075, 0);
      for (const s of [-1, 1]) cube(g, 0.05, 0.08, 0.45, 0xfffcf2, s * 0.285, 0.07, 0), cube(g, 0.62, 0.08, 0.05, 0xfffcf2, 0, 0.07, s * 0.2);
    }),
    frond: one((g) => {
      for (const s of [-1, 1]) mesh(g, frond(0.75, 0.2, 0.06, 0.1, 0x7a8a3a, 0xa8b858, s > 0 ? 0 : Math.PI, 0.02, true), LEAF, 0, 0, 0);
    }),
    // keladi bunting, the water hyacinth: a raft of round leaves with lilac flowers
    clump: one((g) => {
      const r = rng(9);
      for (let i = 0; i < 34; i++) {
        const [a, q] = [i * 2.4, 1.2 * Math.sqrt((i + 0.5) / 34)];
        lump(g, 0.2 + r() * 0.07, 0x3f7a30, i % 3 ? 0x7fb84a : 0x9ccc5c, Math.cos(a) * q, 0.05 + r() * 0.1, Math.sin(a) * q, [1, 0.5, 1], LEAF, 1);
      }
      for (let i = 0; i < 6; i++) for (let k = 0; k < 3; k++) ball(g, 0.065, k ? 0xb99be0 : 0xd8c4f0, Math.cos(i * 1.7) * 0.7 + (k - 1) * 0.05, 0.27 + k * 0.08, Math.sin(i * 1.7) * 0.7, [1, 1, 1], { n: 6, m: LEAF });
    }),
    log: one((g) => {
      pole(g, 0.27, 0.23, 2.2, 0x6b4a33, 0, -1.1, 0, { rot: [0, 0, Math.PI / 2], n: 10, top: 0x8a6446 });
      for (const s of [-1, 1]) pole(g, 0.21, 0.21, 0.03, 0xd2a878, s * 1.1, -0.015, 0, { rot: [0, 0, Math.PI / 2], n: 10 });
      pole(g, 0.09, 0.05, 0.5, 0x7a5a40, 0.35, 0.1, 0.12, { rot: [0.6, 0, -0.5], n: 6 });
      lump(g, 0.26, 0x4f7a34, 0x8ab04e, -0.45, 0.16, 0, [1.4, 0.4, 0.8], V, 1);
    }),
    drum: one((g) => {
      pole(g, 0.4, 0.4, 0.95, 0x3a72b4, 0, -0.475, 0, { rot: [0, 0, Math.PI / 2], n: 16 });
      for (const x of [-0.45, -0.16, 0.16, 0.45]) pole(g, 0.425, 0.425, 0.06, 0x5a90cc, x, -0.03, 0, { rot: [0, 0, Math.PI / 2], n: 16 });
      cube(g, 0.3, 0.03, 0.4, RUST, 0.05, 0.385, 0.05);
    }),
  };
}

/** The extra-bench power-up: a crate with a bench on it, floating in a glowing ring. */
export function crate(): THREE.Group {
  const g = new THREE.Group();
  cube(g, 1.05, 0.62, 1.05, 0xc99a66, 0, -0.15, 0, { m: WOOD });
  for (const s of [-1, 1]) for (const e of [-1, 1]) cube(g, 0.13, 0.7, 0.13, DARK, s * 0.5, -0.17, e * 0.5);
  cube(g, 1.35, 0.1, 0.42, 0xffd661, 0, 0.78, 0, { r: 0.03 });
  for (const s of [-0.5, 0.5]) cube(g, 0.1, 0.3, 0.34, 0xffd661, s, 0.48, 0);
  bake(g);
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.2, 1.5, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: tone(0xffd661), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
  ring.name = "ring";
  ring.position.y = 0.16;
  g.add(ring);
  return g;
}

// Panjat Kelapa's kampong stands by the same river.
export { GOLD, VILLAGERS, egret, mosque, person, pokok, ripples, rumah, shades, string };
