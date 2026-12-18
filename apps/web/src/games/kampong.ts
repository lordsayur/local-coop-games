import { controls } from "../controls";
import type { Game } from "./index";
import { lazyHost } from "./lazy";

// The first Coin Clash: a Brunei kampong built from the Blender models (public/models). Kept whole for a game of its own.
const arena = lazyHost(() => import("./kampong-host").then((m) => m.arena));
const pad = controls({
  sticks: ["move"],
  buttons: [
    { id: "jump", label: "Jump" },
    { id: "push", label: "Push" },
  ],
});

export const kampong: Game = {
  id: "kampong",
  title: "Kampong Clash",
  blurb: "A kampong at sundown: two minutes from day to night, up to 8 players. Climb the stilt house, the truck and the crates, push rivals off the edge, and grab the most points (ground 1, platforms 5, the hardest spots 10).",
  modes: [
    { id: "ffa", label: "Free for all" },
    { id: "teams", label: "Teams" },
  ],
  lobby: { host: (root, room, opts) => arena(root, room, opts), controller: pad },
  play: { host: arena, controller: pad },
};
