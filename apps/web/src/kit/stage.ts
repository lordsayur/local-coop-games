import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import { quality } from "./index";

export interface Stage {
  scene: THREE.Scene;
  /** The camera of the first (or only) view. */
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  /** The floor plane at y = 0 (a game may move it, e.g. down under a raised diorama base). */
  ground: THREE.Mesh;
  /** Run `fn` every frame with the seconds since the last frame and since the start. */
  onFrame(fn: (dt: number, t: number) => void): void;
  /**
   * Set the time of day, 0-24 (sunrise 6, sunset 18). The sun moves along its arc, so shadows grow as it
   * sinks and its light reddens; the full moon rises opposite it after dusk. Call it every frame for smooth motion.
   */
  hour(h: number): void;
  /** How dark it is, 0 (day) to 1 (full night): for a game's lamps and fireflies. */
  dark(): number;
  /** Jump straight to midday (false) or late night (true). */
  night(on: boolean): void;
  /**
   * Split the screen into n views side by side (1 = the whole screen, the default), each with its own camera, and
   * return the cameras left to right (the first is `camera`; a new one starts where it is). One scene and one sun
   * shadow for all; each view pays for its own post-processing. Call it again any time to change n.
   */
  views(n: number): THREE.PerspectiveCamera[];
  /** How far from the centre (m) the sun and moon still cast shadows: 20 by default. A bigger field needs more, or its corners have none. */
  shadowReach(m: number): void;
  dispose(): void;
}

const TILT = (65 * Math.PI) / 180; // the sun's highest elevation, at noon
const RAD = Math.PI / 180;
// How much of each colour survives the trip through the air at a given elevation (degrees), normalised to white
// at the zenith: Kasten-Young air mass, a per-channel extinction (blue scatters most). The sun goes white -> gold ->
// orange -> red as it sinks, with no keyframes; the full moon gets the same treatment as it rises.
const TAU = [0.06, 0.14, 0.32];
const through = (eDeg: number, out: THREE.Color) => {
  const e = Math.max(eDeg, 0);
  const m = 1 / (Math.sin(e * RAD) + 0.50572 * Math.pow(e + 6.07995, -1.6364));
  return out.setRGB(Math.exp(-TAU[0] * (m - 1)), Math.exp(-TAU[1] * (m - 1)), Math.exp(-TAU[2] * (m - 1)), THREE.LinearSRGBColorSpace);
};

const nightVert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position.z = gl_Position.w;
}`;
// Added over the physical sky (which goes black the moment the sun sets): the afterglow of twilight (deep blue
// overhead, a warm band where the sun went down), the moonlit blue of a clear night, stars, and the full moon. Linear.
const nightFrag = /* glsl */ `
uniform vec3 moonDir, moonCol, sunDir;
uniform float night, twi;
varying vec3 vDir;
float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  float lit = 0.55 + 0.45 * smoothstep(0.0, 0.6, moonDir.y); // a high moon lights the sky more
  vec3 c = mix(vec3(0.030, 0.060, 0.120), vec3(0.008, 0.022, 0.060), pow(max(h, 0.0), 0.5)) * lit * night;
  vec3 t = mix(vec3(0.060, 0.080, 0.150), vec3(0.020, 0.035, 0.100), pow(max(h, 0.0), 0.5));
  float s = max(dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), normalize(vec3(sunDir.x, 0.0, sunDir.z) + 1e-5)), 0.0);
  t += vec3(0.28, 0.11, 0.05) * pow(s, 3.0) * exp(-max(h, 0.0) * 7.0);
  c += t * twi;
  c *= h < 0.0 ? 0.6 : 1.0;
  float m = dot(d, moonDir);
  float up = smoothstep(-0.02, 0.02, moonDir.y);
  c += moonCol * (smoothstep(0.99955, 0.9997, m) * 6.0 + pow(max(m, 0.0), 60.0) * 0.08) * up;
  vec3 g = floor(d * 300.0);
  c += vec3(step(0.9978, hash(g)) * smoothstep(0.0, 0.25, h) * (0.5 + 0.5 * hash(g + 1.0))) * night * 0.8;
  gl_FragColor = vec4(c, 1.0);
}`;
// Night vision (the Purkinje shift): in moonlight the eye loses colour and sees blue. Linear, before tone mapping.
// Each view's ShaderPass gets its own copy of these uniforms.
const SCOTOPIC = {
  uniforms: { tDiffuse: { value: null }, night: { value: 0 } },
  vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: `uniform sampler2D tDiffuse; uniform float night; varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
        float k = night * (1.0 - smoothstep(0.15, 1.2, l)); // bright lamps keep their colour
        gl_FragColor = vec4(mix(c.rgb, l * vec3(0.7, 0.85, 1.15), k * 0.45), c.a); // a shift, not grey: grass stays green
      }`,
};

/**
 * A lit stage for kit pieces and for any game's prototype, lit like the real sky. A physical (Preetham) sky with
 * drifting clouds, plus a moonlit night layer, is drawn behind everything and re-rendered into the environment
 * light every few frames, so the ambient light follows the sun continuously. The sun crosses the sky on a real arc
 * and the full moon rises opposite it; one soft-shadow light follows whichever is up (they swap where both are dim
 * at the horizon), its colour and strength from the air it passes through. Exposure adapts to the dark like an eye.
 */
/**
 * The hour at `u` (0-1) of a round, for every game: day from `start` until 60% of it, then the sun goes down, full
 * night from about 75% on, so the last part is played by moon and lamps. The sun sets (18:00) at 66%.
 */
export const roundHour = (u: number, start: number) => (u < 0.6 ? start + ((17 - start) * u) / 0.6 : u < 0.75 ? 17 + ((u - 0.6) / 0.15) * 2.4 : 19.4 + ((u - 0.75) / 0.25) * 2.6);

export function stage(root: HTMLElement, o: { night?: boolean; hour?: number } = {}): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false; // drawn once a frame (below), not again for AO's pass or a second view
  renderer.toneMapping = THREE.NeutralToneMapping; // keeps base colours saturated (ACES washes them out)
  renderer.toneMappingExposure = 1.0;
  root.append(renderer.domElement);
  const scene = new THREE.Scene();

  // the physical sky and the night layer, drawn behind everything; copies of both light the environment
  const sky = new Sky();
  sky.scale.setScalar(300);
  const su = sky.material.uniforms;
  Object.assign(su.turbidity, { value: 2.6 });
  Object.assign(su.rayleigh, { value: 2.4 });
  Object.assign(su.mieCoefficient, { value: 0.004 });
  Object.assign(su.mieDirectionalG, { value: 0.86 });
  if (su.cloudCoverage) su.cloudCoverage.value = 0.3;
  const nu = {
    moonDir: { value: new THREE.Vector3() }, moonCol: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3() },
    night: { value: 0 }, twi: { value: 0 },
  };
  const nightMat = new THREE.ShaderMaterial({
    uniforms: nu, vertexShader: nightVert, fragmentShader: nightFrag, side: THREE.BackSide,
    depthWrite: false, transparent: true, blending: THREE.AdditiveBlending, fog: false,
  });
  const nightGeo = new THREE.SphereGeometry(1, 32, 16);
  const nightSky = new THREE.Mesh(nightGeo, nightMat);
  nightSky.scale.setScalar(280);
  // drawn last at the far plane: only the pixels nothing else covers pay for the sky shader
  for (const m of [sky, nightSky]) (m.frustumCulled = false), (m.renderOrder = 1000);
  scene.add(sky, nightSky);
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(sky.geometry, sky.material);
  envSky.scale.setScalar(50);
  const envNight = new THREE.Mesh(nightGeo, nightMat);
  envNight.scale.setScalar(45);
  envScene.add(envSky, envNight);
  // The environment light: the sky (the costly part) is captured into one of two small cubes every bakeEvery
  // seconds; every frame (every few in lite) a cheap pass blends the older capture into the newer one, and that
  // blend is what lights the scene. So the light glides from capture to capture instead of stepping.
  const caps = [0, 1].map(() => new THREE.WebGLCubeRenderTarget(32, { type: THREE.HalfFloatType }));
  const skyCam = new THREE.CubeCamera(0.1, 100, caps[1]);
  const blendMat = new THREE.ShaderMaterial({
    uniforms: { a: { value: caps[0].texture }, b: { value: caps[1].texture }, f: { value: 1 } },
    vertexShader: nightVert,
    fragmentShader: "uniform samplerCube a, b; uniform float f; varying vec3 vDir;\n" +
      "void main() { gl_FragColor = vec4(mix(textureCube(a, vDir).rgb, textureCube(b, vDir).rgb, f), 1.0); }",
    side: THREE.BackSide, depthWrite: false, depthTest: false,
  });
  const blendScene = new THREE.Scene();
  blendScene.add(new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), blendMat));
  const cube = new THREE.WebGLCubeRenderTarget(32, { type: THREE.HalfFloatType });
  const cubeCam = new THREE.CubeCamera(0.1, 100, cube);
  scene.environment = cube.texture; // re-filtered by three whenever needsPMREMUpdate is set (same buffers, no allocation)
  let bakeEvery = 0.5; // seconds between sky captures (the sun moves ~1.5 degrees a second at most)
  let bakeIn = 0;
  let blendEvery = 0; // seconds between blends (0: every frame)
  let blendIn = 0;
  let fresh = true; // a jump in time: capture into both cubes, no blend from the old light

  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  sun.shadow.radius = 3;
  Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 1, far: 100 });
  let sunFar = 40; // how far off the light stands: past everything that casts a shadow
  const shadowReach = (m: number) => {
    sunFar = m > 38 ? m + 8 : 40;
    sun.shadow.camera.far = m > 38 ? sunFar * 2 + 10 : 100;
    Object.assign(sun.shadow.camera, { left: -m, right: m, top: m, bottom: -m });
    sun.shadow.camera.updateProjectionMatrix();
    const px = isLite ? 1024 : m > 20 ? 3072 : 2048; // a wider reach gets a bigger map, so shadows stay about as sharp
    sun.shadow.mapSize.set(px, px);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  };
  const groundMat = new THREE.MeshStandardMaterial({ roughness: 1 });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(120, 48), groundMat);
  groundMat.color.set(0x55603f);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(sun, sun.target, ground);
  scene.fog = new THREE.Fog(0xffffff, 60, 220);

  // A view = a camera and its own post chain (the passes hold the camera and per-view targets), drawn into its
  // slice of the canvas. One view fills the screen; split screen is several side by side.
  interface View {
    cam: THREE.PerspectiveCamera;
    composer: EffectComposer;
    ao: GTAOPass;
    bloom: UnrealBloomPass;
    scotopic: ShaderPass;
    x: number; // left edge and width, CSS px
    w: number;
  }
  let isLite = false;
  const view = (cam: THREE.PerspectiveCamera): View => {
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, cam));
    const ao = new GTAOPass(scene, cam, 256, 256);
    ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1, scale: 1 });
    ao.blendIntensity = 0.85;
    composer.addPass(ao);
    const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.2, 0.5, 0.9);
    composer.addPass(bloom);
    const scotopic = new ShaderPass(SCOTOPIC);
    composer.addPass(scotopic);
    composer.addPass(new OutputPass());
    ao.enabled = bloom.enabled = !isLite;
    return { cam, composer, ao, bloom, scotopic, x: 0, w: 1 };
  };
  const drop = (v: View) => {
    for (const p of v.composer.passes) p.dispose();
    v.composer.dispose();
  };
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
  const list = [view(camera)];

  const sunDir = new THREE.Vector3();
  const moonDir = nu.moonDir.value;
  const tSun = new THREE.Color();
  const tMoon = new THREE.Color();
  const dayFog = new THREE.Color(0.55, 0.66, 0.78);
  const nightFog = new THREE.Color(0.02, 0.045, 0.1);
  const MOONLIGHT = new THREE.Color(0.55, 0.7, 1.0);
  let darkness = 0;
  let lastE = 90;
  const hour = (h: number) => {
    const phi = ((h - 6) / 12) * Math.PI; // 0 at sunrise (east, +x), PI at sunset (west)
    sunDir.set(Math.cos(phi), Math.sin(phi) * Math.sin(TILT), Math.sin(phi) * Math.cos(TILT)).normalize();
    moonDir.copy(sunDir).negate(); // a full moon sits opposite the sun: it rises as the sun sets
    const e = Math.asin(sunDir.y) / RAD;
    su.sunPosition.value.copy(sunDir);
    const sunUp = THREE.MathUtils.smoothstep(e, -1.5, 1.5); // the disc slips behind the horizon
    const moonUp = THREE.MathUtils.smoothstep(-e, -1.5, 1.5);
    through(e, tSun);
    through(-e, tMoon);
    const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    if (e > -1.5) {
      sun.position.copy(sunDir);
      sun.intensity = 3.2 * sunUp * (0.25 + 0.75 * lum(tSun));
      sun.color.copy(tSun).multiplyScalar(1 / Math.max(tSun.r, 1e-4));
    } else {
      sun.position.copy(moonDir);
      sun.intensity = 0.5 * moonUp * (0.25 + 0.75 * lum(tMoon));
      sun.color.copy(MOONLIGHT).multiply(tMoon).multiplyScalar(1 / Math.max(MOONLIGHT.b * tMoon.b, MOONLIGHT.r * tMoon.r, 1e-4));
    }
    sun.position.multiplyScalar(sunFar);
    nu.moonCol.value.copy(MOONLIGHT).multiply(tMoon).multiplyScalar(1.4);
    darkness = 1 - THREE.MathUtils.smoothstep(e, -8, 10);
    nu.night.value = THREE.MathUtils.smoothstep(-e, 2, 12);
    nu.twi.value = (1 - THREE.MathUtils.smoothstep(e, -1, 4)) * THREE.MathUtils.smoothstep(e, -16, -5); // civil and nautical twilight
    nu.sunDir.value.copy(sunDir);
    (scene.fog as THREE.Fog).color.copy(nightFog).lerp(dayFog.clone().multiply(tSun), 1 - darkness);
    // the eye adapts (partly) to the light falling on the ground: a low sun grazes flat ground, so it opens up
    const fall = sun.intensity * Math.max(sun.position.y / sunFar, 0) + 0.35;
    renderer.toneMappingExposure = THREE.MathUtils.clamp(Math.sqrt(3.2 / fall), 1, 3.2);
    scene.environmentIntensity = 0.16 + 0.84 * darkness; // twilight: the sky, not the sun, lights the ground
    if (Math.abs(e - lastE) > 2) (bakeIn = 0), (fresh = true); // a jump in time (not the steady arc): refresh the light at once
    lastE = e;
  };
  const night = (on: boolean) => hour(on ? 23 : 12);
  if (o.hour !== undefined) hour(o.hour);
  else night(!!o.night);

  const resize = () => {
    const w = root.clientWidth || 1;
    const h = root.clientHeight || 1;
    renderer.setSize(w, h); // also puts the viewport back to the whole canvas
    const pr = renderer.getPixelRatio();
    list.forEach((v, i) => {
      v.x = Math.round((w * i) / list.length);
      v.w = Math.round((w * (i + 1)) / list.length) - v.x;
      v.composer.setSize(v.w, h);
      v.ao.setSize((v.w * pr) / 2, (h * pr) / 2); // AO is soft: half resolution is enough and halves its cost
      v.cam.aspect = v.w / h;
      v.cam.updateProjectionMatrix();
    });
  };
  const observer = new ResizeObserver(resize);
  observer.observe(root);
  resize();

  const frames: ((dt: number, t: number) => void)[] = [];
  const clock = new THREE.Clock();
  let raf = 0;
  // adaptive quality: from 1 s to 3 s in, look at the median frame time (load hitches are outliers). Over 1/30 s,
  // go lite for good: no AO or bloom, no sheen on new materials, a smaller shadow map, fewer environment bakes. Lit the same, just cheaper.
  const times: number[] = [];
  const qs = new URLSearchParams(location.search);
  let probing = !qs.has("lite") && !qs.has("full"); // ?lite (e2e on software GL) skips the probe: lite from frame 0; ?full (previews, which step a fake clock) never goes lite
  const lite = () => {
    quality.lite = isLite = true;
    for (const v of list) v.ao.enabled = v.bloom.enabled = false;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
    bakeEvery = 1.2;
    blendEvery = 0.4;
    // Materials already built keep their sheen: turning it off changes their shaders, and recompiling every one at
    // once froze a slow machine for seconds (it is the slow machines that come here). New ones skip it (`clay()`).
  };
  if (!probing) lite();
  let last = 0;
  const tick = (now = performance.now()) => {
    // no frames nobody sees (hidden tab) and, in lite, at most ~30/s: dt accumulates, so game time stays real
    if (document.hidden || (quality.lite && now - last < 30)) return void (raf = requestAnimationFrame(tick));
    last = now;
    const raw = clock.getDelta();
    const dt = Math.min(raw, 0.25); // games step their physics finely: up to 4 fps the game keeps real time
    if (probing && clock.elapsedTime > 1) {
      times.push(raw);
      if (clock.elapsedTime > 3) {
        probing = false;
        if (times.sort((x, y) => x - y)[times.length >> 1] > 1 / 30) lite();
      }
    }
    for (const f of frames) f(dt, clock.elapsedTime);
    if (su.time) su.time.value = clock.elapsedTime;
    if ((bakeIn -= dt) <= 0) {
      su.showSunDisc.value = 0; // the disc is a point light already: in the environment it only blows out speculars
      caps.reverse(); // the newer capture becomes the older one
      for (const t of fresh ? caps : [caps[1]]) (skyCam.renderTarget = t), skyCam.update(renderer, envScene);
      su.showSunDisc.value = 1;
      blendMat.uniforms.a.value = caps[0].texture;
      blendMat.uniforms.b.value = caps[1].texture;
      bakeIn = bakeEvery;
      fresh = false;
      blendIn = 0;
    }
    if ((blendIn -= dt) <= 0) {
      blendMat.uniforms.f.value = Math.min(1, 1 - bakeIn / bakeEvery);
      cubeCam.update(renderer, blendScene);
      cube.texture.needsPMREMUpdate = true;
      blendIn = blendEvery;
    }
    // The sun's shadow does not depend on the view: the first scene render draws it, the rest reuse it. (The sky
    // captures above have no light, so they leave the flag alone.)
    renderer.shadowMap.needsUpdate = true;
    const h = root.clientHeight || 1;
    for (const v of list) {
      sky.position.copy(v.cam.position); // the sky domes stay centred on whoever looks at them
      nightSky.position.copy(v.cam.position);
      v.scotopic.uniforms.night.value = nu.night.value; // the physical sky is bright; the night layer is not
      v.bloom.strength = 0.05 + 0.45 * darkness;
      if (list.length > 1) renderer.setViewport(v.x, 0, v.w, h), renderer.setScissor(v.x, 0, v.w, h);
      v.composer.render();
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  return {
    scene,
    camera,
    renderer,
    ground,
    onFrame: (fn) => void frames.push(fn),
    hour,
    dark: () => darkness,
    night,
    shadowReach,
    views(n) {
      n = Math.max(1, Math.round(n));
      while (list.length < n) {
        const cam = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
        cam.position.copy(camera.position);
        cam.quaternion.copy(camera.quaternion);
        list.push(view(cam));
      }
      while (list.length > n) drop(list.pop()!);
      renderer.setScissorTest(list.length > 1); // without it each view's last pass clears the whole canvas
      resize();
      return list.map((v) => v.cam);
    },
    dispose() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      scene.traverse((m) => {
        if (m instanceof THREE.Mesh) m.geometry.dispose();
      });
      groundMat.dispose();
      sky.material.dispose();
      nightMat.dispose();
      cube.dispose();
      for (const t of caps) t.dispose();
      blendMat.dispose();
      for (const v of list) drop(v);
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
