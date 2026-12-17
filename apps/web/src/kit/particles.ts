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

/**
 * Cheap particles for every game: one pool of glowing points, one `burst` call per effect (pickup
 * sparks, landing dust, a push). Additive, so it blooms with the stage. Call `update` each frame.
 */
export class Particles {
  readonly points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 3);
  private base = new Float32Array(MAX * 3);
  private vel = new Float32Array(MAX * 3);
  private life = new Float32Array(MAX); // seconds left; <= 0 = free
  private span = new Float32Array(MAX);
  private next = 0;

  constructor(scene: THREE.Scene, size = 0.22) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(this.col, 3));
    const mat = new THREE.PointsMaterial({ size, map: dot(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true });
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
      this.base.set([c.r, c.g, c.b], i * 3);
      this.life[i] = this.span[i] = life * (0.6 + Math.random() * 0.4);
    }
  }

  /** How many particles are alive (tests use it). */
  live() {
    return this.life.reduce((n, l) => n + +(l > 0), 0);
  }

  update(dt: number) {
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const f = Math.max(0, this.life[i] / this.span[i]);
      this.vel[i * 3 + 1] -= 6 * dt; // gravity
      for (let a = 0; a < 3; a++) {
        this.pos[i * 3 + a] += this.vel[i * 3 + a] * dt;
        this.col[i * 3 + a] = this.base[i * 3 + a] * f; // additive: fading to black is fading out
      }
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
