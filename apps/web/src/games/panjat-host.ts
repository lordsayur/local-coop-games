import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Feedback, InputState } from "../controls";
import { clay, tone } from "../kit";
import { FORE, HIP, SHIN, THIGH, UPPER, buddy, type Buddy } from "../kit/buddy";
import { seeThrough } from "../kit/hud";
import { Particles } from "../kit/particles";
import { sfx } from "../kit/sfx";
import { roundHour, stage } from "../kit/stage";
import type { Player, Room } from "../net";
import { TEAM_COLORS, TEAM_NAMES, bake, hat, lamps } from "./ayam-art";
import type { Cleanup, Finish, Options, Result } from "./index";
import { PALMS, kampong, palms as grow, rad } from "./panjat-art";
import {
  ANTS, BAND, LIMBS, NAMES, R0, RINGS, ROUND, TOP, assign, clamp, climber, height, isHand, mid, coins, mossy, pelvis, press, release, step, surface, takes, target, TOP_POINTS,
  type Climber, type Ev, type Limb, type Pose, type Pt, type Roles,
} from "./panjat-map";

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
  coins: HTMLElement;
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
  stale: Set<Limb>; // ...held through a fall or a refused press: ignored until lifted
  y: number; // drawn pelvis height (eased)
  x: number; // drawn side of the trunk (eased): the camera follows it round
  look: number; // how far the big screen's mouse has turned the view away from the climber, radians
  got: Set<number>; // the coins it has, by number
  slide: number; // seconds of a fall slide left
  reset: number; // lobby: seconds until a climber at the top starts again
  hud: Hud;
}

/**
 * The kampong: one coconut palm to climb, or two for a race (`opts.mode` "race", or five players or more), each with its
 * climber and, for two, its own half of the screen. With no `finish` it is the lobby: practice, no clock, the top plays a
 * fanfare and starts that climber again. With `finish` it is a round of `ROUND` s: one climber wins at the top or runs out
 * of time; coins hang on the bark; the camera goes round the trunk with its climber (drag the big screen to look about). In a race the first to the top ends it and
 * earns `TOP_POINTS`; the most points win (a coin is one), then the higher hand. Rules: `panjat-map.ts`.
 */
export function tree(root: HTMLElement, room: Room, finish: Finish | undefined, opts: Options): Cleanup {
  const st = stage(root);
  const { scene } = st;
  const race = opts.mode === "race";
  const dust = new Particles(scene, { glow: false, size: 0.18, gravity: 4, drag: 2 }); // bark dust, leaves: matter
  const fx = new Particles(scene); // the sparkle at the top
  const haze = new Particles(scene, { glow: false, size: 0.5, gravity: -0.4, drag: 0.6 }); // the stalls' charcoal smoke
  sfx.log.length = 0; // tests read what this yard played
  let over = false;
  const v3 = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0);
  const palms = grow(scene);
  /** A point on palm i at trunk-space (x, y), `out` metres off the bark, wherever the trunk has bent to. */
  const onTrunk = (i: number, x: number, y: number, out: number, v: THREE.Vector3) => palms[i].at(x, y, out, v);

  // --- the kampong round them, and what lights it after dark ---
  const place = kampong(scene);
  st.shadowReach(27);
  st.ground.position.y = -0.12;
  st.ground.scale.setScalar(2); // the far country, past the painted ground
  (st.ground.material as THREE.MeshStandardMaterial).color.set(0x64853c);
  // a warm lamp goes up with each climber, so the next holds stay readable at night
  const fill = new THREE.HemisphereLight(0xa8c4ff, 0x6a5a48, 0);
  const torches = PALMS.map(() => new THREE.PointLight(0xffc890, 0, 9, 1.6));
  scene.add(fill, ...torches);

  // kerengga: weaver ants that never sit still, drawn in one call for both palms (the first palm's come first)
  let seed = 3;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const ants = PALMS.flatMap((_, i) => ANTS.flatMap((r) => Array.from({ length: 16 }, () => ({ i, r, x: r.x0 + rnd() * (r.x1 - r.x0), y: r.y0 + rnd() * (r.y1 - r.y0), ph: rnd() * 6.3 }))));
  const antMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.024, 6, 4), clay(tone(0xc9452a), { roughness: 0.5 }), ants.length);
  antMesh.frustumCulled = false;
  scene.add(antMesh);
  const antAt = new THREE.Matrix4();
  const antSize = new THREE.Vector3(1.5, 0.8, 1.2);
  const crawl = (t: number) => {
    ants.forEach((a, j) => {
      const x = clamp(a.x + Math.sin(t * 1.3 + a.ph) * 0.03, a.r.x0, a.r.x1);
      const y = clamp(a.y + Math.cos(t * 1.1 + a.ph * 1.7) * 0.04, a.r.y0, a.r.y1);
      antMesh.setMatrixAt(j, antAt.makeScale(antSize.x, antSize.y, antSize.z).setPosition(onTrunk(a.i, x, y, 0.026, v3)));
    });
    antMesh.instanceMatrix.needsUpdate = true;
  };

  // the coins: the same ones on both palms, so a race is fair, somewhere new every round; each palm's come one after the other
  const loot = coins(Math.random);
  const coinGeo = mergeGeometries([new THREE.CylinderGeometry(0.13, 0.13, 0.03, 24), new THREE.TorusGeometry(0.13, 0.02, 6, 24).rotateX(Math.PI / 2), new THREE.BoxGeometry(0.1, 0.05, 0.1).rotateY(Math.PI / 4)].map((g) => g.toNonIndexed())).rotateX(Math.PI / 2);
  const LAMPLIT = new THREE.Color(0x9c9400);
  const gold = clay(0xf7ae0c, { roughness: 0.3, metalness: 0.5, sheen: 0, bump: 0, emissive: 0xffa400 });
  const coinMesh = new THREE.InstancedMesh(coinGeo, gold, loot.length * PALMS.length);
  coinMesh.frustumCulled = false;
  scene.add(coinMesh);
  const coinAt = new THREE.Matrix4();
  const spin = new THREE.Quaternion();
  const size = new THREE.Vector3();
  /** Turn the coins about, on the trunk wherever it has bent to; a taken one is gone, and so are those of a palm nobody climbs. */
  const shine = (t: number) => {
    climbs.forEach((cl, i) =>
      loot.forEach((p, n) => {
        const there = i < roles.climbers && !cl.got.has(n);
        onTrunk(i, p.x, p.y + 0.02 * Math.sin(t * 2.4 + n), 0.2, v3);
        palms[i].turn(p.y, quat).multiply(spin.setFromAxisAngle(UP, p.x / R0 + 0.7 * Math.sin(t * 2 + n))); // it rocks from side to side: its face always shows
        coinMesh.setMatrixAt(i * loot.length + n, coinAt.compose(v3, quat, size.setScalar(there ? 1 : 0)));
      }),
    );
    coinMesh.instanceMatrix.needsUpdate = true;
    gold.emissiveIntensity = 0.45 - 0.22 * st.dark(); // the eye has opened up by night: less, or they bleach
    gold.color.setHex(0xf7ae0c).lerp(LAMPLIT, st.dark()); // and greener, as the warm lamp turns gold to copper
  };

  // --- effects ---
  const puff = (at: THREE.Vector3, n: number, color = BARK) => dust.burst(at, tone(color), { n, speed: 0.7, up: 0.5, life: 0.6 });
  let views = st.views(1);
  const pop = (cl: Climb, text: string, color: string) => {
    const cam = views[cl.i];
    if (!cam) return;
    const v = onTrunk(cl.i, cl.x, cl.y + 1.5, 0.5, v3).project(cam);
    const w = root.clientWidth / views.length;
    const el = document.createElement("b");
    el.className = "pop";
    el.textContent = text;
    el.style.cssText = `left:${cl.i * w + (v.x * 0.5 + 0.5) * w}px;top:${(-v.y * 0.5 + 0.5) * root.clientHeight}px;color:${color}`;
    el.addEventListener("animationend", () => el.remove());
    root.append(el);
  };

  // --- the HUD: one panel per climber (height, who drives which limb, balance, coins) ---
  const makeHud = (i: number): Hud => {
    const el = document.createElement("div");
    el.className = "hud climb";
    el.style.setProperty("--c", hex(TEAM_COLORS[i]));
    el.innerHTML = `<b class="name"></b><b class="coins"></b><span class="meter">${RINGS.map((r) => `<i class="tick" style="left:${((r / TOP) * 100).toFixed(1)}%"></i>`).join("")}<i class="rival"></i><i class="me"></i></span><small class="m"></small><span class="chips">${LIMBS.map((l) => `<span data-l="${l}"></span>`).join("")}</span><span class="bal"><i></i></span><small class="tip"></small>`;
    root.append(el);
    const q = (s: string) => el.querySelector<HTMLElement>(s)!;
    const chips = {} as Record<Limb, HTMLElement>;
    for (const l of LIMBS) chips[l] = q(`[data-l="${l}"]`);
    return { el, name: q(".name"), me: q(".me"), rival: q(".rival"), m: q(".m"), chips, bal: q(".bal i"), coins: q(".coins"), tip: q(".tip") };
  };

  // --- the climbers ---
  const tipGeo = new THREE.SphereGeometry(0.11, 14, 10);
  const ghostGeo = new THREE.SphereGeometry(0.17, 14, 10); // a halo round the hand's ball
  const climbs: Climb[] = PALMS.map((_, i) => {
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
    return { i, c, fig, pivots, tips, ghosts, ends, drag: {}, down: new Set<Limb>(), stale: new Set<Limb>(), y: pelvis(c.at), x: 0, look: 0, got: new Set<number>(), slide: 0, reset: 0, hud: makeHud(i) };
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
      cl.fig.root.visible = on;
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
  /** Set the trunk swinging the way it leans (m/s at the crown), the harder the higher the climber. */
  const shove = (cl: Climb, v: number) => {
    const { x, z } = PALMS[cl.i].rest;
    palms[cl.i].kick(x * v * 0.5, z * v * 0.5);
  };
  /** A limb has just grabbed: is there a coin under it? */
  const grab = (cl: Climb, l: Limb) =>
    loot.forEach((p, n) => {
      if (cl.got.has(n) || !takes(cl.c.at[l], p)) return;
      cl.got.add(n);
      sfx.play("ding", { pitch: 1.5 + cl.got.size * 0.05 });
      fx.burst(onTrunk(cl.i, p.x, p.y, 0.2, tmp), tone(0xffd661), { n: 16, speed: 1.8, up: 1.2, life: 0.7 });
      pop(cl, "+1", "#ffd661");
      toOwner(cl, l, { note: "+1 coin!", buzz: 40 });
      place.cheer(cl.i, 0.35);
    });
  const handle = (cl: Climb, evs: Ev[]) => {
    for (const ev of evs) {
      log.push({ i: cl.i, ...ev });
      if (log.length > 400) log.shift();
      const at = ev.l ? cl.ends[ev.l] : cl.fig.root.position;
      if (ev.e === "grip") {
        sfx.play("thud", { pitch: 1.5 + Math.random() * 0.3, vol: 0.5 });
        puff(at, 3);
        palms[cl.i].kick(Math.sin(cl.x / R0) * 0.12, Math.cos(cl.x / R0) * 0.12); // the trunk gives a little with every pull
        toOwner(cl, ev.l!, { flash: ev.l });
        grab(cl, ev.l!);
      } else if (ev.e === "slip") {
        sfx.play("squelch");
        pop(cl, "Licin! Slip!", "#cfe6ff");
        toOwner(cl, ev.l!, { note: "Slipped!", buzz: 60 });
      } else if (ev.e === "sting") {
        sfx.play("bonk", { pitch: 1.4 });
        puff(at, 6, 0xd2462b);
        pop(cl, "Kerengga! Ouch!", "#ff8a6a");
        toOwner(cl, ev.l!, { note: "Stung!", buzz: 150 });
      } else if (ev.e === "fall") {
        sfx.play("fall");
        cl.slide = Math.max(cl.c.busy, 0.6);
        shove(cl, -3); // the weight is gone: it whips back
        cl.drag = {};
        stale(cl);
        pop(cl, "Jatuh! Fall!", "#ff8a6a");
        toAll(cl, { note: "Fall!", buzz: 300 });
      } else if (ev.e === "ring") {
        sfx.play("ding");
        place.cheer(cl.i, 0.8);
        pop(cl, `${ev.h} m!`, "#ffd661");
      } else if (ev.e === "top") {
        sfx.play("fanfare");
        place.cheer(cl.i);
        shove(cl, 3);
        fx.burst(onTrunk(cl.i, cl.x, TOP, 0.3, tmp), tone(0xffd661), { n: 40, speed: 3, up: 2, life: 1.2 });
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
    const now = performance.now() / 1000; // the rules keep when each press came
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
    const score = climbs.map((cl) => cl.got.size + (cl.i === winner ? TOP_POINTS : 0));
    const count = (k: number) => `${k} coin${k === 1 ? "" : "s"}`;
    const m = (t: number) => (hs[t] >= TOP ? "the top" : `${hs[t].toFixed(1)} m`);
    let title: string;
    let win: (t: number) => boolean;
    if (n === 1) {
      title = winner === 0 ? `Top in ${fmt(el)} with ${count(score[0] - TOP_POINTS)}!` : `Out of time at ${hs[0].toFixed(1)} m, ${count(score[0])}`;
      win = () => winner === 0;
    } else if (score[0] === score[1] && Math.abs(hs[0] - hs[1]) <= 0.05) {
      title = `A draw, ${score[0]}–${score[1]} on points!`;
      win = () => true;
    } else {
      const lead = (score[0] - score[1] || hs[0] - hs[1]) > 0 ? 0 : 1; // the same points: the higher climber
      title = score[0] === score[1] ? `${TEAM_NAMES[lead]} wins! ${hs[lead].toFixed(1)} m to ${hs[1 - lead].toFixed(1)} m` : `${TEAM_NAMES[lead]} wins, ${score[lead]}–${score[1 - lead]} on points!`;
      win = (t) => t === lead;
    }
    const part = (id: string) => {
      const ls = roles.limbs.get(id) ?? [];
      return ls.length === 4 ? "all four" : ls.length ? ls.map((l) => NAMES[l].toLowerCase()).join(" + ") : "cheering";
    };
    const res: Result[] = [...roles.team].map(([id, t]) => ({ id, detail: `${n > 1 ? `${TEAM_NAMES[t]} · ` : ""}${part(id)} · ${m(t)} · ${count(climbs[t].got.size)}`, winner: win(t) }));
    res.sort((a, b) => +!!b.winner - +!!a.winner || hs[roles.team.get(b.id)!] - hs[roles.team.get(a.id)!]);
    finish(res, title);
  };

  // --- drawing a climber: body on the trunk, limbs aimed and stretched to their holds ---
  const draw = (cl: Climb, dt: number, t: number) => {
    const c = cl.c;
    const k = (r: number) => 1 - Math.exp(-dt * r);
    const sliding = cl.slide > 0;
    cl.slide = Math.max(0, cl.slide - dt);
    cl.y += (pelvis(c.at) - cl.y) * k(sliding ? 2.4 : 7);
    cl.x += (mid(c.at) - cl.x) * k(7);
    palms[cl.i].update(dt, t, cl.y + 0.4, cl.x);
    const wob = c.busy > 0 ? 0 : 1 - c.bal; // a climber running out of balance wobbles
    const fig = cl.fig;
    // it hangs off the trunk on its own side, tilted as the trunk is there
    const hips = cl.y - SINK;
    palms[cl.i].turn(hips, fig.root.quaternion).multiply(quat.setFromAxisAngle(UP, cl.x / R0 + Math.PI));
    onTrunk(cl.i, cl.x + Math.sin(t * 9) * 0.05 * wob, hips, 0.27, fig.root.position).sub(tmp.set(0, HIP * S, 0).applyQuaternion(fig.root.quaternion));
    fig.body.rotation.z = Math.sin(t * 9) * 0.22 * wob + (sliding ? Math.sin(t * 22) * 0.08 : 0);
    fig.root.updateMatrixWorld(true);
    if (sliding && Math.random() < 0.6) puff(cl.ends.lh, 1), puff(cl.ends.rh, 1);
    for (const l of LIMBS) {
      const free = c.free[l] !== undefined;
      let goal: Pt = c.at[l];
      if (free) goal = target(c, l, cl.drag[l] ?? { x: 0, y: 0 });
      onTrunk(cl.i, goal.x, goal.y, 0.09, tmp);
      cl.ends[l].lerp(tmp, k(sliding ? 2.4 : free ? 22 : 14));
      const gh = cl.ghosts[l]; // where it would grab: green on bark or a notch, red where it would slip or sting
      gh.visible = free && !over;
      if (gh.visible) gh.position.copy(tmp), gh.material.color.set(surface(l, goal.x, goal.y) === "grip" ? 0x5fd6a4 : 0xff5a4a);
      const piv = cl.pivots[l];
      bend(piv, piv.parent!.worldToLocal(v3.copy(cl.ends[l])).sub(piv.position), isHand(l));
      cl.tips[l].position.copy(cl.ends[l]);
      cl.tips[l].material.emissive.setHex(c.stun[l] > 0 && Math.sin(t * 20) > 0 ? 0x8a1e10 : 0); // stung: it throbs red
    }
  };
  const camY = [1.6, 1.6];
  const camX = [0, 0];
  let intro = finish ? 1 : 0;
  const aim = (cl: Climb, dt: number) => {
    const cam = views[cl.i];
    if (!cam) return;
    camY[cl.i] += (Math.max(1.6, cl.y + 1) - camY[cl.i]) * (1 - Math.exp(-dt * 2.5));
    camX[cl.i] += (cl.x / R0 - camX[cl.i]) * (1 - Math.exp(-dt * 3));
    if (turning !== cl.i) cl.look *= Math.exp(-dt * 1.2); // let go of the mouse and it comes back behind the climber
    const y = camY[cl.i];
    const a = camX[cl.i] + cl.look + 0.33; // a three-quarter view from the climber's side, the next holds in sight
    const high = clamp(y / TOP, 0, 1);
    const wide = intro * intro * (3 - 2 * intro); // a round opens on the whole palm, then comes in to its climber
    const far = 6.8 + 3 * high + 11 * wide; // further off up high, to see the trunk bend and the kampong below
    onTrunk(cl.i, 0, y + 4.4 * wide, -rad(y + 4.4 * wide), tmp); // the middle of the trunk, wherever it has gone
    cam.position.set(tmp.x + Math.sin(a) * far, tmp.y + 0.35 + 0.9 * high + 1.5 * wide, tmp.z + Math.cos(a) * far);
    cam.lookAt(tmp);
  };
  // drag the big screen with a mouse (or a finger) to look round the tree
  let turning = -1;
  const canvas = st.renderer.domElement;
  canvas.style.touchAction = "none";
  canvas.addEventListener("pointerdown", (e) => {
    const r = canvas.getBoundingClientRect();
    turning = Math.min(views.length - 1, Math.floor(((e.clientX - r.left) / r.width) * views.length));
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (turning >= 0) climbs[turning].look -= (e.movementX / canvas.clientWidth) * views.length * Math.PI * 1.5;
  });
  for (const ev of ["pointerup", "pointercancel", "lostpointercapture"] as const) canvas.addEventListener(ev, () => (turning = -1));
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
      ch.classList.toggle("on", c.free[l] !== undefined);
      ch.classList.toggle("stung", c.stun[l] > 0);
    }
    h.bal.style.width = `${Math.round(clamp(c.bal, 0, 1) * 100)}%`;
    h.bal.style.background = c.bal > 0.5 ? "var(--good)" : c.bal > 0.25 ? "var(--accent)" : "var(--coral)";
    txt(h.coins, `${cl.got.size}`);
    const zinc = Math.min(c.at.lf.y, c.at.rf.y) <= BAND.y0 + 0.01 && Math.max(c.at.lf.y, c.at.rf.y) > BAND.y0 - 0.5;
    const near = (rs: typeof ANTS) => rs.some((a) => top > a.y0 - 0.7 && top < a.y1);
    const tip = zinc ? "Zinc! Step right over it" : mossy(mid(c.at), top + 0.1) ? "Moss! Use a notch, or go round" : near(ANTS) ? "Ants! Weave, or go round" : top < 2.2 && !finish ? "Drag sideways: go round" : top < 3 ? "Grab the coins!" : "";
    txt(h.tip, tip);
    h.tip.style.display = tip ? "" : "none";
  };

  // --- the frame ---
  let smoke = 0;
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
    climbs.forEach((cl, i) => (onTrunk(i, cl.x + 0.12, cl.y + 1.3, 2.4, torches[i].position), (torches[i].intensity = i < roles.climbers ? st.dark() * 11 : 0)));
    place.update(dt, t, st.dark());
    intro = Math.max(0, intro - Math.min(dt, 0.1) / 2.4);
    if ((smoke -= dt) < 0) {
      smoke = 0.22;
      const g = place.grills[Math.floor(Math.random() * place.grills.length)];
      haze.burst(v3.set(...g), new THREE.Color(0.75, 0.73, 0.7), { n: 1, speed: 0.15, up: 0.9, life: 2.4 });
    }
    for (const cl of climbs) {
      if (cl.i >= roles.climbers) {
        palms[cl.i].update(dt, t, 0, 0); // nobody on it: only the wind
        continue;
      }
      if (!over) handle(cl, step(cl.c, dt));
      if (cl.reset > 0 && (cl.reset -= dt) <= 0) Object.assign(cl, { c: climber(0), drag: {}, stale: new Set(cl.down), slide: 1.4, got: new Set<number>() }); // lobby: down for another go
      draw(cl, dt, t);
      aim(cl, dt);
      drawHud(cl);
      if (views[cl.i]) seeThrough([cl.hud.el, views.length > 1 ? null : clock], views[cl.i], [cl.fig.root.position], 2.3, cl.i, views.length);
    }
    crawl(t);
    shine(t);
    for (const id of roles.team.keys()) {
      const p = room.players.get(id);
      if (p && now - (told.get(id) ?? 0) > 3000) tell(p); // again and again: a reloaded phone gets its limbs back
    }
    dust.update(dt);
    fx.update(dt);
    haze.update(dt);
  });

  if (import.meta.env.DEV) {
    // test hooks (dev server and Storybook only): the stories drive and check the climb with these
    const copy = (at: Pose): Pose => JSON.parse(JSON.stringify(at));
    (window as unknown as { __lcg?: object }).__lcg = {
      climbers: () =>
        climbs.slice(0, roles.climbers).map((cl) => ({
          at: copy(cl.c.at), free: LIMBS.filter((l) => cl.c.free[l] !== undefined), bal: cl.c.bal, busy: cl.c.busy,
          coins: cl.got.size, stun: { ...cl.c.stun }, height: height(cl.c.at), pelvis: pelvis(cl.c.at),
        })),
      roles: () => ({ climbers: roles.climbers, team: Object.fromEntries(roles.team), limbs: Object.fromEntries(roles.limbs) }),
      views: () => views.length,
      place: (i: number, ring: number) => {
        Object.assign(climbs[i], { c: climber(ring), drag: {}, stale: new Set(climbs[i].down), slide: 0, y: pelvis(climber(ring).at), x: 0 });
      },
      pose: (i: number, at: Pose) => {
        const cl = climbs[i];
        Object.assign(cl.c, { at: copy(at), free: {}, busy: 0, bal: 1, stun: climber().stun });
        cl.y = pelvis(at);
        cl.x = mid(at);
      },
      /** Where the round's coins hang, in trunk space. */
      coins: () => loot.map((p) => ({ ...p })),
      warp: (sec: number) => (t0 -= sec * 1000),
      left: () => Math.max(0, ROUND - (performance.now() - t0) / 1000),
      events: () => log.map((e) => ({ ...e })),
      calls: () => calls,
      sfx: () => [...sfx.log],
      /** Where climber i is: round the trunk (radians, as drawn), the camera's angle, and how far the crown stands off the foot, m. */
      round: (i: number) => ({ side: mid(climbs[i].c.at) / R0, cam: camX[i] + climbs[i].look, over: palms[i].over() }),
    };
  }

  return () => {
    dust.dispose();
    fx.dispose();
    haze.dispose();
    st.dispose();
    clock.remove();
    for (const cl of climbs) cl.hud.el.remove();
    root.querySelectorAll(".pop").forEach((e) => e.remove());
    delete (window as unknown as { __lcg?: object }).__lcg;
  };
}
