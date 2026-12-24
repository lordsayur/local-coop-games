// The desktop app's server (apps/desktop/server.mjs), in process, after `npm run build`:
//   node apps/web/e2e/desktop.mjs
// Which address goes in the QR code on real-world networks, that it follows a network change, and
// that a phone with no WebRTC at all joins, plays, and comes back after a host reload.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import os from "node:os";
import { syncBuiltinESMExports } from "node:module";
import { fileURLToPath } from "node:url";

const real = os.networkInterfaces();
let nets = real;
os.networkInterfaces = () => nets;
syncBuiltinESMExports();
const { addresses, start } = await import("../../desktop/server.mjs");

const v4 = (address) => [{ family: "IPv4", internal: false, address }];
const first = (n) => addresses(n)[0];
assert.equal(first({ en7: v4("192.168.1.20"), bridge100: v4("192.168.2.1") }), "192.168.2.1", "Mac sharing its WiFi, cable to the router");
assert.equal(first({ en0: v4("172.20.10.2") }), "172.20.10.2", "Mac on an iPhone hotspot");
assert.equal(first({ en7: v4("10.4.0.9"), en0: v4("172.20.10.2") }), "172.20.10.2", "iPhone hotspot and a cable");
assert.equal(first({ bridge100: v4("192.168.64.1"), en0: v4("192.168.1.5") }), "192.168.1.5", "a virtual machine's bridge");
assert.equal(first({ "vEthernet (WSL)": v4("172.25.0.1"), "Wi-Fi": v4("192.168.1.5"), "Local Area Connection* 2": v4("192.168.137.1") }), "192.168.137.1", "Windows hotspot");
assert.equal(first({ en5: v4("169.254.3.4"), en0: v4("192.168.1.5") }), "192.168.1.5", "an adapter without an address");
assert.deepEqual(addresses({}), []);

const s = await start(fileURLToPath(new URL("../dist", import.meta.url)), 8797);
const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const phones = await chromium.launch();
try {
  nets = {}; // opened before any network is up
  const host = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  host.on("pageerror", (e) => errors.push(e.message));
  await host.goto(`${s.url}#/host/coin-clash`);
  await host.waitForFunction(() => document.querySelector(".lanhelp")?.textContent.startsWith("No network"), null, { timeout: 60000 });
  assert.equal(await host.isVisible(".qr"), false, "a QR code that leads nowhere");
  if (process.env.SHOTS) await host.screenshot({ path: `${process.env.SHOTS}/no-network.png` });

  // the network comes up while the app is open; the other address is one click away
  nets = { ...real, bridge100: v4("192.168.2.1") };
  await host.waitForFunction(() => document.querySelector(".url").textContent.startsWith("http://192.168.2.1:8797/#/play/"), null, { timeout: 60000 });
  await host.waitForTimeout(500);
  if (process.env.SHOTS) await host.screenshot({ path: `${process.env.SHOTS}/two-addresses.png` });
  await host.click(".next", { timeout: 60000 });
  await host.waitForFunction(() => !document.querySelector(".url").textContent.includes("192.168.2.1"), null, { timeout: 60000 });
  await host.waitForTimeout(4000); // and it stays picked
  const url = await host.textContent(".url");
  assert.ok(!url.includes("192.168.2.1") && !url.includes("localhost"), url);

  const ctx = await phones.newContext({ viewport: { width: 780, height: 390 } });
  await ctx.addInitScript(() => delete window.RTCPeerConnection);
  const phone = await ctx.newPage();
  phone.on("pageerror", (e) => errors.push(e.message));
  const t = Date.now();
  await phone.goto(url);
  await phone.waitForFunction(() => document.querySelector(".name")?.value === "Player 1", null, { timeout: 40000 });
  console.log(`joined in ${Date.now() - t} ms without WebRTC`);
  await host.waitForSelector(".route.LAN", { timeout: 60000 });

  // typing the bare address and the room code works as well as the QR code
  const typed = await (await phones.newContext()).newPage();
  await typed.goto(`${new URL(url).origin}/#/join`);
  await typed.fill(".code", await host.textContent(".panel .code"));
  await typed.click(".manual button");
  await typed.waitForFunction(() => document.querySelector("header .name")?.value === "Player 2", null, { timeout: 40000 });
  await typed.goto(`${new URL(url).origin}/#/play/ZZZZZ`);
  await typed.reload();
  await typed.waitForFunction(() => document.querySelector(".note")?.textContent.startsWith("Room not found"), null, { timeout: 15000 });

  await host.reload();
  await host.waitForSelector(".players li:not(.away)", { timeout: 90000 });
  assert.equal(await phone.inputValue(".name"), "Player 1");

  // another website must not reach the relay
  const ws = new WebSocket("ws://localhost:8797/relay/ABCDE", { headers: { Origin: "http://evil.example" } });
  assert.equal(await new Promise((r) => ((ws.onopen = () => r("open")), (ws.onerror = () => r("refused")))), "refused");
  assert.deepEqual(errors, []);
  console.log("ok: addresses, network change, address switch, join without WebRTC, typed code, unknown room, reload, foreign origin");
} finally {
  await Promise.all([b.close(), phones.close()]);
  s.close();
}
process.exit(0);
