# labs.hub

Central laboratory that assembles the best solutions from the repositories of
[github.com/Ulyanique](https://github.com/Ulyanique) — ISO part generators, procedural materials, FX, worlds —
through compatible **contracts**, and lets you use them together as nodes, 3D, images and a playable
first-person infinite world. Strict, minimal UI: nothing but panels; everything else is on `⌘K`.

## Run

```bash
npm install
npm run dev                     # editor, bundled registry, and material catalog work offline
npm run build && npm start      # set DATABASE_URL=file:./.data/labs-hub.sqlite for server persistence
```

Set `DATABASE_URL=file:./.data/labs-hub.sqlite` to enable SQLite-backed live repository sync, pins and server-side project/workspace saves. The database file is local and ignored by Git. Hosted libSQL/Turso can be used with a `libsql://` URL plus `DATABASE_AUTH_TOKEN`. Without `DATABASE_URL`, the editor and bundled read-only repository snapshot work offline, while projects/layouts use local storage. `/api/health` reports database readiness. Existing PostgreSQL data is not migrated automatically; export it before switching if it must be preserved.

## Export

Any node whose result is `mesh/1` or `scene/1` can be saved from the **Inspector**: `STL` (binary,
millimetres — 3D printing and CAD) and `OBJ` (groups, vertices and normals — CAD/DCC). Conversion is a
pure kernel module (`src/kernel/export.ts`), covered by `src/kernel/export.test.ts`. This pipeline is
the practical exchange with [`mega.lab.proto-1`](https://github.com/Ulyanique/mega.lab.proto-1); see
`docs/EXCHANGE-mega-lab-proto-1.md` for what was adopted and what was deliberately left out.

## Checks

```bash
npm run lint
npm run typecheck
npm run contracts:check
npm test
npm run build
npm run check                    # lint + typecheck + unit tests
npm run dev                      # start the app before browser checks
npm run api:smoke                # requires the app running without DATABASE_URL
TEST_DATABASE_URL=file:./.data/sync-tests.sqlite npm run test:integration:sync  # SQLite sync status integration
npm run test:visual              # full UI smoke: bundled @sparticuz/chromium, screenshots + STL in artifacts/visual/
npm run perf:editor              # diagnostic drag profile on 25/100/300-node graphs (no hardware-specific threshold)
npm run drill:export             # focused export drill: selects an ISO part, downloads STL, prints bytes/layout
```

`npm test` runs every `src/**/*.test.ts` through `tsx --test`; no test list to maintain.

The proposed GitHub Actions file is `.github/workflows-updates/ci.yml`; it is intentionally not active. Copy it to `.github/workflows/ci.yml` manually when you want to enable it.

Environment (all optional):

| var | purpose |
|-----|---------|
| `DATABASE_URL` | SQLite `file:` URL or hosted `libsql://` URL for sync, pins, and server-side saves |
| `DATABASE_AUTH_TOKEN` | access token for hosted libSQL/Turso only |
| `GITHUB_TOKEN` | raises the GitHub API limit from 60 to 5 000 req/h |
| `LAB_GITHUB_OWNER` | account to track (default `Ulyanique`) |
| `LAB_SYNC_INTERVAL_MIN` | background sync period, default `180`, `0` disables |
| `CRON_SECRET` | if set, external triggers must send `Authorization: Bearer <secret>` to `/api/sync` |

## Architecture

```
src/kernel      contracts, project/value codecs, reusable groups, noise, textures, ISO parts, FX, terrain, node registry, evaluator, STL/OBJ exporters
src/game        infinite world: chunks, splat material, props, sky, player
src/store       zustand: graph, dock layout, workspaces, projects (persisted in SQLite/libSQL + localStorage)
src/ui          shell, dock, palette, panels (nodes, 3D, image, game, inspector, library, sources, embed)
src/lib         repo classifier/scorer, offline snapshot builder, GitHub sync, scheduler
src/app/api     sources, sync, store (workspaces/projects), remote (raw JSON proxy), health
schemas          JSON Schemas for repository manifests and portable graph values
public/upstream pinned upstream assets with license and revision provenance
docs/CONTRACTS.md   the current contracts and how a repository joins the lab
docs/ARCHITECTURE.md target design for a universal, repo-pluggable creative runtime
ROADMAP.md      implementation backlog and current gaps
```

### Upstream tracking

* `GET https://api.github.com/users/<owner>/repos` → fingerprint (`pushed_at|size|description`) per repo.
* Only changed / never-scanned repos are deep-scanned through `raw.githubusercontent.com`
  (`lab.contract.json`, `package.json`, `Cargo.toml`, `README.md`) — no API quota used.
* Results: change feed, stack tags, capability slots, family lineage (`x.proto-1…n`), score, champion per capability, pins.
* Runs on boot (+8 s), every `LAB_SYNC_INTERVAL_MIN`, on demand (`⌘K → Sources: check upstream now`) or from cron. When `CRON_SECRET` is configured, cron calls must use `Authorization: Bearer <secret>`; UI-triggered syncs are accepted only as same-origin requests (the UI marker alone is not authorization).
* Without SQLite/libSQL, the checked-in seed snapshot is served read-only; configure `DATABASE_URL` to seed the database and enable live sync, pins, and server-side saves. The Library's `remote` tab uses a pinned `mat.lab.proto-1` material catalog locally, while the raw JSON proxy remains available for future upstream assets.

### Using it

* **Workspaces** (top bar): Lab, World, Play, Textures, Hub + your own (`⌘K → Workspace: save current layout`).
  Panel header: type selector, split, maximise (double-click), close; drag a header onto another to swap.
* **Nodes**: undo/redo (`Ctrl+Z` / `Ctrl+Shift+Z`, coalesced drags and slider edits), copy/paste/duplicate (`Ctrl+C/V/D`; duplicates stay wired to their inputs), select all (`Ctrl+A`), `Shift`+drag marquee selection, multi-node drag, bottom toolbar with zoom/fit/counters. `Space`/double-click to add, drag a port into empty space to add-and-connect, `Del` to remove, wheel to zoom.
  Select any node: **3D** shows it by contract (mesh, material, scene, fx, terrain, world), **Image** shows its maps.
* **Game**: add/edit the `World` node; the running game updates live. WASD · Shift · Space · F fly · T time · R respawn.
