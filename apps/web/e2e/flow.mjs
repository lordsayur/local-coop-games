// End-to-end check of the whole game flow (same setup as join.mjs; dev server only, it uses the
// __lcg test hook): names, ready, cancelled countdown, countdown, round,
// pounce, a chicken in a coop, summary, play again. Screenshots land in $SHOTS (default /tmp/e2e) for a human to look at.
import { chromium } from "playwright";
import assert from "node:assert/strict";

const APP = process.env.APP ?? "http://localhost:5173/?peer=localhost:9000";
const SHOTS = process.env.SHOTS ?? "/tmp/e2e";
const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const host = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  host.on("pageerror", (e) => errors.push(e.message));
  await host.goto(`${APP}#/host/ayam-rush`);
  await host.waitForFunction(() => document.querySelector(".status")?.textContent === "Scan to join");
  const url = await host.textContent(".url");
  await host.screenshot({ path: `${SHOTS}/1-lobby-empty.png` });

  const phones = [];
  for (const [name] of [["Alice"], ["<b>Bob</b>"]]) {
    // a real phone, sideways: touch, mobile, landscape
    const ctx = await b.newContext({ viewport: { width: 780, height: 390 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url);
    await page.waitForSelector(".ready");
    // real key presses (not fill): a regression once cancelled every keystroke in this field
    await page.click(".name");
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type(name);
    await page.press(".name", "Enter");
    phones.push(page);
  }
  const [alice, bob] = phones;
  await host.waitForFunction(() => document.querySelectorAll(".players li").length === 2);
  await host.waitForFunction(() => [...document.querySelectorAll(".players .name")].map((e) => e.textContent).join() === "Alice,<b>Bob</b>");
  assert.equal(await host.locator(".players b").count(), 0, "player name was rendered as HTML");
  assert.equal(await alice.inputValue(".name"), "Alice");
  assert.equal(await alice.textContent("#app header .title"), "Ayam Rush", "the name must not be repeated in the header");
  await alice.screenshot({ path: `${SHOTS}/2-phone-lobby.png` });
  // portrait phone: the controller is covered by "turn your phone"; sideways it is not
  assert.equal(await alice.locator(".rotate").isVisible(), false, "rotate screen shown in landscape");
  await alice.setViewportSize({ width: 390, height: 780 });
  await alice.waitForSelector(".rotate", { state: "visible" });
  await alice.screenshot({ path: `${SHOTS}/2b-phone-portrait.png` });
  await alice.setViewportSize({ width: 780, height: 390 });
  await alice.waitForSelector(".rotate", { state: "hidden" });

  // ready up: nothing starts until everyone is ready
  await alice.click(".ready");
  await host.waitForFunction(() => document.querySelector(".status")?.textContent === "1/2 ready");
  // ready: the controller steps aside and one Unready button is all that is left, until the game starts
  await alice.waitForSelector(".unready", { state: "visible" });
  assert.equal(await alice.locator(".stick").isVisible(), false, "controller must hide once ready");
  assert.equal(await alice.locator("header .ready").isVisible(), false);
  await alice.screenshot({ path: `${SHOTS}/3b-phone-ready.png` });
  await host.screenshot({ path: `${SHOTS}/3-lobby-1-ready.png` });
  await bob.click(".ready");
  await alice.waitForFunction(() => /Starting in \d/.test(document.querySelector(".hint")?.textContent ?? ""));
  await host.waitForSelector(".count:not([hidden])");

  // "unready" stops the countdown
  await alice.click(".unready");
  await alice.waitForSelector(".stick", { state: "visible" });
  await host.waitForSelector(".count", { state: "hidden" });
  await host.waitForFunction(() => document.querySelector(".status")?.textContent === "1/2 ready");

  // ready again: countdown runs out and the round starts
  await alice.click(".ready");
  await host.waitForSelector(".hud", { timeout: 60000 });
  await alice.waitForSelector(".stick");
  await alice.screenshot({ path: `${SHOTS}/5a-phone-playing.png` });
  await host.screenshot({ path: `${SHOTS}/5-playing.png` });
  assert.equal(await host.locator(".panel").isVisible(), false, "join panel should hide during the round");
  // the game is the whole page: no header, only the timer; Stop comes up while the mouse moves, then goes again
  const box = await host.locator(".stage").boundingBox();
  assert.deepEqual([box.x, box.y, box.width, box.height], [0, 0, 1280, 720], "the round must fill the page");
  assert.equal(await host.locator(".brand").isVisible(), false, "header shown during the round");
  assert.equal(await host.locator(".clock").isVisible(), true);
  const stopOpacity = (v) => host.waitForFunction((v) => getComputedStyle(document.querySelector(".stop")).opacity === v, v);
  await stopOpacity("0");
  await host.mouse.move(600, 400);
  await host.mouse.move(620, 420);
  await stopOpacity("1");
  await host.screenshot({ path: `${SHOTS}/5c-stop.png` });
  await stopOpacity("0");

  const ids = await Promise.all(phones.map((p) => p.evaluate(() => localStorage.getItem("lcg-device"))));
  const lcg = (f, ...a) => host.evaluate(([f, a]) => window.__lcg[f](...a), [f, a]);
  // pounce: a tap on the phone's button throws the avatar into a dive, which ends flat on the floor and then stands up
  const btn = await alice.locator('.pad-btn[aria-label="Pounce"]').boundingBox();
  await alice.touchscreen.tap(btn.x + btn.width / 2, btn.y + btn.height / 2);
  await host.waitForFunction((id) => ["dive", "prone"].includes(window.__lcg.state(id)), ids[0], { timeout: 8000 });
  await host.waitForFunction((id) => window.__lcg.state(id) === "walk", ids[0], { timeout: 12000 });

  // Stop game mid-round: back to the lobby, nobody ready
  await host.mouse.move(640, 300);
  await host.click(".stop");
  await host.waitForFunction(() => document.querySelector(".status")?.textContent === "0/2 ready");
  assert.equal(await host.locator(".stop").isVisible(), false);
  assert.equal(await host.locator(".brand").isVisible(), true, "the header comes back in the lobby");
  await alice.click(".ready");
  await phones[1].click(".ready");
  await host.waitForSelector(".hud", { timeout: 60000 });
  assert.equal(await host.locator(".hud .team").count(), 2, "one row per coop");
  assert.equal(await host.textContent(".hud small"), "Chickens loose: 19");

  // Alice (seat 0, team Biru, west) walks a chicken into her coop: it is locked in and scores
  await lcg("give", ids[0], 0);
  await lcg("teleport", ids[0], -9.7, -12.5); // inside the west coop (PENS[0] in ayam-map.ts)
  await host.waitForFunction(() => document.querySelector(".hud small")?.textContent === "Chickens loose: 18");
  assert.deepEqual(await lcg("score"), [1, 0]);
  await host.screenshot({ path: `${SHOTS}/5b-coop.png` });
  assert.equal(await host.locator(".over").isVisible(), false, "the round must not end while chickens and time remain");
  await host.evaluate(() => window.__lcg.warp(200));
  await host.waitForSelector(".over:not([hidden])");
  assert.equal(await host.textContent(".summary h2"), "Team Biru wins! 1 to 0");
  assert.match((await host.$$eval(".summary li", (l) => l.map((x) => x.textContent)))[0], /^Alice1 caught/);
  await alice.waitForFunction(() => document.querySelector(".note")?.textContent?.startsWith("Game over"));
  await host.screenshot({ path: `${SHOTS}/6-summary.png` });
  // the name stays editable after the game; Ready does not
  assert.equal(await alice.locator(".name").isVisible(), true);
  assert.equal(await alice.locator(".ready").isVisible(), false);

  // play again: same players, same names, everyone has to ready up again
  await host.click("text=Play again");
  await host.waitForSelector(".panel", { state: "visible" });
  await host.waitForFunction(() => document.querySelector(".status")?.textContent === "0/2 ready");
  await alice.waitForFunction(() => document.querySelector(".ready")?.textContent === "Ready");
  assert.equal(await alice.inputValue(".name"), "Alice");
  assert.deepEqual(errors, []);
  console.log("ok: names, ready, cancel, countdown, pounce, coop, summary, time limit, play again");
} finally {
  await b.close();
}
