import assert from "node:assert/strict";
import test from "node:test";
import { builtinWorkspaces, leaf, migrateDefaultWorldDock, split } from "./dock";

test("default World workspace migration opens more room for graph and inspector", () => {
  const saved = split("h", 0.62, leaf("game"), split("v", 0.6, leaf("nodes"), leaf("inspector")));
  const current = builtinWorkspaces().find((workspace) => workspace.id === "world")!.dock;
  const migrated = migrateDefaultWorldDock(saved, current);

  assert.equal(migrated.t, "split");
  if (migrated.t !== "split" || migrated.b.t !== "split") throw new Error("expected World split layout");
  assert.equal(migrated.ratio, 0.58);
  assert.equal(migrated.b.ratio, 0.67);
  assert.equal(migrated.a.t, "leaf");
  if (migrated.a.t !== "leaf") throw new Error("expected game panel leaf");
  assert.equal(migrated.a.panel, "game");
});

test("World layout migration preserves customized ratios and panel arrangements", () => {
  const defaults = builtinWorkspaces().find((workspace) => workspace.id === "world")!.dock;
  const customized = split("h", 0.7, leaf("game"), split("v", 0.5, leaf("nodes"), leaf("inspector")));
  assert.equal(migrateDefaultWorldDock(customized, defaults), customized);

  const rearranged = split("h", 0.62, leaf("nodes"), split("v", 0.6, leaf("game"), leaf("inspector")));
  assert.equal(migrateDefaultWorldDock(rearranged, defaults), rearranged);
});
