import * as THREE from "three";
import type { Feedback, InputState } from "../controls";
import { tone } from "../kit";
import { buddy, gait, type Buddy } from "../kit/buddy";
import { seeThrough } from "../kit/hud";
import { Particles } from "../kit/particles";
import { sfx } from "../kit/sfx";
import { roundHour, stage } from "../kit/stage";
import { card, tag, type Card, type Tag } from "../kit/tag";
import type { Player, Room } from "../net";
import { TEAM_COLORS, TEAM_NAMES, hat, lamps } from "./ayam-art";
import { rng } from "./ayam-map";
import type { Cleanup, Finish, Options, Result } from "./index";
import { LAYER_COLORS, kite, mast, spool, twine, wisps } from "./kikik-art";
import { CAM, CATCH, HAND, LAYERS, MAX, MIN, RELAUNCH, ROUND, SAFE, WALK, flier, spot, step, think, thinnest, windAt, world, type Ev, type Flier } from "./kikik-map";
import { kampong } from "./panjat-art";

const TALL = 1.25; // people a little over life size: the camera has to hold the sky too
const KITE = 3.2; // m across: seen from 45 m
const SINKING = 0.25; // a kite this far down gets a warning
const THIN = 0.35; // a string this worn gets a warning
const INK = "#2e2530";

const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
const count = (n: number) => `${n} ${n === 1 ? "cut" : "cuts"}`;

/** A flier as drawn: the figure, the kite, the string, and what its phone was last told. */
interface View {
  f: Flier;
  who?: Player; // none: the village kid who flies against a lone player
  color: string; // the player's
  side: string; // of kite and string: the player's, or the team's
  fig: Buddy;
  kite: ReturnType<typeof kite>;
  string: ReturnType<typeof twine>;
  pin: Tag;
  pinT: number;
  ph: number;
  walk: number;
  arm: number;
  bank: number;
  lastX: number;
  warned: boolean;
  noteAt: number;
  sinking: boolean; // its phone has been told
  /** After a cut the kite drifts off (after a landing it lies there) and the string drops. */
  loose?: { v: THREE.Vector3; t: number; spin: number; line: THREE.Vector3[]; from: number };
}

/**
 * The kite field. With no `finish` it is the lobby: everyone flies and cuts, nothing counts. With `finish` it is a round of
 * `ROUND` s; `opts.mode` "teams" splits the fliers Biru / Kuning by join order, and team-mates' strings pass each other.
 * Rules and physics: `kikik-map.ts`. One camera for all, low behind the fliers: the wind always blows away from it.
 */
export function field(root: HTMLElement, room: Room, finish: Finish | undefined, opts: Options): Cleanup {
  const st = stage(root);
  const { scene, camera } = st;
  const teams = opts.mode === "teams";
  const fx = new Particles(scene, { size: 0.3 });
  const dust = new Particles(scene, { glow: false, size: 0.2, gravity: 1, drag: 1.5 });
  sfx.log.length = 0;
  let over = false;
  const w = world();
  const v3 = new THREE.Vector3();

  const place = kampong(scene, "field");
  st.shadowReach(27);
  st.ground.position.y = -0.12;
  st.ground.scale.setScalar(2);
  (st.ground.material as THREE.MeshStandardMaterial).color.set(0x64853c);
  const fill = new THREE.HemisphereLight(0xa8c4ff, 0x6a5a48, 0);
  scene.add(fill);
  const MASTS = [-21, 21];
  const flags = MASTS.map((x) => mast(scene, x, -11));
  const drift = wisps(scene, rng(11));
  // beside each flag: which way its layer blows (up = away from us) and how hard
  const signs = MASTS.map((x) =>
    LAYERS.map((l) => {
      const s = card(224, 128, 2.5);
      s.sprite.position.set(x + Math.sign(x) * 3.6, l.flag, -11);
      scene.add(s.sprite);
      return s;
    }),
  );
  const drawSigns = () => {
    for (const col of signs) col.forEach((s, i) => {
      const a = Math.round((w.wind[i].a * 180) / Math.PI / 5) * 5;
      const v = Math.round(w.wind[i].v);
      s.draw(`${a},${v}`, (g) => {
        g.beginPath();
        g.roundRect(6, 6, 212, 116, 34);
        g.fillStyle = hex(LAYER_COLORS[i]);
        g.fill();
        g.lineWidth = 8;
        g.strokeStyle = INK;
        g.stroke();
        g.save();
        g.translate(66, 64);
        g.rotate((a * Math.PI) / 180);
        g.beginPath();
        for (const [x, y] of [[0, -44], [30, -6], [11, -6], [11, 42], [-11, 42], [-11, -6], [-30, -6]]) g.lineTo(x, y);
        g.fillStyle = INK;
        g.fill();
        g.restore();
        g.fillStyle = INK;
        g.font = "900 84px system-ui, sans-serif";
        g.fillText(String(v), 158, 70, 90);
      });
    });
  };

  // --- the camera: fixed; on a narrow screen it stands further back until the whole field fits ---
  const fit = () => {
    const back = Math.max(1, 1.55 / (camera.aspect || 1));
    camera.fov = CAM.fov;
    camera.position.set(0, CAM.y, CAM.z * back);
    camera.rotation.set(CAM.pitch / Math.sqrt(back), 0, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    w.eye = { x: 0, y: CAM.y, z: CAM.z * back };
  };
  const observer = new ResizeObserver(fit);
  observer.observe(root);
  fit();

  const pop = (at: { x: number; y: number; z: number }, text: string, color: string) => {
    v3.set(at.x, at.y, at.z).project(camera);
    const el = document.createElement("b");
    el.className = "pop";
    el.textContent = text;
    el.style.cssText = `left:${(v3.x * 0.5 + 0.5) * root.clientWidth}px;top:${(-v3.y * 0.5 + 0.5) * root.clientHeight}px;color:${color}`;
    el.addEventListener("animationend", () => el.remove());
    root.append(el);
  };

  // --- fliers ---
  const views: View[] = [];
  const byId = new Map<string, View>();
  const tell = (v: View, f: Feedback) => void (v.who && room.send(v.who, f));
  const nameOf = (v: View) => v.who?.name ?? "Village kid";
  const add = (id: string, color: string, team: number, at: { x: number; z: number }, who?: Player) => {
    const side = team >= 0 ? hex(TEAM_COLORS[team]) : color;
    const f = flier(id, team, at.x, at.z, w);
    if (finish) f.safe = SAFE + 1;
    const fig = buddy({ shirt: color, shorts: 0x4a4650, ...(team >= 0 ? { hat: true } : { cap: color }) });
    if (team >= 0) fig.chest.add(hat(team));
    fig.root.scale.setScalar(TALL);
    const reel = spool(tone(side));
    reel.position.set(0, -0.36, 0.03);
    fig.foreL.add(reel);
    const k = kite(tone(side), tone(color), KITE);
    const string = twine(scene, tone(side));
    const pin = tag(1.2);
    scene.add(fig.root, k.root, pin.sprite);
    const v: View = { f, who, color, side, fig, kite: k, string, pin, pinT: 6, ph: views.length * 1.7, walk: 0, arm: 0, bank: 0, lastX: f.kite.x, warned: false, noteAt: -9, sinking: false };
    w.fliers.push(f);
    views.push(v);
    byId.set(id, v);
    tell(v, { tint: side });
    return v;
  };
  const remove = (v: View) => {
    v.fig.root.removeFromParent();
    v.kite.root.removeFromParent();
    v.kite.dispose();
    v.string.dispose();
    v.pin.sprite.removeFromParent();
    views.splice(views.indexOf(v), 1);
    w.fliers.splice(w.fliers.indexOf(v.f), 1);
    byId.delete(v.f.id);
    for (const [key, c] of w.touches) if (c.a === v.f || c.b === v.f) w.touches.delete(key);
  };
  let kid: View | undefined;
  const seats = [...room.players.values()].filter((p) => !finish || p.inRound).length;
  const join = (p: Player) => {
    if (byId.has(p.id) || (finish && !p.inRound)) return;
    if (kid) remove(kid), (kid = undefined);
    const n = views.length;
    add(p.id, p.color, teams ? n % 2 : -1, spot(n, Math.max(seats, n + 1)), p);
    if (n === 0) kid = add("kid", "#f4eee0", teams ? 1 : -1, { x: 5, z: 0 }); // alone: someone to fly against
  };
  for (const p of room.players.values()) join(p);
  room.onJoin = join;
  room.onInput = (p, d) => {
    const f = byId.get(p.id)?.f;
    if (!f) return;
    const s = d as InputState | null;
    f.pull = s?.pull === true;
    f.give = s?.give === true;
    const m = (typeof s?.move === "object" && s.move ? s.move : { x: 0, y: 0 }) as { x?: number; y?: number };
    const ok = Number.isFinite(m.x) && Number.isFinite(m.y);
    const [x, y] = ok ? [Number(m.x), Number(m.y)] : [0, 0];
    const k = 1 / Math.max(1, Math.hypot(x, y)); // untrusted: clamp to unit length
    f.ix = x * k;
    f.iz = y * k;
  };

  // --- what happens ---
  const onEv = (e: Ev, t: number) => {
    if (e.type === "touch") {
      for (const f of [e.touch.a, e.touch.b]) {
        const v = byId.get(f.id)!;
        if (t - v.noteAt < 4) continue;
        v.noteAt = t;
        tell(v, { note: "Touching! Keep moving it", buzz: 60 });
      }
    } else if (e.type === "launch") {
      const v = byId.get(e.who.id)!;
      Object.assign(v, { loose: undefined, warned: false, sinking: false, pinT: 3, lastX: e.who.x });
      sfx.play("whoosh");
      tell(v, { note: "Up again!" });
    } else if (e.type === "land") {
      const v = byId.get(e.who.id)!;
      v.loose = { v: new THREE.Vector3(0, -1, 0), t: 0, spin: 0, line: e.who.line.map((p) => new THREE.Vector3(p.x, p.y, p.z)), from: 0 };
      sfx.play("thud");
      dust.burst(v3.set(e.who.kite.x, e.who.kite.y, e.who.kite.z), 0xd8c8a0, { n: 16, speed: 2, up: 1.5, life: 0.9 });
      pop(e.who.kite, "Jatuh!", v.side);
      tell(v, { note: `Kite down! Up in ${RELAUNCH} s`, buzz: 200 });
    } else {
      const [v, by] = [byId.get(e.who.id)!, byId.get(e.by.id)!];
      const { a, v: speed } = windAt(w.wind, e.who.kite.y);
      v.loose = { v: new THREE.Vector3(Math.sin(a) * speed, 1, -Math.cos(a) * speed), t: 0, spin: 1, line: e.who.line.map((p) => new THREE.Vector3(p.x, p.y, p.z)), from: e.d / e.who.len };
      sfx.play("snap");
      sfx.play("fall", { vol: 0.7 });
      fx.burst(v3.set(e.at.x, e.at.y, e.at.z), tone(v.side), { n: 40, speed: 5, up: 3, life: 0.9 });
      fx.burst(v3, 0xffd070, { n: 20, speed: 3, up: 2, life: 0.6 });
      pop(e.at, "Putus!", v.side);
      pop({ x: e.by.x, y: 4, z: e.by.z }, "+1", by.side);
      for (const i of [0, 1]) place.cheer(i, i === +(e.by.x > 0) ? 1 : 0.5);
      tell(v, { note: `Cut! New string in ${RELAUNCH} s`, buzz: 300 });
      tell(by, { note: `You cut ${nameOf(v)}!`, buzz: 80 });
    }
  };

  // where strings rub: a dial, each half the string it belongs to, as full as that string is thick there
  const dials = new Map<string, Card>();
  const spare: Card[] = [];
  let scrape = 0;
  // where one string passes over another: a thin open ring, smaller and clearer the nearer they are to touching
  const rings: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>[] = [];
  const ringGeo = new THREE.RingGeometry(0.86, 1, 28);
  const drawMisses = () => {
    w.misses.forEach((m, i) => {
      const o = (rings[i] ??= new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false })));
      if (!o.parent) (o.renderOrder = 9), scene.add(o);
      const far = Math.min(1, (Math.abs(m.gap) - CATCH) / 5);
      o.position.set(m.at.x, m.at.y, m.at.z);
      o.quaternion.copy(camera.quaternion);
      o.scale.setScalar(0.7 + far * 1.1);
      o.material.opacity = 0.75 * (1 - far);
    });
    rings.forEach((o, i) => (o.visible = i < w.misses.length));
  };
  const drawTouches = (dt: number) => {
    for (const [key, s] of dials) if (!w.touches.has(key)) dials.delete(key), (s.sprite.visible = false), spare.push(s);
    let loud = 0;
    for (const [key, c] of w.touches) {
      let s = dials.get(key);
      if (!s) {
        s = spare.pop() ?? card(128, 128, 2);
        scene.add(s.sprite);
        dials.set(key, s);
      }
      s.sprite.visible = c.t > 0.15; // strings that only brush past need no dial
      s.sprite.position.set(c.at.x, c.at.y, c.at.z);
      const [ta, tb] = [c.a.thick[Math.floor(c.da)], c.b.thick[Math.floor(c.db)]].map((q) => Math.round(Math.max(0, q) * 16) / 16);
      // the half on the side its owner stands on
      const flip = c.a.x > c.b.x;
      const [l, r] = [[ta, byId.get(c.a.id)!.side], [tb, byId.get(c.b.id)!.side]].sort(() => (flip ? -1 : 1)) as [number, string][];
      s.draw(`${l}${r}`, (g) => {
        g.lineCap = "butt";
        const arc = (from: number, to: number, ccw: boolean, color: string, wide: number) => {
          g.beginPath();
          g.arc(64, 64, 42, from, to, ccw);
          g.lineWidth = wide;
          g.strokeStyle = color;
          g.stroke();
        };
        arc(0, 6.3, false, INK, 30);
        const B = Math.PI / 2;
        arc(B + 0.1, B + 0.1 + (Math.PI - 0.2) * l[0], false, l[1], 18);
        arc(B - 0.1, B - 0.1 - (Math.PI - 0.2) * r[0], true, r[1], 18);
      });
      const run = c.ra + c.rb;
      loud = Math.max(loud, run);
      if (Math.random() < dt * (6 + run * 9)) fx.burst(v3.set(c.at.x, c.at.y, c.at.z), Math.random() < 0.5 ? 0xffd070 : 0xff8a3a, { n: 3, speed: 1.5 + run * 0.4, up: 1.5, life: 0.4 });
    }
    if (w.touches.size && (scrape -= dt) < 0) (scrape = 0.24 - Math.min(0.12, loud * 0.02)), sfx.play("scrape", { pitch: 0.8 + loud * 0.07, vol: 0.4 + Math.min(0.6, loud * 0.1) });
  };

  const UP = new THREE.Vector3(0, 0, 1);
  const q = new THREE.Quaternion();
  const draw = (v: View, dt: number, t: number) => {
    const { f, fig } = v;
    const ease = (r: number) => 1 - Math.exp(-dt * r);
    // the flier: faces the kite, walks any way, hands on the string
    const speed = Math.hypot(f.vx, f.vz);
    fig.root.position.set(f.x, 0, f.z);
    const yaw = f.up ? Math.atan2(f.kite.x - f.x, f.kite.z - f.z) : Math.PI;
    const turn = Math.atan2(Math.sin(yaw - fig.root.rotation.y), Math.cos(yaw - fig.root.rotation.y));
    fig.root.rotation.y += turn * ease(6);
    const k = Math.min(1, speed / WALK);
    v.walk += (speed * dt * 3.4) / TALL;
    const fwd = f.vx * Math.sin(yaw) + f.vz * Math.cos(yaw) < -0.5 ? -1 : 1; // walking backwards
    const sw = Math.sin(v.walk * fwd) * 0.6 * k;
    const j = gait(v.walk * fwd, k * 0.7);
    fig.legL.rotation.x = sw;
    fig.legR.rotation.x = -sw;
    fig.shinL.rotation.x = j.kneeL;
    fig.shinR.rotation.x = j.kneeR;
    fig.body.position.y = Math.abs(Math.cos(v.walk)) * 0.04 * k;
    v.arm += dt * (f.pull ? 13 : f.give ? 17 : 0);
    const haul = f.up && f.pull ? Math.sin(v.arm) * 0.45 : f.up && f.give ? Math.sin(v.arm) * 0.12 : 0;
    const lift = f.up ? -2.15 : -0.5;
    fig.armR.rotation.x += (lift + haul - fig.armR.rotation.x) * ease(14);
    fig.armL.rotation.x += ((f.up ? -1.5 : -0.3) - haul - fig.armL.rotation.x) * ease(14);
    fig.foreR.rotation.x = -0.55 - haul * 0.6;
    fig.foreL.rotation.x = -0.9 + haul * 0.6;
    fig.chest.rotation.x += ((f.up ? (f.pull ? -0.26 : -0.13) : 0.18) - fig.chest.rotation.x) * ease(6); // leans back into a pull, droops after a cut
    // the kite
    const o = v.kite.root;
    v.kite.glow(st.dark());
    const { a, v: gustV } = windAt(w.wind, f.kite.y);
    v.kite.wave(t, v.ph, 0.6 + gustV * 0.07);
    if (f.up) {
      const vx = dt > 0 ? (f.kite.x - v.lastX) / dt : 0;
      v.lastX = f.kite.x;
      v.bank += (Math.max(-0.7, Math.min(0.7, -vx * 0.09)) - v.bank) * ease(4);
      o.visible = true;
      o.position.set(f.kite.x, f.kite.y, f.kite.z);
      v3.set(f.x - f.kite.x, (HAND - f.kite.y) * 0.45, f.z - f.kite.z).normalize(); // its face to the flier, leaning back on the wind
      o.quaternion.setFromUnitVectors(UP, v3).multiply(q.setFromAxisAngle(UP, v.bank - a * 0.25 + Math.sin(t * 2.1 + v.ph) * (0.05 + 0.35 * f.slack)));
      o.scale.setScalar(KITE * Math.min(1, 0.35 + f.len / 14));
      const blink = f.safe > 0 && (finish || f.len < 16) && Math.sin(t * 16) < 0;
      v.string.show(true, f.safe > 0 ? (blink ? 0.25 : 0.6) : 1);
      v.string.over(f.z);
      v.string.lay(f, camera, t, st.dark());
      if (f.sink > SINKING && !v.sinking) (v.sinking = true), tell(v, { note: "Sinking! Walk or let out", buzz: 100 });
      else if (f.sink === 0) v.sinking = false;
      const thin = thinnest(f);
      if (thin < THIN && !v.warned) (v.warned = true), tell(v, { note: "String nearly through!", buzz: 150 });
    } else if (v.loose) {
      const l = v.loose;
      l.t += dt;
      if (l.spin) l.v.y += (-2.4 - l.v.y) * ease(0.7);
      o.position.addScaledVector(l.v, dt);
      o.rotateZ(l.spin * dt * (2.5 + Math.sin(t * 3) * 2));
      o.rotateX(l.spin * dt * 1.1);
      o.visible = l.t < RELAUNCH - 0.2 && o.position.y > 0.5;
      o.scale.setScalar(KITE * Math.min(1, (RELAUNCH - l.t) / 1.5));
      // the string that stayed in the hand drops on the grass
      const at = l.from * (l.line.length - 1);
      const first = Math.min(l.line.length - 1, Math.ceil(at));
      l.line.forEach((p, i) => {
        if (i < first) p.copy(l.line[first]);
        else if (i < l.line.length - 1) p.y = Math.max(0.06, p.y - dt * (3 + l.t * 14) * (1 - (i / l.line.length) * 0.6));
      });
      v.string.show(l.t < 1.6, 1 - l.t / 1.6);
      if (l.t < 1.6) v.string.lay({ line: l.line, len: f.len, thick: f.thick }, camera, t, st.dark());
    }
    // whose is it: a name at the start, after a cut, and in the lobby
    v.pinT = Math.max(0, v.pinT - dt);
    v.pin.sprite.visible = !finish || v.pinT > 0 || !f.up || f.sink > SINKING;
    v.pin.sprite.position.set(f.x, 3.2, f.z);
    v.pin.set(f.up ? (f.sink > SINKING ? `▼ ${nameOf(v)}` : nameOf(v)) : `${nameOf(v)} ${Math.ceil(f.t)}`, v.color);
  };

  // --- HUD and clock ---
  const hud = document.createElement("div");
  hud.className = "hud kites"; // a strip along the bottom, under the fliers' feet
  const clock = document.createElement("div");
  clock.className = "clock";
  clock.innerHTML = "<b>3:00</b>";
  const clockText = clock.querySelector("b")!;
  const teamCuts = (n: number) => views.reduce((s, v) => s + (v.f.team === n ? v.f.cuts : 0), 0);
  const rows = new Map<string, { el: HTMLElement; name: HTMLElement; val: HTMLElement; bar: HTMLElement }>();
  const row = (key: string, color: string, cls = "") => {
    let r = rows.get(key);
    if (!r) {
      const el = document.createElement("div");
      el.className = cls;
      el.innerHTML = "<i></i><span></span><b></b><u><s></s></u>";
      el.querySelector("i")!.style.background = color;
      r = { el, name: el.querySelector("span")!, val: el.querySelector("b")!, bar: el.querySelector("s")! };
      rows.set(key, r);
      hud.append(el);
    }
    return r;
  };
  const text = (el: HTMLElement, s: string) => el.textContent !== s && (el.textContent = s); // names are untrusted: text only
  const drawHud = () => {
    if (teams) TEAM_NAMES.forEach((n, i) => {
      const r = row(`team${i}`, hex(TEAM_COLORS[i]), "team");
      text(r.name, n), text(r.val, String(teamCuts(i)));
    });
    for (const v of views) {
      const r = row(v.f.id, v.color);
      text(r.name, nameOf(v)), text(r.val, String(v.f.cuts));
      const thin = thinnest(v.f);
      r.el.classList.toggle("down", !v.f.up);
      r.bar.style.width = v.f.up ? `${((v.f.len / MAX) * 100).toFixed(0)}%` : "0"; // how much of the spool is out, in the colour of its worst spot
      r.bar.style.background = thin > 0.7 ? "var(--good)" : thin > THIN ? "var(--accent)" : "var(--coral)";
    }
  };
  let t0 = performance.now();
  if (finish) {
    root.append(hud);
    document.querySelector(".topbar .slot")?.prepend(clock);
  }
  const end = () => {
    over = true;
    sfx.play("fanfare");
    const score = (v: View) => (teams ? teamCuts(v.f.team) : v.f.cuts);
    const best = Math.max(0, ...views.map(score));
    const res: (Result & { n: number })[] = [...views]
      .sort((a, b) => score(b) - score(a) || b.f.cuts - a.f.cuts || a.f.lost - b.f.lost)
      .flatMap((v) => (v.who ? [{ id: v.who.id, detail: `${teams ? `${TEAM_NAMES[v.f.team]} · ` : ""}${count(v.f.cuts)} · lost ${v.f.lost}`, winner: best > 0 && score(v) === best, n: v.f.cuts }] : []));
    const [b, k] = [teamCuts(0), teamCuts(1)];
    const title = best === 0 ? "Nobody was cut!" : teams ? (b === k ? "A draw!" : `Team ${TEAM_NAMES[b > k ? 0 : 1]} wins!`) : kid && kid.f.cuts === best && !res.some((r) => r.winner) ? "The village kid wins!" : undefined;
    finish!(res.map(({ n: _, ...r }) => r), title);
  };

  // --- the frame ---
  let secs = -1;
  let calls = 0;
  st.renderer.info.autoReset = false;
  st.onFrame((dt, t) => {
    calls = st.renderer.info.render.calls;
    st.renderer.info.reset();
    const el = (performance.now() - t0) / 1000;
    if (finish && !over) {
      const left = Math.max(0, Math.ceil(ROUND - el));
      if (left !== secs) {
        secs = left;
        clockText.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
        clock.classList.toggle("low", left <= 10);
        if (left <= 10 && left > 0) sfx.play("tick", { pitch: left <= 3 ? 1.5 : 1 });
      }
      if (el >= ROUND) end();
    }
    if (kid && !frozen) think(kid.f, views[0].f, w);
    if (!over) for (const e of step(w, dt)) onEv(e, t);
    st.hour(finish ? roundHour(Math.min(1, el / ROUND), 9) : 10);
    const dusk = st.dark();
    lamps(dusk);
    fill.intensity = dusk * 1.1;
    place.update(dt, t, dusk);
    flags.forEach((f) => f(t, w.wind));
    drift(dt, w.wind, dusk);
    drawSigns();
    for (const v of views) draw(v, dt, t);
    drawTouches(over ? 0 : dt);
    drawMisses();
    if (finish) drawHud(), seeThrough([hud, clock], camera, views.map((v) => v.fig.root.position), 2.2);
    fx.update(dt);
    dust.update(dt);
  });

  let frozen = false; // tests: the village kid keeps its hands still
  if (import.meta.env.DEV) {
    const of = (id: string) => byId.get(id)!.f;
    (window as unknown as { __lcg?: object }).__lcg = {
      ids: () => views.map((v) => v.f.id),
      flier: (id: string) => ({ ...of(id), kite: { ...of(id).kite }, thick: [...of(id).thick], line: undefined, thin: thinnest(of(id)) }),
      place: (id: string, x: number, z: number) => void Object.assign(of(id), { x, z, vx: 0, vz: 0 }),
      len: (id: string, m: number) => void Object.assign(of(id), { len: Math.max(MIN, Math.min(MAX, m)), rise: false }),
      safe: (id: string, s: number) => void (of(id).safe = s),
      thin: (id: string, k: number) => void of(id).thick.fill(k),
      /** Hold the wind: one [angle, m/s] per layer; null lets it go again. */
      wind: (to: [number, number][] | null) => {
        w.still = !!to;
        to?.forEach(([a, v], i) => Object.assign(w.wind[i], { a, v, ta: a, tv: v }));
      },
      freeze: (on: boolean) => {
        frozen = on;
        if (kid) Object.assign(kid.f, { ix: 0, iz: 0, pull: false, give: false });
      },
      touches: () => [...w.touches.values()].map((c) => ({ a: c.a.id, b: c.b.id, da: c.da, db: c.db, ra: c.ra, rb: c.rb, at: { ...c.at } })),
      sink: (id: string, k: number) => void (of(id).sink = k),
      misses: () => w.misses.map((m) => ({ a: m.a.id, b: m.b.id, gap: m.gap })),
      warp: (s: number) => void (t0 -= s * 1000),
      calls: () => calls,
      sfx: () => [...sfx.log],
      /** Everything that matters on the screen, -1..1: hands and kites. */
      seen: () => views.flatMap((v) => [{ x: v.f.x, y: 0, z: v.f.z }, v.f.kite].map((p) => v3.set(p.x, p.y, p.z).project(camera).toArray())),
    };
  }
  return () => {
    observer.disconnect();
    for (const v of [...views]) remove(v);
    for (const s of [...dials.values(), ...spare, ...signs.flat()]) s.dispose();
    for (const o of rings) o.material.dispose();
    fx.dispose();
    dust.dispose();
    st.dispose();
    hud.remove();
    clock.remove();
    root.querySelectorAll(".pop").forEach((e) => e.remove());
    delete (window as unknown as { __lcg?: object }).__lcg;
  };
}
