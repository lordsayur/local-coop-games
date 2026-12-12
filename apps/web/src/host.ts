import QRCode from "qrcode";
import type { Cleanup, Game, Result } from "./games";
import { newSession, peerSpec, Room } from "./net";

/**
 * The big-screen shell, the same for every game: join panel with a big QR code, the ready-up
 * roster, the countdown, and the end-of-round summary. The game only supplies the views that
 * fill `.stage` (its lobby and its round).
 */
export function host(app: HTMLElement, game: Game, rerun: () => void): Cleanup {
  app.className = "host";
  app.innerHTML = `<header class="bar"><b class="title"></b><button class="stop" hidden>■ Stop game</button></header>
    <div class="stage"></div>
    <aside class="panel"><canvas class="qr"></canvas><b class="code"></b><small class="url"></small>
      <span class="status">Opening room…</span><ul class="players"></ul>
      <div class="actions"><button class="new">New session</button><a href="#/">← all games</a></div></aside>
    <div class="count" hidden></div><div class="over" hidden></div>`;
  const q = <T extends HTMLElement>(s: string) => app.querySelector<T>(s)!;
  const stage = q(".stage");
  const status = q(".status");
  const list = q(".players");
  const count = q(".count");
  const over = q(".over");
  const stop = q(".stop");
  q(".title").textContent = game.title;
  const room = new Room(game.id);
  stop.onclick = () => room.toLobby(); // abandon the round, same players, everyone readies again
  app.dataset.phase = room.phase; // lobby layout from the first frame

  // One game view at a time. Countdown keeps the lobby view and "ended" keeps the round view
  // (it is the backdrop of the summary), so a cancelled countdown does not reset the arena.
  let view: Cleanup = () => {};
  let kind: "lobby" | "play" | undefined;
  let results: Result[] = [];
  const mount = (k: "lobby" | "play") => {
    if (k === kind) return;
    kind = k;
    view();
    room.onJoin = () => {};
    room.onInput = () => {};
    stage.replaceChildren();
    view =
      k === "lobby"
        ? (game.lobby?.host(stage, room) ?? (() => {}))
        : game.play.host(stage, room, (r) => ((results = r), room.finish()));
  };
  room.onPhase = (ph) => ph === "lobby" ? mount("lobby") : ph === "playing" && mount("play");
  mount("lobby");

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = "") => {
    const e = document.createElement(tag);
    e.textContent = text;
    e.className = cls;
    return e;
  };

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
        li.append(
          el("span", p.name, "name"),
          el("small", !p.connected ? "reconnecting…" : p.ready ? "✓ Ready" : "Not ready", "state"),
          el("small", p.connected ? (p.route ?? "…") : "", `route ${p.route ?? ""}`),
        );
        return li;
      }),
    );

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
      el("h2", winners.length > 1 ? `Tie: ${winners.map((w) => name(w.id)).join(" & ")}` : winners.length ? `${name(winners[0].id)} wins!` : "Game over"),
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

  const bye = () => room.close(); // closing the tab: tell phones at once, not after a timeout
  addEventListener("pagehide", bye);
  // Leaving this screen (main page, New session) ends the session. A reload does not: it only
  // fires pagehide, so the code and seats are kept and the phones reconnect.
  return () => (view(), room.end(), newSession(game.id), removeEventListener("pagehide", bye));
}
