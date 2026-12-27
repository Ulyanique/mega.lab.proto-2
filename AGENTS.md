# Working agreement for coding agents

This file is the single source of truth for how this repository is changed by humans and agents.
`AGNETS.md` (a misspelling of this file that used to exist) has been merged into this document and
deleted. If a change contradicts the rules below, the change is wrong — rework it instead.

## 0. What this is

`labs.hub` — the central laboratory on top of the `github.com/Ulyanique` repositories: a registry of
sources, a typed node graph, 3D, images, procedural materials and an infinite first-person game.
Everything reusable is extracted into a module.

| Path | Responsibility |
| --- | --- |
| `src/kernel` | pure engine: contracts/types, node registry, evaluator, groups, project codec, noise, textures, ISO parts, FX, terrain, exporters |
| `src/game` | game engine and procedural world (chunks, props, sky, player) |
| `src/store` | zustand state: graph, dock layout, workspaces, projects, history |
| `src/ui` | presentation only: shell, dock, palette, panels, settings |
| `src/lib` | adapters: repo classifier/scorer, offline snapshot, GitHub sync, scheduler, downloads, export actions |
| `src/app/api` | thin HTTP routes: parse → call module → JSON |
| `schemas` | JSON Schemas for manifests, portable values and project documents |
| `public/upstream` | pinned upstream assets with license and revision provenance |
| `scripts` | utilities (contract checks, visual smoke, export drill) |
| `.github/workflows-updates` | proposed CI workflow files (see §2) |
| `docs` | contracts, architecture and reviews |

## 1. Modularity — the main requirement

- **One file, one responsibility.** Target 150–250 lines; split by meaning, not by file kind.
- **Layers and dependency direction:** `ui` → `store` → `kernel` / `lib`. No reverse imports.
  Server modules (`db`, `lib/sync`) never reach client components except through `/api`.
- **No business logic in components.** A component reads state and calls an action. Computation lives
  in `src/kernel`, data access in `src/lib`, side effects in store actions or modules.
- **Pure functions are separate from I/O.** Geometry, noise, raster and exporters know nothing about
  DOM, DB or network. Format conversion (`kernel/export.ts`: `mesh/1`/`scene/1` → STL/OBJ) is pure;
  Blob, three.js and downloads live in `src/lib` (`export-actions.ts`, `download.ts`).
- **Routes are adapters.** Parse `Request`, call a module, `Response.json`. Validate input at the edge.
- **Export small functions and types**, not god objects. Shared types live in `kernel/types.ts`.
- **No `any`** without a written reason; unknown input is `unknown` + a check.
- **Constants and regexps live next to their use**; magic numbers become named constants.
- **Orchestration is separate from steps:** `lib/sync.ts` assembles the process; network, classification
  and scoring stay in their own modules.
- Reusable new functionality (contract parser, adapter, generator) is its own module with named
  exports and no import-time side effects.

## 2. Upstream repositories and credentials

- The user authorizes manually sourcing useful modules from other repositories. Prefer small, reviewed
  integrations over bulk-vendoring.
- Record for every vendored module: upstream URL, pinned commit/release, license, local changes,
  and contract/conformance coverage (see `public/upstream/README.md` and `docs/CONTRACTS.md`).
- Trace the existing contract before adding functionality; a narrow adapter beats a copied subsystem.
- Do not request a GitHub token unless a specific authenticated operation requires it. Use Arena's
  configured GitHub connection or an environment/secret mechanism; never ask for a token in chat or
  commit one to the repository. Do not paste secrets into source, commands, URLs or chat.

## 3. CI workflow handoff

- **Never edit or create `.github/workflows/ci.yml` directly.**
- Put the proposed workflow in **`.github/workflows-updates/ci.yml`**. The user copies it manually:
  ```bash
  mkdir -p .github/workflows && cp .github/workflows-updates/ci.yml .github/workflows/ci.yml
  ```
- Keep the proposal self-contained and state in the PR/summary that it is a handoff file, not an
  active workflow.
- CI must pass without network and without `DATABASE_URL`: the bundled agent registry snapshot is
  used, `/api/health` reports `offline`, and the app never requires a database to boot.

## 4. Visual testing

- Browser tests use `playwright-core` with `@sparticuz/chromium` as the browser provider. The package
  ships its Linux runtime libraries (`al2023.tar.br`); never depend on system Chrome/Chromium or apt
  packages. `scripts/visual-smoke.mjs` shows the required `inflate` + `setupLambdaEnvironment` dance.
- Test meaningful user-visible states and write screenshots to the ignored `artifacts/` directory.
  Do not commit generated screenshots unless explicitly requested.
- Keep browser tests separate from fast unit tests (`npm test`) so contributors can run the unit
  suite without launching a browser.
- UI changes are verified with the visual smoke first, then by eye.
- Helper commands: `npm run test:visual` (smoke), `npm run perf:editor` (25/100/300-node drag diagnostic),
  `npm run api:smoke` (offline API checks), `npm run drill:export` (verified download path for STL/OBJ).
  Start the app with `npm run dev` before browser checks.

## 5. Checks before committing

```bash
npm ci
npm run lint
npm run typecheck
npm run contracts:check
npm test
npm run build
npm run test:visual        # for UI changes; the app must be running
```

- The app must work in both modes: with `DATABASE_URL` and without it (bundled read-only registry,
  local storage for projects and layouts).
- Add focused tests for regressions and preserve existing behavior unless the task changes it.
- Keep changes scoped; explain important trade-offs in the PR.

## 6. Code and interface style

- TypeScript `strict`, ES modules; no `default export` in logic modules (React components excepted).
- UI is strict minimalism, dark theme, palette only through CSS variables (`var(--acc)`, `var(--line)`…).
- Interface text and comments are English; code identifiers are English.
- New dependencies only when the alternative is clearly worse; justify the choice in the PR.

## 7. Security and data

- Never commit `.env*`, `node_modules`, `.next`, builds or `artifacts/` — all are in `.gitignore`.
- Secrets arrive only via environment variables; never log tokens or authorization headers.
- External content (GitHub responses, catalog files, remote JSON) is untrusted: validate the shape,
  never execute it.
- Mutating APIs must validate input and bound the request body; document anything that is deliberately
  public.

## 8. Agent scope

- Work on the current session branch; do not switch, rename or push to other branches.
- Do not merge or close a PR without an explicit request.
- Schema changes go into `src/db/schema.ts` and the idempotent DDL in `src/db/ensure.ts` in the same
  change, so `drizzle-kit push` and the auto-bootstrap never diverge.

## 9. Known traps

- **`allowedDevOrigins`**: without `localhost`/`127.0.0.1`/`*.e2b.app`, Next blocks `/_next/hmr` and the
  dev page never hydrates — it looks like an empty screen under the header. Verify with the visual smoke.
- **Labels drift from tests**: the smoke selects buttons by accessible name; when renaming an
  `aria-label`, change the script in the same commit.
- **`jsonb` reorders keys** — compare content with a stable stringify, never with raw JSON strings.
- **Dev bundles are separate**: state that must be shared (locks, caches, pools) goes on `globalThis`.
- **`prerender` and the database**: never touch the DB at build time — only at runtime
  (`export const dynamic = "force-dynamic"` on routes).
- **Units**: `mesh/1` is millimetres, Y-up, origin at the base centre. Exporters must not rescale.
