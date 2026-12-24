import * as THREE from "three";
import type { Feedback, InputState } from "../controls";
import { loadKit, clay, tone, type KitName } from "../kit";
import { buddy, gait, type Buddy } from "../kit/buddy";
import { seeThrough } from "../kit/hud";
import { Particles } from "../kit/particles";
import { sfx } from "../kit/sfx";
import { roundHour, stage } from "../kit/stage";
import { tag, type Tag } from "../kit/tag";
import type { Player, Room } from "../net";
import { GRILLS, TEAM_COLORS, TEAM_NAMES, bake, car as makeCar, chicken, flock, hat, patches, street, washing, type Hen as HenModel } from "./ayam-art";
import {
  BALAI, CAR, DISCS, FENCES, FENCE_LEN, dodgeChance, HALF_D, HALF_W, HEN_R, LANES, LINES, PARKED_CARS, PEN_W, PENS, PROPS, RADIUS, carHits, clear, grip, henSpawns, inPen, keepIn, makeField, penRect, penSlot, resetProps, rockAt, soak, spawn, view, walls,
  type Disc, type Rock,
} from "./ayam-map";
import type { Cleanup, Finish, Options } from "./index";

const SPEED = 6.6; // a scared chicken does 4.8 at most, the golden one 6
const CARRY = 0.8; // a chicken in your arms slows you
const GRIP = 26;
const GRAVITY = 22;
const DIVE_UP = 6.4; // a 0.6 s flight...
const DIVE_V = 5.2; // ...about 3.1 m long, hands first
const REACH = 0.95; // where the hands touch down, in front of you...
const HAND = 0.8; // ...and how far from there a settled chicken in the rival coop still counts
const CATCH = 1.3; // ...and a loose chicken or a player: the ring you see while you aim
const SAFE = 1.5; // s after getting up before anyone can knock you down again
const THROW = 8.5; // m/s forward for a crate or a barrel...
const THROW_UP = 4.5; // ...and up: it comes down about 7 m away
const OVERHEAD = 2.9; // where it is held, and leaves the hands
const SURE = 1.1; // the ring lights up for a chicken foreseen this close to its middle: a little inside the rim
const AIM = 0.9; // of your speed, while the button is held to aim
const STEPS = 12; // a leap is foreseen in this many steps
const SLOW = 0.25; // the golden catch: how fast time runs while you fly at it...
const STILL = 0.08; // ...and while everyone looks at the catch...
const LOOK = 2; // ...for this many seconds
const PRONE_MISS = 0.95;
const PRONE_HIT = 0.35;
const ROOST = 4000; // ms in a coop before a chicken settles down and can be flushed out again
const SWEEP = 2.6; // m: how far a broom reaches
const GUARD = 2.5; // m round a coop: in here its own team can sweep raiders away
const SWEEP_CD = 1; // s between two sweeps; the swing itself is the first SWING of it
const SWING = 0.35;
const HOMEWARD = 1.1; // s a swept raider flies, back to their own yard
const LAST_CALL = 15; // s left once no chicken is loose (golden ones included)
const FLEE = 3.6;
const ROUND = 240;
const GOLD_AT = ROUND * 0.7; // s into the round: the golden chickens land along the middle of the road
const GOLD = 3; // points each; any other chicken is worth 1
const GOLDEN_Z = [-12, 0, 12]; // where along the road they land: the same for both sides
const TILT = 0.66; // low enough to see walls and faces, high enough that a house hides little
const FOV = 30; // a long lens: the far side of the street is nearly as wide as the near side, so the field fills the screen
/** Showers in a round, [start, end] in seconds: puddles fill while it rains and turn to mud when it stops. */
const RAINS = [[29, 55], [96, 118]]; // both by day: the night is clear, for the lamps, the moon and the golden chicken
const DECAY = 6;

const PALM = 1.2; // the kit's coconut palm is short beside these houses
const MISS = ["Aduh!", "Oops!", "Alamak!", "Boing!", "Splat!", "Adoi!"];
const GOT = ["Dapat!", "Gotcha!", "Kena!", "Yay!"];

type Mode = "walk" | "dive" | "prone" | "down" | "swept"; // swept: flying home, hit by a broom
interface Avatar {
  mesh: THREE.Group;
  fig: Buddy;
  shadow: THREE.Mesh;
  ix: number;
  iz: number;
  vx: number;
  vz: number;
  kx: number;
  kz: number;
  vy: number;
  air: boolean;
  state: Mode;
  st: number; // seconds left in prone / down
  want: number; // seconds a pounce or a throw stays latched, waiting for a moment you can act
  btn: boolean; // the button is down
  aim: number; // seconds it has been held to aim a pounce; 0 = not aiming
  mark: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>; // where the hands would land
  disc: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>; // ...and all they would catch
  prop?: Loose; // the crate or barrel in your hands
  near?: Loose; // ...the one you could pick up now
  grab?: Loose; // ...the one you pressed for
  foe?: Avatar; // the raider your broom would hit now
  swat: boolean; // the press was for the broom
  sweepT: number; // seconds until the next sweep
  broom: THREE.Group;
  home: { x: number; z: number }; // your place in your own yard
  from: { x: number; z: number }; // where a broom hit you
  wrong: boolean; // told that this is not your coop
  safe: number; // seconds in which nobody can knock you down (again)
  hold?: Chick;
  team: number;
  catches: number;
  gold: number; // golden ones brought home
  tilt: number;
  squash: number;
  walk: number;
  spin: number;
  hurt: number; // grace after a car, so one car is one hit
  punch: number; // a throw's arm swing
  splash: number;
  who: Player;
  halo: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>; // under a carrier: the one to tackle
  pin: Tag; // the name over your head
  pinT: number; // seconds it still shows
  told: number; // when the phone was last told its button label and team colour
  word: string; // ...and what that label was
}
/** A crate or a barrel. At rest it is as solid as a wall (its disc is in DISCS); in someone's hands or in the air the disc is out of the way. */
interface Loose {
  disc: Disc;
  i: number; // its copy among the instanced crates or barrels
  state: "rest" | "held" | "air";
  x: number;
  z: number;
  y: number;
  vy: number;
  kx: number;
  kz: number;
  ry: number;
  roll: number;
  by?: Avatar; // thrown by, and still flying: it knocks down whoever it hits
  still: boolean; // drawn where it is: its instance is left alone
}
interface Chick {
  m: HenModel;
  x: number;
  z: number;
  y: number;
  vy: number;
  kx: number;
  kz: number;
  dir: number;
  think: number;
  idle: boolean;
  side: number;
  blocked: number;
  hop: number;
  stun: number;
  state: "loose" | "held" | "pen" | "off"; // off: the golden one, before it arrives
  gold: boolean;
  holder?: Avatar;
  team: number;
  release: number; // lobby only: when a chicken in the coop is let out again
  peck: number;
  scared: boolean; // running from someone (a fresh scare reacts quickly)
  slot: number; // where it roosts in the coop (penSlot)
  tell: number; // crouching, about to hop out of a dive's way
  away: [number, number]; // ...in this direction
  fluster: number; // just dodged: puffed up and wobbly, can't dodge again
  penT: number; // when it was locked in
  by?: Avatar; // who threw it: they get the credit if it lands in a coop
}
interface Car {
  g: THREE.Group;
  color: number;
  lane: number;
  dir: number;
  z: number;
  v: number;
}
interface Nut {
  m: THREE.Mesh;
  mark: THREE.Mesh;
  x: number;
  z: number;
  y: number;
  vy: number;
  landed: boolean;
  age: number;
}
interface Tree {
  disc: Disc;
  i: number; // its copy in the instanced palms
  nuts: number;
  cd: number;
  sway: number;
  still: boolean; // done swaying: its instance is left alone
}

/** A penyapu lidi (coconut-leaf broom), bristles away from you along +z. */
const makeBroom = () => {
  const g = new THREE.Group();
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.9, 6), clay(0xb98a52));
  const lidi = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.24, 0.65, 9), clay(0xe0b75e));
  stick.position.y = -0.45;
  lidi.position.y = -1.15;
  g.add(stick, lidi);
  for (const m of [stick, lidi]) m.castShadow = true;
  const pivot = new THREE.Group();
  g.rotation.x = -Math.PI / 2;
  pivot.add(g);
  return pivot;
};
const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/**
 * The street. With no `finish` it is the lobby: roam, dive at chickens, dodge cars; chickens put in a coop are let out
 * again after a few seconds, and a shower comes every 50 s. With `finish` it is a round: nineteen chickens loose, two teams
 * (seat order: even / odd, four a side), 4 minutes, two showers (see RAINS); `finish` is called once, at 0:00 (sooner after a "Last call!").
 */
export function arena(root: HTMLElement, room: Room, finish: Finish | undefined, _opts: Options): Cleanup {
  const st = stage(root);
  const { scene, camera } = st;
  st.shadowReach(Math.hypot(view.w0, HALF_D) + 1);
  Object.assign(scene.fog as THREE.Fog, { near: 95, far: 260 }); // the long lens stands ~65 m off: no haze over the field
  const fx = new Particles(scene); // what glows: stars, sparks, the team burst at a coop
  const stuff = new Particles(scene, { glow: false, size: 0.26, gravity: 4, drag: 2.2 }); // what is matter: feathers float, mud and dust fall
  sfx.log.length = 0; // tests read what this street played
  const seed = (Math.random() * 1e9) | 0;
  resetProps();
  const field = makeField(seed);
  let gone = false;
  let over = false;

  // --- the set ---
  const coopTags: Tag[] = [];
  st.ground.position.y = -4;
  const set = street(scene);
  const { roofs } = set;
  const wet = patches(scene, field);
  const fill = new THREE.HemisphereLight(0xa8c4ff, 0x7a6a50, 0); // moonlight from all over: at night players and chickens still stand out
  scene.add(fill);
  PENS.forEach((pen, t) => {
    const n = tag(2);
    n.sprite.position.set(pen.x, 3.1, pen.z);
    n.sprite.visible = !!finish;
    scene.add(n.sprite);
    coopTags.push(n);
    const broom = makeBroom(); // leans by the gate: this is where you defend
    broom.scale.setScalar(1.6);
    broom.position.set(pen.x + pen.s * (PEN_W / 2 + 0.2), 2.25, pen.z + 1.5);
    broom.rotation.set(Math.PI / 2 - 0.12, 0, 0);
    scene.add(broom);
    const p = makeCar(t ? 0xb8c0c8 : 0xe9dfc8, !!t); // Biru has a saloon, Kuning a pickup
    p.position.set(PARKED_CARS[t].x, 0, PARKED_CARS[t].z);
    p.rotation.y = t ? Math.PI : 0;
    scene.add(p);
  });

  // the washing: a line between two posts, clothes that sway in the breeze and flap harder when someone brushes past
  const shirts: { p: THREE.Group; x: number; z: number; flutter: number; phase: number }[] = [];
  LINES.forEach((l) => {
    const woody = clay(0x7d5b3c);
    for (const x of [l.x0, l.x1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 2.15, 7), woody);
      post.position.set(x, 1.07, l.z);
      post.castShadow = true;
      scene.add(post);
    }
    const rope = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(l.x1 - l.x0), 0.025, 0.025), clay(0xeee6d4, { bump: 0 }));
    rope.position.set((l.x0 + l.x1) / 2, 2.0, l.z);
    scene.add(rope);
    const N = 6;
    for (let i = 0; i < N; i++) {
      const p = washing(i + (l.x0 < 0 ? 0 : 3));
      const x = l.x0 + ((i + 0.5) / N) * (l.x1 - l.x0);
      p.position.set(x, 2.0, l.z);
      scene.add(p);
      shirts.push({ p, x, z: l.z, flutter: 0, phase: i * 1.7 });
    }
  });

  // the kit's pieces load a moment after the field is up; the round does not wait
  const trees: Tree[] = DISCS.filter((d) => d.kind === "tree").map((disc, i) => ({ disc, i, nuts: 3, cd: 0, sway: 0, still: true }));
  let palms: THREE.InstancedMesh[] = []; // every palm that can be bumped, one draw per part
  const loot: Loose[] = PROPS.map((disc, n) => ({ disc, i: PROPS.slice(0, n).filter((d) => d.kind === disc.kind).length, state: "rest", x: disc.x, z: disc.z, y: 0, vy: 0, kx: 0, kz: 0, ry: n * 1.9, roll: 0, still: false }));
  const lootMesh: Partial<Record<Disc["kind"], THREE.InstancedMesh[]>> = {};
  const palmAt = new THREE.Matrix4();
  const palmTurn = new THREE.Euler();
  const palmSize = new THREE.Vector3(PALM, PALM, PALM);
  const kit = loadKit();
  kit
    .then((k) => {
      if (gone) return;
      const place = (x: number, z: number, ry = 0) => new THREE.Matrix4().makeRotationY(ry).setPosition(x, 0, z);
      const by = (kind: Disc["kind"]) => DISCS.filter((d) => d.kind === kind);
      const forest = k.many("tree", trees.map((t) => place(t.disc.x, t.disc.z, t.disc.x * 3).scale(palmSize)));
      scene.add(forest);
      palms = forest.children as THREE.InstancedMesh[];
      const many = (name: KitName, list: Disc[], s = 1) => scene.add(k.many(name, list.map((d, i) => place(d.x, d.z, i * 1.9).scale(new THREE.Vector3(s, s, s)))));
      for (const kind of ["crate", "barrel"] as const) {
        const g = k.many(kind, by(kind).map((d) => place(d.x, d.z)));
        scene.add(g);
        lootMesh[kind] = g.children as THREE.InstancedMesh[];
        for (const m of lootMesh[kind]) m.frustumCulled = false; // they get about
      }
      many("lantern", by("lantern"));
      // the odd lengths of fence; nothing closes the place in
      const fence = FENCES.flatMap((f) => Array.from({ length: f.n }, (_, i) => {
        const o = (i - (f.n - 1) / 2) * FENCE_LEN;
        return f.along === "x" ? place(f.x + o, f.z) : place(f.x, f.z + o, Math.PI / 2);
      }));
      scene.add(k.many("fence", fence));
    })
    .catch((e) => console.error("kit failed to load", e));

  // --- effects: rings, floating words, shake ---
  const v3 = new THREE.Vector3();
  const mat4 = new THREE.Matrix4();
  const MATTER = new Set([0xfff3df, 0xc58a55, 0xf2d9a4, 0x8a6040, 0x6fbf5a, 0x6b4a33, 0xd8d2c6]); // dust, feathers, mud, leaves, coconut, smoke: no glow
  const burst = (x: number, y: number, z: number, color: number, o: Parameters<Particles["burst"]>[2]) => (MATTER.has(color) ? stuff : fx).burst(v3.set(x, y, z), tone(color), o);
  type Ring = { m: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>; age: number; max: number; r: number };
  const rings: Ring[] = [];
  const spare: Ring["m"][] = []; // rings come and go all the time (rain ripples): reuse them
  const ringGeo = new THREE.RingGeometry(0.8, 1, 32);
  const ring = (x: number, y: number, z: number, color: number, r: number) => {
    const m = spare.pop() ?? new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    m.material.color.copy(tone(color));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y + 0.08, z);
    scene.add(m);
    rings.push({ m, age: 0, max: 0.45, r });
  };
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
  const FEATHER = [0xfff3df, 0xc58a55, 0xf2d9a4];
  const CAR_COLORS = [0xc8483f, 0xb8c0c8, 0x4f9a7a, 0x9a86c0, 0xf0e6d0, 0x4a4650]; // never a team colour

  // --- players ---
  type Saved = Record<string, [number, number]>;
  const saved: Saved = finish ? {} : ((room.state as { pos?: Saved } | undefined)?.pos ?? {});
  const avatars = new Map<string, Avatar>();
  // where a roof or a palm hides you, your outline shows through in your team colour
  const ghostGeo = new THREE.CapsuleGeometry(0.2, 1.2, 4, 12);
  const haloGeo = new THREE.RingGeometry(0.85, 1.1, 32);
  const markGeo = new THREE.RingGeometry(CATCH - 0.14, CATCH, 40);
  const discGeo = new THREE.CircleGeometry(CATCH - 0.14, 40);
  const ghostMats = TEAM_COLORS.map((c) => new THREE.MeshBasicMaterial({ color: tone(c), depthFunc: THREE.GreaterDepth, depthWrite: false }));
  const add = (p: Player) => {
    if (avatars.has(p.id) || (finish && !p.inRound)) return; // late joiners wait for the next round
    const n = avatars.size;
    const team = n % 2;
    const fig = buddy({ shirt: TEAM_COLORS[team], strap: p.color, shorts: 0x6b5a45, hem: 0.28, towel: 0xf1ebdc, hat: true }); // in the yard: towel round the neck, three-quarter shorts
    fig.chest.add(hat(team)); // seen from above the hat is what shows most: it says the team, the ring at your feet and your name say which one is you
    bake(fig.chest, false); // shirt, head and hat: one mesh per material (the arms still swing)
    const g = fig.root;
    g.traverse((o) => (o.renderOrder = 2)); // after the see-through silhouette, so it only shows where something hides you
    const ghost = new THREE.Mesh(ghostGeo, ghostMats[team]);
    ghost.position.y = 0.95;
    ghost.renderOrder = 1;
    fig.body.add(ghost); // lies down with you
    const pin = tag(0.85);
    scene.add(pin.sprite);
    const was = saved[p.id];
    const k = Math.floor(n / 2) % 4;
    if (Array.isArray(was) && was.every(Number.isFinite)) g.position.set(was[0], 0, was[1]);
    else g.position.set(spawn(team, k).x, 0, spawn(team, k).z); // each team in its own yard, by the road
    g.rotation.y = team ? -Math.PI / 2 : Math.PI / 2; // facing the road
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(RADIUS, 24), new THREE.MeshBasicMaterial({ color: 0x2e2530, transparent: true, opacity: 0.2, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    const r = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.75, 28), new THREE.MeshBasicMaterial({ color: tone(p.color), side: THREE.DoubleSide }));
    r.position.z = 0.01;
    shadow.add(r);
    const halo = new THREE.Mesh(haloGeo, new THREE.MeshBasicMaterial({ color: tone(TEAM_COLORS[team]), transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    halo.rotation.x = -Math.PI / 2;
    const mark = new THREE.Mesh(markGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
    const disc = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
    mark.rotation.x = -Math.PI / 2;
    mark.add(disc);
    mark.visible = false;
    scene.add(g, shadow, halo, mark);
    const broom = makeBroom();
    broom.position.set(0, 1, 0.25);
    broom.visible = false;
    g.add(broom);
    avatars.set(p.id, { mesh: g, fig, shadow, ix: 0, iz: 0, vx: 0, vz: 0, kx: 0, kz: 0, vy: 0, air: false, state: "walk", st: 0, want: 0, btn: false, aim: 0, mark, disc, swat: false, sweepT: 0, broom, home: spawn(team, k), from: { x: 0, z: 0 }, wrong: false, safe: 0, team, catches: 0, gold: 0, tilt: 0, squash: 0, walk: 0, spin: 0, hurt: 0, punch: 0, splash: 0, who: p, halo, pin, pinT: 4, told: 0, word: "" });
  };
  for (const p of room.players.values()) add(p);
  room.onJoin = add;
  // the phone: its button says what a press does now (Pounce / Throw / Grab / Sweep), the pad takes your team colour, and big moments get a word and a buzz
  const tell = (a: Avatar, f: Feedback) => room.send(a.who, f);
  const word = (a: Avatar) => (a.hold || a.prop ? "Throw" : a.foe ? "Sweep" : a.near ? "Grab" : "Pounce");
  const sync = (a: Avatar, now: number) => {
    a.told = now;
    a.word = word(a);
    tell(a, { label: { pounce: a.word }, tint: hex(tone(TEAM_COLORS[a.team]).getHex()) });
  };
  room.onInput = (p, d) => {
    const a = avatars.get(p.id);
    const s = d as InputState | null;
    // press to throw a chicken, grab a prop or sweep a raider; else hold to aim and let go to pounce, or to throw the prop (latched: it can arrive just before you can act)
    if (a && s?.pounce === true && !a.btn) (a.btn = true), (a.swat = !a.hold && !!a.foe), (a.grab = a.hold ? undefined : a.near), a.hold || a.swat || a.grab ? (a.want = 0.15) : (a.aim = 1e-3);
    else if (a && a.btn && s?.pounce !== true) {
      if (a.aim && s) a.want = 0.15; // a phone that dropped out lets go without a jump
      a.btn = false;
      a.aim = 0;
    }
    const stick = s?.move; // null = phone dropped: stand still
    const v = (stick && typeof stick === "object" ? stick : { x: 0, y: 0 }) as { x: number; y: number };
    if (!a || !Number.isFinite(v.x) || !Number.isFinite(v.y)) return; // untrusted: one NaN would spread to every player it touches
    const len = Math.hypot(v.x, v.y);
    const k = over ? 0 : len > 1 ? 1 / len : 1; // clamp untrusted input to unit length
    a.ix = v.x * k;
    a.iz = v.y * k;
  };

  // --- chickens ---
  const hens: Chick[] = [];
  const addHen = (x: number, z: number, gold = false) => {
    const m = chicken(hens.length, gold);
    m.root.position.set(x, 0, z);
    m.root.scale.setScalar(gold ? 2.2 : 1.85); // a toy-sized chicken: easy to see from the big screen
    m.root.traverse((o) => o instanceof THREE.Mesh && (o.castShadow = true));
    scene.add(m.root);
    const h: Chick = { m, x, z, y: 0, vy: 0, kx: 0, kz: 0, dir: Math.random() * 6.28, think: Math.random(), idle: false, side: Math.random() < 0.5 ? 1 : -1, blocked: 0, hop: 0, stun: 0, state: gold ? "off" : "loose", gold, team: -1, release: 0, peck: 0, scared: false, slot: 0, penT: 0, tell: 0, away: [0, 0], fluster: 0 };
    hens.push(h);
    return h;
  };
  for (const p of henSpawns(seed)) addHen(p.x, p.z); // nine a side, the same spots turned round, and one in the middle of the road
  const goldens = GOLDEN_Z.map(() => addHen(0, 0, true)); // wait out of sight until GOLD_AT (never in the lobby)
  const loose = () => hens.filter((h) => h.state === "loose" || h.state === "held").length;
  const worth = (h: Chick) => (h.gold ? GOLD : 1);
  // its glow on the ground: gold in the middle, nothing at the rim
  const auraGeo = new THREE.CircleGeometry(1.7, 32).rotateX(-Math.PI / 2);
  auraGeo.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: auraGeo.attributes.position.count }, (_, i) => (i ? [0, 0, 0] : [0.6, 0.36, 0])).flat(), 3));
  const auras = goldens.map(() => new THREE.Mesh(auraGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
  for (const m of auras) (m.visible = false), scene.add(m);
  const henShadows = new THREE.InstancedMesh(new THREE.CircleGeometry(0.3, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x2e2530, transparent: true, opacity: 0.25, depthWrite: false }), hens.length);
  henShadows.frustumCulled = false;
  scene.add(henShadows);
  const henDraw = flock(scene, hens.filter((c) => !c.gold).map((c) => c.m)); // nineteen chickens, one draw per body part (the golden one has its own shine)
  const teamScore = [0, 0];

  // --- cars, warnings, coconuts ---
  const cars: Car[] = [];
  const warns: { lane: number; t: number; m: THREE.Mesh }[] = [];
  let nextCar = 2.5;
  const warnMat = new THREE.MeshBasicMaterial({ color: 0xff5a5a, transparent: true, opacity: 0.6, depthWrite: false });
  const addWarn = (lane: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(CAR.wid, 2.6), warnMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(LANES[lane], 0.08, lane ? HALF_D - 2 : -HALF_D + 2); // where the car will come in
    scene.add(m);
    warns.push({ lane, t: 1.1, m });
    sfx.play("horn");
    set.scare(); // the mynahs on the wires fly up
  };
  const parked = new Map<number, THREE.Group[]>(); // cars that left the street, by colour, to drive again (no new meshes every few seconds)
  const spawnCar = (lane: number, z?: number) => {
    const dir = lane === 0 ? 1 : -1;
    const color = pick(CAR_COLORS);
    const g = parked.get(color)?.pop() ?? makeCar(color, CAR_COLORS.indexOf(color) % 3 === 1);
    g.rotation.y = dir > 0 ? 0 : Math.PI;
    scene.add(g);
    cars.push({ g, color, lane, dir, z: z ?? -dir * (HALF_D + 3.2), v: 7 + Math.random() * 4 });
    if (z === undefined) pop(LANES[lane], 1.8, -dir * (HALF_D - 1), "BEEP!", "#ffd661");
  };
  const nuts: Nut[] = [];
  const markMat = new THREE.MeshBasicMaterial({ color: 0xff5a5a, transparent: true, opacity: 0.55, depthWrite: false });
  const nutMat = clay(0x6b4a33, { roughness: 0.6 });
  const dropNut = (t: Tree, at?: [number, number]) => {
    const a = Math.random() * 6.28;
    const d = 0.5 + Math.random() * 1.4;
    const x = at?.[0] ?? t.disc.x + Math.cos(a) * d;
    const z = at?.[1] ?? t.disc.z + Math.sin(a) * d;
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), nutMat);
    m.castShadow = true;
    const mark = new THREE.Mesh(new THREE.CircleGeometry(0.5, 20), markMat);
    mark.rotation.x = -Math.PI / 2;
    mark.position.set(x, 0.07, z);
    mark.scale.setScalar(0.2);
    scene.add(m, mark);
    nuts.push({ m, mark, x, z, y: 3.6 * PALM, vy: 0, landed: false, age: 0 });
    sfx.play("fall");
    t.nuts--;
  };
  /** Something bumped the trunk: it sways, leaves fly, and a coconut comes down somewhere near. */
  const bump = (t: Tree, now: number) => {
    if (now < t.cd) return;
    t.cd = now + 1400;
    t.sway = 1;
    burst(t.disc.x, 3.7 * PALM, t.disc.z, 0x6fbf5a, { n: 14, speed: 2.2, up: 1.2, life: 0.9 });
    if (t.nuts > 0) dropNut(t);
  };

  // --- score, clock, HUD ---
  const hud = document.createElement("div");
  hud.className = "hud duel"; // Biru left of the clock, Kuning right of it: neither covers more of one yard
  const clock = document.createElement("div");
  clock.className = "clock";
  clock.innerHTML = "<b>4:00</b>";
  const clockText = clock.querySelector("b")!;
  const drawHud = () => {
    const row = (color: string, label: string, n: number | string, cls = "") => {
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
    const rows: HTMLElement[] = [];
    const sizes = [0, 0];
    for (const a of avatars.values()) sizes[a.team]++;
    TEAM_NAMES.forEach((n, t) => {
      rows.push(row(hex(tone(TEAM_COLORS[t]).getHex()), `Team ${n}${sizes[t] < sizes[1 - t] ? " · Underdog" : ""}`, teamScore[t], "team"));
    });
    const left = document.createElement("small");
    const rich = goldens.filter((g) => g.state === "loose" || g.state === "held").length;
    left.textContent = `Chickens loose: ${loose()}${rich ? ` · ★ ${rich} golden +${GOLD}` : ""}`;
    hud.replaceChildren(rows[0], left, rows[1]);
    coopTags.forEach((n, t) => n.set(String(teamScore[t]), hex(tone(TEAM_COLORS[t]).getHex())));
  };
  let t0 = performance.now();
  if (finish) {
    root.append(hud);
    document.querySelector(".topbar .slot")?.prepend(clock);
    drawHud();
    t0 = performance.now();
  }

  // --- camera: zoom so the whole street fills the stage ---
  // frame the four corners of the yards; whatever else that shows is in play too (`view`)
  const corners = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => new THREE.Vector3(sx * HALF_W, 0, sz * HALF_D)));
  const aim = new THREE.Vector3(0, 0.5, 0);
  const camBase = new THREE.Vector3();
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
    camera.fov = FOV;
    camera.updateProjectionMatrix();
    let lo = 5;
    let hi = 250;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      setCam(mid);
      const e = extent();
      if ((e[1] - e[0]) / 2 < 1 && (e[3] - e[2]) / 2 < 1) hi = mid;
      else lo = mid;
    }
    setCam(hi);
    const e = extent();
    camera.projectionMatrix.elements[8] = (e[0] + e[1]) / 2;
    camera.projectionMatrix.elements[9] = (e[2] + e[3]) / 2;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camBase.copy(camera.position);
    // the edge of the screen is the only fence: find the ground in its corners (at the far side, room for a head and a hat)
    const at = (x: number, y: number, up: number) => {
      const eye = new THREE.Vector3(x, y, -1).unproject(camera);
      const ray = new THREE.Vector3(x, y, 1).unproject(camera).sub(eye);
      return eye.addScaledVector(ray, (up - eye.y) / ray.y);
    };
    const [near, far] = [at(1, -1, 0), at(1, 1, 3.2)];
    const k = (far.x - near.x) / (far.z - near.z);
    view.z0 = Math.min(far.z, 0.5 - HALF_D); // never less than the yards
    view.z1 = Math.max(near.z, HALF_D);
    view.w0 = Math.min(43, near.x + k * (view.z0 - near.z)); // the painted ground ends at 44
    view.w1 = near.x + k * (view.z1 - near.z);
  };
  const observer = new ResizeObserver(fit); // made after the stage's own, so it runs after the stage resizes
  observer.observe(root);
  fit();

  // --- rules ---
  const facing = (a: Avatar) => [Math.sin(a.mesh.rotation.y), Math.cos(a.mesh.rotation.y)] as const;

  /** Let go of the chicken in your arms: it tumbles out, dazed, and wants to run. */
  const dropHen = (a: Avatar) => {
    const h = a.hold;
    if (!h) return;
    a.hold = undefined;
    h.state = "loose";
    h.holder = undefined;
    const p = a.mesh.position;
    Object.assign(h, { x: p.x, z: p.z, y: p.y + 1.4, vy: 3, kx: (Math.random() - 0.5) * 4, kz: (Math.random() - 0.5) * 4, stun: 1.4 });
    burst(p.x, p.y + 1.6, p.z, 0xfff3df, { n: 8, speed: 2, up: 1, life: 0.5 });
  };
  /** ...or of the crate: it just falls. */
  const dropProp = (a: Avatar) => {
    const k = a.prop;
    if (!k) return;
    a.prop = undefined;
    const p = a.mesh.position;
    Object.assign(k, { state: "air", x: p.x, z: p.z, y: p.y + 1.6, vy: 2, kx: (Math.random() - 0.5) * 3, kz: (Math.random() - 0.5) * 3, by: undefined });
  };
  /** You are on the floor: tripped, run over, or bonked. `secs` of stars before you can get up. */
  const fall = (a: Avatar, secs: number, word: string, color = "#ffd661") => {
    const p = a.mesh.position;
    dropHen(a);
    dropProp(a);
    a.state = "down";
    a.st = secs;
    a.spin = 0;
    pop(p.x, p.y + 2.1, p.z, word, color);
    burst(p.x, p.y + 1.7, p.z, 0xffd661, { n: 12, speed: 2.2, up: 2, life: 0.7 });
  };

  /** Can this player be knocked down now? Not in the air, on the floor, or just up again. */
  const fair = (b: Avatar) => !b.air && b.state !== "down" && b.safe <= 0;
  /** Someone, or something thrown, hits `b`: they fly about 4 m along (dx, dz) and lose what they hold. Teammates too. */
  const knock = (b: Avatar, dx: number, dz: number, by: Avatar) => {
    const q = b.mesh.position;
    const h = b.hold;
    fall(b, 1, h ? "TACKLE!" : pick(["KAPOW!", "BAM!", "Terbang!"]), "#ffffff");
    if (h) h.stun = 0.5; // a scramble, not a free steal
    Object.assign(b, { vx: 0, vz: 0, kx: dx * 6, kz: dz * 6, vy: 6, air: true, spin: 7, safe: SAFE }); // `safe` starts to run once they are up
    ring(q.x, 0, q.z, 0xffffff, 1.6);
    burst(q.x, 1, q.z, 0xfff3df, { n: 18, speed: 3.5, up: 2.5, life: 0.7 });
    sfx.play("thwack");
    tell(b, { note: h ? "Tackled!" : "Knocked over!", buzz: 200 });
    tell(by, { note: h ? "Tackle!" : "Hit!", flash: "pounce" });
  };

  /** Rivals at your own coop within reach of a broom, nearest first: also flat on the floor, just up again or in mid-jump, so a raider cannot keep jumping. */
  const raiders = (a: Avatar, reach: number) => {
    const p = a.mesh.position;
    const d = (b: Avatar) => Math.hypot(b.mesh.position.x - p.x, b.mesh.position.z - p.z);
    const at = (b: Avatar) => inPen(b.mesh.position.x, b.mesh.position.z, GUARD) === a.team;
    return at(a) ? [...avatars.values()].filter((b) => b.team !== a.team && b.state !== "swept" && at(b) && d(b) < reach).sort((x, y) => d(x) - d(y)) : [];
  };
  /** The raider a press would sweep away now: you need free hands, and to be on your feet. */
  const intruder = (a: Avatar) => (a.state !== "walk" || a.air || a.hold || a.prop || a.aim || a.sweepT > 0 || over ? undefined : raiders(a, SWEEP)[0]);
  /** Swing the broom: every raider in reach flies back to their own yard and drops what they hold. */
  const sweep = (a: Avatar) => {
    const p = a.mesh.position;
    const hit = raiders(a, SWEEP + 0.5); // a little more than promised: they moved since the press
    a.swat = false;
    a.sweepT = SWEEP_CD;
    sfx.play("whoosh", { pitch: 0.8 });
    if (hit[0]) a.mesh.rotation.y = Math.atan2(hit[0].mesh.position.x - p.x, hit[0].mesh.position.z - p.z);
    for (const b of hit) {
      const q = b.mesh.position;
      fall(b, HOMEWARD, "SAPU!", hex(tone(TEAM_COLORS[a.team]).getHex()));
      Object.assign(b, { state: "swept", from: { x: q.x, z: q.z }, air: true, vx: 0, vz: 0, kx: 0, kz: 0, vy: 0, want: 0, safe: SAFE, hurt: HOMEWARD + 0.5 });
      ring(q.x, 0, q.z, 0xffffff, 1.8);
      burst(q.x, 0.6, q.z, 0xfff3df, { n: 22, speed: 3.5, up: 2.5, life: 0.7 });
      sfx.play("thwack");
      tell(b, { note: "Swept home!", buzz: 250 });
      tell(a, { note: "Swept away!", flash: "pounce", buzz: 60 });
    }
  };

  /** The pounce you would make now: its speeds, the ground it passes over (walls stop it) and where the hands come down. */
  const jump = (a: Avatar, short: number) => {
    const p = a.mesh.position;
    const ang = Math.hypot(a.ix, a.iz) > 0.3 ? Math.atan2(a.ix, a.iz) : a.mesh.rotation.y; // where the stick points, or where you face
    const fx_ = Math.sin(ang);
    const fz_ = Math.cos(ang);
    const k = grip(field, p.x, p.z).k > 0.5 ? 1 : 0.55; // mud: a sad little hop
    const v = Math.max(DIVE_V, Math.hypot(a.vx, a.vz) + 0.6) * k * short; // a running pounce keeps its run
    const vy = DIVE_UP * (k < 1 ? 0.8 : 1);
    const secs = (2 * vy) / GRAVITY;
    const q = { x: p.x, z: p.z };
    const path: [number, number, number][] = []; // x, z and the height to draw it at
    for (let i = 0; i < STEPS; i++) {
      const t = ((i + 1) / STEPS) * secs;
      q.x += (fx_ * v * secs) / STEPS;
      q.z += (fz_ * v * secs) / STEPS;
      walls(q, RADIUS);
      path.push([q.x, q.z, 1.2 + vy * t - (GRAVITY / 2) * t * t - (i / STEPS) * 0.9]);
    }
    return { ang, fx_, fz_, v, vy, secs, path, x: q.x + fx_ * REACH, z: q.z + fz_ * REACH };
  };
  /** How fast a chicken runs from someone `d` m away, when it fears anyone within `R`. */
  const flight = (c: Chick, d: number, R: number) => Math.min(c.gold ? 6 : 4.8, FLEE * (c.gold ? 1.4 : 1) * (1 + (1 - d / R) * 0.5));
  /** Which way a chicken bolts from a jump: away from a point a little behind the jumper, so one at your feet runs ahead of you. */
  const bolt = (c: Chick, l: ReturnType<typeof jump>, p: { x: number; z: number }) => Math.atan2(c.x - p.x + l.fx_, c.z - p.z + l.fz_);
  /** How far from the hands a chicken will be when they come down: a jump makes it bolt straight on (see `dive`), unless it dodges or someone else is nearer. */
  const foresee = (c: Chick, l: ReturnType<typeof jump>, p: { x: number; z: number }) => {
    const q = { x: c.x, z: c.z };
    const dir = bolt(c, l, p);
    const R = c.gold ? 5.25 : 4.2;
    const step = l.secs / STEPS;
    l.path.forEach(([x, z], i) => {
      const d = Math.hypot(q.x - x, q.z - z);
      if ((i + 1) * step <= c.stun || d >= R) return;
      const go = flight(c, d, R) * grip(field, q.x, q.z).k * step;
      q.x += Math.sin(dir) * go;
      q.z += Math.cos(dir) * go;
      walls(q, HEN_R);
    });
    return Math.hypot(q.x - l.x, q.z - l.z);
  };
  /** The jump to make: full length, or shorter if that is what lands on someone (running right up to a chicken must not mean flying over it). `sees`: it will hit, unless they turn or dodge. */
  const leap = (a: Avatar) => {
    const p = a.mesh.position;
    const near = hens.filter((c) => c.state === "loose" && c.y < 0.5 && Math.hypot(c.x - p.x, c.z - p.z) < 6.5);
    const foes = [...avatars.values()].filter((b) => b.team !== a.team && fair(b));
    const on = (b: Avatar, l: ReturnType<typeof jump>) => Math.hypot(b.mesh.position.x + b.vx * l.secs - l.x, b.mesh.position.z + b.vz * l.secs - l.z) < SURE;
    const tries = [1, 0.75, 0.5, 0.25].map((short) => jump(a, short));
    const settled = hens.filter((c) => c.state === "pen" && c.team !== a.team && performance.now() - c.penT >= ROOST);
    // first a rival who carries a chicken, then a loose chicken, then one settled in their coop, then any rival
    for (const hits of [
      (l: ReturnType<typeof jump>) => foes.some((b) => b.hold && on(b, l)),
      (l: ReturnType<typeof jump>) => near.some((c) => foresee(c, l, p) < SURE),
      (l: ReturnType<typeof jump>) => inPen(l.x, l.z, 0.3) === 1 - a.team && settled.some((c) => Math.hypot(c.x - l.x, c.z - l.z) < HAND),
      (l: ReturnType<typeof jump>) => foes.some((b) => on(b, l)),
    ]) {
      const l = tries.find(hits);
      if (l) return { ...l, sees: true };
    }
    return { ...tries[0], sees: false };
  };

  // --- crates and barrels: grab one, carry it overhead, throw it. It stays where it lands, solid again ---
  const TALL = new Set(["tree", "rambutan", "pole"]);
  /** Does something flying at height y hit this, or pass over it? Trunks, poles and houses always; a car, a stall or a hutch when low. */
  const tall = (hit: ReturnType<typeof walls>, y: number) => !!hit && ("kind" in hit ? TALL.has(hit.kind) : Math.min(hit.w, hit.d) > (y < 2 ? 1.2 : 3));
  /** The throw you would make now, like `leap`: its path, where it comes down, and whether it will hit a rival on the way. */
  const lob = (a: Avatar) => {
    const p = a.mesh.position;
    const ang = Math.hypot(a.ix, a.iz) > 0.3 ? Math.atan2(a.ix, a.iz) : a.mesh.rotation.y;
    const fx_ = Math.sin(ang);
    const fz_ = Math.cos(ang);
    const secs = (THROW_UP + Math.sqrt(THROW_UP ** 2 + 2 * GRAVITY * OVERHEAD)) / GRAVITY;
    const q = { x: p.x + fx_ * 0.6, z: p.z + fz_ * 0.6 };
    const path: [number, number, number][] = [];
    let sees = false;
    for (let i = 0; i < STEPS; i++) {
      const t = ((i + 1) / STEPS) * secs;
      const y = OVERHEAD + THROW_UP * t - (GRAVITY / 2) * t * t;
      const to = { x: q.x + (fx_ * THROW * secs) / STEPS, z: q.z + (fz_ * THROW * secs) / STEPS };
      if (!tall(walls({ ...to }, 0.3), y)) Object.assign(q, to);
      sees ||= y < 2.2 && [...avatars.values()].some((b) => b.team !== a.team && fair(b) && Math.hypot(b.mesh.position.x + b.vx * t - q.x, b.mesh.position.z + b.vz * t - q.z) < 0.8);
      path.push([q.x, q.z, y]);
    }
    return { ang, fx_, fz_, path, x: q.x, z: q.z, sees };
  };
  /** The crate or barrel right in front of an empty-handed player, unless a chicken is just as close. */
  const within = (a: Avatar) => {
    if (a.state !== "walk" || a.air || a.hold || a.prop || a.aim || over) return;
    const p = a.mesh.position;
    const [fx_, fz_] = facing(a);
    let best: Loose | undefined;
    let bd = 0.45;
    for (const k of loot) {
      const d = Math.hypot(k.x - p.x, k.z - p.z);
      if (k.state === "rest" && d - k.disc.r - RADIUS < bd && (k.x - p.x) * fx_ + (k.z - p.z) * fz_ > d * 0.5) (bd = d - k.disc.r - RADIUS), (best = k);
    }
    return best && !hens.some((c) => c.state === "loose" && Math.hypot(c.x - p.x, c.z - p.z) < 1.4) ? best : undefined;
  };
  const take = (a: Avatar, k: Loose) => {
    if (k.state !== "rest" || Math.hypot(k.x - a.mesh.position.x, k.z - a.mesh.position.z) > 2) return; // someone was quicker
    k.state = "held";
    k.still = false;
    k.disc.x = k.disc.z = 1e3; // out of everyone's way
    a.prop = k;
    sfx.play("pop", { pitch: 0.6 });
    burst(k.x, 0.2, k.z, 0xfff3df, { n: 8, speed: 1.5, up: 0.8, life: 0.5 });
  };
  const hurl = (a: Avatar) => {
    const k = a.prop!;
    const l = lob(a);
    const p = a.mesh.position;
    a.mesh.rotation.y = l.ang;
    a.prop = undefined;
    a.punch = 0.3;
    Object.assign(k, { state: "air", x: p.x + l.fx_ * 0.6, z: p.z + l.fz_ * 0.6, y: OVERHEAD, vy: THROW_UP, kx: l.fx_ * THROW, kz: l.fz_ * THROW, by: a });
    sfx.play("whoosh", { pitch: 0.7 });
  };
  const flyProp = (k: Loose, h: number) => {
    k.vy -= GRAVITY * h;
    k.y += k.vy * h;
    k.x += k.kx * h;
    k.z += k.kz * h;
    keepIn(k);
    k.roll += h * 9;
    const q = { x: k.x, z: k.z };
    const hit = walls(q, 0.3);
    if (tall(hit, k.y)) {
      // off a trunk, a pole or a house (and a palm drops a coconut)
      Object.assign(k, { x: q.x, z: q.z, kx: k.kx * -0.3, kz: k.kz * -0.3, by: undefined });
      sfx.play("thud");
      const tr = trees.find((o) => o.disc === hit);
      if (tr) bump(tr, performance.now());
    }
    if (k.by) {
      const v = Math.hypot(k.kx, k.kz) || 1;
      for (const b of avatars.values()) {
        const o = b.mesh.position;
        if (b === k.by || !fair(b) || k.y > o.y + 2.3 || Math.hypot(o.x - k.x, o.z - k.z) > 0.95) continue;
        knock(b, k.kx / v, k.kz / v, k.by);
        Object.assign(k, { kx: k.kx * -0.2, kz: k.kz * -0.2, vy: 3, by: undefined });
        break;
      }
      for (const c of hens) if (c.state === "loose" && c.stun < 1 && k.y < 0.9 && Math.hypot(c.x - k.x, c.z - k.z) < 0.8) Object.assign(c, { stun: 2.5, vy: 3 }), pop(c.x, 1.3, c.z, "Kok?!", "#ffffff"), sfx.play("cluck", { pitch: 0.8 });
    }
    if (k.y > 0) return;
    k.y = 0;
    k.by = undefined;
    sfx.play("thud", { pitch: 1.3, vol: 0.7 });
    burst(k.x, 0.1, k.z, 0xfff3df, { n: 10, speed: 2, up: 0.8, life: 0.5 });
    const pen = inPen(k.x, k.z, 0.4);
    if (pen >= 0) return void Object.assign(k, { vy: 5.5, kx: 0, kz: (Math.sign(k.z - PENS[pen].z) || 1) * 5 }); // a coop is for chickens: it bounces out over the side fence
    if (k.vy < -4) return void Object.assign(k, { vy: k.vy * -0.25, kx: k.kx * 0.35, kz: k.kz * 0.35 });
    const at = { x: k.x, z: k.z };
    for (let i = 0; i < 8 && walls(at, k.disc.r); i++); // never inside something else
    Object.assign(k, { state: "rest", x: at.x, z: at.z, vy: 0, kx: 0, kz: 0, roll: 0 });
    Object.assign(k.disc, at);
  };

  // --- the golden catch: when a pounce at a golden chicken will land on it, time slows and the camera goes in to watch ---
  let show: { a: Avatar; g: Chick; got: boolean; out: boolean; t: number; dir: THREE.Vector3 } | undefined;
  let zoom = 0; // 0 the whole field, 1 close up
  const focus = new THREE.Vector3();
  const close = new THREE.Vector3();
  const spotlight = (a: Avatar, g: Chick, l: ReturnType<typeof jump>) => {
    // from the side where no house or trunk stands in front of the lens, looking down a little
    const az = [0, 0.6, -0.6, 1.2, -1.2].find((w) => [1.5, 3, 4.5, 6, 7.5].every((d) => clear(l.x + Math.sin(w) * d, l.z + Math.cos(w) * d, 0.9))) ?? 0;
    show = { a, g, got: false, out: false, t: 0, dir: new THREE.Vector3(Math.sin(az) * 0.8, 0.6, Math.cos(az) * 0.8) };
    focus.set((a.mesh.position.x + l.x) / 2, 2, (a.mesh.position.z + l.z) / 2);
    a.pinT = 3; // who is it?
    sfx.play("whoosh", { pitch: 0.4 });
  };

  /** Pounce: a flying belly-flop forward, hands first. What the hands land on is decided when you touch down. */
  const dive = (a: Avatar) => {
    const p = a.mesh.position;
    const l = leap(a);
    const { fx_, fz_ } = l;
    a.mesh.rotation.y = l.ang;
    a.state = "dive";
    a.vy = l.vy;
    a.vx = fx_ * l.v;
    a.vz = fz_ * l.v;
    // the chicken it is aimed at may see it coming: one roll, now, and only from far off (dodgeChance)
    let c: Chick | undefined;
    let cd = 4.5;
    for (const h of hens) {
      const d = Math.hypot(h.x - p.x, h.z - p.z);
      if (h.state === "loose" && h.stun <= 0 && h.y < 0.1 && d < cd) (cd = d), (c = h);
    }
    if (c && c.fluster <= 0 && c.tell <= 0 && nearest(c) === a && Math.random() < dodgeChance(cd, c.gold)) {
      const side = Math.sign(fx_ * (c.z - p.z) - fz_ * (c.x - p.x)) || 1; // hop away from the line of the dive
      c.tell = 0.15;
      c.away = [-fz_ * side, fx_ * side];
    }
    // a chicken the hands will reach bolts straight on, so what the ring promised comes true
    for (const g of hens) {
      if (g.state !== "loose" || g.y >= 0.1 || g.tell > 0 || foresee(g, l, p) >= CATCH) continue;
      g.dir = bolt(g, l, p);
      g.scared = true;
      g.think = l.secs;
      if (g.gold && finish && !over && !show) spotlight(a, g, l);
    }
    a.kx = a.kz = 0;
    a.squash = -0.6; // crouch, then pop
    a.air = true;
    sfx.play("whoosh");
    burst(p.x, 0.1, p.z, 0xfff3df, { n: 10, speed: 1.8, up: 0.6, life: 0.45 });
    if (Math.random() < 0.3) pop(p.x, 2.3, p.z, pick(["WHEEE!", "BANZAI!", "HAIYA!"]), "#ffffff");
  };
  const nearest = (c: Chick) => {
    let near: Avatar | undefined;
    let nd = 1e9;
    for (const a of avatars.values()) {
      const d = Math.hypot(a.mesh.position.x - c.x, a.mesh.position.z - c.z);
      if (d < nd) (nd = d), (near = a);
    }
    return near;
  };
  let hops = 0;
  /** Throw the chicken you hold, forward and up: over a fence, into a coop, or just away. */
  const throwHen = (a: Avatar) => {
    const h = a.hold!;
    const p = a.mesh.position;
    const [fx_, fz_] = facing(a);
    a.hold = undefined;
    a.punch = 0.3;
    Object.assign(h, { by: a, state: "loose", holder: undefined, x: p.x + fx_ * 0.5, z: p.z + fz_ * 0.5, y: p.y + 1.9, vy: 5, kx: fx_ * 6, kz: fz_ * 6, stun: 1, dir: a.mesh.rotation.y });
    pop(p.x, p.y + 2.4, p.z, pick(["Kluk!", "Baawk!"]), "#ffffff");
    sfx.play("whoosh", { pitch: 1.3, vol: 0.7 });
    sfx.play("cluck");
  };
  const lock = (h: Chick, team: number, credit?: Avatar) => {
    h.state = "pen";
    h.team = team;
    h.holder = undefined;
    h.by = undefined;
    h.stun = 0;
    h.vy = 3;
    h.kx = h.kz = 0;
    h.release = finish ? 0 : performance.now() + 4500;
    h.penT = performance.now();
    if (finish) teamScore[team] += worth(h);
    if (credit) credit.catches++, (credit.gold += +h.gold), tell(credit, { note: h.gold ? `Golden! +${GOLD}` : "+1!", flash: "pounce", buzz: h.gold ? 200 : 40 });
    sfx.play("ding", { pitch: team ? 0.75 : 1 }); // each coop has its own note
    const col = TEAM_COLORS[team];
    burst(h.x, 0.6, h.z, col, { n: 16, speed: 2.4, up: 2.5, life: 0.8 });
    ring(h.x, 0, h.z, col, 1.4);
    pop(h.x, 1.4, h.z, `+${worth(h)}`, h.gold ? "#ffd661" : hex(tone(col).getHex()));
    if (h.gold) sfx.play("ding", { pitch: 1.5 }), burst(h.x, 1, h.z, 0xffd661, { n: 40, speed: 4, up: 4, life: 1.2 });
    if (finish) drawHud();
  };
  /** A raid: the chicken flies out over the gate, loose and dazed, and that coop loses it. The raider lies flat in their coop. */
  const flush = (a: Avatar, h: Chick) => {
    const t = h.team;
    const pen = PENS[t];
    if (finish) teamScore[t] -= worth(h);
    Object.assign(h, { state: "loose", team: -1, x: pen.x + pen.s * (PEN_W / 2 - 0.3), z: pen.z, y: 0.6, vy: 5.5, kx: pen.s * 4.5, kz: (Math.random() - 0.5) * 2, stun: 0.6, release: 0 });
    burst(h.x, 0.8, h.z, FEATHER[0], { n: 22, speed: 3.5, up: 3, life: 1 });
    pop(pen.x, 2, pen.z, "FLUSH!", hex(tone(TEAM_COLORS[a.team]).getHex()));
    ring(pen.x, 0, pen.z, TEAM_COLORS[t], 2.2);
    a.state = "prone";
    a.st = PRONE_MISS;
    drawHud();
    sfx.play("squawk");
    sfx.play("thwack");
    tell(a, { note: "Raid!", flash: "pounce" });
    for (const b of avatars.values()) if (b.team === t) tell(b, { note: "Raid! Sweep them!", buzz: 120 });
  };
  const tripOnRock = (a: Avatar, rock: Rock) => {
    const [fx_, fz_] = facing(a);
    a.kx = fx_ * 4.5;
    a.kz = fz_ * 4.5;
    a.vy = 3.2;
    a.air = true;
    fall(a, 0.9 + rock.r * 1.4, pick(["Aduh!", "Eh?!", "Tersadung!"]));
    sfx.play("thud");
    tell(a, { note: "Tripped!", buzz: 120 });
    shake = Math.max(shake, 0.4); // the whole screen shakes only for big things: a car, a boulder, lightning
  };

  /** Touch-down of a dive: a chicken under the hands is caught; a rock under them, or nothing, is a belly-flop. */
  const land = (a: Avatar) => {
    const p = a.mesh.position;
    const [fx_, fz_] = facing(a);
    const hx = p.x + fx_ * REACH;
    const hz = p.z + fz_ * REACH;
    ring(hx, 0, hz, 0xfff3df, CATCH);
    a.squash = 0.8;
    const sure = show?.a === a && show.g.state === "loose" && Math.hypot(show.g.x - hx, show.g.z - hz) < CATCH + 0.4 ? show.g : undefined; // everyone is watching: it is the golden one or nothing
    // hands on a player: first a rival with a chicken, last a teammate
    const under = (ok: (b: Avatar) => boolean) => {
      let best: Avatar | undefined;
      let bd = CATCH;
      for (const b of avatars.values()) {
        const d = Math.hypot(b.mesh.position.x - hx, b.mesh.position.z - hz);
        if (b !== a && fair(b) && ok(b) && d < bd) (bd = d), (best = b);
      }
      return best;
    };
    const topple = (b: Avatar) => {
      knock(b, fx_, fz_, a);
      a.state = "prone";
      a.st = 0.45;
    };
    const carrier = sure ? undefined : under((b) => b.team !== a.team && !!b.hold);
    if (carrier) return topple(carrier);
    // hands in the rival coop: a chicken that has settled there (4 s) is knocked back out of the gate, one point off their score
    const rival = 1 - a.team;
    if (inPen(hx, hz, 0.3) === rival && !sure) {
      let out: Chick | undefined;
      let od = HAND;
      for (const h of hens) {
        const d = Math.hypot(h.x - hx, h.z - hz);
        if (h.state === "pen" && h.team === rival && performance.now() - h.penT >= ROOST && d < od) (od = d), (out = h);
      }
      if (out) return flush(a, out);
    }
    let best = sure;
    let bd = sure ? 0 : CATCH;
    for (const h of hens) {
      const d = Math.hypot(h.x - hx, h.z - hz);
      if (h.state === "loose" && h.y < 0.5 && d < bd) (bd = d), (best = h);
    }
    if (best && !a.hold) {
      a.hold = best;
      a.aim = 0; // a button pressed too early must not throw it away again
      if (sure) (show!.got = true), sfx.play("ding", { pitch: 1.5 }), burst(best.x, 1, best.z, 0xffd661, { n: 40, speed: 4, up: 4, life: 1.2 });
      best.state = "held";
      best.holder = a;
      a.state = "prone";
      a.st = PRONE_HIT;
      burst(best.x, 0.5, best.z, FEATHER[0], { n: 16, speed: 3, up: 3, life: 0.9 });
      burst(best.x, 0.5, best.z, FEATHER[1], { n: 8, speed: 2.5, up: 3.5, life: 1 });
      ring(best.x, 0, best.z, 0xffd661, 1.6);
      pop(best.x, 1.6, best.z, best.gold ? "Ayam emas!" : pick(GOT), best.gold ? "#ffd661" : "#ffffff");
      drawHud();
      sfx.play("pop");
      sfx.play("cluck", { pitch: 1.2 });
      tell(a, { note: "Got one!", flash: "pounce", buzz: best.gold ? 200 : 40 });
    } else {
      const other = under((b) => b.team !== a.team) ?? under(() => true);
      if (other) return topple(other);
      const rock = rockAt(field, hx, hz, 0.2) ?? rockAt(field, p.x, p.z); // a chicken under the hands is caught even beside a boulder
      if (rock) return tripOnRock(a, rock);
      a.state = "prone";
      a.st = PRONE_MISS;
      burst(hx, 0.2, hz, 0xfff3df, { n: 16, speed: 3, up: 1, life: 0.6 });
      pop(hx, 1.2, hz, pick(MISS), "#ffffff");
      const g = grip(field, hx, hz).kind;
      sfx.play(g === "puddle" ? "splash" : g === "mud" ? "squelch" : "thud"); // a belly-flop sounds like what it lands in
    }
    // a dive that ends at a trunk shakes it
    for (const t of trees) if (Math.hypot(t.disc.x - hx, t.disc.z - hz) < 1) bump(t, performance.now());
  };

  const endRound = () => {
    if (!finish || over) return;
    over = true;
    sfx.play("fanfare");
    for (const a of avatars.values()) a.ix = a.iz = 0;
    const best = Math.max(...teamScore);
    const winners = TEAM_NAMES.filter((_, i) => teamScore[i] === best);
    const ids = [...avatars.keys()].sort((x, y) => {
      const A = avatars.get(x)!;
      const B = avatars.get(y)!;
      return +(teamScore[B.team] === best) - +(teamScore[A.team] === best) || teamScore[B.team] - teamScore[A.team] || B.catches - A.catches;
    });
    finish(
      ids.map((id) => {
        const a = avatars.get(id)!;
        return { id, detail: `${a.catches} caught${a.gold ? ` ★ ${a.gold} golden` : ""} · ${TEAM_NAMES[a.team]} ${teamScore[a.team]}`, winner: teamScore[a.team] === best };
      }),
      winners.length > 1 ? `Both coops ${best}: a draw!` : `Team ${winners[0]} wins! ${best} to ${Math.min(...teamScore)}`,
    );
  };

  /** Arms and legs: a walk, a funny flying dive, a flat belly-flop, stars when you are down, a chicken held up high. */
  const animate = (a: Avatar, dt: number, t: number) => {
    const k = a.fig;
    const speed = Math.min(1, Math.hypot(a.vx, a.vz) / SPEED);
    a.walk += dt * (4 + speed * 9) * (a.state === "walk" && speed > 0.05 ? 1 : 0);
    const sw = Math.sin(a.walk) * 0.75 * speed;
    const ease = (cur: number, to: number, r = 14) => cur + (to - cur) * Math.min(1, dt * r);
    let tilt = 0;
    let drop = 0;
    let arms = -sw * 0.9;
    let armsOut = 0.08;
    let legL = sw;
    let legR = -sw;
    let { kneeL, kneeR, elbow } = gait(a.walk, speed);
    let lean = 0.2 * speed;
    if (a.state === "dive") {
      tilt = 1.3 + Math.sin(t * 28) * 0.06;
      arms = -3.1;
      legL = 0.7 + Math.sin(t * 30) * 0.7; // legs kicking behind: very silly
      legR = 0.7 - Math.sin(t * 30) * 0.7;
      kneeL = 0.5 + Math.sin(t * 30) * 0.5;
      kneeR = 0.5 - Math.sin(t * 30) * 0.5;
      elbow = -0.1;
      lean = -0.25;
    } else if (a.state === "prone") {
      const up = a.hold ? 1 - Math.min(1, a.st / PRONE_HIT) : 0; // a catch pops back up
      tilt = 1.5 * (1 - up);
      drop = 0.74 * (1 - up);
      arms = -3.1;
      elbow = -0.1;
      lean = -0.12;
      kneeL = kneeR = 0.5 * (1 - up);
      legL = Math.sin(t * 14) * 0.25 + 0.2;
      legR = -Math.sin(t * 14) * 0.25 + 0.2;
    } else if (a.state === "down" || a.state === "swept") {
      tilt = -1.5;
      drop = 0.74;
      lean = 0.1;
      elbow = -0.5;
      kneeL = 0.9 + Math.sin(t * 13) * 0.5;
      kneeR = 0.9 - Math.sin(t * 13) * 0.5;
      arms = Math.sin(t * 12) * 0.5 - 2;
      armsOut = 1.1;
      legL = -1.3 + Math.sin(t * 13) * 0.4; // on the back, legs kicking at the sky
      legR = -1.3 - Math.sin(t * 13) * 0.4;
    } else if (a.hold || a.prop) (arms = -2.85 + Math.sin(t * 18) * 0.1), (elbow = -0.2), (armsOut = -0.05); // a wriggling chicken (or a crate) held up high
    else if (a.broom.visible) (arms = -1.1), (elbow = -0.4), (armsOut = -0.15);
    else if (a.punch > 0) (arms = -Math.PI / 2), (elbow = -0.1);
    else if (a.aim > 0.1) (arms = 0.9), (elbow = -0.3), (lean = 0.5); // low, arms back, ready to spring
    const swing = a.sweepT - (SWEEP_CD - SWING); // seconds of the swing left
    a.broom.visible = a.state === "walk" && !a.hold && !a.prop && (!!a.foe || swing > 0);
    a.broom.rotation.set(0.25, swing > 0 ? 1.5 - 3 * (1 - swing / SWING) : 0.7, 0); // right across in front of you
    a.tilt = ease(a.tilt, tilt, a.state === "dive" ? 30 : 16);
    k.body.rotation.x = a.tilt;
    k.body.position.y = (a.air ? 0 : Math.abs(Math.sin(a.walk)) * 0.05 * speed) + 0.9 * (1 - Math.cos(a.tilt)) - drop * Math.min(1, Math.abs(Math.sin(a.tilt)) * 1.2);
    k.body.position.z = -0.9 * Math.sin(a.tilt);
    k.legL.rotation.x = ease(k.legL.rotation.x, legL);
    k.legR.rotation.x = ease(k.legR.rotation.x, legR);
    k.armL.rotation.x = ease(k.armL.rotation.x, arms);
    k.armR.rotation.x = ease(k.armR.rotation.x, a.state === "down" ? arms + 0.7 : arms);
    k.shinL.rotation.x = ease(k.shinL.rotation.x, kneeL, 20);
    k.shinR.rotation.x = ease(k.shinR.rotation.x, kneeR, 20);
    k.foreL.rotation.x = ease(k.foreL.rotation.x, elbow);
    k.foreR.rotation.x = ease(k.foreR.rotation.x, elbow);
    k.chest.rotation.x = ease(k.chest.rotation.x, lean);
    k.armL.rotation.z = ease(k.armL.rotation.z, -armsOut);
    k.armR.rotation.z = ease(k.armR.rotation.z, armsOut);
    a.squash *= Math.exp(-8 * dt);
    // stretch along the dive, squash flat on landing
    const stretch = a.state === "dive" ? 0.28 : 0;
    a.mesh.scale.set(1 + a.squash * 0.25 - stretch * 0.6, 1 - a.squash * 0.35, 1 + stretch + (a.state === "dive" ? 0 : a.squash * 0.1)).multiplyScalar(1.6); // bigger than life: they are small on a whole street
  };

  // --- weather: rain falls, puddles fill; when it stops they soak away into mud ---
  const DROPS = 2100;
  const drops = new Float32Array(DROPS * 6);
  const dropGeo = new THREE.BufferGeometry();
  dropGeo.setAttribute("position", new THREE.BufferAttribute(drops, 3));
  const dropMat = new THREE.LineBasicMaterial({ color: 0xcfe6ff, transparent: true, opacity: 0, depthWrite: false });
  const rainLines = new THREE.LineSegments(dropGeo, dropMat);
  rainLines.frustumCulled = false;
  rainLines.visible = false;
  scene.add(rainLines);
  const putDrop = (i: number, y = Math.random() * 16) => {
    const x = (Math.random() * 2 - 1) * (view.w0 + 1);
    const z = (Math.random() * 2 - 1) * (HALF_D + 3);
    drops.set([x, y, z, x - 0.12, y + 0.9, z], i * 6);
  };
  for (let i = 0; i < DROPS; i++) putDrop(i);
  const tint = document.createElement("div");
  tint.style.cssText = "position:absolute;inset:0;pointer-events:none;opacity:0;background:#1d2a40"; // even: both coops get the same gloom
  root.insertBefore(tint, hud.isConnected ? hud : null); // under the HUD
  let rainK = 0; // 0 dry, 1 pouring (eased)
  let raining = false;
  let forced: boolean | null = null; // test hook
  let flash = 0;
  const say = (text: string, color: string) => pop(0, 3, -HALF_D * 0.35, text, color);

  // --- the frame ---
  let lastSave = performance.now();
  const savePos = () => {
    for (const [id, a] of avatars) saved[id] = [+a.mesh.position.x.toFixed(2), +a.mesh.position.z.toFixed(2)];
    room.saveState({ pos: saved });
  };
  let secs = -1;
  let calls = 0;
  let calm = false; // every chicken is in a coop
  let dusk = 0;
  let nutT = 0;
  st.renderer.info.autoReset = false; // count the whole frame (the effect passes render several times)
  const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial(), 16 * STEPS); // the arc of every jump being aimed
  dots.frustumCulled = false;
  scene.add(dots);
  const WHITE = new THREE.Color(1, 1, 1);
  let last = performance.now();
  let clockT = 0; // seconds of game time: slows down with the game
  st.onFrame((real, t) => {
    const now = performance.now();
    let dt = real;
    if (show) {
      if (show.got) show.t += real;
      if (over || (show.got ? show.t > LOOK || show.a.hold !== show.g : show.a.state !== "dive")) show.out = true;
      zoom = THREE.MathUtils.clamp(zoom + (show.out ? -real / 0.7 : real / 0.45), 0, 1);
      dt *= show.out ? THREE.MathUtils.lerp(1, SLOW, zoom) : show.got ? STILL : SLOW;
      t0 += now - last; // the round clock waits
      for (const c of hens) c.penT += now - last;
      for (const a of avatars.values()) (a.hurt = Math.max(a.hurt, 1)), (a.safe = Math.max(a.safe, 1)), (a.want = 0); // nobody is run over, knocked down, or jumps, while they cannot see themselves (nor in the first second after)
      if (show.out && zoom <= 0) (show = undefined), camera.position.copy(camBase), camera.lookAt(aim);
    }
    last = now;
    clockT += dt;
    const mine = (a: Avatar) => (show?.got && show.a === a ? Math.max(dt, real * 0.5) : dt); // the catcher gets up and holds it high while the world stands still
    calls = st.renderer.info.render.calls;
    st.renderer.info.reset();
    if (finish && !over) {
      const el = Math.min(ROUND, (now - t0) / 1000);
      const left = Math.ceil(ROUND - el);
      if (left !== secs) {
        secs = left;
        clockText.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
        clock.classList.toggle("low", left <= 10);
        if (left <= 10 && left > 0) sfx.play("tick", { pitch: left <= 3 ? 1.5 : 1 });
      }
      st.hour(roundHour(el / ROUND, 9.5)); // a bright morning, dusk at 60%, then the street by lamplight
      dusk = st.dark();
      fill.intensity = dusk * 0.45;
      if (goldens[0].state === "off" && el >= GOLD_AT) {
        // the golden chickens drop in along the middle of the road, as far from one yard as from the other
        goldens.forEach((g, i) => {
          Object.assign(g, { state: "loose", x: 0, z: GOLDEN_Z[i], y: 5 + i, vy: 0, stun: 0.8 });
          g.m.root.visible = true;
          ring(0, 0, g.z, 0xffd661, 3);
          burst(0, 1, g.z, 0xffd661, { n: 40, speed: 5, up: 5, life: 1.3 });
        });
        say(`★ ${goldens.length} ayam emas! +${GOLD}`, "#ffd661");
        sfx.play("ding", { pitch: 1.5 });
        sfx.play("squawk", { pitch: 1.4 });
        for (const a of avatars.values()) tell(a, { note: `Golden chickens! +${GOLD}`, buzz: 80 });
        drawHud();
      }
    } else if (!finish) st.hour(10);
    set.update(dt, t, Math.max(dusk, rainK * 0.6)); // lamps come on in the evening, and under rain clouds
    if (Math.random() < dt * 5) for (const g of GRILLS) burst(g.x, 0.85, g.z, 0xd8d2c6, { n: 1, speed: 0.25, up: 1.5, life: 1.6 }); // satay smoke

    const el = finish ? (now - t0) / 1000 : t;
    const want = forced ?? (finish ? RAINS.some(([a, b]) => el >= a && el < b) : t % 50 > 15 && t % 50 < 35);
    if (want !== raining) {
      raining = want;
      if (!over) say(raining ? "Hujan! Rain!" : "Lumpur! Mud!", raining ? "#cfe6ff" : "#c9a27a");
      if (raining) sfx.play("rumble");
    }
    soak(field, raining, dt);
    wet.update();
    rainK = THREE.MathUtils.clamp(rainK + (raining ? dt / 2 : -dt / 3), 0, 1);
    rainLines.visible = rainK > 0.01;
    dropMat.opacity = 0.55 * rainK;
    tint.style.opacity = String(Math.max(rainK * 0.3, flash));
    tint.style.background = flash > rainK * 0.3 ? "#fff" : "#1d2a40";
    flash = Math.max(0, flash - dt * 3);
    if (rainK > 0.8 && Math.random() < dt * 0.06) (flash = 0.7), (shake = Math.max(shake, 0.2)), sfx.play("thunder"), set.scare(); // lightning
    sfx.rain(rainK);
    if (rainLines.visible) {
      for (let i = 0; i < DROPS; i++) {
        const o = i * 6;
        const fall = 24 * dt;
        drops[o] -= 3 * dt * 0.13;
        drops[o + 3] -= 3 * dt * 0.13;
        drops[o + 1] -= fall;
        drops[o + 4] -= fall;
        if (drops[o + 1] < 0) {
          if (Math.random() < 0.05 * rainK) burst(drops[o], 0.05, drops[o + 2], 0xcfe6ff, { n: 2, speed: 0.8, up: 1, life: 0.3 });
          putDrop(i, 14 + Math.random() * 2);
        }
      }
      dropGeo.attributes.position.needsUpdate = true;
      for (const sp of field.spots) if (sp.water > 0.3 && Math.random() < dt * 4 * rainK) {
        const a = Math.random() * 6.28;
        const d = Math.random() * sp.r * sp.water * 0.7;
        ring(sp.x + Math.cos(a) * d, 0.0, sp.z + Math.sin(a) * d, 0x8fd0f2, 0.35);
      }
    }

    // cars: a red warning on the road, then the car
    nextCar -= dt;
    if (nextCar <= 0 && !over) {
      nextCar = 2 + Math.random() * 2.6;
      if (cars.length + warns.length < 3) addWarn(Math.random() < 0.5 ? 0 : 1);
    }
    for (let i = warns.length - 1; i >= 0; i--) {
      const w = warns[i];
      w.t -= dt;
      warnMat.opacity = 0.25 + 0.35 * Math.abs(Math.sin(t * 14));
      if (w.t <= 0) {
        spawnCar(w.lane);
        scene.remove(w.m);
        w.m.geometry.dispose();
        warns.splice(i, 1);
      }
    }
    for (let i = cars.length - 1; i >= 0; i--) {
      const c = cars[i];
      c.z += c.dir * c.v * dt;
      const edge = Math.min(1, Math.max(0, (HALF_D + 3.4 - Math.abs(c.z)) / 1.5)); // pops in and out at the edge of the diorama
      c.g.position.set(LANES[c.lane], Math.sin(t * 25 + i) * 0.015, c.z);
      c.g.scale.setScalar(0.2 + 0.8 * edge);
      if (edge <= 0 && Math.abs(c.z) > HALF_D + 3) {
        scene.remove(c.g);
        parked.set(c.color, [...(parked.get(c.color) ?? []), c.g]);
        cars.splice(i, 1);
        continue;
      }
      for (const a of avatars.values()) {
        const p = a.mesh.position;
        if (a.hurt > 0 || p.y > 1.1 || !carHits(c.lane, c.z, p.x, p.z, RADIUS * 0.8)) continue;
        a.hurt = 1.4;
        const side = p.x >= LANES[c.lane] ? 1 : -1;
        fall(a, 1.9, "BEEEP!", "#ff8a8a");
        sfx.play("crash");
        tell(a, { note: "Run over!", buzz: 300 });
        a.kx = side * 12;
        a.kz = c.dir * 4;
        a.vy = 8;
        a.air = true;
        a.spin = 16;
        shake = 0.9;
        ring(p.x, 0, p.z, 0xffffff, 2);
      }
      for (const k of loot) {
        if (k.state !== "rest" || !carHits(c.lane, c.z, k.x, k.z, k.disc.r)) continue;
        k.disc.x = k.disc.z = 1e3;
        Object.assign(k, { state: "air", still: false, kx: (k.x >= LANES[c.lane] ? 1 : -1) * 6, kz: c.dir * 5, vy: 7, by: undefined }); // off the road it goes
        sfx.play("crash", { vol: 0.5 });
      }
      for (const h of hens) {
        if (h.state !== "loose" || h.y > 0.8 || !carHits(c.lane, c.z, h.x, h.z, 0.1)) continue;
        const side = h.x >= LANES[c.lane] ? 1 : -1;
        Object.assign(h, { kx: side * 9, kz: c.dir * 3, vy: 6, stun: 2.8 });
        burst(h.x, 0.5, h.z, FEATHER[0], { n: 22, speed: 3.5, up: 3, life: 1 });
        pop(h.x, 1.4, h.z, "BAAWK!", "#ffffff");
        sfx.play("squawk", { pitch: 1.2 });
      }
    }

    // coconuts: a red mark swells where it will land; fall, bounce, vanish
    for (let i = nuts.length - 1; i >= 0; i--) {
      const n = nuts[i];
      n.age += dt;
      if (!n.landed) {
        n.vy -= 16 * dt;
        n.y += n.vy * dt;
        n.mark.scale.setScalar(Math.min(1, 0.2 + n.age * 1.4));
        for (const a of avatars.values()) {
          const p = a.mesh.position;
          if (a.state === "down" || Math.hypot(p.x - n.x, p.z - n.z) > 0.5 || n.y > p.y + 2 || n.y < p.y + 0.2) continue;
          fall(a, 1.4, "BONK!", "#ffb15a");
          sfx.play("bonk");
          tell(a, { note: "Bonk!", buzz: 150 });
          n.y = p.y + 2;
          n.vy = 3; // it bounces off the head
          burst(p.x, p.y + 2, p.z, 0x6b4a33, { n: 10, speed: 2, up: 2.5, life: 0.6 });
        }
        for (const h of hens) {
          if (h.state === "loose" && h.stun < 1 && Math.hypot(h.x - n.x, h.z - n.z) < 0.4 && n.y < 0.9 && n.y > 0.1) {
            Object.assign(h, { stun: 3, vy: 3 });
            pop(h.x, 1.3, h.z, "Kok?!", "#ffffff");
            sfx.play("cluck", { pitch: 0.8 });
          }
        }
        if (n.y <= 0.17) {
          n.y = 0.17;
          n.landed = true;
          n.mark.visible = false;
          burst(n.x, 0.2, n.z, 0x6fbf5a, { n: 6, speed: 1.4, up: 1, life: 0.4 });
          ring(n.x, 0, n.z, 0xb8956a, 0.9);
          sfx.play("thud", { pitch: 2, vol: 0.3 });
        }
      } else if (n.age > 3.2) {
        scene.remove(n.m, n.mark);
        n.m.geometry.dispose();
        n.mark.geometry.dispose();
        nuts.splice(i, 1);
        continue;
      }
      n.m.position.set(n.x, n.y, n.z);
      n.m.rotation.x += dt * 6;
    }
    nutT += dt;
    for (const tr of trees) {
      if (nutT > 7 && tr.nuts < 3) tr.nuts++;
      tr.sway = Math.max(0, tr.sway - dt * 0.9);
      if (tr.sway > 0 || !tr.still) {
        // a bumped palm sways; once it stops it is put upright one last time, then left alone
        palmAt.makeRotationFromEuler(palmTurn.set(Math.cos(t * 13) * 0.05 * tr.sway, tr.disc.x * 3, Math.sin(t * 17) * 0.07 * tr.sway, "XYZ")).scale(palmSize).setPosition(tr.disc.x, 0, tr.disc.z);
        for (const im of palms) im.setMatrixAt(tr.i, mat4.multiplyMatrices(palmAt, im.userData.part)), (im.instanceMatrix.needsUpdate = true);
        tr.still = tr.sway <= 0;
      }
    }
    if (nutT > 7) nutT = 0;

    for (const s of shirts) {
      for (const a of avatars.values()) {
        const p = a.mesh.position;
        if (Math.abs(p.x - s.x) < 0.7 && Math.abs(p.z - s.z) < 0.6) s.flutter = 1;
      }
      s.flutter = Math.max(0, s.flutter - dt * 0.7);
      s.p.rotation.x = Math.sin(t * 1.7 + s.phase) * 0.1 + Math.sin(t * 15 + s.phase) * 0.7 * s.flutter * s.flutter;
      s.p.rotation.z = Math.sin(t * 1.1 + s.phase) * 0.05;
    }

    // --- players ---
    for (const a of avatars.values()) {
      a.sweepT = Math.max(0, a.sweepT - dt);
      a.foe = intruder(a);
      a.near = a.foe ? undefined : within(a);
      a.safe = Math.max(0, a.safe - (a.state === "down" ? 0 : dt));
      if (word(a) !== a.word || now - a.told > 3000) sync(a, now); // on change, and now and then for a phone that reloaded
      a.hurt = Math.max(0, a.hurt - dt);
      a.punch = Math.max(0, a.punch - dt);
      if (a.want > 0 && !over && a.state === "walk" && !a.air) (a.want = 0), a.hold ? throwHen(a) : a.swat ? sweep(a) : a.grab ? take(a, a.grab) : a.prop ? hurl(a) : dive(a);
      a.want = Math.max(0, a.want - dt);
      if (a.aim) a.aim += dt;
      if ((a.state === "prone" || a.state === "down") && !a.air) {
        a.st -= mine(a);
        if (a.st <= 0) (a.state = "walk"), (a.pinT = Math.max(a.pinT, 2)); // up again: who was that?
      }
    }
    const sizes = [0, 0];
    for (const a of avatars.values()) sizes[a.team]++;
    const under = [sizes[0] < sizes[1], sizes[1] < sizes[0]]; // the smaller team carries at full speed
    const steps = Math.ceil(dt / 0.02);
    const h = dt / steps;
    for (let s = 0; s < steps; s++) {
      for (const a of avatars.values()) {
        const p = a.mesh.position;
        if (a.state === "swept") {
          // home over the roofs, spinning, whatever is in between
          a.st = Math.max(0, a.st - h);
          const u = 1 - a.st / HOMEWARD;
          p.set(THREE.MathUtils.lerp(a.from.x, a.home.x, u), 24 * u * (1 - u), THREE.MathUtils.lerp(a.from.z, a.home.z, u));
          a.mesh.rotation.y += 14 * h;
          if (u >= 1) {
            Object.assign(a, { state: "down", st: 0.7, air: false, vy: 0, squash: 0.8 });
            burst(p.x, 0.1, p.z, 0xfff3df, { n: 14, speed: 2.5, up: 0.8, life: 0.5 });
            sfx.play("thud");
          }
          continue;
        }
        const g = grip(field, p.x, p.z);
        if (a.state === "walk") {
          const e = Math.min(1, GRIP * (g.kind === "mud" ? 0.4 : g.kind === "puddle" ? 0.7 : 1) * h);
          const top = SPEED * g.k * ((a.hold && !under[a.team]) || a.prop ? CARRY : a.aim ? AIM : 1) * (over ? 0 : 1);
          a.vx += (a.ix * top - a.vx) * e;
          a.vz += (a.iz * top - a.vz) * e;
        } else if (a.state === "prone") {
          const e = Math.min(1, 6 * h);
          a.vx -= a.vx * e;
          a.vz -= a.vz * e;
        } else if (a.state === "down") {
          const e = Math.min(1, 2.5 * h);
          a.vx -= a.vx * e;
          a.vz -= a.vz * e;
        }
        p.x += (a.vx + a.kx) * h;
        p.z += (a.vz + a.kz) * h;
        const k = Math.exp(-DECAY * h * (a.air ? 0.15 : 1));
        a.kx *= k;
        a.kz *= k;
        const hit = walls(p, RADIUS);
        if (hit && "kind" in hit && hit.kind === "tree" && Math.hypot(a.vx, a.vz) > 2.2) bump(trees.find((tr) => tr.disc === hit)!, now);
        // players are solid to each other: half each, no shoving
        for (const b of avatars.values()) {
          if (b === a || Math.abs(b.mesh.position.y - p.y) > 0.9) continue;
          const q = b.mesh.position;
          const d = Math.hypot(q.x - p.x, q.z - p.z);
          if (d >= RADIUS * 2 || d < 1e-4) continue;
          const half = (RADIUS * 2 - d) / 2;
          p.x -= ((q.x - p.x) / d) * half;
          p.z -= ((q.z - p.z) / d) * half;
          q.x += ((q.x - p.x) / d) * half;
          q.z += ((q.z - p.z) / d) * half;
        }
        a.vy -= GRAVITY * h;
        p.y += a.vy * h;
        a.spin *= Math.exp(-1.2 * h);
        a.mesh.rotation.y += a.spin * h;
        if (p.y <= 0) {
          const impact = -a.vy;
          if (a.air) {
            if (a.state === "dive") land(a);
            else if (impact > 5) {
              burst(p.x, 0.1, p.z, 0xfff3df, { n: 12, speed: 2.5, up: 0.8, life: 0.5 });
              a.squash = 0.6;
            }
            if (g.kind !== "dry") burst(p.x, 0.1, p.z, g.kind === "mud" ? 0x8a6040 : 0x8fd0f2, { n: 14, speed: 2.5, up: 2.5, life: 0.6 }), sfx.play(g.kind === "mud" ? "squelch" : "splash", { vol: 0.6 });
            if (a.state === "down") a.spin = 0;
          }
          p.y = 0;
          a.vy = 0;
          a.air = false;
        } else if (p.y > 0.05) a.air = true;
      }
    }
    for (const a of avatars.values()) {
      const p = a.mesh.position;
      a.pinT -= dt;
      const show = !finish || a.pinT > 0;
      a.pin.sprite.visible = show;
      if (show) a.pin.set(a.who.name, a.who.color), a.pin.sprite.position.set(p.x, p.y + (a.hold || a.prop ? 4.8 : 3.8), p.z), (a.pin.sprite.material.opacity = finish ? Math.min(1, a.pinT * 2) : 0.85);
      a.shadow.position.set(p.x, 0.04, p.z);
      a.halo.visible = !!a.hold;
      a.shadow.visible = a.safe <= 0 || a.state === "down" || Math.sin(now / 40) > 0; // your ring flickers while you cannot be knocked down
      if (a.hold) a.halo.position.set(p.x, 0.06, p.z), a.halo.scale.setScalar(1 + 0.12 * Math.sin(t * 9)), (a.halo.material.opacity = 0.55 + 0.3 * Math.sin(t * 9));
      a.shadow.scale.setScalar(Math.max(0.4, 1 - p.y * 0.25));
      if (a.state === "walk" && (a.ix || a.iz)) {
        const want = Math.atan2(a.ix, a.iz);
        a.mesh.rotation.y += angDiff(want, a.mesh.rotation.y) * Math.min(1, dt * 18);
      }
      const spd = Math.hypot(a.vx, a.vz);
      const g = grip(field, p.x, p.z);
      // splashes: running through water throws it up, mud sprays brown; a rock under a running foot trips you
      a.splash -= dt;
      if (!a.air && g.kind !== "dry" && spd > 1.5 && a.splash <= 0) {
        a.splash = g.kind === "mud" ? 0.2 : 0.14;
        burst(p.x, 0.1, p.z, g.kind === "mud" ? 0x8a6040 : 0x8fd0f2, { n: 5, speed: 1.4, up: 2.2, life: 0.5 });
        if (g.kind === "puddle") ring(p.x, 0.02, p.z, 0x8fd0f2, 0.7);
      }
      if (a.state === "walk" && !a.air && spd > 1.8) {
        const rock = rockAt(field, p.x, p.z);
        if (rock) tripOnRock(a, rock);
      }
      if (a.state === "down" && Math.random() < dt * 8) burst(p.x, p.y + 1.9, p.z, 0xffd661, { n: 1, speed: 1, up: 0.4, life: 0.6 });
      if (a.state === "dive" && Math.random() < dt * 25) burst(p.x - Math.sin(a.mesh.rotation.y) * 0.4, p.y + 0.8, p.z - Math.cos(a.mesh.rotation.y) * 0.4, 0xffffff, { n: 1, speed: 0.4, up: 0.1, life: 0.35 });
      // bring the chicken home: inside your own coop it is locked in; in the rival coop you just keep it
      const pen = inPen(p.x, p.z);
      const wrong = !!a.hold && pen === 1 - a.team;
      if (wrong && !a.wrong) tell(a, { note: "Not your coop!" });
      a.wrong = wrong;
      if (a.hold && pen === a.team && !a.air) {
        const hh = a.hold;
        a.hold = undefined;
        const r = penRect(pen);
        Object.assign(hh, { x: p.x, z: p.z, y: 1.6 });
        hh.x = Math.min(r.x1, Math.max(r.x0, hh.x));
        lock(hh, pen, a);
      }
      animate(a, mine(a), clockT);
    }

    // --- aiming: the arc of the jump, and a ring where the hands would land that lights up when a chicken will be in it ---
    let n = 0;
    for (const a of avatars.values()) {
      const k = a.foe ? { ...a.foe.mesh.position, disc: { r: RADIUS } } : a.near;
      a.mark.visible = (!!k || a.aim > 0) && a.state === "walk" && !a.air && !a.hold && !over && !show;
      if (!a.mark.visible) continue;
      if (k) {
        // a ring round the crate you can pick up, or the raider you can sweep away
        a.mark.position.set(k.x, 0.09, k.z);
        a.mark.scale.setScalar((k.disc.r + 0.35) / CATCH);
        a.mark.material.color.copy(WHITE);
        a.disc.material.opacity = 0;
        continue;
      }
      const l = a.prop ? lob(a) : leap(a);
      a.mark.position.set(l.x, 0.09, l.z);
      a.mark.scale.setScalar((a.prop ? 0.75 : 1) * (l.sees ? 1 + 0.05 * Math.sin(t * 16) : 1));
      a.mark.material.color.copy(l.sees ? WHITE : tone(a.who.color));
      a.disc.material.color.copy(a.mark.material.color); // white, never red: red is for hazards
      a.disc.material.opacity = l.sees ? 0.4 : 0.18;
      for (let i = 0; i < STEPS && n < dots.instanceMatrix.count; i++) {
        dots.setMatrixAt(n, mat4.makeTranslation(l.path[i][0], l.path[i][2], l.path[i][1]));
        dots.setColorAt(n++, l.sees ? WHITE : tone(a.who.color));
      }
    }
    dots.count = n;
    dots.instanceMatrix.needsUpdate = true;
    if (dots.instanceColor) dots.instanceColor.needsUpdate = true;

    // --- crates and barrels ---
    for (const a of avatars.values()) if (a.prop) Object.assign(a.prop, { x: a.mesh.position.x, z: a.mesh.position.z, y: a.mesh.position.y + OVERHEAD, ry: a.mesh.rotation.y });
    for (let s = 0; s < steps; s++) for (const k of loot) if (k.state === "air") flyProp(k, h);
    for (const k of loot) {
      const parts = lootMesh[k.disc.kind];
      if (!parts || k.still) continue;
      // it tumbles about its middle, 0.45 m up
      palmAt.makeRotationFromEuler(palmTurn.set(k.roll, k.ry, 0, "YXZ")).multiply(mat4.makeTranslation(0, -0.45, 0));
      palmAt.elements[12] += k.x, palmAt.elements[13] += k.y + 0.45, palmAt.elements[14] += k.z;
      for (const im of parts) im.setMatrixAt(k.i, mat4.multiplyMatrices(palmAt, im.userData.part)), (im.instanceMatrix.needsUpdate = true);
      k.still = k.state === "rest";
    }

    // --- chickens ---
    for (const t of [0, 1]) hens.filter((c) => c.state === "pen" && c.team === t).sort((x, y) => x.penT - y.penT).forEach((c, i) => (c.slot = i));
    for (let s = 0; s < steps; s++) for (const c of hens) stepHen(c, h, now);
    hens.forEach((c, i) => {
      const k = c.state === "held" || c.state === "off" ? 0 : Math.max(0.3, 1 - c.y * 0.5);
      henShadows.setMatrixAt(i, mat4.makeScale(k, 1, k).setPosition(c.x, 0.045, c.z));
    });
    henShadows.instanceMatrix.needsUpdate = true;
    henDraw.update();
    goldens.forEach((g, i) => {
      const aura = auras[i];
      aura.visible = g.state !== "off";
      aura.position.set(g.x, 0.07, g.z);
      aura.scale.setScalar(1 + 0.12 * Math.sin(t * 5 + i));
      if (aura.visible && Math.random() < dt * 9) burst(g.x + (Math.random() - 0.5) * 0.8, g.y + 0.4 + Math.random(), g.z + (Math.random() - 0.5) * 0.8, 0xffd661, { n: 1, speed: 0.3, up: 0.8, life: 0.8 });
    });
    // a balai roof fades while someone is under it
    roofs.forEach((r, i) => {
      const b = BALAI[i];
      const under = [...avatars.values()].some((a) => Math.hypot(a.mesh.position.x - b.x, a.mesh.position.z - b.z) < 2.4) || hens.some((c) => Math.hypot(c.x - b.x, c.z - b.z) < 2.2);
      r.material.opacity += ((under ? 0.35 : 1) - r.material.opacity) * Math.min(1, dt * 8);
    });
    // no chicken loose: until the golden ones land the street plays on (raid their coop); after that "Last call!" and at most 15 s more
    const none = !!finish && !over && hens.length > 0 && loose() === 0 && avatars.size > 0;
    if (none && !calm) {
      const early = goldens[0].state === "off";
      const left = ROUND - (now - t0) / 1000;
      if (!early && left > LAST_CALL) t0 -= (left - LAST_CALL) * 1000;
      say(early ? "Raid their coop!" : "Last call!", "#ffffff");
      sfx.play("whistle");
    }
    calm = none;
    if (finish && !over && now - t0 >= ROUND * 1000) endRound();

    fx.update(dt);
    stuff.update(dt);
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.age += dt;
      const u = r.age / r.max;
      r.m.scale.setScalar(0.3 + u * r.r);
      r.m.material.opacity = Math.max(0, 1 - u);
      if (u >= 1) {
        scene.remove(r.m);
        spare.push(r.m);
        rings.splice(i, 1);
      }
    }
    shake = Math.max(0, shake - dt * 2.5);
    camera.position.set(camBase.x + (Math.random() - 0.5) * shake * 0.5, camBase.y + (Math.random() - 0.5) * shake * 0.5, camBase.z);
    if (show) {
      const p = show.a.mesh.position;
      const k = 1 - Math.exp(-5 * real);
      if (show.a.state === "dive") v3.set((p.x + show.g.x) / 2, 2, (p.z + show.g.z) / 2);
      else v3.set(p.x, 3.4, p.z); // the catcher, and what they hold up, clear of the scoreboard
      focus.lerp(v3, k);
      const e = THREE.MathUtils.smoothstep(zoom, 0, 1);
      camera.position.lerp(close.copy(focus).addScaledVector(show.dir, 15), e);
      camera.lookAt(v3.copy(aim).lerp(focus, e));
      camera.updateMatrixWorld();
    }
    if (finish) seeThrough([...hud.children, clock], camera, [...avatars.values()].map((a) => a.mesh.position), 3);
    if (!finish && now - lastSave > 500) (lastSave = now), savePos();
  });

  /** One small step of a chicken: fall, slide, run from players (or wander), dodge a diving hand, get locked in a coop. */
  function stepHen(c: Chick, h: number, now: number) {
    const m = c.m;
    if (c.state === "off") return void (m.root.visible = false);
    if (c.state === "held") {
      const p = c.holder!.mesh.position;
      c.x = p.x;
      c.z = p.z;
      c.y = p.y + 3.0 + Math.sin(now / 70) * 0.03;
      m.root.position.set(c.x, c.y, c.z);
      m.root.rotation.y = c.holder!.mesh.rotation.y + Math.PI;
      m.body.rotation.z = Math.sin(now / 55) * 0.35;
      m.wingL.rotation.z = -0.9 + Math.sin(now / 30) * 0.6;
      m.wingR.rotation.z = 0.9 - Math.sin(now / 30) * 0.6;
      return;
    }
    c.hop = Math.max(0, c.hop - h);
    c.stun = Math.max(0, c.stun - h);
    c.fluster = Math.max(0, c.fluster - h);
    if (c.tell > 0 && c.state === "loose") {
      // the tell: a crouch and a flap, then the hop
      c.tell -= h;
      if (c.tell <= 0) {
        c.vy = 4.2;
        c.kx = c.away[0] * 4.5;
        c.kz = c.away[1] * 4.5;
        c.fluster = c.gold ? 0.8 : 1.4;
        hops++;
        sfx.play("cluck", { pitch: 1.4 });
      }
    }
    const air = c.y > 0.02 || c.vy > 0;
    if (air) {
      c.vy -= GRAVITY * h;
      c.y += c.vy * h;
      if (c.y <= 0) (c.y = 0), (c.vy = 0);
    }
    let speed = 0;
    let wings = 0;
    let herd = -1; // the team of whoever it runs from
    if (c.state === "pen") {
      const team = c.team;
      const r = penRect(team);
      if (c.release && now > c.release) {
        // lobby only: let it out again at the gate
        const p = PENS[team];
        Object.assign(c, { state: "loose", release: 0, x: p.x + p.s * (PEN_W / 2 + 0.8), z: p.z, vy: 3, stun: 0 });
        return;
      }
      // walk to its own roost, so a coop can be counted at a glance
      const q = penSlot(team, c.slot);
      const dx = q.x - c.x;
      const dz = q.z - c.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.04 && !air) {
        speed = Math.min(1.4, d * 5);
        c.dir = Math.atan2(dx, dz);
        c.x += (dx / d) * Math.min(d, speed * h);
        c.z += (dz / d) * Math.min(d, speed * h);
      } else if (!air) c.dir = PENS[team].s > 0 ? Math.PI / 2 : -Math.PI / 2; // settled: looking out of the gate
      c.x = Math.min(r.x1, Math.max(r.x0, c.x));
      c.z = Math.min(r.z1, Math.max(r.z0, c.z));
    } else {
      // knock: a throw, a car, a bounce
      c.x += c.kx * h;
      c.z += c.kz * h;
      const k = Math.exp(-(air ? 0.3 : 7) * h);
      c.kx *= k;
      c.kz *= k;
      if (!air && c.stun <= 0) {
        let near: Avatar | undefined;
        let nd = 1e9;
        for (const a of avatars.values()) {
          const d = Math.hypot(a.mesh.position.x - c.x, a.mesh.position.z - c.z);
          if (d < nd) (nd = d), (near = a);
        }
        const diving = near?.state === "dive";
        const R = (diving ? 4.2 : 3.0) * (c.gold ? 1.25 : 1); // the golden one is warier, quicker off the mark and faster
        const g = grip(field, c.x, c.z);
        if (near && nd < R) {
          if (!c.scared) c.think = Math.min(c.think, 0.16 + Math.random() * 0.1); // a fresh scare: forget the old stroll
          c.scared = true;
          herd = near.team;
          c.think -= h;
          if (c.think <= 0) {
            c.think = (0.16 + Math.random() * 0.1) * (c.gold ? 0.7 : 1); // it reacts a little late: that is what makes it catchable
            c.dir = Math.atan2(c.x - near.mesh.position.x, c.z - near.mesh.position.z) + c.side * 0.9 * Math.random();
          }
          speed = flight(c, nd, R) * g.k;
          wings = 1;
        } else {
          c.scared = false;
          c.think -= h;
          if (c.think <= 0) {
            c.think = 1 + Math.random() * 2;
            c.idle = Math.random() < 0.4;
            c.dir += (Math.random() - 0.5) * 3;
          }
          speed = c.idle ? 0 : 0.9 * g.k;
        }
        const [ox, oz] = [c.x, c.z];
        c.x += Math.sin(c.dir) * speed * h;
        c.z += Math.cos(c.dir) * speed * h;
        const p = { x: c.x, z: c.z };
        walls(p, HEN_R);
        // pushed back by a wall: cornered, so break away along it
        if (speed > 0 && Math.hypot(p.x - c.x, p.z - c.z) > speed * h * 0.5) {
          c.blocked += h;
          if (c.blocked > 0.3) (c.blocked = 0), (c.side = -c.side), (c.dir += c.side * 1.7);
        } else c.blocked = 0;
        const pen = inPen(p.x, p.z);
        if (pen >= 0 && (c.gold || herd !== pen)) (c.x = ox), (c.z = oz), (c.dir += Math.PI); // never strolls into a coop: its own team has to chase it in (a golden one: carry or throw it)
        else (c.x = p.x), (c.z = p.z);
      } else if (!air) {
        const p = { x: c.x, z: c.z };
        walls(p, HEN_R);
        c.x = p.x;
        c.z = p.z;
      }
      const pen = air ? -1 : inPen(c.x, c.z);
      if (pen >= 0 && (herd === pen || c.by?.team === pen)) lock(c, pen, c.by); // chased in, or thrown in, by that coop's own team
      else if (pen >= 0) {
        // dropped or thrown in by anyone else: it flaps out again over the side fence
        if (c.by) tell(c.by, { note: "Not your coop!" });
        Object.assign(c, { by: undefined, vy: 5.5, kx: 0, kz: (Math.sign(c.z - PENS[pen].z) || 1) * 5, stun: 0.5 });
        sfx.play("squawk");
      }
      if (c.stun <= 0 && !air) c.by = undefined;
    }
    // look
    const mv = Math.hypot(c.kx, c.kz) > 1.5 && air ? 1 : 0;
    m.root.position.set(c.x, c.y, c.z);
    if (speed > 0.05 || mv || c.state === "pen") m.root.rotation.y += angDiff(c.dir, m.root.rotation.y) * Math.min(1, h * 14);
    const t = clockT;
    const run = speed / 3;
    m.legL.rotation.x = Math.sin(t * 22) * 0.9 * Math.min(1, run);
    m.legR.rotation.x = -Math.sin(t * 22) * 0.9 * Math.min(1, run);
    m.body.position.y = Math.abs(Math.sin(t * 22)) * 0.03 * Math.min(1, run);
    const flat = c.stun > 0 && c.state === "loose" && !air;
    m.body.rotation.z += ((flat ? 1.5 : 0) - m.body.rotation.z) * Math.min(1, h * 12);
    c.peck = speed < 0.05 && !flat && !air ? Math.abs(Math.sin(t * 4 + c.dir * 3)) : 0;
    m.head.position.z = 0.2 + c.peck * 0.06;
    m.head.rotation.x = c.peck * 0.9 + (flat ? Math.sin(t * 12) * 0.3 : 0);
    const puff = c.fluster > 0 ? 1.18 + Math.sin(t * 30) * 0.05 : c.tell > 0 ? 0.85 : 1; // puffed up after a dodge, low before it
    m.body.scale.set(puff, c.tell > 0 ? 0.8 : puff, puff);
    if (c.fluster > 0) m.body.rotation.z = Math.sin(t * 24) * 0.25;
    const sit = c.state === "pen" && now - c.penT >= ROOST && speed < 0.05; // settled: it can be flushed now
    m.legL.visible = m.legR.visible = !sit;
    if (sit) m.body.position.y = -0.14;
    const flap = air || wings || c.tell > 0 || c.fluster > 0 ? 1 : 0;
    m.wingL.rotation.z = flap ? -0.9 + Math.sin(t * 40) * 0.6 : 0;
    m.wingR.rotation.z = flap ? 0.9 - Math.sin(t * 40) * 0.6 : 0;
    if (flat && Math.random() < h * 3) burst(c.x, 0.7, c.z, 0xffd661, { n: 1, speed: 0.8, up: 0.3, life: 0.6 });
  }

  if (import.meta.env.DEV) {
    // test hooks (dev server and Storybook only): the Playthrough story drives the round with these
    const at = (id: string) => avatars.get(id)!;
    (window as unknown as { __lcg?: object }).__lcg = {
      ids: () => [...avatars.keys()],
      pos: (id: string) => at(id)?.mesh.position.toArray(),
      state: (id: string) => at(id)?.state,
      team: (id: string) => at(id)?.team,
      holding: (id: string) => !!at(id)?.hold,
      pounce: (id: string) => ((at(id).grab = undefined), (at(id).swat = false), (at(id).want = 0.15)),
      aim: (id: string) => (at(id)?.mark.visible ? { x: at(id).mark.position.x, z: at(id).mark.position.z, hit: at(id).disc.material.opacity > 0.3 } : null),
      show: () => (show ? (show.out ? "out" : show.got ? "got" : "fly") : ""),
      catches: (id: string) => at(id)?.catches,
      teleport: (id: string, x: number, z: number) => {
        const a = at(id);
        if (a) Object.assign(a, { kx: 0, kz: 0, vx: 0, vz: 0, vy: 0, air: false, state: "walk", st: 0, spin: 0, safe: 0 }), a.mesh.position.set(x, 0, z);
      },
      face: (id: string, ry: number) => at(id) && (at(id).mesh.rotation.y = ry),
      surface: (id: string) => grip(field, at(id).mesh.position.x, at(id).mesh.position.z).kind,
      hens: () => hens.filter((c) => c.state !== "off").map((c) => ({ x: c.x, z: c.z, y: c.y, state: c.state, team: c.team, stun: c.stun, gold: c.gold })), // the golden ones are the last three
      park: (i: number, x: number, z: number, stun = 60) => hens[i] && Object.assign(hens[i], { x, z, y: 0, vy: 0, kx: 0, kz: 0, stun, state: "loose", tell: 0, fluster: 0 }),
      hops: () => hops,
      props: () => loot.map((k) => ({ x: k.x, z: k.z, y: k.y, state: k.state, r: k.disc.r })),
      placeProp: (i: number, x: number, z: number) => (Object.assign(loot[i], { x, z, y: 0, state: "rest", still: false }), Object.assign(loot[i].disc, { x, z })),
      word: (id: string) => at(id)?.word,
      give: (id: string, i: number) => {
        const a = at(id);
        const c = hens[i];
        if (a && c) Object.assign(c, { state: "held", holder: a }), (a.hold = c);
      },
      field: () => field,
      rain: (on: boolean | null) => (forced = on),
      weather: () => ({ raining, rainK }),
      score: () => [...teamScore],
      spawnCar: (lane: number, z: number) => spawnCar(lane, z),
      cars: () => cars.map((c) => ({ lane: c.lane, z: c.z })),
      trees: () => trees.map((tr) => ({ x: tr.disc.x, z: tr.disc.z, nuts: tr.nuts })),
      bump: (i: number, x?: number, z?: number) => {
        trees[i].cd = 0;
        if (x === undefined || z === undefined) return bump(trees[i], performance.now());
        trees[i].nuts = 3;
        dropNut(trees[i], [x, z]); // a test drops it on a chosen spot
      },
      nuts: () => nuts.map((n) => ({ x: n.x, z: n.z, y: n.y, landed: n.landed })),
      warp: (sec: number) => {
        t0 -= sec * 1000;
        for (const c of hens) c.penT -= sec * 1000; // time passes in the coops too
      },
      pen: (i: number, team: number) => hens[i] && lock(hens[i], team),
      left: () => Math.max(0, ROUND - (performance.now() - t0) / 1000),
      calls: () => calls,
      dark: () => st.dark(),
      mem: () => ({ ...st.renderer.info.memory }),
      sfx: () => [...sfx.log],
      dressed: () => palms.length > 0, // the kit pieces (palms, crates, fence) are on the street
    };
  }

  return () => {
    gone = true;
    sfx.rain(0);
    if (!finish) savePos(); // a restart of the lobby keeps everyone where they stood
    observer.disconnect();
    fx.dispose();
    stuff.dispose();
    st.dispose();
    hud.remove();
    clock.remove();
    root.querySelectorAll(".pop").forEach((e) => e.remove());
    tint.remove();
    delete (window as unknown as { __lcg?: object }).__lcg;
  };
}
