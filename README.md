# Local Co-op Games

A collection of local co-op games written in TypeScript. One machine renders the
game in a browser; players join as controllers via QR code over WebSocket. Monorepo layout (npm workspaces); the
app is a frontend-only Vite project for now.

## Getting started

Open the repo in the devcontainer (VS Code "Reopen in Container", or
`devcontainer up --workspace-folder .`). Dependencies install automatically.

```bash
npm run dev        # dev server on 0.0.0.0:5173
npm run build      # typecheck + production build
npm run typecheck  # typecheck all workspaces
```

To view the dev server from outside the container, expose it with a Cloudflare
Tunnel (setup in `AGENTS.md`): `https://local-coop-games.lordsayur.fyi`.

## How it works

Open the site on the big screen, pick a game, scan the QR code with a phone: the phone
becomes that game's controller. Host and phones talk peer to peer (WebRTC via
[PeerJS](https://peerjs.com/)); there is no game backend, so it deploys as static files
(GitHub Pages, Netlify, Electron, or served locally).

Every game shares one flow. The host screen shows a big QR code; each phone sets a name and
taps **Ready**. When everyone is ready a 5 second countdown starts (any player can tap **Wait**
to stop it), then the round plays, then a summary offers **Play again** (same players),
**New session** (new code, rescan) or **All games**. A game can have its own lobby; the test
game's lobby is the arena itself, and the round restarts positions and scatters coins.

**Phones:** open the site on the phone and use **Join a game** (`#/join`): type your name once
(it is remembered, and editable in the lobby), then scan the host's QR code in the page itself or
type the room code. No camera app and no extra tabs; when a session ends the phone offers
**Scan the new QR code** right on that screen. Add the page to the Home Screen (iOS: Share → Add to
Home Screen) to open it like an app; it also loads offline after one visit. The in-page camera
needs https (or localhost); on a plain-http LAN address use the room code.

Sessions are forgiving. A phone that locks or reloads reconnects by itself and gets the same
player back (it keeps a device token). The host screen keeps its room code and seats across a
reload, so after a dev reload the phones just reconnect, with no rescan. A game can also keep
its own state across that reload (`room.saveState()` / `room.state`): the test game keeps
player positions. A phone that stays away
keeps its seat for as long as the session lasts. The session ends only on **New session** or
when the host goes back to the main page: either one tells the phones and the next host screen
gets a new code. Each player in the host panel shows its connection: LAN, internet or relay.

By default the PeerJS cloud brokers the first handshake. To keep everything on your own
network, run a local PeerJS server and point the app at it:

```bash
npm run peer-server -w @local-coop-games/web          # port 9000
# open the host screen with the server's LAN address; the QR code carries it to the phones
http://<host-lan-ip>:5173/?peer=<host-lan-ip>:9000#/host/test-game
```

Or bake it in at build time with `VITE_PEER_SERVER=<ip>:9000`. Serve the app over plain
`http` for this mode: an `https` page cannot talk to a plain `ws` peer server. Use
`?base=http://<lan-ip>:5173` if the host screen runs on `localhost`, so the QR code holds an
address phones can reach.

## Layout

```
apps/web/    Vite + TypeScript frontend
```

See [AGENTS.md](AGENTS.md) for agent and contributor conventions.

## Feedback, suggestions and bugs

Press 💬 in the app, on the big screen or on the phone controller: the message becomes a public
[GitHub issue](https://github.com/lordsayur/local-coop-games/issues), no account needed. Or open one there yourself.

## Offline desktop app

For a WiFi with no internet, download the desktop app from the repository's Releases page (Linux
AppImage, Windows portable exe, macOS dmg; unsigned, so the OS will warn once). It bundles the game
and the controller relay. Open it, let it through the firewall, and have phones on the same WiFi or hotspot scan the
QR code with their camera app. Developing: `npm run build`, then `npm start -w @local-coop-games/desktop`.
