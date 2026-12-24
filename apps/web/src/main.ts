import { feedbackButton } from "./feedback";
import { games } from "./games";
import { host } from "./host";
import { CODE_RE, join } from "./join";
import { phone } from "./phone";
import { muteButton } from "./kit/sfx";
import { themeButton } from "./theme";

const app = document.querySelector<HTMLElement>("#app");
const bar = document.querySelector<HTMLElement>(".topbar");
if (!app || !bar) throw new Error("Missing #app or .topbar element");

// Hash routes work on any static host (GitHub Pages, Netlify, file://, Electron):
//   #/                      home: list of games
//   #/host/<game>           big screen: lobby, round, summary
//   #/play/<code>           phone: controller (a game id before the code is also accepted)
//   #/join[/scan]           phone: your name, scan the QR code or type the room code
// Every page except the phone controller shares one header (`.topbar`, in index.html): brand, back
// link, sound and theme switches. A game can put its title in `.crumb` and a button in `.slot`.
let cleanup = () => {};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const where = () => (bar.dataset.route === "host" ? `big screen, ${location.hash.split("/")[2]}` : `${bar.dataset.route} page`);
bar.querySelector("nav")!.append(feedbackButton(where), muteButton(), themeButton()); // sound: the big screen only (CSS hides it elsewhere)

function route() {
  cleanup();
  cleanup = () => {};
  app!.className = "";
  delete app!.dataset.phase;
  bar!.querySelector<HTMLElement>(".crumb")!.hidden = true;
  bar!.querySelector(".slot")!.replaceChildren();
  const [, kind, a, b] = location.hash.split("/");
  const game = games.find((g) => g.id === a);
  const code = (b ?? a ?? "").toUpperCase();
  document.documentElement.classList.toggle("nozoom", kind === "join" || kind === "play"); // both: a zoomed join page would stay zoomed as the controller
  bar!.dataset.route = kind === "host" && game ? "host" : kind === "join" || kind === "play" ? "join" : "home";
  if (kind === "host" && game) cleanup = host(app!, game, route);
  else if (kind === "play" && CODE_RE.test(code)) cleanup = phone(app!, code);
  else if (kind === "join" || kind === "play") cleanup = join(app!, a === "scan");
  else home();
}

function home() {
  app!.className = "home";
  app!.innerHTML = `<h1>Pick a game, <span>grab your friends</span></h1>
    <p class="sub">Put this screen where everyone can see it. Players join with their phones and play as controllers.</p>
    <a class="joincta" href="#/join"><span class="ico" aria-hidden="true">📱</span>
      <span><b>Joining from your phone?</b><small>Scan the QR code on the big screen, or type the room code.</small></span><span class="go">Join ›</span></a>
    <h2 class="label">Games</h2>
    <div class="cards">${games
      .map(
        (g, i) => `<a class="card" style="--h:${(i * 67 + 28) % 360}" href="#/host/${g.id}"><img class="shot" src="previews/${g.id}.gif" alt="" width="480" height="270" loading="lazy" onerror="this.remove()"><h2>${esc(g.title)}</h2><p>${esc(g.blurb)}</p>
          <span class="chips">${(g.modes ?? []).map((m) => `<span class="chip">${esc(m.label)}</span>`).join("")}</span></a>`,
      )
      .join("")}</div>`;
}

// Installable app: lets a phone keep this page on its Home Screen. The worker is network
// first (see public/sw.js), so it never serves a stale app while online.
if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});

// iPhones ignore the viewport tag's user-scalable=no: refuse the pinch itself on the phone pages (style.css .nozoom does the rest).
const noZoom = (e: Event) => {
  if (e.cancelable && document.documentElement.classList.contains("nozoom") && (e.type !== "touchmove" || (e as TouchEvent).touches.length > 1)) e.preventDefault();
};
for (const ev of ["gesturestart", "gesturechange", "touchmove", "dblclick"]) document.addEventListener(ev, noZoom, { passive: false });

addEventListener("hashchange", route);
route();
