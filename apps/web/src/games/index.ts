import type { InputState, Zones } from "../controls";
import type { Link, Room, Welcome } from "../net";
import { testGame } from "./test-game";

export type Cleanup = () => void;
export type { InputState, Zones };

/** Fills the phone's three zones. Most games just use `controls({ sticks, buttons })`. */
export type Controller = (zones: Zones, link: Link, me: Welcome) => Cleanup;

/** One line of the end-of-round summary. Pass them best first; every tied winner gets `winner`. */
export interface Result {
  id: string; // Player.id
  detail: string; // e.g. "7 coins"
  winner?: boolean;
}

/** A game = a lobby view and a play view, each with a big-screen part and a phone controller part. */
export interface Game {
  id: string;
  title: string;
  blurb: string;
  /**
   * What the big screen and the phones do while players gather and ready up. Optional: without
   * it the lobby is just the join panel. The session flow itself (names, ready, countdown,
   * summary) is the same for every game and is not the game's job.
   */
  lobby?: {
    host(root: HTMLElement, room: Room): Cleanup;
    controller: Controller;
  };
  play: {
    /** Build the round for the players with `inRound`, then call `finish` once with the results. */
    host(root: HTMLElement, room: Room, finish: (results: Result[]) => void): Cleanup;
    controller: Controller;
  };
}

export const games: Game[] = [testGame];
