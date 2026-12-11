import assert from "node:assert/strict";
import test from "node:test";
import { analyze, scoreSource } from "./classify";
import { parseContractManifest } from "./contractManifest";

test("analysis identifies a procedural material repository and its stack", () => {
  const result = analyze({
    name: "mat.lab.proto-1",
    description: "Procedural materials and texture maps",
    language: "TypeScript",
    readme: "WebGPU and Three.js material graph",
  });

  assert.equal(result.kind, "material");
  assert.ok(result.capabilities.includes("material.procedural"));
  assert.ok(result.stack.includes("typescript"));
  assert.ok(result.stack.includes("webgpu"));
});

test("contract parsing filters incomplete providers and distinguishes declared manifests", () => {
  assert.deepEqual(parseContractManifest(null), { status: "none", manifest: null, errors: [] });

  const parsed = parseContractManifest({
    schema: "lab.contract/1",
    id: "parts.lab",
    provides: [
      { capability: "part.iso", contract: "mesh/1", entry: "src/catalog.ts" },
      { capability: "incomplete" },
      null,
    ],
  });
  assert.equal(parsed.status, "partial");
  assert.equal(parsed.manifest?.provides.length, 1);
  assert.equal(parsed.manifest?.provides[0].capability, "part.iso");
  assert.ok(parsed.errors.length > 0);

  const valid = parseContractManifest({
    schema: "lab.contract/1",
    id: "parts.lab",
    provides: [{ capability: "part.iso", contract: "mesh/1", entry: "src/catalog.ts" }],
    consumes: [{ capability: "material.procedural", contract: "material/1" }],
    embed: "https://example.org/demo/",
    bridge: "lab.bridge/1",
  });
  assert.equal(valid.status, "declared");
  assert.equal(valid.errors.length, 0);
});

test("contract parser rejects unsafe entries and non-HTTPS embeds", () => {
  const parsed = parseContractManifest({
    schema: "lab.contract/1",
    id: "bad repo id",
    provides: [
      { capability: "part.iso", contract: "mesh/1", entry: "../../secret.ts" },
      { capability: "part.iso", contract: "mesh/1", entry: "src/parts.ts" },
    ],
    embed: "javascript:alert(1)",
  });
  assert.equal(parsed.status, "partial");
  assert.equal(parsed.manifest?.id, "unknown");
  assert.deepEqual(parsed.manifest?.provides, [{ capability: "part.iso", contract: "mesh/1", entry: "src/parts.ts" }]);
  assert.equal(parsed.manifest?.embed, undefined);
});

test("source score is bounded and exposes its component breakdown", () => {
  const result = scoreSource(
    {
      pushedAt: "2026-12-11T00:00:00Z",
      size: 1_000_000,
      isFork: false,
      description: "Documented project",
      readme: "x".repeat(250),
      contractStatus: "declared",
      stack: ["webgpu", "typescript", "three"],
      stars: 10,
      kind: "material",
    },
    Date.parse("2026-12-11T00:00:00Z"),
  );

  assert.ok(result.score >= 0 && result.score <= 100);
  assert.equal(result.score, 100);
  assert.deepEqual(Object.keys(result.parts), ["fresh", "contract", "depth", "docs", "origin", "modern", "kind", "stars"]);
});
