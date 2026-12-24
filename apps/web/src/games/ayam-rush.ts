import { controls } from "../controls";
import type { Game } from "./index";
import { lazyHost } from "./lazy";

// The three.js street lives in ayam-host.ts and loads only on the big screen, so phones never download it.
const street = lazyHost(() => import("./ayam-host").then((m) => m.arena));
// stick to run, one button: hold to aim, let go to pounce (with a chicken in your arms, a press throws it; beside a crate or a barrel, a press grabs it; with a raider at your own coop, a press sweeps them home)
const pad = controls({ sticks: ["move"], buttons: [{ id: "pounce", label: "Pounce" }] });

export const ayamRush: Game = {
  id: "ayam-rush",
  title: "Ayam Rush",
  blurb: "Two neighbours, one road, nineteen loose chickens. Hold the button to aim, let go to pounce hands first, carry your catch into your coop (or throw it over the fence) and beat the other side. Jump on a rival to make them drop theirs, or throw a crate at them. Raiders at your coop? Sweep them home with the broom. Dodge the cars, the falling coconuts, the mud and the boulders. Four against four, 4 minutes.",
  lobby: { host: (root, room, opts) => street(root, room, opts), controller: pad },
  play: { host: street, controller: pad },
};
