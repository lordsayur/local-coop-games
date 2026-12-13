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
  assert.equal(await alice.textContent("#app header .title"), "Coin Clash", "the name must not be repeated in the header");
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

  const ids = await Promise.all(phones.map((p) => p.evaluate(() => localStorage.getItem("lcg-device"))));
  // jump: a tap on the phone's button lifts the avatar, then gravity lands it again
  const jumper = await alice.locator('.pad-btn[aria-label="Jump"]').boundingBox();
  await alice.touchscreen.tap(jumper.x + jumper.width / 2, jumper.y + jumper.height / 2);
  await host.waitForFunction((id) => window.__lcg.y(id) > 0.5, ids[0], { timeout: 2000 });
  await host.waitForFunction((id) => window.__lcg.y(id) === 0, ids[0], { timeout: 3000 });

  // Stop game mid-round: back to the lobby, nobody ready
  await host.click(".stop");
  await host.waitForFunction(() => document.querySelector(".status")?.textContent === "0/2 ready");
  assert.equal(await host.locator(".stop").isVisible(), false);
  await alice.click(".ready");
  await phones[1].click(".ready");
  await host.waitForSelector(".hud", { timeout: 60000 });

  const at = (id) => host.evaluate((i) => window.__lcg.pos(i), id);
  const tele = (id, x, z, y = 0) => host.evaluate(([i, px, pz, py]) => window.__lcg.teleport(i, px, pz, py), [id, x, z, y]);
  const coins = await host.evaluate(() => window.__lcg.coins());
  // values: ground coins are 1, platforms hold 5s and 10s, and most coins are on the ground
  assert.deepEqual([...new Set(coins.map((c) => c.v))].sort((x, y) => x - y), [1, 5, 10]);
  assert.ok(coins.filter((c) => c.y === 0).every((c) => c.v === 1), "ground coins are worth 1");
  assert.ok(coins.filter((c) => c.y > 0).every((c) => c.v >= 5), "platform coins are worth 5 or 10");
  const n = (v) => coins.filter((c) => c.v === v).length;
  assert.ok(n(1) > n(5) && n(5) > n(10) && n(10) >= 3 && coins.length < 60, `plenty of 1s and 5s, a few 10s, not crowded (${n(1)}/${n(5)}/${n(10)})`);
  assert.ok(coins.filter((c) => c.v === 10).every((c) => c.y >= 2.5), "10s sit high up or on a bridge");
  const total = (list) => list.reduce((n, c) => n + c.v, 0);

  // A platform in the way shows the player's outline over it; open ground does not.
  await tele(ids[1], 0.5, -6.9);
  await host.waitForFunction((i) => window.__lcg.ghost(i) === true, ids[1], { timeout: 20000 });
  await host.screenshot({ path: `${SHOTS}/5b-blocked.png` });
  await tele(ids[1], 0, 10.8);
  await host.waitForFunction((i) => window.__lcg.ghost(i) === false, ids[1], { timeout: 20000 });

  // Pushing is the Push button, and only lands on someone in front of you. Touching alone only keeps players apart.
  // (on a stretch of the front edge with no coin where the pair or the shoved player could pass: nobody may score by accident)
  const x0 = Array.from({ length: 17 }, (_, k) => k - 14).find((x) => coins.every((c) => !(c.x > x - 1.3 && c.x < x + 5.5 && Math.abs(c.z - 10.8) < 1.3)));
  assert.notEqual(x0, undefined, "no clear stretch for the push test");
  await tele(ids[0], x0, 10.8);
  await tele(ids[1], x0 + 0.6, 10.8);
  await host.waitForFunction(([i, x]) => Math.abs(window.__lcg.pos(i)[0] - x) < 0.2, [ids[1], x0 + 0.8], { timeout: 20000 }).catch(async () => {
    throw new Error(`touching without pushing must only separate, half each: x0 ${x0} now ${JSON.stringify(await host.evaluate((ids) => ids.map((i) => window.__lcg.pos(i)), ids))}`);
  });
  const before = (await at(ids[1]))[0];
  await host.evaluate((i) => (window.__lcg.face(i, -Math.PI / 2), window.__lcg.hit(i)), ids[0]); // facing away: a whiff
  await host.waitForTimeout(600);
  assert.ok(Math.abs((await at(ids[1]))[0] - before) < 0.2, "a push away from them must not land");
  await host.waitForTimeout(1000); // cooldown
  await host.evaluate((i) => (window.__lcg.face(i, Math.PI / 2), window.__lcg.hit(i)), ids[0]);
  // (software rendering runs few frames a second, so wait for the result instead of a fixed time)
  await host.waitForFunction(([i, x]) => window.__lcg.pos(i)[0] - x > 1.5, [ids[1], before], { timeout: 15000, polling: 200 });
  await host.screenshot({ path: `${SHOTS}/5c-push.png` });

  // Alice takes the first 16 coins, Bob the rest
  const A = total(coins.slice(0, 16));
  const B = total(coins.slice(16));
  assert.notEqual(A, B);
  for (const [i, c] of coins.entries()) {
    await tele(ids[i < 16 ? 0 : 1], c.x, c.z, c.y);
    await host.waitForFunction((n) => document.querySelector(".hud small")?.textContent === `Coins left: ${n}`, coins.length - i - 1, { timeout: 20000 }).catch(async (e) => {
      const info = await host.evaluate((ids) => ({ left: document.querySelector('.hud small')?.textContent, pos: ids.map((i) => window.__lcg.pos(i)) }), ids);
      throw new Error(`coin ${i} ${JSON.stringify(c)} was not collected: ${JSON.stringify(info)} ${e.message}`);
    });
  }
  await host.waitForSelector(".over:not([hidden])");
  const rank = A > B ? [["Alice", A], ["<b>Bob</b>", B]] : [["<b>Bob</b>", B], ["Alice", A]];
  assert.equal(await host.textContent(".summary h2"), `${rank[0][0] === "Alice" ? "Alice" : "<b>Bob</b>"} wins!`);
  assert.deepEqual(await host.$$eval(".summary li", (l) => l.map((x) => x.textContent)), rank.map(([n, v]) => `${n}${v} pts`));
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
  await host.waitForSelector(".hud", { timeout: 60000 });
  assert.equal(await host.locator(".hud .team").count(), 2);
  await host.screenshot({ path: `${SHOTS}/7-teams.png` });
  // team round, ended by the clock: take 20 coins, then fast-forward past the 2 minutes
  const tc = await host.evaluate(() => window.__lcg.coins());
  const tA = total(tc.slice(0, 12));
  const tB = total(tc.slice(12, 20));
  assert.notEqual(tA, tB);
  for (const [i, c] of tc.slice(0, 20).entries()) {
    await host.evaluate(([id, x, z, y]) => window.__lcg.teleport(id, x, z, y), [ids[i < 12 ? 0 : 1], c.x, c.z, c.y]);
    await host.waitForFunction((n) => document.querySelector(".hud small")?.textContent === `Coins left: ${n}`, tc.length - i - 1, { timeout: 20000 });
  }
  assert.equal(await host.locator(".over").isVisible(), false, "the round must not end while coins and time remain");
  await host.evaluate(() => window.__lcg.warp(50)); // about 52 s in: the sun is going down
  await host.waitForTimeout(500);
  await host.screenshot({ path: `${SHOTS}/7a-dusk.png` });
  await host.evaluate(() => window.__lcg.warp(30)); // 80 s in: night, the moon is up
  await host.waitForTimeout(500);
  await host.screenshot({ path: `${SHOTS}/7b-night.png` });
  await host.evaluate(() => window.__lcg.warp(61));
  await host.waitForSelector(".over:not([hidden])");
  assert.equal(await host.textContent(".summary h2"), tA > tB ? `Team Cyan wins! ${tA} to ${tB}` : `Team Magenta wins! ${tB} to ${tA}`);
  await host.screenshot({ path: `${SHOTS}/8-team-summary.png` });
  assert.deepEqual(errors, []);
  console.log("ok: names, ready, cancel, countdown, push, overlay, coin values, summary, time limit, play again, teams");
} finally {
  await b.close();
}
