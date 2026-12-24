import { closeFeedback, feedbackButton } from "./feedback";
import { games, type Cleanup, type Game } from "./games";
import { joinRoom, type Link, type PhoneState, type Status, type Welcome } from "./net";

/**
 * The phone shell, the same for every game: the name (editable, pencil icon) and Ready / Unready in the header, and below it
 * the game's own controller, in the lobby (also once ready: play on while the others get ready) and in the round; a message otherwise.
 */
export function phone(app: HTMLElement, roomCode: string): Cleanup {
  app.className = "play";
  app.innerHTML = `<header><b class="title">Joining ${roomCode.replace(/[^A-Z0-9]/gi, "")}…</b>
      <label class="who"><input class="name" maxlength="16" autocomplete="off" autocapitalize="words" enterkeyhint="done" aria-label="Your name (tap to edit)" />
        <svg class="pencil" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17.25V21h3.75L17.8 9.94l-3.75-3.75L3 17.25zM20.7 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></label>
      <button class="ready" hidden>Ready</button><button class="unready" hidden>Unready</button></header>
    <div class="deck"><div class="zone left"></div><div class="zone mid"></div><div class="zone right"></div></div>`;
  const header = app.querySelector<HTMLElement>("header")!;
  const titleEl = app.querySelector<HTMLElement>(".title")!;
  const input = app.querySelector<HTMLInputElement>(".name")!;
  const button = app.querySelector<HTMLButtonElement>(".ready")!;
  const unready = app.querySelector<HTMLButtonElement>(".unready")!;
  const deck = app.querySelector<HTMLElement>(".deck")!;
  const zones = { left: deck.querySelector<HTMLElement>(".left")!, mid: deck.querySelector<HTMLElement>(".mid")!, right: deck.querySelector<HTMLElement>(".right")! };
  // away while playing (a stray thumb); there for the lobby, the summary and every dead end
  const fb = feedbackButton(() => `phone controller, ${game?.id ?? "not joined"}`);
  button.before(fb);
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
    fb.hidden = false;
    deck.style.opacity = "1";
    clearDeck();
    button.hidden = unready.hidden = true; // the name stays editable even when the session is over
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
    fb.hidden = s.phase === "playing" && s.inRound;
    button.hidden = !gathering || s.ready;
    unready.hidden = !gathering || !s.ready;
    if (gathering && s.ready) titleEl.textContent = s.phase === "countdown" ? `Starting in ${s.secs}…` : "Waiting for the others…";
    input.readOnly = s.phase === "playing"; // no accidental renames mid-round
    header.classList.toggle("lock", input.readOnly);
    if (document.activeElement !== input) input.value = s.name; // never overwrite while typing

    // which controller belongs to this phase; a new kind swaps it, the same kind keeps it running
    const k = s.phase === "playing" ? (s.inRound ? "play" : "wait") : s.phase === "ended" ? "over" : "lobby";
    if (k === kind) return;
    const was = kind;
    kind = k;
    if (k === "play") closeFeedback();
    if (game && link && ((was === "lobby" && k === "play") || (was === "play" && k === "lobby")) && game.lobby?.controller === game.play.controller) {
      // the same pad: keep it, so a thumb already on the stick goes on working; only the last view's words and colour go
      deck.querySelectorAll<HTMLElement>(".pad-btn").forEach((b) => (b.textContent = b.dataset.label ?? ""));
      deck.style.removeProperty("--tint");
      return;
    }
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
  button.onclick = () => (link?.setReady(true), (wantFull = true), full());
  unready.onclick = () => link?.setReady(false);

  // Controllers are landscape, always. A portrait phone gets the controller drawn sideways (style.css:
  // works everywhere, also with the phone's rotation lock on). Android can do better: full screen from
  // the first tap (browsers insist on a tap), with the real orientation locked and no browser bars.
  const orientation = screen.orientation as unknown as { lock?(o: string): Promise<void>; unlock?(): void } | undefined;
  const lockLandscape = () => orientation?.lock?.("landscape").catch(() => {});
  lockLandscape(); // the installed app may do it at once
  let wantFull = matchMedia("(pointer: coarse)").matches && !matchMedia("(display-mode: standalone)").matches;
  const full = () => {
    if (!wantFull || !document.fullscreenEnabled || document.fullscreenElement) return;
    wantFull = false; // whoever leaves full screen is not dragged back by every tap, only by Ready
    document.documentElement.requestFullscreen({ navigationUI: "hide" }).then(lockLandscape, () => {});
  };
  const tapped = (e: Event) => !(e.target as Element).closest(".who, .fb") && full();
  const noMenu = (e: Event) => e.target !== input && e.preventDefault(); // a long press is playing, not a menu
  app.addEventListener("pointerup", tapped);
  app.addEventListener("contextmenu", noMenu);
  // The keyboard comes up the way the phone is held: while typing, so does the name field.
  input.addEventListener("focus", () => app.classList.add("typing"));
  input.addEventListener("blur", () => (app.classList.remove("typing"), scrollTo(0, 0)));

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
    app.removeEventListener("pointerup", tapped);
    app.removeEventListener("contextmenu", noMenu);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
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
