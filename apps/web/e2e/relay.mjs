// End-to-end check of the relay fallback (apps/relay): a phone whose network blocks WebRTC still
// joins and plays, a normal phone still goes direct, and nobody can take a room over. Setup:
//   npm run peer-server -w @local-coop-games/web &
//   (cd apps/relay && npx wrangler@4 dev --port 8788) &
//   (cd apps/web && VITE_PEER_SERVER=localhost:9000 VITE_RELAY=ws://localhost:8788 npx vite --port 5174) &
//   node apps/web/e2e/relay.mjs
// Against the live site: APP=https://lordsayur.github.io/local-coop-games/ RELAY=wss://<worker> node apps/web/e2e/relay.mjs
import { chromium } from "playwright";
import assert from "node:assert/strict";

const APP = process.env.APP ?? "http://localhost:5174/";
const RELAY = process.env.RELAY ?? "ws://localhost:8788";
const gl = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
const b = await chromium.launch({ args: gl });
const blocked = await chromium.launch({ args: ["--webrtc-ip-handling-policy=disable_non_proxied_udp", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"] });
const view = { viewport: { width: 780, height: 390 } };
/** The room is open and the page answers: software GL freezes it for 10 s or more while the scene is built, longer than a phone waits. */
const scan = async (host) => {
  await host.waitForFunction(() => document.querySelector(".status")?.textContent === "Scan to join", null, { timeout: 60000 });
  for (let calm = 0; calm < 10; ) {
    const t = Date.now();
    await host.evaluate(() => 0);
    calm = Date.now() - t < 300 ? calm + 1 : 0;
    await new Promise((r) => setTimeout(r, 200));
  }
};
const named = (page, name) => page.waitForFunction((n) => document.querySelector(".name")?.value === n, name, { timeout: 25000 });
/** Opens a raw relay socket, sends one frame, resolves with the close code or the first message. */
const raw = (code, frame, headers) =>
  new Promise((resolve) => {
    const ws = new WebSocket(`${RELAY}/${code}`, { headers });
    ws.onopen = () => ws.send(JSON.stringify(frame));
    ws.onmessage = (e) => (resolve(e.data), ws.close());
    ws.onclose = (e) => resolve(e.code);
    ws.onerror = () => resolve("rejected");
  });
try {
  const host = await b.newPage({ viewport: { width: 640, height: 360 } });
  const errors = [];
  host.on("pageerror", (e) => errors.push(e.message));
  await host.goto(`${APP}#/host/coin-clash`);
  await scan(host);
  const code = await host.textContent(".code");
  const url = await host.textContent(".url");

  // 1. a normal phone goes direct, a blocked one through the relay
  const direct = await (await b.newContext(view)).newPage();
  await direct.goto(url);
  await named(direct, "Player 1");
  const ctx = await blocked.newContext(view);
  let phone = await ctx.newPage();
  phone.on("pageerror", (e) => errors.push(e.message));
  const t = Date.now();
  await phone.goto(url);
  await named(phone, "Player 2");
  console.log(`blocked phone joined after ${((Date.now() - t) / 1000).toFixed(1)} s`);
  await host.waitForSelector(".route.LAN", { timeout: 15000 });
  await host.waitForSelector(".route.relay", { timeout: 15000 });

  // 2. its stick moves its player
  const z = () => host.evaluate(() => Object.values(JSON.parse(localStorage.getItem("lcg-session-coin-clash")).state?.pos ?? {}).map((p) => p[1]));
  await host.waitForTimeout(1200);
  const before = await z();
  await phone.keyboard.down("ArrowUp"); // held until it shows: software GL can take seconds for one frame
  let after = before;
  const held = Date.now();
  while (!after.some((v, i) => before[i] - v > 0.5) && Date.now() - held < 20000) {
    await host.waitForTimeout(300);
    after = await z();
  }
  await phone.keyboard.up("ArrowUp");
  assert.ok(after.some((v, i) => before[i] - v > 0.5), `relayed stick did not move anyone (${before} -> ${after})`);
  console.log(`relayed stick moved its player, seen after ${((Date.now() - held) / 1000).toFixed(1)} s`);

  // 3. nobody else can host this code, and other sites cannot use the relay
  const origin = { Origin: "http://localhost:5174" };
  assert.equal(await raw(code, { host: "x".repeat(32) }, origin), 4003, "impostor host was let in");
  assert.equal(await raw("ZZZZZ", { token: "t" }, origin), 4004, "a room without a host must say so");
  assert.ok(["rejected", 1006].includes(await raw(code, { token: "t" }, { Origin: "https://evil.example" })), "foreign origin was let in");

  // 4. host reload: the relayed phone comes back to its seat by itself
  await host.reload();
  const calm = () => host.evaluate(() => new Promise((r) => setTimeout(r, 100))); // returns once the scene is built
  await host.waitForTimeout(1500);
  await calm();
  const back = Date.now();
  await host.waitForFunction(() => document.querySelectorAll(".players li:not(.away)").length === 2, null, { timeout: 40000 });
  console.log(`both phones back ${((Date.now() - back) / 1000).toFixed(1)} s after the reloaded host was ready`);
  await named(phone, "Player 2");
  await host.waitForSelector(".route.relay", { timeout: 15000 });

  // 5. closing the page is noticed, reopening takes the same seat
  await phone.close();
  await host.waitForSelector(".players li.away", { timeout: 10000 });
  phone = await ctx.newPage();
  await phone.goto(url);
  await named(phone, "Player 2");

  // 6. the end of the session reaches it
  await host.click(".new");
  await phone.waitForFunction(() => document.querySelector("#app header .title")?.textContent?.startsWith("Session ended"), null, { timeout: 10000 });

  await host.close(); // one 3D page at a time

  // 7. PeerJS's own server is down for everyone: the relay alone carries the room
  const noPeer = async (c) => (await c.routeWebSocket(/:9000|0\.peerjs\.com/, (ws) => ws.close()), await c.route(/:9000|0\.peerjs\.com/, (r) => r.abort()), c);
  const host2 = await (await noPeer(await b.newContext({ viewport: { width: 640, height: 360 } }))).newPage();
  await host2.goto(`${APP}#/host/coin-clash`);
  await scan(host2);
  const phone2 = await (await noPeer(await b.newContext(view))).newPage();
  await phone2.goto(await host2.textContent(".url"));
  await named(phone2, "Player 1");
  await host2.waitForSelector(".route.relay", { timeout: 15000 });

  assert.deepEqual(errors, []);
  console.log("ok: direct first, relay when blocked, input, impostor and origin refused, host reload, seat kept, end, no peer server");
} finally {
  await Promise.all([b.close(), blocked.close()]);
}
