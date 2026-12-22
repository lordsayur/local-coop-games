// End-to-end check: a "TV" page opens a room, a "phone" page joins from the QR link, drives
// the stick, and a drop is noticed, both a closed page and a crash. Session rules (reconnect, reload, new session): session.mjs. Needs a PeerJS server and the dev server running:
//   npm run peer-server -w @local-coop-games/web &  npm run dev &
//   npm i --no-save playwright && npx playwright install chromium
//   node apps/web/e2e/join.mjs
import { chromium } from "playwright";
import assert from "node:assert/strict";

const APP = process.env.APP ?? "http://localhost:5173/?peer=localhost:9000";
const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  // small: software GL stalls a big 3D page for longer than the waits below
  const host = await b.newPage({ viewport: { width: 640, height: 360 } });
  const errors = [];
  host.on("pageerror", (e) => errors.push(e.message));
  await host.goto(`${APP}#/host/coin-clash`);
  await host.waitForFunction(() => document.querySelector(".status")?.textContent === "Scan to join");

  const phone = await (await b.newContext({ viewport: { width: 780, height: 390 }, hasTouch: true })).newPage();
  await phone.goto(await host.textContent(".url"));
  await host.waitForSelector(".players li");
  assert.equal(await phone.inputValue(".name"), "Player 1");
  // same machine, no STUN/TURN: must be reported as a direct LAN path, not "…" or relay
  await host.waitForSelector(".route.LAN", { timeout: 15000 });

  const before = await host.screenshot();
  await phone.keyboard.down("ArrowRight");
  await host.waitForTimeout(1000);
  assert.ok(!before.equals(await host.screenshot()), "avatar did not move");
  await phone.keyboard.up("ArrowRight");

  await phone.close({ runBeforeUnload: true });
  // the seat is held for a grace period (see session.mjs); it shows as reconnecting at once
  await host.waitForSelector(".players li.away", { timeout: 10000 });

  // a phone that dies without a goodbye (battery, WiFi) is noticed too, after the browser gives the connection up (~15 s)
  const doomed = await (await b.newContext()).newPage();
  await doomed.goto(await host.textContent(".url"));
  await host.waitForSelector(".players li:not(.away)");
  await host.waitForTimeout(1500);
  (await doomed.context().newCDPSession(doomed)).send("Page.crash").catch(() => {});
  await host.waitForFunction(() => document.querySelectorAll(".players li.away").length === 2, null, { timeout: 45000 });
  assert.deepEqual(errors, []);
  console.log("ok: join, move, drop shown, crash shown");
} finally {
  await b.close();
}
