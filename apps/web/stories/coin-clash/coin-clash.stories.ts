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
  coins(): { x: number; z: number; y: number; v: number; up: boolean }[];
  teleport(id: string, x: number, z: number, y?: number): void;
  warp(sec: number): void;
  dazed(id: string): boolean;
  wet(id: string): boolean;
  rocks(): { x: number; y: number; z: number; held?: string }[];
  label(id: string): string;
  face(id: string, ry: number): void;
  clock(t: number | null): void;
  gates(): number[];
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
 * One long run, as the players would: hop from the home deck onto the first tower and take its coin, hop down
 * (no daze), step off into the river (a splash, wading), climb the stairs back, walk the balance beam, take a
 * long drop (dizzy), hold the plate so a teammate crosses the bridge, let go, see a coin come back, shove a
 * rival and read the summary. Movement goes through the phones' sticks and buttons; the hooks only set the
 * scene between steps (the stick is x, z: up the screen is -z, toward the crown).
 */
export const Playthrough: Story = {
  args: { players: 3 },
  play: async ({ canvasElement, step }) => {
    const { pads, room } = sceneOf(canvasElement);
    const [a, b, c] = pads;
    await waitFor(() => expect(lcg()).toBeDefined(), { timeout: 15000 }); // the arena loads on demand
    const A = a.player.id;
    const B = b.player.id;
    const y = (id: string) => lcg().pos(id)[1];
    const x = (id: string) => lcg().pos(id)[0];
    const deck = 0.8;

    await step("walk on the home deck", async () => {
      lcg().teleport(A, -13.6, 9, deck);
      a.stick(0, 1, 0);
      await until(() => expect(x(A)).toBeGreaterThan(-12.2), { timeout: SLOW });
      a.rest(0);
      for (const move of [{ x: NaN, y: 0 }, { x: Infinity, y: 1 }, { x: "1", y: 0 }, null, 7]) room.onInput(a.player, { move, jump: false }); // a phone can send anything
      await new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f)));
      expect(lcg().pos(A).every(Number.isFinite)).toBe(true);
    });

    await step("jump up onto the first tower and take its 2", async () => {
      lcg().teleport(A, -10.7, 8, deck); // on HOME, level with the first tower (JETI)
      a.stick(0, 0, -0.5); // half speed: the tower is only 2 m deep, and a slow frame must not carry us off its far edge
      await a.tap("Jump");
      await until(() => expect(lcg().score(A)).toBe(2), { timeout: SLOW });
      a.rest(0);
      await until(() => expect(y(A)).toBeCloseTo(1.6, 1), { timeout: SLOW });
    });

    await step("a coin comes back where it was", async () => {
      const coin = () => lcg().coins().find((k) => Math.abs(k.x + 10) < 0.01 && Math.abs(k.z - 6.5) < 0.01)!;
      expect(coin().up).toBe(false);
      lcg().teleport(A, -13.6, 9, deck);
      lcg().warp(7);
      await until(() => expect(coin().up).toBe(true), { timeout: SLOW });
    });

    await step("hop down a tier: no dizziness", async () => {
      lcg().teleport(A, -10, 5.8, 1.6);
      a.stick(0, 0, 1);
      await until(() => expect(y(A)).toBeCloseTo(deck, 1), { timeout: SLOW });
      expect(lcg().dazed(A)).toBe(false);
      a.rest(0);
    });

    await step("step off into the river: a splash, wading", async () => {
      lcg().teleport(A, -14, 7.8, deck);
      a.stick(0, 0, -1);
      await until(() => expect(lcg().wet(A)).toBe(true), { timeout: SLOW });
      a.rest(0);
      expect(y(A)).toBeLessThan(0.05);
      expect(lcg().dazed(A)).toBe(false);
    });

    await step("wade to the stairs and climb back up", async () => {
      lcg().teleport(A, -7.5, 9.5, 0);
      a.stick(0, -1, 0);
      await until(() => expect(y(A)).toBeGreaterThan(deck - 0.05), { timeout: SLOW });
      expect(lcg().wet(A)).toBe(false);
      a.rest(0);
    });

    await step("walk the balance beam for its 5", async () => {
      const before = lcg().score(A);
      lcg().teleport(A, -4, 3, 1.6); // the post at its start
      a.stick(0, 0, -1);
      // the 5 hangs mid-beam, 1.6 up: only someone standing on the beam takes it (a slow frame may carry on past the far post: no check of where A ends up)
      await until(() => expect(lcg().score(A)).toBeGreaterThanOrEqual(before + 5), { timeout: SLOW });
      a.rest(0);
    });

    await step("a long drop onto a deck leaves you dizzy", async () => {
      lcg().teleport(A, -11, -4.9, 3.6);
      await until(() => expect(lcg().dazed(A)).toBe(true), { timeout: SLOW });
      expect(y(A)).toBeCloseTo(deck, 1);
    });

    await step("one holds the plate, the other crosses the bridge", async () => {
      lcg().teleport(B, -8, -5.5, 0.35);
      await until(() => expect(lcg().gates()[0]).toBe(1), { timeout: SLOW });
      expect(lcg().gates()[1]).toBe(0); // the other side's bridge stays in
      const before = lcg().score(A);
      lcg().teleport(A, -13.25, -8, 3.2);
      a.stick(0, 1, 0);
      await until(() => expect(lcg().score(A)).toBeGreaterThanOrEqual(before + 15), { timeout: SLOW * 2 }); // the 5 on the tower, the 10 on the bridge
      a.rest(0);
      expect(y(A)).toBeCloseTo(3.2, 1);
    });

    await step("let go: the bridge pulls back", async () => {
      lcg().teleport(A, -13, 9, deck);
      lcg().teleport(B, -12.4, 9, deck);
      await until(() => expect(lcg().gates()[0]).toBe(0), { timeout: SLOW * 2 });
    });

    await step("alone, the rock stands in for a teammate: grab it, set it on the plate, the bridge runs", async () => {
      lcg().teleport(A, -11.6, -4.9, deck); // on the rock pile's deck, facing the rock
      lcg().face(A, Math.PI / 2);
      await until(() => expect(lcg().label(A)).toBe("Grab"), { timeout: SLOW }); // the phone's button says what it will do
      await a.tap("Push");
      await until(() => expect(lcg().rocks()[0].held).toBe(A), { timeout: SLOW });
      lcg().teleport(A, -9, -5.5, 0); // by the plate, in the water; the rock comes along
      lcg().face(A, Math.PI / 2);
      await until(() => expect(lcg().label(A)).toBe("Drop"), { timeout: SLOW });
      await sleep(350); // the hands are busy for 0.3 s after a grab: a fast machine gets here sooner
      await a.tap("Push");
      await until(() => expect(lcg().gates()[0]).toBe(1), { timeout: SLOW });
      lcg().teleport(A, -13, 9, deck); // nobody on the plate: the rock holds it
      await sleep(2500);
      expect(lcg().gates()[0]).toBe(1);
      lcg().teleport(A, -8.7, -5.5, 0); // take the rock away: the bridge lets go
      lcg().face(A, Math.PI / 2);
      await until(() => expect(lcg().label(A)).toBe("Grab"), { timeout: SLOW });
      await a.tap("Push");
      await until(() => expect(lcg().rocks()[0].held).toBe(A), { timeout: SLOW });
      lcg().teleport(A, -13, 9.8, deck); // carrying it off: the bridge lets go
      lcg().face(A, -Math.PI / 2);
      await until(() => expect(lcg().gates()[0]).toBe(0), { timeout: SLOW * 2 });
      await until(() => expect(lcg().label(A)).toBe("Drop"), { timeout: SLOW });
      await a.tap("Push"); // set it down well away from the shoving below
      await until(() => expect(lcg().rocks()[0].held).toBeUndefined(), { timeout: SLOW });
    });

    // the obstacles are functions of the round clock: stop it at a chosen moment, put someone in the way
    await step("the punch wall: a pillow out of the wall knocks you off the ledge, and is harmless between punches", async () => {
      lcg().clock(0.5); // every piston at rest or pulling back
      lcg().teleport(A, -13, 4.2, 1.6);
      await sleep(600);
      expect(x(A)).toBeCloseTo(-13, 0);
      lcg().clock(2.3); // piston 0 is out
      lcg().teleport(A, -13, 4.2, 1.6);
      await until(() => expect(x(A)).toBeGreaterThan(-12.3), { timeout: SLOW });
      await until(() => expect(lcg().wet(A)).toBe(true), { timeout: SLOW }); // into the river: a splash, not a daze
      expect(lcg().dazed(A)).toBe(false);
    });

    await step("the hammers swing across the bridge and knock you into the river", async () => {
      lcg().clock(0); // the first head is at the bottom of its swing, going east
      lcg().teleport(A, 0, 3.6, 1.6);
      await until(() => expect(x(A)).toBeGreaterThan(1.2), { timeout: SLOW });
      await until(() => expect(y(A)).toBeLessThan(0.1), { timeout: SLOW });
    });

    await step("the sweeper on the crown knocks you off the rim", async () => {
      lcg().clock(0); // the arm points east
      lcg().teleport(A, 2.5, -8, 3.2);
      await until(() => expect(y(A)).toBeLessThan(2.5), { timeout: SLOW });
    });

    await step("a takraw ball holds you only on its top", async () => {
      lcg().clock(0.5);
      lcg().teleport(A, -6.4 + 0.9, 6.5, 1.5); // above the ball's side, off its cap: shoved off
      await until(() => expect(x(A)).toBeGreaterThan(-5.4), { timeout: SLOW });
      lcg().clock(null);
    });

    await step("push a rival it is facing", async () => {
      lcg().teleport(A, -13.8, 8.2, deck);
      a.stick(0, 1, 0); // walk east a little: that is the way it now faces
      await until(() => expect(x(A)).toBeGreaterThan(-13.3), { timeout: SLOW });
      a.rest(0);
      await sleep(300);
      const [px, , pz] = lcg().pos(A);
      lcg().teleport(B, px + 1.2, pz, deck);
      lcg().teleport(c.player.id, px - 0.9, pz, deck); // behind: must not be hit
      await a.tap("Push");
      await until(() => expect(x(B)).toBeGreaterThan(px + 2.5), { timeout: SLOW });
      expect(Math.abs(x(c.player.id) - (px - 0.9))).toBeLessThan(0.6);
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

/**
 * Two players, one a team: a rival's feet do not open your bridge, your own do. (Alone, the rock does it: see Playthrough.)
 */
export const OneVsOne: Story = {
  args: { players: 2, mode: "teams" },
  play: async ({ canvasElement, step }) => {
    const { pads } = sceneOf(canvasElement);
    const [a, b] = pads;
    await waitFor(() => expect(lcg()).toBeDefined(), { timeout: 15000 });
    await step("a rival standing on your plate does nothing", async () => {
      lcg().teleport(b.player.id, -8, -5.5, 0.35);
      await sleep(2000);
      expect(lcg().gates()[0]).toBe(0);
      lcg().teleport(b.player.id, 13, 9, 0.8);
    });
    await step("your own feet open it", async () => {
      lcg().teleport(a.player.id, -8, -5.5, 0.35);
      await until(() => expect(lcg().gates()[0]).toBe(1), { timeout: SLOW });
    });
  },
};
