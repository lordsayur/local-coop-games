import type { Meta, StoryObj } from "@storybook/html-vite";
import { expect, waitFor } from "storybook/test";
import { coinClash } from "../../src/games/coin-clash";
import { scene, sceneOf, type SceneOptions } from "../harness";

const meta: Meta<SceneOptions> = {
  title: "Coin Clash",
  render: (args) => scene(coinClash, args).el,
  args: { players: 4, mode: "ffa", phase: "play" },
  argTypes: {
    players: { control: { type: "range", min: 1, max: 8 } },
    mode: { control: "inline-radio", options: ["ffa", "teams"] },
    phase: { control: "inline-radio", options: ["lobby", "play"] },
  },
};
export default meta;
type Story = StoryObj<SceneOptions>;

/** A round with four players. Drag a phone's stick, or click a phone and use WASD. */
export const FreeForAll: Story = {};
/** Same, two teams (even/odd seats). */
export const Teams: Story = { args: { mode: "teams" } };
/** The pre-game arena: warm up, try the jumps, before the round. */
export const Lobby: Story = { args: { phase: "lobby" } };
/** The most players the game takes. */
export const FullHouse: Story = { args: { players: 8 } };

type Hooks = {
  pos(id: string): [number, number, number];
  coins(): { x: number; z: number; y: number; v: number }[];
  teleport(id: string, x: number, z: number, y?: number): void;
  warp(sec: number): void;
};
const lcg = () => (window as unknown as { __lcg: Hooks }).__lcg;
// a software-rendered headless browser draws only a few frames a second, and the game's time slows with it
const SLOW = 15000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One long run, as the players would: walk and pick up a coin, jump, shove a rival, run the
 * clock out and read the summary. Everything goes through the phones' sticks and buttons.
 */
export const Playthrough: Story = {
  args: { players: 3 },
  play: async ({ canvasElement, step }) => {
    const { pads, room } = sceneOf(canvasElement);
    const [a, b, c] = pads;
    await waitFor(() => expect(lcg()).toBeDefined(), { timeout: 15000 }); // the arena loads on demand

    // The spawn row is open ground; coins are random, so every step that must not hit an obstacle starts from a known place.
    const SPAWN = { x: -16, z: 10.8 };
    const toSpawn = (id: string) => lcg().teleport(id, SPAWN.x, SPAWN.z);

    await step("walk with the stick", async () => {
      toSpawn(a.player.id);
      a.stick(0, 1, 0);
      await waitFor(() => expect(lcg().pos(a.player.id)[0]).toBeGreaterThan(SPAWN.x + 1.5), { timeout: SLOW });
      a.rest(0);
    });

    await step("walk onto a coin and pick it up", async () => {
      const coin = lcg().coins().find((k) => k.y === 0 && k.v === 1)!;
      lcg().teleport(a.player.id, coin.x - 0.8, coin.z); // coins keep 0.9 m clear around them: a short, unobstructed walk
      const before = lcg().coins().length;
      a.stick(0, 1, 0);
      await waitFor(() => expect(lcg().coins().length).toBe(before - 1), { timeout: SLOW });
      a.rest(0);
    });

    await step("jump", async () => {
      await a.tap("Jump");
      await waitFor(() => expect(lcg().pos(a.player.id)[1]).toBeGreaterThan(0.4), { timeout: SLOW });
      await waitFor(() => expect(lcg().pos(a.player.id)[1]).toBeLessThan(0.05), { timeout: SLOW }); // and lands
    });

    await step("push a rival it is facing", async () => {
      toSpawn(a.player.id);
      a.stick(0, 1, 0); // walk east a little: that is the way it now faces
      await waitFor(() => expect(lcg().pos(a.player.id)[0]).toBeGreaterThan(SPAWN.x + 0.5), { timeout: SLOW });
      a.rest(0);
      const [x, , z] = lcg().pos(a.player.id);
      lcg().teleport(b.player.id, x + 1.2, z);
      lcg().teleport(c.player.id, x - 1.2, z); // behind: must not be hit
      await sleep(300);
      await a.tap("Push");
      await waitFor(() => expect(lcg().pos(b.player.id)[0]).toBeGreaterThan(x + 2.5), { timeout: SLOW });
      expect(Math.abs(lcg().pos(c.player.id)[0] - (x - 1.2))).toBeLessThan(0.5);
    });

    await step("time runs out: the summary lists everyone", async () => {
      lcg().warp(200);
      await waitFor(() => expect(sceneOf(canvasElement).results).toBeDefined(), { timeout: SLOW });
      const r = sceneOf(canvasElement).results!;
      expect(r).toHaveLength(3);
      expect(r.some((x) => x.winner)).toBe(true);
      expect(r.find((x) => x.id === a.player.id)!.detail).not.toMatch(/^0 /); // a picked up a coin
      expect(room.players.size).toBe(3);
    });
  },
};
