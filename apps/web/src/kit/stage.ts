import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

export interface Stage {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  /** Run `fn` every frame with the seconds since the last frame and since the start. */
  onFrame(fn: (dt: number, t: number) => void): void;
  /** Switch between the sun and the moon (one light, so no shader rebuild). */
  night(on: boolean): void;
  dispose(): void;
}

// sky = [top, horizon]: the fog is the horizon colour, so the ground melts into the sky instead of ending in a line
const DAY = { sky: [0x4fb0ff, 0xffd3ec], sun: 0xfff0e0, sunI: 1.15, hemiI: 0.3, ground: 0xfff3dc, bloom: 0.08, env: 0.3 };
const NIGHT = { sky: [0x160f4a, 0x7a4fb0], sun: 0xb4b8ff, sunI: 0.9, hemiI: 0.35, ground: 0x5a5a98, bloom: 0.45, env: 0.25 };

/** A tall 2-pixel gradient used as the sky. */
const gradient = (top: number, bottom: number) => {
  const c = document.createElement("canvas");
  c.width = 2;
  c.height = 256;
  const g = c.getContext("2d")!.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, `#${top.toString(16).padStart(6, "0")}`);
  g.addColorStop(0.55, `#${bottom.toString(16).padStart(6, "0")}`);
  c.getContext("2d")!.fillStyle = g;
  c.getContext("2d")!.fillRect(0, 0, 2, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

/**
 * A lit stage for kit pieces and for any game's prototype: neutral tone mapping, image-based light, one
 * soft-shadow sun that doubles as the moon, a pastel ground, and a little bloom. Sized by `root`.
 */
export function stage(root: HTMLElement, o: { night?: boolean } = {}): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  // Khronos neutral, not ACES: ACES greys out saturated candy colours
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  root.append(renderer.domElement);
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  const hemi = new THREE.HemisphereLight(0xffffff, 0xffd9ec);
  const sun = new THREE.DirectionalLight();
  sun.position.set(-8, 14, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 60 });
  const groundMat = new THREE.MeshStandardMaterial({ roughness: 1 });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 48), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(hemi, sun, ground);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 300);
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.2, 0.5, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const night = (on: boolean) => {
    const p = on ? NIGHT : DAY;
    (scene.background as THREE.Texture | null)?.dispose();
    scene.background = gradient(p.sky[0], p.sky[1]);
    scene.fog = new THREE.Fog(p.sky[1], 35, 100);
    sun.color.set(p.sun);
    sun.intensity = p.sunI;
    hemi.intensity = p.hemiI;
    groundMat.color.set(p.ground);
    bloom.strength = p.bloom;
    scene.environmentIntensity = p.env;
  };
  night(!!o.night);

  const resize = () => {
    const w = root.clientWidth || 1;
    const h = root.clientHeight || 1;
    renderer.setSize(w, h);
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(root);
  resize();

  const frames: ((dt: number, t: number) => void)[] = [];
  const clock = new THREE.Clock();
  let raf = 0;
  const tick = () => {
    const dt = Math.min(clock.getDelta(), 0.1);
    for (const f of frames) f(dt, clock.elapsedTime);
    composer.render();
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  return {
    scene,
    camera,
    renderer,
    onFrame: (fn) => void frames.push(fn),
    night,
    dispose() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      scene.traverse((m) => {
        if (m instanceof THREE.Mesh) m.geometry.dispose();
      });
      groundMat.dispose();
      envTex.dispose();
      pmrem.dispose();
      composer.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
