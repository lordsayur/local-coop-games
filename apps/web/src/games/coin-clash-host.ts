import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { InputState } from "../controls";
import { loadKit, clay, tone, type KitName } from "../kit";
import { buddy, gait, type Buddy } from "../kit/buddy";
import { seeThrough } from "../kit/hud";
import { Particles } from "../kit/particles";
import { roundHour, stage } from "../kit/stage";
import type { Player, Room } from "../net";
import { sfx } from "../kit/sfx";
import {
  AIR, BLOCKS, CLOSED, COOL, CROWN_C, GRAVITY, GRIP, HALF_D, HALF_W, HEAD, HOMES, JUMP, PLATES, RADIUS, RESPAWN, SPEED, SPOTS, STEP, TIER, WADE, WATER, WATER_JUMP, WET,
  HAMMER, PISTON, SWEEP, ballSlip, floorAt, gapTo, hammerAt, hammerHit, hides, piece, pistonAt, punchHit, sweepAngle, sweepHit, walls, type Block, type Knock,
} from "./coin-clash-map";
import type { Cleanup, Finish, Options } from "./index";

// a lantern on each side's three low decks (made now, not when the kit loads: adding lights later rebuilds every shader)
const LANTERNS = [[-13.8, 10.2], [-7.4, 2.2], [-11.8, -5.3], [13.8, 10.2], [7.4, 2.2], [11.8, -5.3]];
const ROUND = 120; // day, then night from 60% on (roundHour)
const TILT = 0.7;
const PUSH = 22; // knock speed a push gives; decays at DECAY: about 3.7 m, off any tower
const DECAY = 6;
const LUNGE = 7; // a push that hits nobody throws you forward about 1.2 m...
const RECOIL = 5; // ...one that lands knocks you back about 0.8 m: either can cost you your footing
const REACH = 1.8;
const CONE = 0.55; // cosine of the half angle in front that a push covers
const COOLDOWN = 0.8;
const PUNCH = 0.25;
const DAZE_FALL = 2.4; // a drop this long onto a deck leaves you dizzy (measured from the floor you left)...
const DAZE = 1.2; // ...for this long
const BUFFER = 0.12; // a jump press is kept this long, waiting for the floor
const COYOTE = 0.1; // you can still jump this long after walking off an edge
const GATE_HOLD = 1.5; // the bridge stays (blinking, ticking) this long after the plate is let go
const GHOST = 2; // a coin shows as a ring this long before it comes back
const CARRY = 0.7; // carrying the rock: speed x0.7, jump 7 (a +0.8 hop, not a +1.6)
const CARRY_JUMP = 7;
const GRAB = 0.9; // a rock this near, in front, is taken by the button instead of a push
const THROW_STICK = 0.35; // stick past this: the button throws, else it drops
const ROCK_HOME = 8; // a rock lying anywhere but its pile or a plate goes home after this long

// Biru and Kuning, as in Ayam Rush (red is kept for hazards)
const TEAMS = [
  { name: "Biru", color: 0x4f8fe8 },
  { name: "Kuning", color: 0xffc53d },
];
const COINS: Record<number, { piece: KitName; color: number; scale: number }> = {
  2: { piece: "coin", color: 0xffd661, scale: 1 }, // the kit's own gold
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
  who: Player;
  cool: number; // seconds left before another obstacle can hit you
  lx: number; // where you were last frame: a coin is taken if the path since passed within reach (a slow frame must not step over it)
  lz: number;
  hold?: Rock; // the rock in your arms
  label: string; // what the phone's button says now
  told: number; // when the phone was last told (ms)
  want: number; // seconds a jump press stays latched, waiting for the floor
  coyote: number; // seconds since the floor left your feet
  from: number; // the floor you took off from (a fall is measured from it)
  wantPush: boolean;
  readyAt: number;
  punch: number;
  squash: number;
  walk: number;
  air: boolean;
  wet: boolean; // wading
  daze: number; // seconds left dizzy (no control)
  stagger: number; // seconds left off balance (poor grip)
  team: number;
}
interface Rock {
  m: THREE.Group;
  band: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  vy: number;
  held?: Avatar;
  flying: boolean; // dropped or thrown, not yet landed
  idle: number; // seconds lying where it is not wanted
  home: [number, number];
}
interface Coin {
  holder: THREE.Group;
  x: number;
  z: number;
  y: number;
  v: number;
  back: number; // when it returns (ms on the round clock), 0 while it is there
  ghost: THREE.Mesh; // a ring that fills before it returns
}

const smooth = THREE.MathUtils.smoothstep;
/** Distance from point (cx, cz) to the segment (ax, az)-(bx, bz). */
const segDist = (cx: number, cz: number, ax: number, az: number, bx: number, bz: number) => {
  const dx = bx - ax;
  const dz = bz - az;
  const l = dx * dx + dz * dz;
  const u = l < 1e-9 ? 0 : Math.min(1, Math.max(0, ((cx - ax) * dx + (cz - az) * dz) / l));
  return Math.hypot(cx - (ax + u * dx), cz - (az + u * dz));
};
const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;

/**
 * The arena. With no `finish` it is the lobby: free roaming, daytime, positions kept across a host reload.
 * With `finish` it is a round: everyone restarts at the spawn, coins go out, the clock runs two minutes
 * (day, then night) and `finish` is called once, at 0:00. Coins come back where they were. `opts.mode` is "teams" or "ffa".
 */
export function arena(root: HTMLElement, room: Room, finish: Finish | undefined, opts: Options): Cleanup {
  const teamMode = opts.mode === "teams";
  const st = stage(root);
  const { scene, camera } = st;
  const fx = new Particles(scene);
  // each lantern is a warm light that comes on as it gets dark (made now, not when the kit loads: adding lights later rebuilds every shader)
  const lamps = LANTERNS.map(([x, z]) => {
    const l = new THREE.PointLight(0xffa850, 0, 8, 2);
    l.position.set(x, TIER + 2.2, z);
    scene.add(l);
    return l;
  });
  let gone = false;

  // the field: grass banks round a sunken river. The river bed (sand and clay) is y = 0, where everyone wades; the water sits at WATER.
  const GRASS = 0x61a34d; // the kit's grass
  const BANK = 0.55; // the banks stand this high: above the water
  const BASE_W = 40;
  const BASE_D = 30;
  const bank = (w: number, d: number, x: number, z: number) => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(w, 1.6, d, 4, 0.35), clay(0x94544a, { roughness: 0.9, bump: 0.05 }));
    m.position.set(x, BANK - 0.32 - 0.8, z);
    const cap = new THREE.Mesh(new RoundedBoxGeometry(w + 0.3, 0.32, d + 0.3, 4, 0.15), clay(GRASS, { roughness: 0.85, bump: 0.04 }));
    cap.position.set(x, BANK - 0.16, z);
    m.receiveShadow = cap.receiveShadow = true;
    scene.add(m, cap);
  };
  // four banks round the 30x22 river (the fence stands on them), each a slab with a grass cap
  const rw = (BASE_W - HALF_W * 2) / 2;
  const rd = (BASE_D - HALF_D * 2) / 2;
  bank(rw, BASE_D, -HALF_W - rw / 2, 0);
  bank(rw, BASE_D, HALF_W + rw / 2, 0);
  bank(HALF_W * 2, rd, 0, -HALF_D - rd / 2);
  bank(HALF_W * 2, rd, 0, HALF_D + rd / 2);
  const bed = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W * 2 + 0.3, HALF_D * 2 + 0.3), clay(0xc9a77c, { roughness: 0.95, bump: 0.06 }));
  bed.rotation.x = -Math.PI / 2;
  bed.position.y = -0.01;
  bed.receiveShadow = true;
  const water = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W * 2, HALF_D * 2), new THREE.MeshPhysicalMaterial({ color: tone(0x3fb8c4), roughness: 0.15, transparent: true, opacity: 0.55, depthWrite: false }));
  water.rotation.x = -Math.PI / 2;
  water.position.y = WATER;
  water.renderOrder = 2;
  scene.add(bed, water);
  st.ground.position.y = -4;
  // grass tufts on the banks (decoration: nobody walks there)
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
    for (let tries = 0; n < N && tries < N * 6; tries++) {
      const x = (rnd() * 2 - 1) * (BASE_W / 2 - 0.4);
      const z = (rnd() * 2 - 1) * (BASE_D / 2 - 0.4);
      if (Math.abs(x) < HALF_W + 0.9 && Math.abs(z) < HALF_D + 0.9) continue; // the river and its fence
      const k = 0.6 + rnd() * 0.8;
      tufts.setMatrixAt(n++, m.compose(new THREE.Vector3(x, 0, z), q.setFromAxisAngle(up, rnd() * 6.3), new THREE.Vector3(k, k, k)));
    }
    tufts.count = n;
    tufts.receiveShadow = true;
    scene.add(tufts);
  }

  // --- the set, from the kit (it loads a moment after the field is up; the round does not wait) ---
  const gateMeshes: THREE.Object3D[] = [];
  const plateMeshes: THREE.Object3D[] = [];
  const ballMeshes: THREE.Object3D[] = [];
  const kit = loadKit();
  kit
    .then((k) => {
      if (gone) return;
      // recolour the parts of a piece named `part` (a team bridge's planks, a plate's cloth): other materials keep their colour
      const recolour = (o: THREE.Object3D, color: number, glow = 0, part = "cloth") =>
        o.traverse((c) => {
          if (!(c instanceof THREE.Mesh) || (c.material as THREE.Material).name !== part) return;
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
      /** Stones pressed into a column's sides: `n` of them round a rectangle (or a circle when `r`). */
      const pebbles = (o: Block, low: number) => {
        for (let i = 0; i < low * 3; i++) {
          const r = 0.12 + ((i * 0.37) % 1) * 0.08;
          const y = 0.15 + ((i * 0.53) % 1) * (low - 0.2);
          let x: number;
          let z: number;
          if (o.round) {
            const a = i * 2.4 + o.x;
            x = o.x + Math.cos(a) * (o.w / 2 - 0.03);
            z = o.z + Math.sin(a) * (o.w / 2 - 0.03);
          } else {
            const side = (i * 7 + Math.round(o.x * 3 + o.z)) % 4;
            const along = ((Math.abs(i * 0.618 + o.x * 0.1) % 1) - 0.5) * ((side < 2 ? o.d : o.w) - 0.5);
            x = side < 2 ? o.x + (side ? -1 : 1) * (o.w / 2 - 0.03) : o.x + along;
            z = side < 2 ? o.z + along : o.z + (side === 2 ? 1 : -1) * (o.d / 2 - 0.03);
          }
          stones.push(m4.compose(v3.set(x, y, z), q4.setFromEuler(e3.set(i, i * 2, 0)), s3.set(r * 1.3, r * 0.8, r)).clone());
        }
      };
      for (const o of BLOCKS) {
        if (o.kind === "block" && o.noTop) {
          // the punch wall: a plain earth wall (the pistons come in stage 3)
          const wall = new THREE.Mesh(new RoundedBoxGeometry(o.w, o.h, o.d, 3, 0.14), mats.dirt);
          wall.position.set(o.x, o.h / 2, o.z);
          wall.castShadow = wall.receiveShadow = true;
          scene.add(wall);
          pebbles(o, o.h);
        } else if (o.kind === "block") {
          // one earth column up to the top tier, with stones pressed into its sides, under the kit's grass-capped block
          const low = o.h - TIER;
          if (low > 0) {
            const col = new THREE.Mesh(o.round ? new THREE.CylinderGeometry(o.w / 2 - 0.02, o.w / 2 - 0.02, low + 0.12, 28) : new RoundedBoxGeometry(o.w - 0.04, low + 0.12, o.d - 0.04, 3, 0.14), mats.dirt);
            col.position.set(o.x, (low + 0.12) / 2, o.z);
            col.castShadow = col.receiveShadow = true;
            scene.add(col);
            pebbles(o, low);
          }
          if (o.round) {
            // a grass-capped disc: the kit block is square, so the crown and hub get a clay slab and a grass cap
            const slab = new THREE.Mesh(new THREE.CylinderGeometry(o.w / 2, o.w / 2, TIER - 0.17, 36), mats.dirt);
            slab.position.set(o.x, low + (TIER - 0.17) / 2, o.z);
            const cap = new THREE.Mesh(new THREE.CylinderGeometry(o.w / 2 + 0.03, o.w / 2 + 0.03, 0.17, 36), clay(0x61a34d, { roughness: 0.85, bump: 0.04 }));
            cap.position.set(o.x, o.h - 0.085, o.z);
            slab.castShadow = slab.receiveShadow = cap.castShadow = cap.receiveShadow = true;
            scene.add(slab, cap);
          } else {
            // kit blocks tiled over the top, each stretched to fit (2.04 wide, 0.87 tall)
            const nx = Math.max(1, Math.round(o.w / 2));
            const nz = Math.max(1, Math.round(o.d / 2));
            for (let i = 0; i < nx; i++)
              for (let j = 0; j < nz; j++) {
                const t = at("block", o.x - o.w / 2 + (o.w / nx) * (i + 0.5), low, o.z - o.d / 2 + (o.d / nz) * (j + 0.5));
                t.scale.set(o.w / nx / 2.04, TIER / 0.87, o.d / nz / 2.04);
              }
          }
        } else if (o.kind === "stairs") {
          const alongX = o.dir === "+x" || o.dir === "-x";
          const t = at("stairs", o.x, 0, o.z, { "-z": 0, "+z": Math.PI, "+x": -Math.PI / 2, "-x": Math.PI / 2 }[o.dir ?? "-z"]);
          t.scale.set((alongX ? o.d : o.w) / 1.2, o.h / 0.8, (alongX ? o.w : o.d) / 1.6);
        } else if (o.kind === "plate") {
          const p = at("pad", o.x, 0, o.z);
          recolour(p, 0xffd661, 0.4);
          plateMeshes[o.gate ?? 0] = p;
        } else if (o.kind === "ball") {
          // a giant sepak takraw ball: woven red rattan with cream bands
          const g = new THREE.Group();
          const R = o.w / 2;
          const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(R, 2), clay(0xd2402f, { roughness: 0.75, bump: 0.05 }));
          shell.castShadow = shell.receiveShadow = true;
          g.add(shell);
          for (const [rx, ry] of [[0, 0], [Math.PI / 2, 0], [0, Math.PI / 2]]) {
            const band = new THREE.Mesh(new THREE.TorusGeometry(R * 1.005, 0.05, 6, 40), clay(0xf3e6c8, { roughness: 0.8, bump: 0.02 }));
            band.rotation.set(rx, ry, 0);
            g.add(band);
          }
          g.position.set(o.x, o.h - R, o.z);
          scene.add(g);
          ballMeshes.push(g);
        } else {
          // a beam or bridge: the kit plank (beam, 0.3 wide) or planked walkway (bridge, 0.86 wide), both 3 m long, stretched to fit
          const along = o.d > o.w;
          const len = along ? o.d : o.w;
          const wide = along ? o.w : o.d;
          const holder = new THREE.Group();
          if (o.kind === "beam") {
            const b = k.make("beam");
            b.scale.set(Math.max(0.4, wide) / 0.3, 1.4, len / 3); // drawn a touch wider and thicker than it stands, so it reads from above
            holder.add(b);
          } else {
            const b = k.make("bridge");
            b.scale.set(Math.max(0.8, wide) / 0.86, 1, len / 3);
            if (o.gate !== undefined) recolour(b, 0x5fe0ff, 1.2, "plank");
            holder.add(b);
            if (o.gate !== undefined) {
              // a team bridge runs out from its tower (the outer end) over the river: pivot there
              const sign = Math.sign(o.x);
              b.position.z = len / 2;
              b.scale.z = len / 3;
              holder.position.set(o.x + (sign * o.w) / 2, o.h - 0.16, o.z);
              holder.rotation.y = sign < 0 ? Math.PI / 2 : -Math.PI / 2;
              holder.scale.z = gateF[o.gate] || 0.001;
              gateMeshes[o.gate] = holder;
              scene.add(holder);
              continue;
            }
          }
          holder.position.set(o.x, o.h - 0.16, o.z);
          if (!along) holder.rotation.y = Math.PI / 2;
          scene.add(holder);
        }
      }
      const rocks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), mats.stone, stones.length);
      stones.forEach((mt, i) => rocks.setMatrixAt(i, mt));
      rocks.castShadow = rocks.receiveShadow = true;
      scene.add(rocks);
      // flags: gold on the crown; in teams each side's tower flies its team colour
      const flag = (x: number, y: number, z: number, color: number) => {
        const f = at("flag", x, y, z, -Math.PI / 2);
        recolour(f, color);
      };
      flag(0, 3.2, -10.6, 0xffd661);
      for (const s of [-1, 1]) flag(s * 10.1, 4, -10.6, teamMode ? TEAMS[s < 0 ? 0 : 1].color : 0xffd661);
      // a fence on each bank, trees, bushes and rocks beyond, lanterns on the low decks
      const place = (x: number, z: number, ry = 0, y = BANK) => new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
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
      scene.add(k.many("lantern", LANTERNS.map(([x, z]) => place(x, z, 0, TIER))));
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
  type Saved = Record<string, number[]>;
  const saved: Saved = finish ? {} : ((room.state as { pos?: Saved } | undefined)?.pos ?? {});
  const avatars = new Map<string, Avatar>();
  const add = (p: Player) => {
    if (avatars.has(p.id) || (finish && !p.inRound)) return; // late joiners wait for the next round
    const n = avatars.size;
    const team = teamMode ? n % 2 : -1;
    const mark = team >= 0 ? TEAMS[team].color : 0xffd661;
    const fig = buddy({ shirt: p.color, stripes: 0xf3eee4, cap: mark, strap: mark, shorts: 0xc9a86e, hem: 0.55 }); // river lads: striped tee, shorts rolled up to wade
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
    const k = Math.floor(n / 2); // sides alternate in both modes: even seats west, odd east (a team's own side)
    const home = HOMES[n % 2];
    if (Array.isArray(was) && was.length >= 2 && was.every(Number.isFinite)) g.position.set(was[0], was[2] ?? floorAt(was[0], was[1], 99, CLOSED), was[1]);
    else g.position.set(home.x + (n % 2 ? 1 : -1) * (-1.1 + 1.1 * (k % 3)), home.h, 8.4 + 1.2 * (Math.floor(k / 3) % 2)); // two rows of three on the deck
    g.rotation.y = Math.PI; // facing the towers
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(RADIUS, 24), new THREE.MeshBasicMaterial({ color: 0x2e2530, transparent: true, opacity: 0.2, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    scene.add(g, shadow);
    if (team >= 0) {
      const r = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.75, 28), new THREE.MeshBasicMaterial({ color: tone(TEAMS[team].color), side: THREE.DoubleSide }));
      r.position.z = 0.01;
      shadow.add(r);
    }
    avatars.set(p.id, { mesh: g, fig, shadow, ghosts, ix: 0, iz: 0, vx: 0, vz: 0, kx: 0, kz: 0, vy: 0, who: p, cool: 0, lx: g.position.x, lz: g.position.z, label: "Push", told: 0, want: 0, coyote: 0, from: g.position.y, wet: false, wantPush: false, readyAt: 0, punch: 0, squash: 0, walk: 0, air: false, daze: 0, stagger: 0, team });
  };
  for (const p of room.players.values()) add(p);
  room.onJoin = add;

  let over = false;
  room.onInput = (p, d) => {
    const a = avatars.get(p.id);
    const s = d as InputState | null;
    if (a && s?.jump === true) a.want = BUFFER; // latched: press and release can arrive within one frame, or just before you land
    if (a && s?.push === true) a.wantPush = true;
    const stick = s?.move; // null = phone dropped: stand still
    const v = (stick && typeof stick === "object" ? stick : { x: 0, y: 0 }) as { x: number; y: number };
    if (!a || !Number.isFinite(v.x) || !Number.isFinite(v.y)) return; // untrusted: one NaN would spread to every player it touches
    const len = Math.hypot(v.x, v.y);
    const k = over ? 0 : len > 1 ? 1 / len : 1; // clamp untrusted input to unit length
    a.ix = v.x * k;
    a.iz = v.y * k;
  };

  // --- the team bridges and their plates (0 west, 1 east) ---
  const gateF = [0, 0]; // 0 = pulled in, 1 = across
  const gateUntil = [0, 0];
  const pressed = PLATES.map(() => false);
  const tickAt = [0, 0];

  // --- the rocks: one on a pile by each side's recovery deck, a weight for the plate when no teammate can stand on it ---
  const rocks: Rock[] = [-1, 1].map((sx) => {
    const m = new THREE.Group();
    const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 1), clay(0x9c98ad, { roughness: 0.85, bump: 0.05 }));
    body.scale.set(1.15, 0.85, 1);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.045, 6, 20), new THREE.MeshBasicMaterial({ color: tone(0xf3e6c8) }));
    band.rotation.x = Math.PI / 2;
    band.scale.set(1.15, 1, 1);
    m.add(body, band);
    body.castShadow = body.receiveShadow = true;
    scene.add(m);
    const home: [number, number] = [sx * 11, -4.9];
    return { m, band, x: home[0], y: TIER, z: home[1], vx: 0, vz: 0, vy: 0, flying: false, idle: 0, home };
  });
  /** A free rock lying on plate `i`. */
  const rockOn = (i: number) => rocks.some((r) => !r.held && !r.flying && Math.hypot(r.x - PLATES[i].x, r.z - PLATES[i].z) < 0.6 && Math.abs(r.y - PLATES[i].h) < 0.1);
  /** Let go: a drop lands 0.7 m ahead, a throw leaves chest high. It falls; a plate within 0.6 m of where it lands takes it. */
  const release = (a: Avatar, throwIt: boolean) => {
    const r = a.hold;
    if (!r) return;
    a.hold = r.held = undefined;
    const p = a.mesh.position;
    const fx = Math.sin(a.mesh.rotation.y);
    const fz = Math.cos(a.mesh.rotation.y);
    r.flying = true;
    r.idle = 0;
    r.band.material = new THREE.MeshBasicMaterial({ color: tone(0xf3e6c8) });
    if (throwIt) {
      const v = 5 + 0.5 * Math.hypot(a.vx, a.vz);
      Object.assign(r, { x: p.x, y: p.y + 1.2, z: p.z, vx: fx * v, vz: fz * v, vy: 4 });
      sfx.play("whoosh");
    } else {
      Object.assign(r, { x: p.x + fx * 0.7, y: p.y + 0.3, z: p.z + fz * 0.7, vx: 0, vz: 0, vy: 0 });
      sfx.play("thud", { vol: 0.5 });
    }
  };
  /** A rock within reach in front, free to take. */
  const rockNear = (a: Avatar) => {
    const p = a.mesh.position;
    const fx = Math.sin(a.mesh.rotation.y);
    const fz = Math.cos(a.mesh.rotation.y);
    return rocks.find((r) => {
      const dx = r.x - p.x;
      const dz = r.z - p.z;
      const d = Math.hypot(dx, dz);
      return !r.held && !r.flying && d <= GRAB && (d < 0.45 || (dx * fx + dz * fz) / d > 0.2) && Math.abs(r.y - p.y) < 1;
    });
  };

  // --- the obstacles: red and white padded things that move and knock you; their hits are pure functions of the round clock (coin-clash-map.ts) ---
  const RED = 0xd2402f;
  const CREAM = 0xf3e6c8;
  const hazMats: THREE.MeshPhysicalMaterial[] = []; // they glow after dark, so red does not go dull
  const haz = (color: number) => {
    const m = clay(color, { roughness: 0.7, bump: 0.03 });
    m.emissive.copy(m.color);
    m.emissiveIntensity = 0;
    hazMats.push(m);
    return m;
  };
  const red = haz(RED);
  const cream = haz(CREAM);
  const wood = clay(0x6f4a3a, { roughness: 0.85, bump: 0.04 });
  const solidBox = (w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.2), mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    return m;
  };
  // the sweeper: a padded pole turning over the crown, a sack on its tip
  const sweeper = new THREE.Group();
  for (let i = 0; i < 7; i++) sweeper.add(solidBox(0.3, 0.3, 0.26, i % 2 ? cream : red, SWEEP.from + 0.15 + i * 0.3, 0, 0));
  const sack = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 8), red);
  sack.position.x = SWEEP.to + 0.1;
  sack.castShadow = true;
  sweeper.add(sack);
  sweeper.position.set(CROWN_C.x, 3.6, CROWN_C.z);
  scene.add(sweeper);
  // the hammers: heads on rods under a gantry over the hammer bridge
  const hammers = HAMMER.z.map((z) => {
    const g = new THREE.Group();
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, HAMMER.rod, 8), wood);
    rod.position.y = -HAMMER.rod / 2;
    const head = new THREE.Group();
    head.position.y = -HAMMER.rod;
    head.add(solidBox(0.8, 0.8, 0.8, red), solidBox(0.84, 0.16, 0.84, cream, 0, 0.2, 0), solidBox(0.84, 0.16, 0.84, cream, 0, -0.2, 0));
    g.add(rod, head);
    g.position.set(0, HAMMER.pivot, z);
    scene.add(g);
    for (const sx of [-3, 3]) scene.add(solidBox(0.2, HAMMER.pivot + 0.2, 0.2, wood, sx, (HAMMER.pivot + 0.2) / 2, z));
    scene.add(solidBox(6.2, 0.2, 0.2, wood, 0, HAMMER.pivot + 0.1, z));
    return g;
  });
  // the punch walls: a padded pillow out of each wall, and a lamp that goes red as it winds up
  const pistons = [-1, 1].flatMap((side) =>
    PISTON.z.map((z, i) => {
      const m = solidBox(0.45, 0.7, PISTON.half * 2, cream);
      m.add(solidBox(0.12, 0.72, 0.82, red, side * -0.17, 0, 0));
      m.position.set(side * -PISTON.face, 2.35, z);
      scene.add(m);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), new THREE.MeshStandardMaterial({ color: 0x552222, emissive: RED, emissiveIntensity: 0 }));
      lamp.position.set(side * -(PISTON.face - 0.05), 2.9, z);
      scene.add(lamp);
      return { m, lamp, side, i };
    }),
  );
  /** An obstacle hit: knocked off balance, the rock drops, a note and a buzz on your phone. */
  const hurt = (a: Avatar, k: Knock) => {
    const p = a.mesh.position;
    release(a, false);
    Object.assign(a, { kx: k.kx, kz: k.kz, vx: 0, vz: 0, stagger: k.stagger, cool: COOL, squash: 0.5 });
    a.vy = Math.max(a.vy, k.vy);
    burst(p.x, p.y + 0.9, p.z, k.what === "slip" ? 0xfff3df : 0xfff2a8, { n: 16, speed: 3, up: 2, life: 0.4 });
    sfx.play(k.what === "slip" ? "squelch" : k.what === "hammer" ? "bonk" : "thwack");
    if (k.what !== "slip") {
      shake = Math.max(shake, 0.35);
      room.send(a.who, { note: k.note, buzz: 150 });
    }
  };
  let frozenT: number | null = null; // a story can stop the obstacles' clock
  let ot = 0; // the obstacles' clock (the round's, or the lobby's own)
  let sunset = false;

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
    hud.replaceChildren(...rows);
  };
  let t0 = performance.now();
  if (finish) {
    const ghostGeo = new THREE.RingGeometry(0.28, 0.4, 28);
    for (const sp of SPOTS) {
      const y = piece(sp.on).h;
      const holder = new THREE.Group();
      holder.position.set(sp.x, y + 0.75, sp.z);
      holder.rotation.y = (sp.x * 13 + sp.z) % 6;
      const ghost = new THREE.Mesh(ghostGeo, new THREE.MeshBasicMaterial({ color: tone(COINS[sp.v].color), transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
      ghost.rotation.x = -Math.PI / 2;
      ghost.position.set(sp.x, y + 0.06, sp.z);
      ghost.visible = false;
      scene.add(holder, ghost);
      const c: Coin = { holder, x: sp.x, z: sp.z, y, v: sp.v, back: 0, ghost };
      coins.push(c);
      dress(c);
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
        coins: () => coins.map((c) => ({ x: c.x, z: c.z, y: c.y, v: c.v, up: c.back === 0 })),
        teleport: (id: string, x: number, z: number, y = 0) => {
          const a = avatars.get(id);
          if (a) Object.assign(a, { kx: 0, kz: 0, vx: 0, vz: 0, vy: 0, daze: 0, stagger: 0, want: 0, from: y }), a.mesh.position.set(x, y, z), (a.lx = x), (a.lz = z);
        },
        input: (id: string, ix: number, iz: number) => Object.assign(avatars.get(id) ?? {}, { ix, iz }),
        hit: (id: string) => Object.assign(avatars.get(id) ?? {}, { wantPush: true }),
        face: (id: string, ry: number) => avatars.get(id) && (avatars.get(id)!.mesh.rotation.y = ry),
        warp: (sec: number) => (t0 -= sec * 1000),
        ghost: (id: string) => avatars.get(id)?.ghosts[0].visible,
        dazed: (id: string) => (avatars.get(id)?.daze ?? 0) > 0,
        gates: () => [...gateF],
        wet: (id: string) => avatars.get(id)?.wet,
        clock: (t: number | null) => (frozenT = t),
        time: () => ot,
        rocks: () => rocks.map((r) => ({ x: r.x, y: r.y, z: r.z, held: r.held ? [...avatars].find(([, a]) => a === r.held)?.[0] : undefined })),
        label: (id: string) => avatars.get(id)?.label,
        team: (id: string) => avatars.get(id)?.team,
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
      release(b, false); // a shove knocks the rock out of their arms
      Object.assign(b, { kx: (dx / d) * PUSH, kz: (dz / d) * PUSH, vx: 0, vz: 0, squash: 0.6, stagger: 0.5 });
      burst(pb.x - (dx / d) * 0.3, pb.y + 0.9, pb.z - (dz / d) * 0.3, 0xfff2a8, { n: 22, speed: 4, up: 2.5, life: 0.45 });
      ring(pb.x, pb.y, pb.z, 0xffffff, 1.6);
      sfx.play("thwack");
    }
    const k = hit ? -RECOIL : LUNGE;
    a.kx += fx * k;
    a.kz += fz * k;
    a.stagger = hit ? 0.3 : 0.45;
    if (!hit) (burst(pa.x + fx * 0.6, pa.y + 0.9, pa.z + fz * 0.6, 0xffffff, { n: 6, speed: 1.5, up: 0.5, life: 0.3 }), sfx.play("whoosh"));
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
    let { kneeL, kneeR, elbow } = gait(a.walk, speed);
    if (a.air) (kneeL = 0.9), (kneeR = 0.6), (elbow = -0.4);
    const ease = (cur: number, to: number) => cur + (to - cur) * Math.min(1, dt * 14);
    k.legL.rotation.x = ease(k.legL.rotation.x, a.air ? -0.5 : sw);
    k.legR.rotation.x = ease(k.legR.rotation.x, a.air ? 0.3 : -sw);
    let arm = a.air ? -2.6 : -sw * 0.9;
    if (a.punch > 0) (arm = -Math.PI / 2 - 0.1 * Math.sin((1 - a.punch / PUNCH) * Math.PI)), (elbow = 0);
    else if (a.hold) (arm = -0.55), (elbow = -0.9); // the rock in both hands, against the chest
    k.armL.rotation.x = a.punch > 0 ? arm : ease(k.armL.rotation.x, a.hold ? arm : a.air ? -2.6 : sw * 0.9);
    k.foreL.rotation.x = k.foreR.rotation.x = ease(k.foreL.rotation.x, elbow);
    k.shinL.rotation.x = ease(k.shinL.rotation.x, kneeL);
    k.shinR.rotation.x = ease(k.shinR.rotation.x, kneeR);
    k.chest.rotation.x = ease(k.chest.rotation.x, a.punch > 0 ? 0.3 : a.air ? 0 : 0.18 * speed);
    k.armR.rotation.x = a.punch > 0 ? arm : ease(k.armR.rotation.x, arm);
    // off balance: arms out to the sides, windmilling; dizzy: the whole body sways
    const wob = Math.max(a.stagger * 2, a.daze);
    k.armL.rotation.z = ease(k.armL.rotation.z, wob > 0 ? -1.2 + Math.sin(t * 25) * 0.5 : 0);
    k.armR.rotation.z = ease(k.armR.rotation.z, wob > 0 ? 1.2 + Math.sin(t * 25 + 1) * 0.5 : 0);
    k.body.rotation.z = a.daze > 0 ? Math.sin(t * 9) * 0.2 : ease(k.body.rotation.z, a.stagger > 0 ? Math.sin(t * 20) * 0.12 : 0);
    k.body.position.y = a.air ? 0 : Math.abs(Math.sin(a.walk)) * 0.05 * speed;
    a.squash *= Math.exp(-9 * dt);
    a.mesh.scale.set(1 + a.squash * 0.25, 1 - a.squash * 0.35, 1 + a.squash * 0.25).multiplyScalar(1.2); // a little over life size: they are slim, and the course is big
  };

  let lastSave = performance.now();
  const savePos = () => {
    for (const [id, a] of avatars) saved[id] = [+a.mesh.position.x.toFixed(2), +a.mesh.position.z.toFixed(2), +a.mesh.position.y.toFixed(2)];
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
      st.hour(roundHour(el / ROUND, 11)); // the sun sets at 0:40 left (SWEEP.at), then lamps and moon
      for (const l of lamps) l.intensity = st.dark() * 5;
    }
    ot = frozenT ?? (now - t0) / 1000;
    const fastAt = finish ? SWEEP.at : Infinity; // the lobby does not speed up at sunset
    if (finish && !over && !sunset && ot >= SWEEP.at) {
      sunset = true;
      sfx.play("whistle");
      for (const a of avatars.values()) room.send(a.who, { note: "Sweeper speeds up!" });
    }
    sweeper.rotation.y = -sweepAngle(ot, fastAt);
    hammers.forEach((g, i) => (g.rotation.z = hammerAt(i, ot).a));
    for (const o of pistons) {
      const k = pistonAt(o.i, ot);
      o.m.position.x = o.side * -(PISTON.face - k.e - 0.225);
      (o.lamp.material as THREE.MeshStandardMaterial).emissiveIntensity = k.phase === "wind" ? 3 : 0;
    }
    for (const b of ballMeshes) b.rotation.y += dt * 0.4;
    const glow = st.dark();
    for (const m of hazMats) m.emissiveIntensity = glow * 0.9;
    for (const a of avatars.values()) {
      if (a.wantPush && now >= a.readyAt && !over && a.daze <= 0) {
        const near = a.hold ? undefined : rockNear(a);
        if (a.hold) (release(a, Math.hypot(a.ix, a.iz) > THROW_STICK), (a.readyAt = now + 300));
        else if (near) {
          near.held = a;
          near.flying = false;
          a.hold = near;
          near.band.material = new THREE.MeshBasicMaterial({ color: a.team >= 0 ? tone(TEAMS[a.team].color) : tone(0xf3e6c8) }); // the carrier's team colour: the camera cannot see who carries it
          a.readyAt = now + 300;
          sfx.play("thud", { vol: 0.5 });
        } else push(a, now);
      }
      a.wantPush = false;
      // the phone's button says what it will do: Grab / Throw / Drop / Push (sent on change, and now and then for a phone that reloaded)
      const label = a.hold ? (Math.hypot(a.ix, a.iz) > THROW_STICK ? "Throw" : "Drop") : rockNear(a) ? "Grab" : "Push";
      if (label !== a.label || now - a.told > 3000) {
        a.label = label;
        a.told = now;
        room.send(a.who, { label: { push: label }, tint: a.team >= 0 ? hex(tone(TEAMS[a.team].color).getHex()) : undefined });
      }
      a.daze = Math.max(0, a.daze - dt);
      a.stagger = Math.max(0, a.stagger - dt);
    }

    // the plates and the bridges: out in 1 s while a plate is down; after it is let go the bridge blinks and ticks, then pulls back in 2 s
    PLATES.forEach((o, i) => {
      // a plate is down under a rock, or under feet: anyone's in free for all, only its own side's team in teams (team 0 west, 1 east)
      const down = rockOn(i) || [...avatars.values()].some((a) => (!teamMode || a.team === i) && !a.air && Math.abs(a.mesh.position.y - o.h) < 0.05 && gapTo(o, a.mesh.position.x, a.mesh.position.z) < 0.1);
      if (down && !pressed[i]) (burst(o.x, o.h, o.z, 0xffd661, { n: 14, speed: 2, up: 1.5, life: 0.5 }), sfx.play("pop"));
      pressed[i] = down;
      if (down) gateUntil[i] = now + GATE_HOLD * 1000;
      const m = plateMeshes[i];
      if (m) m.position.y += ((down ? -0.12 : 0) - m.position.y) * Math.min(1, dt * 12);
      const holding = now < gateUntil[i];
      gateF[i] = THREE.MathUtils.clamp(gateF[i] + (holding ? dt / 1 : -dt / 2), 0, 1);
      const g = gateMeshes[i];
      if (g) {
        g.scale.z = Math.max(0.001, smooth(gateF[i], 0, 1));
        const grace = holding && !down && gateF[i] > 0.99;
        g.visible = !grace || Math.sin(now / 1000 * 30) > -0.3; // blink while it is about to go
        if (grace && now - tickAt[i] > 500) (tickAt[i] = now), sfx.play("tick");
      }
    });

    // motion in small steps: a hard shove must not carry anyone through a thin wall, nor a slow frame drop anyone
    // through a beam (a frame may be a quarter second on a weak machine, and game time keeps up with the clock)
    const steps = Math.ceil(dt / 0.02);
    const h = dt / steps;
    for (let s = 0; s < steps; s++) {
      for (const a of avatars.values()) {
        const p = a.mesh.position;
        const ctl = a.daze > 0 || over ? 0 : 1;
        const grip = (a.air ? AIR : GRIP) * (a.stagger > 0 ? 0.2 : 1);
        const sp = SPEED * (a.wet ? WADE : 1) * (a.hold ? CARRY : 1);
        const e = Math.min(1, grip * h);
        a.vx += (a.ix * sp * ctl - a.vx) * e;
        a.vz += (a.iz * sp * ctl - a.vz) * e;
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
        a.cool = Math.max(0, a.cool - h);
        if (a.cool <= 0 && !over) {
          const tS = frozenT ?? ot - dt + (s + 1) * h; // the obstacle clock at this step, so a slow frame cannot step through a swing
          const slip = ballSlip(p);
          const k = sweepHit(tS, p, fastAt) ?? hammerHit(tS, p) ?? punchHit(tS, p) ?? (slip ? { kx: slip[0] * 9, kz: slip[1] * 9, vy: 3, stagger: 0.3, what: "slip" as const, note: "" } : null);
          if (k) hurt(a, k);
        }
        const floorY = floorOf(a);
        const onFloor = p.y <= floorY + 0.01;
        if (onFloor) (a.coyote = COYOTE), (a.from = floorY);
        else a.coyote -= h;
        a.want -= h;
        if (a.want > 0 && a.coyote > 0 && !over && a.daze <= 0) {
          a.vy = Math.min(a.wet ? WATER_JUMP : JUMP, a.hold ? CARRY_JUMP : 99);
          a.want = a.coyote = 0;
          a.squash = -0.5;
          burst(p.x, p.y + 0.1, p.z, a.wet ? 0x9fe6ee : 0xfff3df, { n: 8, speed: 1.6, up: 0.6, life: 0.45 });
        }
        a.vy -= GRAVITY * h;
        p.y += a.vy * h;
        if (p.y <= floorY) {
          const impact = -a.vy;
          if (a.air && impact > 5) {
            const splash = floorY < WET; // into the river: a splash, never a daze
            if (splash) {
              burst(p.x, WATER, p.z, 0x9fe6ee, { n: Math.min(28, Math.round(impact * 2)), speed: 2 + impact * 0.2, up: 2.5, life: 0.6 });
              ring(p.x, WATER, p.z, 0xbff3f7, 1.4);
              sfx.play("splash", { vol: Math.min(1, impact / 12) });
            } else {
              burst(p.x, floorY + 0.1, p.z, 0xfff3df, { n: Math.min(24, Math.round(impact * 1.5)), speed: 1.5 + impact * 0.2, up: 0.8, life: 0.5 });
              if (impact > 8) sfx.play("thud", { vol: Math.min(1, impact / 14) });
            }
            a.squash = Math.min(1, impact / 14);
            if (!splash && a.from - floorY >= DAZE_FALL && !over) {
              // a long drop onto a deck (measured from where you left): seeing stars for a moment
              a.daze = DAZE;
              release(a, false);
              shake = Math.max(shake, 0.5);
              ring(p.x, floorY, p.z, 0xfff3df, 1.3);
              sfx.play("bonk");
            }
          }
          p.y = floorY;
          a.vy = 0;
          a.air = false;
        } else if (p.y > floorY + 0.05) a.air = true;
        a.wet = !a.air && floorY < WET;
      }
    }
    // the rocks: carried in front of the chest, or falling, or lying
    for (const r of rocks) {
      if (r.held) {
        const q = r.held.mesh.position;
        r.x = q.x + Math.sin(r.held.mesh.rotation.y) * 0.55;
        r.z = q.z + Math.cos(r.held.mesh.rotation.y) * 0.55;
        r.y = q.y + 0.95;
        r.idle = 0;
      } else {
        if (r.flying)
          for (let i = 0; i < steps; i++) {
            r.vy -= GRAVITY * h;
            r.x += r.vx * h;
            r.z += r.vz * h;
            r.y += r.vy * h;
            const f = floorAt(r.x, r.z, r.y, gateF);
            if (r.y <= f) {
              r.y = f;
              r.flying = false;
              r.vx = r.vz = r.vy = 0;
              if (f < WET) (burst(r.x, WATER, r.z, 0x9fe6ee, { n: 10, speed: 2, up: 2, life: 0.5 }), sfx.play("splash", { vol: 0.5 }));
              for (const o of PLATES) if (Math.hypot(r.x - o.x, r.z - o.z) < 0.6 && f < o.h + 0.1) Object.assign(r, { x: o.x, z: o.z, y: o.h }); // snaps onto a plate
              break;
            }
          }
        // out of the way and forgotten: back to its pile
        const away = Math.hypot(r.x - r.home[0], r.z - r.home[1]) > 0.5 && !PLATES.some((o, i) => rockOn(i) && Math.hypot(r.x - o.x, r.z - o.z) < 0.6);
        r.idle = away && !r.flying ? r.idle + dt : 0;
        if (r.idle > ROCK_HOME) Object.assign(r, { x: r.home[0], z: r.home[1], y: TIER, idle: 0 });
      }
      r.m.position.set(r.x, r.y + 0.3, r.z);
    }
    for (const [id, a] of avatars) {
      const p = a.mesh.position;
      const under = floorAt(p.x, p.z, p.y, gateF);
      a.shadow.position.set(p.x, Math.max(under, WATER) + 0.02, p.z); // on the water over the river
      const sm = a.shadow.material as THREE.MeshBasicMaterial;
      sm.opacity = a.air ? 0.5 : 0.2; // darker in the air: the way to judge a landing
      sm.color.setHex(a.air && under < WET ? 0xc23a2e : 0x2e2530); // red: only water below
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
          if (c.back || segDist(c.x, c.z, a.lx, a.lz, p.x, p.z) > RADIUS + 0.4 || Math.abs(c.y - p.y) > 0.9) continue;
          c.back = now - t0 + RESPAWN[c.v] * 1000; // it comes back where it was
          c.holder.visible = false;
          sfx.play("ding", { pitch: 0.85 + c.v * 0.04 });
          score.set(id, (score.get(id) ?? 0) + c.v);
          if (a.team >= 0) teamScore[a.team] += c.v;
          const col = COINS[c.v].color;
          burst(c.x, c.holder.position.y, c.z, col, { n: 10 + c.v * 2, speed: 2.5 + c.v * 0.15, up: 3, life: 0.8 });
          ring(c.x, c.y, c.z, col, 1 + c.v * 0.1);
          pop(c.x, c.holder.position.y + 0.8, c.z, `+${c.v}`, hex(tone(col).getHex()));
          drawHud();
        }
    }
    for (const a of avatars.values()) (a.lx = a.mesh.position.x), (a.lz = a.mesh.position.z);
    if (finish && !over && now - t0 >= ROUND * 1000) endRound();
    for (const c of coins) {
      if (c.back) {
        // a ring fills for the last GHOST seconds; it will not appear under someone waiting for it
        const left = c.back - (now - t0);
        c.ghost.visible = left <= GHOST * 1000;
        c.ghost.scale.setScalar(0.4 + 0.6 * THREE.MathUtils.clamp(1 - left / (GHOST * 1000), 0, 1));
        if (left <= 0 && ![...avatars.values()].some((a) => Math.hypot(a.mesh.position.x - c.x, a.mesh.position.z - c.z) < 1 && Math.abs(a.mesh.position.y - c.y) < 1.5)) {
          c.back = 0;
          c.holder.visible = true;
          c.ghost.visible = false;
          burst(c.x, c.y + 0.75, c.z, COINS[c.v].color, { n: 6, speed: 1, up: 1, life: 0.4 });
          sfx.play("pop", { vol: 0.4 });
        }
        continue;
      }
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
    if (finish) seeThrough([hud, clock], camera, [...avatars.values()].map((a) => a.mesh.position), 1.9);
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
