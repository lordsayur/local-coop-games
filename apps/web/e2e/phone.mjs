// The phone controller, held any way (after `npm run build`; no 3D page, so it is quick):
//   npx playwright install webkit && node apps/web/e2e/phone.mjs
// Android (Chromium) and iPhone (WebKit): always landscape, directions right in both positions, no zoom,
// everything on screen, nothing left pressed, still playable once ready. SHOTS=dir saves pictures.
import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { start } from "../../desktop/server.mjs";

// iPhones, and Androids with "force enable zoom", ignore the viewport tag's zoom limits: test without them
const site = mkdtempSync(join(tmpdir(), "lcg-phone-"));
cpSync(fileURLToPath(new URL("../dist", import.meta.url)), site, { recursive: true });
const html = readFileSync(join(site, "index.html"), "utf8").replace("maximum-scale=1.0, user-scalable=no, ", "");
assert.ok(!html.includes("user-scalable"));
writeFileSync(join(site, "index.html"), html);
const s = await start(site, 8796);
const origin = `http://localhost:${s.port}`;

/** A big screen without the picture: one room for one phone, keeping what the phone sends. */
async function room(code, game) {
  const got = [];
  const ws = new WebSocket(`${origin.replace("http", "ws")}/relay/${code}`, { headers: { Origin: origin } });
  await new Promise((r) => (ws.onopen = r));
  ws.send(JSON.stringify({ host: "k".repeat(32) }));
  const h = { got, ready: false, say: (d) => ws.send(JSON.stringify({ c: h.c, d })), close: () => ws.close() };
  h.state = (more = {}) => h.say({ t: "state", phase: "lobby", secs: 0, name: "Aminah", ready: h.ready, inRound: false, ...more });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.d?.token) {
      h.c = m.c;
      h.say({ t: "welcome", game, index: 0, color: "#ff5d5d" });
      h.state();
      if (game === "panjat-kelapa") h.say({ t: "out", d: { limbs: ["lh", "rh", "lf", "rf"] } });
    } else if (m.d?.t === "in") got.push(m.d.d);
    else if (m.d?.t === "ready") (h.ready = m.d.ready), h.state();
  };
  return h;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Two fingers moving apart; returns the zoom it caused. (CDP's synthesizePinchGesture never zooms headless.) */
async function pinch(ctx, page, { width, height }) {
  const cdp = await ctx.newCDPSession(page);
  const at = (k) => [{ x: width / 2, y: height / 2 - k, id: 1 }, { x: width / 2, y: height / 2 + k, id: 2 }];
  const send = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  await send("touchStart", at(20));
  for (let k = 30; k <= height / 2 - 20; k += 10) await send("touchMove", at(k)), await sleep(16);
  await send("touchEnd", []);
  await sleep(200);
  return page.evaluate(() => visualViewport.scale);
}
const browsers = { android: await chromium.launch(), iphone: await webkit.launch() };
const sizes = { upright: { width: 390, height: 700 }, sideways: { width: 780, height: 340 }, small: { width: 320, height: 520 } };
let n = 0;
try {
  // the pinch is a real one: an ordinary page zooms
  const plain = await browsers.android.newContext({ viewport: sizes.upright, isMobile: true, hasTouch: true });
  const page0 = await plain.newPage();
  await page0.goto("data:text/html,<meta name=viewport content='width=device-width'>hi");
  assert.ok((await pinch(plain, page0, sizes.upright)) > 1.5, "the test's pinch does not zoom anything");
  await plain.close();

  for (const [os, b] of Object.entries(browsers))
    for (const [hold, viewport] of Object.entries(sizes))
      for (const game of ["ayam-rush", "tambang-rush", "panjat-kelapa"]) {
        const at = `${os} ${hold} ${game}`;
        const code = `TST${"ABCDEFGHJK"[Math.floor(n / 8)]}${"23456789"[n++ % 8]}`;
        const host = await room(code, game);
        const ctx = await b.newContext({ viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
        const page = await ctx.newPage();
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        await page.goto(`${origin}/#/play/${code}`);
        const pads = game === "panjat-kelapa" ? ".limb" : ".stick, .pad-btn";
        const one = game === "panjat-kelapa" ? '[data-limbs="lh"]' : ".stick";
        await page.waitForSelector(one, { timeout: 15000 });

        // landscape for the player: the deck is wider than tall, every control is on the screen, none on another
        const fits = async (when) => {
          await sleep(150);
          if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${at.replaceAll(" ", "-")}-${when}.png` });
          const look = await page.evaluate((pads) => {
            const deck = document.querySelector(".deck");
            const seen = [...document.querySelectorAll(`${pads}, header .title, header .ready, header .unready, .who`)].filter((e) => e.offsetParent !== null || e.getClientRects().length);
            return {
              w: deck.clientWidth,
              h: deck.clientHeight,
              wide: document.documentElement.scrollWidth,
              boxes: seen.map((e) => {
                const r = e.getBoundingClientRect();
                return [e.className, r.left, r.top, r.right, r.bottom];
              }),
            };
          }, pads);
          assert.ok(look.w > look.h, `${at} ${when}: not landscape ${look.w}x${look.h}`);
          assert.ok(look.wide <= viewport.width, `${at} ${when}: the page is ${look.wide} wide, it could scroll or zoom`);
          for (const [c, l, t, r, btm] of look.boxes) assert.ok(l >= -1 && t >= -1 && r <= viewport.width + 1 && btm <= viewport.height + 1, `${at} ${when}: ${c} off screen ${[l, t, r, btm].map(Math.round)}`);
          look.boxes.forEach((a, i) => look.boxes.slice(i + 1).forEach((c) => assert.ok(a[3] <= c[1] + 1 || c[3] <= a[1] + 1 || a[4] <= c[2] + 1 || c[4] <= a[2] + 1, `${at} ${when}: ${a} over ${c}`)));
        };
        await fits("lobby");
        // before the first tap: full screen, which a tap brings, cannot be zoomed anyway
        if (os === "android") assert.equal(await pinch(ctx, page, viewport), 1, `${at}: pinched`);

        // the thumb moves to the PLAYER's right: that is down the glass when the phone is upright
        const right = hold === "sideways" ? [1, 0] : [0, 1];
        const id = game === "panjat-kelapa" ? "lh" : "move";
        const drag = (type, k, pointerId = 7) =>
          page.evaluate(
            ([type, k, right, pointerId, sel]) => {
              const el = document.querySelector(sel);
              el.setPointerCapture = () => {}; // a scripted pointer cannot be captured
              const r = (window.__r ??= el.getBoundingClientRect());
              el.dispatchEvent(new PointerEvent(type, { pointerId, pointerType: "touch", bubbles: true, clientX: (r.left + r.right) / 2 + right[0] * k, clientY: (r.top + r.bottom) / 2 + right[1] * k }));
            },
            [type, k, right, pointerId, one],
          );
        const last = () => host.got.at(-1)?.[id];
        const goesRight = (when) => assert.ok(last()?.x > 0.4 && Math.abs(last().y) < 0.1, `${at}: ${when}: right came out as ${JSON.stringify(last())}`);
        const free = id === "move" ? { x: 0, y: 0 } : false;
        await drag("pointerdown", 0);
        await drag("pointermove", 60);
        await sleep(120);
        goesRight("lobby");
        if (id === "move") {
          await drag("pointerdown", -60, 8); // a palm on the stick changes nothing
          await sleep(80);
          goesRight("second finger");
        }
        await drag("lostpointercapture", 60); // the system took the finger away
        await sleep(120);
        assert.deepEqual(last(), free, `${at}: left pressed`);

        // ready: play on, and a thumb that is down when the round starts goes on working
        await page.tap("header .ready");
        await page.waitForSelector("header .unready", { state: "visible" });
        await fits("ready");
        await page.evaluate(() => delete window.__r);
        await drag("pointerdown", 0);
        await drag("pointermove", 60);
        await sleep(120);
        goesRight("ready");
        host.state({ phase: "countdown", secs: 3 });
        await page.waitForFunction(() => document.querySelector(".title").textContent === "Starting in 3…");
        host.state({ phase: "playing", inRound: true });
        await page.waitForSelector("header .unready", { state: "hidden" });
        host.got.length = 0; // the new round knows nothing yet
        await sleep(700);
        if (id === "move") goesRight("held into the round");
        await drag("pointermove", 70);
        await sleep(120);
        goesRight("round");
        await drag("pointerup", 70);
        await sleep(120);
        assert.deepEqual(last(), free, `${at}: left pressed in the round`);
        host.ready = false;
        host.state();
        await page.waitForSelector("header .ready", { state: "visible" });

        // the name field stands the way the keyboard does
        if (hold !== "sideways") {
          const upright = async () => page.evaluate(() => { const r = document.querySelector(".who").getBoundingClientRect(); return r.width > r.height; });
          await page.focus(".name");
          assert.equal(await upright(), true, `${at}: typing sideways`);
          await page.evaluate(() => document.activeElement.blur());
          assert.equal(await upright(), false, `${at}: not turned back`);
        }
        // no zoom: a real pinch and a double tap (Chromium can make them), the event iPhones send (WebKit)
        if (os === "android") {
          const mid = { x: viewport.width / 2, y: viewport.height / 2 };
          await page.touchscreen.tap(mid.x, mid.y);
          await page.touchscreen.tap(mid.x, mid.y);
          await sleep(300);
          assert.equal(await page.evaluate(() => visualViewport.scale), 1, `${at}: double tap zoomed`);
          assert.ok(await page.evaluate(() => !!document.fullscreenElement), `${at}: a tap did not go full screen`);
        } else {
          const refused = await page.evaluate(() => !document.querySelector(".deck").dispatchEvent(new Event("gesturestart", { bubbles: true, cancelable: true })));
          assert.ok(refused, `${at}: pinch not refused`);
        }
        assert.deepEqual(errors, [], at);
        await ctx.close();
        host.close();
      }
  console.log(`ok: ${n} phones: landscape, on screen, directions, second finger, lost finger, ready and into the round, name field, no zoom, full screen`);
} finally {
  await Promise.all(Object.values(browsers).map((b) => b.close()));
  s.close();
  rmSync(site, { recursive: true });
}
process.exit(0);
