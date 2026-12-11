# ROADMAP

Everything that was **not** finished in the first iteration of `labs.hub`, in priority order.
Status legend: ☐ planned · ◐ partially done (what exists is noted).

## Strategic direction

The target is a modular creative runtime, not a monolithic engine. Modules may be adapters, license-compatible upstream implementations, or first-party implementations; no capability has to be imported from another repository. Repositories become installable modules only after license/provenance review, contract conformance, and revision pinning. Stable contracts let independent projects connect cross-domain work (for example, guitar geometry + string physics + audio synthesis) without sharing mutable internals. Keep discovery (`lab.contract.json`) separate from execution; use domain runtimes for game, rendering, image, geometry and audio. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for boundaries, module lifecycle and migration phases.
Working rules for humans and agents are in a single [`AGENTS.md`](AGENTS.md) (the old `AGNETS.md`
has been merged into it and deleted).

Recommended order before adding more domains:
1. ✅ Stabilize serializable value contracts and conformance tests for all ten current graph-port types.
2. **Make the project the saved application bundle:** versioned project schema + migrations from graph-only saves; multiple graphs/entry points; module and implementation pins; assets/settings; whole-project import/export.
3. **Make graph composition and extension real:** reusable subgraphs exposed as group nodes; a logical node capability can have several pinned implementations; project templates select their graphs/modules; one contextual action registry enables adding any available compatible node anywhere.
4. Extract a small SDK and isolate CPU modules in workers; then add GPU/game/audio backends by need.

The target model is explicit: projects own apps and their graphs; graphs can contain reusable group instances; implementation choices are pinned per project; app presets are editable project templates. Context menus and the searchable palette are two surfaces over the same node/action registry, not separate hard-coded lists.

## 0 · What exists today (v0.1)

- Registry & auto-sync of `github.com/Ulyanique/*` (GitHub API + raw manifests, incremental by fingerprint, change feed, score, families, capability slots, manual pins, `lab.contract.json` detection). Background scheduler + `/api/sync` for cron.
- Contract kernel (10 contracts) and a typed dataflow graph: textures, PBR materials, ISO/DIN parts, FX, terrain, world, scene.
- Workspaces (split/resize/swap/maximise/save), command palette, node editor, 3D preview, image/texture view, Embed panel.
- First-person game with an **infinite, deterministic** procedural world driven live by the graph (terrain → splat materials → trees/rocks → ISO "relics" → campfires/weather → day/night).
- `procmat/1` import from `mat.lab.*` (CPU, approximate).
- **STL (binary) / OBJ export** of any `mesh/1` or `scene/1` result from the Inspector
  (`src/kernel/export.ts`, pure + tested; exchange with `mega.lab.proto-1`, see
  `docs/EXCHANGE-mega-lab-proto-1.md`).

## 1 · Project, implementations & composition (foundational priority)

Current behavior is still graph-centric: saves persist one `Graph`, node implementations are hard-coded in the in-process registry, and the command palette is the main general-purpose node insertion surface. It is not yet a multi-graph project runtime or a third-party plugin system.

- ◐ `lab.project/1` schema, typed document model and graph-only migration now exist (`schemas/lab.project.schema.json`, `src/kernel/project.ts`); the format includes multiple graphs, entry/template, groups, module lock, implementation pins, asset references, settings and optional presentation. Validation checks graph/node references and duplicate IDs.
- ◐ Local/DB persistence and JSON import/export use the project envelope while accepting legacy graph-only saves/files. The palette can create, rename, switch, delete and set the application entry among project graphs; active graph selection is remembered per project. Add richer graph navigation, app/runtime orchestration across graphs, actual asset packaging, and migrations across future schema versions. Workspace/editor layout remains separate from project data.
- ☐ Separate logical node capability/port contract from implementation identity. Allow multiple implementations (e.g. water/fire algorithms and sound generators) to coexist; present compatible choices and pin the selected implementation per project/node. Never silently substitute a different implementation when a pin cannot resolve.
- ☐ Define project templates as editable starter bundles of graphs, module choices, settings, entry points and optional app presentation—not as separate hard-coded application kinds. Support multiple graphs/programs within one project.
- ☐ Let projects provide a distinct visual style, navigation and project-specific views through declarative host descriptors or isolated extension APIs; add an expand/maximize app view that fills the host window and returns to the editor while preserving state. Keep host accessibility and security constraints authoritative.
- ◐ Groups can be created from Ctrl/⌘-selected nodes, expose inferred typed boundary ports, persist once in the project, be inserted from the palette, and opened by double-click for nested editing. The evaluator recursively flattens groups into an ephemeral graph; project validation rejects unresolved/recursive group references. Remaining: custom interface editing, ungroup/inline, group definition management/deletion, and stress/performance tests for very deep/large compositions.
- ☐ Add a shared contextual action registry for the searchable palette, canvas/node/edge/panel context menus and keyboard shortcuts. It must support inserting any available compatible node at arbitrary positions and insertion between selected nodes, plus standard graph actions, with accessible keyboard navigation.
- ☐ Test large composed graphs, unresolved module pins, missing group definitions, schema migrations, and compatibility between implementations before making installable external plugins executable.

## 2 · Game (priority)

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

## 3 · Contracts & integration of other repositories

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

## 4 · Lab / editor

- ◐ Ctrl/⌘-click multi-select and reusable node groups are implemented; ☐ box-select, undo/redo, copy/paste, comments/frames, and minimap remain.
- ◐ Detachable floating panel windows (move/resize, minimize, maximize, close, restore and redock), edge drag-to-dock, tab groups, per-workspace graph focus, a movable taskbar, and an environment settings panel are implemented; ☐ multi-monitor detach remains.
- ◐ Image mode: layers, brush, 2D compositor — not started; texture baking to PNG sets
  (albedo/normal/ORM) — not started. **STL/OBJ export of parts and scenes is done**
  (`src/kernel/export.ts`, `src/lib/export-actions.ts`, Inspector buttons, unit tests and the
  visual smoke download check). Remaining: glTF/GLB from the 3D panel (`exportGLTF` is written
  but not wired), STEP via `parts.lab` scripts, and baking to PNG.
- ☐ **Machine builder**: assemblies with mates/joints, kinematics, BOM and mass properties; consumes `part.iso` instances.
- ☐ GPU execution of texture nodes (GLSL) with the CPU evaluator as fallback; async evaluation in a worker with progress.
- ☐ Timeline/animation (keyframes on any param), parameter drivers, presets & variations (`vary.ts` from `mat.lab`).
- ☐ Live collaboration (CRDT on graphs), roles, auth, project sharing links.
- ☐ Node LOD for performance: partial evaluation only for visible targets.

## 5 · Quality

- ☐ Tests: kernel unit tests (noise determinism, tileability, part geometry), API tests for sync, Playwright smoke test of the dock.
- ☐ Accessibility pass (keyboard operation of the dock, focus rings), localisation (ru/en).
- ☐ Telemetry-free performance HUD per node (ms, memory), evaluation budget warnings.
