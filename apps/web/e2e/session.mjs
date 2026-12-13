// End-to-end check of the session rules (same setup as join.mjs):
//  1. a phone that closes and reopens gets its seat back: no zombie, no new player
//  2. a host reload keeps the room code, seats and positions; the phone reconnects by itself
//  3. "New session" gives a new code and tells the phone the session ended
//  4. leaving for the main page ends the session too; seats are never timed out
import { chromium } from "playwright";
import assert from "node:assert/strict";

const APP = process.env.APP ?? "http://localhost:5173/?peer=localhost:9000";
const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const players = (host) => host.$$eval(".players li", (l) => l.map((x) => x.textContent));
try {
  const host = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  host.on("pageerror", (e) => errors.push(e.message));
  await host.goto(`${APP}#/host/coin-clash`);
  await host.waitForFunction(() => document.querySelector(".status")?.textContent === "Scan to join");
  const code = await host.textContent(".code");
  const url = await host.textContent(".url");

  // two phones, separate storage = separate device tokens
  const ctxA = await b.newContext({ viewport: { width: 780, height: 390 } });
  const ctxB = await b.newContext({ viewport: { width: 780, height: 390 } });
  let a = await ctxA.newPage();
  const bb = await ctxB.newPage();
  await a.goto(url);
  await host.waitForSelector(".players li");
  await bb.goto(url);
  await host.waitForFunction(() => document.querySelectorAll(".players li").length === 2);
  const nameOf = (page) => page.inputValue(".name");
  assert.equal(await nameOf(a), "Player 1");
  assert.equal(await nameOf(bb), "Player 2");

  // 1. phone A closes, then reopens the link: still 2 players, A is Player 1 again
  await a.close({ runBeforeUnload: true });
  await host.waitForSelector(".players li.away");
  a = await ctxA.newPage();
  await a.goto(url);
  await a.waitForFunction(() => document.querySelector(".name")?.value === "Player 1");
  await host.waitForFunction(() => document.querySelectorAll(".players li").length === 2 && !document.querySelector(".away"));
  assert.equal((await players(host)).length, 2, "zombie player left behind");

  // walk Player 1 up (open floor from the spawn), remember where they stand
  const pos = async () => host.evaluate(() => Object.values(JSON.parse(localStorage.getItem("lcg-session-coin-clash")).state.pos)[0][1]);
  await a.keyboard.down("ArrowUp");
  await host.waitForTimeout(1000);
  await a.keyboard.up("ArrowUp");
  await host.waitForTimeout(800);
  const x1 = await pos();
  assert.ok(x1 < 10, `avatar did not move (z=${x1})`); // spawns on the front edge, z 10.8

  // 2. host reload: same code, phones reconnect to their old seats, avatars stay where they were
  await host.reload();
  await host.waitForFunction(() => document.querySelector(".status")?.textContent === "Scan to join", null, { timeout: 20000 });
  assert.equal(await host.textContent(".code"), code, "code changed on reload");
  await host.waitForFunction(() => document.querySelectorAll(".players li").length === 2 && !document.querySelector(".away"), null, { timeout: 30000 });
  assert.equal(await nameOf(bb), "Player 2");
  await host.waitForTimeout(1500);
  const x2 = await pos();
  assert.ok(Math.abs(x2 - x1) < 0.5, `position reset on reload (${x1} -> ${x2})`);

  // 3. new session: new code, phones told it is over
  await host.click(".new");
  await host.waitForFunction((old) => document.querySelector(".status")?.textContent === "Scan to join" && document.querySelector(".code")?.textContent !== old, code, { timeout: 20000 });
  await a.waitForFunction(() => document.querySelector("#app header .title")?.textContent?.startsWith("Session ended"));
  assert.equal((await players(host)).length, 0);

  // 4. a phone joins the new session, then the host goes to the main page and back
  const code2 = await host.textContent(".code");
  await a.goto(await host.textContent(".url"));
  await host.waitForSelector(".players li");
  await host.evaluate(() => (location.hash = "#/"));
  await a.waitForFunction(() => document.querySelector("#app header .title")?.textContent?.startsWith("Session ended"));
  await host.evaluate(() => (location.hash = "#/host/coin-clash"));
  await host.waitForFunction((old) => document.querySelector(".status")?.textContent === "Scan to join" && document.querySelector(".code")?.textContent !== old, code2, { timeout: 20000 });
  assert.equal((await players(host)).length, 0);
  assert.deepEqual(errors, []);
  console.log("ok: rejoin keeps seat, reload keeps session, new session and main page end it");
} finally {
  await b.close();
}
