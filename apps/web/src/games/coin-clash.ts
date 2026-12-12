import { controls } from "../controls";
import type { Game } from "./index";
import { lazyHost } from "./lazy";

// The three.js arena lives in coin-clash-host.ts and loads only on the big screen, so phones
// (which only need the controller) never download it.
const arena = lazyHost(() => import("./coin-clash-host").then((m) => m.arena));
// stick on the left thumb, jump on the right
const pad = controls({ sticks: ["move"], buttons: [{ id: "jump", label: "Jump" }] });

export const coinClash: Game = {
  id: "coin-clash",
  title: "Coin Clash",
  blurb: "A fixed pile of coins, a big arena, and up to 8 players. Jump between tiered platforms, shove rivals off their line, and grab the most coins.",
  modes: [
    { id: "ffa", label: "Free for all" },
    { id: "teams", label: "Teams" },
  ],
  // The lobby is the same arena and stick as the round (warm up, try the jumps); the round restarts positions and adds coins.
  lobby: { host: (root, room, opts) => arena(root, room, opts), controller: pad },
  play: { host: arena, controller: pad },
};
