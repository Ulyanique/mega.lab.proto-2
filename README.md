# labs.hub

Central laboratory that assembles the best solutions from the repositories of
[github.com/Ulyanique](https://github.com/Ulyanique) — ISO part generators, procedural materials, FX, worlds —
through compatible **contracts**, and lets you use them together as nodes, 3D, images and a playable
first-person infinite world. Strict, minimal UI: nothing but panels; everything else is on `⌘K`.

## Run

```bash
npm install
npm run dev                     # editor, bundled registry, and material catalog work offline
npm run build && npm start      # set DATABASE_URL for the full application
```

Set `DATABASE_URL` to a PostgreSQL connection string to enable live repository sync and server-side project/workspace saves. Without it, the editor and bundled read-only repository snapshot work offline, while projects/layouts use local storage. `/api/health` reports database readiness.

## Checks

```bash
npm run lint
npm run typecheck
npm run contracts:check
npm test
npm run build
npm run dev                      # start the app before visual smoke tests
npm run test:visual              # uses bundled @sparticuz/chromium; saves screenshots in artifacts/visual/
```

The proposed GitHub Actions file is `.github/workflows-updates/ci.yml`; it is intentionally not active. Copy it to `.github/workflows/ci.yml` manually when you want to enable it.

Environment (all optional):

| var | purpose |
|-----|---------|
| `DATABASE_URL` | PostgreSQL for live sync, pins, and server-side project/workspace saves |
| `GITHUB_TOKEN` | raises the GitHub API limit from 60 to 5 000 req/h |
| `LAB_GITHUB_OWNER` | account to track (default `Ulyanique`) |
| `LAB_SYNC_INTERVAL_MIN` | background sync period, default `180`, `0` disables |
| `CRON_SECRET` | if set, external triggers must send `Authorization: Bearer <secret>` to `/api/sync` |

## Architecture

```
src/kernel      contracts, project/value codecs, reusable groups, noise, textures, ISO parts, FX, terrain, node registry, evaluator
src/game        infinite world: chunks, splat material, props, sky, player
src/store       zustand: graph, dock layout, workspaces, projects (persisted in Postgres + localStorage)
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
* Without Postgres, the checked-in seed snapshot is served read-only; configure `DATABASE_URL` to seed the database and enable live sync, pins, and cloud saves. The Library's `remote` tab uses a pinned `mat.lab.proto-1` material catalog locally, while the raw JSON proxy remains available for future upstream assets.

### Using it

* **Workspaces** (top bar): Lab, World, Play, Textures, Hub + your own (`⌘K → Workspace: save current layout`).
  Panel header: type selector, split, maximise (double-click), close; drag a header onto another to swap.
* **Nodes**: undo/redo (`Ctrl+Z` / `Ctrl+Shift+Z`, coalesced drags and slider edits), copy/paste/duplicate (`Ctrl+C/V/D`; duplicates stay wired to their inputs), select all (`Ctrl+A`), `Shift`+drag marquee selection, multi-node drag, bottom toolbar with zoom/fit/counters. `Space`/double-click to add, drag a port into empty space to add-and-connect, `Del` to remove, wheel to zoom.
  Select any node: **3D** shows it by contract (mesh, material, scene, fx, terrain, world), **Image** shows its maps.
* **Game**: add/edit the `World` node; the running game updates live. WASD · Shift · Space · F fly · T time · R respawn.
