import type { InputState, Zones } from "../controls";
import type { Link, Room, Welcome } from "../net";
import { coinClash } from "./coin-clash";
import { ayamRush } from "./ayam-rush";
import { kikik } from "./kikik";
import { panjatKelapa } from "./panjat-kelapa";
import { tambangRush } from "./tambang-rush";

export type Cleanup = () => void;
export type { InputState, Zones };

/** Fills the phone's three zones. Most games just use `controls({ sticks, buttons })`. */
export type Controller = (zones: Zones, link: Link, me: Welcome) => Cleanup;

/** A way to play the same game (e.g. free for all / teams), picked on the big screen before the round. */
export interface Mode {
  id: string;
  label: string;
}
/** What the host shell passes to a game's big-screen views. */
export interface Options {
  mode: string; // the picked `Mode.id` ("" when the game has no modes)
}
/** Called once when the round is over: results best first, plus an optional summary headline ("Team Cyan wins!"). */
export type Finish = (results: Result[], title?: string) => void;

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
  /** Optional play modes; the first is the default. The host shell shows the picker while players gather. */
  modes?: Mode[];
  /**
   * What the big screen and the phones do while players gather and ready up. Optional: without
   * it the lobby is just the join panel. The session flow itself (names, ready, countdown,
   * summary) is the same for every game and is not the game's job.
   */
  lobby?: {
    host(root: HTMLElement, room: Room, opts: Options): Cleanup;
    controller: Controller;
  };
  play: {
    /** Build the round for the players with `inRound`, then call `finish` once with the results. */
    host(root: HTMLElement, room: Room, finish: Finish, opts: Options): Cleanup;
    controller: Controller;
  };
}

export const games: Game[] = [coinClash, ayamRush, panjatKelapa, tambangRush, kikik];
