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

const DAY = { sky: 0xa9d8f0, fog: 0xa9d8f0, sun: 0xfff0d6, sunI: 1.5, hemiI: 0.25, ground: 0xf1e7d2, bloom: 0.08 };
const NIGHT = { sky: 0x1a2040, fog: 0x1a2040, sun: 0x9fb4ff, sunI: 0.9, hemiI: 0.35, ground: 0x4a5a78, bloom: 0.45 };

/**
 * A lit stage for kit pieces and for any game's prototype: ACES tone mapping, image-based light, one
 * soft-shadow sun that doubles as the moon, a pastel ground, and a little bloom. Sized by `root`.
 */
export function stage(root: HTMLElement, o: { night?: boolean } = {}): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  root.append(renderer.domElement);
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  const hemi = new THREE.HemisphereLight(0xffffff, 0xcfe8c8);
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
    scene.background = new THREE.Color(p.sky);
    scene.fog = new THREE.Fog(p.fog, 40, 110);
    sun.color.set(p.sun);
    sun.intensity = p.sunI;
    hemi.intensity = p.hemiI;
    groundMat.color.set(p.ground);
    bloom.strength = p.bloom;
    scene.environmentIntensity = on ? 0.25 : 0.35;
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
