import { games, type Cleanup, type Game } from "./games";
import { joinRoom, type Link, type PhoneState, type Status, type Welcome } from "./net";

/**
 * The phone shell, the same for every game: name (editable, pencil icon) and Ready in the header; once ready the controller gives way to one Unready button until the round starts;
 * the game's own controller in the lobby and in the round, and a message otherwise.
 */
export function phone(app: HTMLElement, roomCode: string): Cleanup {
  app.className = "play";
  app.innerHTML = `<header><b class="title">Joining ${roomCode.replace(/[^A-Z0-9]/gi, "")}…</b>
      <label class="who"><input class="name" maxlength="16" autocomplete="off" autocapitalize="words" enterkeyhint="done" aria-label="Your name (tap to edit)" />
        <svg class="pencil" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17.25V21h3.75L17.8 9.94l-3.75-3.75L3 17.25zM20.7 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></label>
      <button class="ready" hidden>Ready</button></header>
    <div class="deck"><div class="zone left"></div><div class="zone mid"></div><div class="zone right"></div></div>
    <section class="waiting" hidden><button class="unready">Unready</button><p class="hint"></p></section>
    <div class="rotate" role="alert"><b>↻</b>Turn your phone sideways to play</div>`;
  const header = app.querySelector<HTMLElement>("header")!;
  const titleEl = app.querySelector<HTMLElement>(".title")!;
  const input = app.querySelector<HTMLInputElement>(".name")!;
  const button = app.querySelector<HTMLButtonElement>(".ready")!;
  const unready = app.querySelector<HTMLButtonElement>(".unready")!;
  const waiting = app.querySelector<HTMLElement>(".waiting")!;
  const hint = app.querySelector<HTMLElement>(".hint")!;
  const deck = app.querySelector<HTMLElement>(".deck")!;
  const zones = { left: deck.querySelector<HTMLElement>(".left")!, mid: deck.querySelector<HTMLElement>(".mid")!, right: deck.querySelector<HTMLElement>(".right")! };
  // everything a controller or message put on the deck
  const clearDeck = () => Object.values(zones).forEach((z) => z.replaceChildren());

  let link: Link | undefined;
  let game: Game | undefined; // the host says which game this room is, whatever the link said
  let dead = false;
  let lock: WakeLockSentinel | undefined;
  let color = "#555";
  let view: Cleanup = () => {};
  let kind = "";

  // The bar carries the colour, the game, the (editable) name and Ready.
  const title = (s: Status) => {
    titleEl.textContent = { connected: game?.title ?? "", reconnecting: "Reconnecting…", ended: "Session ended. Scan the new QR code." }[s];
    header.style.background = s === "connected" ? color : "#555";
    deck.style.opacity = s === "connected" ? "1" : "0.35";
  };

  // A dead end (session over, room not found): one tap to scan again, in this same page.
  const deadEnd = (text: string) => {
    view();
    view = () => {};
    kind = "";
    deck.style.opacity = "1";
    deck.hidden = false;
    clearDeck();
    waiting.hidden = button.hidden = true; // the name stays editable even when the session is over
    const p = document.createElement("p");
    p.className = "note";
    p.textContent = text;
    const scan = document.createElement("button");
    scan.className = "scan";
    scan.textContent = "Scan the new QR code";
    scan.onclick = () => (location.hash = "#/join/scan");
    zones.mid.append(p, scan);
  };

  const onState = (s: PhoneState) => {
    title("connected");
    const gathering = s.phase === "lobby" || s.phase === "countdown";
    const waits = gathering && s.ready; // ready: the controller steps aside, one Unready button stays
    button.hidden = !gathering || s.ready;
    waiting.hidden = !waits;
    deck.hidden = waits;
    input.readOnly = s.phase === "playing"; // no accidental renames mid-round
    header.classList.toggle("lock", input.readOnly);
    hint.textContent = s.phase === "countdown" ? `Starting in ${s.secs}…` : "Waiting for the others…";
    if (document.activeElement !== input) input.value = s.name; // never overwrite while typing

    // which controller belongs to this phase; a new kind swaps it, the same kind keeps it running
    const k = s.phase === "playing" ? (s.inRound ? "play" : "wait") : s.phase === "ended" ? "over" : "lobby";
    if (k === kind) return;
    kind = k;
    view();
    view = () => {};
    clearDeck();
    if (!link) return;
    if (!game) return;
    if (k === "lobby") view = game.lobby?.controller(zones, link, me!) ?? view;
    else if (k === "play") view = game.play.controller(zones, link, me!);
    else {
      const p = document.createElement("p");
      p.className = "note";
      p.textContent = k === "wait" ? "A round is in progress. You join the next one." : "Game over. Look at the big screen.";
      zones.mid.append(p);
    }
  };

  let me: Welcome | undefined;
  // Remembered on this device so the next session starts with it; editable here any time.
  input.addEventListener("input", () => localStorage.setItem("lcg-name", input.value.trim()));
  input.addEventListener("change", () => link?.setName(input.value));
  // (not `input.onkeydown = e => e.key === "Enter" && …`: returning false from an on* handler
  // cancels the key press, which made the field impossible to type in)
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") input.blur();
  });
  button.onclick = () => link?.setReady(true);
  unready.onclick = () => link?.setReady(false);

  // Controllers are landscape. Android can lock it (installed app or fullscreen); iPhone Safari
  // cannot, so the stylesheet also covers a portrait phone with a "turn your phone" screen.
  const orientation = screen.orientation as unknown as { lock?(o: string): Promise<void>; unlock?(): void } | undefined;
  orientation?.lock?.("landscape").catch(() => {});

  // Keep the screen on while playing (needs https or localhost; silently skipped otherwise).
  const keepAwake = () => navigator.wakeLock?.request("screen").then((l) => (lock = l), () => {});
  // Back from the lock screen / another app: the old connection may be dead, replace it.
  const show = () => {
    if (document.visibilityState !== "visible") return;
    keepAwake();
    link?.wake();
  };
  // Leaving the page tells the host now (it holds the seat); coming back resumes.
  const hide = () => link?.suspend();
  addEventListener("pagehide", hide);
  addEventListener("pageshow", show);
  addEventListener("online", show);
  document.addEventListener("visibilitychange", show);

  joinRoom(roomCode).then(
    ({ me: w, link: l }) => {
      if (dead) return l.close();
      link = l;
      me = w;
      color = w.color;
      game = games.find((g) => g.id === w.game);
      if (!game) {
        l.close();
        return deadEnd("This game is not in your copy of the app. Reload the page and try again.");
      }
      const sendName = () => {
        const saved = localStorage.getItem("lcg-name");
        if (saved) l.setName(saved);
      };
      l.onStatus = (s) => {
        if (s === "connected") sendName(); // after a reconnect the host may have lost our name
        if (s === "connected" && l.state) onState(l.state);
        else title(s);
        if (s === "ended") deadEnd("The host ended the session.");
      };
      l.onState = onState;
      if (l.state) onState(l.state);
      else title("connected");
      sendName();
      keepAwake();
    },
    (e: Error) => {
      titleEl.textContent = "Couldn't join";
      deadEnd(e.message ?? String(e));
    },
  );

  return () => {
    dead = true;
    view();
    link?.close();
    lock?.release().catch(() => {});
    try {
      orientation?.unlock?.();
    } catch {
      /* not locked */
    }
    removeEventListener("pagehide", hide);
    removeEventListener("pageshow", show);
    removeEventListener("online", show);
    document.removeEventListener("visibilitychange", show);
  };
}
