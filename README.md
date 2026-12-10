# Human vs Chicken

A web-based game written in TypeScript. Monorepo layout (npm workspaces); the
app is a frontend-only Vite project for now.

## Getting started

Open the repo in the devcontainer (VS Code "Reopen in Container", or
`devcontainer up --workspace-folder .`). Dependencies install automatically.

```bash
npm run dev        # dev server on 0.0.0.0:5173
npm run build      # typecheck + production build
npm run typecheck  # typecheck all workspaces
```

To view the dev server from outside the container, expose it with routeup:

```bash
routeup setup --no-bind --port 8443 --server https://edge.routeup.dev
routeup serve human-vs-chicken --port 5173 --expose
```

## Layout

```
apps/web/    Vite + TypeScript frontend
```

See [AGENTS.md](AGENTS.md) for agent and contributor conventions.
