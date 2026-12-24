// The feedback form, from the big screen and the phone controller to a GitHub issue. Self-contained: builds the
// site, serves it as the desktop app does, runs the real Worker (wrangler) against a fake GitHub. Nothing is posted.
//   npx playwright install webkit && node apps/web/e2e/feedback.mjs      SHOTS=dir saves pictures
import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { start } from "../../desktop/server.mjs";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "lcg-feedback-"));
const WORKER = "http://localhost:8789";
const NO_TOKEN = "http://localhost:8790";
const built = promisify(execFile)("npx", ["vite", "build", "--outDir", join(tmp, "site")], { cwd: at(".."), env: { ...process.env, VITE_RELAY: WORKER.replace("http", "ws") } });

const issues = [];
let down = false;
const github = createServer(async (req, res) => {
  let raw = "";
  for await (const c of req) raw += c;
  if (down) return res.writeHead(500).end();
  issues.push({ url: req.url, auth: req.headers.authorization, ...JSON.parse(raw) });
  res.writeHead(201, { "Content-Type": "application/json" }).end(JSON.stringify({ html_url: `https://github.com/lordsayur/local-coop-games/issues/${issues.length}` }));
}).listen(8799);
/** The Worker, fresh (no issues counted yet); `token` is its secret. */
const workers = [];
async function worker(base, token) {
  const { port } = new URL(base);
  const vars = ["GITHUB_API:http://localhost:8799", ...(token ? [`FEEDBACK_TOKEN:${token}`] : [])].flatMap((v) => ["--var", v]);
  workers.push(spawn("npx", ["--yes", "wrangler@4.172.1", "dev", "--port", port, "--inspector-port", String(+port + 1000), "--persist-to", join(tmp, port), ...vars], { cwd: at("../../relay"), detached: true, stdio: "ignore" }));
  for (let i = 0; !(await fetch(base).then((r) => r.ok, () => false)); i++) {
    assert.ok(i < 160, "wrangler did not start");
    await new Promise((r) => setTimeout(r, 250));
  }
}
const quit = () => workers.forEach((p) => { try { process.kill(-p.pid); } catch { /* gone */ } });
process.on("exit", quit);
const post = (body, origin = "https://lordsayur.github.io", base = WORKER) =>
  fetch(`${base}/feedback`, { method: "POST", headers: origin ? { Origin: origin } : {}, body: typeof body === "string" ? body : JSON.stringify(body) }).then((r) => r.status);

await Promise.all([built, worker(WORKER, "t0ken"), worker(NO_TOKEN, "")]);
const s = await start(join(tmp, "site"), 8797);
const site = `http://localhost:${s.port}/`;
const desktop = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const iphone = await webkit.launch();
const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) });
const FIRST = ".feedback .ask:nth-of-type(1) textarea"; // the question that must be answered
const errors = [];
const open = async (b, opts, hash) => {
  const ctx = await b.newContext(opts);
  await ctx.route(/-host-[^/]*\.js$/, (r) => r.fulfill({ contentType: "text/javascript", body: "await new Promise(() => {});" })); // no 3D: software GL freezes the page
  const page = await ctx.newPage();
  page.setDefaultTimeout(30_000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(site + hash);
  return page;
};
const onScreen = async (page, sel) => {
  const v = page.viewportSize();
  const r = await page.locator(sel).boundingBox();
  assert.ok(r && r.x >= -1 && r.y >= -1 && r.x + r.width <= v.width + 1 && r.y + r.height <= v.height + 1, `${sel} off screen: ${JSON.stringify(r)}`);
};
const issue = (title) => issues.find((i) => i.title === title) ?? assert.fail(`no issue "${title}" in ${issues.map((i) => i.title)}`);
try {
  // 1. the home page: a bug, with everything a stranger might try in it
  const home = await open(desktop, { viewport: { width: 1280, height: 720 } }, "#/");
  assert.equal(await home.getAttribute(".topbar a.theme", "href"), "https://github.com/lordsayur/local-coop-games");
  await shot(home, "home");
  await home.click(".topbar .fb");
  const nasty = "The boat is stuck, @lordsayur!\n```\n# big ![x](http://e.vil/x.png) <img src=x>";
  assert.equal(await home.locator(".feedback .pick").count(), 6, "five games and the app itself");
  await home.fill(FIRST, nasty);
  await home.click(".feedback .send"); // no game picked: nothing is sent
  await home.waitForFunction(() => document.querySelector(".feedback .msg").textContent === "Pick a game first.");
  assert.equal(issues.length, 0);
  await home.click(".feedback .pick:nth-child(4)");
  await home.click(".feedback .pick:nth-child(6)");
  assert.equal(await home.textContent(".feedback .msg"), "");
  await home.locator(".feedback textarea").last().fill("Row under a titi");
  await shot(home, "home-form");
  await home.click(".feedback .send");
  await home.waitForSelector(".feedback .msg a");
  assert.equal(await home.getAttribute(".feedback .msg a", "href"), "https://github.com/lordsayur/local-coop-games/issues/1");
  assert.equal(await home.inputValue(FIRST), "");
  await shot(home, "home-sent");
  const [bug] = issues;
  assert.equal(bug.url, "/repos/lordsayur/local-coop-games/issues");
  assert.equal(bug.auth, "Bearer t0ken");
  assert.deepEqual(bug.labels, ["bug"]);
  assert.ok(bug.title.startsWith("[Bug] Tambang Rush, App / other: The boat is stuck"), bug.title);
  assert.ok(bug.body.startsWith(`\`\`\`\`text\nWhat happened?\n${nasty}\n\nHow can we make it happen again?\nRow under a titi\n\`\`\`\`\n`), bug.body); // one tick more than theirs: all of it stays plain text
  assert.ok(bug.body.includes("Game: Tambang Rush, App / other\nFrom: home page\nBrowser: Mozilla"), bug.body);

  // 2. a big screen's lobby: typing P, W, A, S, D and space writes, and drives nobody
  const lobby = async () => {
    const big = await open(desktop, { viewport: { width: 1280, height: 720 } }, "#/host/kikik");
    await big.click(".topbar .fb");
    await big.locator(FIRST).pressSequentially("was d");
    await big.keyboard.press("Control+p");
    assert.equal(await big.inputValue(FIRST), "was d");
    assert.equal(await big.locator(".players li").count(), 0, "a test player joined from the form");
    await big.click(".feedback .mode:nth-child(2)");
    await big.click(".feedback .send");
    await big.waitForSelector(".feedback .msg a");
    const idea = issue("[Suggestion] Kikik: was d");
    assert.deepEqual(idea.labels, ["enhancement"]);
    assert.ok(idea.body.includes("What is your idea?\nwas d\n```") && idea.body.includes("Game: Kikik\n"), idea.body);
    assert.ok(idea.body.includes("From: big screen, kikik"), idea.body);
    await big.context().close();
  };

  // 3. the controller, each in a room of its own: there in the lobby, gone in the round
  const phone = async (os, b, viewport, code) => {
    const ws = new WebSocket(`${site.replace("http", "ws")}relay/${code}`, { headers: { Origin: site.slice(0, -1) } });
    await new Promise((r) => (ws.onopen = r));
    ws.send(JSON.stringify({ host: "k".repeat(32) }));
    let c;
    const state = (more) => ws.send(JSON.stringify({ c, d: { t: "state", phase: "lobby", secs: 0, name: "Aminah", ready: false, inRound: false, ...more } }));
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (!m.d?.token) return;
      c = m.c;
      ws.send(JSON.stringify({ c, d: { t: "welcome", game: "ayam-rush", index: 0, color: "#ff5d5d" } }));
      state();
    };
    const name = `${os}-${viewport.width}`;
    const page = await open(b, { viewport, isMobile: true, hasTouch: true }, `#/play/${code}`);
    await page.waitForSelector(".play .ready", { state: "visible" });
    for (const sel of [".play .fb", ".play .ready", ".play .who"]) await onScreen(page, sel);
    await shot(page, name);
    state({ phase: "playing", inRound: true });
    await page.waitForSelector(".play .fb", { state: "hidden" });
    state({ phase: "ended" });
    await page.waitForSelector(".play .fb", { state: "visible" });
    state();
    await page.tap(".play .fb");
    for (const sel of [".feedback", ".feedback .mode:nth-child(1)", ".feedback .mode:nth-child(3)", ".feedback .send"]) await onScreen(page, sel);
    assert.ok(await page.isChecked(".feedback .pick:nth-child(2) input"), "the room's game is picked");
    await shot(page, `${name}-form-top`);
    await page.fill(FIRST, `Fun! From ${name}`);
    await page.tap(".feedback .mode:nth-child(3)");
    await page.locator(".feedback .ask textarea").last().scrollIntoViewIfNeeded();
    await onScreen(page, ".feedback .send"); // always in reach
    await shot(page, `${name}-form`);
    state({ phase: "playing", inRound: true }); // a round starts: the form makes way, the words stay
    await page.waitForSelector(".feedback", { state: "hidden" });
    state();
    await page.tap(".play .fb");
    assert.equal(await page.inputValue(FIRST), `Fun! From ${name}`);
    await page.tap(".feedback .send");
    await page.waitForSelector(".feedback .msg a");
    const sent = issue(`[Feedback] Ayam Rush: Fun! From ${name}`);
    assert.ok(sent.body.includes("From: phone controller, ayam-rush"), sent.body);
    assert.ok(!JSON.stringify(sent).match(new RegExp(`Aminah|${code}`)), "the name or room code went public");
    await page.context().close();
    ws.close();
    for (const at of ["join", ""]) {
      const front = await open(b, { viewport, isMobile: true, hasTouch: true }, `#/${at}`);
      for (const sel of [".topbar .fb", ".topbar a.theme"]) await onScreen(front, sel);
      assert.ok(await front.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: #/${at} is wider than the screen`);
      await shot(front, `${name}-${at || "home"}`);
      await front.context().close();
    }
  };
  const sizes = [{ width: 390, height: 700 }, { width: 780, height: 340 }, { width: 320, height: 520 }];
  await Promise.all([lobby(), ...sizes.flatMap((v, i) => [phone("android", desktop, v, `FEED${2 + i}`), phone("iphone", iphone, v, `FEED${5 + i}`)])]);

  // 4. GitHub is down: the text stays, and a filled-in GitHub page is offered
  down = true;
  await home.fill(FIRST, "Try & fail");
  await home.click(".feedback .send");
  await home.waitForSelector('.feedback .msg a[href*="/issues/new?"]');
  const q = new URL(await home.getAttribute(".feedback .msg a", "href")).searchParams;
  assert.deepEqual([q.get("title"), q.get("body"), q.has("labels")], ["[Bug] Tambang Rush, App / other: ", "What happened?\nTry & fail\n\nGame: Tambang Rush, App / other\n(home page)", false]);
  assert.equal(await home.inputValue(FIRST), "Try & fail");
  await shot(home, "home-failed");
  down = false;

  // 5. who may not post, and what
  const ok = { kind: "bug", text: "x", place: "test" };
  assert.equal(await post(ok, "https://evil.example"), 403);
  assert.equal(await post(ok, ""), 403);
  assert.equal(await post(ok, "http://10.0.0.5.evil.example"), 403);
  assert.equal(await post({ ...ok, text: "  " }), 400);
  assert.equal(await post({ ...ok, kind: "constructor" }), 400);
  assert.equal(await post("null"), 400);
  assert.equal(await post("x".repeat(9000)), 413);

  // 6. ten a day from one address (nine so far, the failed one counted)
  assert.equal(await post({ ...ok, text: `${"word ".repeat(30)}\n\nlast`, place: "a\nb" }, "http://192.168.1.7:8787"), 201);
  const long = issues.at(-1);
  assert.ok(long.title.length <= 80 && long.title.endsWith("…"), long.title);
  assert.ok(long.body.split("\n").every((l) => l.length <= 90) && /word ?\n\nlast\n/.test(long.body) && long.body.includes("From: a b\n"), long.body);
  assert.equal(await post(ok), 429);

  // 7. no token yet: refused politely, the form's fallback does the rest
  assert.equal(await post(ok, undefined, NO_TOKEN), 503);
  assert.deepEqual(errors, []);
  console.log(`ok: ${issues.length} fake issues: home, lobby, 6 phones; plain text only, no names, fallback, origins, limits, no token`);
} finally {
  quit();
  await Promise.all([desktop.close(), iphone.close()]);
  s.close();
  github.close();
  rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
