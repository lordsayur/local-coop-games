// End-to-end check of the whole game flow (same setup as join.mjs; dev server only, it uses the
// __lcg test hook to put players on coins): names, ready, cancelled countdown, countdown, round,
// summary, play again. Screenshots land in $SHOTS (default /tmp/e2e) for a human to look at.
import { chromium } from "playwright";
import assert from "node:assert/strict";

const APP = process.env.APP ?? "http://localhost:5173/?peer=localhost:9000";
const SHOTS = process.env.SHOTS ?? "/tmp/e2e";
const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const host = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  host.on("pageerror", (e) => errors.push(e.message));
  await host.goto(`${APP}#/host/coin-clash`);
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
  assert.equal(await alice.textContent("#app header"), "Coin Clash", "the name must not be repeated in the header");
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
  await alice.waitForFunction(() => document.querySelector(".ready")?.textContent === "Wait, not ready");
  await host.screenshot({ path: `${SHOTS}/3-lobby-1-ready.png` });
  await bob.click(".ready");
  await host.waitForSelector(".count:not([hidden])");
  await host.screenshot({ path: `${SHOTS}/4-countdown.png` });
  assert.match(await alice.textContent(".hint"), /Starting in \d/);

  // "wait" stops the countdown
  await alice.click(".ready");
  await host.waitForSelector(".count", { state: "hidden" });
  await host.waitForFunction(() => document.querySelector(".status")?.textContent === "1/2 ready");

  // ready again: countdown runs out and the round starts
  await alice.click(".ready");
  await host.waitForSelector(".hud", { timeout: 15000 });
  await alice.waitForSelector(".stick");
  await host.screenshot({ path: `${SHOTS}/5-playing.png` });
  assert.equal(await host.locator(".panel").isVisible(), false, "join panel should hide during the round");

  const ids = await Promise.all(phones.map((p) => p.evaluate(() => localStorage.getItem("lcg-device"))));
  // jump: a tap on the phone's button lifts the avatar, then gravity lands it again
  const jumper = await alice.locator(".pad-btn").boundingBox();
  await alice.touchscreen.tap(jumper.x + jumper.width / 2, jumper.y + jumper.height / 2);
  await host.waitForFunction((id) => window.__lcg.y(id) > 0.5, ids[0], { timeout: 2000 });
  await host.waitForFunction((id) => window.__lcg.y(id) === 0, ids[0], { timeout: 3000 });

  // Stop game mid-round: back to the lobby, nobody ready
  await host.click(".stop");
  await host.waitForFunction(() => document.querySelector(".status")?.textContent === "0/2 ready");
  assert.equal(await host.locator(".stop").isVisible(), false);
  await alice.click(".ready");
  await phones[1].click(".ready");
  await host.waitForSelector(".hud", { timeout: 15000 });

  // Pushing needs contact AND force: touching alone only keeps players apart, steering into someone shoves them.
  const at = (id) => host.evaluate((i) => window.__lcg.pos(i), id);
  const tele = (id, x, z) => host.evaluate(([i, px, pz]) => window.__lcg.teleport(i, px, pz, 0), [id, x, z]);
  // fixed pile of 31 coins; the shove must happen on a row with no coin near it, or the pair would pick some up
  const coins = await host.evaluate(() => window.__lcg.coins());
  assert.equal(coins.length, 31);
  const zs = Array.from({ length: 13 }, (_, k) => -1.5 + k * 0.25);
  const row = zs.find((z) => coins.every((c) => c.y > 0 || Math.abs(c.z - z) > 1.2 || c.x < -2 || c.x > 8)) ?? 0;
  await tele(ids[0], 0, row);
  await tele(ids[1], 0.6, row);
  await host.waitForTimeout(400);
  assert.ok(Math.abs((await at(ids[1]))[0] - 0.8) < 0.2, "touching without pushing only separates, half each");
  const before = (await at(ids[1]))[0];
  await host.evaluate((i) => window.__lcg.push(i, 1, 0), ids[0]);
  // (software rendering runs few frames a second, so wait for the result instead of a fixed time)
  await host.waitForFunction(([i, x]) => window.__lcg.pos(i)[0] - x > 1.5, [ids[1], before], { timeout: 15000, polling: 200 });
  await host.evaluate((i) => window.__lcg.push(i, 0, 0), ids[0]);

  // Alice takes 16 of the 31 coins, Bob the other 15
  for (const [i, c] of coins.entries()) {
    await host.evaluate(([id, x, z, y]) => window.__lcg.teleport(id, x, z, y), [ids[i < 16 ? 0 : 1], c.x, c.z, c.y]);
    await host.waitForFunction((n) => document.querySelector(".hud small")?.textContent === `Coins left: ${n}`, coins.length - i - 1, { timeout: 5000 });
  }
  await host.waitForSelector(".over:not([hidden])");
  assert.equal(await host.textContent(".summary h2"), "Alice wins!");
  assert.deepEqual(await host.$$eval(".summary li", (l) => l.map((x) => x.textContent)), ["Alice16 coins", "<b>Bob</b>15 coins"]);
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

  // teams: pick the mode (it is remembered), alternate players into Cyan and Magenta, the team total decides
  await host.click('.mode[data-mode="teams"]');
  assert.equal(await host.getAttribute('.mode[data-mode="teams"]', "aria-checked"), "true");
  await alice.click(".ready");
  await phones[1].click(".ready");
  await host.waitForSelector(".hud", { timeout: 15000 });
  assert.equal(await host.locator(".hud .team").count(), 2);
  await host.screenshot({ path: `${SHOTS}/7-teams.png` });
  const tc = await host.evaluate(() => window.__lcg.coins());
  for (const [i, c] of tc.entries()) {
    await host.evaluate(([id, x, z, y]) => window.__lcg.teleport(id, x, z, y), [ids[i < 20 ? 0 : 1], c.x, c.z, c.y]);
    await host.waitForFunction((n) => document.querySelector(".hud small")?.textContent === `Coins left: ${n}`, tc.length - i - 1, { timeout: 5000 });
  }
  await host.waitForSelector(".over:not([hidden])");
  assert.equal(await host.textContent(".summary h2"), "Team Cyan wins! 20 to 11");
  await host.screenshot({ path: `${SHOTS}/8-team-summary.png` });
  assert.deepEqual(errors, []);
  console.log("ok: names, ready, cancel, countdown, push, coins, summary, play again, teams");
} finally {
  await b.close();
}
