import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import url from "./kit.glb?url";

/** The prototype object kit: pastel low-poly pieces modelled in Sculta (`tools/sculta/kit.pipe`), 1 unit = 1 m, each standing on y = 0 at the origin. */
export const KIT = [
  // pickups (they float: the coin 9 cm up, the gem 20 cm)
  "coin", "gem",
  // things to climb and cross
  "block", "pad", "stairs", "ramp", "beam", "bridge", "tower",
  // props and scenery ("cloth" materials are cream, for a game to tint: team flags)
  "crate", "barrel", "fence", "lantern", "flag", "bush", "tree", "rock",
] as const;
export type KitName = (typeof KIT)[number];

let loading: Promise<THREE.Object3D> | undefined;

const hsl = { h: 0, s: 0, l: 0 };
/**
 * Any colour moved into the kit's soft-pastel family: same hue, softer, lifted toward light. Works in sRGB,
 * like every hex colour in the code. Lets older art (Coin Clash's models, terrain, water) share the kit's palette.
 */
export function pastel(c: THREE.ColorRepresentation): THREE.Color {
  const o = new THREE.Color(c);
  o.getHSL(hsl, THREE.SRGBColorSpace);
  return o.setHSL(hsl.h, hsl.s * 0.8, 0.5 + hsl.l * 0.45, THREE.SRGBColorSpace);
}

/**
 * A colour for the clay look: same hue, richer and a little deeper than `pastel`, so it does not wash out under
 * real light. Works in sRGB, like every hex colour in the code.
 */
export function tone(c: THREE.ColorRepresentation): THREE.Color {
  const o = new THREE.Color(c);
  o.getHSL(hsl, THREE.SRGBColorSpace);
  return o.setHSL(hsl.h, Math.min(1, hsl.s * 1.05), 0.12 + hsl.l * 0.6, THREE.SRGBColorSpace);
}

// A fine, hand-pressed bump in world space (the kit has no UVs): two octaves of value noise tilt the normal.
const bumpVert = `#include <begin_vertex>
vec4 clayW = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
clayW = instanceMatrix * clayW;
#endif
vClayPos = (modelMatrix * clayW).xyz;`;
const bumpFrag = `#include <normal_fragment_maps>
{
  // bump from one noise lookup and its screen-space derivatives (cheap: no extra samples)
  float h = clayFbm(vClayPos * 7.0) * clayAmt / 7.0;
  vec3 sp = -vViewPosition, sx = dFdx(sp), sy = dFdy(sp);
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1);
  normal = normalize(abs(det) * normal - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2));
}`;
const noise = `varying vec3 vClayPos;
uniform float clayAmt;
float clayH(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float clayN(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(clayH(i), clayH(i + vec3(1,0,0)), f.x), mix(clayH(i + vec3(0,1,0)), clayH(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(clayH(i + vec3(0,0,1)), clayH(i + vec3(1,0,1)), f.x), mix(clayH(i + vec3(0,1,1)), clayH(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float clayFbm(vec3 p) { return clayN(p) * 0.65 + clayN(p * 3.1) * 0.35; }
`;

/** Render quality, shared by the stage and the materials: `lite` is set by a stage on a slow machine (no sheen). */
export const quality = { lite: false };

/**
 * A clay material: physically based, matte, with a soft sheen at grazing angles and a faint thumb-pressed
 * surface. `bump` is how strong the surface is (0.03 default; 0 for smooth). Metals and gems keep their shine.
 */
export function clay(color: THREE.ColorRepresentation, o: THREE.MeshPhysicalMaterialParameters & { bump?: number } = {}) {
  const { bump = 0.03, ...rest } = o;
  const col = new THREE.Color(color);
  const m = new THREE.MeshPhysicalMaterial({
    color: col, roughness: 0.72, metalness: 0, sheen: 0.6, sheenRoughness: 0.7,
    sheenColor: col.clone().lerp(new THREE.Color(1, 1, 1), 0.35), ...rest,
  });
  if (quality.lite) m.sheen = 0;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.clayAmt = { value: bump };
    sh.vertexShader = "varying vec3 vClayPos;\n" + sh.vertexShader.replace("#include <begin_vertex>", bumpVert);
    sh.fragmentShader = noise + sh.fragmentShader.replace("#include <normal_fragment_maps>", bumpFrag);
  };
  m.customProgramCacheKey = () => "clay";
  return m;
}

/** A kit material (glTF) redone as clay: the colours are authored final in `kit.pipe`; metal and the gem stay shiny. */
const remake = (src: THREE.MeshStandardMaterial) => {
  const metal = /gold|knob|finial|barrelband/.test(src.name);
  const gem = src.name === "gem";
  const m = clay(src.color, {
    roughness: metal ? 0.3 : gem ? 0.08 : src.roughness, metalness: metal ? 1 : 0, clearcoat: gem ? 1 : 0,
    sheen: metal || gem ? 0 : 0.6, bump: metal || gem ? 0.006 : 0.03, side: src.side,
  });
  m.name = src.name;
  m.emissive.copy(src.emissive);
  if (src.name === "glow") m.emissiveIntensity = 2;
  return m;
};

/** Load the kit once; `make(name)` returns a fresh copy (geometry and materials are shared, so recolour with `.clone()`d materials). */
export async function loadKit() {
  const root = await (loading ??= new GLTFLoader().loadAsync(url).then((g) => {
    const done = new Map<THREE.Material, THREE.Material>();
    g.scene.traverse((c) => {
      if (!(c instanceof THREE.Mesh)) return;
      const m = c.material as THREE.MeshStandardMaterial;
      if (!done.has(m)) done.set(m, remake(m));
      c.material = done.get(m)!;
    });
    return g.scene;
  }));
  const make = (name: KitName): THREE.Object3D => {
      const src = root.getObjectByName(name);
      if (!src) throw new Error(`kit piece "${name}" is not in kit.glb`);
      const o = src.clone(true);
      o.position.set(0, 0, 0);
      o.rotation.set(0, 0, 0);
      o.traverse((c) => c instanceof THREE.Mesh && ((c.castShadow = true), (c.receiveShadow = true)));
      return o;
  };
  return {
    make,
    /** Many copies of one piece in one draw call per material: `at` is each copy's world transform (fences, trees...). */
    many(name: KitName, at: THREE.Matrix4[]): THREE.Group {
      const src = make(name);
      src.updateMatrixWorld(true);
      const g = new THREE.Group();
      const m = new THREE.Matrix4();
      src.traverse((c) => {
        if (!(c instanceof THREE.Mesh)) return;
        const im = new THREE.InstancedMesh(c.geometry, c.material, at.length);
        im.userData.part = c.matrixWorld.clone(); // where this part sits in the piece: to move one copy later, setMatrixAt(i, place × part)
        at.forEach((t, i) => im.setMatrixAt(i, m.multiplyMatrices(t, c.matrixWorld)));
        im.castShadow = im.receiveShadow = true;
        g.add(im);
      });
      return g;
    },
  };
}
