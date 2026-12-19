import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { InputState } from "../controls";
import { loadKit, clay, tone, type KitName } from "../kit";
import { buddy, type Buddy } from "../kit/buddy";
import { Particles } from "../kit/particles";
import { stage } from "../kit/stage";
import type { Player, Room } from "../net";
import { BLOCKS, HALF_D, HALF_W, HEAD, PLATES, RADIUS, SPOTS, STEP, TIER, floorAt, gapTo, hides, walls } from "./coin-clash-map";
import type { Cleanup, Finish, Options } from "./index";

const SPEED = 6;
const GRIP = 30; // how fast you reach the stick's speed on the ground (1/s)...
const AIR = 4; // ...and in the air: a jump is a commitment
const GRAVITY = 22;
const JUMP = 9; // peak 1.84 above the floor, about 4.9 m of air at full speed
const GROUND_COINS = 20;
const LANTERNS = [[-5.3, 7.5], [5.3, 7.5], [-HALF_W + 0.6, -HALF_D + 0.6], [HALF_W - 0.6, -HALF_D + 0.6], [-HALF_W + 0.6, HALF_D - 0.6], [HALF_W - 0.6, HALF_D - 0.6]];
const ROUND = 120; // one minute of day, one of night
const TILT = 0.7;
const PUSH = 22; // knock speed a push gives; decays at DECAY: about 3.7 m, off any tower
const DECAY = 6;
const LUNGE = 7; // a push that hits nobody throws you forward about 1.2 m...
const RECOIL = 5; // ...one that lands knocks you back about 0.8 m: either can cost you your footing
const REACH = 1.8;
const CONE = 0.55; // cosine of the half angle in front that a push covers
const COOLDOWN = 0.8;
const PUNCH = 0.25;
const DAZE_FALL = 2.5; // a fall this long leaves you dizzy...
const DAZE = 1.2; // ...for this long
const GATE_HOLD = 1; // the bridge stays this long after the plate is let go
const SPAWN_Z = HALF_D - 1.5;

const TEAMS = [
  { name: "Mint", color: 0x5fd6a4 },
  { name: "Coral", color: 0xf2727a },
];
const COINS: Record<number, { piece: KitName; color: number; scale: number }> = {
  1: { piece: "coin", color: 0xffd661, scale: 1 }, // the kit's own gold
  5: { piece: "coin", color: 0x5fd6a4, scale: 1.25 },
  10: { piece: "gem", color: 0xc9b6f2, scale: 1.25 },
};

interface Avatar {
  mesh: THREE.Group;
  fig: Buddy;
  shadow: THREE.Mesh;
  ghosts: THREE.Mesh[];
  ix: number; // stick
  iz: number;
  vx: number; // own speed (eases toward the stick)
  vz: number;
  kx: number; // knock: pushes, lunges, recoil
  kz: number;
  vy: number;
  on?: Avatar; // standing on this one's head
  jump: boolean;
  wantPush: boolean;
  readyAt: number;
  punch: number;
  squash: number;
  walk: number;
  air: boolean;
  peak: number; // highest point since leaving the floor
  daze: number; // seconds left dizzy (no control)
  stagger: number; // seconds left off balance (poor grip)
  team: number;
}
interface Coin {
  holder: THREE.Group;
  x: number;
  z: number;
  y: number;
  v: number;
}

const smooth = THREE.MathUtils.smoothstep;
const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;

/**
 * The arena. With no `finish` it is the lobby: free roaming, daytime, positions kept across a host reload.
 * With `finish` it is a round: everyone restarts at the spawn, coins go out, the clock runs two minutes
 * (day, then night) and `finish` is called once, at 0:00 or when the last coin is taken. `opts.mode` is "teams" or "ffa".
 */
export function arena(root: HTMLElement, room: Room, finish: Finish | undefined, opts: Options): Cleanup {
  const teamMode = opts.mode === "teams";
  const st = stage(root);
  const { scene, camera } = st;
  const fx = new Particles(scene);
  // each lantern is a warm light that comes on as it gets dark (made now, not when the kit loads: adding lights later rebuilds every shader)
  const lamps = LANTERNS.map(([x, z]) => {
    const l = new THREE.PointLight(0xffa850, 0, 8, 2);
    l.position.set(x, 2.2, z);
    scene.add(l);
    return l;
  });
  let gone = false;

  // the field: a raised diorama base (grass cap over an earth slab) that everything stands on; the stage floor drops away below
  const GRASS = 0x61a34d; // the kit's grass
  const BASE_W = 40;
  const BASE_D = 30;
  const earth = new THREE.Mesh(new RoundedBoxGeometry(BASE_W, 1.6, BASE_D, 4, 0.35), clay(0x94544a, { roughness: 0.9, bump: 0.05 }));
  earth.position.y = -0.9;
  const turf = new THREE.Mesh(new RoundedBoxGeometry(BASE_W + 0.3, 0.32, BASE_D + 0.3, 4, 0.15), clay(GRASS, { roughness: 0.85, bump: 0.04 }));
  turf.position.y = -0.17; // top 1 cm under y = 0, where everyone stands
  earth.receiveShadow = turf.receiveShadow = true;
  scene.add(earth, turf);
  st.ground.position.y = -4;
  // grass tufts scattered over the base (decoration: players walk through them), clear of every block
  {
    const blade = (ry: number, tilt: number) => new THREE.ConeGeometry(0.045, 0.32, 4).translate(0, 0.16, 0).rotateZ(tilt).rotateY(ry);
    const geo = mergeGeometries([blade(0, 0.25), blade(2.1, 0.3), blade(4.2, 0.2)]);
    const N = 400;
    const tufts = new THREE.InstancedMesh(geo, clay(0x74b85a, { roughness: 0.8, bump: 0 }), N);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    let n = 0;
    for (let tries = 0; n < N && tries < N * 4; tries++) {
      const x = (rnd() * 2 - 1) * (BASE_W / 2 - 0.4);
      const z = (rnd() * 2 - 1) * (BASE_D / 2 - 0.4);
      if (BLOCKS.some((o) => gapTo(o, x, z) < 0.3)) continue;
      const k = 0.6 + rnd() * 0.8;
      tufts.setMatrixAt(n++, m.compose(new THREE.Vector3(x, 0, z), q.setFromAxisAngle(up, rnd() * 6.3), new THREE.Vector3(k, k, k)));
    }
    tufts.count = n;
    tufts.receiveShadow = true;
    scene.add(tufts);
  }

  // --- the set, from the kit (it loads a moment after the field is up; the round does not wait) ---
  let gateMesh: THREE.Object3D | undefined;
  const plateMeshes: THREE.Object3D[] = [];
  const kit = loadKit();
  kit
    .then((k) => {
      if (gone) return;
      // only the parts named "cloth" take a tint (the plate's disc, the beam's lashings): wood and stone keep their colour
      const recolour = (o: THREE.Object3D, color: number, glow = 0) =>
        o.traverse((c) => {
          if (!(c instanceof THREE.Mesh) || (c.material as THREE.Material).name !== "cloth") return;
          const m = (c.material as THREE.MeshStandardMaterial).clone();
          m.color.set(tone(color));
          m.emissive.set(tone(color)).multiplyScalar(glow);
          c.material = m;
        });
      // the kit's own earth and stone, for the tower columns
      const mats: Record<string, THREE.Material> = {};
      k.make("block").traverse((c) => c instanceof THREE.Mesh && (mats[(c.material as THREE.Material).name] = c.material as THREE.Material));
      const stones: THREE.Matrix4[] = [];
      const m4 = new THREE.Matrix4();
      const q4 = new THREE.Quaternion();
      const e3 = new THREE.Euler();
      const s3 = new THREE.Vector3();
      const at = (name: KitName, x: number, y: number, z: number, ry = 0) => {
        const o = k.make(name);
        o.position.set(x, y, z);
        o.rotation.y = ry;
        scene.add(o);
        return o;
      };
      for (const o of BLOCKS) {
        if (o.kind === "block") {
          // one earth column up to the top tier, with stones pressed into its sides, under the kit's grass-capped block
          const low = o.h - TIER;
          if (low > 0) {
            const col = new THREE.Mesh(new RoundedBoxGeometry(o.w - 0.04, low + 0.12, o.d - 0.04, 3, 0.14), mats.dirt);
            col.position.set(o.x, (low + 0.12) / 2, o.z);
            col.castShadow = col.receiveShadow = true;
            scene.add(col);
            for (let i = 0; i < low * 3; i++) {
              const side = (i * 7 + Math.round(o.x * 3 + o.z)) % 4;
              const along = ((Math.abs(i * 0.618 + o.x * 0.1) % 1) - 0.5) * (o.w - 0.5);
              const r = 0.12 + ((i * 0.37) % 1) * 0.08;
              const nx = side === 0 ? 1 : side === 1 ? -1 : 0;
              const nz = side === 2 ? 1 : side === 3 ? -1 : 0;
              stones.push(m4.compose(v3.set(o.x + nx * (o.w / 2 - 0.03) + (nz ? along : 0), 0.15 + ((i * 0.53) % 1) * (low - 0.2), o.z + nz * (o.d / 2 - 0.03) + (nx ? along : 0)), q4.setFromEuler(e3.set(i, i * 2, 0)), s3.set(r * 1.3, r * 0.8, r)).clone());
            }
          }
          for (let i = 0; i < o.w / 2; i++)
            for (let j = 0; j < o.d / 2; j++) at("block", o.x - o.w / 2 + 1 + 2 * i, low, o.z - o.d / 2 + 1 + 2 * j).scale.y = TIER / 0.87;
        } else if (o.kind === "stairs") at("stairs", o.x, 0, o.z);
        else if (o.kind === "plate") {
          const p = at("pad", o.x, 0, o.z);
          recolour(p, 0xffd661, 0.4);
          plateMeshes.push(p);
        } else {
          // a beam: the kit plank is 3 m along z; stretch it to the gap (and widen the gate bridge)
          const along = o.d > o.w;
          const holder = new THREE.Group();
          const b = k.make("beam");
          b.scale.set(Math.max(0.4, along ? o.w : o.d) / 0.3, 1.4, (along ? o.d : o.w) / 3); // drawn a touch wider and thicker than it stands, so it reads from above
          if (o.gate) recolour(b, 0x5fe0ff, 1.5); // the vault bridge glows like a spell
          holder.add(b);
          holder.position.set(o.x, o.h - 0.16, o.z);
          if (!along) holder.rotation.y = Math.PI / 2;
          scene.add(holder);
          if (o.gate) {
            // it runs out from the centre tower's end: pivot there
            b.position.z = -o.d / 2;
            holder.position.z = o.z + o.d / 2;
            gateMesh = holder;
            holder.scale.z = gateF || 0.001;
          }
        }
      }
      const rocks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), mats.stone, stones.length);
      stones.forEach((mt, i) => rocks.setMatrixAt(i, mt));
      rocks.castShadow = rocks.receiveShadow = true;
      scene.add(rocks);
      // flags: gold on the centre tower and the vault; team colours on the two side towers in team mode
      const flag = (x: number, y: number, z: number, color: number) => {
        const f = at("flag", x, y, z, -Math.PI / 2);
        f.traverse((c) => {
          if (c instanceof THREE.Mesh && (c.material as THREE.Material).name === "cloth") {
            const m = (c.material as THREE.MeshStandardMaterial).clone();
            m.color.set(tone(color));
            c.material = m;
          }
        });
      };
      flag(0.8, 3.2, -2.4, 0xffd661);
      flag(0.8, 3.2, -10.8, 0xffd661);
      if (teamMode) TEAMS.forEach((t, i) => flag((i ? 1 : -1) * 6.2, 3.2, -2.4, t.color));
      // a fence round the field, trees, bushes and rocks outside it, lanterns by the plates and the corners
      const place = (x: number, z: number, ry = 0) => new THREE.Matrix4().makeRotationY(ry).setPosition(x, 0, z);
      const fences: THREE.Matrix4[] = [];
      for (let x = -HALF_W + 0.95; x < HALF_W; x += 1.9) for (const z of [-HALF_D - 0.4, HALF_D + 0.4]) fences.push(place(x, z));
      for (let z = -HALF_D + 0.95; z < HALF_D; z += 1.9) for (const x of [-HALF_W - 0.4, HALF_W + 0.4]) fences.push(place(x, z, Math.PI / 2));
      scene.add(k.many("fence", fences));
      const around: [KitName, number, number][] = [
        ["tree", -17.5, -9], ["tree", 17.8, -7], ["tree", -18, 3], ["tree", 18.2, 6], ["tree", -6, -13.5], ["tree", 9, -13.8],
        ["bush", -16.8, -3], ["bush", 16.6, 1], ["bush", -3, -12.6], ["bush", 4, -12.8], ["bush", -12, 12.6], ["bush", 11, 12.7],
        ["rock", -17, 9.5], ["rock", 17, -11], ["rock", 13.5, -12.8], ["rock", -11, -13],
      ];
      for (const n of ["tree", "bush", "rock"] as const) scene.add(k.many(n, around.flatMap(([m, x, z], i) => (m === n ? [place(x, z, i * 1.7)] : []))));
      scene.add(k.many("lantern", LANTERNS.map(([x, z]) => place(x, z))));
      for (const c of coins) dress(c);
    })
    .catch((e) => console.error("kit failed to load", e));

  // --- rings and floating "+5"s (the kit particles do the sparks and dust) ---
  const rings: { m: THREE.Mesh; age: number; max: number; r: number }[] = [];
  const ring = (x: number, y: number, z: number, color: number, r: number) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 32), new THREE.MeshBasicMaterial({ color: tone(color), transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y + 0.08, z);
    scene.add(m);
    rings.push({ m, age: 0, max: 0.4, r });
  };
  const v3 = new THREE.Vector3();
  const burst = (x: number, y: number, z: number, color: number, o: Parameters<Particles["burst"]>[2]) => fx.burst(v3.set(x, y, z), tone(color), o);
  let shake = 0;
  const pop = (x: number, y: number, z: number, text: string, color: string) => {
    const v = new THREE.Vector3(x, y, z).project(camera);
    const el = document.createElement("b");
    el.className = "pop";
    el.textContent = text;
    el.style.cssText = `left:${(v.x * 0.5 + 0.5) * root.clientWidth}px;top:${(-v.y * 0.5 + 0.5) * root.clientHeight}px;color:${color}`;
    el.addEventListener("animationend", () => el.remove());
    root.append(el);
  };

  // --- players ---
  type Saved = Record<string, [number, number]>;
  const saved: Saved = finish ? {} : ((room.state as { pos?: Saved } | undefined)?.pos ?? {});
  const avatars = new Map<string, Avatar>();
  const add = (p: Player) => {
    if (avatars.has(p.id) || (finish && !p.inRound)) return; // late joiners wait for the next round
    const n = avatars.size;
    const team = teamMode ? n % 2 : -1;
    const mark = team >= 0 ? TEAMS[team].color : 0xffd661;
    const fig = buddy({ shirt: p.color, stripes: 0xf3eee4, cap: mark, strap: mark, shorts: 0xc9a86e, hem: 0.27 }); // river lads: striped tee, shorts rolled up to wade
    const g = fig.root;
    // see-through copies drawn over everything, shown while a tower hides the player
    const ghostMat = new THREE.MeshBasicMaterial({ color: p.color, transparent: true, opacity: 0.5, depthTest: false, depthWrite: false });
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
    else if (team >= 0) g.position.set((team ? 1 : -1) * (13 - 2.5 * (Math.floor(n / 2) % 4)), 0, SPAWN_Z); // each team on its own side
    else g.position.set(-10.5 + 3 * (n % 8), 0, SPAWN_Z);
    g.rotation.y = Math.PI; // facing the towers
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(RADIUS, 24), new THREE.MeshBasicMaterial({ color: 0x2e2530, transparent: true, opacity: 0.2, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    scene.add(g, shadow);
    if (team >= 0) {
      const r = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.75, 28), new THREE.MeshBasicMaterial({ color: tone(TEAMS[team].color), side: THREE.DoubleSide }));
      r.position.z = 0.01;
      shadow.add(r);
    }
    avatars.set(p.id, { mesh: g, fig, shadow, ghosts, ix: 0, iz: 0, vx: 0, vz: 0, kx: 0, kz: 0, vy: 0, jump: false, wantPush: false, readyAt: 0, punch: 0, squash: 0, walk: 0, air: false, peak: 0, daze: 0, stagger: 0, team });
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

  // --- the vault bridge and its plates ---
  let gateF = 0; // 0 = pulled in, 1 = across
  let gateUntil = 0;
  const pressed = PLATES.map(() => false);

  // --- coins, score, clock, HUD (round only) ---
  const coins: Coin[] = [];
  const dress = (c: Coin) => {
    kit.then((k) => {
      if (gone || c.holder.children.length) return;
      const spec = COINS[c.v];
      const o = k.make(spec.piece);
      o.scale.setScalar(spec.scale);
      o.position.y = -0.45 * spec.scale; // the kit coin floats 0.45 up: centre it on the holder
      if (c.v === 5)
        o.traverse((m) => {
          if (!(m instanceof THREE.Mesh)) return;
          const mt = (m.material as THREE.MeshStandardMaterial).clone();
          mt.color.set(spec.color);
          mt.emissive.set(spec.color).multiplyScalar(0.25);
          m.material = mt;
        });
      c.holder.add(o);
    });
  };
  const score = new Map<string, number>();
  const teamScore = [0, 0];
  const hud = document.createElement("div");
  hud.className = "hud";
  const clock = document.createElement("div");
  clock.className = "clock";
  clock.innerHTML = "<b>2:00</b>";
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
        rows.push(row(hex(tone(t.color).getHex()), `Team ${t.name}`, teamScore[i], "team"));
        for (const [id, a] of avatars) if (a.team === i) rows.push(player(id));
      });
    else for (const id of avatars.keys()) rows.push(player(id));
    const left = document.createElement("small");
    left.textContent = `Coins left: ${coins.length}`;
    hud.replaceChildren(...rows, left);
  };
  let t0 = performance.now();
  if (finish) {
    const place = (x: number, z: number, v: number) => {
      const y = floorAt(x, z, 99);
      const holder = new THREE.Group();
      holder.position.set(x, y + 0.75, z);
      holder.rotation.y = (x * 13 + z) % 6;
      scene.add(holder);
      const c: Coin = { holder, x, z, y, v };
      coins.push(c);
      dress(c);
    };
    for (const s of SPOTS) place(s.x, s.z, s.v);
    // the 1s on the ground: away from the towers, the spawn row and each other
    for (let tries = 0, left = GROUND_COINS; left > 0 && tries < 5000; tries++) {
      const x = (Math.random() * 2 - 1) * (HALF_W - 1);
      const z = -HALF_D + 1 + Math.random() * (HALF_D * 2 - 4.5);
      if (!BLOCKS.every((o) => gapTo(o, x, z) > 0.9) || !coins.every((c) => Math.hypot(c.x - x, c.z - z) > 2)) continue;
      place(x, z, 1);
      left--;
    }
    root.append(hud);
    document.querySelector(".topbar .slot")?.prepend(clock);
    drawHud();
    t0 = performance.now();
    if (import.meta.env.DEV) {
      // test hooks (dev server and Storybook only): let the checks drive players
      (window as unknown as { __lcg?: object }).__lcg = {
        ids: () => [...avatars.keys()],
        pos: (id: string) => avatars.get(id)?.mesh.position.toArray(),
        coins: () => coins.map((c) => ({ x: c.x, z: c.z, y: c.y, v: c.v })),
        teleport: (id: string, x: number, z: number, y = 0) => {
          const a = avatars.get(id);
          if (a) Object.assign(a, { kx: 0, kz: 0, vx: 0, vz: 0, vy: 0, daze: 0, stagger: 0 }), a.mesh.position.set(x, y, z), (a.peak = y);
        },
        input: (id: string, ix: number, iz: number) => Object.assign(avatars.get(id) ?? {}, { ix, iz }),
        hit: (id: string) => Object.assign(avatars.get(id) ?? {}, { wantPush: true }),
        face: (id: string, ry: number) => avatars.get(id) && (avatars.get(id)!.mesh.rotation.y = ry),
        warp: (sec: number) => (t0 -= sec * 1000),
        ghost: (id: string) => avatars.get(id)?.ghosts[0].visible,
        dazed: (id: string) => (avatars.get(id)?.daze ?? 0) > 0,
        gate: () => gateF,
        score: (id: string) => score.get(id) ?? 0,
      };
    }
  }

  // --- camera: zoom so the field and every tower top fill the stage, centred ---
  const corners = [
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => new THREE.Vector3(sx * HALF_W, 0, sz * HALF_D))),
    ...BLOCKS.flatMap((o) => [-1, 1].flatMap((sx) => [-1, 1].map((sz) => new THREE.Vector3(o.x + (sx * o.w) / 2, o.h + 1.8, o.z + (sz * o.d) / 2)))),
  ];
  const aim = new THREE.Vector3(0, 0.5, 0);
  const base = new THREE.Vector3();
  const setCam = (dist: number) => {
    camera.position.set(0, aim.y + dist * Math.cos(TILT), dist * Math.sin(TILT));
    camera.lookAt(aim);
    camera.updateMatrixWorld();
  };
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
  const fit = () => {
    camera.updateProjectionMatrix();
    let lo = 5;
    let hi = 250;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      setCam(mid);
      const e = extent();
      if ((e[1] - e[0]) / 2 < 0.96 && (e[3] - e[2]) / 2 < 0.96) hi = mid;
      else lo = mid;
    }
    setCam(hi);
    const e = extent();
    camera.projectionMatrix.elements[8] = (e[0] + e[1]) / 2;
    camera.projectionMatrix.elements[9] = (e[2] + e[3]) / 2;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    base.copy(camera.position);
  };
  const observer = new ResizeObserver(fit); // made after the stage's own, so it runs after the stage resizes
  observer.observe(root);
  fit();

  /** Players are solid: walking into someone only keeps you apart, half each. Shoving is the Push button. */
  const collide = () => {
    const all = [...avatars.values()];
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++) {
        const pa = all[i].mesh.position;
        const pb = all[j].mesh.position;
        if (Math.abs(pa.y - pb.y) > 0.9) continue; // one is on the other's head, or in a jump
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
    for (const a of all) walls(a.mesh.position, gateF);
  };

  /** The floor under a player: the level, or a head (anyone's: in teams that is the boost up to the lone pillar). */
  const floorOf = (a: Avatar) => {
    const p = a.mesh.position;
    let g = floorAt(p.x, p.z, p.y, gateF);
    a.on = undefined;
    for (const b of avatars.values()) {
      const q = b.mesh.position;
      const top = q.y + HEAD;
      if (b !== a && top > g && top <= p.y + STEP && Math.hypot(q.x - p.x, q.z - p.z) < RADIUS * 0.9) (g = top), (a.on = b);
    }
    return g;
  };

  /**
   * The Push button: both hands forward. It lands only on someone within reach, in front (you face where you
   * last steered) and at about your height; teammates are let through. A hit throws them about 3.7 m and
   * knocks you back a little; a miss throws you forward. Either way you are off balance for a moment.
   */
  const push = (a: Avatar, now: number) => {
    a.readyAt = now + COOLDOWN * 1000;
    a.punch = PUNCH;
    const pa = a.mesh.position;
    const fx = Math.sin(a.mesh.rotation.y);
    const fz = Math.cos(a.mesh.rotation.y);
    let hit = false;
    for (const b of avatars.values()) {
      if (b === a || (teamMode && b.team === a.team)) continue;
      const pb = b.mesh.position;
      const dx = pb.x - pa.x;
      const dz = pb.z - pa.z;
      const d = Math.hypot(dx, dz);
      if (d > REACH || d < 1e-4 || Math.abs(pb.y - pa.y) > 0.9 || (dx * fx + dz * fz) / d < CONE) continue;
      hit = true;
      Object.assign(b, { kx: (dx / d) * PUSH, kz: (dz / d) * PUSH, vx: 0, vz: 0, squash: 0.6, stagger: 0.5 });
      burst(pb.x - (dx / d) * 0.3, pb.y + 0.9, pb.z - (dz / d) * 0.3, 0xfff2a8, { n: 22, speed: 4, up: 2.5, life: 0.45 });
      ring(pb.x, pb.y, pb.z, 0xffffff, 1.6);
      shake = Math.max(shake, 0.6);
    }
    const k = hit ? -RECOIL : LUNGE;
    a.kx += fx * k;
    a.kz += fz * k;
    a.stagger = hit ? 0.3 : 0.45;
    if (!hit) burst(pa.x + fx * 0.6, pa.y + 0.9, pa.z + fz * 0.6, 0xffffff, { n: 6, speed: 1.5, up: 0.5, life: 0.3 });
  };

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

  /** Arms and legs: a walk cycle, arms up in the air, both hands out for a push, a wobble when dizzy, a squash on landing. */
  const animate = (a: Avatar, dt: number, t: number) => {
    const k = a.fig;
    const speed = Math.min(1, Math.hypot(a.vx, a.vz) / SPEED);
    a.walk += dt * (4 + speed * 9) * (speed > 0.05 ? 1 : 0);
    const sw = a.air ? 0 : Math.sin(a.walk) * 0.75 * speed;
    const ease = (cur: number, to: number) => cur + (to - cur) * Math.min(1, dt * 14);
    k.legL.rotation.x = ease(k.legL.rotation.x, a.air ? -0.5 : sw);
    k.legR.rotation.x = ease(k.legR.rotation.x, a.air ? 0.3 : -sw);
    let arm = a.air ? -2.6 : -sw * 0.9;
    if (a.punch > 0) arm = -Math.PI / 2 - 0.1 * Math.sin((1 - a.punch / PUNCH) * Math.PI);
    k.armL.rotation.x = a.punch > 0 ? arm : ease(k.armL.rotation.x, a.air ? -2.6 : sw * 0.9);
    k.armR.rotation.x = a.punch > 0 ? arm : ease(k.armR.rotation.x, arm);
    // off balance: arms out to the sides, windmilling; dizzy: the whole body sways
    const wob = Math.max(a.stagger * 2, a.daze);
    k.armL.rotation.z = ease(k.armL.rotation.z, wob > 0 ? -1.2 + Math.sin(t * 25) * 0.5 : 0);
    k.armR.rotation.z = ease(k.armR.rotation.z, wob > 0 ? 1.2 + Math.sin(t * 25 + 1) * 0.5 : 0);
    k.body.rotation.z = a.daze > 0 ? Math.sin(t * 9) * 0.2 : ease(k.body.rotation.z, a.stagger > 0 ? Math.sin(t * 20) * 0.12 : 0);
    k.body.position.y = a.air ? 0 : Math.abs(Math.sin(a.walk)) * 0.05 * speed;
    a.squash *= Math.exp(-9 * dt);
    a.mesh.scale.set(1 + a.squash * 0.25, 1 - a.squash * 0.35, 1 + a.squash * 0.25);
  };

  let lastSave = performance.now();
  const savePos = () => {
    for (const [id, a] of avatars) saved[id] = [+a.mesh.position.x.toFixed(2), +a.mesh.position.z.toFixed(2)];
    room.saveState({ pos: saved });
  };
  const eye = new THREE.Vector3();
  let secs = -1;
  st.onFrame((dt, t) => {
    const now = performance.now();
    if (finish && !over) {
      const el = Math.min(ROUND, (now - t0) / 1000);
      const left = Math.ceil(ROUND - el);
      if (left !== secs) {
        secs = left;
        clockText.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
        clock.classList.toggle("low", left <= 10);
      }
      st.hour(12 + (el / ROUND) * 12); // noon to midnight: the sun sets at 1:00 left
      for (const l of lamps) l.intensity = st.dark() * 5;
    }
    for (const a of avatars.values()) {
      if (a.wantPush && now >= a.readyAt && !over && a.daze <= 0) push(a, now);
      a.wantPush = false;
      a.daze = Math.max(0, a.daze - dt);
      a.stagger = Math.max(0, a.stagger - dt);
    }

    // the plates and the bridge
    PLATES.forEach((o, i) => {
      const down = [...avatars.values()].some((a) => !a.air && Math.abs(a.mesh.position.y - o.h) < 0.05 && gapTo(o, a.mesh.position.x, a.mesh.position.z) < 0.1);
      if (down && !pressed[i]) burst(o.x, o.h, o.z, 0xffd661, { n: 14, speed: 2, up: 1.5, life: 0.5 });
      pressed[i] = down;
      if (down) gateUntil = now + GATE_HOLD * 1000;
      const m = plateMeshes[i];
      if (m) m.position.y += ((down ? -0.12 : 0) - m.position.y) * Math.min(1, dt * 12);
    });
    gateF = THREE.MathUtils.clamp(gateF + (now < gateUntil ? dt / 0.6 : -dt / 0.5), 0, 1);
    if (gateMesh) gateMesh.scale.z = Math.max(0.001, smooth(gateF, 0, 1));

    // motion in small steps: a hard shove must not carry anyone through a thin wall, nor a slow frame drop anyone
    // through a beam (a frame may be a quarter second on a weak machine, and game time keeps up with the clock)
    const steps = Math.ceil(dt / 0.02);
    const h = dt / steps;
    for (let s = 0; s < steps; s++) {
      for (const a of avatars.values()) {
        const p = a.mesh.position;
        const ctl = a.daze > 0 || over ? 0 : 1;
        const grip = (a.air ? AIR : GRIP) * (a.stagger > 0 ? 0.2 : 1);
        const e = Math.min(1, grip * h);
        a.vx += (a.ix * SPEED * ctl - a.vx) * e;
        a.vz += (a.iz * SPEED * ctl - a.vz) * e;
        p.x += (a.vx + a.kx) * h;
        p.z += (a.vz + a.kz) * h;
        if (a.on) (p.x += (a.on.vx + a.on.kx) * h), (p.z += (a.on.vz + a.on.kz) * h); // ride along on a head
        const k = Math.exp(-DECAY * h);
        a.kx *= k;
        a.kz *= k;
        walls(p, gateF);
      }
      collide();
      for (const a of avatars.values()) {
        const p = a.mesh.position;
        const floorY = floorOf(a);
        if (a.jump && p.y <= floorY + 0.01 && !over && a.daze <= 0) {
          a.vy = JUMP;
          a.squash = -0.5;
          burst(p.x, p.y + 0.1, p.z, 0xfff3df, { n: 8, speed: 1.6, up: 0.6, life: 0.45 });
        }
        a.vy -= GRAVITY * h;
        p.y += a.vy * h;
        if (a.air) a.peak = Math.max(a.peak, p.y);
        if (p.y <= floorY) {
          const impact = -a.vy;
          if (a.air && impact > 5) {
            burst(p.x, floorY + 0.1, p.z, 0xfff3df, { n: Math.min(24, Math.round(impact * 1.5)), speed: 1.5 + impact * 0.2, up: 0.8, life: 0.5 });
            a.squash = Math.min(1, impact / 14);
            if (impact > 10) (shake = Math.max(shake, 0.5)), ring(p.x, floorY, p.z, 0xfff3df, 1.3);
            if (a.peak - floorY >= DAZE_FALL && !over) a.daze = DAZE; // a long fall: seeing stars for a moment
          }
          p.y = floorY;
          a.vy = 0;
          a.air = false;
          a.peak = p.y;
        } else if (p.y > floorY + 0.05) a.air = true;
      }
    }
    for (const [id, a] of avatars) {
      const p = a.mesh.position;
      a.jump = false; // a press only counts on the frame it lands in (no buffering: timing matters)
      a.shadow.position.set(p.x, floorAt(p.x, p.z, p.y, gateF) + 0.02, p.z);
      if (a.daze > 0 && Math.random() < dt * 10) burst(p.x, p.y + 2, p.z, 0xffd661, { n: 2, speed: 1.2, up: 0.3, life: 0.5 });
      if ((a.ix || a.iz) && a.daze <= 0) {
        const want = Math.atan2(a.ix, a.iz);
        const diff = Math.atan2(Math.sin(want - a.mesh.rotation.y), Math.cos(want - a.mesh.rotation.y));
        a.mesh.rotation.y += diff * Math.min(1, dt * 18);
      }
      a.punch = Math.max(0, a.punch - dt);
      animate(a, dt, t);
      eye.set(p.x, p.y + 0.9, p.z);
      const hidden = hides(camera.position, eye, gateF);
      for (const gm of a.ghosts) gm.visible = hidden;
      if (finish && !over)
        for (let i = coins.length - 1; i >= 0; i--) {
          const c = coins[i];
          if (Math.hypot(c.x - p.x, c.z - p.z) > RADIUS + 0.4 || Math.abs(c.y - p.y) > 0.9) continue;
          scene.remove(c.holder); // gone for the round: every coin is taken once
          coins.splice(i, 1);
          score.set(id, (score.get(id) ?? 0) + c.v);
          if (a.team >= 0) teamScore[a.team] += c.v;
          const col = COINS[c.v].color;
          burst(c.x, c.holder.position.y, c.z, col, { n: 10 + c.v * 2, speed: 2.5 + c.v * 0.15, up: 3, life: 0.8 });
          ring(c.x, c.y, c.z, col, 1 + c.v * 0.1);
          pop(c.x, c.holder.position.y + 0.8, c.z, `+${c.v}`, hex(tone(col).getHex()));
          drawHud();
        }
    }
    if (finish && !over && ((coins.length === 0 && avatars.size > 0) || now - t0 >= ROUND * 1000)) endRound();
    for (const c of coins) {
      c.holder.rotation.y += dt * 2.5;
      c.holder.position.y = c.y + 0.75 + Math.sin(t * 2 + c.x) * 0.08;
    }
    fx.update(dt);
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
    shake = Math.max(0, shake - dt * 2.5);
    camera.position.set(base.x + (Math.random() - 0.5) * shake * 0.5, base.y + (Math.random() - 0.5) * shake * 0.5, base.z);
    if (!finish && now - lastSave > 500) (lastSave = now), savePos();
  });

  return () => {
    gone = true;
    if (!finish) savePos(); // a mode switch rebuilds the lobby: everyone stays where they stood
    observer.disconnect();
    fx.dispose();
    st.dispose();
    hud.remove();
    clock.remove();
    root.querySelectorAll(".pop").forEach((e) => e.remove());
    delete (window as unknown as { __lcg?: object }).__lcg;
  };
}
