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
  climbers(): { at: At; free: string[]; bal: number; crouch: boolean; busy: number; set: Record<string, boolean>; stun: Record<string, number>; height: number; pelvis: number; ready: boolean }[];
  roles(): { climbers: number; team: Record<string, number>; limbs: Record<string, string[]> };
  views(): number;
  place(i: number, ring: number): void;
  pose(i: number, at: At): void;
  arm(i: number): void;
  warp(sec: number): void;
  events(): { i: number; e: string; l?: string; h?: number }[];
  calls(): number;
  sfx(): string[];
  dressed(): boolean;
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
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const limbsOf = (p: Pad) => [...p.el.querySelectorAll<HTMLElement>(".limb")].map((b) => b.dataset.limbs);
const note = (p: Pad) => p.el.querySelector(".pad-note")?.textContent;
const me = () => lcg().climbers()[0];
const since = (mark: number) => lcg().events().slice(mark).map((e) => e.e);
/** One move through the phone: press the pad, drag it (x, y in -1..1 of a full drag, y down), lift. */
const move = (p: Pad, limb: string, x: number, y: number) => (p.limb(limb, x * DRAG, y * DRAG), p.letgo(limb));
/** Hands hugging the zinc guard, feet on its bottom edge: only a jump of 1.28 m or more gets the feet over it. */
const STALL: At = { lh: { x: -0.1, y: 7.95 }, rh: { x: 0.1, y: 7.95 }, lf: { x: -0.15, y: 6.3 }, rf: { x: 0.15, y: 6.3 } };

/** Draw calls a frame may take in a race (two views, every pass counted), at lite quality: measured 211-271 (8 players, 2026-12-19). */
const DRAW_BUDGET = 320;

/** A round with four phones, one limb each, no script: drag the pads (also what `e2e/previews.mjs` films). */
export const Round: Story = {};

/**
 * One long climb, four phones, one limb each, everything through the real pads: a cycle up, two hands off (a fall),
 * a phone that drops and comes back (its limb goes to a teammate and back), the moss, the ants, a sloppy jump at the
 * zinc guard (back to the 6 m ring), a synced one over it, a jump before every limb grips (it fizzles), and the top.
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

    await step("moss: a hand off the carved notches slips back", async () => {
      lcg().place(0, 1); // the 3 m ring: hands on the notch at 4.6
      const mark = lcg().events().length;
      move(a, "lh", 0, -(4.85 - me().at.lh.y) / 1.2);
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

    await step("a sloppy jump at the zinc guard: presses too far apart, and the climber slides to the 6 m ring", async () => {
      lcg().pose(0, STALL);
      lcg().arm(0);
      const mark = lcg().events().length;
      for (const [p, l] of [[a, "lh"], [b, "rh"], [c, "lf"], [d, "rf"]] as const) {
        p.limb(l, 0, 0);
        await sleep(130);
      }
      await until(() => expect(since(mark)).toContain("fall"), { timeout: SLOW });
      for (const [p, l] of [[a, "lh"], [b, "rh"], [c, "lf"], [d, "rf"]] as const) p.letgo(l);
      expect(me().height).toBeCloseTo(7.95, 2);
      expect(me().pelvis).toBeLessThan(6.85);
    });

    await step("a synced jump: all four press together, swipe up, let go: over the guard", async () => {
      lcg().pose(0, STALL);
      lcg().arm(0);
      const mark = lcg().events().length;
      const all = [[a, "lh"], [b, "rh"], [c, "lf"], [d, "rf"]] as const;
      for (const [p, l] of all) p.limb(l, 0, 0);
      expect(me().crouch).toBe(true);
      expect(note(a)).toBe("Swipe up, let go!");
      for (const [p, l] of all) p.limb(l, 0, -DRAG);
      for (const [p, l] of all) p.letgo(l);
      expect(since(mark)).toContain("jump");
      expect(Math.min(me().at.lf.y, me().at.rf.y)).toBeGreaterThanOrEqual(7.7);
      expect(me().ready).toBe(false); // every limb must grip once before the next jump
    });

    await step("jumping again before every limb has gripped fizzles", async () => {
      await until(() => expect(me().busy).toBe(0), { timeout: SLOW });
      const mark = lcg().events().length;
      const bal = me().bal;
      const all = [[a, "lh"], [b, "rh"], [c, "lf"], [d, "rf"]] as const;
      for (const [p, l] of all) p.limb(l, 0, 0);
      expect(since(mark)).toContain("fizzle");
      expect(note(c)).toBe("Grip first!");
      expect(me().bal).toBeLessThan(bal);
      for (const [p, l] of all) p.letgo(l);
      expect(me().free).toEqual([]);
    });

    await step("the top: a hand on the coconuts ends the round, everyone wins", async () => {
      lcg().pose(0, { lh: { x: 0.1, y: 11.2 }, rh: { x: 0.25, y: 11.2 }, lf: { x: -0.15, y: 9.6 }, rf: { x: 0.15, y: 9.6 } });
      move(b, "rh", 0, -0.375);
      await until(() => expect(sceneOf(canvasElement).results).toBeDefined(), { timeout: SLOW });
      expect(sceneOf(canvasElement).title).toMatch(/^Top in \d+:\d\d!$/);
      const r = sceneOf(canvasElement).results!;
      expect(r).toHaveLength(4);
      expect(r.every((x) => x.winner)).toBe(true);
      expect(lcg().sfx()).toEqual(expect.arrayContaining(["whistle", "thud", "fall", "whoosh", "fanfare"]));
    });
  },
};

/** Which pads each phone gets: four limbs on one phone, a pair, one each, five players (two climbers), and nine (one cheers). */
export const Pads: Story = {
  play: async ({ canvasElement, step }) => {
    const cases: [number, string[][]][] = [
      [1, [["lh", "lh lf", "lf", "rh", "rh rf", "rf"]]],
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
    await until(() => expect(lcg().dressed()).toBe(true), { timeout: SLOW });
    for (let i = 0; i < 10; i++) await new Promise((r) => requestAnimationFrame(r)); // a few whole frames with everything in
    if (quality.lite) expect(lcg().calls()).toBeLessThanOrEqual(DRAW_BUDGET);
    lcg().place(1, 1); // Kuning is a ring higher when the clock runs out
    lcg().warp(400);
    await until(() => expect(sceneOf(canvasElement).results).toBeDefined(), { timeout: SLOW });
    expect(sceneOf(canvasElement).title).toMatch(/^Kuning wins! \d+\.\d m to \d+\.\d m$/);
  },
};

/** Two players racing: each drives a whole climber, four pads and two "both" seams. */
export const RaceDuo: Story = {
  args: { players: 2, mode: "race" },
  play: async ({ canvasElement }) => {
    const { pads } = sceneOf(canvasElement);
    await waitFor(() => expect(lcg()).toBeDefined(), { timeout: SLOW });
    const all = ["lh", "lh lf", "lf", "rh", "rh rf", "rf"];
    await until(() => expect(pads.map(limbsOf)).toEqual([all, all]), { timeout: SLOW });
    expect(lcg().roles().climbers).toBe(2);
    expect(lcg().views()).toBe(2);
  },
};

/** One player, all four limbs: two thumbs on the "both" seams jump the zinc guard. */
export const Solo: Story = {
  args: { players: 1 },
  play: async ({ canvasElement }) => {
    const [a] = sceneOf(canvasElement).pads;
    await waitFor(() => expect(lcg()).toBeDefined(), { timeout: SLOW });
    await until(() => expect(limbsOf(a)).toHaveLength(6), { timeout: SLOW });
    lcg().pose(0, STALL);
    lcg().arm(0);
    const mark = lcg().events().length;
    a.limb("lh lf", 0, 0);
    a.limb("rh rf", 0, 0);
    expect(me().crouch).toBe(true);
    a.limb("lh lf", 0, -DRAG);
    a.limb("rh rf", 0, -DRAG);
    a.letgo("lh lf");
    a.letgo("rh rf");
    expect(since(mark)).toContain("jump");
    expect(Math.min(me().at.lf.y, me().at.rf.y)).toBeGreaterThanOrEqual(7.7);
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
