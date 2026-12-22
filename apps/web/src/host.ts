import QRCode from "qrcode";
import type { Cleanup, Game, Options, Result } from "./games";
import { newSession, peerSpec, Room, type Player } from "./net";

/**
 * The big-screen shell, the same for every game: join panel with a big QR code, the ready-up
 * roster, the countdown, and the end-of-round summary. The game only supplies the views that
 * fill `.stage` (its lobby and its round). The game title and the Stop button live in the shared
 * header (`.crumb`, `.slot`); the optional mode picker (free for all / teams) is in the panel.
 * During a round the header is gone (style.css): the timer floats, Stop and sound show while the mouse moves.
 */
export function host(app: HTMLElement, game: Game, rerun: () => void): Cleanup {
  app.className = "host";
  app.innerHTML = `<div class="stage"></div>
    <aside class="panel"><canvas class="qr"></canvas><b class="code"></b><small class="url"></small>
      <div class="modes" role="radiogroup" aria-label="Game mode" hidden></div>
      <span class="status">Opening room…</span><ul class="players"></ul>
      <div class="actions"><button class="new">New session</button></div></aside>
    <div class="count" hidden></div><div class="over" hidden></div>`;
  const q = <T extends HTMLElement>(s: string) => app.querySelector<T>(s)!;
  const stage = q(".stage");
  const status = q(".status");
  const list = q(".players");
  const count = q(".count");
  const over = q(".over");
  const stop = document.createElement("button");
  stop.className = "stop";
  stop.textContent = "■ Stop game";
  stop.hidden = true;
  document.querySelector(".topbar .slot")!.append(stop);
  const bar = document.querySelector(".topbar")!;
  let asleep = 0;
  const wake = () => {
    bar.classList.add("awake");
    clearTimeout(asleep);
    asleep = window.setTimeout(() => bar.classList.remove("awake"), 2500);
  };
  addEventListener("mousemove", wake);
  const crumb = document.querySelector<HTMLElement>(".topbar .crumb")!;
  crumb.textContent = game.title;
  crumb.hidden = false;
  const room = new Room(game.id);
  const opts: Options = { mode: game.modes?.[0]?.id ?? "" };
  const modeKey = `lcg-mode-${game.id}`;
  const saved = localStorage.getItem(modeKey);
  if (game.modes?.some((m) => m.id === saved)) opts.mode = saved!;
  stop.onclick = () => room.toLobby(); // abandon the round, same players, everyone readies again
  app.dataset.phase = room.phase; // lobby layout from the first frame

  // One game view at a time. Countdown keeps the lobby view and "ended" keeps the round view
  // (it is the backdrop of the summary), so a cancelled countdown does not reset the arena.
  let view: Cleanup = () => {};
  let kind: "lobby" | "play" | undefined;
  let results: Result[] = [];
  let headline: string | undefined;
  const mount = (k: "lobby" | "play") => {
    if (k === kind) return;
    kind = k;
    view();
    room.onJoin = () => {};
    room.onInput = () => {};
    stage.replaceChildren();
    view =
      k === "lobby"
        ? (game.lobby?.host(stage, room, opts) ?? (() => {}))
        : game.play.host(stage, room, (r, t) => ((results = r), (headline = t), room.finish()), opts);
  };
  room.onPhase = (ph) => ph === "lobby" ? mount("lobby") : ph === "playing" && mount("play");
  mount("lobby");

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = "") => {
    const e = document.createElement(tag);
    e.textContent = text;
    e.className = cls;
    return e;
  };

  // Mode picker: changing it rebuilds the lobby view (positions are kept by the game), and is locked once the countdown starts.
  const modes = q(".modes");
  if (game.modes) {
    modes.hidden = false;
    for (const m of game.modes) {
      const b = el("button", m.label, "mode");
      b.dataset.mode = m.id;
      b.setAttribute("role", "radio");
      b.onclick = () => {
        if (opts.mode === m.id || room.phase !== "lobby") return;
        opts.mode = m.id;
        localStorage.setItem(modeKey, m.id);
        kind = undefined;
        mount("lobby");
        render();
      };
      modes.append(b);
    }
  }

  const render = () => {
    const ph = room.phase;
    app.dataset.phase = ph;
    const players = [...room.players.values()];
    const here = players.filter((p) => p.connected);
    const ready = here.filter((p) => p.ready).length;
    if (status.dataset.open) {
      status.textContent = !room.online ? "Peer server lost, retrying… (phones in the game keep playing)" : !players.length ? "Scan to join" : ph === "countdown" ? "Starting…" : `${ready}/${here.length} ready`;
    }
    list.replaceChildren(
      ...players.map((p) => {
        const li = el("li", "", p.connected ? (p.ready ? "ready" : "") : "away");
        li.style.setProperty("--c", p.color);
        if (p.bot) (li.title = "Test player: click to toggle ready"), (li.style.cursor = "pointer"), li.addEventListener("click", () => room.toggleBot(p));
        li.append(
          el("span", p.name, "name"),
          el("small", !p.connected ? "reconnecting…" : p.ready ? "✓ Ready" : "Not ready", "state"),
          el("small", p.connected ? (p.route ?? "…") : "", `route ${p.route ?? ""}`),
        );
        return li;
      }),
    );

    for (const b of modes.querySelectorAll<HTMLButtonElement>(".mode")) {
      b.setAttribute("aria-checked", String(b.dataset.mode === opts.mode));
      b.disabled = ph !== "lobby";
    }
    stop.hidden = ph !== "playing";
    count.hidden = ph !== "countdown";
    if (!count.hidden) count.innerHTML = `<b>${room.secs}</b><span>Everyone is ready. Any player can tap “Wait” to stop.</span>`;

    over.hidden = ph !== "ended";
    if (ph !== "ended") return over.replaceChildren();
    if (over.hasChildNodes()) return;
    const name = (id: string) => room.players.get(id)?.name ?? "?";
    const winners = results.filter((r) => r.winner);
    const box = el("div", "", "summary");
    const ranking = el("ol");
    results.forEach((r) => {
      const li = el("li", "", r.winner ? "winner" : "");
      li.style.setProperty("--c", room.players.get(r.id)?.color ?? "#888");
      li.append(el("span", name(r.id), "name"), el("small", r.detail));
      ranking.append(li);
    });
    const restart = el("button", "Play again");
    restart.onclick = () => room.toLobby();
    const fresh = el("button", "New session (rescan)");
    fresh.onclick = rerun;
    const home = el("a", "All games");
    home.href = "#/";
    box.append(
      el("h2", headline ?? (winners.length > 1 ? `Tie: ${winners.map((w) => name(w.id)).join(" & ")}` : winners.length ? `${name(winners[0].id)} wins!` : "Game over")),
      ranking,
      el("div", "", "actions"),
    );
    box.lastElementChild!.append(restart, fresh, home);
    over.append(box);
    restart.focus();
  };
  room.onUpdate = render;
  q(".new").onclick = rerun;

  room.open().then(
    () => {
      const base = new URLSearchParams(location.search).get("base") ?? location.origin + location.pathname;
      const peer = peerSpec();
      const url = `${base}${peer ? `?peer=${encodeURIComponent(peer)}` : ""}#/play/${game.id}/${room.code}`;
      // drawn large, scaled down by CSS: crisp edges scan faster than a small canvas
      const qr = q<HTMLCanvasElement>(".qr");
      // the library pins an inline pixel size on the canvas; drop it so CSS can scale it to the panel
      QRCode.toCanvas(qr, url, { width: 720, margin: 2 }).then(() => qr.removeAttribute("style"));
      q(".code").textContent = room.code;
      q(".url").textContent = url;
      status.dataset.open = "1";
      render();
    },
    (e: Error) => (status.textContent = `Can't reach the peer server (${peerSpec() || "PeerJS cloud"}): ${e.message ?? e}`),
  );

  // Ctrl+P: add a phoneless test player; pressed again, it readies up (lobby only, so a round never gains a late joiner).
  const spawn = (e: KeyboardEvent) => {
    if (!e.ctrlKey || e.key.toLowerCase() !== "p") return;
    e.preventDefault(); // not the print dialog
    if (room.phase !== "lobby") return;
    if (!driven) driven = room.addBot();
    else if (!driven.ready) room.toggleBot(driven); // 2nd press: ready up (the countdown starts once everyone is)
  };
  // The newest test player is driven from this keyboard: WASD / arrows, Space = jump, left click = push.
  let driven: Player | undefined;
  const held = new Set<string>();
  const send = (extra: Record<string, boolean> = {}) => {
    if (!driven) return;
    const k = (...ks: string[]) => +ks.some((c) => held.has(c));
    room.onInput(driven, { move: { x: k("d", "arrowright") - k("a", "arrowleft"), y: k("s", "arrowdown") - k("w", "arrowup") }, ...extra });
  };
  const onKey = (down: boolean) => (e: KeyboardEvent) => {
    const key = e.key.toLowerCase();
    if (!driven || e.ctrlKey || e.metaKey || e.altKey) return;
    if (key === " ") return down && !e.repeat ? (e.preventDefault(), send({ jump: true })) : void 0;
    if (!"wasd".includes(key) && !key.startsWith("arrow")) return;
    e.preventDefault();
    down ? held.add(key) : held.delete(key);
    send();
  };
  const keyDown = onKey(true), keyUp = onKey(false);
  const click = (e: MouseEvent) => driven && e.button === 0 && !(e.target as Element).closest("button, a, aside") && send({ push: true }); // left click on the stage, not on the UI
  addEventListener("keydown", spawn);
  addEventListener("keydown", keyDown);
  addEventListener("keyup", keyUp);
  addEventListener("mousedown", click);
  const bye = () => room.close(); // closing the tab: tell phones at once, not after a timeout
  addEventListener("pagehide", bye);
  // Leaving this screen (main page, New session) ends the session. A reload does not: it only
  // fires pagehide, so the code and seats are kept and the phones reconnect.
  return () => (view(), stop.remove(), clearTimeout(asleep), bar.classList.remove("awake"), removeEventListener("mousemove", wake), room.end(), newSession(game.id), removeEventListener("pagehide", bye), removeEventListener("keydown", spawn), removeEventListener("keydown", keyDown), removeEventListener("keyup", keyUp), removeEventListener("mousedown", click));
}
