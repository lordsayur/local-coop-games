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
