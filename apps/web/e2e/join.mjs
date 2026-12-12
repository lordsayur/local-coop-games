// End-to-end check: a "TV" page opens a room, a "phone" page joins from the QR link, drives
// the stick, and a drop is noticed. Session rules (reconnect, reload, new session): session.mjs. Needs a PeerJS server and the dev server running:
//   npm run peer-server -w @local-coop-games/web &  npm run dev &
//   npm i --no-save playwright && npx playwright install chromium
//   node apps/web/e2e/join.mjs
import { chromium } from "playwright";
import assert from "node:assert/strict";

const APP = process.env.APP ?? "http://localhost:5173/?peer=localhost:9000";
const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const host = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  host.on("pageerror", (e) => errors.push(e.message));
  await host.goto(`${APP}#/host/test-game`);
  await host.waitForFunction(() => document.querySelector(".status")?.textContent === "Scan to join");

  const phone = await (await b.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true })).newPage();
  await phone.goto(await host.textContent(".url"));
  await host.waitForSelector(".players li");
  assert.equal(await phone.textContent("header"), "Player 1");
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
  assert.deepEqual(errors, []);
  console.log("ok: join, move, drop shown");
} finally {
  await b.close();
}
