import * as THREE from "three";
import type { Feedback, InputState } from "../controls";
import { loadKit, tone } from "../kit";
import { buddy, type Buddy } from "../kit/buddy";
import { Particles } from "../kit/particles";
import { sfx } from "../kit/sfx";
import { stage } from "../kit/stage";
import { tag, type Tag } from "../kit/tag";
import type { Player, Room } from "../net";
import { TEAM_COLORS, TEAM_NAMES } from "./ayam-art";
import type { Cleanup, Finish, Options } from "./index";
import { SEAT_AT, boat as makeBoat, crate as makeCrate, junkParts, land, pier, piles, ship as makeShip, titi, village, water } from "./tambang-art";
import {
  AI_STOPS, BENCH_SEATS, BIG, BOOST, HALF_D, HALF_W, HULL_R, JUNK_R, LAND_X, LANE_X, RIVER_X1, SEATS, SHIP, TAMBING, TITI_SLOW, VILLAGES, VMAX, WAKE_FAST, WAKE_LIFE,
  berthAt, destination, end, flow, hullWalls, inBox, inWake, junkKind, junkX, nearestTambing, push, shipBox, shipGone, shipStart, steer, throwLimit, titiAt,
  type Hull, type Junk,
} from "./tambang-map";

const ROUND = 180;
const TILT = 0.5; // a little more top-down than Ayam Rush: the river is wide
const FOV = 30;
const DOCK_V = 1.5; // slower than this beside a tambing (or a swimmer) and you stop for them...
const DOCK_T = 0.4; // ...for this long
const SWIM_T = 12; // a swimmer waits this long for a boat, then swims to the nearest tambing
const WAIT_T = 25; // a customer on a tambing gives up after this
const BENCH_T = 20;
const BOOST_T = 1;
const BOOST_CD = 5;
const HON_CD = 3;
const HIT = 3; // m/s closing speed: a bump this hard throws the passengers of the boat that got hit
const JUNK_N = 40;
const AI_N = 3;
const SHIRTS = [0xf2727a, 0x5fd6a4, 0xffd661, 0x7fb8d8, 0xc9b6f2, 0xfff3df, 0xff9f43, 0xa8e06a];
const SPLASH = ["Byur!", "Splash!", "Alamak!", "Adoi!"];

interface Boat {
  hull: Hull;
  g: THREE.Group;
  bench2: THREE.Object3D;
  driver: Buddy;
  ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  who?: Player; // none for an AI taxi
  ai?: { to: number; wait: number; swerve: number };
  team: number;
  color: number; // what the bow and the ring say
  ix: number;
  iz: number;
  wantBoost: number;
  wantHon: number;
  boost: number;
  boostCd: number;
  honCd: number;
  wobble: number; // honked at: throttle eased
  foul: number; // rubbish round the propeller
  bench: number; // seconds of the extra bench left
  strain: number; // time over the turn limit
  hurt: number; // grace after a crash, so one bump is one throw
  wakeCd: number;
  titiCd: number;
  clump: boolean;
  hits: number[]; // when small rubbish was hit (three in 2 s foul the propeller)
  riders: Cust[];
  fare: number;
  trips: number;
  dockT: number;
  steady: number; // when the phone last got "Steady!"
  roll: number;
  pin: Tag;
  pinT: number;
  told: string;
}
interface Cust {
  fig: Buddy;
  tag: Tag;
  state: "wait" | "ride" | "fly" | "swim";
  at: number; // the tambing it waits at, or swims to
  to: number;
  fare: number;
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
  vy: number;
  t: number;
  boat?: Boat;
  wave: number;
}
interface Bit {
  kind: Junk;
  x: number;
  z: number;
  vx: number;
  vz: number;
  ry: number;
  spin: number;
  hitT: number;
  lastZ: number;
  checkT: number;
}

const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
const money = (n: number) => `B$${n.toFixed(2)}`;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];

/**
 * The river. With no `finish` it is the lobby: drive around, take customers, nothing counts. With `finish` it is a round of
 * 3 minutes; `opts.mode` "teams" splits the boats Biru / Kuning by join order and pools their fares. `finish` is called once at 0:00.
 */
export function river(root: HTMLElement, room: Room, finish: Finish | undefined, opts: Options): Cleanup {
  const st = stage(root);
  const { scene, camera } = st;
  const teams = opts.mode === "teams";
  const fx = new Particles(scene);
  const foam = new Particles(scene, { glow: false, size: 0.32, gravity: 5, drag: 1.5 });
  sfx.log.length = 0;
  let gone = false;
  let over = false;
  let quiet = false; // test hook: no random customers, rubbish, ships, crates or AI
  st.ground.position.y = -3;

  // --- the set ---
  const sea = water(scene);
  land(scene);
  VILLAGES.forEach((v, i) => scene.add(village(v, i + 1)));
  TAMBING.forEach((t) => scene.add(pier(t)));
  piles(scene, VILLAGES, TAMBING);
  titi(scene);
  TAMBING.forEach((t) => {
    const s = tag(1.25);
    s.set(t.name, hex(tone(t.color).getHex()));
    s.sprite.position.set(t.pier.x, 3.2, t.pier.z - t.pier.d / 2);
    scene.add(s.sprite);
  });
  // where your passengers want to go: a ring at the berth, in your colour
  const marks = TAMBING.map((t) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.85, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
    m.position.set(t.x, 0.12, t.z);
    m.visible = false;
    scene.add(m);
    return m;
  });
  // a pale pulse at every tambing where someone waits: customers are small from across the room
  const beacons = TAMBING.map((t) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(1.3, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: tone(0xfff3df), transparent: true, depthWrite: false }));
    m.position.set(t.x, 0.11, t.z);
    m.visible = false;
    scene.add(m);
    return m;
  });
  const kit = loadKit();
  kit
    .then((k) => {
      if (gone) return;
      const place = (x: number, z: number, ry = 0, s = 1) => new THREE.Matrix4().makeRotationY(ry).scale(new THREE.Vector3(s, s, s)).setPosition(x, 0.9, z);
      scene.add(k.many("tree", [-19, -11.5, -4, 4, 11.5, 19].map((z, i) => place(-33.1, z, i * 1.7, 0.9))));
      scene.add(k.many("lantern", [-12, -4, 4, 12].map((z) => place(-30.8, z))));
      scene.add(k.many("bush", [-21, -13.5, -6, 6, 13.5, 21].map((z, i) => place(-36.9, z + 1.5, i))));
    })
    .catch((e) => console.error("kit failed to load", e));

  // --- effects ---
  const v3 = new THREE.Vector3();
  const pop = (x: number, y: number, z: number, text: string, color: string) => {
    const v = new THREE.Vector3(x, y, z).project(camera);
    const el = document.createElement("b");
    el.className = "pop";
    el.textContent = text;
    el.style.cssText = `left:${(v.x * 0.5 + 0.5) * root.clientWidth}px;top:${(-v.y * 0.5 + 0.5) * root.clientHeight}px;color:${color}`;
    el.addEventListener("animationend", () => el.remove());
    root.append(el);
  };
  const splash = (x: number, z: number, n = 18) => foam.burst(v3.set(x, 0.1, z), tone(0xeaf6f4), { n, speed: 2.2, up: 3.2, life: 0.7 });

  // --- boats ---
  const boats: Boat[] = [];
  const byId = new Map<string, Boat>();
  const ringGeo = new THREE.RingGeometry(2.3, 2.7, 40).rotateX(-Math.PI / 2);
  const addBoat = (x: number, z: number, h: number, color: number, stripe: number, who?: Player, team = -1): Boat => {
    const { g, bench2 } = makeBoat(color, stripe);
    const driver = buddy({ shirt: who ? stripe : 0xb8c0c8, shorts: 0x4a4650, cap: who ? color : 0x3a3640 });
    driver.root.position.set(0, -0.02, -1.75);
    driver.legL.rotation.x = driver.legR.rotation.x = -1.45;
    driver.armR.rotation.x = -0.6;
    driver.root.scale.setScalar(0.85);
    g.add(driver.root);
    g.rotation.order = "YXZ";
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: tone(stripe), transparent: true, opacity: who ? 0.75 : 0, depthWrite: false }));
    ring.visible = !!who;
    const pin = tag(1.1);
    scene.add(g, ring, pin.sprite);
    const b: Boat = {
      hull: { x, z, h, vx: 0, vz: 0, w: 0 }, g, bench2, driver, ring, who, team, color,
      ix: 0, iz: 0, wantBoost: 0, wantHon: 0, boost: 0, boostCd: 0, honCd: 0, wobble: 0, foul: 0, bench: 0, strain: 0, hurt: 0, wakeCd: 0, titiCd: 0, clump: false, hits: [],
      riders: [], fare: 0, trips: 0, dockT: 0, steady: 0, roll: 0, pin, pinT: who ? 4 : 0, told: "",
    };
    boats.push(b);
    return b;
  };
  // players start in a column on the river, bows upstream; seats alternate team in team mode
  const addPlayer = (p: Player) => {
    if (byId.has(p.id) || (finish && !p.inRound)) return;
    const n = byId.size;
    const team = teams ? n % 2 : -1;
    const pc = tone(p.color).getHex();
    const b = addBoat(-22 + (n % 4) * 4.5, 10 + Math.floor(n / 4) * 6, Math.PI, team >= 0 ? TEAM_COLORS[team] : pc, pc, p, team);
    byId.set(p.id, b);
    sync(b);
  };
  const tell = (b: Boat, f: Feedback) => b.who && room.send(b.who, f);
  const seats = (b: Boat) => (b.bench > 0 ? BENCH_SEATS : SEATS);
  /** The phone: your colour, and whether Boost is ready (notes are sent as things happen). */
  const sync = (b: Boat) => {
    if (!b.who) return;
    const key = `${b.boostCd <= 0}`;
    if (key === b.told) return;
    const first = !b.told;
    b.told = key;
    tell(b, { label: { boost: b.boostCd <= 0 ? "Boost" : "…" }, ...(first ? { tint: hex(tone(b.color).getHex()) } : {}) });
  };
  for (const p of room.players.values()) addPlayer(p);
  room.onJoin = addPlayer;
  room.onInput = (p, d) => {
    const b = byId.get(p.id);
    const s = d as InputState | null;
    if (!b) return;
    if (s?.boost === true) b.wantBoost = 0.2; // latched: press and release can land in one frame
    if (s?.hon === true) b.wantHon = 0.2;
    const stick = s?.move;
    const v = (typeof stick === "object" ? stick : { x: 0, y: 0 }) as { x?: number; y?: number };
    if (typeof v.x !== "number" || typeof v.y !== "number" || !Number.isFinite(v.x) || !Number.isFinite(v.y)) return;
    const len = Math.hypot(v.x, v.y);
    const k = over ? 0 : len > 1 ? 1 / len : 1; // untrusted: clamp to unit length
    b.ix = v.x * k;
    b.iz = v.y * k;
  };
  // the AI taxis: grey, they shuttle between the open berths
  const ais: Boat[] = [];
  for (let i = 0; i < AI_N; i++) {
    const at = AI_STOPS[(i * 3) % AI_STOPS.length];
    const b = addBoat(TAMBING[at].x, TAMBING[at].z, TAMBING[at].face > 0 ? Math.PI / 2 : -Math.PI / 2, 0xd8dde2, 0x3a3640);
    b.ai = { to: pick(AI_STOPS.filter((s) => s !== at)), wait: i * 1.5, swerve: 0 };
    ais.push(b);
  }

  // --- customers ---
  const custs: Cust[] = [];
  const spawnCust = (at: number, to = destination(at, Math.random())) => {
    const fig = buddy({ shirt: pick(SHIRTS), shorts: pick([0x4a4650, 0x6b5a45, 0x2f5fa8]), skin: pick([0xd09468, 0xb97a55, 0xe0a87a]) });
    fig.root.scale.setScalar(0.8);
    const t = tag(1.6);
    scene.add(fig.root, t.sprite);
    const c: Cust = { fig, tag: t, state: "wait", at, to, fare: 0, x: 0, z: 0, y: 0, vx: 0, vz: 0, vy: 0, t: 0, wave: 0 };
    const a = TAMBING[at];
    const b = TAMBING[to];
    c.fare = Math.round((1 + Math.hypot(b.x - a.x, b.z - a.z) / 10) * 2) / 2;
    custs.push(c);
    return c;
  };
  const dropCust = (c: Cust) => {
    c.fig.root.removeFromParent();
    c.tag.sprite.removeFromParent();
    c.tag.sprite.material.map?.dispose();
    c.tag.sprite.material.dispose();
    custs.splice(custs.indexOf(c), 1);
  };
  const board = (b: Boat, c: Cust) => {
    c.state = "ride";
    c.boat = b;
    c.fig.root.removeFromParent();
    b.g.add(c.fig.root);
    c.fig.root.scale.setScalar(0.75);
    c.fig.legL.rotation.x = c.fig.legR.rotation.x = -1.45;
    c.fig.armL.rotation.x = c.fig.armR.rotation.x = 0;
    b.riders.push(c);
    sfx.play("ding", { pitch: 1.3 });
    tell(b, { note: `→ ${TAMBING[c.to].name}` });
  };
  /** Throw `n` passengers (the last aboard first) over the side toward dx, dz. */
  const throwOut = (b: Boat, n: number, dx: number, dz: number) => {
    const out = b.riders.splice(Math.max(0, b.riders.length - n));
    if (!out.length) return;
    for (const c of out) {
      c.fig.root.getWorldPosition(v3);
      c.fig.root.removeFromParent();
      scene.add(c.fig.root);
      c.fig.root.scale.setScalar(0.8);
      c.fig.root.rotation.set(0, Math.random() * 6, 0);
      Object.assign(c, { state: "fly", boat: undefined, x: v3.x, z: v3.z, y: 0.9, vx: b.hull.vx * 0.4 + dx * rand(2.5, 4) + rand(-1, 1), vz: b.hull.vz * 0.4 + dz * rand(2.5, 4) + rand(-1, 1), vy: rand(3.5, 5), t: 0 });
    }
    pop(b.hull.x, 2, b.hull.z, pick(SPLASH), "#cfe6ff");
    sfx.play("whoosh");
    tell(b, { note: out.length > 1 ? `${out.length} overboard!` : "Overboard!", buzz: 180 });
  };
  let nextCust = 1;
  const maxWait = () => Math.max(3, byId.size + 2);

  // --- rubbish ---
  const parts = junkParts();
  const KINDS = Object.keys(parts) as Junk[];
  const junkMesh = new Map<Junk, THREE.InstancedMesh>();
  for (const k of KINDS) {
    const m = new THREE.InstancedMesh(parts[k].geo, parts[k].mat, JUNK_N + 10);
    m.count = 0;
    m.castShadow = k === "log" || k === "drum";
    m.frustumCulled = false;
    scene.add(m);
    junkMesh.set(k, m);
  }
  const junk: Bit[] = [];
  const addJunk = (kind: Junk, x: number, z: number) => junk.push({ kind, x, z, vx: 0, vz: 0, ry: Math.random() * 6, spin: rand(-0.3, 0.3), hitT: 0, lastZ: z, checkT: 6 });
  const resetJunk = (j: Bit) => Object.assign(j, { x: junkX(Math.random()), z: -HALF_D + JUNK_R[j.kind] + 0.1, vx: 0, vz: 0, lastZ: -HALF_D, checkT: 6 });
  for (let i = 0; i < JUNK_N; i++) {
    let x = 0;
    let z = 0;
    for (let k = 0; k < 20; k++) {
      x = rand(LAND_X + 2, HALF_W - 1);
      z = rand(-HALF_D + 1, HALF_D - 1);
      const p = { x, z };
      if (!push(p, 1.4)) break;
    }
    addJunk(junkKind(Math.random()), x, z);
  }
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v3b = new THREE.Vector3();
  const big = new THREE.Vector3(1.5, 1.5, 1.5); // drawn a bit larger than it bumps: readable from across the room

  // --- the cruise ship and its wake ---
  const liner = makeShip();
  liner.visible = false;
  scene.add(liner);
  const ship = { on: false, z: 0, dir: 1, next: 22, warn: 0 };
  const wakes: { z: number; age: number; m: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> }[] = [];
  const wakeGeo = new THREE.PlaneGeometry(1, 1.4).rotateX(-Math.PI / 2);
  let wakeT = 0;
  const warnMat = new THREE.MeshBasicMaterial({ color: tone(0xff5a5a), transparent: true, opacity: 0.5, depthWrite: false });
  const warnMesh = new THREE.Mesh(new THREE.PlaneGeometry(SHIP.wid, 6).rotateX(-Math.PI / 2), warnMat);
  warnMesh.visible = false;
  scene.add(warnMesh);
  const sailShip = (dir: number) => {
    Object.assign(ship, { on: true, dir, z: shipStart(dir), warn: 0 });
    liner.visible = true;
    liner.rotation.y = dir > 0 ? 0 : Math.PI;
  };
  const warnShip = (dir: number) => {
    ship.dir = dir;
    ship.warn = 3;
    warnMesh.visible = true;
    warnMesh.position.set(LANE_X, 0.13, -dir * (HALF_D - 3));
    sfx.play("horn", { pitch: 0.45, vol: 1.2 });
    pop(LANE_X, 2, -dir * (HALF_D - 4), "Kapal! Ship!", "#ff9a9a");
  };

  // --- the extra bench ---
  const box = makeCrate();
  box.visible = false;
  scene.add(box);
  const crateTag = tag(0.8);
  crateTag.set("+2 seats", "#ffd661");
  crateTag.sprite.visible = false;
  scene.add(crateTag.sprite);
  const bench = { on: false, x: 0, z: 0, next: rand(12, 18) };
  const placeCrate = (x: number, z: number) => {
    Object.assign(bench, { on: true, x, z });
    box.visible = crateTag.sprite.visible = true;
    box.position.set(x, 0, z);
    crateTag.sprite.position.set(x, 1.8, z);
  };

  // --- HUD and clock ---
  const hud = document.createElement("div");
  hud.className = "hud";
  hud.style.cssText = "top:0.5rem;right:auto;left:50%;transform:translateX(-50%);display:flex;flex-wrap:wrap;justify-content:center;gap:0.2rem 1.4rem;max-width:92%;min-width:0;padding:0.4rem 1rem"; // a strip over the far bank: it hides no tambing
  const clock = document.createElement("div");
  clock.className = "clock";
  clock.innerHTML = "<b>3:00</b>";
  const clockText = clock.querySelector("b")!;
  let hudKey = "";
  const drawHud = () => {
    const players = boats.filter((b) => b.who).sort((a, b) => b.fare - a.fare);
    const key = players.map((b) => `${b.who!.name}${b.fare}`).join("|");
    if (key === hudKey) return;
    hudKey = key;
    const row = (color: string, label: string, val: string, cls = "") => {
      const r = document.createElement("div");
      r.className = cls;
      const dot = document.createElement("i");
      dot.style.background = color;
      const name = document.createElement("span");
      name.textContent = label; // phone names are untrusted: textContent only
      const v = document.createElement("b");
      v.textContent = val;
      r.append(dot, name, v);
      return r;
    };
    const rows: HTMLElement[] = [];
    if (teams)
      TEAM_NAMES.forEach((n, t) => {
        rows.push(row(hex(tone(TEAM_COLORS[t]).getHex()), `Team ${n}`, money(teamFare(t)), "team"));
      });
    else for (const b of players) rows.push(row(b.who!.color, b.who!.name, money(b.fare)));
    hud.replaceChildren(...rows);
  };
  const teamFare = (t: number) => boats.filter((b) => b.who && b.team === t).reduce((s, b) => s + b.fare, 0);
  let t0 = performance.now();
  if (finish) {
    root.append(hud);
    document.querySelector(".topbar .slot")?.prepend(clock);
    drawHud();
  }

  // --- camera: the four corners of the field fill the screen ---
  const corners = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => new THREE.Vector3(sx * HALF_W, 0, sz * HALF_D)));
  const aim = new THREE.Vector3(0, 0.5, 0);
  const camBase = new THREE.Vector3();
  const setCam = (dist: number) => {
    camera.position.set(0, aim.y + dist * Math.cos(TILT), dist * Math.sin(TILT));
    camera.lookAt(aim);
    camera.updateMatrixWorld();
  };
  const extent = () => {
    const r = [1e9, -1e9, 1e9, -1e9];
    for (const c of corners) {
      v3.copy(c).project(camera);
      r[0] = Math.min(r[0], v3.x);
      r[1] = Math.max(r[1], v3.x);
      r[2] = Math.min(r[2], v3.y);
      r[3] = Math.max(r[3], v3.y);
    }
    return r;
  };
  const fit = () => {
    camera.fov = FOV;
    camera.updateProjectionMatrix();
    let lo = 5;
    let hi = 400;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      setCam(mid);
      const r = extent();
      if ((r[1] - r[0]) / 2 < 1 && (r[3] - r[2]) / 2 < 1) hi = mid;
      else lo = mid;
    }
    setCam(hi);
    const r = extent();
    camera.projectionMatrix.elements[8] = (r[0] + r[1]) / 2;
    camera.projectionMatrix.elements[9] = (r[2] + r[3]) / 2;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camBase.copy(camera.position);
  };
  const observer = new ResizeObserver(fit);
  observer.observe(root);
  fit();

  // --- rules ---
  const speedOf = (b: Boat) => Math.hypot(b.hull.vx, b.hull.vz);
  const rival = (a: Boat, b: Boat) => !(teams && a.who && b.who && a.team === b.team);

  const honk = (b: Boat) => {
    b.honCd = HON_CD;
    sfx.play("horn", { pitch: 1.2 });
    const fx0 = Math.sin(b.hull.h);
    const fz0 = Math.cos(b.hull.h);
    fx.burst(v3.set(b.hull.x + fx0 * 2.4, 1, b.hull.z + fz0 * 2.4), tone(0xffd661), { n: 10, speed: 3, up: 0.5, life: 0.4 });
    for (const o of boats) {
      if (o === b) continue;
      const dx = o.hull.x - b.hull.x;
      const dz = o.hull.z - b.hull.z;
      const d = Math.hypot(dx, dz);
      if (d > 12 || (dx * fx0 + dz * fz0) / (d || 1) < Math.cos(0.6)) continue;
      if (o.ai) o.ai.swerve = 1.2;
      else if (rival(b, o)) (o.wobble = 0.5), tell(o, { note: "Hon! Hon!", buzz: 40 });
    }
    for (const c of custs) if (c.state === "wait" && Math.hypot(TAMBING[c.at].x - b.hull.x, TAMBING[c.at].z - b.hull.z) < 14) c.wave = 1.5;
  };

  /** Where an AI taxi steers: to its next stop, slowing in; it waits for a passing ship and swerves when honked at. */
  const aiStick = (b: Boat, h: number): [number, number] => {
    const ai = b.ai!;
    if (ai.wait > 0) return (ai.wait -= h), [0, 0];
    const t = TAMBING[ai.to];
    const dx = t.x - b.hull.x;
    const dz = t.z - b.hull.z;
    const d = Math.hypot(dx, dz);
    if (d < 1.6) {
      ai.wait = rand(2, 4);
      ai.to = pick(AI_STOPS.filter((s) => s !== ai.to));
      return [0, 0];
    }
    // a ship in the lane ahead: hold back until it has passed
    if (ship.on && Math.sign(t.x - LANE_X) !== Math.sign(b.hull.x - LANE_X) && Math.abs(b.hull.x - LANE_X) < 12 && Math.abs(b.hull.x - LANE_X) > 5 && Math.abs(ship.z - b.hull.z) < SHIP.len / 2 + 8) return [0, 0];
    let a = Math.atan2(dx, dz);
    let thr = d < 7 ? 0.3 : 0.65;
    if (ai.swerve > 0) (ai.swerve -= h), (a += 1.2), (thr = 0.4);
    return [Math.sin(a) * thr, Math.cos(a) * thr];
  };

  const stepBoat = (b: Boat, h: number) => {
    let [ix, iz] = b.ai ? aiStick(b, h) : [b.ix, b.iz];
    if (over) ix = iz = 0;
    let top = b.boost > 0 ? BOOST : VMAX;
    if (b.wobble > 0) top *= 0.5;
    if (b.clump) top *= 0.4;
    if (b.foul > 0) top = 0;
    const lat = steer(b.hull, ix, iz, top, h);
    const hx = b.hull;
    // the ship: a moving wall that throws everyone aboard
    if (ship.on) {
      const sb = shipBox(ship.z);
      if ((inBox(sb, end(hx, 1).x, end(hx, 1).z, HULL_R) || inBox(sb, end(hx, -1).x, end(hx, -1).z, HULL_R)) && b.hurt <= 0) {
        b.hurt = 1.5;
        const s = Math.sign(hx.x - LANE_X) || 1;
        hx.vx += s * 5;
        throwOut(b, b.riders.length, s, 0);
        sfx.play("crash");
        shake = Math.max(shake, 0.3);
      }
    }
    hullWalls(hx, ship.on ? [shipBox(ship.z)] : []);
    const v = speedOf(b);
    // a low titi: duck and pass slowly, or hit it
    if (titiAt(hx.x, hx.z) && v > TITI_SLOW && b.titiCd <= 0) {
      b.titiCd = 1.2;
      hx.vx *= -0.3;
      hx.vz *= -0.3;
      sfx.play("bonk");
      pop(hx.x, 2.2, hx.z, "Dush! Too fast!", "#ffd661");
      throwOut(b, 1, -Math.sin(hx.h), -Math.cos(hx.h));
    }
    // too hard a turn for the passengers
    if (b.riders.length) {
      const lim = throwLimit(b.riders.length, b.boost > 0);
      const now = performance.now();
      if (lat > lim * 0.8 && now - b.steady > 1200) (b.steady = now), tell(b, { note: "Steady!", buzz: 30 });
      b.strain = lat > lim ? b.strain + h : Math.max(Math.min(b.strain, 0), b.strain - h * 2);
      if (lat > lim * 0.8) b.roll = Math.max(-0.35, Math.min(0.35, b.roll - Math.sign(hx.w) * h * 1.5));
      if (b.strain > 0.3) {
        b.strain = -0.2; // the next one goes 0.5 s later if you keep it up
        const s = Math.sign(hx.w) || 1;
        throwOut(b, 1, -Math.cos(hx.h) * s, Math.sin(hx.h) * s);
      }
    } else b.strain = 0;
    // a wake crossed fast
    if (b.wakeCd <= 0 && Math.abs(hx.vz) > WAKE_FAST && wakes.some((w) => w.age < WAKE_LIFE && inWake(w.z, w.age, hx.x, hx.z))) {
      b.wakeCd = 1.5;
      b.roll = 0.4 * (Math.random() < 0.5 ? -1 : 1);
      splash(hx.x, hx.z, 24);
      sfx.play("splash");
      if (b.riders.length) throwOut(b, 1, Math.cos(hx.h), -Math.sin(hx.h));
    }
  };

  /** Two boats touching: pushed apart; a hard bump throws the passengers of whichever got hit (both in a head-on). */
  const bumpBoats = (a: Boat, b: Boat) => {
    const R = HULL_R * 2;
    let best: { d: number; nx: number; nz: number } | undefined;
    for (const s1 of [1, -1])
      for (const s2 of [1, -1]) {
        const c1 = end(a.hull, s1);
        const c2 = end(b.hull, s2);
        const d = Math.hypot(c2.x - c1.x, c2.z - c1.z);
        if (d < R && (!best || d < best.d)) best = { d, nx: (c2.x - c1.x) / (d || 1), nz: (c2.z - c1.z) / (d || 1) };
      }
    if (!best) return;
    const { nx, nz } = best;
    const sep = (R - best.d) / 2;
    a.hull.x -= nx * sep;
    a.hull.z -= nz * sep;
    b.hull.x += nx * sep;
    b.hull.z += nz * sep;
    const appA = a.hull.vx * nx + a.hull.vz * nz;
    const appB = -(b.hull.vx * nx + b.hull.vz * nz);
    const rel = appA + appB;
    if (rel <= 0) return;
    const j = rel * 0.65;
    a.hull.vx -= nx * j;
    a.hull.vz -= nz * j;
    b.hull.vx += nx * j;
    b.hull.vz += nz * j;
    if (rel < HIT || a.hurt > 0 || b.hurt > 0) return;
    a.hurt = b.hurt = 0.8;
    sfx.play("crash", { vol: Math.min(1, rel / 8) });
    fx.burst(v3.set((a.hull.x + b.hull.x) / 2, 0.8, (a.hull.z + b.hull.z) / 2), tone(0xffd661), { n: 14, speed: 3, up: 1.5, life: 0.5 });
    if (!rival(a, b)) return;
    const victims = appA > 1.5 && appB > 1.5 ? [a, b] : [appA < appB ? a : b];
    for (const v of victims) {
      const s = v === a ? -1 : 1;
      v.hull.w += (Math.random() < 0.5 ? -1 : 1) * 2;
      throwOut(v, v.riders.length, nx * s, nz * s);
    }
  };

  const endRound = () => {
    if (!finish || over) return;
    over = true;
    sfx.play("fanfare");
    const players = boats.filter((b) => b.who);
    if (teams) {
      const tf = [teamFare(0), teamFare(1)];
      const best = Math.max(...tf);
      players.sort((x, y) => tf[y.team] - tf[x.team] || y.fare - x.fare);
      finish(
        players.map((b) => ({ id: b.who!.id, detail: `${money(b.fare)} · ${b.trips} trip${b.trips === 1 ? "" : "s"} · ${TEAM_NAMES[b.team]}`, winner: tf[b.team] === best })),
        tf[0] === tf[1] ? `Both teams ${money(best)}: a draw!` : `Team ${TEAM_NAMES[tf.indexOf(best)]} wins! ${money(best)} to ${money(Math.min(...tf))}`,
      );
    } else {
      players.sort((x, y) => y.fare - x.fare || y.trips - x.trips);
      const best = players[0]?.fare ?? 0;
      finish(players.map((b) => ({ id: b.who!.id, detail: `${money(b.fare)} · ${b.trips} trip${b.trips === 1 ? "" : "s"}`, winner: b.fare === best })));
    }
  };

  // --- the frame ---
  let secs = -1;
  let calls = 0;
  let shake = 0;
  st.renderer.info.autoReset = false;
  st.onFrame((dt, t) => {
    const now = performance.now();
    calls = st.renderer.info.render.calls;
    st.renderer.info.reset();
    sea.update(t);
    if (finish && !over) {
      const el = Math.min(ROUND, (now - t0) / 1000);
      const left = Math.ceil(ROUND - el);
      if (left !== secs) {
        secs = left;
        clockText.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
        clock.classList.toggle("low", left <= 10);
        if (left <= 10 && left > 0) sfx.play("tick", { pitch: left <= 3 ? 1.5 : 1 });
      }
      st.hour(9 + (el / ROUND) * 9.3); // morning to a golden sunset
      if (now - t0 >= ROUND * 1000) endRound();
    } else if (!finish) st.hour(10.5);

    // buttons and timers
    for (const b of boats) {
      if (b.wantBoost > 0 && b.boostCd <= 0 && !over) {
        b.wantBoost = 0;
        b.boost = BOOST_T;
        b.boostCd = BOOST_CD;
        sfx.play("whoosh", { pitch: 0.7 });
      }
      if (b.wantHon > 0 && b.honCd <= 0 && !over) (b.wantHon = 0), honk(b);
      b.wantBoost -= dt; // a press waits a moment for the cooldown, then is forgotten
      b.wantHon -= dt;
      b.boost = Math.max(0, b.boost - dt);
      b.boostCd = Math.max(0, b.boostCd - dt);
      b.honCd = Math.max(0, b.honCd - dt);
      b.wobble = Math.max(0, b.wobble - dt);
      b.foul = Math.max(0, b.foul - dt);
      b.hurt = Math.max(0, b.hurt - dt);
      b.wakeCd = Math.max(0, b.wakeCd - dt);
      b.titiCd = Math.max(0, b.titiCd - dt);
      if (b.bench > 0) {
        b.bench = Math.max(0, b.bench - dt);
        if (b.bench === 0) tell(b, { note: "Extra bench gone" });
      }
      b.bench2.visible = b.bench > 0 || b.riders.length > SEATS;
      b.clump = junk.some((j) => j.kind === "clump" && Math.hypot(j.x - b.hull.x, j.z - b.hull.z) < JUNK_R.clump + 0.6);
      if (b.ai) b.g.visible = !quiet;
    }
    // physics in small steps: boats, walls, bumps
    const n = Math.ceil(dt / 0.02);
    const h = dt / n;
    const live = boats.filter((b) => !b.ai || !quiet);
    for (let s = 0; s < n; s++) {
      for (const b of live) stepBoat(b, h);
      for (let i = 0; i < live.length; i++) for (let k = i + 1; k < live.length; k++) bumpBoats(live[i], live[k]);
    }

    // berths: stop beside a tambing to drop off and pick up
    for (const b of boats) {
      if (!b.who) continue;
      const v = speedOf(b);
      const at = v < DOCK_V ? berthAt(b.hull.x, b.hull.z) : -1;
      b.dockT = at >= 0 ? b.dockT + dt : 0;
      if (at >= 0 && b.dockT >= DOCK_T) {
        const full = b.riders.length === BENCH_SEATS;
        for (const c of b.riders.filter((c) => c.to === at)) {
          const pay = c.fare + (full ? 1 : 0);
          b.fare += pay;
          b.trips++;
          b.riders.splice(b.riders.indexOf(c), 1);
          c.fig.root.getWorldPosition(v3);
          fx.burst(v3.setY(1.2), tone(b.color), { n: 22, speed: 2.5, up: 2.5, life: 0.8 });
          pop(TAMBING[at].x, 2.4, TAMBING[at].z, `+${money(pay)}`, b.who.color);
          sfx.play("ding");
          tell(b, { note: `+${money(pay)}`, buzz: 60 });
          dropCust(c);
        }
        for (const c of custs.filter((c) => c.state === "wait" && c.at === at)) if (b.riders.length < seats(b)) board(b, c);
      }
      // a swimmer beside a slow boat climbs in
      if (v < DOCK_V + 0.3)
        for (const c of custs) if (c.state === "swim" && b.riders.length < seats(b) && Math.hypot(c.x - b.hull.x, c.z - b.hull.z) < 2.4) board(b, c), pop(c.x, 1.8, c.z, "Naik!", b.who.color);
      // the extra bench
      if (bench.on && Math.hypot(bench.x - b.hull.x, bench.z - b.hull.z) < 2) {
        bench.on = false;
        box.visible = crateTag.sprite.visible = false;
        bench.next = rand(25, 35);
        b.bench = BENCH_T;
        sfx.play("pop");
        fx.burst(v3.set(bench.x, 1, bench.z), tone(0xffd661), { n: 30, speed: 3, up: 3, life: 0.9 });
        pop(bench.x, 2, bench.z, "+2 seats!", "#ffd661");
        tell(b, { note: "4 seats for 20 s!", buzz: 80 });
      }
      sync(b);
    }

    // customers: wait, ride, fly, swim
    nextCust -= dt;
    if (nextCust <= 0 && !quiet) {
      nextCust = rand(2, 4);
      const waiting = custs.filter((c) => c.state === "wait").length;
      const free = TAMBING.map((_, i) => i).filter((i) => !custs.some((c) => c.state === "wait" && c.at === i));
      if (waiting < maxWait() && free.length) spawnCust(pick(free));
    }
    for (const c of [...custs]) {
      c.t += dt;
      c.wave = Math.max(0, c.wave - dt);
      const f = c.fig;
      if (c.state === "wait") {
        const tb = TAMBING[c.at];
        const k = custs.filter((o) => o.state === "wait" && o.at === c.at).indexOf(c);
        c.x = tb.pier.x + tb.face * 0.35 - tb.face * k * 0.55;
        c.z = tb.pier.z + 0.3 - k * 0.25;
        f.root.position.set(c.x, 0.87, c.z);
        f.root.rotation.y = tb.face > 0 ? Math.PI / 2 : -Math.PI / 2;
        const wave = c.wave > 0 || Math.sin(t * 2 + c.at) > 0.6;
        f.armR.rotation.x = wave ? -2.7 + Math.sin(t * 14) * 0.3 : 0;
        f.armR.rotation.z = wave ? 0.3 : 0;
        if (!quiet && c.t > WAIT_T) {
          fx.burst(v3.set(c.x, 1.5, c.z), tone(0xb8c0c8), { n: 8, speed: 1, up: 1, life: 0.5 });
          dropCust(c);
          continue;
        }
      } else if (c.state === "ride") {
        const i = c.boat!.riders.indexOf(c);
        const [sx, sz] = SEAT_AT[Math.min(i, 3)];
        f.root.position.set(sx, 0.08, sz);
        f.root.rotation.set(0, 0, 0);
        f.armL.rotation.x = f.armR.rotation.x = c.boat!.riders.length && c.boat!.roll ? -2.6 : 0; // hands up in a lurch
      } else if (c.state === "fly") {
        c.vy -= 14 * dt;
        c.x += c.vx * dt;
        c.z += c.vz * dt;
        c.y += c.vy * dt;
        push(c, 0.3);
        f.root.position.set(c.x, c.y, c.z);
        f.root.rotation.x += dt * 9;
        f.armL.rotation.x = f.armR.rotation.x = -2.8;
        if (c.y < -0.85 && c.vy < 0) {
          c.state = "swim";
          c.t = 0;
          f.root.rotation.set(0, Math.random() * 6, 0);
          splash(c.x, c.z);
          sfx.play("splash");
        }
      } else {
        // swim: drift with the current, wave; after a while swim for the nearest tambing and wait there
        if (c.t < SWIM_T) c.z += flow(c.x) * 0.5 * dt;
        else {
          c.at = nearestTambing(c.x, c.z);
          const tb = TAMBING[c.at];
          const d = Math.hypot(tb.x - c.x, tb.z - c.z);
          if (d < 1) {
            c.state = "wait";
            c.t = 0;
            f.legL.rotation.x = f.legR.rotation.x = 0;
            continue;
          }
          c.x += ((tb.x - c.x) / d) * 1.3 * dt;
          c.z += ((tb.z - c.z) / d) * 1.3 * dt;
          f.root.rotation.y = Math.atan2(tb.x - c.x, tb.z - c.z);
        }
        push(c, 0.4);
        f.root.position.set(c.x, -0.95 + Math.sin(t * 3 + c.x) * 0.06, c.z);
        f.armL.rotation.x = -2.6 + Math.sin(t * 9) * 0.5;
        f.armR.rotation.x = -2.6 - Math.sin(t * 9) * 0.5;
        if (Math.random() < dt * 2) foam.burst(v3.set(c.x, 0.05, c.z), tone(0xeaf6f4), { n: 2, speed: 0.6, up: 0.6, life: 0.4 });
      }
      // the tag: where they want to go (waiting and swimming only: riders' stops are the rings)
      const show = c.state === "wait" || c.state === "swim";
      c.tag.sprite.visible = show;
      if (show) {
        c.tag.set(`${TAMBING[c.to].name} $${c.fare}`, hex(tone(TAMBING[c.to].color).getHex()));
        c.tag.sprite.position.set(c.x, c.state === "swim" ? 1.6 : 3.4, c.z);
      }
    }
    beacons.forEach((m, i) => {
      m.visible = custs.some((c) => c.state === "wait" && c.at === i);
      if (m.visible) m.material.opacity = 0.25 + 0.2 * Math.sin(t * 4 + i);
    });
    // rings at your passengers' stops
    marks.forEach((m, i) => {
      const b = boats.find((b) => b.riders.some((c) => c.to === i));
      m.visible = !!b;
      if (b) m.material.color.copy(tone(b.color)), m.scale.setScalar(1 + 0.1 * Math.sin(t * 6)), (m.material.opacity = 0.6 + 0.3 * Math.sin(t * 6));
    });

    // rubbish: drifts down, piles up among the villages, comes back upstream
    for (const j of junk) {
      const damp = Math.exp(-1.6 * dt);
      j.vx *= damp;
      j.vz *= damp;
      j.x += j.vx * dt;
      j.z += (j.vz + flow(j.x)) * dt;
      j.ry += j.spin * dt;
      push(j, JUNK_R[j.kind]);
      j.checkT -= dt;
      if (j.z >= HALF_D - JUNK_R[j.kind] - 0.05) resetJunk(j);
      else if (j.checkT <= 0) {
        if (j.z - j.lastZ < 0.3 && Math.random() < 0.4) resetJunk(j); // stuck against a deck for a while: some of it goes
        j.lastZ = j.z;
        j.checkT = 6;
      }
    }
    for (const b of live) {
      const v = speedOf(b);
      const bow = end(b.hull, 1);
      for (const j of junk) {
        if (j.kind === "clump") continue;
        const r = JUNK_R[j.kind];
        const near = [bow, end(b.hull, -1)].find((c) => Math.hypot(j.x - c.x, j.z - c.z) < HULL_R + r);
        if (!near) continue;
        const d = Math.hypot(j.x - near.x, j.z - near.z) || 1;
        const nx = (j.x - near.x) / d;
        const nz = (j.z - near.z) / d;
        j.x = near.x + nx * (HULL_R + r);
        j.z = near.z + nz * (HULL_R + r);
        j.vx = b.hull.vx * 0.7 + nx * 1.2;
        j.vz = b.hull.vz * 0.7 + nz * 1.2;
        if (now - j.hitT < 600) continue;
        j.hitT = now;
        if (BIG.has(j.kind)) {
          if (v > 4 && b.hurt <= 0) {
            b.hurt = 0.8;
            b.hull.w += (Math.random() < 0.5 ? -1 : 1) * 3;
            b.hull.vx *= 0.3;
            b.hull.vz *= 0.3;
            sfx.play("thud");
            splash(j.x, j.z, 20);
            pop(j.x, 1.8, j.z, "Bonk!", "#ffd661");
            throwOut(b, 1, nx, nz);
          } else {
            b.hull.vx *= 0.7;
            b.hull.vz *= 0.7;
          }
        } else if (b.who) {
          b.hull.vx *= 0.94;
          b.hull.vz *= 0.94;
          b.hits = [...b.hits.filter((x) => now - x < 2000), now];
          if (b.hits.length >= 3) {
            b.hits = [];
            b.foul = 1;
            sfx.play("squelch");
            pop(b.hull.x, 2, b.hull.z, "Prop fouled!", "#c9e6a0");
            tell(b, { note: "Prop fouled!", buzz: 100 });
          }
        }
      }
    }
    const count = new Map<Junk, number>();
    for (const [i, j] of junk.entries()) {
      const m = junkMesh.get(j.kind)!;
      const k = count.get(j.kind) ?? 0;
      count.set(j.kind, k + 1);
      m.setMatrixAt(k, m4.compose(v3.set(j.x, 0.04 + Math.sin(t * 1.6 + i) * 0.04, j.z), q.setFromEuler(e.set(Math.sin(t + i) * 0.08, j.ry, 0)), j.kind === "clump" ? v3b.set(1, 1, 1) : big));
    }
    for (const [k, m] of junkMesh) (m.count = count.get(k) ?? 0), (m.instanceMatrix.needsUpdate = true);

    // the ship: a warning, then it sails through, leaving a wake
    if (!quiet && !ship.on && ship.warn <= 0) {
      ship.next -= dt;
      if (ship.next <= 0) warnShip(-ship.dir || 1);
    }
    if (ship.warn > 0) {
      ship.warn -= dt;
      warnMat.opacity = 0.25 + 0.3 * Math.abs(Math.sin(t * 10));
      if (ship.warn <= 0) (warnMesh.visible = false), sailShip(ship.dir);
    }
    if (ship.on) {
      ship.z += ship.dir * SHIP.v * dt;
      liner.position.set(LANE_X, Math.sin(t * 0.8) * 0.04, ship.z);
      wakeT -= dt;
      if (wakeT <= 0) {
        wakeT = 0.35;
        const m = new THREE.Mesh(wakeGeo, new THREE.MeshBasicMaterial({ color: tone(0xf4fbfa), transparent: true, depthWrite: false }));
        const wz = ship.z - ship.dir * (SHIP.len / 2);
        if (Math.abs(wz) < HALF_D) {
          scene.add(m);
          wakes.push({ z: wz, age: 0, m });
        }
      }
      if (Math.random() < dt * 20) foam.burst(v3.set(LANE_X + rand(-3, 3), 0.1, ship.z + ship.dir * (SHIP.len / 2 - 1)), tone(0xeaf6f4), { n: 3, speed: 1.5, up: 1.5, life: 0.6 });
      if (shipGone(ship.z, ship.dir)) {
        ship.on = false;
        liner.visible = false;
        ship.next = rand(40, 60);
      }
    }
    for (let i = wakes.length - 1; i >= 0; i--) {
      const w = wakes[i];
      w.age += dt;
      w.m.position.set(LANE_X, 0.1, w.z);
      w.m.scale.set(SHIP.wid + 2 + w.age * 3.2, 1, 1);
      w.m.material.opacity = 0.55 * Math.max(0, 1 - w.age / (WAKE_LIFE + 1));
      if (w.age > WAKE_LIFE + 1) {
        w.m.removeFromParent();
        w.m.material.dispose();
        wakes.splice(i, 1);
      }
    }

    // the extra bench crate
    if (!bench.on && !quiet) {
      bench.next -= dt;
      if (bench.next <= 0) {
        let x = 0;
        let z = 0;
        for (let k = 0; k < 20; k++) {
          x = rand(LAND_X + 5, RIVER_X1 - 3);
          z = rand(-HALF_D + 4, HALF_D - 4);
          if (Math.abs(x - LANE_X) > SHIP.wid || !ship.on) break;
        }
        placeCrate(x, z);
      }
    }
    if (bench.on) {
      bench.z += flow(bench.x) * 0.3 * dt;
      if (bench.z > HALF_D - 2) bench.z = -HALF_D + 3;
      box.position.set(bench.x, Math.sin(t * 2) * 0.08, bench.z);
      box.rotation.y = t * 0.6;
      crateTag.sprite.position.set(bench.x, 1.9, bench.z);
      const ring = box.getObjectByName("ring")!;
      ring.scale.setScalar(1 + 0.15 * Math.sin(t * 5));
    }

    // looks: boats ride the water, foam at the stern, names, rings
    for (const b of boats) {
      const hx = b.hull;
      const v = speedOf(b);
      b.roll *= Math.exp(-3 * dt);
      b.g.position.set(hx.x, Math.sin(t * 2.2 + hx.x) * 0.05 - (b.riders.length > 2 ? 0.04 : 0), hx.z);
      b.g.rotation.set(-Math.min(0.12, v * 0.013) + (b.boost > 0 ? -0.05 : 0), hx.h, b.roll - hx.w * Math.min(1, v / VMAX) * 0.12 + (b.wobble > 0 ? Math.sin(t * 30) * 0.06 : 0));
      if (!b.g.visible) continue;
      const duck = !!titiAt(hx.x, hx.z);
      b.driver.body.rotation.x = duck ? 0.9 : 0;
      for (const c of b.riders) c.fig.body.rotation.x = duck ? 0.9 : 0;
      b.ring.position.set(hx.x, 0.08, hx.z);
      b.ring.material.opacity = b.who ? 0.55 + (b.boost > 0 ? 0.4 : 0) : 0;
      if (v > 1.2 && Math.random() < dt * (8 + v * 3)) {
        const sx = hx.x - Math.sin(hx.h) * 2.5;
        const sz = hx.z - Math.cos(hx.h) * 2.5;
        foam.burst(v3.set(sx, 0.1, sz), tone(0xeaf6f4), { n: 2 + (b.boost > 0 ? 3 : 0), speed: 0.8, up: 0.8 + v * 0.1, life: 0.6 });
      }
      if (v > 5 && Math.random() < dt * 10) {
        const s = Math.random() < 0.5 ? -1 : 1;
        foam.burst(v3.set(hx.x + Math.sin(hx.h) * 1.8 + Math.cos(hx.h) * 0.7 * s, 0.2, hx.z + Math.cos(hx.h) * 1.8 - Math.sin(hx.h) * 0.7 * s), tone(0xffffff), { n: 2, speed: 1.4, up: 1.5, life: 0.4 });
      }
      if (b.foul > 0 && Math.random() < dt * 10) foam.burst(v3.set(hx.x - Math.sin(hx.h) * 2.4, 0.3, hx.z - Math.cos(hx.h) * 2.4), tone(0x7aa84a), { n: 2, speed: 1, up: 1.4, life: 0.5 });
      if (b.who) {
        b.pinT -= dt;
        const dests = [...new Set(b.riders.map((c) => TAMBING[c.to].name))];
        const text = b.pinT > 0 ? b.who.name : dests.length ? `→ ${dests.join(" · ")}` : "";
        b.pin.sprite.visible = !!text;
        if (text) b.pin.set(text, b.who.color), b.pin.sprite.position.set(hx.x, 3.2, hx.z);
      }
    }
    if (finish) drawHud();

    fx.update(dt);
    foam.update(dt);
    shake = Math.max(0, shake - dt * 2.5);
    camera.position.set(camBase.x + (Math.random() - 0.5) * shake * 0.5, camBase.y + (Math.random() - 0.5) * shake * 0.5, camBase.z);
  });

  if (import.meta.env.DEV) {
    // test hooks (dev server and Storybook only): the stories drive the round with these
    const at = (id: string) => byId.get(id)!;
    (window as unknown as { __lcg?: object }).__lcg = {
      ids: () => [...byId.keys()],
      boat: (id: string) => {
        const b = at(id);
        return b && { x: b.hull.x, z: b.hull.z, h: b.hull.h, v: speedOf(b), riders: b.riders.map((c) => c.to), fare: b.fare, trips: b.trips, bench: b.bench, foul: b.foul, boost: b.boost, team: b.team, wobble: b.wobble };
      },
      place: (id: string, x: number, z: number, h = 0) => at(id) && Object.assign(at(id).hull, { x, z, h, vx: 0, vz: 0, w: 0 }),
      spawnAt: (i: number, to?: number) => custs.indexOf(spawnCust(i, to)),
      give: (id: string, to: number) => board(at(id), spawnCust(0, to)),
      custs: () => custs.map((c) => ({ state: c.state, at: c.at, to: c.to, fare: c.fare, x: c.x, z: c.z })),
      quiet: (on: boolean) => {
        quiet = on;
        if (on) {
          for (const c of [...custs]) if (c.state === "wait") dropCust(c);
          junk.length = 0;
          bench.on = false;
          box.visible = crateTag.sprite.visible = false;
        }
      },
      junk: () => junk.map((j) => ({ kind: j.kind, x: j.x, z: j.z })),
      addJunk: (kind: Junk, x: number, z: number) => addJunk(kind, x, z),
      ship: (dir: number) => (dir ? sailShip(dir) : warnShip(1)),
      shipZ: () => (ship.on ? ship.z : null),
      bench: (x: number, z: number) => placeCrate(x, z),
      tambing: () => TAMBING.map((t) => ({ name: t.name, x: t.x, z: t.z, face: t.face })),
      warp: (sec: number) => (t0 -= sec * 1000),
      left: () => Math.max(0, ROUND - (performance.now() - t0) / 1000),
      score: () => (teams ? [teamFare(0), teamFare(1)] : boats.filter((b) => b.who).map((b) => b.fare)),
      calls: () => calls,
      sfx: () => [...sfx.log],
    };
  }

  return () => {
    gone = true;
    observer.disconnect();
    fx.dispose();
    foam.dispose();
    st.dispose();
    hud.remove();
    clock.remove();
    root.querySelectorAll(".pop").forEach((el) => el.remove());
    delete (window as unknown as { __lcg?: object }).__lcg;
  };
}
