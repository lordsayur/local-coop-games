import { controls } from "../controls";
import type { Game } from "./index";
import { lazyHost } from "./lazy";

// The three.js field lives in kikik-host.ts and loads only on the big screen, so phones never download it.
const field = lazyHost(() => import("./kikik-host").then((m) => m.field));
// the stick walks the flier; the kite itself has no steering, only its string and the wind
const pad = controls({
  sticks: ["move"],
  buttons: [
    { id: "pull", label: "Pull in" },
    { id: "give", label: "Let out" },
  ],
});

export const kikik: Game = {
  id: "kikik",
  title: "Kikik",
  blurb: "Kite fighting over the kampong. Walk, pull your string in or let it out, and ride the wind: it blows a different way at every height, as the three flags show. In a weak wind a kite left alone sinks: walk, or let out more string. Get your string across a rival's, standing about as far forward as they do or it just passes over, and keep it running, because a string that stands still is sawn through in one place. Cut the most in 3 minutes.",
  modes: [
    { id: "ffa", label: "Free for all" },
    { id: "teams", label: "Teams" },
  ],
  lobby: { host: (root, room, opts) => field(root, room, opts), controller: pad },
  play: { host: field, controller: pad },
};
