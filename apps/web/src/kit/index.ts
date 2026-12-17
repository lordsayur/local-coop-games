import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import url from "./kit.glb?url";

/** The prototype object kit: pastel low-poly pieces modelled in Sculta (`tools/sculta/kit.pipe`), 1 unit = 1 m, each standing on y = 0 at the origin. */
export const KIT = ["crate", "block", "tower", "bridge", "tree", "rock", "coin"] as const;
export type KitName = (typeof KIT)[number];

let loading: Promise<THREE.Object3D> | undefined;

/** Load the kit once; `make(name)` returns a fresh copy (geometry and materials are shared, so recolour with `.clone()`d materials). */
export async function loadKit() {
  const root = await (loading ??= new GLTFLoader().loadAsync(url).then((g) => g.scene));
  return {
    make(name: KitName): THREE.Object3D {
      const src = root.getObjectByName(name);
      if (!src) throw new Error(`kit piece "${name}" is not in kit.glb`);
      const o = src.clone(true);
      o.position.set(0, 0, 0);
      o.rotation.set(0, 0, 0);
      o.traverse((c) => c instanceof THREE.Mesh && ((c.castShadow = true), (c.receiveShadow = true)));
      return o;
    },
  };
}
