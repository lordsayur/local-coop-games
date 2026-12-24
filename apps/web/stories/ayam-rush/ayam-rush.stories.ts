import type { Meta, StoryObj } from "@storybook/html-vite";
import { expect, waitFor } from "storybook/test";
import { BOULDER, PENS, clear, inPen, penSlot } from "../../src/games/ayam-map";
import { ayamRush } from "../../src/games/ayam-rush";
import { quality } from "../../src/kit";
import { scene, sceneOf, type SceneOptions } from "../harness";

const meta: Meta<SceneOptions> = {
  title: "Ayam Rush",
  render: (args) => scene(ayamRush, args).el,
  args: { players: 4, phase: "play" },
  argTypes: {
    players: { control: { type: "range", min: 1, max: 8 } },
    phase: { control: "inline-radio", options: ["lobby", "play"] },
  },
};
export default meta;
type Story = StoryObj<SceneOptions>;

/**
 * Draw calls a frame may take with a full street (8 players, every pass counted), at lite quality: ~1350 before baking
 * and instancing, ~540 after. Full quality draws the scene again for ambient occlusion, so the check runs in lite only
 * (headless runs and slow machines; `?lite` forces it).
 */
const DRAW_BUDGET = 650;
/** A round with eight players, four a side (the game is made for 4 vs 4). Drag a phone's stick, or click a phone and use WASD; Pounce is the button. */
export const Round: Story = {
  args: { players: 8 },
  play: async () => {
    await waitFor(() => expect(lcg()).toBeDefined(), { timeout: 15000 });
    await until(() => expect(lcg().dressed()).toBe(true), { timeout: SLOW });
    for (let i = 0; i < 10; i++) await new Promise((r) => requestAnimationFrame(r)); // a few whole frames with everything in
    if (quality.lite) expect(lcg().calls()).toBeLessThanOrEqual(DRAW_BUDGET);
  },
};
/** The pre-game street: practise the pounce, dodge a car. Chickens put in a coop come out again. */
export const Lobby: Story = { args: { phase: "lobby" } };
/** Two players: the street is big for two. */
export const Duel: Story = { args: { players: 2 } };
/** A round in the rain: puddles fill, and when it stops they turn to mud. */
export const Rain: Story = {
  args: { players: 8 },
  play: async () => {
    await waitFor(() => expect(lcg()).toBeDefined(), { timeout: 15000 });
    lcg().rain(true);
  },
};

type Hooks = {
  pos(id: string): [number, number, number];
  state(id: string): string;
  holding(id: string): boolean;
  teleport(id: string, x: number, z: number): void;
  face(id: string, ry: number): void;
  surface(id: string): string;
  hens(): { x: number; z: number; y: number; state: string; team: number; stun: number; gold: boolean }[];
  dark(): number;
  park(i: number, x: number, z: number, stun?: number): void;
  hops(): number;
  aim(id: string): { x: number; z: number; hit: boolean } | null;
  show(): string;
  props(): { x: number; z: number; y: number; state: string; r: number }[];
  placeProp(i: number, x: number, z: number): void;
  give(id: string, i: number): void;
  field(): { spots: (P & { water: number; mud: number })[]; rocks: P[] };
  rain(on: boolean | null): void;
  score(): number[];
  spawnCar(lane: number, z: number): void;
  trees(): { x: number; z: number; nuts: number }[];
  bump(i: number, x?: number, z?: number): void;
  nuts(): { x: number; z: number; y: number; landed: boolean }[];
  warp(sec: number): void;
  pen(i: number, team: number): void;
  left(): number;
  sfx(): string[];
  dressed(): boolean;
  calls(): number;
};
type P = { x: number; z: number; r: number };

/** Every chicken in a coop: before the golden ones land the round goes on; after, "Last call!", the clock drops to 15 s, and it ends then (not at once). */
export const LastCall: Story = {
  args: { players: 2 },
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(lcg()).toBeDefined(), { timeout: 15000 });
    for (let i = 0; i < 19; i++) lcg().pen(i, i < 10 ? 0 : 1);
    await new Promise((f) => setTimeout(f, 1000));
    expect(lcg().left()).toBeGreaterThan(200);
    lcg().warp(168); // 70%: the golden chickens land
    await until(() => expect(lcg().hens().filter((c) => c.gold && c.state === "loose")).toHaveLength(3), { timeout: SLOW });
    expect(lcg().left()).toBeGreaterThan(40);
    for (let i = 19; i < 22; i++) lcg().pen(i, 0);
    await until(() => expect(lcg().left()).toBeLessThanOrEqual(15), { timeout: SLOW });
    expect(sceneOf(canvasElement).results).toBeUndefined();
    lcg().warp(20);
    await until(() => expect(sceneOf(canvasElement).title).toBe("Team Biru wins! 19 to 9"), { timeout: SLOW });
  },
};

/**
 * The last 45 s: night falls and three golden chickens land along the middle of the road. Each is three points for the
 * coop it is carried to, three off when it is flushed out again. And a scoreboard with a player behind it turns see-through.
 */
export const Golden: Story = {
  args: { players: 2 },
  play: async ({ canvasElement }) => {
    const [a, b] = sceneOf(canvasElement).pads;
    await waitFor(() => expect(lcg()).toBeDefined(), { timeout: 15000 });
    const [A, B] = [a.player.id, b.player.id];
    const gold = () => lcg().hens().find((c) => c.gold);
    expect(gold()).toBeUndefined();
    lcg().rain(false);
    lcg().warp(168); // 70% of the round
    await until(() => expect(gold()?.state).toBe("loose"), { timeout: SLOW });
    const all = lcg().hens().filter((c) => c.gold);
    expect(all).toHaveLength(3);
    for (const g of all) expect(Math.abs(g.x)).toBeLessThan(3); // as far from one yard as from the other
    expect(lcg().dark()).toBeGreaterThan(0.6);
    expect(noteText(a)).toBe("Golden chickens! +3");
    for (const i of [20, 21]) lcg().park(i, 20, -18 + i * 0.1); // one is enough for the rest
    // a pounce that will land on it: time slows, the round clock waits, the camera goes in, and then all is as before
    const pen = PENS[0];
    lcg().teleport(B, 14, 6);
    lcg().teleport(A, -12, 8);
    lcg().face(A, Math.PI / 2);
    lcg().park(19, -12 + 3.9, 8);
    await a.tap("Pounce");
    await until(() => expect(lcg().show()).toBe("fly"), { timeout: SLOW });
    const left = lcg().left();
    await until(() => expect(lcg().show()).toBe("got"), { timeout: SLOW });
    expect(lcg().holding(A)).toBe(true);
    await until(() => expect(lcg().show()).toBe("out"), { timeout: SLOW });
    expect(lcg().state(A)).toBe("walk"); // up on their feet, holding it high
    expect(left - lcg().left()).toBeLessThan(0.5);
    await until(() => expect(lcg().show()).toBe(""), { timeout: SLOW });
    lcg().teleport(A, pen.x + pen.s * 3.4, pen.z);
    a.stick(0, -pen.s, 0);
    await until(() => expect(lcg().score()[0]).toBe(3), { timeout: SLOW });
    a.rest(0);
    expect(noteText(a)).toBe("Golden! +3");
    lcg().warp(5); // it settles down...
    const roost = penSlot(0, 0);
    await until(() => expect(Math.hypot(gold()!.x - roost.x, gold()!.z - roost.z)).toBeLessThan(0.1), { timeout: SLOW });
    const h = gold()!;
    lcg().teleport(B, h.x + pen.s * 4.05, Math.min(pen.z + 0.5, Math.max(pen.z - 0.5, h.z)));
    lcg().face(B, (-pen.s * Math.PI) / 2);
    await b.tap("Pounce"); // ...and is raided
    await until(() => expect(lcg().score()[0]).toBe(0), { timeout: SLOW });
    const pill = () => canvasElement.querySelector(".hud .team")!.classList.contains("behind");
    lcg().teleport(A, -5.5, -19);
    await until(() => expect(pill()).toBe(true), { timeout: SLOW });
    for (const id of [A, B]) lcg().teleport(id, -12, 0);
    await until(() => expect(pill()).toBe(false), { timeout: SLOW });
  },
};

/**
 * Hold the button to aim: you still run, a ring shows where the hands will land and lights up for a chicken in reach;
 * let go to jump. The hands catch what is in the ring, a jump at a
 * chicken close by is shorter, and with a chicken in your arms the press throws it instead.
 */
export const Aim: Story = {
  args: { players: 2 },
  play: async ({ canvasElement }) => {
    const [a] = sceneOf(canvasElement).pads;
    await waitFor(() => expect(lcg()).toBeDefined(), { timeout: 15000 });
    const A = a.player.id;
    lcg().rain(false);
    const field = lcg().field();
    field.rocks.length = field.spots.length = 0; // nothing to trip on
    for (let i = 0; i < 19; i++) lcg().park(i, 20, -18 + i * 0.3); // and nobody else about
    const start = () => (lcg().teleport(A, -12, 8), lcg().face(A, Math.PI / 2));
    start();
    a.down("Pounce");
    await until(() => expect(lcg().aim(A)).toMatchObject({ hit: false }), { timeout: SLOW });
    expect(lcg().aim(A)!.x).toBeCloseTo(-12 + 3.98, 1);
    a.stick(0, 0, -1); // steer it: north
    await until(() => expect(lcg().aim(A)!.z).toBeLessThan(lcg().pos(A)[2] - 3), { timeout: SLOW });
    expect(lcg().state(A)).toBe("walk"); // still holding: no jump yet
    a.rest(0);
    lcg().park(0, -12 + 3.9, 8 + 1); // 1 m to the side: only the wide catch reaches it
    await until(() => (start(), expect(lcg().aim(A)?.hit).toBe(true)), { timeout: SLOW }); // (the stick's rest takes a moment to arrive)
    a.up("Pounce");
    await until(() => expect(lcg().holding(A)).toBe(true), { timeout: SLOW });
    expect(lcg().aim(A)).toBeNull();
    await until(() => expect(lcg().state(A)).toBe("walk"), { timeout: SLOW });
    await a.tap("Pounce"); // hands full: the press throws, letting go does nothing
    await until(() => expect(lcg().holding(A)).toBe(false), { timeout: SLOW });
    for (let i = 0; i < 10; i++) await new Promise((f) => requestAnimationFrame(f));
    expect(lcg().state(A)).toBe("walk");
    lcg().park(0, 20, -18);
    start();
    lcg().park(1, -12 + 1.5, 8); // right in front: the jump shortens, so it does not fly over the chicken
    a.down("Pounce");
    await until(() => expect(lcg().aim(A)?.hit).toBe(true), { timeout: SLOW });
    expect(lcg().aim(A)!.x).toBeLessThan(-12 + 2.6);
    a.up("Pounce");
    await until(() => expect(lcg().holding(A)).toBe(true), { timeout: SLOW });
  },
};

/**
 * Crates and barrels: next to one the button says Grab; hold to aim it, let go to throw. It knocks over whoever it hits
 * (their chicken flies loose), stays where it lands, solid again, and bounces out of a coop.
 */
export const Props: Story = {
  args: { players: 2 },
  play: async ({ canvasElement }) => {
    const [a, b] = sceneOf(canvasElement).pads;
    await waitFor(() => expect(lcg()).toBeDefined(), { timeout: 15000 });
    const [A, B] = [a.player.id, b.player.id];
    lcg().rain(false);
    const field = lcg().field();
    field.rocks.length = field.spots.length = 0;
    for (let i = 0; i < 19; i++) lcg().park(i, 20, -18 + i * 0.3);
    const grab = async (x: number, z: number, ry: number) => {
      lcg().placeProp(0, x + Math.sin(ry) * 1.1, z + Math.cos(ry) * 1.1);
      lcg().teleport(A, x, z);
      lcg().face(A, ry);
      await until(() => expect(btnText(a)).toBe("Grab"), { timeout: SLOW });
      await a.tap("Pounce");
      await until(() => expect(lcg().props()[0].state).toBe("held"), { timeout: SLOW });
      await until(() => expect(btnText(a)).toBe("Throw"), { timeout: SLOW });
    };
    await grab(-14, 8, Math.PI / 2);
    lcg().teleport(B, -14 + 5.6, 8);
    lcg().give(B, 3);
    a.down("Pounce");
    await until(() => expect(lcg().aim(A)?.hit).toBe(true), { timeout: SLOW });
    expect(lcg().props()[0].state).toBe("held"); // still holding: no throw yet
    a.up("Pounce");
    await until(() => expect(lcg().state(B)).toBe("down"), { timeout: SLOW });
    expect(lcg().holding(B)).toBe(false);
    await until(() => expect(lcg().props()[0].state).toBe("rest"), { timeout: SLOW });
    const k = lcg().props()[0];
    lcg().teleport(A, k.x, k.z); // solid again: nobody stands in it
    await until(() => expect(Math.hypot(lcg().pos(A)[0] - k.x, lcg().pos(A)[2] - k.z)).toBeGreaterThan(k.r + 0.35), { timeout: SLOW });
    const pen = PENS[0];
    await grab(pen.x + pen.s * 6.5, pen.z, (-pen.s * Math.PI) / 2); // thrown into the coop: out it comes
    await a.tap("Pounce");
    await until(() => expect(lcg().props()[0].state).toBe("rest"), { timeout: SLOW });
    expect(inPen(lcg().props()[0].x, lcg().props()[0].z)).toBe(-1);
  },
};

/**
 * Whose coop is it? A chicken never strolls in by itself; only the coop's own team can put one in (carried, thrown or
 * chased); and a raider who keeps jumping is swept home with the broom, even while flat on the floor.
 */
export const Defend: Story = {
  args: { players: 2 },
  play: async ({ canvasElement, step }) => {
    const [a, b] = sceneOf(canvasElement).pads;
    await waitFor(() => expect(lcg()).toBeDefined(), { timeout: 15000 });
    const [A, B] = [a.player.id, b.player.id];
    const pen = PENS[0]; // A's coop
    const frames = async (n: number) => { for (let i = 0; i < n; i++) await new Promise((f) => requestAnimationFrame(f)); };
    lcg().rain(false);
    const field = lcg().field();
    field.rocks.length = field.spots.length = 0;
    for (let i = 0; i < 19; i++) lcg().park(i, 20, -18 + i * 0.3);

    await step("a rival carries a chicken in: they keep it, no point", async () => {
      lcg().teleport(A, -20, 16);
      lcg().give(B, 0);
      lcg().teleport(B, pen.x + pen.s, pen.z);
      await until(() => expect(noteText(b)).toBe("Not your coop!"), { timeout: SLOW });
      expect(lcg().holding(B)).toBe(true);
      expect(lcg().score()).toEqual([0, 0]);
    });
    await step("a rival throws one in: it flaps out again", async () => {
      lcg().teleport(B, pen.x + pen.s * 4.4, pen.z);
      lcg().face(B, (-pen.s * Math.PI) / 2);
      const s0 = lcg().sfx().length;
      await b.tap("Pounce");
      await until(() => expect(heard(s0)).toContain("squawk"), { timeout: SLOW });
      await until(() => expect(lcg().hens()[0].y).toBe(0), { timeout: SLOW });
      expect(inPen(lcg().hens()[0].x, lcg().hens()[0].z)).toBe(-1);
      expect(lcg().score()).toEqual([0, 0]);
      lcg().park(0, 20, -18);
    });
    await step("chickens left alone at the gate stay out", async () => {
      lcg().teleport(B, 20, 16);
      for (let i = 1; i < 9; i++) lcg().park(i, pen.x + pen.s * 2.8, pen.z - 0.7 + i * 0.15, 0);
      await frames(150);
      expect(lcg().score()).toEqual([0, 0]);
      for (let i = 1; i < 9; i++) lcg().park(i, 20, -18 + i * 0.3);
    });
    await step("a raider flat in the coop is swept home, and the rest of the chickens stay", async () => {
      for (let i = 0; i < 3; i++) lcg().pen(i, 0);
      lcg().warp(5);
      const roost = penSlot(0, 0);
      await until(() => expect(Math.hypot(lcg().hens()[0].x - roost.x, lcg().hens()[0].z - roost.z)).toBeLessThan(0.1), { timeout: SLOW });
      lcg().teleport(A, pen.x + pen.s * 1.2, pen.z + 2.6); // beside the coop
      lcg().teleport(B, roost.x + pen.s * 4.05, Math.min(pen.z + 0.5, Math.max(pen.z - 0.5, roost.z)));
      lcg().face(B, (-pen.s * Math.PI) / 2);
      await b.tap("Pounce");
      await until(() => expect(lcg().score()[0]).toBe(2), { timeout: SLOW });
      expect(noteText(a)).toBe("Raid! Sweep them!");
      await until(() => expect(btnText(a)).toBe("Sweep"), { timeout: SLOW });
      await a.tap("Pounce");
      await until(() => expect(lcg().state(B)).toBe("swept"), { timeout: SLOW });
      expect(noteText(b)).toBe("Swept home!");
      await until(() => expect(lcg().state(B)).toBe("walk"), { timeout: SLOW });
      expect(lcg().pos(B)[0]).toBeGreaterThan(10); // their own yard
      expect(lcg().score()[0]).toBe(2);
      await until(() => expect(btnText(a)).toBe("Pounce"), { timeout: SLOW });
    });
    await step("away from your own coop there is no broom", async () => {
      lcg().teleport(A, -14, 8);
      lcg().teleport(B, -12.5, 8);
      await frames(10);
      expect(btnText(a)).toBe("Pounce");
      lcg().teleport(A, PENS[1].x + 1, 0);
      lcg().teleport(B, PENS[1].x + 2.4, 0); // the raider: only B may sweep here
      await until(() => expect(btnText(b)).toBe("Sweep"), { timeout: SLOW });
      expect(btnText(a)).toBe("Pounce");
    });
  },
};

/** Ten pounces from close up (under 1.6 m): a chicken never dodges those, so catching is skill, not luck. */
export const PounceDrill: Story = {
  args: { players: 2 },
  play: async ({ canvasElement }) => {
    const [a] = sceneOf(canvasElement).pads;
    await waitFor(() => expect(lcg()).toBeDefined(), { timeout: 15000 });
    const A = a.player.id;
    lcg().rain(false);
    const before = lcg().hops();
    for (let i = 0; i < 10; i++) {
      lcg().teleport(A, -12, 8 - (i % 2) * 6);
      lcg().face(A, Math.PI / 2);
      lcg().park(4, -12 + 1.2, 8 - (i % 2) * 6, 0); // awake, 1.2 m ahead
      await a.tap("Pounce");
      await until(() => expect(lcg().state(A)).toBe("walk"), { timeout: SLOW });
    }
    expect(lcg().hops()).toBe(before);
  },
};
const lcg = () => (window as unknown as { __lcg: Hooks }).__lcg;
/** What a phone shows: its button's word and the last note the game sent it. */
const btnText = (pad: { el: HTMLElement }) => pad.el.querySelector(".pad-btn")?.textContent;
const noteText = (pad: { el: HTMLElement }) => pad.el.querySelector(".pad-note")?.textContent;
/** The sounds played since `from` (an index into the street's sound log). */
const heard = (from: number) => lcg().sfx().slice(from);
// a software-rendered headless browser draws only a few frames a second, and the game's time slows with it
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

/**
 * One long run, as the players would: walk, pounce on a chicken and carry it into the coop, miss, throw one over
 * the fence, get run over by a car, trip on a rock, take a coconut on the head, slow down in mud and water, and
 * read the summary. Movement and buttons go through the phones; the hooks only set the scene between steps.
 */
export const Playthrough: Story = {
  args: { players: 3 },
  play: async ({ canvasElement, step }) => {
    const { pads, room } = sceneOf(canvasElement);
    const [a, b] = pads;
    await waitFor(() => expect(lcg()).toBeDefined(), { timeout: 15000 }); // the street loads on demand
    const A = a.player.id;
    const B = b.player.id;
    const pen = PENS[0]; // team 0's coop (A is seat 0), gate toward its own yard
    // a patch of dry, open ground in A's yard for a 4 m run east; the field is random, so if none is left, the story sweeps the way clear
    const open = () => {
      const f = lcg().field();
      const near = (x: number, z: number) => (p: P) => [0, 2, 4].some((dx) => Math.hypot(p.x - x - dx, p.z - z) < p.r + 0.7);
      for (let z = 11; z >= 6.5; z -= 0.5)
        for (let x = -15; x <= -11.5; x += 0.5)
          if ([0, 2, 4].every((dx) => clear(x + dx, z, 0.8)) && ![...f.spots, ...f.rocks].some(near(x, z))) return { x, z };
      for (const k of ["spots", "rocks"] as const) (f[k] as P[]) = f[k].filter((p) => !near(-13, 8)(p));
      return { x: -13, z: 8 };
    };
    /** Loose chickens out of the way: a jump goes for one of those before an empty-handed player. */
    const alone = () => lcg().hens().forEach((c, i) => c.state === "loose" && lcg().park(i, 20, -18 + i * 0.3));
    const faceEast = (id: string) => lcg().face(id, Math.PI / 2);
    lcg().rain(false); // no showers until the weather step: puddles and mud would change the runs

    await step("walk with the stick", async () => {
      const o = open();
      lcg().teleport(A, o.x, o.z);
      a.stick(0, 1, 0);
      await until(() => expect(lcg().pos(A)[0]).toBeGreaterThan(o.x + 1.5), { timeout: SLOW });
      a.rest(0);
      for (const move of [{ x: NaN, y: 0 }, { x: Infinity, y: 1 }, { x: "1", y: 0 }, null, 7]) room.onInput(a.player, { move, pounce: false }); // a phone can send anything
      await new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f)));
      expect(lcg().pos(A).every(Number.isFinite)).toBe(true);
    });

    await step("pounce on a chicken: hands first, caught on landing", async () => {
      const o = open();
      lcg().park(0, o.x + 3.9, o.z); // 3.1 m of flight and the reach of the hands; asleep (stunned) so the throw is deterministic
      lcg().teleport(A, o.x, o.z);
      faceEast(A);
      const s0 = lcg().sfx().length;
      await a.tap("Pounce");
      await until(() => expect(lcg().state(A)).toBe("dive"), { timeout: SLOW });
      await until(() => expect(lcg().holding(A)).toBe(true), { timeout: SLOW });
      await until(() => expect(lcg().state(A)).toBe("walk"), { timeout: SLOW }); // pops back up
      expect(heard(s0)).toEqual(expect.arrayContaining(["whoosh", "pop"]));
      await until(() => expect(btnText(a)).toBe("Throw"), { timeout: SLOW }); // the phone says what the button does now
      expect(noteText(a)).toBe("Got one!");
      expect(a.el.querySelector<HTMLElement>(".deck")!.style.getPropertyValue("--tint")).toMatch(/^#/); // the pad wears the team colour
    });

    await step("carry it into the coop: locked in, one point", async () => {
      lcg().teleport(A, pen.x + pen.s * 3.4, pen.z);
      a.stick(0, -pen.s, 0); // toward the road, through the gate
      await until(() => expect(lcg().score()[0]).toBe(1), { timeout: SLOW });
      a.rest(0);
      expect(lcg().hens()[0].state).toBe("pen");
      expect(lcg().holding(A)).toBe(false);
      expect(lcg().sfx()).toContain("ding");
      await until(() => expect(btnText(a)).toBe("Pounce"), { timeout: SLOW });
    });

    await step("a pounce at nothing is a belly-flop: stuck flat for a moment, then up", async () => {
      const o = open();
      lcg().teleport(A, o.x, o.z);
      faceEast(A);
      const s0 = lcg().sfx().length;
      await a.tap("Pounce");
      await until(() => expect(lcg().state(A)).toBe("prone"), { timeout: SLOW });
      expect(heard(s0)).toContain("thud"); // flat on dry ground
      await until(() => expect(lcg().state(A)).toBe("walk"), { timeout: SLOW });
      expect(lcg().holding(A)).toBe(false);
    });

    await step("pounce on a rival carrying a chicken: TACKLE, they drop it", async () => {
      const o = open();
      lcg().teleport(B, o.x + 3.9, o.z); // B is on the other team
      lcg().give(B, 3);
      lcg().teleport(A, o.x, o.z);
      faceEast(A);
      await a.tap("Pounce");
      await until(() => expect(lcg().state(B)).toBe("down"), { timeout: SLOW });
      expect(lcg().holding(B)).toBe(false);
      expect(noteText(b)).toBe("Tackled!");
      expect(lcg().sfx()).toContain("thwack");
      await until(() => expect(lcg().state(A)).toBe("walk"), { timeout: SLOW });
    });

    await step("pounce on a rival with empty hands: thrown a few metres, flat for a second, then safe for a moment", async () => {
      const o = open();
      alone();
      lcg().teleport(B, o.x + 0.1, o.z);
      lcg().teleport(A, o.x + 4, o.z);
      lcg().face(A, -Math.PI / 2); // west: into the open yard, not against the stall
      await a.tap("Pounce");
      await until(() => expect(lcg().state(B)).toBe("down"), { timeout: SLOW });
      expect(noteText(b)).toBe("Knocked over!");
      await until(() => expect(lcg().state(B)).toBe("walk"), { timeout: SLOW });
      expect(Math.hypot(lcg().pos(B)[0] - o.x - 0.1, lcg().pos(B)[2] - o.z)).toBeGreaterThan(2.5);
      await until(() => expect(lcg().state(A)).toBe("walk"), { timeout: SLOW });
    });

    await step("a teammate is knocked over just the same", async () => {
      const o = open();
      const C = pads[2].player.id; // seat 2: A's team
      alone();
      lcg().teleport(C, o.x + 3.9, o.z);
      lcg().give(C, 3);
      lcg().teleport(A, o.x, o.z);
      faceEast(A);
      await a.tap("Pounce");
      await until(() => expect(lcg().state(C)).toBe("down"), { timeout: SLOW });
      expect(lcg().holding(C)).toBe(false);
      lcg().teleport(C, -22, 14.5);
      await until(() => expect(lcg().state(A)).toBe("walk"), { timeout: SLOW });
    });

    await step("throw a chicken over the fence into the coop", async () => {
      lcg().give(A, 1);
      lcg().teleport(A, pen.x + pen.s * 4.4, pen.z);
      lcg().face(A, (-pen.s * Math.PI) / 2); // at the coop
      await a.tap("Pounce"); // holding a chicken, the same button throws it
      await until(() => expect(lcg().score()[0]).toBe(2), { timeout: SLOW });
    });

    await step("raid the rival coop: a settled chicken is flushed out, one point off", async () => {
      lcg().warp(5); // the two in A's coop settle down
      const h = lcg().hens().find((c) => c.state === "pen" && c.team === 0)!;
      const z = Math.min(pen.z + 0.5, Math.max(pen.z - 0.5, h.z)); // through the gate gap
      lcg().teleport(B, h.x + pen.s * 4.05, z);
      lcg().face(B, (-pen.s * Math.PI) / 2);
      const before = lcg().score()[0];
      await b.tap("Pounce");
      await until(() => expect(lcg().score()[0]).toBe(before - 1), { timeout: SLOW });
      await until(() => expect(lcg().state(B)).toBe("walk"), { timeout: SLOW });
      const hs = lcg().hens();
      const gate = (c: { x: number; z: number }) => Math.hypot(c.x - pen.x - pen.s * 3, c.z - pen.z);
      const out = hs.reduce((best, c, i) => (c.state === "loose" && (best < 0 || gate(c) < gate(hs[best])) ? i : best), -1); // the one that flew out
      expect(gate(hs[out])).toBeLessThan(5); // out by the gate (it may run a little)
      lcg().give(A, out); // A takes it home again
      lcg().teleport(A, pen.x + pen.s * 3.4, pen.z);
      a.stick(0, -pen.s, 0);
      await until(() => expect(lcg().score()[0]).toBe(before), { timeout: SLOW });
      a.rest(0);
    });

    await step("a car runs a player over: flung, dazed, flat", async () => {
      lcg().teleport(B, -1.1, 0); // lane 0 drives toward the camera (+z)
      lcg().spawnCar(0, -3);
      await until(() => expect(lcg().state(B)).toBe("down"), { timeout: SLOW });
      expect(noteText(b)).toBe("Run over!");
      expect(lcg().sfx()).toContain("crash");
      await until(() => expect(lcg().state(B)).toBe("walk"), { timeout: SLOW * 2 });
    });

    await step("run into a boulder: you fall, and drop what you carry", async () => {
      const rocks = lcg().field().rocks.filter((o) => o.r >= BOULDER); // pebbles do not trip
      const r = rocks.find((o) => [2.4, 1.6, 0.8].every((d) => clear(o.x - d, o.z, 0.45))) ?? rocks[0]; // one with a clear run-up from the west
      lcg().teleport(A, r.x - 2.4, r.z);
      lcg().give(A, 2);
      faceEast(A);
      a.stick(0, 1, 0);
      await until(() => expect(lcg().state(A)).toBe("down"), { timeout: SLOW });
      a.rest(0);
      expect(lcg().holding(A)).toBe(false);
    });

    await step("bump a coconut tree: a coconut falls and bonks the one under it", async () => {
      const i = 0;
      const t = lcg().trees()[i];
      lcg().teleport(B, t.x + 5, t.z + 5);
      lcg().teleport(A, t.x + 1.3, t.z); // clear of the trunk
      lcg().bump(i, t.x + 1.3, t.z); // ...and the coconut comes down right there
      await until(() => expect(lcg().state(A)).toBe("down"), { timeout: SLOW });
      expect(lcg().sfx()).toEqual(expect.arrayContaining(["fall", "bonk"]));
    });

    await step("rain fills the low spots with puddles; when it stops they turn to mud", async () => {
      const f = lcg().field();
      const sp = f.spots[0];
      lcg().teleport(A, sp.x, sp.z);
      expect(lcg().surface(A)).toBe("dry"); // dry until it rains
      lcg().rain(true);
      await until(() => expect(lcg().sfx()).toContain("rumble"), { timeout: SLOW }); // thunder rolls in with the rain
      await until(() => expect(sp.water).toBeGreaterThan(0.6), { timeout: SLOW * 2 });
      expect(lcg().surface(A)).toBe("puddle");
      lcg().rain(false);
      await until(() => expect(sp.mud).toBeGreaterThan(0.6), { timeout: SLOW * 2 });
      expect(lcg().surface(A)).toBe("mud");
      lcg().rain(null);
    });

    await step("time runs out: the summary lists everyone and names a winning coop", async () => {
      lcg().warp(300);
      await until(() => expect(sceneOf(canvasElement).results).toBeDefined(), { timeout: SLOW });
      const r = sceneOf(canvasElement).results!;
      expect(r).toHaveLength(3);
      expect(sceneOf(canvasElement).title).toMatch(/^Team Biru wins! \d+ to [01]$/); // B may have chased one into their own coop
      expect(r.find((x) => x.id === A)!.detail).toMatch(/^3 caught/);
      expect(room.players.size).toBe(3);
      expect(lcg().sfx()).toEqual(expect.arrayContaining(["horn", "fanfare"])); // a horn came with every car's warning
    });
  },
};
