import * as THREE from "three";
import { pastel } from "./index";

/** A player figure: a soft pastel bean in the player's colour, with arms and legs on pivots for a game to swing. */
export interface Buddy {
  root: THREE.Group; // feet on y = 0, facing +z
  body: THREE.Group; // bobs while walking
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
}

const cream = new THREE.MeshStandardMaterial({ color: pastel(0xfff3df), roughness: 0.6 });
const ink = new THREE.MeshStandardMaterial({ color: 0x2e2530, roughness: 0.4 });
const blush = new THREE.MeshStandardMaterial({ color: pastel(0xff8a9a), roughness: 0.7 });

/** A new figure, 1.75 m tall. `color` is the player's colour (made pastel here); `accent` tints the cap (team colour). */
export function buddy(color: THREE.ColorRepresentation, accent: THREE.ColorRepresentation = 0xffd661): Buddy {
  const coat = new THREE.MeshStandardMaterial({ color: pastel(color), roughness: 0.55 });
  const cap = new THREE.MeshStandardMaterial({ color: pastel(accent), roughness: 0.5 });
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const put = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    parent.add(o);
    return o;
  };
  const pivot = (x: number, y: number) => {
    const p = new THREE.Group();
    p.position.set(x, y, 0);
    body.add(p);
    return p;
  };
  const legL = pivot(-0.15, 0.42);
  const legR = pivot(0.15, 0.42);
  for (const leg of [legL, legR]) {
    put(leg, new THREE.CapsuleGeometry(0.1, 0.2, 4, 10), coat, 0, -0.16, 0);
    put(leg, new THREE.SphereGeometry(0.13, 14, 10), cream, 0, -0.33, 0.05).scale.set(1, 0.65, 1.3); // a shoe
  }
  put(body, new THREE.CapsuleGeometry(0.34, 0.42, 6, 20), coat, 0, 0.82, 0); // the bean
  put(body, new THREE.SphereGeometry(0.26, 20, 14), cream, 0, 0.78, 0.15).scale.set(1, 1.1, 0.6); // the tummy
  const head = put(body, new THREE.SphereGeometry(0.33, 24, 18), coat, 0, 1.38, 0);
  head.scale.set(1, 0.95, 1);
  put(body, new THREE.SphereGeometry(0.3, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), cap, 0, 1.5, -0.02).scale.set(1.08, 0.75, 1.08); // a cap
  put(body, new THREE.SphereGeometry(0.12, 12, 8), cap, 0, 1.52, 0.26).scale.set(1.5, 0.25, 1.2); // its peak
  for (const sx of [-1, 1]) {
    put(body, new THREE.SphereGeometry(0.05, 12, 8), ink, sx * 0.12, 1.38, 0.29).scale.set(1, 1.3, 0.6);
    put(body, new THREE.SphereGeometry(0.06, 12, 8), blush, sx * 0.2, 1.29, 0.25).scale.set(1, 0.6, 0.4);
  }
  const armL = pivot(-0.38, 1.0);
  const armR = pivot(0.38, 1.0);
  for (const arm of [armL, armR]) put(arm, new THREE.CapsuleGeometry(0.085, 0.28, 4, 10), coat, 0, -0.2, 0);
  return { root, body, armL, armR, legL, legR };
}
