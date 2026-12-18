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
  dazed(id: string): boolean;
  gate(): number;
  score(id: string): number;
};
const lcg = () => (window as unknown as { __lcg: Hooks }).__lcg;
// a software-rendered headless browser draws only a few frames a second, and the game's time slows with it
const SLOW = 15000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/**
 * waitFor, but the game's clock, not the wall's: it fails only after `timeout` ms AND 120 drawn frames. Software GL can
 * stall the page for longer than a timeout (compiling shaders); the game does not move then, so a plain timeout
 * failed with the game a frame or two from passing.
 */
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
 * One long run, as the players would: walk and pick up a coin, jump, climb the stairs and a tier, fall off a
 * beam, hold the plate so a teammate crosses to the vault, boost off a head onto the pillar, shove a rival,
 * run the clock out and read the summary. Movement goes through the phones' sticks and buttons; the hooks
 * only set the scene between steps.
 */
export const Playthrough: Story = {
  args: { players: 3 },
  play: async ({ canvasElement, step }) => {
    const { pads, room } = sceneOf(canvasElement);
    const [a, b, c] = pads;
    await waitFor(() => expect(lcg()).toBeDefined(), { timeout: 15000 }); // the arena loads on demand
    const A = a.player.id;
    const y = (id: string) => lcg().pos(id)[1];
    const SPAWN = { x: -12, z: 9.5 }; // open ground, clear of plates and towers
    const toSpawn = (id: string) => lcg().teleport(id, SPAWN.x, SPAWN.z);

    await step("walk with the stick", async () => {
      toSpawn(A);
      a.stick(0, 1, 0);
      await until(() => expect(lcg().pos(A)[0]).toBeGreaterThan(SPAWN.x + 1.5), { timeout: SLOW });
      a.rest(0);
    });

    await step("walk onto a coin and pick it up", async () => {
      const coin = lcg().coins().find((k) => k.y === 0 && k.v === 1)!;
      lcg().teleport(A, coin.x - 0.8, coin.z); // ground coins keep 0.9 m clear of the towers
      a.stick(0, 1, 0);
      await until(() => expect(lcg().score(A)).toBe(1), { timeout: SLOW });
      a.rest(0);
    });

    await step("jump", async () => {
      await a.tap("Jump");
      await until(() => expect(y(A)).toBeGreaterThan(0.4), { timeout: SLOW });
      await until(() => expect(y(A)).toBeLessThan(0.05), { timeout: SLOW }); // and lands
    });

    await step("walk up the stairs", async () => {
      lcg().teleport(A, -13, 1.6);
      a.stick(0, 0, -1); // up the screen: toward the towers
      await until(() => expect(y(A)).toBeGreaterThan(0.75), { timeout: SLOW });
      a.rest(0);
    });

    await step("jump up a tier (0.8 to 1.6) and take its 5", async () => {
      lcg().teleport(A, -13.4, -1.6, 0.8);
      a.stick(0, 1, 0);
      await a.tap("Jump");
      await until(() => expect(lcg().score(A)).toBeGreaterThanOrEqual(6), { timeout: SLOW });
      a.rest(0);
    });

    await step("step off a beam: a long fall leaves you dizzy", async () => {
      lcg().teleport(A, 2.2, -1.6, 3.2);
      a.stick(0, 0, 1);
      await until(() => expect(lcg().dazed(A)).toBe(true), { timeout: SLOW });
      a.rest(0);
      expect(y(A)).toBeLessThan(0.05);
    });

    await step("one holds the plate, the other crosses the bridge to the vault", async () => {
      lcg().teleport(b.player.id, 4, 7.5, 0.35);
      await until(() => expect(lcg().gate()).toBe(1), { timeout: SLOW });
      const before = lcg().score(A);
      lcg().teleport(A, 0, -2.2, 3.2);
      a.stick(0, 0, -1);
      await until(() => expect(lcg().score(A)).toBeGreaterThanOrEqual(before + 10), { timeout: SLOW * 2 });
      a.rest(0);
      expect(y(A)).toBeCloseTo(3.2, 1);
      lcg().teleport(b.player.id, SPAWN.x + 3, SPAWN.z); // let go: the bridge pulls back
      await until(() => expect(lcg().gate()).toBe(0), { timeout: SLOW });
    });

    await step("stand on a friend's head and jump to the lone pillar", async () => {
      const B = b.player.id;
      lcg().teleport(B, 0, 6.8);
      lcg().teleport(A, 0, 6.8, 2);
      await until(() => expect(y(A)).toBeCloseTo(1.7, 1), { timeout: SLOW }); // feet on the head
      const before = lcg().score(A);
      a.stick(0, 0, -0.55); // gently: about 2 m in the air, onto the pillar's 10 (-0.4 peaked right over the edge: frame timing decided it)
      await a.tap("Jump");
      await until(() => expect(lcg().score(A)).toBe(before + 10), { timeout: SLOW });
      a.rest(0);
    });

    await step("push a rival it is facing", async () => {
      toSpawn(A);
      a.stick(0, 1, 0); // walk east a little: that is the way it now faces
      await until(() => expect(lcg().pos(A)[0]).toBeGreaterThan(SPAWN.x + 0.5), { timeout: SLOW });
      a.rest(0);
      await sleep(300);
      const [x, , z] = lcg().pos(A);
      lcg().teleport(b.player.id, x + 1.2, z);
      lcg().teleport(c.player.id, x - 1.2, z); // behind: must not be hit
      await a.tap("Push");
      await until(() => expect(lcg().pos(b.player.id)[0]).toBeGreaterThan(x + 2.5), { timeout: SLOW });
      expect(Math.abs(lcg().pos(c.player.id)[0] - (x - 1.2))).toBeLessThan(0.6);
    });

    await step("time runs out: the summary lists everyone", async () => {
      lcg().warp(200);
      await until(() => expect(sceneOf(canvasElement).results).toBeDefined(), { timeout: SLOW });
      const r = sceneOf(canvasElement).results!;
      expect(r).toHaveLength(3);
      expect(r.some((x) => x.winner)).toBe(true);
      expect(r.find((x) => x.id === A)!.detail).not.toMatch(/^0 /);
      expect(room.players.size).toBe(3);
    });
  },
};
