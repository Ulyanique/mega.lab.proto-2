import assert from "node:assert/strict";
import test from "node:test";
import { analyze, parseContract, scoreSource } from "./classify";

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
  assert.deepEqual(parseContract(null), { status: "none", manifest: null });

  const parsed = parseContract({
    schema: "lab.contract/1",
    id: "parts.lab",
    provides: [
      { capability: "part.iso", contract: "mesh/1", entry: "src/catalog.ts" },
      { capability: "incomplete" },
      null,
    ],
  });
  assert.equal(parsed.status, "declared");
  assert.equal(parsed.manifest?.provides.length, 1);
  assert.equal(parsed.manifest?.provides[0].capability, "part.iso");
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
