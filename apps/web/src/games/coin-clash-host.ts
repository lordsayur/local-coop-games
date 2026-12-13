import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import type { InputState } from "../controls";
import type { Player, Room } from "../net";
import { theme } from "../theme";
import { coin, decks, glow, hash, kampong, kid, type Kid, prop, river, scenery } from "./coin-clash-art";
import { BLOCKS, BRIDGE_COIN, BRIDGES, HALF_D, HALF_W, PROP_SPEC, PROPS, type PropKind, RADIUS, SLIDE, bridgeAt, coinSpots, floorAt, gapTo, hides, swing } from "./coin-clash-map";
import type { Cleanup, Finish, Options } from "./index";

const SPEED = 6;
const GRAVITY = 22;
const JUMP = 9; // peak 1.84 above the floor you jump from, about 4.9 m of air at full speed
const GROUND_COINS = 24; // worth 1 each; easy platforms hold the 5s, the hardest spots and the bridges the few 10s
const ROUND = 120; // seconds: one minute of day, one of night
const TILT = 0.7; // camera tilt from straight down, radians: enough that heights read
const PUSH = 22; // knock speed a push gives; decays at DECAY, so about 3.7 m of travel: enough to leave a platform
const DECAY = 6;
const REACH = 1.8; // a push lands on someone this close...
const CONE = 0.55; // ...and this far in front (cosine of the half angle, about 57 degrees)
const COOLDOWN = 0.8;
const PUNCH = 0.25;
const SPAWN_Z = HALF_D - 1.2;

const TEAMS = [
  { name: "Cyan", color: 0x00e5ff },
  { name: "Magenta", color: 0xff2bd6 },
];
// The page theme only tints the light; the day/night cycle does the rest.
const PALETTE = {
  dark: { sky: 0x6f93d6, hemiSky: 0xbcd0ff, hemiGround: 0x3d5a3a, hemi: 0.45, sun: 0xffe2b0, sunI: 2.1 },
  light: { sky: 0xa8d8f0, hemiSky: 0xeaf4ff, hemiGround: 0x6a8a50, hemi: 0.55, sun: 0xfff1d6, sunI: 2.3 },
};
const NIGHT_SKY = 0x0a0f2c;
const DUSK = 0xff8a4c;
const COINS: Record<number, { color: number; glow: number; size: number }> = {
  1: { color: 0xffc83a, glow: 0x5a3c00, size: 1 },
  5: { color: 0x37d98a, glow: 0x0a4a2a, size: 1.3 },
  10: { color: 0xff3b5f, glow: 0x6a0a1e, size: 1.65 },
};

interface Avatar {
  mesh: THREE.Group;
  kid: Kid;
  shadow: THREE.Mesh; // sits on whatever is below, so height reads from above
  ghosts: THREE.Mesh[]; // see-through copies drawn over everything, shown while a platform hides the player
  ix: number;
  iz: number;
  kx: number; // knock-back velocity from being pushed
  kz: number;
  vy: number;
  jump: boolean;
  wantPush: boolean;
  readyAt: number; // clock time (ms) the next push is allowed
  punch: number; // seconds left of the push animation
  squash: number; // >0 flattened (landing), <0 stretched (jump); decays to 0
  walk: number; // walk cycle phase
  air: boolean;
  trail: number;
  team: number; // 0/1 in team mode, else -1
}
interface Prop {
  kind: PropKind;
  mesh: THREE.Group;
  x: number;
  y: 0; // props stay on the ground
  z: number;
  vx: number;
  vz: number;
  r: number;
  mass: number;
  bounce: number;
  drag: number;
  goal: [number, number, number]; // chickens: where they stroll to, and until when
}

const smooth = THREE.MathUtils.smoothstep;
const lerp = THREE.MathUtils.lerp;

/**
 * The arena. With no `finish` it is the lobby: free roaming, positions kept across a host
 * reload, always daytime. With `finish` it is a round: everyone restarts at the spawn, the coins
 * are scattered, the clock runs 2 minutes from day to night, and `finish` is called once, when the
 * last coin is taken or time is up. `opts.mode` is "teams" or "ffa".
 */
export function arena(root: HTMLElement, room: Room, finish: Finish | undefined, opts: Options): Cleanup {
  const teamMode = opts.mode === "teams";
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  root.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color();
  scene.fog = new THREE.Fog(0, 55, 120);
  // image-based light: soft fill and reflections (the coins, the water, the mosque dome)
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  const hemi = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight(); // the sun by day, the moon by night: one light, so no shader rebuild at dusk
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -28, right: 28, top: 28, bottom: -28, near: 1, far: 160 });
  scene.add(hemi, sun);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 300);
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.3, 0.5, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // the set
  const set = kampong();
  scene.add(set.group, scenery(), river());
  const deckList = decks();
  scene.add(...deckList);
  const lamps = set.lamps.map((p) => {
    const light = new THREE.PointLight(0xffb866, 0, 16, 2);
    light.position.copy(p);
    scene.add(light);
    return { light, v: 1, target: 1, next: 0 };
  });
  // fireflies: little random lights that come out at night
  const FLIES = 40;
  const flyMat = new THREE.MeshBasicMaterial({ color: 0xd8ff7a, transparent: true, opacity: 0, depthWrite: false });
  const flies = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.06, 0), flyMat, FLIES);
  flies.frustumCulled = false;
  scene.add(flies);

  // --- particles: one instanced mesh of little tetrahedra, plus expanding rings ---
  const NP = 400;
  const bits = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(1), new THREE.MeshBasicMaterial(), NP);
  bits.frustumCulled = false;
  bits.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  bits.setColorAt(0, new THREE.Color(1, 1, 1)); // creates the colour buffer
  scene.add(bits);
  const parts = Array.from({ length: NP }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 0.1, g: 0, fy: 0 }));
  let cursor = 0;
  const tint = new THREE.Color();
  const burst = (x: number, y: number, z: number, n: number, color: number | THREE.Color, o: { speed?: number; up?: number; size?: number; life?: number; g?: number; ring?: boolean } = {}) => {
    for (let i = 0; i < n; i++) {
      const p = parts[cursor];
      const k = cursor;
      cursor = (cursor + 1) % NP;
      const a = o.ring ? (i / n) * Math.PI * 2 : Math.random() * Math.PI * 2;
      const s = (o.speed ?? 3) * (0.6 + Math.random() * 0.4);
      Object.assign(p, { x, y, z, vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: (o.up ?? 3) * (0.5 + Math.random() * 0.5), max: (o.life ?? 0.6) * (0.7 + Math.random() * 0.3), size: o.size ?? 0.12, g: o.g ?? 12, fy: floorAt(x, z, y, -1) + 0.02 });
      p.life = p.max;
      bits.setColorAt(k, tint.set(color));
    }
    bits.instanceColor!.needsUpdate = true;
  };
  const rings: { m: THREE.Mesh; age: number; max: number; r: number }[] = [];
  const ring = (x: number, y: number, z: number, color: number, r: number) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 24), new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y + 0.08, z);
    scene.add(m);
    rings.push({ m, age: 0, max: 0.4, r });
  };
  const dust = new THREE.Color();
  let dayF = 1; // 1 by day, 0 at night: dust must not glow in the dark
  const puff = (x: number, y: number, z: number, n: number, speed: number) => burst(x, y + 0.05, z, n, dust.setHex(0xe4dcc8).multiplyScalar(0.3 + 0.7 * dayF), { speed, up: speed * 0.5, size: 0.14, life: 0.55, g: 6, ring: true });
  let shake = 0;
  /** Floating "+5" over a point of the field. */
  const pop = (x: number, y: number, z: number, text: string, color: string) => {
    const v = new THREE.Vector3(x, y, z).project(camera);
    const el = document.createElement("b");
    el.className = "pop";
    el.textContent = text;
    el.style.cssText = `left:${(v.x * 0.5 + 0.5) * root.clientWidth}px;top:${(-v.y * 0.5 + 0.5) * root.clientHeight}px;color:${color}`;
    el.addEventListener("animationend", () => el.remove());
    root.append(el);
  };

  // --- day and night ---
  const sky = new THREE.Color();
  const tmp = new THREE.Color();
  let dialSun = 0; // the sun's angle on its arc, for the clock
  let nightF = 0;
  let tt = 0; // round time, 0..1
  /** t = 0 early afternoon, 0.5 sunset, 1 deep night with the full moon high. Sun and moon are opposite each other. */
  const lighting = (t: number) => {
    const P = PALETTE[theme()];
    const th = Math.PI * (0.35 + 1.3 * t);
    dialSun = th;
    const sS = Math.sin(th);
    const day = smooth(sS, -0.12, 0.4);
    dayF = day;
    nightF = 1 - day;
    const dusk = Math.max(0, 1 - Math.abs(sS) / 0.35);
    sky.setHex(NIGHT_SKY).lerp(tmp.setHex(P.sky), day).lerp(tmp.setHex(DUSK), dusk * 0.55);
    (scene.background as THREE.Color).copy(sky);
    (scene.fog as THREE.Fog).color.copy(sky);
    hemi.color.setHex(0x5a6cb8).lerp(tmp.setHex(P.hemiSky), day);
    hemi.groundColor.setHex(0x1c2a3a).lerp(tmp.setHex(P.hemiGround), day);
    hemi.intensity = lerp(0.35, P.hemi, day);
    scene.environmentIntensity = lerp(0.1, 0.3, day);
    const up = sS >= 0; // above the horizon: the sun lights the field, else the moon
    const a = up ? th : th + Math.PI;
    sun.position.set(Math.cos(a) * 50, 50 * (0.15 + 0.85 * Math.abs(sS)), 18);
    if (up) sun.color.setHex(0xff7a3a).lerp(tmp.setHex(P.sun), smooth(sS, 0, 0.55));
    else sun.color.setHex(0x9db4ff);
    sun.intensity = up ? P.sunI * smooth(sS, 0, 0.3) : 1.1 * smooth(-sS, 0, 0.3);
    glow.emissiveIntensity = 0.4 + 2.6 * nightF;
    bloom.strength = 0.1 + 0.55 * nightF;
    renderer.toneMappingExposure = lerp(1.25, 0.85, day);
  };
  lighting(0);
  const paint = () => lighting(tt);
  addEventListener("themechange", paint);

  // --- loose props ---
  const props: Prop[] = PROPS.map((p, i) => {
    const mesh = prop(p.kind);
    mesh.position.set(p.x, 0, p.z);
    mesh.rotation.y = hash(i + 70) * 6;
    scene.add(mesh);
    return { kind: p.kind, mesh, x: p.x, y: 0 as const, z: p.z, vx: 0, vz: 0, ...PROP_SPEC[p.kind], goal: [p.x, p.z, 0] };
  });

  // Lobby positions survive a host reload (room.state); anyone not back yet keeps their saved spot.
  type Saved = Record<string, [number, number]>;
  const saved: Saved = finish ? {} : ((room.state as { pos?: Saved } | undefined)?.pos ?? {});
  const avatars = new Map<string, Avatar>();
  const add = (p: Player) => {
    if (avatars.has(p.id) || (finish && !p.inRound)) return; // late joiners wait for the next round
    const n = avatars.size; // the n-th avatar: decides team and spawn slot
    const team = teamMode ? n % 2 : -1;
    const k = kid(p.color, n, team >= 0 ? TEAMS[team].color : 0xe8b923);
    const g = k.root;
    // the see-through copies: same shapes in the player's colour, no depth test, so they show through a platform.
    // Each sits beside its original, so it follows the walking arms and legs.
    const ghostMat = new THREE.MeshBasicMaterial({ color: p.color, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false });
    const ghosts: THREE.Mesh[] = [];
    g.traverse((c) => {
      if (!(c instanceof THREE.Mesh) || ghosts.includes(c)) return;
      const gm = new THREE.Mesh(c.geometry, ghostMat);
      gm.position.copy(c.position);
      gm.rotation.copy(c.rotation);
      gm.scale.copy(c.scale);
      gm.renderOrder = 999;
      gm.visible = false;
      ghosts.push(gm);
      c.parent!.add(gm);
    });
    const was = saved[p.id];
    if (Array.isArray(was) && was.every(Number.isFinite)) g.position.set(was[0], 0, was[1]);
    else if (team >= 0) g.position.set((team ? 1 : -1) * (16 - 3 * (Math.floor(n / 2) % 4)), 0, SPAWN_Z); // teams start on their own half, front row
    else g.position.set(-16 + 4.5 * (n % 8), 0, SPAWN_Z);
    g.rotation.y = Math.PI; // facing the house
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(RADIUS, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    scene.add(g, shadow);
    if (team >= 0) {
      // a ring on the floor in the team colour: readable from far away
      const r = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.85, 20), new THREE.MeshBasicMaterial({ color: TEAMS[team].color, side: THREE.DoubleSide }));
      r.position.z = 0.01;
      shadow.add(r); // follows the shadow, which follows the floor under the player
    }
    avatars.set(p.id, { mesh: g, kid: k, shadow, ghosts, ix: 0, iz: 0, kx: 0, kz: 0, vy: 0, jump: false, wantPush: false, readyAt: 0, punch: 0, squash: 0, walk: 0, air: false, trail: 0, team });
  };
  for (const p of room.players.values()) add(p);
  room.onJoin = add;

  let over = false;
  room.onInput = (p, d) => {
    const a = avatars.get(p.id);
    const s = d as InputState | null;
    if (a && s?.jump === true) a.jump = true; // latched: press and release can arrive within one frame
    if (a && s?.push === true) a.wantPush = true;
    const stick = s?.move; // null = phone dropped: stand still
    const v = (typeof stick === "object" ? stick : { x: 0, y: 0 }) as { x?: number; y?: number };
    if (!a || typeof v.x !== "number" || typeof v.y !== "number") return;
    const len = Math.hypot(v.x, v.y);
    const k = over ? 0 : len > 1 ? 1 / len : 1; // clamp untrusted input to unit length
    a.ix = v.x * k;
    a.iz = v.y * k;
  };

  // --- round only: coins, score, clock, HUD ---
  const coins: { holder: THREE.Group; x: number; z: number; y: number; v: number }[] = []; // y = the floor it sits above
  const score = new Map<string, number>();
  const teamScore = [0, 0];
  const hud = document.createElement("div");
  hud.className = "hud";
  const clock = document.createElement("div");
  clock.className = "clock";
  clock.innerHTML = '<div class="sky"><i class="sun"></i><i class="moon"></i></div><b>2:00</b>';
  const [sunEl, moonEl] = [clock.querySelector<HTMLElement>(".sun")!, clock.querySelector<HTMLElement>(".moon")!];
  const clockText = clock.querySelector("b")!;
  const drawHud = () => {
    const row = (color: string, label: string, n: number, cls = "") => {
      const r = document.createElement("div");
      r.className = cls;
      const dot = document.createElement("i");
      dot.style.background = color;
      const name = document.createElement("span");
      name.textContent = label; // phone names are untrusted: textContent only
      const b = document.createElement("b");
      b.textContent = String(n);
      r.append(dot, name, b);
      return r;
    };
    const player = (id: string) => row(room.players.get(id)?.color ?? "#888", room.players.get(id)?.name ?? "?", score.get(id) ?? 0);
    const rows: HTMLElement[] = [];
    if (teamMode)
      TEAMS.forEach((t, i) => {
        rows.push(row(`#${t.color.toString(16).padStart(6, "0")}`, `Team ${t.name}`, teamScore[i], "team"));
        for (const [id, a] of avatars) if (a.team === i) rows.push(player(id));
      });
    else for (const id of avatars.keys()) rows.push(player(id));
    const left = document.createElement("small");
    left.textContent = `Coins left: ${coins.length}`;
    hud.replaceChildren(...rows, left);
  };
  let t0 = performance.now();
  if (finish) {
    const clear = (x: number, z: number, m: number) =>
      BLOCKS.every((o) => gapTo(o, x, z) > m) && BRIDGES.every((b) => Math.abs(x - b.x) > b.len / 2 + m || Math.abs(z - b.z) > b.w / 2 + m) && props.every((p) => Math.hypot(p.x - x, p.z - z) > p.r + m);
    const coinMats = Object.fromEntries(Object.entries(COINS).map(([v, c]) => [v, new THREE.MeshStandardMaterial({ color: c.color, emissive: c.glow, metalness: 0.75, roughness: 0.28, flatShading: true })]));
    const place = (x: number, z: number, y: number, v: number) => {
      const s = COINS[v].size;
      const holder = new THREE.Group();
      // the coin stands upright, centred on the holder: it spins about its own vertical axis, nothing else
      const c = coin(coinMats[v]);
      c.scale.setScalar(s);
      holder.add(c);
      holder.position.set(x, y + 0.3 + 0.4 * s, z);
      holder.rotation.y = hash(x * 13 + z) * 6;
      scene.add(holder);
      coins.push({ holder, x, z, y, v });
    };
    for (const o of BLOCKS) for (const [x, z] of coinSpots(o)) place(x, z, o.h, o.v);
    for (const b of BRIDGES) place(b.x, b.z, b.h, BRIDGE_COIN);
    // the rest, worth 1, on the ground: away from platforms, props, each other and the players
    for (let tries = 0, left = GROUND_COINS; left > 0 && tries < 5000; tries++) {
      const x = (Math.random() * 2 - 1) * (HALF_W - 1);
      const z = (Math.random() * 2 - 1) * (HALF_D - 1);
      const apart = (px: number, pz: number) => Math.hypot(px - x, pz - z) > 2;
      if (!clear(x, z, 0.9) || !coins.every((c) => apart(c.x, c.z)) || ![...avatars.values()].every((a) => apart(a.mesh.position.x, a.mesh.position.z))) continue;
      place(x, z, 0, 1);
      left--;
    }
    root.append(hud, clock);
    drawHud();
    t0 = performance.now(); // the clock starts when the round does
    if (import.meta.env.DEV) {
      // test hook (dev server only): lets the end-to-end check drive players
      (window as unknown as { __lcg?: object }).__lcg = {
        y: (id: string) => avatars.get(id)?.mesh.position.y,
        coins: () => coins.map((c) => ({ x: c.x, z: c.z, y: c.y, v: c.v })),
        teleport: (id: string, x: number, z: number, y = 0) => {
          const a = avatars.get(id);
          if (a) Object.assign(a, { kx: 0, kz: 0, vy: 0 }), a.mesh.position.set(x, y, z); // arrive at rest, whatever the shove in flight
        },
        pos: (id: string) => avatars.get(id)?.mesh.position.toArray(),
        input: (id: string, ix: number, iz: number) => Object.assign(avatars.get(id) ?? {}, { ix, iz }),
        hit: (id: string) => Object.assign(avatars.get(id) ?? {}, { wantPush: true }),
        warp: (sec: number) => (t0 -= sec * 1000), // fast-forward the round clock
        ghost: (id: string) => avatars.get(id)?.ghosts[0].visible,
        face: (id: string, ry: number) => avatars.get(id) && (avatars.get(id)!.mesh.rotation.y = ry),
        props: () => props.map((p) => ({ kind: p.kind, x: p.x, z: p.z })),
      };
    }
  }

  // Zoom to fit: the field's ground corners and every platform's top corners fill the stage, centred.
  const corners = [
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => new THREE.Vector3(sx * HALF_W, 0, sz * HALF_D))),
    ...BLOCKS.flatMap((o) => [-1, 1].flatMap((sx) => [-1, 1].map((sz) => new THREE.Vector3(o.x + (sx * o.w) / 2, o.h + 0.3, o.z + (sz * o.d) / 2)))),
  ];
  const aim = new THREE.Vector3(0, 0.5, 0);
  const base = new THREE.Vector3();
  const setCam = (dist: number) => {
    camera.position.set(0, aim.y + dist * Math.cos(TILT), dist * Math.sin(TILT));
    camera.lookAt(aim);
    camera.updateMatrixWorld();
  };
  const v3 = new THREE.Vector3();
  /** Screen box of the field: [min x, max x, min y, max y] in -1..1 units. */
  const extent = () => {
    const e = [1e9, -1e9, 1e9, -1e9];
    for (const c of corners) {
      v3.copy(c).project(camera);
      e[0] = Math.min(e[0], v3.x);
      e[1] = Math.max(e[1], v3.x);
      e[2] = Math.min(e[2], v3.y);
      e[3] = Math.max(e[3], v3.y);
    }
    return e;
  };
  const resize = () => {
    const w = root.clientWidth;
    const h = root.clientHeight;
    renderer.setSize(w, h);
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    let lo = 5;
    let hi = 250;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      setCam(mid);
      const e = extent();
      if ((e[1] - e[0]) / 2 < 0.97 && (e[3] - e[2]) / 2 < 0.97) hi = mid;
      else lo = mid;
    }
    setCam(hi);
    const e = extent();
    camera.projectionMatrix.elements[8] = (e[0] + e[1]) / 2; // slide the picture on screen so the field is centred
    camera.projectionMatrix.elements[9] = (e[2] + e[3]) / 2;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    base.copy(camera.position);
  };
  const observer = new ResizeObserver(resize); // the stage changes size with the lobby panel
  observer.observe(root);
  resize();

  /** Keep a circle inside the field and out of the platforms' sides (they can only be entered from above). Returns the push-out normal, if any. */
  const walls = (p: { x: number; y: number; z: number }, r = RADIUS) => {
    let nx = 0;
    let nz = 0;
    if (p.x < -HALF_W + r) (p.x = -HALF_W + r), (nx = 1);
    if (p.x > HALF_W - r) (p.x = HALF_W - r), (nx = -1);
    if (p.z < -HALF_D + r) (p.z = -HALF_D + r), (nz = 1);
    if (p.z > HALF_D - r) (p.z = HALF_D - r), (nz = -1);
    for (const o of BLOCKS) {
      if (p.y >= o.h - 0.05) continue; // above it: walking on top, not into the side
      const cx = THREE.MathUtils.clamp(p.x, o.x - o.w / 2, o.x + o.w / 2);
      const cz = THREE.MathUtils.clamp(p.z, o.z - o.d / 2, o.z + o.d / 2);
      const dx = p.x - cx;
      const dz = p.z - cz;
      const dist = Math.hypot(dx, dz);
      if (dist < r && dist > 0) {
        p.x += (dx / dist) * (r - dist);
        p.z += (dz / dist) * (r - dist);
        nx = dx / dist;
        nz = dz / dist;
      }
    }
    return nx || nz ? [nx, nz] : undefined;
  };

  /** Players are solid: walking into someone only keeps you apart, half each. Shoving is the Push button. */
  const collide = () => {
    const all = [...avatars.values()];
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++) {
        const pa = all[i].mesh.position;
        const pb = all[j].mesh.position;
        if (Math.abs(pa.y - pb.y) > 0.9) continue; // one is up on a platform or in a jump
        let dx = pb.x - pa.x;
        let dz = pb.z - pa.z;
        const d = Math.hypot(dx, dz);
        if (d >= RADIUS * 2) continue;
        if (d < 1e-4) (dx = 1), (dz = 0);
        else (dx /= d), (dz /= d);
        const half = (RADIUS * 2 - d) / 2;
        pa.x -= dx * half;
        pa.z -= dz * half;
        pb.x += dx * half;
        pb.z += dz * half;
      }
    for (const a of all) walls(a.mesh.position);
  };

  /**
   * Props: on the ground only. Players walking into them shove them (light things fly, barrels
   * barely budge and hold you back), they bounce off walls and each other, and slow down by drag.
   */
  const propStep = (h: number, now: number) => {
    for (const p of props) {
      if (p.kind === "chicken") {
        // stroll to a random spot now and then, run from anyone close
        let fx = 0;
        let fz = 0;
        for (const a of avatars.values()) {
          const dx = p.x - a.mesh.position.x;
          const dz = p.z - a.mesh.position.z;
          const d = Math.hypot(dx, dz);
          if (d < 2.6 && d > 1e-3) (fx += (dx / d) * (2.6 - d)), (fz += (dz / d) * (2.6 - d));
        }
        if (now > p.goal[2]) p.goal = [THREE.MathUtils.clamp(p.x + (Math.random() - 0.5) * 6, -HALF_W + 1, HALF_W - 1), THREE.MathUtils.clamp(p.z + (Math.random() - 0.5) * 6, -HALF_D + 1, HALF_D - 1), now + 2000 + Math.random() * 3000];
        const gx = p.goal[0] - p.x;
        const gz = p.goal[1] - p.z;
        const gd = Math.hypot(gx, gz);
        const want = fx || fz ? [fx * 2.2, fz * 2.2] : gd > 0.3 ? [(gx / gd) * 1.1, (gz / gd) * 1.1] : [0, 0];
        p.vx += (want[0] - p.vx) * Math.min(1, 6 * h);
        p.vz += (want[1] - p.vz) * Math.min(1, 6 * h);
      }
      p.x += p.vx * h;
      p.z += p.vz * h;
      const k = Math.exp(-p.drag * h);
      p.vx *= k;
      p.vz *= k;
      const n = walls(p, p.r);
      if (n) {
        const vn = p.vx * n[0] + p.vz * n[1];
        if (vn < 0) (p.vx -= (1 + p.bounce) * vn * n[0]), (p.vz -= (1 + p.bounce) * vn * n[1]);
      }
    }
    for (let i = 0; i < props.length; i++)
      for (let j = i + 1; j < props.length; j++) {
        const a = props[i];
        const b = props[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        if (d >= a.r + b.r || d < 1e-4) continue;
        const nx = dx / d;
        const nz = dz / d;
        const over = a.r + b.r - d;
        const wa = b.mass / (a.mass + b.mass);
        a.x -= nx * over * wa;
        a.z -= nz * over * wa;
        b.x += nx * over * (1 - wa);
        b.z += nz * over * (1 - wa);
        const rel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
        if (rel < 0) {
          const j2 = (-(1 + Math.min(a.bounce, b.bounce)) * rel) / (1 / a.mass + 1 / b.mass);
          a.vx -= (j2 / a.mass) * nx;
          a.vz -= (j2 / a.mass) * nz;
          b.vx += (j2 / b.mass) * nx;
          b.vz += (j2 / b.mass) * nz;
        }
      }
    for (const a of avatars.values()) {
      const pa = a.mesh.position;
      if (pa.y > 0.6) continue; // up on something: props are on the ground
      const vx = a.ix * SPEED + a.kx;
      const vz = a.iz * SPEED + a.kz;
      for (const p of props) {
        const dx = p.x - pa.x;
        const dz = p.z - pa.z;
        const d = Math.hypot(dx, dz);
        if (d >= RADIUS + p.r || d < 1e-4) continue;
        const nx = dx / d;
        const nz = dz / d;
        const over = RADIUS + p.r - d;
        const share = 1 / (1 + p.mass); // a player weighs 1: a ball gives way, a barrel mostly holds you back
        p.x += nx * over * share;
        p.z += nz * over * share;
        pa.x -= nx * over * (1 - share);
        pa.z -= nz * over * (1 - share);
        const rel = (vx - p.vx) * nx + (vz - p.vz) * nz;
        if (rel > 0) {
          const kick = (rel * (1 + p.bounce)) / (1 + p.mass);
          p.vx += nx * kick;
          p.vz += nz * kick;
        }
      }
    }
  };

  /**
   * The Push button: both hands shoved forward. It only lands on someone within reach AND in front
   * of you (you face where you last steered), at about the same height. They are thrown back hard
   * enough to leave a platform. Props in front get shoved too.
   */
  const push = (a: Avatar, now: number) => {
    a.readyAt = now + COOLDOWN * 1000;
    a.punch = PUNCH;
    const pa = a.mesh.position;
    const fx = Math.sin(a.mesh.rotation.y);
    const fz = Math.cos(a.mesh.rotation.y);
    a.kx += fx * 3; // a little lunge
    a.kz += fz * 3;
    const inFront = (x: number, z: number, y: number) => {
      const dx = x - pa.x;
      const dz = z - pa.z;
      const d = Math.hypot(dx, dz);
      return d <= REACH && d > 1e-4 && Math.abs(y - pa.y) <= 0.9 && (dx * fx + dz * fz) / d >= CONE ? [dx / d, dz / d] : undefined;
    };
    for (const b of avatars.values()) {
      const pb = b.mesh.position;
      const dir = b !== a && inFront(pb.x, pb.z, pb.y);
      if (!dir) continue;
      b.kx = dir[0] * PUSH;
      b.kz = dir[1] * PUSH;
      b.squash = 0.6;
      burst(pb.x - dir[0] * 0.3, pb.y + 0.8, pb.z - dir[1] * 0.3, 14, 0xfff2a8, { speed: 5, up: 3, size: 0.12, life: 0.4, g: 8 });
      ring(pb.x, pb.y, pb.z, 0xffffff, 1.6);
      shake = Math.max(shake, 0.6);
    }
    for (const p of props) {
      const dir = inFront(p.x, p.z, 0);
      if (!dir) continue;
      p.vx += (dir[0] * PUSH * 0.6) / p.mass ** 0.5;
      p.vz += (dir[1] * PUSH * 0.6) / p.mass ** 0.5;
      burst(p.x, 0.5, p.z, 8, 0xfff2a8, { speed: 3, up: 2, size: 0.1, life: 0.3, g: 8 });
    }
  };

  /** Everything the end of the round needs: results by score, best first. */
  const endRound = () => {
    if (!finish || over) return;
    over = true;
    for (const a of avatars.values()) a.ix = a.iz = 0;
    const n = (id: string) => score.get(id) ?? 0;
    const ids = [...avatars.keys()].sort((x, y) => n(y) - n(x));
    const pts = (id: string) => `${n(id)} pt${n(id) === 1 ? "" : "s"}`;
    if (teamMode) {
      const best = Math.max(...teamScore);
      const winners = TEAMS.filter((_, i) => teamScore[i] === best);
      const team = (id: string) => avatars.get(id)!.team;
      ids.sort((x, y) => +(teamScore[team(y)] === best) - +(teamScore[team(x)] === best) || teamScore[team(y)] - teamScore[team(x)] || n(y) - n(x));
      finish(
        ids.map((id) => ({ id, detail: `${pts(id)} · ${TEAMS[team(id)].name} ${teamScore[team(id)]}`, winner: teamScore[team(id)] === best })),
        winners.length > 1 ? "Teams tie!" : `Team ${winners[0].name} wins! ${best} to ${Math.min(...teamScore)}`,
      );
    } else {
      const best = ids.length ? n(ids[0]) : 0;
      finish(ids.map((id) => ({ id, detail: pts(id), winner: n(id) === best })));
    }
  };

  /** Arms and legs: a walk cycle, arms up in the air, both hands out for a push, a squash on landing. */
  const animate = (a: Avatar, dt: number) => {
    const k = a.kid;
    const speed = Math.min(1, Math.hypot(a.ix, a.iz));
    a.walk += dt * (4 + speed * 9) * (speed > 0.05 ? 1 : 0);
    const sw = a.air ? 0 : Math.sin(a.walk) * 0.75 * speed;
    const ease = (cur: number, to: number) => cur + (to - cur) * Math.min(1, dt * 14);
    k.legL.rotation.x = ease(k.legL.rotation.x, a.air ? -0.5 : sw);
    k.legR.rotation.x = ease(k.legR.rotation.x, a.air ? 0.3 : -sw);
    let arm = a.air ? -2.6 : -sw * 0.9;
    if (a.punch > 0) arm = -Math.PI / 2 - 0.1 * Math.sin((1 - a.punch / PUNCH) * Math.PI);
    k.armL.rotation.x = a.punch > 0 ? arm : ease(k.armL.rotation.x, a.air ? -2.6 : sw * 0.9);
    k.armR.rotation.x = a.punch > 0 ? arm : ease(k.armR.rotation.x, arm);
    k.armL.position.z = k.armR.position.z = a.punch > 0 ? 0.15 * Math.sin((1 - a.punch / PUNCH) * Math.PI) : 0;
    k.body.position.y = a.air ? 0 : Math.abs(Math.sin(a.walk)) * 0.05 * speed;
    a.squash *= Math.exp(-9 * dt);
    a.mesh.scale.set(1 + a.squash * 0.25, 1 - a.squash * 0.35, 1 + a.squash * 0.25);
  };

  let last = performance.now();
  let lastSave = last;
  const savePos = () => {
    for (const [id, a] of avatars) saved[id] = [+a.mesh.position.x.toFixed(2), +a.mesh.position.z.toFixed(2)];
    room.saveState({ pos: saved });
  };
  const dummy = new THREE.Object3D();
  const eye = new THREE.Vector3();
  const spin = new THREE.Quaternion();
  const axis = new THREE.Vector3();
  let secs = -1;
  let raf = 0;
  const tick = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    const clockT = now / 1000;
    if (finish && !over) {
      const el = Math.min(ROUND, (now - t0) / 1000);
      tt = el / ROUND;
      const left = Math.ceil(ROUND - el);
      if (left !== secs) {
        secs = left;
        clockText.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
        clock.classList.toggle("low", left <= 10);
      }
    }
    lighting(tt);
    for (const a of avatars.values()) {
      if (a.wantPush && now >= a.readyAt && !over) push(a, now);
      a.wantPush = false;
    }
    // horizontal motion in small steps: a hard shove must not carry anyone through a thin wall
    const steps = Math.ceil(dt / 0.02);
    const h = dt / steps;
    for (let s = 0; s < steps; s++) {
      for (const a of avatars.values()) {
        const p = a.mesh.position;
        p.x += (a.ix * SPEED + a.kx) * h;
        p.z += (a.iz * SPEED + a.kz) * h;
        const k = Math.exp(-DECAY * h);
        a.kx *= k;
        a.kz *= k;
        const br = bridgeAt(p.x, p.z, p.y);
        if (br) p.z += SLIDE * Math.sin(swing(br, clockT)) * h; // the deck rolls and slides you toward its low side
        walls(p);
      }
      propStep(h, now);
      collide();
    }
    for (const [id, a] of avatars) {
      const p = a.mesh.position;
      // vertical: gravity, land on the floor under us, jump only from the floor
      const floorY = floorAt(p.x, p.z, p.y, a.vy);
      if (a.jump && p.y <= floorY + 0.01 && !over) {
        a.vy = JUMP;
        a.squash = -0.5;
        puff(p.x, p.y, p.z, 6, 2);
      }
      a.jump = false; // a press only counts on the frame it lands in (no bunny-hop buffering)
      a.vy -= GRAVITY * dt;
      p.y += a.vy * dt;
      if (p.y <= floorY) {
        const impact = -a.vy;
        if (a.air && impact > 5) {
          // landing: dust, a squash, and from high up (a fall off a roof or bridge) a ring and a camera thump
          puff(p.x, floorY, p.z, Math.min(18, Math.round(impact)), 2 + impact * 0.25);
          a.squash = Math.min(1, impact / 14);
          if (impact > 10) (shake = Math.max(shake, 0.5)), ring(p.x, floorY, p.z, 0xe4dcc8, 1.3);
        }
        p.y = floorY;
        a.vy = 0;
        a.air = false;
      } else if (p.y > floorY + 0.05) a.air = true;
      if (a.air && a.vy < -9 && (a.trail -= dt) <= 0) {
        a.trail = 0.05; // falling fast: streaks left hanging in the air
        burst(p.x, p.y + 1.2, p.z, 2, 0xffffff, { speed: 0.5, up: 0, size: 0.06, life: 0.35, g: 0 });
      }
      a.shadow.position.set(p.x, floorY + 0.02, p.z);
      if (a.ix || a.iz) {
        // turn toward where you steer, quickly but not instantly
        const want = Math.atan2(a.ix, a.iz);
        const diff = Math.atan2(Math.sin(want - a.mesh.rotation.y), Math.cos(want - a.mesh.rotation.y));
        a.mesh.rotation.y += diff * Math.min(1, dt * 18);
      }
      a.punch = Math.max(0, a.punch - dt);
      animate(a, dt);
      eye.set(p.x, p.y + 0.8, p.z);
      const hidden = hides(camera.position, eye); // a platform is in the way: show the outline over it
      for (const gm of a.ghosts) gm.visible = hidden;
      if (finish && !over) {
        for (let i = coins.length - 1; i >= 0; i--) {
          const c = coins[i];
          if (Math.hypot(c.x - p.x, c.z - p.z) < RADIUS + 0.4 && Math.abs(c.y - p.y) < 0.9) {
            scene.remove(c.holder);
            coins.splice(i, 1);
            score.set(id, (score.get(id) ?? 0) + c.v);
            if (a.team >= 0) teamScore[a.team] += c.v;
            const col = COINS[c.v];
            burst(c.x, c.holder.position.y, c.z, 6 + c.v * 2, col.color, { speed: 3 + c.v * 0.2, up: 4, size: 0.1 + c.v * 0.01, life: 0.7, g: 9 });
            ring(c.x, c.holder.position.y - 0.3, c.z, col.color, 1 + c.v * 0.1);
            pop(c.x, c.holder.position.y + 0.8, c.z, `+${c.v}`, `#${col.color.toString(16).padStart(6, "0")}`);
            drawHud();
          }
        }
      }
    }
    if (finish && !over && ((coins.length === 0 && avatars.size > 0) || now - t0 >= ROUND * 1000)) endRound();
    // props follow their bodies: balls roll, barrels and boxes slide and turn a little, chickens face where they run
    for (const p of props) {
      const sp = Math.hypot(p.vx, p.vz);
      p.mesh.position.set(p.x, p.kind === "chicken" && sp > 0.3 ? Math.abs(Math.sin(now / 70)) * 0.08 : 0, p.z);
      if (p.kind === "ball" && sp > 1e-3) {
        axis.set(p.vz, 0, -p.vx).normalize();
        p.mesh.quaternion.premultiply(spin.setFromAxisAngle(axis, (sp * dt) / p.r));
      } else if (p.kind === "chicken" && sp > 0.2) p.mesh.rotation.y = Math.atan2(p.vx, p.vz);
      else if (sp > 0.5) p.mesh.rotation.y += sp * dt * 0.3;
    }
    // coins only spin on their own axis
    for (const c of coins) c.holder.rotation.y += dt * 2.5;
    deckList.forEach((d, i) => (d.rotation.x = swing(BRIDGES[i], clockT)));
    // random light: lamps flicker and sometimes drop out, fireflies blink; both only at night
    for (const l of lamps) {
      if (now > l.next) {
        l.target = Math.random() < 0.12 ? 0.15 : 0.75 + Math.random() * 0.4;
        l.next = now + 80 + Math.random() * 400;
      }
      l.v += (l.target - l.v) * 0.25;
      l.light.intensity = 26 * nightF * nightF * l.v;
    }
    flyMat.opacity = nightF * nightF;
    for (let i = 0; i < FLIES; i++) {
      const b = hash(i + 300);
      dummy.position.set((hash(i + 310) * 2 - 1) * (HALF_W + 3) + Math.sin(clockT * 0.7 + i) * 0.8, 0.6 + b * 1.8 + Math.sin(clockT * 1.1 + i * 2) * 0.3, (hash(i + 320) * 2 - 1) * (HALF_D + 2) + Math.cos(clockT * 0.5 + i) * 0.8);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(Math.max(0, Math.sin(clockT * 2.3 + i * 5)) + 0.2);
      dummy.updateMatrix();
      flies.setMatrixAt(i, dummy.matrix);
    }
    flies.instanceMatrix.needsUpdate = true;
    // particles and rings
    for (let i = 0; i < NP; i++) {
      const p = parts[i];
      if (p.life > 0) {
        p.life -= dt;
        p.vy -= p.g * dt;
        p.x += p.vx * dt;
        p.y = Math.max(p.fy, p.y + p.vy * dt);
        p.z += p.vz * dt;
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(p.life * 7, p.life * 5, 0);
        dummy.scale.setScalar(Math.max(0, p.life / p.max) * p.size);
      } else dummy.scale.setScalar(0);
      dummy.updateMatrix();
      bits.setMatrixAt(i, dummy.matrix);
    }
    bits.instanceMatrix.needsUpdate = true;
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.age += dt;
      const u = r.age / r.max;
      r.m.scale.setScalar(0.3 + u * r.r);
      (r.m.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - u);
      if (u >= 1) {
        scene.remove(r.m);
        r.m.geometry.dispose();
        (r.m.material as THREE.Material).dispose();
        rings.splice(i, 1);
      }
    }
    // the clock's sky: sun and moon ride the arc, opposite each other
    if (finish) {
      const disc = (el: HTMLElement, a: number) => {
        el.style.left = `${50 + Math.cos(a) * 40}%`;
        el.style.bottom = `${Math.sin(a) * 60 - 10}px`;
      };
      disc(sunEl, dialSun);
      disc(moonEl, dialSun + Math.PI);
      clock.style.setProperty("--sky", `#${sky.getHexString()}`);
    }
    shake = Math.max(0, shake - dt * 2.5);
    camera.position.set(base.x + (Math.random() - 0.5) * shake * 0.5, base.y + (Math.random() - 0.5) * shake * 0.5, base.z);
    if (!finish && now - lastSave > 500) {
      lastSave = now;
      savePos();
    }
    composer.render();
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(raf);
    if (!finish) savePos(); // a mode switch rebuilds the lobby: everyone stays where they stood
    removeEventListener("themechange", paint);
    observer.disconnect();
    scene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    envTex.dispose();
    pmrem.dispose();
    composer.dispose();
    renderer.dispose();
    renderer.domElement.remove();
    hud.remove();
    clock.remove();
    root.querySelectorAll(".pop").forEach((e) => e.remove());
    delete (window as unknown as { __lcg?: object }).__lcg;
  };
}
