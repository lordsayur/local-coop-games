import { games, type Cleanup, type Game } from "./games";
import { joinRoom, type Link, type PhoneState, type Status, type Welcome } from "./net";

/**
 * The phone shell, the same for every game: name + Ready/Wait buttons while players gather,
 * the game's own controller in the lobby and in the round, and a message otherwise.
 */
export function phone(app: HTMLElement, roomCode: string): Cleanup {
  app.className = "play";
  app.innerHTML = `<header>Joining ${roomCode.replace(/[^A-Z0-9]/gi, "")}…</header>
    <div class="deck"><div class="zone left"></div>
      <div class="zone mid"><section class="gather" hidden>
        <input class="name" maxlength="16" autocomplete="off" autocapitalize="words" enterkeyhint="done" aria-label="Your name" />
        <button class="ready"></button><p class="hint"></p>
      </section></div>
      <div class="zone right"></div></div>
    <div class="rotate" role="alert"><b>↻</b>Turn your phone sideways to play</div>`;
  const header = app.querySelector<HTMLElement>("header")!;
  const gather = app.querySelector<HTMLElement>(".gather")!;
  const input = app.querySelector<HTMLInputElement>(".name")!;
  const button = app.querySelector<HTMLButtonElement>(".ready")!;
  const hint = app.querySelector<HTMLElement>(".hint")!;
  const deck = app.querySelector<HTMLElement>(".deck")!;
  const zones = { left: deck.querySelector<HTMLElement>(".left")!, mid: deck.querySelector<HTMLElement>(".mid")!, right: deck.querySelector<HTMLElement>(".right")! };
  // everything a controller or message put on the deck, but not the name/Ready panel
  const clearDeck = () => {
    zones.left.replaceChildren();
    zones.right.replaceChildren();
    zones.mid.replaceChildren(gather);
  };

  let link: Link | undefined;
  let game: Game | undefined; // the host says which game this room is, whatever the link said
  let dead = false;
  let lock: WakeLockSentinel | undefined;
  let color = "#555";
  let ready = false;
  let view: Cleanup = () => {};
  let kind = "";

  // The player's name is shown once, in the field below; the bar carries colour and the game.
  const title = (s: Status) => {
    header.textContent = { connected: game?.title ?? "", reconnecting: "Reconnecting…", ended: "Session ended. Scan the new QR code." }[s];
    header.style.background = s === "connected" ? color : "#555";
    deck.style.opacity = s === "connected" ? "1" : "0.35";
  };

  // A dead end (session over, room not found): one tap to scan again, in this same page.
  const deadEnd = (text: string) => {
    view();
    view = () => {};
    kind = "";
    deck.style.opacity = "1";
    clearDeck();
    gather.hidden = false; // keep the name editable even when the session is over
    button.hidden = hint.hidden = true;
    const p = document.createElement("p");
    p.className = "note";
    p.textContent = text;
    const scan = document.createElement("button");
    scan.className = "ready";
    scan.textContent = "Scan the new QR code";
    scan.onclick = () => (location.hash = "#/join/scan");
    zones.mid.append(p, scan);
  };

  const onState = (s: PhoneState) => {
    ready = s.ready;
    title("connected");
    const gathering = s.phase === "lobby" || s.phase === "countdown";
    gather.hidden = !(gathering || s.phase === "ended"); // the name stays editable after a game
    button.hidden = hint.hidden = !gathering;
    button.textContent = s.ready ? "Wait, not ready" : "Ready";
    button.className = `ready ${s.ready ? "on" : ""}`;
    hint.textContent = s.phase === "countdown" ? `Starting in ${s.secs}…` : s.ready ? "Waiting for the others…" : "Tap Ready when you are set.";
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
  button.onclick = () => link?.setReady(!ready);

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
      header.textContent = "Couldn't join";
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
