# Vendored upstream assets

## `mat.lab.proto-1/materials`

- Upstream: https://github.com/Ulyanique/mat.lab.proto-1
- Pinned revision: `d351d68d93c490b0ea5ca073cecd4c2a43628f3b`
- Scope: upstream `materials/*.json` catalog and `LICENSE` only; no upstream application source was copied.
- License: MIT, copyright Ulyanique (2026). See the copied `LICENSE` in that directory.
- Integration: static assets provide an offline catalog; the existing `procmat/1` adapter interprets compatible material graphs approximately.
- Local modifications: none to the upstream JSON or license.

## `parts.lab.proto-4` catalog and mesh engine

- Upstream: https://github.com/Ulyanique/parts.lab.proto-4
- Pinned revision: `240260ac1cbe803cae8fd6c16ab5e479f1b1a370`
- Scope: JSON parts/tables/materials/lists/categories, plus the upstream `src/engine` evaluator and mesh builder, adapted behind `src/kernel/upstream/parts-lab-4/adapter.ts`.
- License: MIT, copyright Ulyanique (2026). See `src/kernel/upstream/parts-lab-4/LICENSE`.
- Adapter: converts upstream Z-up mm geometry to the hub's Y-up `mesh/1` convention, recentres at the base, and keeps the source engine in its own module boundary.
- Local modifications: source engine files are copied without edits; the catalog wrapper/adapter and import UI are local.
