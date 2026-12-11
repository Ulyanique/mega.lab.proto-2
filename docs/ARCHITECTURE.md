# Universal Creative Runtime Architecture

**Status:** target architecture for `labs.hub`. The current application is a useful v0 prototype, not yet the final plugin runtime. This document separates decisions we can adopt now from infrastructure that should be introduced only when a real module needs it.

## Product shape

`labs.hub` should be a **modular creative runtime**, not one giant engine. A project combines independently versioned modules through stable contracts. The same module can be authored in its own repository, installed in the hub, connected to other modules, and then reused in a standalone game, renderer, image tool, or DAW project.

The host owns project composition, compatibility, scheduling, persistence, security, and editor surfaces. Domain engines own their specialised behavior. No domain is allowed to turn the core into a dependency on every other domain.

```text
Repositories / packages
  └─ discovery → review/license → pin exact revision → conformance → install
                                                       │
Project (graph + package lock + assets + settings) ───┤
                                                       ▼
                         Contract registry + graph compiler
                                       │
                           execution scheduler / runtimes
              ┌────────────────┬────────┼──────────┬───────────┐
              ▼                ▼        ▼          ▼           ▼
           Geometry         Imaging   Renderer    Game       Audio/DAW
              └────────────────┴────────┴──────────┴───────────┘
                                       │
                             Shell / editors / views
```

## Architectural rules

1. **Contract first.** Modules exchange versioned values, never each other's internal classes or UI state.
2. **Small host, replaceable engines.** The host composes modules and routes values. Rendering, game simulation, image processing, audio and geometry are replaceable runtimes.
3. **Repositories are sources, not live code URLs.** Discover remotely, then install a reviewed, license-compatible module pinned to an immutable commit and integrity hash. Projects never execute `main` or an untrusted URL at runtime.
4. **A module remains useful outside the hub.** Its algorithm and tests live in its repository; the hub adapter is thin. A published SDK/contract package lets other projects consume it without copying hub UI code.
5. **Portable project documents.** Save node types, parameters, connections, asset references, module lock entries and timeline/state data. Do not serialize renderer objects, React components, WebGL contexts, or live audio nodes.
6. **Explicit execution semantics.** A pure function, a stateful game system, a frame renderer and a real-time audio processor have different scheduling contracts. Do not pretend all of them are synchronous DAG nodes.
7. **Safe by default.** No arbitrary remote JavaScript in the main UI thread. Each execution backend gets only the capabilities declared by its package manifest.
8. **Provenance is part of the value.** Preserve repository, commit, license, module version, input parameters and contract version for generated assets and outputs.

## Layers and ownership

### 1. Project document and graph IR

A project is a versioned document containing:

- one or more graphs, including reusable subgraphs exposed as nodes;
- module dependencies and an exact lockfile;
- assets by content hash, with optional source/provenance metadata;
- editor/workspace layout (kept separate from executable graph data);
- optional timeline, game entry point, render settings and audio transport settings.

The graph IR is engine-neutral. It describes node IDs, typed ports, parameters, edges, exposed subgraph ports, and execution annotations. It must not contain Three.js objects or browser-only resources. Graphs can be compiled into specialized plans without changing their saved representation.

A **project is the saved application**, not just the currently visible graph. Its versioned document owns one or more named graphs, an entry point/application template, reusable subgraphs, selected implementation choices, a pinned module lock, portable assets, and project-level settings. A graph is one executable/editor surface inside that project. The currently active graph is only editor state. Save, load, import and export operate on the whole project bundle; migrations must continue to read legacy graph-only saves as a one-graph project.

Projects may describe very different applications: a game template can select one set of modules and entry graphs, while an audio tool or a node-authored program selects another. A project template is a starting bundle of graphs, module pins, settings and presentation metadata; it is not a special runtime or a hard-coded list of allowed nodes. Projects can therefore be extended after creation with any compatible node/module available to the host.

A project may also declare its own **application presentation**: visual theme/tokens, navigation, default panel composition, and project-specific views/tools. The host should support a project view that can expand/maximize to fill the available application window (and return to the editor without losing state), so a project can feel like its own game, instrument, or creative app rather than merely a graph inside the generic editor. Presentation is project data and remains separate from graph semantics. Prefer declarative, versioned host UI descriptors for common layouts; bespoke module views must use a narrow, versioned extension API and an isolated execution boundary. A project's styling cannot bypass host accessibility, trust, permission, or security policies, and third-party projects do not inject arbitrary UI code into the host.

Reusable group nodes are graph composition, not a visual-only frame. A group owns a subgraph and declares typed input/output interface ports; instances reference that definition and carry per-instance parameters. The compiler evaluates the nested graph with explicit inputs and outputs, and the project serializer stores the definition once. Promote-to-group and inline/ungroup operations must preserve edge semantics and stable IDs. Cycles remain governed by the graph execution model; grouping is not a way to hide illegal feedback.

Use DAG evaluation for deterministic, acyclic authoring graphs. Feedback is explicit: audio feedback uses a delay/block boundary, while game systems read state at tick N and write state for tick N+1. Hidden cycles are invalid. Time, sample rate and coordinate space are explicit inputs where they matter.

### 2. Contracts and asset registry

Contracts are the stable ABI between repositories. Every contract specifies schema/version, serialization, units, coordinate/time conventions, ownership/lifetime, validation, and compatibility/migration rules.

Keep metadata separate from large payloads. Payloads (images, audio, geometry, video) should be content-addressed assets or transferable buffers; graph edges carry typed references/handles. This avoids making a saved project depend on a live `THREE.BufferGeometry` or a large inline float array.

Existing contracts (`texture/1`, `material/1`, `mesh/1`, `scene/1`, `world/1`, etc.) are a starting point. Define additional contracts only with a real producer and consumer. Likely additions:

- `image/1` for imported/still images and color-space metadata;
- `audio.buffer/1` for rendered PCM blocks/files (sample rate, channel layout, sample format);
- `audio.events/1` for notes/automation in beats or seconds;
- `audio.stream/1` for a non-serializable real-time stream handle;
- `video/1` or `sequence/1` for time-based image frames;
- `solid/1` for CAD/B-rep when a real kernel exists, rather than pretending every solid is only a triangle mesh;
- `vegetation/1` or `instances/1` only if scene/mesh contracts cannot express an efficient tree/foliage result.

Mesh contracts must state units, axes, origin, normals, topology expectations and disposal ownership. Audio contracts must state sample rate, block size, channel layout, latency and whether values are offline or real-time. Contract changes are versioned and migrated, never silently reinterpreted.

### 3. Repository packages and plugin lifecycle

Keep two concepts separate:

- `lab.contract.json` describes a repository's declared capabilities for **discovery**; it is safe to read during sync and does not imply execution permission.
- A future `lab.module.json` describes an **installable package**: module ID/version, source repository and immutable revision, license, entries, provided/consumed contracts, runtime backend, permissions, and conformance tests.

A project lock entry pins `{moduleId, version, repository, commit, integrity, license}`. A graph node references a stable logical capability and a concrete implementation identity, not a repo branch name. Keep the port/parameter contract stable at the logical node boundary while allowing multiple providers (for example, two water solvers or fire renderers) to implement it. The project pins the selected implementation per node or implementation slot, including module version/revision and required runtime backend; switching implementations is an explicit compatibility-checked operation, not a hidden parameter that silently changes semantics. A missing pinned implementation is reported as unresolved and must not silently fall back to a different provider. One repository may publish several modules; one module may provide many implementations and assets.

Install/adopt flow:

1. Discover candidates and inspect license, source, dependencies and claimed contracts.
2. User selects a module; hub pins a commit and records provenance.
3. Run static checks and contract conformance fixtures in an isolated build/test job.
4. Package a local artifact (ESM bundle, WASM, shaders, presets, assets) with integrity hash.
5. Add it to the project lockfile; offline projects continue using the pinned artifact.
6. Upgrade only through an explicit version/commit change and rerun tests/migrations.

Do not automatically vendor a repository merely because its score is high. Scoring can suggest candidates; installation needs license review, a pinned revision, conformance and human approval.

### 4. Module SDK and runtime adapters

The SDK should eventually expose only stable contracts and host APIs, not imports from `src/ui`, Zustand, or a specific renderer. A module can contain:

- one or more implementations for a logical node capability (including different algorithms/backends with the same declared port contract);
- node schemas and parameter UI descriptors;
- pure functions, stateful systems or DSP processors;
- assets, presets, fixtures, documentation and licenses;
- optional editor/view extensions behind declared host APIs.

Execution backends are selected by declared semantics and host capability:

| Module class | Suitable backend | Constraints |
|---|---|---|
| Pure CPU transform / geometry | Web Worker; WASM where valuable | deterministic inputs, cancellation, transferable buffers |
| GPU image / compute | WebGPU or WebGL adapter | capability check, CPU fallback where practical |
| Legacy interactive demo | sandboxed iframe + `lab.bridge` messages | explicit message schema; no implicit access to host state |
| Real-time instrument/effect | AudioWorklet or native offline renderer | bounded block time, no blocking/network/GC-heavy work in callback |
| Game system | fixed-tick simulation worker/runtime | explicit state, input, deterministic seed and save boundary |
| UI/editor extension | host-owned extension API or sandboxed iframe | versioned API and explicit permissions |

A module never chooses arbitrary host APIs. Permissions (network, file, audio input/output, GPU, persistence) are granted per project/module and are absent by default.

### 5. Scheduler and graph compiler

Split evaluation into plans, rather than growing the current synchronous evaluator into a universal loop:

- **Authoring/data plan:** topological evaluation, dependency tracking, cache by module hash + contract version + params + input hashes.
- **Batch plan:** async jobs, progress, cancellation, worker/WASM transfer and memory budgets for large image/mesh generation.
- **Frame/render plan:** frame lifecycle and GPU resource ownership for viewports and compositors.
- **Game plan:** fixed simulation tick, input snapshots, state update and render interpolation.
- **Audio plan:** sample-accurate transport and bounded blocks in AudioWorklet/offline renderer; no React or network work in the callback.

Each plan reports errors, timing, memory and capability fallback through the same host diagnostics interface. Cache keys must include module revision and all semantic settings; nondeterministic nodes declare that fact and are not incorrectly memoized.

### 6. Domain engines and editors

Domain engines consume/produce contracts and can be used independently. The editor must make the entire registered node set extensible: any compatible node can be inserted into a graph at a chosen location, not only in a fixed starter chain. A single action/command registry should power the searchable palette, graph-canvas context menu, node/edge context menus, panel menus and keyboard shortcuts. Context actions are contextual (for example, add a compatible node at this position, insert between selected nodes, group selection, duplicate, delete, connect/disconnect, save/export), permission-checked and keyboard accessible; adding a plugin should make its eligible nodes discoverable without bespoke UI code.

- **Geometry/CAD:** parametric parts, assemblies, constraints, mesh/B-rep export and manufacturing metadata.
- **Imaging:** import, layers, procedural textures, compositing, color management, painting and texture baking.
- **Rendering:** scene assembly, camera, lighting, materials, render graph, offline/frame rendering; WebGL and WebGPU are backends, not public data formats.
- **Game:** scene/ECS, fixed-tick systems, input, physics, animation, UI, save state and packaged game build. The current infinite-world renderer is one game runtime, not the whole game architecture.
- **Audio/DAW:** timeline/transport, instruments, effects, automation, routing, MIDI/events, monitoring and offline bounce. Repository modules fill instrument/effect slots similarly to VSTs, but with explicit contracts and sandboxed backends.
- **Effects:** reusable particle, volume, post-processing, audio and simulation modules; distinguish real-time streams from baked assets.

The shell provides workspaces, inspectors, asset browser, node graph, timeline and compatible viewers. A project need not use every editor or engine.

## Example: a tree generator that remains portable

A separate `flora.trees` repository owns its algorithm, tests, docs and license. It publishes a pinned module with a `Trees` node that accepts a seed, terrain/biome, species preset and density, then outputs instanced geometry/scene data under a documented contract.

Inside labs.hub, connect it to `terrain/1` and then to `world/1` or `scene/1`; change its parameters in the inspector and preview the result. Save the graph with `flora.trees@version + commit` in the lockfile. The same package can be used by another app through the SDK, and a game build can include only the compiled module and assets—not the editor. Upgrading the repository changes nothing in an existing project until the user pins a new revision.

## Cross-domain composition and first-party modules

Modules do not need to come from different repositories to be composable, and a project does not need to be one giant graph. A module can be written specifically for labs.hub, published from its own repository, and consumed by several independent projects. Conversely, a single project can connect geometry, acoustics, image data, game events and sound when their contracts make that connection meaningful.

A guitar example illustrates the boundary:

```text
guitar.body.generator ── instrument.body/1 ──┬── mesh/1 ── viewport / STL exporter
                                              └── acoustic.body/1 ─┐
guitar.string.generator ── string/1 ────────────────────────────────┤
pluck / MIDI event ─────── audio.events/1 ──────────────────────────┤
                                                                    ▼
                                                    string/body model ── audio.buffer/1
```

The body generator and string generator can be independent modules (and independent repositories). A string module may expose geometry for the 3D view plus physical data such as material, diameter, scale length, tension and linear density. A sound module can consume that data with a pluck/MIDI event to synthesize a preview or offline audio. The mesh itself is not a substitute for acoustic parameters; the contract should carry the physical facts the consumer actually needs. The exact guitar-specific contract IDs above are illustrative until they have real providers, consumers and conformance tests.

The same modules can be used in separate projects: one project authors/export the guitar body, another designs strings, and a third links locked versions to produce a playable instrument. Project links are explicit dependency references or exported contract assets, not hidden shared mutable state. A game can then embed the instrument module and route game events to its audio runtime without bundling the graph editor.

First-party modules are first-class packages alongside adapters and adopted upstream code:

1. **Adapter:** translate an external module's API/data into a hub contract; pin the dependency and keep the adapter thin.
2. **Adopted implementation:** vendor or depend on reviewed upstream code only when its license permits; record exact source revision and local changes.
3. **Native implementation:** write the algorithm in a module owned by this project or its own repository. Record it as first-party (`origin: labs.hub` or a project module ID), not as upstream code. Cite inspiration when useful, but do not copy restricted implementation details.

Choose between these approaches by license, quality, performance, maintainability and conformance results—not by a rule that every capability must be imported from somewhere else. A capability can have multiple implementations, and users can pin the one they prefer.

## Current code mapped to target

| Current area | Keep / evolve |
|---|---|
| `src/kernel/types.ts`, `nodes.ts`, `portable.ts`, `project.ts`, `groups.ts` | Current ports and `lab.project/1` have JSON Schemas/codecs; project graphs can compose typed reusable groups, flattened only for execution. Keep these adapters; move canonical schemas/types into a shared SDK later, and externalize large inline base64 blocks to content-addressed assets when an asset store exists. |
| `src/kernel/runtime.ts` | Keep as the v1 pure authoring evaluator; introduce a scheduler interface before adding async/audio/game loops. |
| `src/game/engine.ts` | Keep as one `game` runtime; progressively separate simulation, chunk jobs, render backend and game package/export. |
| `src/ui/*`, `src/store/*` | Keep as the current host/editor; modules register descriptors, not React components imported from repositories. |
| `lab.contract.json` / Sources | Keep for discovery; add a separate install/lock/conformance lifecycle before executing third-party modules. |
| `src/kernel/upstream/*` | Keep pinned, licensed adapters as a transitional integration technique; promote independently useful modules to packages with their own tests and SDK boundary. |

## Migration plan

### Phase A — make the current ABI trustworthy

1. Write JSON schemas and validators for contracts and repository manifests; generate TypeScript types from one source of truth.
2. Add a conformance harness and fixtures for existing mesh, texture, material, world and scene providers.
3. Establish project/module lock metadata, license/provenance records and deterministic asset hashes.
4. Keep current built-ins working through adapters while tests prove parity.

### Phase B — modules and composability

1. Extract a small contracts/SDK package usable both in this repo and in a standalone plugin repo.
2. Define `lab.module.json`, package install/upgrade UI and a lockfile with pinned commit + integrity.
3. Add reusable subgraphs, module-scoped node IDs, explicit interface ports and migration hooks.
4. Run CPU plugin code in Workers; keep current local nodes as trusted built-ins during transition.

### Phase C — multiple execution modes

1. Add worker/WASM job protocol, cancellation, progress, resource budgets and trace IDs.
2. Formalize game fixed-tick state and move expensive chunk/asset work off the main thread.
3. Add image/render graph scheduling and GPU capability/fallback interfaces.
4. Add audio contracts, transport and AudioWorklet/offline execution only after sample/latency tests exist.

### Phase D — distributable creative applications

1. Add project packaging/export: locked modules + required assets + selected runtime.
2. Support standalone web/game builds and offline render/bounce.
3. Add collaboration and remote execution only after local project format and module trust model are stable.

## Guardrails for "absorb everything"

The goal is to **make useful work composable**, not to copy every repository. Absorb a module when it has a clear capability, compatible license, pinned provenance, a narrow contract adapter, and tests proving it works in at least one real downstream graph. Keep unrelated tools linked/discoverable until there is a reason to install them. This keeps the ecosystem broad without turning the hub into an unmaintainable monolith.
