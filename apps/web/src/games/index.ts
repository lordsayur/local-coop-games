import type { Link, Room, Welcome } from "../net";
import { testGame } from "./test-game";

/** A game = a big-screen host view + a phone controller view. Each returns its cleanup. */
export interface Game {
  id: string;
  title: string;
  blurb: string;
  host(root: HTMLElement, room: Room): () => void;
  controller(root: HTMLElement, link: Link, me: Welcome): () => void;
}

export const games: Game[] = [testGame];
