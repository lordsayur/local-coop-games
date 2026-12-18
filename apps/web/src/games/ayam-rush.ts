import { controls } from "../controls";
import type { Game } from "./index";
import { lazyHost } from "./lazy";

// The three.js street lives in ayam-host.ts and loads only on the big screen, so phones never download it.
const street = lazyHost(() => import("./ayam-host").then((m) => m.arena));
// stick to run, one button to pounce (with a chicken in your arms, the same button throws it)
const pad = controls({ sticks: ["move"], buttons: [{ id: "pounce", label: "Pounce" }] });

export const ayamRush: Game = {
  id: "ayam-rush",
  title: "Ayam Rush",
  blurb: "Two neighbours, one road, eleven loose chickens. Pounce at a chicken hands first, carry it into your coop (or throw it over the fence) and beat the other side. Dodge the cars, the falling coconuts, the mud and the rocks. Teams are seats: even against odd. 2.5 minutes, up to 8 players.",
  lobby: { host: (root, room, opts) => street(root, room, opts), controller: pad },
  play: { host: street, controller: pad },
};
