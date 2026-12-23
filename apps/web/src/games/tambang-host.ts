import * as THREE from "three";
import type { Feedback, InputState } from "../controls";
import { loadKit, tone } from "../kit";
import { HIP, buddy, sit, type Buddy } from "../kit/buddy";
import { seeThrough } from "../kit/hud";
import { Particles } from "../kit/particles";
import { sfx } from "../kit/sfx";
import { roundHour, stage } from "../kit/stage";
import { card, tag, type Card, type Tag } from "../kit/tag";
import type { Player, Room } from "../net";
import { TEAM_COLORS, TEAM_NAMES, lamps } from "./ayam-art";
import type { Cleanup, Finish, Options } from "./index";
import { BOW_Z, DRIVER_Z, PIER_Y, SEAT_AT, boat as makeBoat, crate as makeCrate, junkParts, scenery, ship as makeShip, water } from "./tambang-art";
import {
  BENCH_SEATS, BIG, BOOST, HALF_D, HALF_W, HULL_R, JUNK_R, LAND_X, LANE_X, PLACES, SEATS, SHIP, TAMBING, TITI_SLOW, VMAX, WAKE_FAST, WAKE_LIFE,
  bankX, berthAt, clear, destination, end, fare, flow, hullWalls, inBox, inWake, junkKind, junkX, nearestTambing, push, shipBox, shipGone, shipStart, steer, titiAt,
  type Hull, type Junk,
} from "./tambang-map";

const ROUND = 180;
const SEAT = 0.6; // a passenger's hips over the waterline
const TALL = 1.3; // people are drawn this much over life size: the river is 100 m wide on the screen
const TILTS = [0.5, 0.85]; // how far the camera may lean, from the vertical, to make the river fit the screen's shape: low enough to see walls and faces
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
const JUNK_N = 60;
const SHIRTS = [0xf2727a, 0x5fd6a4, 0xffd661, 0x7fb8d8, 0xc9b6f2, 0xfff3df, 0xff9f43, 0xa8e06a];
const SPLASH = ["Byur!", "Splash!", "Alamak!", "Adoi!"];

interface Boat {
  hull: Hull;
  g: THREE.Group;
  bench2: THREE.Object3D;
  driver: Buddy;
  ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  who: Player;
  team: number;
  color: number; // what the bow and the ring say
  ix: number;
  iz: number;
  brake: boolean; // held
  wantBoost: number;
  wantHon: number;
  boost: number;
  boostCd: number;
  honCd: number;
  wobble: number; // honked at: throttle eased
  foul: number; // rubbish round the propeller
  bench: number; // seconds of the extra bench left
  hurt: number; // grace after a crash, so one bump is one throw
  wakeCd: number;
  titiCd: number;
  clump: boolean;
  hits: number[]; // when small rubbish was hit (three in 2 s foul the propeller)
  riders: Cust[];
  fare: number;
  trips: number;
  dockT: number;
  roll: number;
  pin: Tag; // your name, for a moment at the start
  pinT: number;
  chips: Card; // where your passengers want to go
  told: string;
}
interface Cust {
  fig: Buddy;
  bubble: Card;
  state: "wait" | "ride" | "fly" | "swim";
  at: number; // the tambing it waits at, or swims to
  to: number; // the place it wants to go to: either of its two tambing will do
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

// Three kinds of label, told apart by shape, all in the colour and with the mark of the place they are about:
// a place's own name is a signboard over its roofs, a wish is a white speech bubble, a boat's next stops are pills with an arrow.
const INK = "#2e2530";
const paintOf = (place: number) => hex(PLACES[place].color);
const plate = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string, line = 12, edge = INK) => {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = line;
  g.strokeStyle = edge;
  g.stroke();
};
const write = (g: CanvasRenderingContext2D, text: string, x: number, y: number, px: number, max: number) => {
  g.font = `900 ${px}px system-ui, sans-serif`;
  g.fillStyle = INK;
  g.fillText(text, x, y, max);
};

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
  let quiet = false; // test hook: no random customers, rubbish, ships or crates
  st.ground.position.y = -3;
  st.shadowReach(Math.hypot(60, HALF_D));
  Object.assign(scene.fog as THREE.Fog, { near: 170, far: 420 }); // the long lens stands ~110 m off: no haze over the river

  // --- the set ---
  const sea = water(scene);
  const set = scenery(scene);
  const fill = new THREE.HemisphereLight(0xa8c4ff, 0x6a5a48, 0); // the moon on open water: at night logs and swimmers still show
  scene.add(fill);
  PLACES.forEach((p, i) => {
    const s = card(512, 144, 2.5);
    s.draw(p.name, (g) => {
      plate(g, 8, 8, 496, 128, 22, paintOf(i));
      write(g, `${p.mark} ${p.name.toUpperCase()}`, 256, 76, 84, 460);
    });
    s.sprite.position.set(...p.sign);
    scene.add(s.sprite);
  });
  // each jetty wears its place's mark: whose it is, without the name all over again
  TAMBING.forEach((t) => {
    const s = card(128, 128, 1.7);
    s.draw("mark", (g) => (plate(g, 8, 8, 112, 112, 24, paintOf(t.place)), write(g, PLACES[t.place].mark, 64, 68, 84, 100)));
    s.sprite.position.set(t.pier.x, 0.6, t.pier.z + t.pier.d / 2 + 1.1); // below the pier: a customer's bubble floats above it
    scene.add(s.sprite);
  });
  // where your passengers want to go: a ring at both berths, in your colour
  const marks = TAMBING.map((t) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(1.8, 2.2, 36).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
    m.position.set(t.x, 0.2, t.z);
    m.visible = false;
    scene.add(m);
    return m;
  });
  const kit = loadKit();
  kit
    .then((k) => {
      if (gone) return;
      const place = (x: number, z: number, ry = 0, s = 1) => new THREE.Matrix4().makeRotationY(ry).scale(new THREE.Vector3(s, s, s)).setPosition(x, 0.9, z);
      // coconut palms: along the promenade, round the mosque, behind the shops
      const palms: [number, number][] = [[-4.2, -34], [-4.2, -40], [-4.2, -46], [-10.4, -34], [-10.4, -42], [-4.2, -22], [-4.2, -8.6], [-4.2, 7.6], [-4.2, 18.6], [-4.2, 31], [-4.2, 37], [-10.4, -26.4], [-10.6, -9.2], [-23.5, -24], [-24, -14], [-26, -20], [-24, -5], [-22, 6]]; // x from the wharf's edge
      scene.add(k.many("tree", palms.map(([x, z], i) => place(LAND_X + x, z, i * 1.7, 1 + (i % 3) * 0.1))));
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
  const splash = (x: number, z: number, n = 18) => {
    sea.foam(x, z, 0.8 + n * 0.05, 1);
    foam.burst(v3.set(x, 0.1, z), tone(0xeaf6f4), { n, speed: 2.2, up: 3.2, life: 0.7 });
  };

  // --- boats ---
  const boats: Boat[] = [];
  const byId = new Map<string, Boat>();
  const ringGeo = new THREE.RingGeometry(3.05, 3.4, 48).rotateX(-Math.PI / 2);
  const addBoat = (x: number, z: number, h: number, color: number, stripe: number, who: Player, team: number): Boat => {
    const { g, bench2 } = makeBoat(color, stripe);
    const driver = buddy({ shirt: stripe, shorts: 0x4a4650, cap: color });
    driver.root.position.set(0, 0, DRIVER_Z);
    driver.root.scale.setScalar(TALL * 0.95);
    sit(driver, 0.52);
    driver.armR.rotation.x = -0.5;
    driver.armL.rotation.x = -0.35;
    driver.foreL.rotation.x = driver.foreR.rotation.x = -0.9;
    g.add(driver.root);
    g.rotation.order = "YXZ";
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: tone(stripe), transparent: true, opacity: 0.75, depthWrite: false }));
    const pin = tag(1.4);
    const chips = card(512, 512, 7.6);
    scene.add(g, ring, pin.sprite, chips.sprite);
    const b: Boat = {
      hull: { x, z, h, vx: 0, vz: 0, w: 0 }, g, bench2, driver, ring, who, team, color,
      ix: 0, iz: 0, brake: false, wantBoost: 0, wantHon: 0, boost: 0, boostCd: 0, honCd: 0, wobble: 0, foul: 0, bench: 0, hurt: 0, wakeCd: 0, titiCd: 0, clump: false, hits: [],
      riders: [], fare: 0, trips: 0, dockT: 0, roll: 0, pin, pinT: 4, chips, told: "",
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
    const b = addBoat(LAND_X + 8 + (n % 4) * 7, -2 + Math.floor(n / 4) * 8, Math.PI, team >= 0 ? TEAM_COLORS[team] : pc, pc, p, team);
    byId.set(p.id, b);
    sync(b);
  };
  const tell = (b: Boat, f: Feedback) => room.send(b.who, f);
  const seats = (b: Boat) => (b.bench > 0 ? BENCH_SEATS : SEATS);
  /** The phone: your colour, and whether Boost is ready (notes are sent as things happen). */
  const sync = (b: Boat) => {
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
    b.brake = s?.brake === true;
    const stick = s?.move;
    const v = (typeof stick === "object" ? stick : { x: 0, y: 0 }) as { x?: number; y?: number };
    if (typeof v.x !== "number" || typeof v.y !== "number" || !Number.isFinite(v.x) || !Number.isFinite(v.y)) return;
    const len = Math.hypot(v.x, v.y);
    const k = over ? 0 : len > 1 ? 1 / len : 1; // untrusted: clamp to unit length
    b.ix = v.x * k;
    b.iz = v.y * k;
  };
  // --- customers ---
  const custs: Cust[] = [];
  const spawnCust = (at: number, to = destination(at, Math.random())) => {
    const fig = buddy({ shirt: pick(SHIRTS), shorts: pick([0x4a4650, 0x6b5a45, 0x2f5fa8]), skin: pick([0xd09468, 0xb97a55, 0xe0a87a]), ...pick([{}, { stripes: 0xf4eee0 }, { cap: 0xf4eee0 }, { towel: 0xf4eee0 }]) });
    fig.root.scale.setScalar(TALL);
    const bubble = card(512, 330, 4.9);
    bubble.draw("wish", (g) => {
      g.beginPath(); // the tail first, so the plate covers its top
      g.moveTo(206, 246), g.lineTo(256, 322), g.lineTo(306, 246);
      g.lineWidth = 12;
      g.strokeStyle = INK;
      g.stroke();
      plate(g, 8, 8, 496, 244, 54, "#ffffff");
      g.fillStyle = "#ffffff";
      g.beginPath(), g.moveTo(208, 240), g.lineTo(256, 312), g.lineTo(304, 240), g.fill();
      plate(g, 26, 26, 460, 122, 40, paintOf(to), 0, "transparent");
      write(g, `${PLACES[to].mark} ${PLACES[to].name}`, 256, 91, 92, 436);
      write(g, money(fare(TAMBING[at], to)), 256, 200, 80, 420);
    });
    bubble.sprite.center.set(0.5, 0); // it stands on its tail
    scene.add(fig.root, bubble.sprite);
    const c: Cust = { fig, bubble, state: "wait", at, to, fare: 0, x: 0, z: 0, y: 0, vx: 0, vz: 0, vy: 0, t: 0, wave: 0 };
    c.fare = fare(TAMBING[at], to);
    custs.push(c);
    return c;
  };
  const dropCust = (c: Cust) => {
    c.fig.root.removeFromParent();
    c.bubble.dispose();
    custs.splice(custs.indexOf(c), 1);
  };
  const board = (b: Boat, c: Cust) => {
    c.state = "ride";
    c.boat = b;
    c.fig.root.removeFromParent();
    b.g.add(c.fig.root);
    c.fig.root.scale.setScalar(TALL * 0.92);
    sit(c.fig, SEAT);
    c.fig.armL.rotation.x = c.fig.armR.rotation.x = -0.4;
    c.fig.foreL.rotation.x = c.fig.foreR.rotation.x = -0.9; // hands on the knees
    b.riders.push(c);
    sfx.play("ding", { pitch: 1.3 });
    tell(b, { note: `→ ${PLACES[c.to].mark} ${PLACES[c.to].name}` });
  };
  /** Throw `n` passengers (the last aboard first) over the side toward dx, dz. */
  const throwOut = (b: Boat, n: number, dx: number, dz: number) => {
    const out = b.riders.splice(Math.max(0, b.riders.length - n));
    if (!out.length) return;
    for (const c of out) {
      c.fig.root.getWorldPosition(v3);
      c.fig.root.removeFromParent();
      scene.add(c.fig.root);
      c.fig.root.scale.setScalar(TALL);
      c.fig.root.rotation.set(0, Math.random() * 6, 0);
      Object.assign(c, { state: "fly", boat: undefined, x: v3.x, z: v3.z, y: 0.9, vx: b.hull.vx * 0.4 + dx * rand(3.4, 5) + rand(-1, 1), vz: b.hull.vz * 0.4 + dz * rand(3.4, 5) + rand(-1, 1), vy: rand(3.5, 5), t: 0 });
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
      z = rand(-HALF_D + 1, HALF_D - 1);
      x = rand(LAND_X + 2, bankX(z) - 2);
      const p = { x, z };
      if (!push(p, 1.4)) break;
    }
    addJunk(junkKind(Math.random()), x, z);
  }
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v3b = new THREE.Vector3();
  const big = new THREE.Vector3(1.7, 1.7, 1.7); // drawn a bit larger than it bumps: readable from across the room

  // --- the cruise ship and its wake ---
  const liner = makeShip();
  liner.visible = false;
  scene.add(liner);
  const ship = { on: false, z: 0, dir: 1, next: 22, warn: 0 };
  const wakes: { z: number; age: number }[] = [];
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
    warnMesh.position.set(LANE_X, 0.22, -dir * (HALF_D - 3));
    sfx.play("horn", { pitch: 0.45, vol: 1.2 });
    pop(LANE_X, 2, -dir * (HALF_D - 4), "Kapal! Ship!", "#ff9a9a");
  };

  // --- the extra bench ---
  const box = makeCrate();
  box.visible = false;
  scene.add(box);
  const crateTag = tag(1.2);
  crateTag.set("+2 seats", "#ffd661");
  crateTag.sprite.visible = false;
  scene.add(crateTag.sprite);
  const bench = { on: false, x: 0, z: 0, next: rand(12, 18) };
  const placeCrate = (x: number, z: number) => {
    Object.assign(bench, { on: true, x, z });
    box.visible = crateTag.sprite.visible = true;
    box.position.set(x, 0, z);
    crateTag.sprite.position.set(x, 2.5, z);
  };

  // --- HUD and clock ---
  const hud = document.createElement("div");
  hud.className = "hud";
  hud.style.cssText = "top:auto;bottom:0.5rem;right:auto;left:50%;transform:translateX(-50%);width:max-content;display:flex;flex-wrap:wrap;justify-content:center;gap:0.2rem 1.4rem;max-width:92%;min-width:0;padding:0.4rem 1rem"; // a strip under the near bank: it hides no tambing, and the timer has the top
  const clock = document.createElement("div");
  clock.className = "clock";
  clock.innerHTML = "<b>3:00</b>";
  const clockText = clock.querySelector("b")!;
  let hudKey = "";
  const drawHud = () => {
    const players = [...boats].sort((a, b) => b.fare - a.fare);
    const key = players.map((b) => `${b.who.name}${b.fare}`).join("|");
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
    else for (const b of players) rows.push(row(b.who.color, b.who.name, money(b.fare)));
    hud.replaceChildren(...rows);
  };
  const teamFare = (t: number) => boats.filter((b) => b.team === t).reduce((s, b) => s + b.fare, 0);
  let t0 = performance.now();
  if (finish) {
    root.append(hud);
    document.querySelector(".topbar .slot")?.prepend(clock);
    drawHud();
  }

  // --- camera: the river fills the screen, whatever its shape: it backs off until the width fits, and leans until the depth does ---
  const corners = [-1, 1].flatMap((sx) => [new THREE.Vector3(sx * HALF_W, 0, HALF_D), new THREE.Vector3(sx * HALF_W, 2.5, -HALF_D)]); // at the far side, room for a driver's head
  const aim = new THREE.Vector3(0, 0.5, 0);
  const camBase = new THREE.Vector3();
  const setCam = (dist: number, tilt: number) => {
    camera.position.set(0, aim.y + dist * Math.cos(tilt), dist * Math.sin(tilt));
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
    /** The nearest the camera can stand at this lean; returns how much of the screen's height that uses. */
    const stand = (tilt: number) => {
      let [lo, hi] = [5, 400];
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2;
        setCam(mid, tilt);
        const r = extent();
        if ((r[1] - r[0]) / 2 < 1 && (r[3] - r[2]) / 2 < 1) hi = mid;
        else lo = mid;
      }
      setCam(hi, tilt);
      const r = extent();
      return (r[3] - r[2]) / 2;
    };
    let [steep, flat] = TILTS;
    for (let i = 0; i < 14; i++) {
      const mid = (steep + flat) / 2;
      if (stand(mid) < 0.995) flat = mid; // room to spare above and below: look more from above
      else steep = mid;
    }
    stand((steep + flat) / 2);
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
  const rival = (a: Boat, b: Boat) => !(teams && a.team === b.team);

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
      if (rival(b, o)) (o.wobble = 0.5), tell(o, { note: "Hon! Hon!", buzz: 40 });
    }
    for (const c of custs) if (c.state === "wait" && Math.hypot(TAMBING[c.at].x - b.hull.x, TAMBING[c.at].z - b.hull.z) < 14) c.wave = 1.5;
  };

  const stepBoat = (b: Boat, h: number) => {
    const [ix, iz] = over ? [0, 0] : [b.ix, b.iz];
    const brake = b.brake && !over;
    if (brake) b.boost = 0;
    let top = b.boost > 0 ? BOOST : VMAX;
    if (b.wobble > 0) top *= 0.5;
    if (b.clump) top *= 0.4;
    if (b.foul > 0) top = 0;
    steer(b.hull, ix, iz, top, h, brake);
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
    const players = [...boats];
    if (teams) {
      const tf = [teamFare(0), teamFare(1)];
      const best = Math.max(...tf);
      players.sort((x, y) => tf[y.team] - tf[x.team] || y.fare - x.fare);
      finish(
        players.map((b) => ({ id: b.who.id, detail: `${money(b.fare)} · ${b.trips} trip${b.trips === 1 ? "" : "s"} · ${TEAM_NAMES[b.team]}`, winner: tf[b.team] === best })),
        tf[0] === tf[1] ? `Both teams ${money(best)}: a draw!` : `Team ${TEAM_NAMES[tf.indexOf(best)]} wins! ${money(best)} to ${money(Math.min(...tf))}`,
      );
    } else {
      players.sort((x, y) => y.fare - x.fare || y.trips - x.trips);
      const best = players[0]?.fare ?? 0;
      finish(players.map((b) => ({ id: b.who.id, detail: `${money(b.fare)} · ${b.trips} trip${b.trips === 1 ? "" : "s"}`, winner: b.fare === best })));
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
    sea.update(dt, t);
    set.update(dt, t, st.dark());
    if (finish && !over) {
      const el = Math.min(ROUND, (now - t0) / 1000);
      const left = Math.ceil(ROUND - el);
      if (left !== secs) {
        secs = left;
        clockText.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
        clock.classList.toggle("low", left <= 10);
        if (left <= 10 && left > 0) sfx.play("tick", { pitch: left <= 3 ? 1.5 : 1 });
      }
      st.hour(roundHour(el / ROUND, 9)); // the last 40%: sunset, then lamps on the water
      if (now - t0 >= ROUND * 1000) endRound();
    } else if (!finish) st.hour(10.5);
    lamps(st.dark());
    fill.intensity = st.dark();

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
    }
    // physics in small steps: boats, walls, bumps
    const n = Math.ceil(dt / 0.02);
    const h = dt / n;
    for (let s = 0; s < n; s++) {
      for (const b of boats) stepBoat(b, h);
      for (let i = 0; i < boats.length; i++) for (let k = i + 1; k < boats.length; k++) bumpBoats(boats[i], boats[k]);
    }

    // berths: stop beside a tambing to drop off and pick up
    for (const b of boats) {
      const v = speedOf(b);
      const at = v < DOCK_V ? berthAt(b.hull.x, b.hull.z) : -1;
      b.dockT = at >= 0 ? b.dockT + dt : 0;
      if (at >= 0 && b.dockT >= DOCK_T) {
        const full = b.riders.length === BENCH_SEATS;
        for (const c of b.riders.filter((c) => c.to === TAMBING[at].place)) {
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
        for (const c of custs) if (c.state === "swim" && b.riders.length < seats(b) && Math.hypot(c.x - b.hull.x, c.z - b.hull.z) < 2.9) board(b, c), pop(c.x, 1.8, c.z, "Naik!", b.who.color);
      // the extra bench
      if (bench.on && Math.hypot(bench.x - b.hull.x, bench.z - b.hull.z) < 2.6) {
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
        c.x = tb.pier.x + tb.face * 0.55 - tb.face * k * 0.6;
        c.z = tb.pier.z + 0.3 - k * 0.25;
        f.root.position.set(c.x, PIER_Y, c.z);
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
        f.root.position.set(sx, SEAT - HIP * f.root.scale.y, sz);
        f.root.rotation.set(0, 0, 0);
        f.armL.rotation.x = f.armR.rotation.x = c.boat!.riders.length && c.boat!.roll ? -2.6 : -0.4; // hands up in a lurch
      } else if (c.state === "fly") {
        c.vy -= 14 * dt;
        c.x += c.vx * dt;
        c.z += c.vz * dt;
        c.y += c.vy * dt;
        push(c, 0.3);
        f.root.position.set(c.x, c.y, c.z);
        f.root.rotation.x += dt * 9;
        f.armL.rotation.x = f.armR.rotation.x = -2.8;
        if (c.y < -1 && c.vy < 0) {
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
            if (TAMBING[c.at].place === c.to) {
              dropCust(c); // swam all the way: no fare for anyone
              continue;
            }
            c.state = "wait";
            c.t = 0;
            for (const j of [f.legL, f.legR, f.shinL, f.shinR, f.foreL, f.foreR]) j.rotation.x = 0; // on its feet again
            continue;
          }
          c.x += ((tb.x - c.x) / d) * 1.3 * dt;
          c.z += ((tb.z - c.z) / d) * 1.3 * dt;
          f.root.rotation.y = Math.atan2(tb.x - c.x, tb.z - c.z);
        }
        push(c, 0.4);
        f.root.position.set(c.x, -1.7 + Math.sin(t * 3 + c.x) * 0.06, c.z);
        f.armL.rotation.x = -2.6 + Math.sin(t * 9) * 0.5;
        f.armR.rotation.x = -2.6 - Math.sin(t * 9) * 0.5;
        sea.foam(c.x, c.z, 0.9, 0.42 + 0.12 * Math.sin(t * 5));
        if (Math.random() < dt * 2) foam.burst(v3.set(c.x, 0.05, c.z), tone(0xeaf6f4), { n: 2, speed: 0.6, up: 0.6, life: 0.4 });
      }
      // the bubble: where they want to go, and what it pays (a rider's stop is on the boat's pills, and ringed)
      c.bubble.sprite.visible = c.state === "wait" || c.state === "swim";
      c.bubble.sprite.position.set(c.x, c.state === "swim" ? 0.9 : 3.5, c.z);
    }
    // rings at your passengers' stops
    marks.forEach((m, i) => {
      const want = boats.filter((b) => b.riders.some((c) => c.to === TAMBING[i].place));
      const b = want[Math.floor(t * 1.5) % (want.length || 1)]; // several boats: their colours take turns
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
    for (const b of boats) {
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
        } else {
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
        wakeT = 0.3;
        const wz = ship.z - ship.dir * (SHIP.len / 2);
        if (Math.abs(wz) < HALF_D) wakes.push({ z: wz, age: 0 });
      }
      for (let k = 0; k < 9; k++) for (const s of [-1, 1]) sea.foam(LANE_X + s * (SHIP.wid / 2) * Math.min(1, 0.25 + k * 0.32), ship.z + ship.dir * (SHIP.len / 2) * (1 - k / 4.6), 1.1, 0.85 - k * 0.06); // the bow wave runs back along her sides
      if (Math.random() < dt * 20) foam.burst(v3.set(LANE_X + rand(-1.8, 1.8), 0.1, ship.z + ship.dir * (SHIP.len / 2 - 1)), tone(0xeaf6f4), { n: 3, speed: 1.5, up: 1.5, life: 0.6 });
      if (shipGone(ship.z, ship.dir)) {
        ship.on = false;
        liner.visible = false;
        ship.next = rand(40, 60);
      }
    }
    for (let i = wakes.length - 1; i >= 0; i--) {
      const w = wakes[i];
      w.age += dt;
      // exactly the water `inWake` calls rough: two crests that open out, churned white between them
      const half = SHIP.wid / 2 + 1 + w.age * 1.6;
      const k = 1 - w.age / WAKE_LIFE;
      if (k <= 0) {
        wakes.splice(i, 1);
        continue;
      }
      for (const s of [-1, 1]) sea.foam(LANE_X + s * (half - 0.7), w.z, 1.4, 0.35 + 0.65 * k);
      for (let x = -half + 2; x < half - 1; x += 1.6) sea.foam(LANE_X + x, w.z, 1.5, 0.6 * k * (0.6 + 0.4 * Math.sin(x * 3 + w.z * 5)));
    }

    // the extra bench crate
    if (!bench.on && !quiet) {
      bench.next -= dt;
      if (bench.next <= 0) {
        let x = 0;
        let z = 0;
        for (let k = 0; k < 40; k++) {
          z = rand(-HALF_D + 4, HALF_D - 4);
          x = rand(LAND_X + 5, bankX(z) - 5);
          if (clear(x, z, 3) && (Math.abs(x - LANE_X) > SHIP.wid || !ship.on)) break;
        }
        placeCrate(x, z);
      }
    }
    if (bench.on) {
      bench.z += flow(bench.x) * 0.3 * dt;
      if (bench.z > HALF_D - 2) bench.z = -HALF_D + 3;
      box.position.set(bench.x, Math.sin(t * 2) * 0.08, bench.z);
      box.rotation.y = t * 0.6;
      crateTag.sprite.position.set(bench.x, 2.5, bench.z);
      const ring = box.getObjectByName("ring")!;
      ring.scale.setScalar(1 + 0.15 * Math.sin(t * 5));
    }

    // looks: boats ride the water, foam at the stern, names, rings
    for (const b of boats) {
      const hx = b.hull;
      const v = speedOf(b);
      b.roll *= Math.exp(-3 * dt);
      b.g.position.set(hx.x, Math.sin(t * 2.2 + hx.x) * 0.05 - (b.riders.length > 2 ? 0.04 : 0), hx.z);
      b.g.rotation.set(-Math.min(0.12, v * 0.013) + (b.boost > 0 ? -0.05 : 0) + (b.brake ? Math.min(0.1, v * 0.02) : 0), hx.h, b.roll - hx.w * Math.min(1, v / VMAX) * 0.12 + (b.wobble > 0 ? Math.sin(t * 30) * 0.06 : 0));
      const duck = !!titiAt(hx.x, hx.z);
      b.driver.chest.rotation.x = duck ? 1.1 : 0.06;
      for (const c of b.riders) c.fig.chest.rotation.x = duck ? 1.1 : 0;
      b.ring.position.set(hx.x, 0.2, hx.z);
      b.ring.material.opacity = 0.55 + (b.boost > 0 ? 0.4 : 0);
      const [hs, hc] = [Math.sin(hx.h), Math.cos(hx.h)];
      if (v > 0.8) {
        // the wake: churned white behind the propeller, a thinner line off each side of the bow
        const k = Math.min(1, v / VMAX);
        sea.foam(hx.x - hs * (BOW_Z + 0.3), hx.z - hc * (BOW_Z + 0.3), 0.75 + k * 0.5, 0.3 + 0.7 * k);
        for (const s of [-1, 1]) for (const [f, o] of [[1.9, 0.8], [0.4, 1.35], [-1.2, 1.8]]) sea.foam(hx.x + hs * f + hc * o * s, hx.z + hc * f - hs * o * s, 0.65, 0.62 * k);
      }
      if (b.brake && v > 1) {
        // braking: she digs in and throws white water off the bow
        for (const s of [-1, 1]) sea.foam(hx.x + hs * 2.4 + hc * s, hx.z + hc * 2.4 - hs * s, 1.1, 0.9);
        if (Math.random() < dt * 40) foam.burst(v3.set(hx.x + hs * 2.8, 0.2, hx.z + hc * 2.8), tone(0xffffff), { n: 4, speed: 2, up: 1.8, life: 0.45 });
      }
      if (v > 1.2 && Math.random() < dt * (8 + v * 3)) {
        const sx = hx.x - hs * (BOW_Z + 0.3);
        const sz = hx.z - hc * (BOW_Z + 0.3);
        foam.burst(v3.set(sx, 0.1, sz), tone(0xeaf6f4), { n: 2 + (b.boost > 0 ? 3 : 0), speed: 0.8, up: 0.8 + v * 0.1, life: 0.6 });
      }
      if (v > 5 && Math.random() < dt * 10) {
        const s = Math.random() < 0.5 ? -1 : 1;
        foam.burst(v3.set(hx.x + hs * 2 + hc * 0.75 * s, 0.25, hx.z + hc * 2 - hs * 0.75 * s), tone(0xffffff), { n: 2, speed: 1.4, up: 1.5, life: 0.4 });
      }
      if (b.foul > 0 && Math.random() < dt * 10) foam.burst(v3.set(hx.x - hs * BOW_Z, 0.3, hx.z - hc * BOW_Z), tone(0x7aa84a), { n: 2, speed: 1, up: 1.4, life: 0.5 });
      b.pinT -= dt;
      b.pin.sprite.visible = b.pinT > 0;
      if (b.pinT > 0) b.pin.set(b.who.name, b.who.color), b.pin.sprite.position.set(hx.x, 3.8, hx.z);
      // where the passengers want to go: one pill a place, in its colours, edged in the driver's
      const stops = [...new Set(b.riders.map((c) => c.to))];
      b.chips.sprite.visible = b.pinT <= 0 && stops.length > 0;
      if (b.chips.sprite.visible) {
        b.chips.draw(stops.join(), (g) => stops.forEach((p, i) => {
          plate(g, 10, 394 - i * 126, 492, 108, 54, paintOf(p), 14, b.who.color);
          write(g, `→ ${PLACES[p].mark} ${PLACES[p].name}`, 256, 451 - i * 126, 84, 452);
        }));
        b.chips.sprite.position.set(hx.x, 6.5, hx.z);
      }
    }
    if (finish) drawHud(), seeThrough([hud, clock], camera, boats.map((b) => b.g.position), 2);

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
        return b && { x: b.hull.x, z: b.hull.z, h: b.hull.h, v: speedOf(b), riders: b.riders.map((c) => c.to), fare: b.fare, trips: b.trips, bench: b.bench, foul: b.foul, boost: b.boost, brake: b.brake, team: b.team, wobble: b.wobble };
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
      tambing: () => TAMBING.map((t) => ({ place: t.place, x: t.x, z: t.z, face: t.face })),
      warp: (sec: number) => (t0 -= sec * 1000),
      left: () => Math.max(0, ROUND - (performance.now() - t0) / 1000),
      score: () => (teams ? [teamFare(0), teamFare(1)] : boats.map((b) => b.fare)),
      calls: () => calls,
      sfx: () => [...sfx.log],
    };
  }

  return () => {
    gone = true;
    observer.disconnect();
    fx.dispose();
    foam.dispose();
    sea.dispose();
    st.dispose();
    hud.remove();
    clock.remove();
    root.querySelectorAll(".pop").forEach((el) => el.remove());
    delete (window as unknown as { __lcg?: object }).__lcg;
  };
}
