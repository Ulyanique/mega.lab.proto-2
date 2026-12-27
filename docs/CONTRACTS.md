# Contracts

`labs.hub` connects experiments written on different stacks through **small, versioned contracts**.
A connection (a wire in the graph, a bridge between an iframe and the lab, a vendored module) is legal only
when the producer's contract fits the consumer's.

| id | value | notes |
|----|-------|-------|
| `scalar/1` | `number` | |
| `boolean/1` | `boolean` | |
| `string/1` | UTF-8 `string` | |
| `vector3/1` | finite `[x, y, z]` tuple | |
| `number-list/1` | array of up to 2048 finite numbers | bounded for predictable portable payloads |
| `string-list/1` | array of up to 2048 strings | bounded by 256 KiB UTF-8 text |
| `json/1` | JSON primitives, arrays and records | max depth 32, 2048 entries, 256 KiB; rejects cycles, prototypes and unsafe keys |
| `table/1` | rectangular typed columns (`string`, `number`, `boolean`) | max 128 columns, 10,000 rows and 1 MiB of cells |
| `color/1` | `"#rrggbb"` | sRGB |
| `texture/1` | `{ w, h, data: Float32Array RGBA }` | tileable, row 0 = v 0, colours sRGB-encoded; scalar and colour are auto-promoted to textures |
| `material/1` | `{ albedo?, height?, roughnessTex?, color, roughness, metalness, normalStrength, emissive…, tiling }` | maps are `texture/1`; normal map is derived from height |
| `mesh/1` | `{ designation, family, geometry, size[mm], massG }` | triangles, **mm**, **Y-up**, origin at the centre of the base |
| `object/1` | `{ mesh, material?, position, rotY, scale }` | |
| `fx/1` | `{ preset, count, size, speed, spread, life, gravity, turbulence, colorA, colorB, additive, volume, intensity }` | `volume > 0` = particles wrap in a box around the viewer (snow, rain, dust) |
| `terrain/1` | `{ seed, amp, freq, octaves, ridged, warp, sea, temperature, moisture }` | a **pure function** `height(x,z)`; same seed ⇒ same world, infinite domain |
| `world/1` | terrain + palette(grass, rock, sand, snow) + relic mesh/material + weather/campfire fx + atmosphere | consumed by the game |
| `scene/1` | `{ objects[], fx[], env }` | consumed by the 3D preview |

## Portable values

`schemas/lab.values.schema.json` defines a tagged JSON envelope for every current port type. `src/kernel/portable.ts` implements `serializeValue` / `deserializeValue`, including nested values in `material/1`, `object/1`, `world/1` and `scene/1`. Texture pixels and mesh attributes are encoded as base64 little-endian binary blocks (`f32le` / `u32le`); Three.js `BufferGeometry` is reconstructed only at the runtime boundary. The current v1 codec embeds those blocks in JSON for portability; a content-addressed asset store can externalize the same blocks later without changing graph semantics.

The codec validates the envelope and checks binary byte counts, attribute dimensions, triangle indices and finite scalar values. Round-trip tests cover all eighteen current graph port types, including typed boolean, string, vector3, bounded numeric/string lists, JSON values and typed tables. It is a value-transfer format, not a project/plugin installer or permission to execute code.

## Project documents

`schemas/lab.project.schema.json` and `src/kernel/project.ts` define the first `lab.project/1` application-document format. It wraps graphs and reserves versioned fields for application entry/template, group definitions, module revision pins, per-capability implementation choices, asset references, settings and optional presentation metadata. `migrateProject` accepts legacy graph-only saves and imports as a one-graph project; project JSON export/import uses the envelope. Validation checks graph references and duplicate IDs as well as the JSON Schema.

The editor can create, rename, switch, delete and mark the application entry among a project's graphs; the active editing graph is remembered per project. Reusable groups can be created from selected nodes, expose inferred typed boundary ports, be edited as nested graphs, and execute through the group flattener. Custom interface editing, ungroup, group removal/management, external module installation/resolution, asset packaging and project-specific views remain roadmap work.

Planned: `audio/1`, `film/1`, `image/1`, `graph/1`, `terrain/2` (spherical), `lab.bridge/1` (see ROADMAP).

## Joining the lab: `lab.contract.json`

Put this file in the root of a repository (any language / stack). Its normative JSON Schema is `schemas/lab.contract.schema.json`; run `npm run contracts:check` to validate this repository's declaration. The sync reads it from
`raw.githubusercontent.com/<owner>/<repo>/<branch>/lab.contract.json`, validates and sanitizes it, shows it in **Sources**
and rewards declared contracts in the score.

```json
{
  "schema": "lab.contract/1",
  "id": "parts.lab",
  "provides": [
    { "capability": "part.iso", "contract": "mesh/1", "entry": "src/catalog/index.ts" }
  ],
  "consumes": [
    { "capability": "material.procedural", "contract": "material/1" }
  ],
  "embed": "https://ulyanique.github.io/parts.lab.proto-4/",
  "bridge": "lab.bridge/1"
}
```

This manifest is a **discovery declaration**, not permission to execute repository code. The current Sources flow reads metadata and embeds a demo in an iframe; it does not install arbitrary remote modules. The target installable package manifest, lockfile, sandbox, and conformance lifecycle are specified in [`ARCHITECTURE.md`](./ARCHITECTURE.md). Projects must pin a reviewed revision before running plugin code.

Capability ids in use: `part.iso`, `material.procedural`, `texture.scan`, `fx.particles`, `fx.fire`, `fx.water`,
`terrain.planet`, `world.procedural`, `render.gi`, `image.paint`, `model.procedural`, `audio.synth`,
`film.cinematic`, `tool.editor`, `knowledge.graph`, `game.runtime`.

## Choosing "the best"

Every capability slot lists all repositories that provide it. The **champion** is the highest score unless a
human pinned another one:

```
score = freshness(25, e^(-days/45)) + declared contract(25) + depth(15, log size) + docs(10)
      + originality(14, not a fork) + modern stack(9) + kind bonus(4) + stars(4)
```

The score is intentionally transparent (see the expanded row in *Sources*) and is meant to be replaced by
conformance-test results (ROADMAP §2).

## Output formats (not contracts)

Contracts describe values **between** modules; files are a separate, one-way exit. `mesh/1` and
`scene/1` can be saved as:

| format | source | units | notes |
|---|---|---|---|
| STL (binary) | `mesh/1`, `scene/1` | millimetres | 84-byte header + 50 bytes/triangle, normals per face; 3D printing and CAD |
| OBJ | `mesh/1`, `scene/1` | millimetres | `v`/`vn`/`f`, groups per object, `object/1` position/rotY/scale applied |
| glTF (GLB) | rendered three.js scene | metres | planned wiring in the 3D panel; `exportGLTF` exists in `src/lib/export-actions.ts` |

Conversion lives in the pure module `src/kernel/export.ts` (no DOM, no three.js) and is covered by
`src/kernel/export.test.ts`; the browser download path is exercised by `npm run test:visual` and
`npm run drill:export`. This is the deliberate exchange with `mega.lab.proto-1`; see
`docs/EXCHANGE-mega-lab-proto-1.md`.

## Adding a node to the kernel

1. Add a `NodeDef` to `src/kernel/nodes.ts` (ports typed by contract, params, `run`).
2. `origin` names the repo lineage it is distilled from — shown in the UI.
3. Done: it appears in the node menu, library, palette and is evaluated with signature-based caching.
