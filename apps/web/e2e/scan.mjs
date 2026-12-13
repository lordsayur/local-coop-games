// End-to-end check of the phone's front door (needs the dev server and a PeerJS server, see
// join.mjs): typing in the name field, the persisted name, joining by room code, joining by
// scanning the host's QR code with a fake camera, the Scan button after a session ends, and
// the install / offline parts (manifest, service worker, cached reload).
import { chromium } from "playwright";
import QRCode from "qrcode";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";

const APP = process.env.APP ?? "http://localhost:5173/?peer=localhost:9000";
const TMP = process.env.TMP ?? "/tmp";
const base = APP.split("?")[0];

// A fake camera that films one QR code: Chromium reads a Y4M video file (grey frames).
function filmQr(text, path) {
  const W = 640, H = 480;
  const { size, data } = QRCode.create(text, { errorCorrectionLevel: "M" }).modules;
  const scale = Math.floor(Math.min(W, H) / (size + 8));
  const y = Buffer.alloc(W * H, 255);
  const x0 = ((W - size * scale) / 2) | 0, y0 = ((H - size * scale) / 2) | 0;
  for (let r = 0; r < size * scale; r++)
    for (let c = 0; c < size * scale; c++)
      if (data[((r / scale) | 0) * size + ((c / scale) | 0)]) y[(y0 + r) * W + x0 + c] = 0;
  const grey = Buffer.alloc((W * H) / 2, 128);
  const frame = Buffer.concat([Buffer.from("FRAME\n"), y, grey]);
  writeFileSync(path, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F30:1 Ip A1:1 C420jpeg\n`), ...Array(10).fill(frame)]));
}

const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const errors = [];
  const host = await b.newPage({ viewport: { width: 1280, height: 720 } });
  host.on("pageerror", (e) => errors.push(e.message));
  await host.goto(`${APP}#/host/coin-clash`);
  await host.waitForFunction(() => document.querySelector(".status")?.dataset.open);
  const url = await host.textContent(".url");
  const code = await host.textContent(".code");
  filmQr(url, `${TMP}/qr.y4m`);

  // --- parseJoin: what a scanned QR code is allowed to do
  const probe = await b.newPage();
  await probe.goto(`${base}#/`);
  const parse = (t) => probe.evaluate(async (t) => (await import("/src/join.ts")).parseJoin(t) ?? null, t);
  assert.deepEqual(await parse(url), { code, peer: "localhost:9000" });
  assert.deepEqual(await parse("https://elsewhere.example/#/play/coin-clash/ABCDE"), { code: "ABCDE", peer: "" }, "origin is ignored, not followed");
  for (const bad of ["hello", "https://x.test/#/play/coin-clash/abcde", "https://x.test/#/play/OOOO0", "https://x.test/?peer=a%20b%20c#/play/ABCDE", "javascript:alert(1)"])
    assert.equal(await parse(bad), null, `accepted: ${bad}`);
  await probe.close();

  // --- a phone with a fake camera, and permission to use it
  const ctx = await b.newContext({
    viewport: { width: 390, height: 780 },
    permissions: ["camera"],
  });
  await ctx.close();
  const camB = await chromium.launch({
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-video-capture=${TMP}/qr.y4m`],
  });
  const pctx = await camB.newContext({ viewport: { width: 390, height: 780 }, permissions: ["camera"] });
  const phone = await pctx.newPage();
  phone.on("pageerror", (e) => errors.push(e.message));

  // typing + persisted name on the front door
  await phone.goto(`${base}?peer=localhost:9000#/join`);
  await phone.click(".name");
  await phone.keyboard.type("Zed");
  assert.equal(await phone.inputValue(".name"), "Zed", "cannot type in the name field");
  assert.equal(await phone.evaluate(() => localStorage.getItem("lcg-name")), "Zed");

  // join by scanning: no camera app, no new tab
  await phone.click(".scan");
  await phone.waitForURL(/#\/play\/[A-Z0-9]{5}$/, { timeout: 20000 });
  await host.waitForFunction(() => [...document.querySelectorAll(".players .name")].some((e) => e.textContent === "Zed"), null, { timeout: 20000 });
  assert.equal(await phone.inputValue(".name"), "Zed");
  assert.equal(await phone.textContent("#app header .title"), "Coin Clash");
  assert.equal(pctx.pages().length, 1, "scanning opened another page");

  // the session ends: the phone offers Scan in the same page
  await host.click(".new");
  await phone.waitForSelector("text=Scan the new QR code", { state: "visible" });
  await phone.click("button:has-text('Scan the new QR code')");
  await phone.waitForURL(/#\/join\/scan$/);
  await phone.waitForSelector("video", { state: "visible" });
  assert.equal(pctx.pages().length, 1, "still the one page");

  // typing the room code instead of scanning
  await host.waitForFunction(() => document.querySelector(".code")?.textContent && document.querySelector(".status")?.dataset.open);
  const code2 = await host.textContent(".code");
  await phone.goto(`${base}?peer=localhost:9000#/join`);
  await phone.fill(".code", code2.toLowerCase());
  assert.equal(await phone.inputValue(".code"), code2, "room code is upper-cased as typed");
  await phone.click(".manual button");
  await host.waitForFunction(() => [...document.querySelectorAll(".players .name")].some((e) => e.textContent === "Zed"), null, { timeout: 20000 });

  // --- install + offline: manifest linked, worker active, the app opens with no network
  const pwa = await (await b.newContext()).newPage();
  await pwa.goto(`${base}#/join`);
  const manifest = await pwa.evaluate(async () => (await fetch(document.querySelector('link[rel="manifest"]').href)).json());
  assert.equal(manifest.display, "standalone");
  assert.match(manifest.start_url, /#\/join$/);
  await pwa.evaluate(() => navigator.serviceWorker.ready);
  await pwa.reload(); // now the worker sees (and keeps) every file the page loads
  await pwa.waitForSelector("h1");
  await pwa.context().setOffline(true);
  await pwa.reload();
  await pwa.waitForSelector("h1:has-text('Join a game')", { timeout: 10000 });
  await camB.close();

  assert.deepEqual(errors, []);
  console.log("ok: typing, name, scan join, scan again after end, room code, manifest, offline");
} finally {
  await b.close();
}
