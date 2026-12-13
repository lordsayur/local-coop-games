# Local Co-op Games — agent instructions

Single source of truth for every AI coding agent working in this repo. Per-agent
files only point here.

## Project

A TypeScript web app hosting several local co-op games. One machine renders the
game in a browser (the host screen); players join as controllers by scanning a
QR code on their phones. Host and controllers talk directly over WebSocket.
Monorepo managed with npm workspaces. Currently only the frontend web app
exists.

## Layout

- `apps/web/` — Vite + TypeScript frontend (`src/main.ts`, `index.html`).
- `apps/web/src/net.ts` — PeerJS wrapper: `Room` (host side), `joinRoom` (phone side).
  No backend; WebRTC data channels, PeerJS server only for the handshake.
- `apps/web/src/games/index.ts` — the `Game` interface and registry. A game declares an
  optional `lobby` and a `play`, each a big-screen `host()` view plus a phone `controller()`
  view (own layout). Add a game: new file in `games/`, add it to `games`; the home page lists it. Keep heavy
  big-screen code (three.js…) in a separate `<game>-host.ts` loaded with `lazyHost` (`games/lazy.ts`),
  so phones, which only need the controller, do not download it (`coin-clash.ts` is the example, and
  the only game so far). A game may declare `modes` (e.g. free for all / teams): the host shell shows the
  picker while players gather and passes the pick to `host()` as `opts.mode`; `finish(results, title?)`
  takes an optional summary headline.
- `apps/web/src/controls.ts` — controller kit. A game's `controller` is `controls({ sticks?, buttons? })`
  (or any `(zones, link, me) => Cleanup` filling the phone's `left`/`mid`/`right` zones). Placement is
  fixed by rule: one stick → left; stick + buttons → buttons right; two sticks → left/right, buttons
  middle; buttons only → right. Rule for every game: left stick = movement, right stick = aiming
  (`sticks: ["move", "aim"]`, only if the game aims). The host's `onInput` gets `{ [id]: {x,y} | boolean }` (null = dropped).
  Check: `e2e/controls.mjs` (dev server only).
- The session flow is shared, not per game: `Room` (net.ts) owns names, ready, the 5 s
  countdown and the phase (`lobby → countdown → playing → ended`); `host.ts` is the big-screen
  shell (QR panel, roster, countdown, summary), `phone.ts` the phone shell (name, Ready/Wait).
  A game only fills the stage: `play.host` builds the round from `room.players` with
  `inRound` and calls `finish(results)` once. Phone names are untrusted: use `textContent`.
- `apps/desktop/` — offline desktop app (Electron). `server.mjs` serves the built web app and a PeerJS
  server on ONE port (default 8787); `main.mjs` opens the host screen on the machine's LAN address, so
  the QR code points where phones can reach it, with no internet. Phones must be on the same WiFi and
  the OS firewall must allow the app. Phones load plain `http` there, so no in-page camera scan or PWA
  install (the phone's own camera app opens the QR link). `npm run serve -w @local-coop-games/desktop`
  runs the same server without a window (after `npm run build`). Release: push a `v*` tag and
  `.github/workflows/desktop.yml` attaches AppImage / portable exe / dmg (unsigned) to a GitHub release.
  Check: run `join.mjs` and `session.mjs` with `APP="http://localhost:8787/?peer=localhost:8787"`.
- Look: one shared header (`.topbar` in `index.html`, driven by `main.ts`) on every page except the phone controller:
  brand, "All games", "Join with phone", theme switch; a game puts its title in `.crumb` and Stop in `.slot`.
  Themes: `theme.ts` + CSS variables (`:root[data-theme="light"]`), dark default, saved as `lcg-theme`. Style: chunky
  "toy block" buttons (hard under-shadow) on a faceted low-poly backdrop. 3D games should be flat-shaded low-poly
  and recolour on the `themechange` event. Models are built in code (see `coin-clash-art.ts`): low-poly boxes and
  cylinders with detail, static scenery merged per material, repeats instanced. Light it like a real scene: ACES tone
  mapping, image-based light (RoomEnvironment), soft shadows, a little bloom. Vertex colours are sRGB: convert them.
- Theme for every game (a game may override it): Brunei kampong, in the spirit of Upin & Ipin. Wooden stilt-style houses
  with tiled roofs, a garage, a balai (open hut), palms, warm lamps and fireflies at night.
- Coin Clash (`games/coin-clash*.ts`): a kampong in 38x24. `coin-clash-map.ts` is the level as data plus pure maths
  (platforms, bridges, props, `floorAt`, `hides`, coin spots); `coin-clash-art.ts` builds every model from that data
  (so collision always matches the look); `coin-clash-host.ts` renders and runs it. Movable props (takraw balls, barrels,
  boxes, chickens that flee) are circles with mass: players shove them by walking, Push throws them. Platform tiers rise 1.5
  (a jump rises 1.84): the house is porch 1 -> roof 2.5 -> loft 4, plus a garage (the car is its step), a balai, crate towers.
  Coin value: ground 1, big platforms 5, narrow ones 10 (`v` per block); each bridge holds one 10 in the middle.
  Two swinging rope bridges roll side to side with no rails and slide you off. Controls: stick + Jump + Push. Push is a hand
  shoved forward: it lands only within 1.8 m and in front (you face where you last steered), and throws the victim ~3.7 m,
  enough to leave a platform; 0.8 s cooldown on the wall clock (frame time is clamped, the clock is not). Players are solid
  but walking into someone does not shove. A round is 120 s (day for 60, night for 60: one light plays sun then moon, and
  the clock dial shows both); it ends at 0:00 or when the last coin goes. Score is points, not coins. A see-through outline
  of a player shows over any platform hiding them. Effects: instanced particles (jump dust, landing dust/ring/camera thump
  after a fall, push sparks, pickup sparks and a floating "+5"). Coins stand upright and only spin on their own axis.
  Camera tilts 0.7 rad. Dev-only `window.__lcg` hooks (teleport, input, hit, face, warp, ghost...) drive `e2e/flow.mjs`.
- Routes are hash-based (`#/`, `#/host/<game>`, `#/play/<code>`, `#/join[/scan]`) so any
  static host works. `join.ts` is the phone's front door (name, in-page camera scan with
  `jsqr`, room-code entry). A scanned QR code is untrusted: `parseJoin` takes only the room
  code and peer server from it and never follows its origin. The phone learns which game a
  room is from the host's welcome message, not from the URL.
- PWA: `public/manifest.webmanifest` (start page `#/join`), icons, `public/sw.js` (network
  first, cache fallback: never serves a stale app online, opens offline). The name is kept in
  `localStorage` (`lcg-name`).
- Gotcha: never write `el.onkeydown = e => cond && act()`. It returns `false` and cancels the
  key press (it once made the name field untypeable). Use `addEventListener`. Peer server: `?peer=host:port/path` or `VITE_PEER_SERVER`; default is the
  PeerJS cloud. A custom server also drops STUN (LAN-only, works offline).
- Checks (Playwright; header of each lists setup): `e2e/join.mjs` (join, move, drop),
  `e2e/session.mjs` (rejoin keeps seat, host reload keeps code and positions, new session),
  `e2e/flow.mjs` (names, ready, countdown, push, overlay, coin values, time limit, summary, play again; dev server only),
  `e2e/map.mjs` (Coin Clash level data; no browser, Node 22.18+),
  `e2e/controls.mjs` (stick/button placement and input), `e2e/scan.mjs` (typing, saved name, fake-camera scan, scan again after a session, manifest,
  offline reload). Run from the repo root with `npm i --no-save playwright` done.
  Screenshots matter: layout bugs do not fail these, so look at `flow.mjs`'s output.
- Add shared code later as `packages/*` and register it in the root
  `package.json` `workspaces` array. Nothing exists there yet.

## Commands

Run everything inside the devcontainer. Never install dependencies on the host.

- `npm run dev` — Vite dev server on `0.0.0.0:5173`.
- `npm run build` — typecheck and production build.
- `npm run typecheck` — typecheck all workspaces.

Prefix build and test commands with `headroom` or `snip` (see the token protocol
below).

## Exposing the dev server (Cloudflare Tunnel)

Do not publish host ports. Inside the devcontainer (state persists in the
`local-coop-games-cloudflared` volume; the tunnel auto-starts after rebuilds
once `~/.cloudflared/config.yml` exists). Reference: `felip-family`.

Setup is done (tunnel `local-coop-games`, id `991f3e4f-cb2b-4917-bf85-df75887b0314`;
DNS CNAME created; credentials and `config.yml` seeded into the volume). After a
rebuild the tunnel auto-starts; just run `npm run dev`. Only a deleted volume
needs redoing: `cloudflared tunnel create local-coop-games`, then
`cloudflared tunnel route dns -f <id> local-coop-games.lordsayur.fyi` (use the
ID, not the name, or a stale default `config.yml` hijacks the route), and a
`config.yml` with ingress `local-coop-games.lordsayur.fyi` -> `http://localhost:5173`.

Public URL: `https://local-coop-games.lordsayur.fyi`. Do not use routeup: its
relay is blocked on this network.

Gotcha: Cloudflare caches `*.css` and other static extensions for 4 hours whatever Vite
sends, so a browser can run a stale stylesheet against fresh JS (symptoms: layout half
updated, panels hidden). `vite.config.ts` forces `Cache-Control: no-store` in dev to stop it.
If the page looks wrong after a change, hard-reload once (Cmd+Shift+R) before debugging.

## Conventions

- TypeScript `strict`. Keep `noUnusedLocals` and `noUnusedParameters` passing.
- Keep dependencies minimal. Prefer the platform (DOM, Canvas, Web APIs) before
  adding a library.
- This file wins over the Claude Code Game Studios docs in `.claude/docs/` and `docs/engine-reference/`
  where they disagree: no ADRs, GDDs, external gameplay-config files or DI layers unless asked, and
  the version table there is a template pin, not this project's versions (see `package.json`).
- Mark deliberate shortcuts with a `ponytail: <ceiling>, <upgrade path>` comment.
- Never commit secrets. `.env*` is gitignored.
- Default branch is `main`.

## Ponytail — build rules

You are a lazy senior developer. Lazy means efficient, not careless. The best
code is the code never written.

Before writing any code, stop at the first rung that holds:

1. Does this need to be built at all? (YAGNI)
2. Does it already exist in this codebase? Reuse it.
3. Does the standard library already do this?
4. Does a native platform feature cover it?
5. Does an already-installed dependency solve it?
6. Can this be one line?
7. Only then: write the minimum code that works.

Rules:

- No abstractions that were not explicitly requested.
- No new dependency if it can be avoided.
- No boilerplate nobody asked for.
- Deletion over addition. Boring over clever. Fewest files possible.
- A bug fix is the root cause, not the symptom.
- Not lazy about: understanding the problem, input validation at trust
  boundaries, error handling that prevents data loss, security, accessibility,
  and anything explicitly requested.
- Non-trivial logic leaves ONE runnable check behind. Trivial one-liners need
  none.

The full skill lives in `.agents/skills/ponytail/`.

## Graphify

A knowledge graph is generated into `graphify-out/` (gitignored). Use it to map
architecture before grepping.

## Token-saving protocol

# Strict Token Optimization Protocol

1. NAVIGATE: Use Graphify to map architecture; do not run raw greps.
2. EXTRACT: Use CocoIndex Code (`ccc`) to read AST chunks for files >150 lines.
3. GENERATE: Apply Ponytail standards (zero boilerplate, max density).
4. EXECUTE: Prefix all terminal builds/tests with `headroom` or `snip`.
5. DATA: Read/write all JSON payloads in TOON format to save tokens.
