import type { Meta, StoryObj } from "@storybook/html-vite";
import { expect, waitFor } from "storybook/test";
import { DRAG, panjatKelapa } from "../../src/games/panjat-kelapa";
import { quality } from "../../src/kit";
import { scene, sceneOf, type Pad, type SceneOptions } from "../harness";

const meta: Meta<SceneOptions> = {
  title: "Panjat Kelapa",
  render: (args) => scene(panjatKelapa, args).el,
  args: { players: 4, phase: "play", mode: "together" },
  argTypes: {
    players: { control: { type: "range", min: 1, max: 9 } },
    phase: { control: "inline-radio", options: ["lobby", "play"] },
    mode: { control: "inline-radio", options: ["together", "race"] },
  },
};
export default meta;
type Story = StoryObj<SceneOptions>;

type At = Record<string, { x: number; y: number }>;
type Hooks = {
  climbers(): { at: At; free: string[]; bal: number; busy: number; coins: number; stun: Record<string, number>; height: number; pelvis: number }[];
  roles(): { climbers: number; team: Record<string, number>; limbs: Record<string, string[]> };
  views(): number;
  place(i: number, ring: number): void;
  pose(i: number, at: At): void;
  coins(): { x: number; y: number }[];
  warp(sec: number): void;
  events(): { i: number; e: string; l?: string; h?: number }[];
  calls(): number;
  sfx(): string[];
  round(i: number): { side: number; cam: number; over: number };
};
const lcg = () => (window as unknown as { __lcg: Hooks }).__lcg;
const SLOW = 15000;
/** waitFor, but on the game's clock: it fails only after `timeout` ms AND 120 drawn frames (software GL can stall the page). */
const until = async (check: () => void, { timeout }: { timeout: number }) => {
  const t0 = performance.now();
  for (let n = 0; ; n++) {
    try {
      return check();
    } catch (e) {
      if (n >= 120 && performance.now() - t0 > timeout) throw e;
    }
    await new Promise((r) => requestAnimationFrame(r));
  }
};
const limbsOf = (p: Pad) => [...p.el.querySelectorAll<HTMLElement>(".limb")].map((b) => b.dataset.limbs);
const note = (p: Pad) => p.el.querySelector(".pad-note")?.textContent;
const me = () => lcg().climbers()[0];
const since = (mark: number) => lcg().events().slice(mark).map((e) => e.e);
/** One move through the phone: press the pad, drag it (x, y in -1..1 of a full drag, y down), lift. */
const move = (p: Pad, limb: string, x: number, y: number) => (p.limb(limb, x * DRAG, y * DRAG), p.letgo(limb));
/** A pose with the pelvis at height y and the body at x round the trunk. */
const pose = (x: number, y: number): At => ({ lh: { x: x - 0.2, y: y + 1.25 }, rh: { x: x + 0.2, y: y + 1.25 }, lf: { x: x - 0.15, y: y - 0.7 }, rf: { x: x + 0.15, y: y - 0.7 } });

/** Draw calls a frame may take in a race (two views, every pass counted), at lite quality: measured 291-334 (8 players, the full kampong, 2026-12-23). */
const DRAW_BUDGET = 380;

/** A round with four phones, one limb each, no script: drag the pads (also what `e2e/previews.mjs` films). */
export const Round: Story = {};

/**
 * One long climb, four phones, one limb each, everything through the real pads: a cycle up, two hands off (a fall),
 * a phone that drops and comes back (its limb goes to a teammate and back), once round the trunk, the bend, the moss,
 * the ants, the zinc guard, a coin, and the top.
 */
export const Playthrough: Story = {
  play: async ({ canvasElement, step }) => {
    const { pads, room } = sceneOf(canvasElement);
    const [a, b, c, d] = pads;
    await waitFor(() => expect(lcg()).toBeDefined(), { timeout: SLOW }); // the yard loads on demand

    await step("each phone gets its limb, and the pad for it", async () => {
      await until(() => expect(pads.map(limbsOf)).toEqual([["lh"], ["rh"], ["lf"], ["rf"]]), { timeout: SLOW });
      expect(lcg().roles().climbers).toBe(1);
      expect(lcg().views()).toBe(1);
    });

    await step("climb a cycle, one limb at a time: feet up, then hands up (the first 3 m are clean bark)", async () => {
      // (a scripted finger may land on whole pixels: a few cm either way, so the checks allow 5 cm)
      move(c, "lf", 0, -0.4);
      move(d, "rf", 0, -0.4);
      expect(me().at.lf.y).toBeCloseTo(0.48, 1);
      expect(me().at.rf.y).toBeCloseTo(0.48, 1);
      move(a, "lh", 1, -0.4);
      move(b, "rh", 1, -0.4);
      expect(me().at.lh.y).toBeCloseTo(2.43, 1);
      expect(me().at.rh.y).toBeCloseTo(2.43, 1);
      expect(me().pelvis).toBeGreaterThan(1.1);
    });

    await step("both hands off at once: the balance runs out and the climber slides to the ring", async () => {
      const mark = lcg().events().length;
      a.limb("lh", 0, 0);
      b.limb("rh", 0, 0);
      await until(() => expect(since(mark)).toContain("fall"), { timeout: SLOW });
      expect(note(a)).toBe("Fall!");
      a.letgo("lh");
      b.letgo("rh");
      expect(me().height).toBeCloseTo(1.95, 2); // back on the ground ring, hands on the first holds
    });

    await step("a phone drops: its limb goes to a teammate; it comes back and gets it back", async () => {
      b.player.connected = false;
      room.onInput(b.player, null);
      await until(() => expect([limbsOf(a), limbsOf(c), limbsOf(d)]).toEqual([["lh"], ["rh"], ["lf", "rf"]]), { timeout: SLOW });
      b.player.connected = true;
      await until(() => expect(pads.map(limbsOf)).toEqual([["lh"], ["rh"], ["lf"], ["rf"]]), { timeout: SLOW });
    });

    await step("sideways drags, one limb after the other, take the climber round the trunk, and the camera with it", async () => {
      await until(() => expect(me().busy).toBe(0), { timeout: SLOW }); // the fall has to finish first
      for (let n = 0; n < 4; n++) for (const [p, l] of [[b, "rh"], [d, "rf"], [a, "lh"], [c, "lf"]] as const) move(p, l, 1, 0);
      const { side } = lcg().round(0);
      expect(side).toBeGreaterThan(Math.PI); // past the back already
      expect(me().height).toBeCloseTo(1.95, 1); // level all the way
      await until(() => expect(Math.abs(lcg().round(0).cam - side)).toBeLessThan(0.2), { timeout: SLOW });
    });

    await step("the higher the climber, the further the palm bends", async () => {
      lcg().pose(0, pose(0, 0.7));
      await until(() => expect(lcg().round(0).over).toBeLessThan(2.4), { timeout: SLOW }); // its own lean, and the wind
      lcg().pose(0, pose(0, 9.8));
      await until(() => expect(lcg().round(0).over).toBeGreaterThan(3.8), { timeout: SLOW });
    });

    await step("moss: the dry side of the trunk holds anywhere", async () => {
      const x = 0.8;
      lcg().pose(0, pose(x, 2.75)); // hands at 4
      const mark = lcg().events().length;
      move(a, "lh", 0, -0.22 / 1.2); // 4.22 m: moss in front, bark here
      expect(since(mark)).toContain("grip");
      expect(since(mark)).not.toContain("slip");
    });

    await step("moss: a hand off the carved notches slips back", async () => {
      lcg().pose(0, pose(0, 2.75)); // hands on the notch at 4
      const mark = lcg().events().length;
      move(a, "lh", 0, -(4.22 - me().at.lh.y) / 1.2);
      expect(since(mark)).toContain("slip");
      expect(note(a)).toBe("Slipped!");
      expect(me().bal).toBeCloseTo(0.85, 2);
    });

    await step("ants: a hand put in a nest is stung, and cannot let go again for a moment", async () => {
      lcg().place(0, 2);
      const mark = lcg().events().length;
      move(a, "lh", 1, -(8.2 - me().at.lh.y) / 1.2); // up and right into the nest at 8.0-8.5 m
      expect(since(mark)).toContain("sting");
      expect(note(a)).toBe("Stung!");
      expect(me().stun.lh).toBeGreaterThan(0);
      a.limb("lh", 0, 0);
      expect(me().free).not.toContain("lh"); // refused while stung...
      a.letgo("lh"); // ...until the thumb lifts
    });

    await step("the zinc guard: feet slip off it, and step right over it", async () => {
      lcg().pose(0, pose(0, 7.1)); // feet at 6.4, just under it
      const mark = lcg().events().length;
      move(c, "lf", 0, -0.25 / 1.2);
      expect(since(mark)).toContain("slip");
      move(c, "lf", 0, -0.5 / 1.2);
      expect(since(mark)).toContain("grip");
      expect(me().at.lf.y).toBeGreaterThanOrEqual(6.85);
    });

    await step("a coin: the limb that grabs on it takes it, once", async () => {
      const had = me().coins;
      const n = lcg().coins().findIndex((p) => p.y > 5 && p.y < 6.2);
      const p = lcg().coins()[n];
      lcg().pose(0, pose(p.x + 0.2, p.y - 1.75)); // the left hand half a metre under it
      move(a, "lh", 0, -0.5 / 1.2);
      expect(me().coins).toBe(had + 1);
      expect(note(a)).toBe("+1 coin!");
      move(a, "lh", 0, 0);
      expect(me().coins).toBe(had + 1);
    });

    await step("the top: a hand on the coconuts ends the round, everyone wins", async () => {
      lcg().pose(0, { lh: { x: 0.1, y: 11.2 }, rh: { x: 0.25, y: 11.2 }, lf: { x: -0.15, y: 9.6 }, rf: { x: 0.15, y: 9.6 } });
      move(b, "rh", 0, -0.375);
      await until(() => expect(sceneOf(canvasElement).results).toBeDefined(), { timeout: SLOW });
      expect(sceneOf(canvasElement).title).toMatch(/^Top in \d+:\d\d with \d+ coins?!$/);
      const r = sceneOf(canvasElement).results!;
      expect(r).toHaveLength(4);
      expect(r.every((x) => x.winner)).toBe(true);
      expect(lcg().sfx()).toEqual(expect.arrayContaining(["whistle", "thud", "fall", "ding", "fanfare"]));
    });
  },
};

/** Which pads each phone gets: four limbs on one phone, a pair, one each, five players (two climbers), and nine (one cheers). */
export const Pads: Story = {
  play: async ({ canvasElement, step }) => {
    const cases: [number, string[][]][] = [
      [1, [["lh", "lf", "rh", "rf"]]],
      [3, [["lh"], ["rh"], ["lf", "rf"]]],
      [5, [["lh"], ["lh", "rh"], ["rh"], ["lf", "rf"], ["lf", "rf"]]],
      [9, [["lh"], ["lh"], ["rh"], ["rh"], ["lf"], ["lf"], ["rf"], ["rf"], []]],
    ];
    for (const [n, want] of cases)
      await step(`${n} player${n > 1 ? "s" : ""}`, async () => {
        const s = scene(panjatKelapa, { players: n, mode: "together", phase: "play" });
        canvasElement.replaceChildren(s.el);
        await until(() => expect(s.pads.map(limbsOf)).toEqual(want), { timeout: SLOW });
        if (n === 9) expect(s.pads[8].el.querySelector(".hint")?.textContent).toMatch(/cheer/);
        await until(() => expect(lcg().views()).toBe(n >= 5 ? 2 : 1), { timeout: SLOW });
      });
  },
};

/** Four against four, side by side: two palms, the screen split in two. */
export const Race: Story = {
  args: { players: 8, mode: "race" },
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(lcg()).toBeDefined(), { timeout: SLOW });
    await until(() => expect(lcg().views()).toBe(2), { timeout: SLOW });
    for (let i = 0; i < 10; i++) await new Promise((r) => requestAnimationFrame(r)); // a few whole frames with everything in
    if (quality.lite) expect(lcg().calls()).toBeLessThanOrEqual(DRAW_BUDGET);
    const p = lcg().coins().find((c) => c.y > 5 && c.y < 6.2)!;
    lcg().pose(1, pose(p.x + 0.2, p.y - 1.75));
    move(sceneOf(canvasElement).pads[1], "lh", 0, -0.5 / 1.2); // Kuning has a coin...
    lcg().pose(0, pose(0, 9)); // ...and Biru is higher when the clock runs out: the coin wins
    lcg().warp(400);
    await until(() => expect(sceneOf(canvasElement).results).toBeDefined(), { timeout: SLOW });
    expect(sceneOf(canvasElement).title).toBe("Kuning wins, 1–0 on points!");
  },
};

/** Two players racing: each drives a whole climber on four pads. */
export const RaceDuo: Story = {
  args: { players: 2, mode: "race" },
  play: async ({ canvasElement }) => {
    const { pads } = sceneOf(canvasElement);
    await waitFor(() => expect(lcg()).toBeDefined(), { timeout: SLOW });
    const all = ["lh", "lf", "rh", "rf"];
    await until(() => expect(pads.map(limbsOf)).toEqual([all, all]), { timeout: SLOW });
    expect(lcg().roles().climbers).toBe(2);
    expect(lcg().views()).toBe(2);
  },
};

/** One player, all four limbs on one phone: a hand and a foot at once with two thumbs. */
export const Solo: Story = {
  args: { players: 1 },
  play: async ({ canvasElement }) => {
    const [a] = sceneOf(canvasElement).pads;
    await waitFor(() => expect(lcg()).toBeDefined(), { timeout: SLOW });
    await until(() => expect(limbsOf(a)).toHaveLength(4), { timeout: SLOW });
    a.limb("lh", 0, -0.4 * DRAG);
    a.limb("rf", 0, -0.4 * DRAG);
    expect(me().free).toEqual(["lh", "rf"]);
    a.letgo("lh");
    a.letgo("rf");
    expect(me().at.lh.y).toBeCloseTo(2.25, 1); // as far as an arm goes with both feet on the ground
    expect(me().at.rf.y).toBeCloseTo(0.48, 1);
  },
};

/** The lobby with five players in "One climber": too many for one, so two climbers race while they wait. */
export const Lobby: Story = {
  args: { players: 5, phase: "lobby" },
  play: async () => {
    await waitFor(() => expect(lcg()).toBeDefined(), { timeout: SLOW });
    await until(() => expect(lcg().views()).toBe(2), { timeout: SLOW });
    expect(lcg().roles().climbers).toBe(2);
  },
};
