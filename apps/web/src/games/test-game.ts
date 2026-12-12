import { controls } from "../controls";
import type { Game } from "./index";
import { lazyHost } from "./lazy";

// The three.js arena lives in test-game-host.ts and loads only on the big screen, so phones
// (which only need the controller) never download it.
const arena = lazyHost(() => import("./test-game-host").then((m) => m.arena));
// stick on the left thumb, jump on the right
const pad = controls({ sticks: ["move"], buttons: [{ id: "jump", label: "Jump" }] });

export const testGame: Game = {
  id: "test-game",
  title: "Test Game",
  blurb: "Collect all the coins before your friends do. Some sit on platforms, so jump. The lobby is the arena: warm up while you wait.",
  // The lobby is the same arena and stick as the round; the round restarts positions and adds coins.
  lobby: { host: (root, room) => arena(root, room), controller: pad },
  play: { host: arena, controller: pad },
};
