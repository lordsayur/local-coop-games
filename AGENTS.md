# Human vs Chicken — agent instructions

Single source of truth for every AI coding agent working in this repo. Per-agent
files only point here.

## Project

A TypeScript web game. Monorepo managed with npm workspaces. Currently only the
frontend web app exists.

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

## Exposing the dev server (routeup)

Do not publish host ports. Inside the devcontainer:

```bash
routeup setup --no-bind --port 8443 --server https://edge.routeup.dev
routeup serve human-vs-chicken --port 5173 --expose
```

Public URL: `https://human-vs-chicken.try.routeup.dev`. See the `routeup` skill
for details.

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
