import { test } from "node:test";
import assert from "node:assert/strict";
import { contractContentHash, diffContract } from "./contract-diff";

test("contract hash ignores object key order but changes when values change", () => {
  assert.equal(contractContentHash({ id: "x", provides: [{ capability: "mesh", contract: "mesh/1" }] }), contractContentHash({ provides: [{ contract: "mesh/1", capability: "mesh" }], id: "x" }));
  assert.notEqual(contractContentHash({ id: "x" }), contractContentHash({ id: "y" }));
});

test("contract hash is stable when capability declarations are reordered", () => {
  const first = { provides: [{ capability: "mesh", contract: "mesh/1" }, { capability: "image", contract: "image/1" }] };
  const reordered = { provides: [{ capability: "image", contract: "image/1" }, { capability: "mesh", contract: "mesh/1" }] };
  assert.equal(contractContentHash(first), contractContentHash(reordered));
});

test("contract diff counts added, removed, and modified capabilities", () => {
  const before = { provides: [{ capability: "mesh", contract: "mesh/1" }, { capability: "image", contract: "image/1" }] };
  const after = { provides: [{ capability: "mesh", contract: "mesh/2" }, { capability: "audio", contract: "audio/1" }] };
  assert.deepEqual(diffContract(before, after), { added: 1, removed: 1, changed: 1, total: 2 });
});

test("first contract observation has no diff baseline", () => {
  assert.equal(diffContract(null, { provides: [] }), null);
});
