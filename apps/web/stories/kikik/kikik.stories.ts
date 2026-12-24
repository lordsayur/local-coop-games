import type { Meta, StoryObj } from "@storybook/html-vite";
import { expect } from "storybook/test";
import { kikik } from "../../src/games/kikik";
import { scene, sceneOf, type SceneOptions } from "../harness";

const meta: Meta<SceneOptions> = {
  title: "Kikik",
  render: (args) => scene(kikik, args).el,
  args: { players: 4, phase: "play", mode: "ffa" },
  argTypes: {
    players: { control: { type: "range", min: 1, max: 8 } },
    phase: { control: "inline-radio", options: ["lobby", "play"] },
    mode: { control: "inline-radio", options: ["ffa", "teams"] },
  },
};
export default meta;
type Story = StoryObj<SceneOptions>;

/** A round for four, free for all. The stick (or WASD on a clicked phone) walks; hold Pull in or Let out for the string. */
export const Round: Story = {};
/** Eight fliers, Biru against Kuning: team-mates' strings pass each other. */
export const Teams: Story = { args: { players: 8, mode: "teams" } };
/** Alone: the village kid flies against you. */
export const Solo: Story = { args: { players: 1 } };
/** Before the round: fly and cut, nothing counts. */
export const Lobby: Story = { args: { phase: "lobby", players: 2 } };

type FlierState = { x: number; z: number; len: number; up: boolean; cuts: number; lost: number; thin: number; safe: number; kite: { x: number; y: number; z: number } };
type Hooks = {
  ids(): string[];
  flier(id: string): FlierState;
  place(id: string, x: number, z: number): void;
  len(id: string, m: number): void;
  safe(id: string, s: number): void;
  sink(id: string, k: number): void;
  misses(): { a: string; b: string; gap: number }[];
  thin(id: string, k: number): void;
  wind(to: [number, number][] | null): void;
  touches(): { a: string; b: string; ra: number; rb: number }[];
  warp(s: number): void;
  sfx(): string[];
  seen(): number[][];
};
const lcg = () => (window as unknown as { __lcg: Hooks }).__lcg;
const SLOW = 15000;
/** waitFor on the game's clock: fails only after `timeout` ms AND 120 drawn frames (software GL can stall the page). */
const until = async (check: () => void, timeout = SLOW) => {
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
/** Low blows left, the middle right: strings of 10 m and 16 m lean apart, so hands the other way round cross them. */
const CROSS: [number, number][] = [[-0.7, 5], [0.7, 6], [0.7, 8]];

/** Strings crossed in a steady wind, both hands still: what a touch looks like (the dial shows how thick each string still is). */
export const Crossed: Story = {
  args: { players: 2 },
  play: async () => {
    await until(() => expect(window).toHaveProperty("__lcg"), 60000);
    const [A, B] = lcg().ids();
    lcg().wind(CROSS);
    lcg().safe(A, 0), lcg().safe(B, 0);
    lcg().len(A, 10.5), lcg().len(B, 16);
    lcg().place(A, 3, 2), lcg().place(B, -3, 2);
    await until(() => expect(lcg().touches()).toHaveLength(1));
  },
};

/** The end-to-end run, through the real phones. */
export const Playthrough: Story = {
  args: { players: 2 },
  play: async ({ canvasElement, step }) => {
    await until(() => expect(window).toHaveProperty("__lcg"), 60000);
    const { pads } = sceneOf(canvasElement);
    const [a, b] = pads;
    const [A, B] = lcg().ids();
    const f = (id: string) => lcg().flier(id);

    await step("both kites are up from the start, everyone in sight", async () => {
      for (const id of [A, B]) expect(f(id).kite.y).toBeGreaterThan(9);
      for (const [x, y] of lcg().seen()) expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThan(1);
    });
    await step("the stick walks the flier and the kite follows", async () => {
      lcg().wind([[0, 5], [0, 5], [0, 5]]);
      const x0 = f(A).x;
      a.stick(0, 1, 0);
      await until(() => expect(f(A).x).toBeGreaterThan(x0 + 2));
      a.rest(0);
      await until(() => expect(Math.abs(f(A).kite.x - f(A).x)).toBeLessThan(1.5));
    });
    await step("Let out: more string, a higher kite; Pull in: less", async () => {
      const y0 = f(A).kite.y;
      a.down("Let out");
      await until(() => expect(f(A).len).toBeGreaterThan(24));
      a.up("Let out");
      await until(() => expect(f(A).kite.y).toBeGreaterThan(y0 + 3));
      a.down("Pull in");
      await until(() => expect(f(A).len).toBeLessThan(18));
      a.up("Pull in");
    });
    await step("each layer blows its own way: string length steers the kite sideways", async () => {
      lcg().wind(CROSS);
      lcg().len(A, 10);
      await until(() => expect(f(A).kite.x - f(A).x).toBeLessThan(-2));
      lcg().len(A, 16);
      await until(() => expect(f(A).kite.x - f(A).x).toBeGreaterThan(2));
    });
    await step("left alone in a weak wind the kite sinks and lands; then it goes up again", async () => {
      lcg().wind([[-0.7, 3], [0.7, 3], [0.7, 3]]);
      lcg().sink(A, 0.24);
      await until(() => expect(a.el.querySelector(".pad-note")?.textContent).toMatch(/Sinking/));
      lcg().sink(A, 0.97);
      await until(() => expect(f(A).up).toBe(false));
      expect(f(B).cuts).toBe(0); // nobody's point
      await until(() => expect(f(A).up).toBe(true), 20000);
      lcg().wind(CROSS);
    });
    await step("far apart in depth, strings pass over each other", async () => {
      lcg().safe(A, 0), lcg().safe(B, 0);
      lcg().sink(A, 0), lcg().sink(B, 0);
      lcg().len(A, 10.5), lcg().len(B, 16);
      lcg().place(A, 3, 4.5), lcg().place(B, -3, -4);
      await until(() => expect(lcg().misses()).toHaveLength(1));
      expect(lcg().touches()).toHaveLength(0);
    });
    await step("strings cross: the one that keeps running saws through the one that stands still", async () => {
      lcg().thin(A, 0.4), lcg().thin(B, 1);
      lcg().sink(A, 0), lcg().sink(B, 0);
      lcg().safe(A, 0), lcg().safe(B, 0);
      lcg().len(A, 10.5), lcg().len(B, 16);
      lcg().place(A, 3, 2), lcg().place(B, -3, 2);
      await until(() => expect(lcg().touches()).toHaveLength(1));
      expect(a.el.querySelector(".pad-note")?.textContent).toMatch(/Touching/);
      b.down("Let out");
      await until(() => expect(f(B).cuts).toBe(1), 30000);
      b.up("Let out");
      expect(f(A).lost).toBe(2); // the landing, and this
      expect(f(A).up).toBe(false);
      expect(f(B).up).toBe(true);
      expect(lcg().sfx()).toContain("snap");
      expect(lcg().sfx()).toContain("scrape");
    });
    await step("five seconds later: a new string and up again", async () => {
      await until(() => expect(f(A).up).toBe(true), 20000);
      expect(f(A).thin).toBe(1);
      await until(() => expect(f(A).kite.y).toBeGreaterThan(9));
    });
    await step("time is up: the most cuts wins", async () => {
      lcg().warp(400);
      await until(() => expect(sceneOf(canvasElement).results).toHaveLength(2));
      const r = sceneOf(canvasElement).results!;
      expect(r[0]).toMatchObject({ id: B, winner: true, detail: "1 cut · lost 0" });
      expect(r[1].winner).toBe(false);
    });
  },
};
