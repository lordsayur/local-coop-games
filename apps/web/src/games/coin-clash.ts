import { controls } from "../controls";
import type { Game } from "./index";
import { lazyHost } from "./lazy";

// The three.js arena lives in coin-clash-host.ts and loads only on the big screen, so phones
// (which only need the controller) never download it.
const arena = lazyHost(() => import("./coin-clash-host").then((m) => m.arena));
// stick on the left thumb, jump and push on the right (you push the way you face: where you last steered)
// The round is built from the prototype kit (src/kit): a river course, see coin-clash-map.ts.
const pad = controls({
  sticks: ["move"],
  buttons: [
    { id: "jump", label: "Jump" },
    { id: "push", label: "Push" },
  ],
});

export const coinClash: Game = {
  id: "coin-clash",
  title: "Coin Clash",
  blurb: "A river course on stilts. Climb the towers for coins (2, 5 and 10 by height and risk; they come back), cross the balance beam or take the long road, shove rivals into the river and wade to the nearest deck. Standing on a plate runs your side's bridge to the crown. Two minutes, up to 8 players.",
  modes: [
    { id: "ffa", label: "Free for all" },
    { id: "teams", label: "Teams" },
  ],
  // The lobby is the same arena and stick as the round (warm up, try the jumps); the round restarts positions and adds coins.
  lobby: { host: (root, room, opts) => arena(root, room, opts), controller: pad },
  play: { host: arena, controller: pad },
};
