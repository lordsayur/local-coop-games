import type { Room } from "../net";
import type { Cleanup, Finish, Options } from "./index";

type Host = (root: HTMLElement, room: Room, finish: Finish | undefined, opts: Options) => Cleanup;

/**
 * Load a game's big-screen code on demand (`() => import("./x-host")`), so it stays out of the
 * main bundle that phones download. Returns a normal `host`: the view appears once loaded, and
 * leaving before then cancels it. (The view sets the Room callbacks when it loads: input in
 * that moment is dropped, and it reads `room.players` itself.) Types only from `./index`, so
 * a game file can import this without a circular import.
 */
export const lazyHost =
  (load: () => Promise<Host>) =>
  (root: HTMLElement, room: Room, ...rest: [Finish, Options] | [Options]): Cleanup => {
    const [finish, opts] = rest.length === 2 ? rest : [undefined, rest[0]];
    let off: Cleanup | undefined;
    let gone = false;
    load().then((f) => {
      if (!gone) off = f(root, room, finish, opts);
    });
    return () => ((gone = true), off?.());
  };
