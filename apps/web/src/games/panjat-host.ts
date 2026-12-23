import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Feedback, InputState } from "../controls";
import { clay, loadKit, tone } from "../kit";
import { FORE, HIP, SHIN, THIGH, UPPER, buddy, type Buddy } from "../kit/buddy";
import { seeThrough } from "../kit/hud";
import { Particles } from "../kit/particles";
import { sfx } from "../kit/sfx";
import { roundHour, stage } from "../kit/stage";
import type { Player, Room } from "../net";
import { TEAM_COLORS, TEAM_NAMES, bake, balai, hat, house, lamps, pool } from "./ayam-art";
import type { Cleanup, Finish, Options, Result } from "./index";
import {
  ANTS, BAND, LIMBS, MOSS, NAMES, RINGS, ROUND, RUNG, RUNGS, TOP, TREE, assign, clamp, climber, height, isHand, pelvis, press, ready, release, step, surface, target,
  type Climber, type Ev, type Limb, type Pose, type Pt, type Roles,
} from "./panjat-map";

const TX = [-2.2, 2.2]; // the two palms (one climber uses the first)
const R0 = 0.3; // trunk space to the trunk: x (m across the face) / R0 = the angle round it
const S = 1.1; // the climber, a little over life size
const SINK = 0.08; // its hips hang this far under its pelvis (the hands hold 1.25 m up, over its hat)
const SHORT: Record<Limb, string> = { lh: "LH", rh: "RH", lf: "LF", rf: "RF" };
const BARK = 0xc9a27a;
const [vx, vy, vz, pole] = [0, 1, 2, 3].map(() => new THREE.Vector3());
const basis = new THREE.Matrix4();
/** Two bones to a hold at `d` from the joint: knees point out and elbows down, like a real climber's; past its length the limb stretches. */
const bend = (joint: THREE.Group, d: THREE.Vector3, arm: boolean) => {
  const [a, b] = arm ? [UPPER, FORE] : [THIGH, SHIN];
  const far = Math.max(d.length(), 0.12);
  const n = Math.min(far, (a + b) * 0.999);
  const out = Math.sign(joint.position.x);
  d.normalize();
  pole.set(out * 0.9, arm ? -0.5 : 0.15, arm ? -0.35 : 0.1);
  pole.addScaledVector(d, -pole.dot(d)).normalize();
  const c = Math.min(1, Math.max(-1, (a * a + n * n - b * b) / (2 * a * n)));
  vy.copy(d).multiplyScalar(-c).addScaledVector(pole, -Math.sqrt(1 - c * c)); // up the upper bone
  vz.copy(pole).addScaledVector(vy, -pole.dot(vy)).normalize(); // a knee bends toward its front, an elbow toward its back
  if (arm) vz.negate();
  joint.quaternion.setFromRotationMatrix(basis.makeBasis(vx.crossVectors(vy, vz), vy, vz));
  const fold = Math.PI - Math.acos(Math.min(1, Math.max(-1, (a * a + b * b - n * n) / (2 * a * b))));
  joint.children.find((o) => o instanceof THREE.Group)!.rotation.x = arm ? -fold : fold;
  joint.scale.set(1, far / n, 1);
};
/** The trunk's radius at height y: a gentle taper. */
const rad = (y: number) => 0.33 - 0.09 * clamp(y / TREE, 0, 1);
const hex = (c: THREE.ColorRepresentation) => `#${tone(c).getHexString()}`;
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const txt = (el: HTMLElement, s: string) => el.textContent !== s && (el.textContent = s);

interface Hud {
  el: HTMLElement;
  name: HTMLElement;
  me: HTMLElement;
  rival: HTMLElement;
  m: HTMLElement;
  chips: Record<Limb, HTMLElement>;
  bal: HTMLElement;
  spring: HTMLElement;
  tip: HTMLElement;
}
interface Climb {
  i: number; // its palm, its view, its team
  c: Climber;
  fig: Buddy;
  pivots: Record<Limb, THREE.Group>;
  tips: Record<Limb, THREE.Mesh<THREE.SphereGeometry, THREE.MeshPhysicalMaterial>>; // a ball in the colour of whoever drives the limb
  ghosts: Record<Limb, THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>>; // where a free limb would grab
  ends: Record<Limb, THREE.Vector3>; // where each hand and foot is drawn (eased)
  drag: Partial<Record<Limb, Pt>>; // the last drag of each pressed pad
  down: Set<Limb>; // pads held, as the phones last said
  stale: Set<Limb>; // ...held through a fall, a fizzle or a refused press: ignored until lifted
  y: number; // drawn pelvis height (eased)
  hop: number; // the jump arc, 1 -> 0
  slide: number; // seconds of a fall slide left
  reset: number; // lobby: seconds until a climber at the top starts again
  hud: Hud;
}

/**
 * One coconut palm, in trunk space (see `panjat-map.ts`), base at the origin: bark with leaf-scar rings, rope rings, moss with
 * light carved notches (the only holds in it), the zinc rat guard, red-washed ant nests, a crown of fronds and its coconuts.
 */
function palm(): THREE.Group {
  const g = new THREE.Group();
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const p = c.getContext("2d")!;
  p.fillStyle = "#9c7d5e";
  p.fillRect(0, 0, 64, 64);
  for (let k = 0; k < 4; k++) {
    p.fillStyle = "#6d5441"; // a leaf scar...
    p.fillRect(0, k * 16 + 11, 64, 3);
    p.fillStyle = "#b8987a"; // ...and its lit lip
    p.fillRect(0, k * 16 + 14, 64, 2);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(4, TREE * 2.5); // a ring every 10 cm
  map.anisotropy = 4;
  const band = (y0: number, y1: number, out: number, m: THREE.Material, open = true, t0 = 0, tl = Math.PI * 2) => {
    const o = new THREE.Mesh(new THREE.CylinderGeometry(rad(y1) + out, rad(y0) + out, y1 - y0, 32, 1, open, t0, tl), m);
    o.position.y = (y0 + y1) / 2;
    o.castShadow = o.receiveShadow = true;
    g.add(o);
    return o;
  };
  const ring = (y: number, out: number, tube: number, m: THREE.Material) => {
    const o = new THREE.Mesh(new THREE.TorusGeometry(rad(y) + out, tube, 6, 32), m);
    o.rotation.x = Math.PI / 2;
    o.position.y = y;
    o.castShadow = true;
    g.add(o);
  };
  band(0, TREE, 0, clay(0xffffff, { map, roughness: 0.9, bump: 0.06 }), false);
  const moss = clay(tone(0x5f8f3e), { roughness: 0.95, bump: 0.14 });
  const notch = clay(tone(0xe2c08e), { roughness: 0.8 }); // fresh-cut wood: reads as "hold here"
  for (const m of MOSS) band(m.y0, m.y1, 0.014, moss);
  for (const y of RUNGS) band(y - RUNG * 0.8, y + RUNG * 0.8, 0.024, notch);
  const zinc = clay(0x97a1a8, { roughness: 0.38, metalness: 0.9, sheen: 0, bump: 0.004 }); // galvanised grey: paler read as a plastic pipe
  band(BAND.y0, BAND.y1, 0.03, zinc);
  ring(BAND.y0, 0.035, 0.016, zinc);
  ring(BAND.y1, 0.035, 0.016, zinc);
  const rope = clay(tone(0xd9b77a), { roughness: 0.9, bump: 0.12 });
  for (const y of RINGS) if (y > 0) ring(y, 0.03, 0.035, rope);
  const nest = new THREE.MeshBasicMaterial({ color: tone(0xd2462b), transparent: true, opacity: 0.3, depthWrite: false });
  for (const a of ANTS) band(a.y0, a.y1, 0.008, nest, true, a.x0 / R0, (a.x1 - a.x0) / R0).castShadow = false;
  // the crown: nine fronds that rise and droop, and the coconuts the climb is for
  const leaf = clay(tone(0x4f9a44), { roughness: 0.7, side: THREE.DoubleSide });
  for (let k = 0; k < 9; k++) {
    const f = new THREE.Group();
    f.rotation.y = (k / 9) * Math.PI * 2 + 0.2;
    f.position.y = TREE - 0.05;
    let x = 0.15;
    let y = 0;
    let a = 0.55;
    for (let s = 0; s < 5; s++) {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.03, 0.5 - s * 0.08), leaf);
      seg.position.set(x + Math.cos(a) * 0.28, y + Math.sin(a) * 0.28, 0);
      seg.rotation.z = a;
      seg.castShadow = true;
      f.add(seg);
      x += Math.cos(a) * 0.54;
      y += Math.sin(a) * 0.54;
      a -= 0.36;
    }
    g.add(f);
  }
  const green = clay(tone(0x7a9a3a), { roughness: 0.6 });
  const brown = clay(tone(0x9a6a3c), { roughness: 0.7 });
  for (let k = 0; k < 6; k++) {
    const a = -0.9 + k * 0.36;
    const o = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), k % 3 ? green : brown);
    o.position.set(Math.sin(a) * (rad(TOP) + 0.12), TOP + 0.14 + (k % 2) * 0.12, Math.cos(a) * (rad(TOP) + 0.12));
    o.castShadow = true;
    g.add(o);
  }
  return bake(g);
}

/**
 * The yard: one coconut palm, or two side by side for a race (`opts.mode` "race", or five players or more), each with its
 * climber and, for two, its own half of the screen. With no `finish` it is the lobby: practice, no clock, the top plays a
 * fanfare and starts that climber again. With `finish` it is a round of `ROUND` s: one climber wins at the top or runs out
 * of time; in a race the first to the top wins, or the higher top hand at 0:00. Rules: `panjat-map.ts`.
 */
export function tree(root: HTMLElement, room: Room, finish: Finish | undefined, opts: Options): Cleanup {
  const st = stage(root);
  const { scene } = st;
  const race = opts.mode === "race";
  const dust = new Particles(scene, { glow: false, size: 0.18, gravity: 4, drag: 2 }); // bark dust, leaves: matter
  const fx = new Particles(scene); // the sparkle at the top
  sfx.log.length = 0; // tests read what this yard played
  let gone = false;
  let over = false;
  const v3 = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  /** A point on palm i at trunk-space (x, y), `out` metres off the bark. */
  const onTrunk = (i: number, x: number, y: number, out: number, v: THREE.Vector3) => {
    const r = rad(y) + out;
    return v.set(TX[i] + r * Math.sin(x / R0), y, r * Math.cos(x / R0));
  };

  // --- the yard: a raised diorama base, a house and a balai behind, kit palms, bushes and a fence (they load a moment later) ---
  const earth = new THREE.Mesh(new RoundedBoxGeometry(26, 1.6, 14, 4, 0.35), clay(0x94544a, { roughness: 0.9, bump: 0.05 }));
  earth.position.y = -0.9;
  const turf = new THREE.Mesh(new RoundedBoxGeometry(26.3, 0.32, 14.3, 4, 0.15), clay(0x61a34d, { roughness: 0.85, bump: 0.04 }));
  turf.position.y = -0.17;
  earth.receiveShadow = turf.receiveShadow = true;
  st.ground.position.y = -4;
  st.ground.scale.setScalar(2.5); // past the fog's far end: from the crown the plain melts into haze instead of ending in a rim
  const home = house(0xf2727a);
  home.position.set(1.2, 0, -5);
  home.scale.setScalar(0.8);
  const hut = balai();
  hut.position.set(-8, 0, -2.5);
  scene.add(earth, turf, home, hut);
  // at night: lit windows, the lanterns' pools on the grass, and a warm lamp that goes up with each climber, so the next holds stay readable
  for (const [x, z] of [[-4.4, -1.2], [4.8, -1.4]]) pool(scene, x, 0.02, z, 3);
  const fill = new THREE.HemisphereLight(0xa8c4ff, 0x6a5a48, 0);
  const torches = TX.map(() => new THREE.PointLight(0xffc890, 0, 9, 1.6));
  scene.add(fill, ...torches);
  const palms = [palm()];
  palms.push(palms[0].clone());
  palms.forEach((p, i) => ((p.position.x = TX[i]), scene.add(p)));
  let dressed = false;
  loadKit()
    .then((k) => {
      if (gone) return;
      const at = (x: number, z: number, ry = 0, s = 1) => new THREE.Matrix4().makeRotationY(ry).scale(new THREE.Vector3(s, s, s)).setPosition(x, 0, z);
      scene.add(k.many("tree", [at(-9, -4.5, 1), at(8.5, -5.2, 2.2), at(-5.5, -6.2, 0.4, 0.9), at(11, 1.5, 3), at(-11.5, 2, 4.1)]));
      scene.add(k.many("bush", [at(-3.8, -2.4, 0.3, 1.3), at(4.6, -2, 1.1, 1.2), at(-7, 3, 2, 1.4), at(7.5, 3.5, 0.8, 1.2)]));
      const fence: THREE.Matrix4[] = [];
      for (let x = -12; x <= 12; x += 1.9) fence.push(at(x, -6.8));
      scene.add(k.many("fence", fence));
      scene.add(k.many("rock", [at(-0.6, 2.4, 0.5, 0.6), at(5.5, 1, 2, 0.8)]));
      scene.add(k.many("lantern", [at(-4.4, -1.2), at(4.8, -1.4)]));
      dressed = true;
    })
    .catch((e) => console.error("kit failed to load", e));

  // kerengga: weaver ants that never sit still, drawn in one call for both palms (the first palm's come first)
  let seed = 3;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const ants = TX.flatMap((_, i) => ANTS.flatMap((r) => Array.from({ length: 14 }, () => ({ i, r, x: r.x0 + rnd() * (r.x1 - r.x0), y: r.y0 + rnd() * (r.y1 - r.y0), ph: rnd() * 6.3 }))));
  const antMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.024, 6, 4), clay(tone(0xc9452a), { roughness: 0.5 }), ants.length);
  antMesh.frustumCulled = false;
  scene.add(antMesh);
  const antAt = new THREE.Matrix4();
  const antSize = new THREE.Vector3(1.5, 0.8, 1.2);
  const crawl = (t: number) => {
    ants.forEach((a, j) => {
      const x = clamp(a.x + Math.sin(t * 1.3 + a.ph) * 0.03, a.r.x0, a.r.x1);
      const y = clamp(a.y + Math.cos(t * 1.1 + a.ph * 1.7) * 0.04, a.r.y0, a.r.y1);
      antMesh.setMatrixAt(j, antAt.makeScale(antSize.x, antSize.y, antSize.z).setPosition(onTrunk(a.i, x, y, 0.016, v3)));
    });
    antMesh.instanceMatrix.needsUpdate = true;
  };

  // --- effects ---
  const puff = (at: THREE.Vector3, n: number, color = BARK) => dust.burst(at, tone(color), { n, speed: 0.7, up: 0.5, life: 0.6 });
  let views = st.views(1);
  const pop = (cl: Climb, text: string, color: string) => {
    const cam = views[cl.i];
    if (!cam) return;
    const v = v3.set(TX[cl.i], cl.y + 1.5, 0.8).project(cam);
    const w = root.clientWidth / views.length;
    const el = document.createElement("b");
    el.className = "pop";
    el.textContent = text;
    el.style.cssText = `left:${cl.i * w + (v.x * 0.5 + 0.5) * w}px;top:${(-v.y * 0.5 + 0.5) * root.clientHeight}px;color:${color}`;
    el.addEventListener("animationend", () => el.remove());
    root.append(el);
  };

  // --- the HUD: one panel per climber (height, who drives which limb, balance, the jump) ---
  const makeHud = (i: number): Hud => {
    const el = document.createElement("div");
    el.className = "hud climb";
    el.style.setProperty("--c", hex(TEAM_COLORS[i]));
    el.innerHTML = `<b class="name"></b><span class="meter">${RINGS.map((r) => `<i class="tick" style="left:${((r / TOP) * 100).toFixed(1)}%"></i>`).join("")}<i class="rival"></i><i class="me"></i></span><small class="m"></small><span class="chips">${LIMBS.map((l) => `<span data-l="${l}"></span>`).join("")}</span><span class="bal"><i></i></span><small class="spring"></small><small class="tip"></small>`;
    root.append(el);
    const q = (s: string) => el.querySelector<HTMLElement>(s)!;
    const chips = {} as Record<Limb, HTMLElement>;
    for (const l of LIMBS) chips[l] = q(`[data-l="${l}"]`);
    return { el, name: q(".name"), me: q(".me"), rival: q(".rival"), m: q(".m"), chips, bal: q(".bal i"), spring: q(".spring"), tip: q(".tip") };
  };

  // --- the climbers ---
  const tipGeo = new THREE.SphereGeometry(0.11, 14, 10);
  const ghostGeo = new THREE.SphereGeometry(0.17, 14, 10); // a halo round the hand's ball
  const climbs: Climb[] = TX.map((_, i) => {
    const fig = buddy({ shirt: TEAM_COLORS[i], shorts: 0x4a4f5c, strap: 0x3fae6a, sling: true, hat: !!i }); // the climber: rope across the chest, parang at the hip
    const cap = hat(i); // the team's hat: seen from behind it is what says which climber is which
    if (!i) {
      // the terendak hangs on its back by the cord (worn, its brim hid the hands), in plain straw: blue, it read as a shell
      cap.position.set(0, 0.32, -0.13);
      cap.rotation.set(-Math.PI / 2 - 0.12, 0, 0);
      cap.material = clay(0xe3c67e, { roughness: 0.8 });
    }
    fig.chest.add(cap);
    bake(fig.chest, false);
    fig.root.scale.setScalar(S);
    fig.root.rotation.y = Math.PI; // hugging the trunk, its back to the camera
    scene.add(fig.root);
    const pivots: Record<Limb, THREE.Group> = { lh: fig.armR, rh: fig.armL, lf: fig.legR, rf: fig.legL }; // turned round, its own left is on our left
    const tips = {} as Climb["tips"];
    const ghosts = {} as Climb["ghosts"];
    const ends = {} as Climb["ends"];
    const c = climber(0);
    for (const l of LIMBS) {
      // the balls are each player's cursor: drawn over everything (a hand moved down goes behind the body), the halo under its ball
      const tm = clay(0xffffff, { roughness: 0.6 });
      tm.transparent = true;
      tm.depthTest = false;
      const t = new THREE.Mesh(tipGeo, tm);
      t.castShadow = true;
      t.renderOrder = 2;
      scene.add(t);
      tips[l] = t;
      const gh = new THREE.Mesh(ghostGeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false, depthTest: false }));
      gh.renderOrder = 1;
      gh.visible = false;
      scene.add(gh);
      ghosts[l] = gh;
      ends[l] = onTrunk(i, c.at[l].x, c.at[l].y, 0.09, new THREE.Vector3());
    }
    return { i, c, fig, pivots, tips, ghosts, ends, drag: {}, down: new Set<Limb>(), stale: new Set<Limb>(), y: pelvis(c.at), hop: 0, slide: 0, reset: 0, hud: makeHud(i) };
  });

  // --- who drives what: worked out again whenever the players change (`assign` in the map) ---
  let roles: Roles = { climbers: 1, team: new Map(), limbs: new Map() };
  const ownerOf = (r: Roles, i: number, l: Limb) => {
    for (const [id, ls] of r.limbs) if (r.team.get(id) === i && ls.includes(l)) return id;
    return undefined;
  };
  const told = new Map<string, number>(); // when each phone last heard its limbs
  const tell = (p: Player) => {
    told.set(p.id, performance.now());
    room.send(p, { limbs: roles.limbs.get(p.id) ?? [], tint: hex(TEAM_COLORS[roles.team.get(p.id) ?? 0]) });
  };
  const toOwner = (cl: Climb, l: Limb, f: Feedback) => {
    const p = room.players.get(ownerOf(roles, cl.i, l) ?? "");
    if (p) room.send(p, f);
  };
  const toAll = (cl: Climb, f: Feedback) => {
    for (const [id, t] of roles.team) if (t === cl.i) room.players.get(id) && room.send(room.players.get(id)!, f);
  };
  let sig = "";
  const reseat = () => {
    const list = [...room.players.values()].filter((p) => (finish ? p.inRound : p.connected)); // a dropped phone keeps its seat in a round
    const s = list.map((p) => `${p.id}/${p.index}/${+p.connected}`).join();
    if (s === sig) return;
    sig = s;
    const next = assign(list.map((p) => ({ id: p.id, index: p.index, on: p.connected })), race);
    for (const cl of climbs)
      for (const l of LIMBS) {
        if (ownerOf(roles, cl.i, l) === ownerOf(next, cl.i, l)) continue;
        if (cl.c.free[l] !== undefined) handle(cl, release(cl.c, l, null)); // its thumb is gone: the limb grabs back where it was
        cl.down.delete(l);
        cl.stale.delete(l);
        delete cl.drag[l];
      }
    roles = next;
    if (views.length !== roles.climbers) views = st.views(roles.climbers);
    antMesh.count = roles.climbers > 1 ? ants.length : ants.length / 2;
    for (const cl of climbs) {
      const on = cl.i < roles.climbers;
      cl.fig.root.visible = palms[cl.i].visible = on;
      cl.hud.el.style.display = on ? "" : "none";
      cl.hud.el.classList.toggle("left", roles.climbers > 1 && cl.i === 0);
      for (const l of LIMBS) cl.tips[l].visible = on, cl.tips[l].material.color.copy(tone(room.players.get(ownerOf(roles, cl.i, l) ?? "")?.color ?? 0xd8d0c4));
    }
    for (const p of list) tell(p);
  };

  // --- what happens, as the rules report it ---
  const log: { i: number; e: Ev["e"]; l?: Limb; h?: number }[] = []; // for tests
  let t0 = performance.now();
  const stale = (cl: Climb) => (cl.stale = new Set(cl.down)); // pads held through it must be lifted before they work again
  const handle = (cl: Climb, evs: Ev[]) => {
    for (const ev of evs) {
      log.push({ i: cl.i, ...ev });
      if (log.length > 400) log.shift();
      const at = ev.l ? cl.ends[ev.l] : cl.fig.root.position;
      if (ev.e === "grip") {
        sfx.play("thud", { pitch: 1.5 + Math.random() * 0.3, vol: 0.5 });
        puff(at, 3);
        toOwner(cl, ev.l!, { flash: ev.l });
      } else if (ev.e === "slip") {
        sfx.play("squelch");
        pop(cl, "Licin! Slip!", "#cfe6ff");
        toOwner(cl, ev.l!, { note: "Slipped!", buzz: 60 });
      } else if (ev.e === "sting") {
        sfx.play("bonk", { pitch: 1.4 });
        puff(at, 6, 0xd2462b);
        pop(cl, "Kerengga! Ouch!", "#ff8a6a");
        toOwner(cl, ev.l!, { note: "Stung!", buzz: 150 });
      } else if (ev.e === "crouch") {
        sfx.play("whoosh", { pitch: 0.6 });
        toAll(cl, { note: "Swipe up, let go!", buzz: 40 });
      } else if (ev.e === "fizzle") {
        sfx.play("thud", { pitch: 0.7 });
        pop(cl, "Grip first!", "#ffd661");
        toAll(cl, { note: "Grip first!", buzz: 80 });
        stale(cl);
      } else if (ev.e === "abort") {
        pop(cl, "Steady…", "#fff3df");
        stale(cl);
      } else if (ev.e === "jump") {
        sfx.play("whoosh", { pitch: 1.3 });
        cl.hop = 1;
        puff(onTrunk(cl.i, 0, cl.c.at.lf.y, 0.1, tmp), 10);
        pop(cl, `Lompat! +${(ev.h ?? 0).toFixed(1)} m`, "#5fd6a4");
        toAll(cl, { note: "Jump!", buzz: 50 });
      } else if (ev.e === "fall") {
        sfx.play("fall");
        cl.slide = Math.max(cl.c.busy, 0.6);
        cl.drag = {};
        stale(cl);
        pop(cl, "Jatuh! Fall!", "#ff8a6a");
        toAll(cl, { note: "Fall!", buzz: 300 });
      } else if (ev.e === "ring") {
        sfx.play("ding");
        pop(cl, `${ev.h} m!`, "#ffd661");
      } else if (ev.e === "top") {
        sfx.play("fanfare");
        fx.burst(onTrunk(cl.i, 0, TOP, 0.3, tmp), tone(0xffd661), { n: 40, speed: 3, up: 2, life: 1.2 });
        dust.burst(tmp, tone(0x6fbf5a), { n: 16, speed: 2, up: 1.5, life: 1.4 });
        pop(cl, "Dapat kelapa! Top!", "#ffd661");
        toAll(cl, { note: "Top!", buzz: 200 });
        if (finish) endRound(cl.i, (performance.now() - t0) / 1000);
        else cl.reset = 2.5;
      }
    }
  };

  // --- phones ---
  room.onInput = (p, d) => {
    const team = roles.team.get(p.id);
    if (over || team === undefined || team >= roles.climbers) return;
    const cl = climbs[team];
    const s = d as InputState | null;
    const now = performance.now() / 1000; // a press is timed when it arrives: the jump needs everyone together
    for (const l of roles.limbs.get(p.id) ?? []) {
      const v = s?.[l]; // untrusted: only your own limbs, only finite numbers
      if (v && typeof v === "object" && Number.isFinite(v.x) && Number.isFinite(v.y)) {
        const fresh = !cl.down.has(l);
        cl.down.add(l);
        if (cl.stale.has(l)) continue;
        cl.drag[l] = { x: clamp(v.x, -1, 1), y: clamp(v.y, -1, 1) };
        if (fresh && cl.c.free[l] === undefined) {
          const ev = press(cl.c, l, now);
          if (ev) handle(cl, ev);
          else cl.stale.add(l); // pressed while it could not let go (in the air, stung): lift and press again
        }
      } else {
        cl.down.delete(l);
        cl.stale.delete(l);
        if (cl.c.free[l] !== undefined) handle(cl, release(cl.c, l, s ? (cl.drag[l] ?? { x: 0, y: 0 }) : null)); // null: the phone dropped
        delete cl.drag[l];
      }
    }
  };

  // --- the end of a round ---
  const clock = document.createElement("div");
  clock.className = "clock";
  clock.innerHTML = `<b>${fmt(ROUND)}</b>`;
  const clockText = clock.querySelector("b")!;
  if (finish) {
    document.querySelector(".topbar .slot")?.prepend(clock);
    sfx.play("whistle");
  }
  const endRound = (winner: number | null, el: number) => {
    if (!finish || over) return;
    over = true;
    if (winner === null) sfx.play("whistle");
    const n = roles.climbers;
    const hs = climbs.map((cl) => Math.min(TOP, height(cl.c.at)));
    const m = (t: number) => (hs[t] >= TOP ? "the top" : `${hs[t].toFixed(1)} m`);
    let title: string;
    let win: (t: number) => boolean;
    if (n === 1) {
      title = winner === 0 ? `Top in ${fmt(el)}!` : `Out of time at ${hs[0].toFixed(1)} m`;
      win = () => winner === 0;
    } else if (winner !== null) {
      title = `${TEAM_NAMES[winner]} wins! Top in ${fmt(el)}`;
      win = (t) => t === winner;
    } else if (Math.abs(hs[0] - hs[1]) <= 0.05) {
      title = `A draw at ${hs[0].toFixed(1)} m!`;
      win = () => true;
    } else {
      const lead = hs[0] > hs[1] ? 0 : 1;
      title = `${TEAM_NAMES[lead]} wins! ${hs[lead].toFixed(1)} m to ${hs[1 - lead].toFixed(1)} m`;
      win = (t) => t === lead;
    }
    const part = (id: string) => {
      const ls = roles.limbs.get(id) ?? [];
      return ls.length === 4 ? "all four" : ls.length ? ls.map((l) => NAMES[l].toLowerCase()).join(" + ") : "cheering";
    };
    const res: Result[] = [...roles.team].map(([id, t]) => ({ id, detail: `${n > 1 ? `${TEAM_NAMES[t]} · ` : ""}${part(id)} · ${m(t)}`, winner: win(t) }));
    res.sort((a, b) => +!!b.winner - +!!a.winner || hs[roles.team.get(b.id)!] - hs[roles.team.get(a.id)!]);
    finish(res, title);
  };

  // --- drawing a climber: body on the trunk, limbs aimed and stretched to their holds ---
  const draw = (cl: Climb, dt: number, t: number) => {
    const c = cl.c;
    const k = (r: number) => 1 - Math.exp(-dt * r);
    const sliding = cl.slide > 0;
    cl.slide = Math.max(0, cl.slide - dt);
    cl.hop = Math.max(0, cl.hop - dt * 2);
    cl.y += (pelvis(c.at) - (c.crouch ? 0.15 : 0) - cl.y) * k(sliding ? 2.4 : cl.hop > 0 ? 10 : 7);
    const wob = c.busy > 0 ? 0 : 1 - c.bal; // a climber running out of balance wobbles
    const fig = cl.fig;
    fig.root.position.set(TX[cl.i] + Math.sin(t * 9) * 0.05 * wob, cl.y + Math.sin(Math.PI * cl.hop) * 0.25 - HIP * S - SINK, rad(cl.y) + 0.27);
    fig.body.rotation.z = Math.sin(t * 9) * 0.22 * wob + (sliding ? Math.sin(t * 22) * 0.08 : 0);
    fig.root.updateMatrixWorld(true);
    if (sliding && Math.random() < 0.6) puff(cl.ends.lh, 1), puff(cl.ends.rh, 1);
    for (const l of LIMBS) {
      const free = c.free[l] !== undefined;
      let goal: Pt = c.at[l];
      let lift = 0;
      if (free && c.crouch) lift = clamp(-(cl.drag[l]?.y ?? 0), 0, 1) * 0.25; // coiled, showing the swipe
      else if (free) goal = target(c, l, cl.drag[l] ?? { x: 0, y: 0 });
      onTrunk(cl.i, goal.x, goal.y + lift, 0.09, tmp);
      cl.ends[l].lerp(tmp, k(sliding ? 2.4 : free ? 22 : 14));
      const gh = cl.ghosts[l]; // where it would grab: green on bark or a notch, red where it would slip or sting
      gh.visible = free && !c.crouch && !over;
      if (gh.visible) gh.position.copy(tmp), gh.material.color.set(surface(l, goal.x, goal.y) === "grip" ? 0x5fd6a4 : 0xff5a4a);
      const piv = cl.pivots[l];
      bend(piv, piv.parent!.worldToLocal(v3.copy(cl.ends[l])).sub(piv.position), isHand(l));
      cl.tips[l].position.copy(cl.ends[l]);
      cl.tips[l].material.emissive.setHex(c.stun[l] > 0 && Math.sin(t * 20) > 0 ? 0x8a1e10 : 0); // stung: it throbs red
    }
  };
  const camY = [1.6, 1.6];
  const aim = (cl: Climb, dt: number) => {
    const cam = views[cl.i];
    if (!cam) return;
    camY[cl.i] += (Math.max(1.6, cl.y + 1) - camY[cl.i]) * (1 - Math.exp(-dt * 2.5));
    cam.position.set(TX[cl.i] + 2.2, camY[cl.i] + 0.35, 6.5); // a three-quarter view from the climber's side, the next holds in sight
    cam.lookAt(TX[cl.i], camY[cl.i], 0);
  };
  const drawHud = (cl: Climb) => {
    const h = cl.hud;
    const c = cl.c;
    const top = Math.min(TOP, height(c.at));
    const pct = (y: number) => `${((clamp(y, 0, TOP) / TOP) * 100).toFixed(1)}%`;
    txt(h.name, roles.climbers > 1 ? `Team ${TEAM_NAMES[cl.i]}` : "Climber");
    h.me.style.left = pct(top);
    const rival = roles.climbers > 1 ? climbs[1 - cl.i] : undefined;
    h.rival.style.display = rival ? "" : "none";
    if (rival) h.rival.style.left = pct(height(rival.c.at));
    txt(h.m, `${top.toFixed(1)} m of ${TOP} m`);
    for (const l of LIMBS) {
      const ch = h.chips[l];
      const id = ownerOf(roles, cl.i, l);
      txt(ch, `${SHORT[l]} ${id ? (room.players.get(id)?.name ?? "?") : "—"}`); // names are untrusted: text only
      ch.classList.toggle("on", c.free[l] !== undefined); // lit while pressed: the jump's sync dots
      ch.classList.toggle("stung", c.stun[l] > 0);
      ch.classList.toggle("armed", c.set[l]);
    }
    h.bal.style.width = `${Math.round(clamp(c.bal, 0, 1) * 100)}%`;
    h.bal.style.background = c.bal > 0.5 ? "var(--good)" : c.bal > 0.25 ? "var(--accent)" : "var(--coral)";
    const rdy = ready(c);
    txt(h.spring, rdy ? "Jump ready: all press at once" : "Jump: grip with all four first");
    h.spring.classList.toggle("on", rdy);
    const stuck = Math.max(c.at.lf.y, c.at.rf.y) <= BAND.y0 + 0.01 && top > BAND.y0;
    const tip = c.crouch ? "Swipe up and let go!" : stuck ? "Zinc guard: jump it together!" : "";
    txt(h.tip, tip);
    h.tip.style.display = tip ? "" : "none";
  };

  // --- the frame ---
  let calls = 0;
  let secs = -1;
  st.renderer.info.autoReset = false; // count the whole frame (every view and pass)
  st.onFrame((dt, t) => {
    const now = performance.now();
    calls = st.renderer.info.render.calls;
    st.renderer.info.reset();
    reseat();
    const el = (now - t0) / 1000;
    if (finish && !over) {
      const left = Math.max(0, Math.ceil(ROUND - el));
      if (left !== secs) {
        secs = left;
        clockText.textContent = fmt(left);
        clock.classList.toggle("low", left <= 10);
        if (left <= 10 && left > 0) sfx.play("tick", { pitch: left <= 3 ? 1.5 : 1 });
      }
      if (el >= ROUND) endRound(null, ROUND);
    }
    st.hour(finish ? roundHour(Math.min(1, el / ROUND), 9) : 10); // a morning climb; the crown is reached by moonlight
    lamps(st.dark());
    fill.intensity = st.dark() * 0.8;
    climbs.forEach((cl, i) => (torches[i].position.set(TX[i] + 1.1, cl.y + 1.3, 2.6), (torches[i].intensity = i < roles.climbers ? st.dark() * 11 : 0)));
    for (const cl of climbs) {
      if (cl.i >= roles.climbers) continue;
      if (!over) handle(cl, step(cl.c, dt));
      if (cl.reset > 0 && (cl.reset -= dt) <= 0) Object.assign(cl, { c: climber(0), drag: {}, stale: new Set(cl.down), slide: 1.4 }); // lobby: down for another go
      draw(cl, dt, t);
      aim(cl, dt);
      drawHud(cl);
      if (views[cl.i]) seeThrough([cl.hud.el, views.length > 1 ? null : clock], views[cl.i], [cl.fig.root.position], 2.3, cl.i, views.length);
    }
    crawl(t);
    for (const id of roles.team.keys()) {
      const p = room.players.get(id);
      if (p && now - (told.get(id) ?? 0) > 3000) tell(p); // again and again: a reloaded phone gets its limbs back
    }
    dust.update(dt);
    fx.update(dt);
  });

  if (import.meta.env.DEV) {
    // test hooks (dev server and Storybook only): the stories drive and check the climb with these
    const copy = (at: Pose): Pose => JSON.parse(JSON.stringify(at));
    (window as unknown as { __lcg?: object }).__lcg = {
      climbers: () =>
        climbs.slice(0, roles.climbers).map((cl) => ({
          at: copy(cl.c.at), free: LIMBS.filter((l) => cl.c.free[l] !== undefined), bal: cl.c.bal, crouch: !!cl.c.crouch, busy: cl.c.busy,
          set: { ...cl.c.set }, stun: { ...cl.c.stun }, height: height(cl.c.at), pelvis: pelvis(cl.c.at), ready: ready(cl.c),
        })),
      roles: () => ({ climbers: roles.climbers, team: Object.fromEntries(roles.team), limbs: Object.fromEntries(roles.limbs) }),
      views: () => views.length,
      place: (i: number, ring: number) => {
        Object.assign(climbs[i], { c: climber(ring), drag: {}, stale: new Set(climbs[i].down), slide: 0, y: pelvis(climber(ring).at) });
      },
      pose: (i: number, at: Pose) => {
        const cl = climbs[i];
        Object.assign(cl.c, { at: copy(at), free: {}, crouch: null, busy: 0, bal: 1 });
        cl.y = pelvis(at);
      },
      arm: (i: number) => LIMBS.forEach((l) => (climbs[i].c.set[l] = true)),
      warp: (sec: number) => (t0 -= sec * 1000),
      left: () => Math.max(0, ROUND - (performance.now() - t0) / 1000),
      events: () => log.map((e) => ({ ...e })),
      calls: () => calls,
      sfx: () => [...sfx.log],
      dressed: () => dressed,
    };
  }

  return () => {
    gone = true;
    dust.dispose();
    fx.dispose();
    st.dispose();
    clock.remove();
    for (const cl of climbs) cl.hud.el.remove();
    root.querySelectorAll(".pop").forEach((e) => e.remove());
    delete (window as unknown as { __lcg?: object }).__lcg;
  };
}
