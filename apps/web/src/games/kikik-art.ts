import * as THREE from "three";
import { clay } from "../kit";
import { DARK, GLOW, bake, ball, cable, cube, dye, mesh, pole } from "./ayam-art";
import { CELLS, LAYERS, POINTS, type Flier, type V3 } from "./kikik-map";
import { SOFT } from "./panjat-art";

/** Models for Kikik: the paper kite, its string (as thick as it still is, metre by metre), the bamboo masts with a flag per wind layer. */

const INK = 0x2e2530;
const PAPER = 0xfff6e0;

/**
 * A diamond of paper on two bamboo spars, bowed back, with a sun in the middle, tassels at the tips and a small lamp; `size` m
 * across, `own` the colour of its heart and tail (whose it is, when a team shares `color`). It faces +z, its own material (it glows a little after dark: `glow` 0-1). The tail is apart: it waves.
 */
export function kite(color: THREE.ColorRepresentation, own: THREE.ColorRepresentation, size: number) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const paper = clay(0xffffff, { vertexColors: true, roughness: 0.8, sheen: 0, bump: 0.01, side: THREE.DoubleSide, emissive: new THREE.Color(color), emissiveIntensity: 0.2 });
  const c = new THREE.Color(color);
  const deep = c.clone().multiplyScalar(0.55);
  // paper as a grid over the diamond, bent back toward the side tips; coloured in bands
  const N = 20;
  const geo = new THREE.PlaneGeometry(1, 1, N, N).toNonIndexed();
  const p = geo.attributes.position;
  const col = new Float32Array(p.count * 3);
  const bow = (x: number) => -0.55 * x * x;
  const cream = new THREE.Color(PAPER);
  const mine = new THREE.Color(own);
  for (let i = 0; i < p.count; i += 3) {
    let [mx, my] = [0, 0];
    for (let k = i; k < i + 3; k++) {
      const [u, v] = [p.getX(k), p.getY(k)]; // the unit square, turned 45 degrees
      const [x, y] = [(u - v) * 0.5, (u + v) * 0.5];
      p.setXYZ(k, x, y + 0.06, bow(x));
      (mx += x / 3), (my += y / 3);
    }
    const edge = Math.abs(mx) + Math.abs(my); // 0 in the middle, 0.5 at the rim
    const r = Math.hypot(mx, my);
    const q = edge > 0.43 ? deep : r < 0.15 ? mine : Math.abs(edge - 0.3) < 0.035 ? cream : c;
    for (let k = 0; k < 3; k++) col.set(q.toArray(), (i + k) * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  mesh(body, geo, paper, 0, 0, 0);
  cube(body, 0.016, 1.02, 0.016, 0xb8904c, 0, -0.45, -0.012);
  for (const s of [-1, 1]) {
    cable(body, [0, 0.06, -0.012], [s * 0.5, 0.06, bow(0.5) - 0.012], 0, 0xb8904c, 0.009);
    for (let i = 0; i < 3; i++) mesh(body, dye(new THREE.PlaneGeometry(0.022, 0.2), i % 2 ? PAPER : c), SOFT, s * (0.485 + i * 0.012), -0.05, bow(0.5), [0, 0, s * (0.1 + i * 0.16)]);
  }
  mesh(body, new THREE.SphereGeometry(0.028, 8, 6), GLOW, 0, 0.06, 0.03); // a little lamp, for the night
  bake(body);
  // the tail: a ribbon that follows the wind, with bows
  const T = 14;
  const tail = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 1.5, 1, T), paper);
  dye(tail.geometry, mine);
  tail.frustumCulled = false;
  root.add(body, tail);
  root.scale.setScalar(size);
  root.traverse((o) => (o.castShadow = o.receiveShadow = false));
  const t0 = tail.geometry.attributes.position.array.slice() as Float32Array;
  return {
    root,
    glow: (k: number) => void (paper.emissiveIntensity = 0.2 + k * 0.2),
    wave(t: number, ph: number, lively: number) {
      const q = tail.geometry.attributes.position;
      for (let i = 0; i < q.count; i++) {
        const d = 0.75 - t0[i * 3 + 1]; // metres down the tail
        q.setXYZ(i, t0[i * 3] * (1 + 1.4 * Math.max(0, Math.sin(d * 21))) + Math.sin(t * 5 * lively - d * 5 + ph) * 0.13 * d, -0.44 - d * 0.9, -0.05 - d * 0.25 + Math.cos(t * 3.7 * lively - d * 4 + ph) * 0.09 * d);
      }
      q.needsUpdate = true;
    },
    dispose: () => paper.dispose(),
  };
}

/** A string as two flat ribbons that face the camera: a dark one behind so it reads on a bright sky, and the string in its owner's colour, thin and red where it is worn. */
export function twine(scene: THREE.Scene, color: THREE.Color) {
  const SUB = 4; // steps per sample: wear is told metre by metre
  const N = (POINTS - 1) * SUB + 1;
  const make = (m: THREE.MeshBasicMaterial, order: number) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 6), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(N * 6), 3).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(Array.from({ length: N - 1 }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3]).flat());
    const o = new THREE.Mesh(g, m);
    o.frustumCulled = false;
    o.renderOrder = order;
    scene.add(o);
    return o;
  };
  const back = make(new THREE.MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }), 4);
  const front = make(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }), 5);
  const [a, b, dir, side, view, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Color()];
  const fresh = color.clone().lerp(new THREE.Color(1, 1, 1), 0.25);
  const [amber, red] = [new THREE.Color(0xffa21a), new THREE.Color(0xff2a12)];
  return {
    /** Which string passes over which: the higher `z` (nearer the camera) is drawn on top, its dark edge over the other. */
    over: (z: number) => ((back.renderOrder = 5 + z * 0.01), (front.renderOrder = 5.001 + z * 0.01)),
    show: (on: boolean, alpha = 1) => {
      back.visible = front.visible = on;
      front.material.opacity = alpha;
      back.material.opacity = alpha * 0.5;
    },
    /** Draw the string of `f`, from sample `from` to `to` (0-1 of the way from the kite). */
    lay(f: Pick<Flier, "line" | "len" | "thick">, cam: THREE.Camera, t: number, dusk: number) {
      const dim = 1 - 0.45 * dusk; // unlit colours: the eye has opened up by night
      for (let i = 0; i < N; i++) {
        const k = Math.min(POINTS - 2, Math.floor(i / SUB));
        const u = i / SUB - k;
        a.copy(f.line[k] as THREE.Vector3), b.copy(f.line[k + 1] as THREE.Vector3);
        dir.copy(b).sub(a);
        a.addScaledVector(dir, u);
        view.copy(cam.position).sub(a);
        const far = view.length() / 34; // as wide on the screen whether near or far
        side.crossVectors(dir, view).normalize();
        const d = (i / (N - 1)) * f.len;
        const cell = Math.min(CELLS - 1, Math.floor(d));
        const next = Math.min(CELLS - 1, cell + 1);
        const th = Math.max(0, f.thick[cell] + (f.thick[next] - f.thick[cell]) * Math.max(0, d - cell - 0.5)); // the start of a metre is its own
        const worn = 1 - th;
        c.copy(fresh);
        if (worn > 0.15) c.lerp(worn < 0.55 ? amber : red, Math.min(1, (worn - 0.15) / 0.25));
        if (th < 0.35) c.multiplyScalar(1.15 + 0.6 * Math.sin(t * 18));
        c.multiplyScalar(dim);
        const w = far * (0.022 + 0.05 * th);
        for (const [o, r] of [[back, w + far * 0.035], [front, w]] as const) {
          const q = o.geometry.attributes.position as THREE.BufferAttribute;
          q.setXYZ(i * 2, a.x + side.x * r, a.y + side.y * r, a.z + side.z * r);
          q.setXYZ(i * 2 + 1, a.x - side.x * r, a.y - side.y * r, a.z - side.z * r);
        }
        const q = front.geometry.attributes.color as THREE.BufferAttribute;
        q.setXYZ(i * 2, c.r, c.g, c.b), q.setXYZ(i * 2 + 1, c.r, c.g, c.b);
      }
      for (const o of [back, front]) for (const n of ["position", "color"]) o.geometry.attributes[n].needsUpdate = true;
    },
    dispose() {
      for (const o of [back, front]) o.removeFromParent(), o.geometry.dispose(), o.material.dispose();
    },
  };
}

/** The colour of each wind layer: its flag, its label and the streaks that drift in it. */
export const LAYER_COLORS = [0x6fd08a, 0xffc53d, 0xff7a5c];

/** A bamboo mast as tall as the sky it measures, with a real flag at the height of each wind layer. */
export function mast(scene: THREE.Scene, x: number, z: number) {
  const g = new THREE.Group();
  const H = LAYERS[LAYERS.length - 1].flag + 1.6;
  pole(g, 0.16, 0.06, H, 0xa8924a, 0, 0, 0, { n: 9, top: 0xdccb84 });
  for (let y = 1.2; y < H; y += 1.25) pole(g, 0.17 - (y / H) * 0.09, 0.17 - (y / H) * 0.09, 0.07, 0x7f6d34, 0, y, 0, { n: 9 });
  for (let i = 0; i < 4; i++) {
    const a = i * 1.57 + 0.7;
    cable(g, [0, H * 0.45, 0], [Math.cos(a) * 3, 0.1, Math.sin(a) * 3], 0.1, 0xd9c79a, 0.02);
    pole(g, 0.06, 0.05, 0.4, DARK, Math.cos(a) * 3, 0, Math.sin(a) * 3, { n: 6 });
  }
  ball(g, 0.16, 0xf2c84b, 0, H + 0.1, 0);
  bake(g);
  g.position.set(x, 0, z);
  const [W, D] = [14, 4];
  const flags = LAYERS.map((l, i) => {
    const geo = dye(new THREE.PlaneGeometry(1, 1, W, D), LAYER_COLORS[i]);
    const o = new THREE.Mesh(geo, SOFT);
    o.position.y = l.flag;
    o.frustumCulled = false;
    g.add(o);
    return o;
  });
  scene.add(g);
  return (t: number, wind: { a: number; v: number }[]) =>
    flags.forEach((o, i) => {
      const { a, v } = wind[i];
      const p = o.geometry.attributes.position;
      const [len, up] = [3.6, Math.min(1, v / 7)]; // a weak wind lets it hang
      for (let r = 0; r <= D; r++) for (let c = 0; c <= W; c++) {
        const d = (c / W) * len;
        const h = (0.5 - r / D) * 1.5 * (1 - 0.35 * (c / W));
        const w = Math.sin(d * 2.4 - t * (3 + v * 1.3) + i) * 0.22 * (c / W);
        const drop = (1 - up) * d * 0.75;
        const out = d * (0.55 + 0.45 * up);
        p.setXYZ(r * (W + 1) + c, Math.sin(a) * out + Math.cos(a) * w, h - drop, -Math.cos(a) * out + Math.sin(a) * w);
      }
      p.needsUpdate = true;
      o.geometry.computeVertexNormals();
    });
}

/** Wisps drifting in each layer at its own speed and heading: the wind, seen. */
export function wisps(scene: THREE.Scene, rnd: () => number) {
  const PER = 16;
  const all = LAYERS.flatMap((_, i) => Array.from({ length: PER }, () => ({ i, p: { x: (rnd() - 0.5) * 60, y: [4, 13, 20.5][i] + rnd() * [6, 4, 7][i], z: 4 - rnd() * 34 } as V3, life: rnd() })));
  const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 0.09).translate(-0.5, 0, 0), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide }), all.length);
  m.frustumCulled = false;
  all.forEach((o, k) => m.setColorAt(k, new THREE.Color(LAYER_COLORS[o.i]).lerp(new THREE.Color(1, 1, 1), 0.55)));
  scene.add(m);
  const [mat, q, e, v, s] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Euler(), new THREE.Vector3(), new THREE.Vector3()];
  return (dt: number, wind: { a: number; v: number }[], dusk: number) => {
    m.material.opacity = 0.65 - 0.5 * dusk;
    all.forEach((o, k) => {
      const w = wind[o.i];
      o.p.x += Math.sin(w.a) * w.v * dt;
      o.p.z -= Math.cos(w.a) * w.v * dt;
      if ((o.life += dt / 3.5) > 1) (o.life = 0), (o.p.x = (rnd() - 0.5) * 60), (o.p.z = 6 - rnd() * 24);
      mat.compose(v.set(o.p.x, o.p.y, o.p.z), q.setFromEuler(e.set(0, Math.PI / 2 - w.a, 0)), s.set(w.v * 0.55 * Math.sin(o.life * Math.PI), Math.sin(o.life * Math.PI), 1));
      m.setMatrixAt(k, mat);
    });
    m.instanceMatrix.needsUpdate = true;
  };
}

/** The spool in the flier's left hand: a tin wound with string. */
export function spool(color: THREE.ColorRepresentation) {
  const g = new THREE.Group();
  const lie = [0, 0, Math.PI / 2] as [number, number, number];
  pole(g, 0.055, 0.055, 0.17, color, 0, -0.085, 0, { n: 14, rot: lie });
  for (const s of [-1, 1]) pole(g, 0.085, 0.085, 0.02, 0xc89a5a, s * 0.09, -0.01, 0, { n: 14, rot: lie });
  return bake(g);
}
