// Runs every story of one game's Storybook in a real browser: a story passes when it renders and its
// `play` function (the long end-to-end run, if it has one) finishes without a failed assertion.
// Needs the Storybook dev server up: `npm run storybook:coin-clash -w @local-coop-games/web`.
//   [LITE=1] SB=http://localhost:6006 SHOTS=/tmp/e2e node apps/web/e2e/stories.mjs [story-id-substring]
// Screenshots (what a human reviews) land in $SHOTS.
import { chromium } from "playwright";
import os from "node:os";

os.setPriority(19); // lowest CPU priority: Chromium inherits it, so software GL can't starve the machine

const SB = process.env.SB ?? "http://localhost:6006";
const SHOTS = process.env.SHOTS ?? "/tmp/e2e";
const only = process.argv[2];
const LITE = process.env.LITE === "1"; // LITE=1: no AO/bloom, small shadows (stage.ts ?lite). Faster, but screenshots are not the shipped look
const index = await (await fetch(`${SB}/index.json`)).json();
const ids = Object.values(index.entries)
  .filter((e) => e.type === "story" && (!only || e.id.includes(only)))
  .map((e) => e.id);
if (!ids.length) throw new Error(`no stories${only ? ` matching ${only}` : ""} at ${SB}`);

const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--num-raster-threads=2"] });
let failed = 0;
for (const id of ids) {
  const page = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Storybook's channel reports how a story ended; keep the first word
  await page.addInitScript(() => {
    const t = setInterval(() => {
      const ch = window.__STORYBOOK_ADDONS_CHANNEL__;
      if (!ch) return;
      clearInterval(t);
      for (const e of ["storyRendered", "playFunctionThrewException", "storyThrewException", "storyErrored", "storyMissing"]) ch.on(e, (a) => (window.__end ??= { e, a: String(a?.message ?? a?.title ?? "") }));
    }, 5);
  });
  let verdict;
  try {
    await page.goto(`${SB}/iframe.html?id=${id}&viewMode=story${LITE ? "&lite" : ""}`);
    await page.waitForFunction(() => window.__end, null, { timeout: 240_000 });
    const end = await page.evaluate(() => window.__end);
    verdict = end.e === "storyRendered" && !errors.length ? "" : `${end.e} ${end.a} ${errors.join("; ")}`;
    await page.waitForTimeout(3000); // the Blender models stream in after the round starts: let them land before the picture
    await page.screenshot({ path: `${SHOTS}/story-${id}.png`, timeout: 180_000 }); // software GL with AO is slow
  } catch (e) {
    verdict = String(e.message ?? e);
  }
  console.log(`${verdict ? "FAIL" : "ok  "} ${id}${verdict ? `: ${verdict}` : ""}`);
  failed += verdict ? 1 : 0;
  await page.close();
}
await b.close();
process.exit(failed ? 1 : 0);
