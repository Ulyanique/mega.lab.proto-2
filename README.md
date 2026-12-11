# labs.hub

Central laboratory that assembles the best solutions from the repositories of
[github.com/Ulyanique](https://github.com/Ulyanique) — ISO part generators, procedural materials, FX, worlds —
through compatible **contracts**, and lets you use them together as nodes, 3D, images and a playable
first-person infinite world. Strict, minimal UI: nothing but panels; everything else is on `⌘K`.

## Run

```bash
npm install
npm run build && npm start     # needs DATABASE_URL (Postgres) — tables are created automatically
```

Environment (all optional):

| var | purpose |
|-----|---------|
| `GITHUB_TOKEN` | raises the GitHub API limit from 60 to 5 000 req/h |
| `LAB_GITHUB_OWNER` | account to track (default `Ulyanique`) |
| `LAB_SYNC_INTERVAL_MIN` | background sync period, default `180`, `0` disables |
| `CRON_SECRET` | if set, external triggers must send `Authorization: Bearer <secret>` to `/api/sync` |

## Architecture

```
src/kernel      contracts, noise, textures, ISO parts, FX, terrain, node registry, evaluator
src/game        infinite world: chunks, splat material, props, sky, player
src/store       zustand: graph, dock layout, workspaces, projects (persisted in Postgres + localStorage)
src/ui          shell, dock, palette, panels (nodes, 3D, image, game, inspector, library, sources, embed)
src/lib         repo classifier/scorer, GitHub sync, scheduler
src/app/api     sources, sync, store (workspaces/projects), remote (raw JSON proxy), health
docs/CONTRACTS.md   the contracts and how a repository joins the lab
ROADMAP.md      everything not done yet
```

### Upstream tracking

* `GET https://api.github.com/users/<owner>/repos` → fingerprint (`pushed_at|size|description`) per repo.
* Only changed / never-scanned repos are deep-scanned through `raw.githubusercontent.com`
  (`lab.contract.json`, `package.json`, `Cargo.toml`, `README.md`) — no API quota used.
* Results: change feed, stack tags, capability slots, family lineage (`x.proto-1…n`), score, champion per capability, pins.
* Runs on boot (+8 s), every `LAB_SYNC_INTERVAL_MIN`, on demand (`⌘K → Sources: check upstream now`) or from cron.
* A bundled snapshot seeds the registry, so the lab works offline. Without `GITHUB_TOKEN` GitHub allows 60 API requests/hour per IP — a sync costs 1–2, so it is enough, but a failed run is shown in the top bar (and retried on the next interval).

### Using it

* **Workspaces** (top bar): Lab, World, Play, Textures, Hub + your own (`⌘K → Workspace: save current layout`).
  Panel header: type selector, split, maximise (double-click), close; drag a header onto another to swap.
* **Nodes**: `Space`/double-click to add, drag a port into empty space to add-and-connect, `Del` to remove, wheel to zoom.
  Select any node: **3D** shows it by contract (mesh, material, scene, fx, terrain, world), **Image** shows its maps.
* **Game**: add/edit the `World` node; the running game updates live. WASD · Shift · Space · F fly · T time · R respawn.
