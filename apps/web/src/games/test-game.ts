import * as THREE from "three";
import { controls, type InputState } from "../controls";
import type { Player, Room } from "../net";
import type { Cleanup, Game, Result } from "./index";

const HALF_W = 10;
const HALF_D = 6;
const SPEED = 6;
const RADIUS = 0.5;
const OBSTACLES = [
  { x: -4, z: -2, w: 2, d: 2 },
  { x: 3, z: 2, w: 3, d: 1.5 },
  { x: 5, z: -3, w: 1.5, d: 1.5 },
  { x: -6, z: 3, w: 1.5, d: 2.5 },
];

interface Avatar {
  mesh: THREE.Group;
  ix: number;
  iz: number;
}

/**
 * The arena. With no `finish` it is the lobby: free roaming, positions kept across a host
 * reload. With `finish` it is a round: everyone restarts at the spawn, coins are scattered, and
 * `finish` is called once the last coin is taken.
 */
function arena(root: HTMLElement, room: Room, finish?: (r: Result[]) => void): Cleanup {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(devicePixelRatio);
  root.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1d2230);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445066, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(5, 12, 6);
  scene.add(sun);
  // Top-down, tilted a touch so heights read.
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.set(0, 20, 5);
  camera.lookAt(0, 0, 0);

  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(HALF_W * 2, 0.4, HALF_D * 2),
    new THREE.MeshStandardMaterial({ color: 0x39425a }),
  );
  floor.position.y = -0.2;
  scene.add(floor, new THREE.GridHelper(HALF_W * 2, HALF_W * 2, 0x55607d, 0x47506b).translateY(0.01));
  for (const o of OBSTACLES) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(o.w, 1.2, o.d), new THREE.MeshStandardMaterial({ color: 0x8892a8 }));
    m.position.set(o.x, 0.6, o.z);
    scene.add(m);
  }

  // Lobby positions survive a host reload (room.state); anyone not back yet keeps their saved spot.
  type Saved = Record<string, [number, number]>;
  const saved: Saved = finish ? {} : ((room.state as { pos?: Saved } | undefined)?.pos ?? {});
  const avatars = new Map<string, Avatar>();
  const add = (p: Player) => {
    if (avatars.has(p.id) || (finish && !p.inRound)) return; // late joiners wait for the next round
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: p.color });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(RADIUS, RADIUS, 0.9, 20), mat);
    body.position.y = 0.45;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.38, 20, 16), mat);
    head.position.y = 1.15;
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.4), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    nose.position.set(0, 1.15, 0.4);
    g.add(body, head, nose);
    const at = saved[p.id];
    if (Array.isArray(at) && at.every(Number.isFinite)) g.position.set(at[0], 0, at[1]);
    else g.position.set(-HALF_W + 2 + p.index, 0, HALF_D - 2 - (p.index % 3));
    scene.add(g);
    avatars.set(p.id, { mesh: g, ix: 0, iz: 0 });
  };
  for (const p of room.players.values()) add(p);
  room.onJoin = add;

  let over = false;
  room.onInput = (p, d) => {
    const a = avatars.get(p.id);
    const stick = (d as InputState | null)?.move; // null = phone dropped: stand still
    const v = (typeof stick === "object" ? stick : { x: 0, y: 0 }) as { x?: number; y?: number };
    if (!a || typeof v.x !== "number" || typeof v.y !== "number") return;
    const len = Math.hypot(v.x, v.y);
    const k = over ? 0 : len > 1 ? 1 / len : 1; // clamp untrusted input to unit length
    a.ix = v.x * k;
    a.iz = v.y * k;
  };

  // --- round only: coins, score, HUD ---
  const coins: { holder: THREE.Group; x: number; z: number }[] = [];
  const score = new Map<string, number>();
  const hud = document.createElement("div");
  hud.className = "hud";
  const drawHud = () => {
    const rows = [...avatars.keys()].map((id) => {
      const row = document.createElement("div");
      const dot = document.createElement("i");
      dot.style.background = room.players.get(id)?.color ?? "#888";
      const name = document.createElement("span");
      name.textContent = room.players.get(id)?.name ?? "?";
      const n = document.createElement("b");
      n.textContent = String(score.get(id) ?? 0);
      row.append(dot, name, n);
      return row;
    });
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
    const gold = new THREE.MeshStandardMaterial({ color: 0xffd23f, emissive: 0x6b4e00 });
    // odd count: two players can never tie
    for (let n = 7 + 2 * avatars.size, tries = 0; coins.length < n && tries < 2000; tries++) {
      const x = (Math.random() * 2 - 1) * (HALF_W - 1);
      const z = (Math.random() * 2 - 1) * (HALF_D - 1);
      const apart = (px: number, pz: number) => Math.hypot(px - x, pz - z) > 1.5;
      if (!clearOfBoxes(x, z) || !coins.every((c) => apart(c.x, c.z)) || ![...avatars.values()].every((a) => apart(a.mesh.position.x, a.mesh.position.z))) continue;
      const holder = new THREE.Group();
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.1, 24), gold);
      disc.rotation.x = 0.9; // tilted, so the face shows from above while it spins
      holder.add(disc);
      holder.position.set(x, 0.6, z);
      scene.add(holder);
      coins.push({ holder, x, z });
    }
    root.append(hud);
    drawHud();
    if (import.meta.env.DEV) {
      // test hook (dev server only): lets the end-to-end check walk players onto coins
      (window as unknown as { __lcg?: object }).__lcg = {
        coins: () => coins.map((c) => ({ x: c.x, z: c.z })),
        teleport: (id: string, x: number, z: number) => avatars.get(id)?.mesh.position.set(x, 0, z),
      };
    }
  }

  const resize = () => {
    renderer.setSize(root.clientWidth, root.clientHeight);
    camera.aspect = root.clientWidth / root.clientHeight;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize); // the stage changes size with the lobby panel
  observer.observe(root);
  resize();

  let last = performance.now();
  let lastSave = last;
  let raf = 0;
  const tick = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    for (const [id, a] of avatars) {
      const p = a.mesh.position;
      p.x = THREE.MathUtils.clamp(p.x + a.ix * SPEED * dt, -HALF_W + RADIUS, HALF_W - RADIUS);
      p.z = THREE.MathUtils.clamp(p.z + a.iz * SPEED * dt, -HALF_D + RADIUS, HALF_D - RADIUS);
      for (const o of OBSTACLES) {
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
      if (a.ix || a.iz) a.mesh.rotation.y = Math.atan2(a.ix, a.iz);
      if (finish && !over) {
        for (let i = coins.length - 1; i >= 0; i--) {
          if (Math.hypot(coins[i].x - p.x, coins[i].z - p.z) < RADIUS + 0.4) {
            scene.remove(coins[i].holder);
            coins.splice(i, 1);
            score.set(id, (score.get(id) ?? 0) + 1);
            drawHud();
          }
        }
      }
    }
    if (finish && !over && coins.length === 0 && avatars.size > 0) {
      over = true;
      for (const a of avatars.values()) a.ix = a.iz = 0;
      const ids = [...avatars.keys()].sort((x, y) => (score.get(y) ?? 0) - (score.get(x) ?? 0));
      const best = score.get(ids[0]) ?? 0;
      finish(
        ids.map((id) => {
          const n = score.get(id) ?? 0;
          return { id, detail: `${n} coin${n === 1 ? "" : "s"}`, winner: n === best };
        }),
      );
    }
    for (const c of coins) c.holder.rotation.y += dt * 3;
    if (!finish && now - lastSave > 500) {
      lastSave = now;
      for (const [id, a] of avatars) saved[id] = [+a.mesh.position.x.toFixed(2), +a.mesh.position.z.toFixed(2)];
      room.saveState({ pos: saved });
    }
    renderer.render(scene, camera);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(raf);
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


export const testGame: Game = {
  id: "test-game",
  title: "Test Game",
  blurb: "Collect all the coins before your friends do. The lobby is the arena: warm up while you wait.",
  // The lobby is the same arena and stick as the round; the round restarts positions and adds coins.
  // one stick, so it sits on the right thumb
  lobby: { host: (root, room) => arena(root, room), controller: controls({ sticks: ["move"] }) },
  play: { host: (root, room, finish) => arena(root, room, finish), controller: controls({ sticks: ["move"] }) },
};
