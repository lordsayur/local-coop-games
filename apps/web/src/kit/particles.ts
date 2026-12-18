import * as THREE from "three";

const MAX = 600;

/** A round soft dot, drawn once, so particles are circles instead of the default squares. */
const dot = () => {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, "#fff");
  grad.addColorStop(0.4, "#fff8");
  grad.addColorStop(1, "#fff0");
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
};

/** How a pool looks and moves. `glow` adds light (sparks, magic); without it particles are matter (mud, feathers, dust) and keep their colour. */
export interface ParticleLook {
  size?: number;
  glow?: boolean;
  gravity?: number; // m/s² down
  drag?: number; // how fast they lose speed (feathers float, sparks fly)
}

/**
 * Cheap particles for every game: one pool of points, one `burst` call per effect (pickup sparks, landing dust,
 * a push). The default glows (additive, it blooms with the stage); `{ glow: false }` is a pool of matter that
 * can be dark: brown mud, cream feathers. Call `update` each frame.
 */
export class Particles {
  readonly points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 4); // rgb, and alpha that fades out
  private vel = new Float32Array(MAX * 3);
  private life = new Float32Array(MAX); // seconds left; <= 0 = free
  private span = new Float32Array(MAX);
  private next = 0;
  private gravity: number;
  private drag: number;

  constructor(scene: THREE.Scene, { size = 0.22, glow = true, gravity = 6, drag = 0 }: ParticleLook = {}) {
    this.gravity = gravity;
    this.drag = drag;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(this.col, 4)); // four components: three draws the alpha too
    const mat = new THREE.PointsMaterial({ size, map: dot(), vertexColors: true, transparent: true, depthWrite: false, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending, sizeAttenuation: true });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.pos.fill(-1e4); // parked far away until used
    scene.add(this.points);
  }

  /** Throw `n` particles from `at` in `color`: `speed` m/s outwards, `up` m/s lift, living `life` seconds. */
  burst(at: THREE.Vector3, color: THREE.ColorRepresentation, o: { n?: number; speed?: number; up?: number; life?: number } = {}) {
    const { n = 24, speed = 2.5, up = 2, life = 0.8 } = o;
    const c = new THREE.Color(color);
    for (let k = 0; k < n; k++) {
      const i = this.next++ % MAX;
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.6);
      this.pos.set([at.x, at.y, at.z], i * 3);
      this.vel.set([Math.cos(a) * s, up * (0.5 + Math.random()), Math.sin(a) * s], i * 3);
      this.col.set([c.r, c.g, c.b, 1], i * 4);
      this.life[i] = this.span[i] = life * (0.6 + Math.random() * 0.4);
    }
  }

  /** How many particles are alive (tests use it). */
  live() {
    return this.life.reduce((n, l) => n + +(l > 0), 0);
  }

  update(dt: number) {
    const k = Math.exp(-this.drag * dt);
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      this.vel[i * 3] *= k;
      this.vel[i * 3 + 2] *= k;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * k - this.gravity * dt;
      for (let a = 0; a < 3; a++) this.pos[i * 3 + a] += this.vel[i * 3 + a] * dt;
      this.col[i * 4 + 3] = Math.max(0, this.life[i] / this.span[i]); // fade out (additive: the same as fading to black)
      if (this.life[i] <= 0) this.pos.fill(-1e4, i * 3, i * 3 + 3);
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }

  dispose() {
    this.points.removeFromParent();
    this.points.geometry.dispose();
    (this.points.material as THREE.PointsMaterial).map?.dispose();
    (this.points.material as THREE.PointsMaterial).dispose();
  }
}
