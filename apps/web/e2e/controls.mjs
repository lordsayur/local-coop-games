// Checks where the controller kit puts sticks and buttons, and what it emits. Dev server only
// (it imports /src/controls.ts). Screenshots land in $SHOTS (default /tmp/e2e) to eyeball.
import { chromium } from "playwright";
import assert from "node:assert/strict";

const APP = process.env.APP ?? "http://localhost:5173/";
const SHOTS = process.env.SHOTS ?? "/tmp/e2e";
const layouts = {
  "one-stick": { sticks: ["a"], at: { right: 1, left: 0, mid: 0 } },
  "stick+buttons": { sticks: ["a"], buttons: [{ id: "x", label: "A" }, { id: "y", label: "B" }], at: { right: 1, left: 1, mid: 0 } },
  "two-sticks": { sticks: ["a", "b"], at: { right: 1, left: 1, mid: 0 } },
  "two-sticks+buttons": { sticks: ["a", "b"], buttons: [{ id: "x", label: "A" }, { id: "y", label: "B" }], at: { right: 1, left: 1, mid: 1 } },
  "buttons-only": { buttons: [{ id: "x", label: "A" }, { id: "y", label: "B" }, { id: "z", label: "C" }], at: { right: 1, left: 0, mid: 0 } },
};
const b = await chromium.launch();
try {
  const ctx = await b.newContext({ viewport: { width: 780, height: 390 }, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${APP}#/join`);
  for (const [name, l] of Object.entries(layouts)) {
    const r = await page.evaluate(async ({ l }) => {
      const { controls } = await import("/src/controls.ts");
      document.body.innerHTML = `<div class="play"><div class="deck"><div class="zone left"></div><div class="zone mid"></div><div class="zone right"></div></div></div>`;
      const z = (n) => document.querySelector(`.zone.${n}`);
      const sent = [];
      const stop = controls({ sticks: l.sticks, buttons: l.buttons })({ left: z("left"), mid: z("mid"), right: z("right") }, { send: (d) => sent.push(d) });
      window.__stop = stop; window.__sent = sent;
      const count = (n) => z(n).querySelectorAll(".stick, .buttons").length;
      const rect = (n) => z(n).firstElementChild?.getBoundingClientRect().left ?? null;
      return { left: count("left"), mid: count("mid"), right: count("right"), xs: [rect("left"), rect("mid"), rect("right")] };
    }, { l });
    assert.deepEqual({ left: r.left, mid: r.mid, right: r.right }, l.at, name);
    const placed = r.xs.filter((x) => x !== null);
    assert.deepEqual(placed, [...placed].sort((a, c) => a - c), `${name}: left→mid→right order`);
    if (l.sticks) {
      const box = await page.locator(".stick").first().boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width, box.y + box.height / 2);
      await page.waitForTimeout(120);
      const last = await page.evaluate(() => window.__sent.at(-1));
      assert.ok(last.a.x > 0.5, `${name}: stick right, got ${JSON.stringify(last)}`);
      await page.screenshot({ path: `${SHOTS}/controls-${name}.png` });
      await page.mouse.up();
      await page.waitForTimeout(120);
      assert.deepEqual(await page.evaluate(() => window.__sent.at(-1).a), { x: 0, y: 0 }, `${name}: release neutral`);
    }
    if (l.buttons) {
      const btn = page.locator(".pad-btn").first();
      const bb = await btn.boundingBox();
      await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(120);
      assert.equal(await page.evaluate(() => window.__sent.at(-1).x), true, `${name}: button down`);
      await page.mouse.up();
      await page.waitForTimeout(120);
      assert.equal(await page.evaluate(() => window.__sent.at(-1).x), false, `${name}: button up`);
    }
    if (!l.sticks) await page.screenshot({ path: `${SHOTS}/controls-${name}.png` });
    await page.evaluate(() => window.__stop());
    assert.equal(await page.locator(".stick, .buttons").count(), 0, `${name}: cleanup`);
  }
  assert.deepEqual(errors, []);
  console.log("controls ok");
} finally {
  await b.close();
}
