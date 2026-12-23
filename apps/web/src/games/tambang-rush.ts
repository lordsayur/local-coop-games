import { controls } from "../controls";
import type { Game } from "./index";
import { lazyHost } from "./lazy";

// The three.js river lives in tambang-host.ts and loads only on the big screen, so phones never download it.
const river = lazyHost(() => import("./tambang-host").then((m) => m.river));
// stick to steer (direction) and throttle (how far); Boost for a burst, hold Brake to stop short, Hon to clear the way
const pad = controls({
  sticks: ["move"],
  buttons: [
    { id: "boost", label: "Boost" },
    { id: "brake", label: "Brake" },
    { id: "hon", label: "Hon" },
  ],
});

export const tambangRush: Game = {
  id: "tambang-rush",
  title: "Tambang Rush",
  blurb: "Drive a water taxi between the town wharf and the five villages of Kampong Ayer. Race to customers, brake beside the tambing to pick them up and take them to the village in their bubble: the longer the trip, the bigger the fare. Crash or hit rubbish and they go overboard, and anyone can fish them out. Mind the low titi and the cruise ship's wake. 3 minutes.",
  modes: [
    { id: "ffa", label: "Free for all" },
    { id: "teams", label: "Teams" },
  ],
  lobby: { host: (root, room, opts) => river(root, room, opts), controller: pad },
  play: { host: river, controller: pad },
};
