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

## Conventions

- TypeScript `strict`. Keep `noUnusedLocals` and `noUnusedParameters` passing.
- Keep dependencies minimal. Prefer the platform (DOM, Canvas, Web APIs) before
  adding a library.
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
