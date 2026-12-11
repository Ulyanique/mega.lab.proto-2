import assert from "node:assert/strict";
import test from "node:test";
import { bundledOverview } from "./bundledOverview";

test("bundled registry is usable without persistence or network access", () => {
  const overview = bundledOverview("test-owner");

  assert.equal(overview.owner, "test-owner");
  assert.equal(overview.offline, true);
  assert.ok(overview.sources.length > 0);
  assert.deepEqual(overview.events, []);
  assert.deepEqual(overview.runs, []);
  assert.ok(overview.sources.every((source) => source.status === "watch" && source.score >= 0 && source.score <= 100));
  assert.ok(overview.sources.some((source) => source.capabilities.includes("material.procedural")));
});
