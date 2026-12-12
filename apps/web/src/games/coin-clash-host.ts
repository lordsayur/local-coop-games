import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { InputState } from "../controls";
import type { Player, Room } from "../net";
import { theme } from "../theme";
import type { Cleanup, Finish, Options } from "./index";

// A wide 16:9 field so 8 players have room; the camera zooms to fit whatever the screen is.
const HALF_W = 16;
const HALF_D = 9;
const SPEED = 6;
const RADIUS = 0.5;
const GRAVITY = 22;
const JUMP = 9; // peak 1.84 above the floor you jump from, about 4.9 m of air at full speed
const COINS = 31; // fixed pile per round. Odd, so two teams can never tie
const KNOCK = 8; // shove speed given to a player who is pushed (decays in about a third of a second)
const TILT = 0.25; // camera tilt from straight down, radians: a little, so heights read

// Platforms: solid from the side, walkable on top. Three tiers, each rise 1.5 (a jump clears 1.84):
//   h 1   reachable from the ground
//   h 2.5 reachable only from an h 1 platform (a rise of 2.5 is too high from the ground)
//   h 4   reachable only from an h 2.5 platform
// Gaps between tiers are 2 to 2.5 wide, so the jump has to be timed, not just pressed.
const OBSTACLES = [
  { x: -10.5, z: -3.5, w: 4, d: 3, h: 1 },
  { x: 10.5, z: -3.5, w: 4, d: 3, h: 1 },
  { x: -11, z: 4.5, w: 3, d: 3, h: 1 },
  { x: 11, z: 4.5, w: 3, d: 3, h: 1 },
  { x: 0, z: 5.5, w: 5, d: 2, h: 1 },
  { x: -4.5, z: -5, w: 3, d: 3, h: 2.5 },
  { x: 4.5, z: -5, w: 3, d: 3, h: 2.5 },
  { x: 0, z: -5, w: 2, d: 3, h: 4 },
];
/** Coins on a platform by height: the higher and harder to reach, the more it holds. */
const coinsOn = (h: number) => (h > 3 ? 2 : h > 1.5 ? 3 : 2);

const TEAMS = [
  { name: "Cyan", color: 0x00e5ff },
  { name: "Magenta", color: 0xff2bd6 },
];

// Low-poly look: flat-shaded meshes, two palettes that follow the page theme.
const PALETTE = {
  dark: { sky: 0x1b1f3d, hemiSky: 0x9aa7ff, hemiGround: 0x2a2f55, hemi: 1.1, sun: 0xffd9a8, sunI: 1.6, tileA: 0x2f7d6b, tileB: 0x2a705f, rim: 0x5a3f4a, ground: 0x34407a, low: 0xe58a5c, high: 0xd0709a, top: 0x8f6bd9, cap: 0xffc98a, capHigh: 0xff9ec4, capTop: 0xc3a8ff, tree: 0x3fae7a, trunk: 0x7a5a48, rock: 0x6f7799 },
  light: { sky: 0xbfe6f5, hemiSky: 0xffffff, hemiGround: 0xa6c98a, hemi: 1.5, sun: 0xfff1d0, sunI: 1.7, tileA: 0x9ad06a, tileB: 0x8cc45e, rim: 0xb8845a, ground: 0x7fb85a, low: 0xe9a06a, high: 0xe58aa8, top: 0xa88be8, cap: 0xfff0b0, capHigh: 0xffc4da, capTop: 0xd6c4ff, tree: 0x4fa84f, trunk: 0x8b6a4f, rock: 0xb4b8c4 },
};
type Key = keyof (typeof PALETTE)["dark"];
const tierKey = (h: number): Key => (h > 3 ? "top" : h > 1.5 ? "high" : "low");
const capKey = (h: number): Key => (h > 3 ? "capTop" : h > 1.5 ? "capHigh" : "cap"); // lighter top in the tier colour: height reads from above
const hash = (n: number) => (((Math.sin(n * 127.1) * 43758.5453) % 1) + 1) % 1; // stable "random": scenery must not change between mounts

// Models authored in Blender (public/models/*.glb). Material names are the contract: the code
// recolours Skin per player, Accent per team, and Trunk/Leaves/Rock/Block/Cap per theme. If a
// file will not load, the arena falls back to plain three.js primitives.
const MODEL_NAMES = ["player", "pine", "rock", "coin", "crate"] as const;
type Models = Record<(typeof MODEL_NAMES)[number], THREE.Object3D>;
let loaded: Promise<Models | undefined> | undefined;
const loadModels = () =>
  (loaded ??= Promise.all(MODEL_NAMES.map((n) => new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/${n}.glb`).then((g) => g.scene))).then(
    (all) => Object.fromEntries(MODEL_NAMES.map((n, i) => [n, all[i]])) as unknown as Models,
    () => undefined,
  ));

/** A clone of a model with some of its materials swapped (by material name) and shadows on. */
const dress = (model: THREE.Object3D, swap: Record<string, THREE.Material>) => {
  const o = model.clone(true);
  o.traverse((c) => {
    if (!(c instanceof THREE.Mesh)) return;
    c.castShadow = c.receiveShadow = true;
    const m = swap[(c.material as THREE.Material).name];
    if (m) c.material = m;
  });
  return o;
};

interface Avatar {
  mesh: THREE.Group;
  shadow: THREE.Mesh; // sits on whatever is below, so height reads from above
  ix: number;
  iz: number;
  kx: number; // knock-back velocity from being pushed
  kz: number;
  vy: number;
  jump: boolean;
  team: number; // 0/1 in team mode, else -1
}

/** Height of the floor under a point: the tallest platform it is (mostly) over, else 0. */
const groundAt = (x: number, z: number) =>
  OBSTACLES.reduce((g, o) => {
    const dx = x - THREE.MathUtils.clamp(x, o.x - o.w / 2, o.x + o.w / 2);
    const dz = z - THREE.MathUtils.clamp(z, o.z - o.d / 2, o.z + o.d / 2);
    return Math.hypot(dx, dz) < RADIUS * 0.6 ? Math.max(g, o.h) : g;
  }, 0);

/**
 * The arena. With no `finish` it is the lobby: free roaming, positions kept across a host
 * reload. With `finish` it is a round: everyone restarts at the spawn, the coins are scattered,
 * and `finish` is called once the last coin is taken. `opts.mode` is "teams" or "ffa".
 */
export function arena(root: HTMLElement, room: Room, finish: Finish | undefined, opts: Options): Cleanup {
  let stop: Cleanup = () => {};
  let dead = false;
  loadModels().then((m) => {
    if (!dead) stop = build(root, room, finish, opts, m);
  });
  return () => ((dead = true), stop());
}

function build(root: HTMLElement, room: Room, finish: Finish | undefined, opts: Options, models: Models | undefined): Cleanup {
  const teamMode = opts.mode === "teams";
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(devicePixelRatio);
  renderer.shadowMap.enabled = true;
  root.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color();
  scene.fog = new THREE.Fog(0, 45, 85);
  const hemi = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  sun.position.set(10, 26, 12);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -HALF_W - 3, right: HALF_W + 3, top: HALF_D + 4, bottom: -HALF_D - 4, near: 1, far: 70 });
  scene.add(hemi, sun);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);

  // Every themed material registers here; `paint` recolours them all when the theme flips.
  const themed: [THREE.MeshStandardMaterial, Key][] = [];
  const mat = (key: Key, extra: THREE.MeshStandardMaterialParameters = {}) => {
    const m = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.9, ...extra });
    themed.push([m, key]);
    return m;
  };
  const paint = () => {
    const P = PALETTE[theme()];
    (scene.background as THREE.Color).setHex(P.sky);
    (scene.fog as THREE.Fog).color.setHex(P.sky);
    hemi.color.setHex(P.hemiSky);
    hemi.groundColor.setHex(P.hemiGround);
    hemi.intensity = P.hemi;
    sun.color.setHex(P.sun);
    sun.intensity = P.sunI;
    for (const [m, k] of themed) m.color.setHex(P[k]);
  };
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, shadow = true) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    o.castShadow = shadow;
    o.receiveShadow = true;
    scene.add(o);
    return o;
  };

  // Floor: a checkerboard of chunky tiles (two instanced meshes) on a rim, in a bumpy low-poly meadow.
  const tiles = HALF_W * HALF_D * 2;
  const tileGeo = new THREE.BoxGeometry(1, 0.4, 1);
  const tileA = new THREE.InstancedMesh(tileGeo, mat("tileA"), tiles);
  const tileB = new THREE.InstancedMesh(tileGeo, mat("tileB"), tiles);
  const at = new THREE.Matrix4();
  let na = 0;
  let nb = 0;
  for (let i = 0; i < HALF_W * 2; i++)
    for (let j = 0; j < HALF_D * 2; j++) {
      at.makeTranslation(i - HALF_W + 0.5, -0.2, j - HALF_D + 0.5);
      (i + j) % 2 ? tileA.setMatrixAt(na++, at) : tileB.setMatrixAt(nb++, at);
    }
  tileA.receiveShadow = tileB.receiveShadow = true;
  scene.add(tileA, tileB);
  mesh(new THREE.BoxGeometry(HALF_W * 2 + 0.6, 0.5, HALF_D * 2 + 0.6), mat("rim"), 0, -0.47, 0, false);
  const meadow = new THREE.PlaneGeometry(170, 110, 42, 27);
  meadow.rotateX(-Math.PI / 2);
  const pos = meadow.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, (hash(i + 1) - 0.5) * 0.7);
  meadow.computeVertexNormals();
  mesh(meadow, mat("ground"), 0, -0.8, 0, false);
  for (const o of OBSTACLES) {
    if (models) {
      const crate = dress(models.crate, { Block: mat(tierKey(o.h)), Cap: mat(capKey(o.h)) });
      crate.position.set(o.x, 0, o.z);
      crate.scale.set(o.w, o.h, o.d);
      scene.add(crate);
      continue;
    }
    mesh(new THREE.BoxGeometry(o.w, o.h, o.d), mat(tierKey(o.h)), o.x, o.h / 2, o.z);
    mesh(new THREE.BoxGeometry(o.w + 0.12, 0.14, o.d + 0.12), mat(capKey(o.h)), o.x, o.h - 0.05, o.z);
  }
  // Scenery around the edge: pines and rocks, placed by a stable hash (two rings: near and far).
  const trunk = new THREE.CylinderGeometry(0.15, 0.2, 0.7, 5);
  const needles = new THREE.ConeGeometry(0.75, 1.3, 5);
  const rock = new THREE.IcosahedronGeometry(0.5, 0);
  const trunkM = mat("trunk");
  const treeM = mat("tree");
  const rockM = mat("rock");
  for (let i = 0; i < 80; i++) {
    const t = (i / 80) * Math.PI * 2 + hash(i) * 0.1;
    const far = i % 2 ? 0 : 1;
    const x = Math.cos(t) * (HALF_W + 2.4 + hash(i + 40) * 2.2 + far * 6);
    const z = Math.sin(t) * (HALF_D + 2 + hash(i + 80) * 1.6 + far * 6);
    if (models) {
      const rocky = i % 4 === 3;
      const o = rocky ? dress(models.rock, { Rock: rockM }) : dress(models.pine, { Trunk: trunkM, Leaves: treeM });
      o.position.set(x, rocky ? -0.1 : -0.3, z);
      o.rotation.y = hash(i + 3) * 6.28;
      o.scale.setScalar(rocky ? 0.8 + hash(i) : 0.6 + hash(i + 9) * 0.5);
      scene.add(o);
    } else if (i % 4 === 3) mesh(rock, rockM, x, -0.1, z).scale.set(0.8 + hash(i), 0.6 + hash(i + 5) * 0.5, 0.9);
    else {
      const tree = new THREE.Group();
      for (const m of [mesh(trunk, trunkM, 0, 0.35, 0), mesh(needles, treeM, 0, 1.2, 0), mesh(needles, treeM, 0, 1.8, 0)]) tree.add(m);
      tree.children[2].scale.setScalar(0.7);
      tree.position.set(x, -0.3, z);
      tree.scale.setScalar(0.55 + hash(i + 9) * 0.4);
      scene.add(tree);
    }
  }
  paint();
  addEventListener("themechange", paint);
  const lift = models ? 0.7 : 0.6; // coin height: the model's origin is its bottom, the primitive's its middle

  // Lobby positions survive a host reload (room.state); anyone not back yet keeps their saved spot.
  type Saved = Record<string, [number, number]>;
  const saved: Saved = finish ? {} : ((room.state as { pos?: Saved } | undefined)?.pos ?? {});
  const avatars = new Map<string, Avatar>();
  const add = (p: Player) => {
    if (avatars.has(p.id) || (finish && !p.inRound)) return; // late joiners wait for the next round
    const n = avatars.size; // the n-th avatar: decides team and spawn slot
    const team = teamMode ? n % 2 : -1;
    const skin = new THREE.MeshStandardMaterial({ color: p.color, flatShading: true, roughness: 0.7, name: "Skin" });
    const accent = new THREE.MeshStandardMaterial({ color: team >= 0 ? TEAMS[team].color : 0xffffff, flatShading: true, name: "Accent" });
    let g = new THREE.Group();
    if (models) g = dress(models.player, { Skin: skin, Accent: accent }) as THREE.Group;
    else {
      const dark = new THREE.MeshStandardMaterial({ color: 0x1b1b2f, flatShading: true });
      const part = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
        const o = new THREE.Mesh(geo, m);
        o.position.set(x, y, z);
        o.castShadow = true;
        g.add(o);
        return o;
      };
      part(new THREE.CylinderGeometry(RADIUS * 0.85, RADIUS, 0.8, 6), skin, 0, 0.4, 0);
      part(new THREE.IcosahedronGeometry(0.42, 0), skin, 0, 1.1, 0);
      part(new THREE.BoxGeometry(0.1, 0.16, 0.1), dark, -0.16, 1.15, 0.36);
      part(new THREE.BoxGeometry(0.1, 0.16, 0.1), dark, 0.16, 1.15, 0.36);
      part(new THREE.ConeGeometry(0.13, 0.3, 4), accent, 0, 0.55, 0.55).rotation.x = Math.PI / 2; // points where they face
    }
    const was = saved[p.id];
    if (Array.isArray(was) && was.every(Number.isFinite)) g.position.set(was[0], 0, was[1]);
    else if (team >= 0) {
      // teams start on their own half, in rows; the rest of the field is the contested middle
      const k = Math.floor(n / 2);
      g.position.set((team ? 1 : -1) * (14 - 3 * (k % 4)), 0, (k % 2 ? 1 : -1) * 0.9);
    } else g.position.set(-14 + 4 * (n % 8), 0, 0);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(RADIUS, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22 }));
    shadow.rotation.x = -Math.PI / 2;
    scene.add(g, shadow);
    if (team >= 0) {
      // a ring on the floor in the team colour: readable from far away, unlike the hat
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.85, 20), new THREE.MeshBasicMaterial({ color: TEAMS[team].color, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.04;
      shadow.add(ring); // follows the shadow, which follows the floor under the player
    }
    avatars.set(p.id, { mesh: g, shadow, ix: 0, iz: 0, kx: 0, kz: 0, vy: 0, jump: false, team });
  };
  for (const p of room.players.values()) add(p);
  room.onJoin = add;

  let over = false;
  room.onInput = (p, d) => {
    const a = avatars.get(p.id);
    const stick = (d as InputState | null)?.move; // null = phone dropped: stand still
    if (a && (d as InputState | null)?.jump === true) a.jump = true; // latched: press and release can arrive within one frame
    const v = (typeof stick === "object" ? stick : { x: 0, y: 0 }) as { x?: number; y?: number };
    if (!a || typeof v.x !== "number" || typeof v.y !== "number") return;
    const len = Math.hypot(v.x, v.y);
    const k = over ? 0 : len > 1 ? 1 / len : 1; // clamp untrusted input to unit length
    a.ix = v.x * k;
    a.iz = v.y * k;
  };

  // --- round only: coins, score, HUD ---
  const coins: { holder: THREE.Group; x: number; z: number; y: number }[] = []; // y = the floor it sits above
  const score = new Map<string, number>();
  const teamScore = [0, 0];
  const hud = document.createElement("div");
  hud.className = "hud";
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
  if (finish) {
    const clearOfBoxes = (x: number, z: number) =>
      OBSTACLES.every(
        (o) =>
          Math.hypot(x - THREE.MathUtils.clamp(x, o.x - o.w / 2, o.x + o.w / 2), z - THREE.MathUtils.clamp(z, o.z - o.d / 2, o.z + o.d / 2)) > 0.9,
      );
    const gold = new THREE.MeshStandardMaterial({ color: 0xffd23f, emissive: 0x6b4e00, flatShading: true });
    const place = (x: number, z: number, y: number) => {
      const holder = new THREE.Group();
      if (models) {
        const coin = dress(models.coin, { Gold: gold });
        coin.rotation.x = -1; // face tipped up toward the camera, so it shows while it spins
        coin.scale.setScalar(1.3);
        coin.position.y = -0.3;
        holder.add(coin);
      } else {
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.1, 8), gold);
        disc.rotation.x = 0.9; // tilted, so the face shows from above while it spins
        disc.castShadow = true;
        holder.add(disc);
      }
      holder.position.set(x, y + lift, z);
      scene.add(holder);
      coins.push({ holder, x, z, y });
    };
    // coins on the platforms first, spread end to end along the long side: the higher the tier, the more it holds
    for (const o of OBSTACLES) {
      const n = coinsOn(o.h);
      const alongX = o.w >= o.d;
      for (let i = 0; i < n; i++) {
        const f = (i / (n - 1) - 0.5) * ((alongX ? o.w : o.d) - 0.8); // end to end: pickups are 0.9 wide, so coins must be further apart than that
        place(o.x + (alongX ? f : 0), o.z + (alongX ? 0 : f), o.h);
      }
    }
    // the rest on the ground: away from platforms, from each other and from the players
    for (let tries = 0; coins.length < COINS && tries < 5000; tries++) {
      const x = (Math.random() * 2 - 1) * (HALF_W - 1);
      const z = (Math.random() * 2 - 1) * (HALF_D - 1);
      const apart = (px: number, pz: number) => Math.hypot(px - x, pz - z) > 1.8;
      if (!clearOfBoxes(x, z) || !coins.every((c) => apart(c.x, c.z)) || ![...avatars.values()].every((a) => apart(a.mesh.position.x, a.mesh.position.z))) continue;
      place(x, z, 0);
    }
    root.append(hud);
    drawHud();
    if (import.meta.env.DEV) {
      // test hook (dev server only): lets the end-to-end check walk players onto coins
      (window as unknown as { __lcg?: object }).__lcg = {
        y: (id: string) => avatars.get(id)?.mesh.position.y,
        coins: () => coins.map((c) => ({ x: c.x, z: c.z, y: c.y })),
        teleport: (id: string, x: number, z: number, y = 0) => avatars.get(id)?.mesh.position.set(x, y, z),
        pos: (id: string) => avatars.get(id)?.mesh.position.toArray(),
        push: (id: string, ix: number, iz: number) => Object.assign(avatars.get(id) ?? {}, { ix, iz }),
      };
    }
  }

  // Zoom to fit: the whole field fills the stage whatever its shape (the lobby stage is narrower
  // than the round's), as zoomed out as it takes and no more.
  const resize = () => {
    const w = root.clientWidth;
    const h = root.clientHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const dist = 1.1 * Math.max((HALF_D + 1) / t, (HALF_W + 1) / (t * camera.aspect));
    camera.position.set(0, dist * Math.cos(TILT), dist * Math.sin(TILT));
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize); // the stage changes size with the lobby panel
  observer.observe(root);
  resize();

  /** Keep a player inside the field and out of the platforms' sides (they can only be entered from above). */
  const walls = (p: THREE.Vector3) => {
    p.x = THREE.MathUtils.clamp(p.x, -HALF_W + RADIUS, HALF_W - RADIUS);
    p.z = THREE.MathUtils.clamp(p.z, -HALF_D + RADIUS, HALF_D - RADIUS);
    for (const o of OBSTACLES) {
      if (p.y >= o.h - 0.05) continue; // above it: walking on top, not into the side
      // push the circle out of the box along the nearest-point normal
      const nx = THREE.MathUtils.clamp(p.x, o.x - o.w / 2, o.x + o.w / 2);
      const nz = THREE.MathUtils.clamp(p.z, o.z - o.d / 2, o.z + o.d / 2);
      const dx = p.x - nx;
      const dz = p.z - nz;
      const dist = Math.hypot(dx, dz);
      if (dist < RADIUS && dist > 0) {
        p.x += (dx / dist) * (RADIUS - dist);
        p.z += (dz / dist) * (RADIUS - dist);
      }
    }
  };

  /**
   * Players are solid. Walking into someone just keeps you apart, half each. Pushing needs force:
   * you must be in contact and steering straight at them (you face where you steer). Then they are
   * shoved back and you hold your ground; if both push, it is a stalemate and nobody gains.
   */
  const collide = () => {
    const all = [...avatars.values()];
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i];
        const b = all[j];
        const pa = a.mesh.position;
        const pb = b.mesh.position;
        if (Math.abs(pa.y - pb.y) > 0.9) continue; // one is up on a platform or in a jump
        let dx = pb.x - pa.x;
        let dz = pb.z - pa.z;
        const d = Math.hypot(dx, dz);
        if (d >= RADIUS * 2) continue;
        if (d < 1e-4) (dx = 1), (dz = 0);
        else (dx /= d), (dz /= d);
        const overlap = RADIUS * 2 - d;
        const aPushes = a.ix * dx + a.iz * dz > 0.5;
        const bPushes = -(b.ix * dx + b.iz * dz) > 0.5;
        const aGives = aPushes && !bPushes ? 0 : bPushes && !aPushes ? 1 : 0.5; // share of the overlap a backs off
        pa.x -= dx * overlap * aGives;
        pa.z -= dz * overlap * aGives;
        pb.x += dx * overlap * (1 - aGives);
        pb.z += dz * overlap * (1 - aGives);
        if (aPushes && !bPushes) (b.kx = dx * KNOCK), (b.kz = dz * KNOCK);
        else if (bPushes && !aPushes) (a.kx = -dx * KNOCK), (a.kz = -dz * KNOCK);
      }
    for (const a of all) walls(a.mesh.position); // a shove must not carry anyone through a wall
  };

  let last = performance.now();
  let lastSave = last;
  const savePos = () => {
    for (const [id, a] of avatars) saved[id] = [+a.mesh.position.x.toFixed(2), +a.mesh.position.z.toFixed(2)];
    room.saveState({ pos: saved });
  };
  let raf = 0;
  const tick = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    for (const a of avatars.values()) {
      const p = a.mesh.position;
      p.x += (a.ix * SPEED + a.kx) * dt;
      p.z += (a.iz * SPEED + a.kz) * dt;
      const decay = Math.exp(-9 * dt);
      a.kx *= decay;
      a.kz *= decay;
      walls(p);
    }
    collide();
    for (const [id, a] of avatars) {
      const p = a.mesh.position;
      // vertical: gravity, land on the floor under us, jump only from the floor
      const floorY = groundAt(p.x, p.z);
      if (a.jump && p.y <= floorY + 0.01 && !over) a.vy = JUMP;
      a.jump = false; // a press only counts on the frame it lands in (no bunny-hop buffering)
      a.vy -= GRAVITY * dt;
      p.y += a.vy * dt;
      if (p.y <= floorY) (p.y = floorY), (a.vy = 0);
      a.shadow.position.set(p.x, floorY + 0.02, p.z);
      if (a.ix || a.iz) a.mesh.rotation.y = Math.atan2(a.ix, a.iz);
      if (finish && !over) {
        for (let i = coins.length - 1; i >= 0; i--) {
          if (Math.hypot(coins[i].x - p.x, coins[i].z - p.z) < RADIUS + 0.4 && Math.abs(coins[i].y - p.y) < 0.9) {
            scene.remove(coins[i].holder);
            coins.splice(i, 1);
            score.set(id, (score.get(id) ?? 0) + 1);
            if (a.team >= 0) teamScore[a.team]++;
            drawHud();
          }
        }
      }
    }
    if (finish && !over && coins.length === 0 && avatars.size > 0) {
      over = true;
      for (const a of avatars.values()) a.ix = a.iz = 0;
      const n = (id: string) => score.get(id) ?? 0;
      const ids = [...avatars.keys()].sort((x, y) => n(y) - n(x));
      if (teamMode) {
        const best = Math.max(...teamScore);
        const winners = TEAMS.filter((_, i) => teamScore[i] === best);
        const team = (id: string) => avatars.get(id)!.team;
        ids.sort((x, y) => +(teamScore[team(y)] === best) - +(teamScore[team(x)] === best) || teamScore[team(y)] - teamScore[team(x)] || n(y) - n(x));
        finish(
          ids.map((id) => ({ id, detail: `${n(id)} coin${n(id) === 1 ? "" : "s"} · ${TEAMS[team(id)].name} ${teamScore[team(id)]}`, winner: teamScore[team(id)] === best })),
          winners.length > 1 ? "Teams tie!" : `Team ${winners[0].name} wins! ${best} to ${Math.min(...teamScore)}`,
        );
      } else {
        const best = n(ids[0]);
        finish(ids.map((id) => ({ id, detail: `${n(id)} coin${n(id) === 1 ? "" : "s"}`, winner: n(id) === best })));
      }
    }
    coins.forEach((c, i) => {
      c.holder.rotation.y += dt * 3;
      c.holder.position.y = c.y + lift + Math.sin(now / 300 + i) * 0.1; // bobbing
    });
    if (!finish && now - lastSave > 500) {
      lastSave = now;
      savePos();
    }
    renderer.render(scene, camera);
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
    renderer.dispose();
    renderer.domElement.remove();
    hud.remove();
    delete (window as unknown as { __lcg?: object }).__lcg;
  };
}
