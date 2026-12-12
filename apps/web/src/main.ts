import { games } from "./games";
import { host } from "./host";
import { CODE_RE, join } from "./join";
import { phone } from "./phone";

const app = document.querySelector<HTMLElement>("#app");
if (!app) throw new Error("Missing #app element");

// Hash routes work on any static host (GitHub Pages, Netlify, file://, Electron):
//   #/                      home: list of games
//   #/host/<game>           big screen: lobby, round, summary
//   #/play/<code>           phone: controller (a game id before the code is also accepted)
//   #/join[/scan]           phone: your name, scan the QR code or type the room code
let cleanup = () => {};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function route() {
  cleanup();
  cleanup = () => {};
  app!.className = "";
  delete app!.dataset.phase;
  const [, kind, a, b] = location.hash.split("/");
  const game = games.find((g) => g.id === a);
  const code = (b ?? a ?? "").toUpperCase();
  if (kind === "host" && game) cleanup = host(app!, game, route);
  else if (kind === "play" && CODE_RE.test(code)) cleanup = phone(app!, code);
  else if (kind === "join" || kind === "play") cleanup = join(app!, a === "scan");
  else home();
}

function home() {
  app!.className = "home";
  app!.innerHTML = `<h1>Local Co-op Games</h1><p>Pick a game. Players join with their phones.</p>
    <p><a href="#/join">Joining from a phone? Scan a QR code or enter a room code.</a></p>
    <div class="cards">${games
      .map((g) => `<a class="card" href="#/host/${g.id}"><h2>${esc(g.title)}</h2><p>${esc(g.blurb)}</p></a>`)
      .join("")}</div>`;
}

// Installable app: lets a phone keep this page on its Home Screen. The worker is network
// first (see public/sw.js), so it never serves a stale app while online.
if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});

addEventListener("hashchange", route);
route();
