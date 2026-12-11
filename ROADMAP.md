# ROADMAP

Everything that was **not** finished in the first iteration of `labs.hub`, in priority order.
Status legend: ☐ planned · ◐ partially done (what exists is noted).

## Strategic direction

The target is a modular creative runtime, not a monolithic engine. Modules may be adapters, license-compatible upstream implementations, or first-party implementations; no capability has to be imported from another repository. Repositories become installable modules only after license/provenance review, contract conformance, and revision pinning. Stable contracts let independent projects connect cross-domain work (for example, guitar geometry + string physics + audio synthesis) without sharing mutable internals. Keep discovery (`lab.contract.json`) separate from execution; use domain runtimes for game, rendering, image, geometry and audio. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for boundaries, module lifecycle and migration phases.

Recommended order before adding more domains:
1. Stabilize serializable contract schemas and conformance tests.
2. Add project dependency lock/provenance and reusable subgraphs.
3. Extract a small SDK and isolate CPU modules in workers; then add GPU/game/audio backends by need.

## 0 · What exists today (v0.1)

- Registry & auto-sync of `github.com/Ulyanique/*` (GitHub API + raw manifests, incremental by fingerprint, change feed, score, families, capability slots, manual pins, `lab.contract.json` detection). Background scheduler + `/api/sync` for cron.
- Contract kernel (10 contracts) and a typed dataflow graph: textures, PBR materials, ISO/DIN parts, FX, terrain, world, scene.
- Workspaces (split/resize/swap/maximise/save), command palette, node editor, 3D preview, image/texture view, Embed panel.
- First-person game with an **infinite, deterministic** procedural world driven live by the graph (terrain → splat materials → trees/rocks → ISO "relics" → campfires/weather → day/night).
- `procmat/1` import from `mat.lab.*` (CPU, approximate).

## 1 · Game (priority)

- ☐ **LOD + skirts** for terrain chunks (today: one resolution, view distance 3–9 chunks).
- ☐ **Chunk generation in Web Workers** (heightmaps + splat + props off the main thread, transferable buffers).
- ☐ Floating-origin / origin rebasing for truly unbounded distances (float32 precision beyond ~50 km).
- ☐ Collisions with props (trees, relics, rocks), capsule controller, slope sliding, stairs.
- ☐ Rivers, lakes, caves (3D density field), erosion pass, biome data files (JSON, hot-reloadable).
- ☐ Water shader (Gerstner / FFT from `open-water`), underwater caustics, shore foam.
- ☐ Sky: volumetric clouds, aerial perspective (`ProceduralPlanets` atmosphere), moon phases, weather state machine (rain / storm / snow by biome).
- ☐ Fauna & flora systems: instanced grass blades with wind, flowers, creatures (`fishdraw` lineage), ambient audio.
- ☐ Interaction: pick up relics, **build machines from ISO parts in-world**, inventory, crafting recipes defined by contracts.
- ☐ Save/load worlds and player state in Postgres (seed + edits as sparse chunk deltas), screenshots, shareable seeds.
- ☐ Spherical worlds: `ProceduralPlanets` quadtree LOD as an alternative `terrain/2` contract.
- ☐ WebGPU renderer path (`abyssal-garden`, `solstice` Nanite/Lumen ideas) behind a capability flag.

## 2 · Contracts & integration of other repositories

- ☐ **`lab.bridge/1`** — `postMessage` protocol so that an embedded repo demo can *consume* and *provide* contract values (textures, meshes, fx specs) live; today the Embed panel only hosts a page.
- ☐ `@labs/contract` package: TypeScript types + JSON Schema + validators for `lab.contract.json`; CLI `npx labs-contract check` for every repo (CI-friendly).
- ☐ **Adopt pipeline**: when a candidate beats the champion of a capability, open a PR in the hub that vendors the module at a pinned commit (`vendor/<repo>@<sha>`) together with its conformance tests; auto-rollback on failing contracts.
- ☐ **Conformance harness**: golden inputs/outputs per contract (e.g. `part.iso` M8×30 must have volume ± 3 %, `texture/1` tileability test) → numeric "compatibility" score instead of heuristics.
- ☐ GitHub **webhooks** (push events) instead of polling; ETag/conditional requests; GitHub App token for 5 000 req/h.
- ☐ Real adapters:
  - `parts.lab.proto-4` JSON catalog (`expr.ts` evaluator, assemblies: bearings with cage/shields, DIN/GOST variants) → replaces the built-in tables.
  - `mat.lab.proto-1/2` GLSL compiler (exact `procmat/1`, baker, variations) → GPU texture nodes at 2k–4k.
  - `fx.lab.proto-2` GPU graph (flame/plume volumes, ray-marched smoke, emitter/force/render nodes, post-FX).
  - `LUMEN-PS` photometric stereo → `texture/1` producer node (upload scans → normal/albedo/height).
  - `code-painter` → image-to-strokes node (image mode).
  - `organ.lab.*` audio graph → `audio/1` contract + audio nodes in the game.
  - `cinematic.lab.*` / `walking-block` / `golden-line` film pipelines → `film/1` timeline output (render a scene to video).
  - Rust crates (`*craft`, `solstice`) as WASM modules behind the same contract (stack-agnostic execution: JS / WASM / WebGPU / iframe / remote worker).
- ☐ Knowledge-graph view (`archon.lab`, `mindmap.lab`): visualise repos ↔ capabilities ↔ contracts as nodes; click to adopt.

## 3 · Lab / editor

- ☐ Undo/redo, copy/paste, multi-select & box-select, node groups (sub-graphs exposed as new nodes), comments/frames, minimap.
- ☐ Drag-to-dock (drop on panel edges), tab groups, floating panels, per-workspace graph focus, multi-monitor detach.
- ☐ Image mode: layers, brush, 2D compositor; texture baking to PNG sets (albedo/normal/ORM) and glTF export of parts/scenes; STL/STEP export for parts (`parts.lab` scripts).
- ☐ **Machine builder**: assemblies with mates/joints, kinematics, BOM and mass properties; consumes `part.iso` instances.
- ☐ GPU execution of texture nodes (GLSL) with the CPU evaluator as fallback; async evaluation in a worker with progress.
- ☐ Timeline/animation (keyframes on any param), parameter drivers, presets & variations (`vary.ts` from `mat.lab`).
- ☐ Live collaboration (CRDT on graphs), roles, auth, project sharing links.
- ☐ Node LOD for performance: partial evaluation only for visible targets.

## 4 · Quality

- ☐ Tests: kernel unit tests (noise determinism, tileability, part geometry), API tests for sync, Playwright smoke test of the dock.
- ☐ Accessibility pass (keyboard operation of the dock, focus rings), localisation (ru/en).
- ☐ Telemetry-free performance HUD per node (ms, memory), evaluation budget warnings.
