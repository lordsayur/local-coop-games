import QRCode from "qrcode";
import { games } from "./games";
import { joinRoom, newSession, peerSpec, Room, type Link, type Status } from "./net";

const app = document.querySelector<HTMLElement>("#app");
if (!app) throw new Error("Missing #app element");

// Hash routes work on any static host (GitHub Pages, Netlify, file://, Electron):
//   #/                      home: list of games
//   #/host/<game>           big screen: game + QR code
//   #/play/<game>/<code>    phone: controller
let cleanup = () => {};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function route() {
  cleanup();
  cleanup = () => {};
  app!.className = "";
  const [, kind, id, roomCode] = location.hash.split("/");
  const game = games.find((g) => g.id === id);
  if (kind === "host" && game) host(game);
  else if (kind === "play" && game && roomCode) play(game, roomCode);
  else home();
}

function home() {
  app!.className = "home";
  app!.innerHTML = `<h1>Local Co-op Games</h1><p>Pick a game. Players join with their phones.</p>
    <div class="cards">${games
      .map((g) => `<a class="card" href="#/host/${g.id}"><h2>${esc(g.title)}</h2><p>${esc(g.blurb)}</p></a>`)
      .join("")}</div>`;
}

function host(game: (typeof games)[number]) {
  app!.className = "host";
  app!.innerHTML = `<div class="stage"></div>
    <aside class="join"><canvas></canvas><b class="code"></b><small class="url"></small>
    <span class="status">Opening room…</span><ul class="players"></ul>
    <button class="new">New session</button><a href="#/">← all games</a></aside>`;
  const q = <T extends HTMLElement>(s: string) => app!.querySelector<T>(s)!;
  const status = q(".status");
  const list = q(".players");
  const room = new Room(game.id);
  const stopGame = game.host(q(".stage"), room);
  const onJoin = room.onJoin;
  const onLeave = room.onLeave;
  const render = () => {
    list.innerHTML = [...room.players.values()]
      .map((p) => {
        const state = p.connected ? (p.route ?? "…") : "reconnecting…";
        return `<li style="--c:${p.color}" class="${p.connected ? "" : "away"}">Player ${p.index + 1}<small class="route ${p.route ?? ""}">${state}</small></li>`;
      })
      .join("");
  };
  room.onJoin = (p) => (onJoin(p), render());
  room.onLeave = (p) => (onLeave(p), render());
  room.onUpdate = render;
  // Same code survives a reload, so phones just reconnect. This is the explicit reset.
  q(".new").onclick = () => {
    room.end();
    newSession(game.id);
    setTimeout(route, 300); // let the "session ended" message reach the phones first
  };

  room.open().then(
    () => {
      const base = new URLSearchParams(location.search).get("base") ?? location.origin + location.pathname;
      const peer = peerSpec();
      const url = `${base}${peer ? `?peer=${encodeURIComponent(peer)}` : ""}#/play/${game.id}/${room.code}`;
      QRCode.toCanvas(q<HTMLCanvasElement>(".join canvas"), url, { width: 220, margin: 1 });
      q(".code").textContent = room.code;
      q(".url").textContent = url;
      status.textContent = "Scan to join";
    },
    (e: Error) => (status.textContent = `Can't reach the peer server (${peerSpec() || "PeerJS cloud"}): ${e.message ?? e}`),
  );
  const bye = () => room.close(); // closing the tab: tell phones at once, not after a timeout
  addEventListener("pagehide", bye);
  cleanup = () => (stopGame(), room.close(), removeEventListener("pagehide", bye));
}

function play(game: (typeof games)[number], roomCode: string) {
  app!.className = "play";
  app!.innerHTML = `<header>Joining ${esc(roomCode)}…</header><div class="pad"></div>`;
  const header = app!.querySelector<HTMLElement>("header")!;
  const pad = app!.querySelector<HTMLElement>(".pad")!;
  let stop = () => {};
  let link: Link | undefined;
  let dead = false;
  let lock: WakeLockSentinel | undefined;
  let me = { index: 0, color: "#555" };

  const title = (s: Status) => {
    const text = { connected: `Player ${me.index + 1}`, reconnecting: "Reconnecting…", ended: "Session ended. Scan the new QR code." }[s];
    header.textContent = text;
    header.style.background = s === "connected" ? me.color : "#555";
    pad.style.opacity = s === "connected" ? "1" : "0.35";
  };
  // Keep the screen on while playing (needs https or localhost; silently skipped otherwise).
  const keepAwake = () => navigator.wakeLock?.request("screen").then((l) => (lock = l), () => {});
  // Back from the lock screen / another app: the old connection may be dead, replace it.
  const show = () => {
    if (document.visibilityState !== "visible") return;
    keepAwake();
    link?.wake();
  };
  // Leaving the page tells the host now (it holds the seat for a while); coming back resumes.
  const hide = () => link?.suspend();
  addEventListener("pagehide", hide);
  addEventListener("pageshow", show);
  addEventListener("online", show);
  document.addEventListener("visibilitychange", show);
  cleanup = () => {
    dead = true;
    stop();
    link?.close();
    lock?.release().catch(() => {});
    removeEventListener("pagehide", hide);
    removeEventListener("pageshow", show);
    removeEventListener("online", show);
    document.removeEventListener("visibilitychange", show);
  };

  joinRoom(roomCode).then(
    ({ me: w, link: l }) => {
      if (dead) return l.close();
      link = l;
      me = w;
      title("connected");
      keepAwake();
      stop = game.controller(pad, l, w);
      l.onStatus = title;
    },
    (e: Error) => (header.textContent = `Couldn't join: ${e.message ?? e}`),
  );
}

addEventListener("hashchange", route);
route();
