// Films each game for the home page: apps/web/public/previews/<game-id>.gif. Re-run it (and commit the GIFs) whenever a
// game's look changes in a way a visitor would notice; the home page shows these instead of a bare description.
// Needs the Storybook dev server (`npm run storybook -w @local-coop-games/web`) and ffmpeg (the devcontainer has both).
//   [SB=http://127.0.0.1:6006] [KEEP=1] node apps/web/e2e/previews.mjs [game-id]
// Software GL draws a few frames a second, so the page's clock is faked: every output frame is ONE game frame of 100 ms,
// drawn at full quality (`?full`), then screenshotted. The players are steered through the same hooks the stories use.
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

os.setPriority(19);
const SB = process.env.SB ?? "http://127.0.0.1:6006";
const OUT = new URL("../public/previews/", import.meta.url).pathname;
const FPS = 10; // GIF frame rate = 1000 / STEP
const STEP = 1000 / FPS;
const WIDTH = 480;
const only = process.argv[2];
const SECS = Number(process.env.SECS) || 0; // a shorter run while tuning a driver

// Each driver runs in the page once per frame: `t` = seconds since filming began. Phones are `scene.pads`.
// A button is held for a whole frame or more: `hold(pad, label, on)` (Pad.tap waits on a real timer, which is frozen here).
const prelude = `
  const { pads } = document.querySelector(".sb-scene").scene, h = window.__lcg;
  const down = (window.__down ??= new Set());
  const hold = (p, label, on) => { const k = p.player.id + label; if (on && !down.has(k)) (down.add(k), p.down(label)); if (!on && down.has(k)) (down.delete(k), p.up(label)); };
  const near = (list, x, z, f = () => true) => list.filter(f).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
  const go = (p, x, z, tx, tz, k = 1) => { const d = Math.hypot(tx - x, tz - z) || 1; p.stick(0, ((tx - x) / d) * k, ((tz - z) / d) * k); return d; };
`;
const GAMES = {
  // everyone runs for the nearest coin and jumps now and then
  "coin-clash": {
    story: "coin-clash--free-for-all",
    ready: "window.__lcg && window.__lcg.coins().length > 0",
    secs: 7,
    drive: `${prelude}
      pads.forEach((p, i) => {
        const id = p.player.id, [x, , z] = h.pos(id);
        const c = near(h.coins(), x, z, (c) => c.up);
        if (c) go(p, x, z, c.x, c.z);
        hold(p, "Jump", (t * 1 + i * 0.4) % 1.7 < 0.25);
      });`,
  },
  // chase the nearest loose chicken, pounce when close, carry it home
  "ayam-rush": {
    story: "ayam-rush--round",
    ready: "window.__lcg && window.__lcg.dressed()",
    secs: 9,
    drive: `${prelude}
      const coop = [[-6.6, 0], [6.6, 0]]; // PENS in ayam-map.ts
      const taken = new Set();
      // staging: each team starts 6 m out from its own coop gate, a chicken 1.2 m ahead, between the players and the gate,
      // so a catch, a carry and a point all fit in the clip
      if (t === 0) {
        const n = [0, 0];
        pads.forEach((p, i) => {
          const id = p.player.id, tm = h.team(id), [cx, cz] = coop[tm], s = tm ? 1 : -1, x = cx + s * 6, z = cz + (n[tm]++ - 1.5) * 1.5;
          h.teleport(id, x, z);
          h.face(id, (-s * Math.PI) / 2);
          h.park(i, x - s * 1.2, z, 0); // awake, 1.2 m ahead (as in the PounceDrill story)
        });
      }
      pads.forEach((p) => {
        const id = p.player.id, [x, , z] = h.pos(id);
        if (h.holding(id)) {
          const [cx, cz] = coop[h.team(id)], out = h.team(id) ? 1 : -1, lined = Math.abs(z - cz) < 0.5; // line up with the gate first: lanterns and fence stand either side of it
          go(p, x, z, lined ? cx : cx + out * 3.9, cz);
          return hold(p, "Pounce", false);
        }
        const c = near(h.hens(), x, z, (c) => c.state === "loose" && !taken.has(c));
        if (!c) return p.rest(0);
        taken.add(c);
        const d = go(p, x, z, c.x, c.z);
        hold(p, "Pounce", d < 5 && !h.aim(id)?.hit); // aim, and let go when the ring lights up
      });`,
  },
  // climb in cycles, one limb off the bark at a time: left foot, right foot, left hand, right hand
  "panjat-kelapa": {
    story: "panjat-kelapa--round",
    ready: "window.__lcg",
    secs: 8,
    drive: `${prelude}
      const order = ["lf", "rf", "lh", "rh"], P = 2, DRAG = 0.35; // DRAG: panjat-kelapa.ts
      pads.forEach((p, i) => {
        const l = ["lh", "rh", "lf", "rf"][i], f = (((t - order.indexOf(l) * (P / 4)) % P) + P) % P;
        if (f < 0.3) p.limb(l, l[1] === "h" ? DRAG : 0, -0.7 * DRAG * Math.min(1, f / 0.2)); else p.letgo(l);
      });`,
  },
  // collect a fare: nearest waiting passenger, then their landing; ease off beside the berth so the boat can stop
  "tambang-rush": {
    story: "tambang-rush--teams",
    ready: "window.__lcg && window.__lcg.custs().length > 0",
    secs: 8,
    drive: `${prelude}
      const berth = h.tambing(), taken = new Set();
      // staging: every boat starts with a fare for one of the nearer berths, so each trip ends inside the clip
      if (t === 0) pads.forEach((p, i) => { const b = h.boat(p.player.id); h.give(p.player.id, berth.map((v) => [v.place, Math.hypot(v.x - b.x, v.z - b.z)]).filter(([, d]) => d > 18).sort((a, c) => a[1] - c[1])[i % 3][0]); });
      pads.forEach((p) => {
        const id = p.player.id, b = h.boat(id);
        let to = b.riders.length ? near(berth, b.x, b.z, (v) => v.place === b.riders[0]) : null; // either tambing of the place will do
        if (!to) {
          const c = near(h.custs(), b.x, b.z, (c) => c.state === "wait" && !taken.has(c.at));
          if (c) (taken.add(c.at), (to = berth[c.at]));
        }
        if (!to) return p.rest(0);
        const d = Math.hypot(to.x - b.x, to.z - b.z);
        if (d < 2) p.rest(0); else go(p, b.x, b.z, to.x, to.z, Math.max(0.2, Math.min(1, d / 10)));
      });`,
  },
  // two pairs with crossed strings: one of each pair keeps its string running and cuts the other
  kikik: {
    story: "kikik--round",
    ready: "window.__lcg",
    secs: 8,
    drive: `${prelude}
      const ids = pads.map((p) => p.player.id);
      if (t === 0) {
        h.wind([[-0.7, 5], [0.7, 6], [0.7, 8]]); // low blows left, the rest right: 10 m and 16 m of string lean apart
        ids.forEach((id, i) => { h.safe(id, 0); h.len(id, i % 2 ? 15 : 10.5); h.thin(id, i % 2 ? 1 : i ? 0.6 : 0.4); h.place(id, [-4, -9, 8, 3][i], i < 2 ? 3 : 1); });
      }
      pads.forEach((p, i) => {
        const f = h.flier(ids[i]);
        if (i % 2 === 0) return p.stick(0, 0.25 * Math.sin(t * 2 + i), 0);
        const touching = h.touches().some((c) => c.a === ids[i] || c.b === ids[i]);
        const out = f.len > 24 ? false : f.len < 14 ? true : down.has(ids[i] + "Let out");
        hold(p, "Let out", touching && out);
        hold(p, "Pull in", touching && !out);
      });`,
  },
};

// A fake clock: performance.now and requestAnimationFrame stand still until `__vt.step(ms)` moves them one frame.
const clock = () => {
  const real = performance.now.bind(performance);
  const realRaf = window.requestAnimationFrame.bind(window);
  let on = false;
  let now = 0;
  let id = 0;
  let queue = new Map();
  performance.now = () => (on ? now : real());
  window.requestAnimationFrame = (cb) => (on ? (queue.set(++id, cb), id) : realRaf(cb));
  window.cancelAnimationFrame = (i) => void queue.delete(i);
  window.__vt = {
    start() {
      now = real();
      on = true;
    },
    step(ms) {
      now += ms;
      const run = [...queue.values()];
      queue = new Map();
      for (const cb of run) cb(now);
    },
  };
};

const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--num-raster-threads=2"] });
const work = mkdtempSync(path.join(os.tmpdir(), "previews-"));
mkdirSync(OUT, { recursive: true });
let failed = 0;
for (const [id, g] of Object.entries(GAMES)) {
  if (only && id !== only) continue;
  const page = await b.newPage({ viewport: { width: 960, height: 790 } }); // the host view is 16:9 at (height - 250) * 16/9 = 960 wide
  try {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(clock);
    await page.goto(`${SB}/iframe.html?id=${g.story}&viewMode=story&full`);
    await page.waitForFunction(g.ready, null, { timeout: 240_000, polling: 500 });
    await page.waitForTimeout(4000); // models and textures stream in after the round starts
    await page.evaluate(() => window.__vt.start());
    await page.waitForTimeout(1500); // every loop is back on the fake clock
    const host = page.locator(".sb-host");
    const frames = path.join(work, id);
    mkdirSync(frames);
    const n = (SECS || g.secs) * FPS;
    for (let i = 0; i < n; i++) {
      // a drive error means the game is in a state the script did not expect: say so, do not film nonsense
      await page.evaluate(([code, t, ms]) => (new Function("t", code)(t), window.__vt.step(ms)), [g.drive, i / FPS, STEP]);
      await host.screenshot({ path: path.join(frames, `${String(i).padStart(3, "0")}.png`), timeout: 180_000 });
      if (i % 10 === 9) console.log(`${id}: ${i + 1}/${n}`, process.env.LOG ? JSON.stringify(await page.evaluate(process.env.LOG)) : ""); // LOG="<expression>": watch the game while tuning a driver
    }
    if (errors.length) throw new Error(errors.join("; "));
    // one palette for the whole clip (smaller file, no flicker), ordered dither: gradients and sky stay smooth
    execFileSync(
      "ffmpeg",
      ["-y", "-v", "error", "-framerate", String(FPS), "-i", path.join(frames, "%03d.png"), "-filter_complex",
        `scale=${WIDTH}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
        "-loop", "0", path.join(OUT, `${id}.gif`)],
      { stdio: "inherit" },
    );
    console.log(`ok   ${id}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${id}: ${e.message ?? e}`);
  }
  await page.close();
}
await b.close();
if (process.env.KEEP) writeFileSync(path.join(work, "dir"), work), console.log(`frames kept in ${work}`);
else rmSync(work, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
