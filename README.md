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

## Layout

```
apps/web/    Vite + TypeScript frontend
```

See [AGENTS.md](AGENTS.md) for agent and contributor conventions.
