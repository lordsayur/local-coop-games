import { controls } from "../controls";
import type { Game } from "./index";
import { lazyHost } from "./lazy";

// The three.js river lives in tambang-host.ts and loads only on the big screen, so phones never download it.
const river = lazyHost(() => import("./tambang-host").then((m) => m.river));
// stick to steer (direction) and throttle (how far); Boost for a burst, Hon to clear the way
const pad = controls({
  sticks: ["move"],
  buttons: [
    { id: "boost", label: "Boost" },
    { id: "hon", label: "Hon" },
  ],
});

export const tambangRush: Game = {
  id: "tambang-rush",
  title: "Tambang Rush",
  blurb: "Drive a water taxi between the town wharf and Kampong Ayer. Race to customers, stop beside the tambing to pick them up and drop them where they ask: the longer the trip, the bigger the fare. Crash, turn too hard or hit rubbish and they go overboard, and anyone can fish them out. Mind the AI taxis, the low titi and the cruise ship's wake. 3 minutes.",
  modes: [
    { id: "ffa", label: "Free for all" },
    { id: "teams", label: "Teams" },
  ],
  lobby: { host: (root, room, opts) => river(root, room, opts), controller: pad },
  play: { host: river, controller: pad },
};
