import type { Meta, StoryObj } from "@storybook/html-vite";
import { expect, waitFor } from "storybook/test";
import { TAMBING } from "../../src/games/tambang-map";
import { tambangRush } from "../../src/games/tambang-rush";
import { scene, sceneOf, type SceneOptions } from "../harness";

const meta: Meta<SceneOptions> = {
  title: "Tambang Rush",
  render: (args) => scene(tambangRush, args).el,
  args: { players: 4, phase: "play", mode: "ffa" },
  argTypes: {
    players: { control: { type: "range", min: 1, max: 8 } },
    phase: { control: "inline-radio", options: ["lobby", "play"] },
    mode: { control: "inline-radio", options: ["ffa", "teams"] },
  },
};
export default meta;
type Story = StoryObj<SceneOptions>;

/** A round for four, free for all. Drag a phone's stick (direction = heading, distance = throttle), or click a phone and use WASD. */
export const Round: Story = {};
/** Eight boats, Biru against Kuning: fares pooled per team, bumping a teammate throws nobody. */
export const Teams: Story = { args: { players: 8, mode: "teams" } };
/** The pre-game river: practise docking, nothing counts. */
export const Lobby: Story = { args: { phase: "lobby" } };

type Boat = { x: number; z: number; h: number; v: number; riders: number[]; fare: number; trips: number; bench: number; foul: number; boost: number; team: number; wobble: number };
type Hooks = {
  ids(): string[];
  boat(id: string): Boat;
  place(id: string, x: number, z: number, h?: number): void;
  spawnAt(i: number, to?: number): number;
  give(id: string, to: number): void;
  custs(): { state: string; at: number; to: number; fare: number; x: number; z: number }[];
  quiet(on: boolean): void;
  addJunk(kind: string, x: number, z: number): void;
  ship(dir: number): void;
  shipZ(): number | null;
  bench(x: number, z: number): void;
  warp(sec: number): void;
  score(): number[];
  sfx(): string[];
};
const lcg = () => (window as unknown as { __lcg: Hooks }).__lcg;
const noteText = (pad: { el: HTMLElement }) => pad.el.querySelector(".pad-note")?.textContent ?? "";
const T = (name: string) => TAMBING.findIndex((t) => t.name === name);
const SLOW = 15000;
/** waitFor on the game's clock: fails only after `timeout` ms AND 120 drawn frames (software GL can stall the page). */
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

/**
 * One long run: pick up at the wharf, drive, drop off in Kampong Ayer for the fare; ram a rival so their passenger
 * goes overboard and fish them out; throw one out with a hard turn; foul the propeller on rubbish; take the extra
 * bench; see the ship come through; read the summary. Steering goes through the phones; the hooks set each scene.
 */
export const Playthrough: Story = {
  args: { players: 3 },
  play: async ({ canvasElement, step }) => {
    const { pads } = sceneOf(canvasElement);
    const [a, b, c] = pads;
    await waitFor(() => expect(lcg()).toBeDefined(), { timeout: 15000 });
    const [A, B, C] = [a, b, c].map((p) => p.player.id);
    lcg().quiet(true); // no random customers, rubbish, ships or AI taxis: each step sets its own scene

    await step("stop beside a tambing: the customer climbs in", async () => {
      const d3 = TAMBING[T("Darat 2")];
      lcg().place(A, d3.x, d3.z, Math.PI / 2);
      lcg().spawnAt(T("Darat 2"), T("Tamoi W"));
      await until(() => expect(lcg().boat(A).riders).toEqual([T("Tamoi W")]), { timeout: SLOW });
      await until(() => expect(noteText(a)).toContain("Tamoi W"), { timeout: SLOW }); // the phone says where to
    });

    await step("drive with the stick: it heads where the stick points", async () => {
      const x0 = lcg().boat(A).x;
      a.stick(0, 1, 0);
      await until(() => expect(lcg().boat(A).x).toBeGreaterThan(x0 + 3), { timeout: SLOW });
      a.rest(0);
    });

    await step("drop off in Kampong Ayer: paid the fare", async () => {
      const tw = TAMBING[T("Tamoi W")];
      lcg().place(A, tw.x, tw.z, -Math.PI / 2);
      await until(() => expect(lcg().boat(A).trips).toBe(1), { timeout: SLOW });
      expect(lcg().boat(A).fare).toBeGreaterThanOrEqual(3);
      expect(lcg().boat(A).riders).toEqual([]);
      expect(lcg().sfx()).toContain("ding");
    });

    await step("ram a rival broadside: their passenger goes overboard, and anyone can fish them out", async () => {
      lcg().give(A, T("Saba E"));
      lcg().place(A, -20, -10, Math.PI / 2);
      lcg().place(B, -20, -18, 0);
      b.stick(0, 0, 1); // straight at A
      await until(() => expect(lcg().boat(A).riders).toEqual([]), { timeout: SLOW });
      b.rest(0);
      await until(() => expect(lcg().custs().some((k) => k.state === "swim")).toBe(true), { timeout: SLOW });
      const swimmer = lcg().custs().find((k) => k.state === "swim")!;
      lcg().place(A, 0, 15, 0); // or the boat that lost them may fish them out first
      lcg().place(B, swimmer.x + 1, swimmer.z, 0);
      await until(() => expect(lcg().boat(B).riders).toEqual([T("Saba E")]), { timeout: SLOW }); // B took A's fare
    });

    await step("a hard turn at full speed keeps the passenger aboard", async () => {
      lcg().place(A, 0, 15, 0); // out of the way
      lcg().place(B, 3, 15, 0);
      lcg().give(C, T("Darat 1"));
      lcg().place(C, -18, -16, 0);
      c.stick(0, 0, 1);
      await until(() => expect(lcg().boat(C).v).toBeGreaterThan(6.5), { timeout: SLOW });
      c.stick(0, -1, 0); // hard left
      await new Promise((r) => setTimeout(r, 1500));
      expect(lcg().boat(C).riders).toHaveLength(1);
      c.rest(0);
    });

    await step("three bits of rubbish in a row foul the propeller", async () => {
      lcg().place(C, -20, -18, 0);
      for (const z of [-15, -13.5, -12]) lcg().addJunk("bag", -20, z);
      c.stick(0, 0, 1);
      await until(() => expect(lcg().boat(C).foul).toBeGreaterThan(0), { timeout: SLOW });
      c.rest(0);
      expect(lcg().sfx()).toContain("squelch");
    });

    await step("the extra bench: four seats for a while", async () => {
      lcg().place(A, 0, 10, 0);
      lcg().bench(0, 10.5);
      await until(() => expect(lcg().boat(A).bench).toBeGreaterThan(0), { timeout: SLOW });
      await until(() => expect(noteText(a)).toContain("4 seats"), { timeout: SLOW });
    });

    await step("Boost and Hon", async () => {
      await a.tap("Boost");
      await until(() => expect(lcg().boat(A).boost).toBeGreaterThan(0), { timeout: SLOW });
      lcg().place(A, -5, 0, 0);
      lcg().place(B, -5, 6, 0);
      await a.tap("Hon");
      await until(() => expect(lcg().boat(B).wobble).toBeGreaterThan(0), { timeout: SLOW }); // a rival ahead eases off
      expect(lcg().sfx()).toContain("horn");
    });

    await step("the cruise ship sails through", async () => {
      lcg().ship(1);
      await until(() => expect(lcg().shipZ()).not.toBeNull(), { timeout: SLOW });
    });

    await step("time is up: the biggest fare wins", async () => {
      lcg().warp(400);
      await until(() => expect(sceneOf(canvasElement).results?.length).toBe(3), { timeout: SLOW });
      const r = sceneOf(canvasElement).results!;
      expect(r[0].id).toBe(A); // A made the only delivery
      expect(r[0].winner).toBe(true);
      expect(r[0].detail).toMatch(/^B\$\d+\.\d\d · 1 trip$/);
    });
  },
};
