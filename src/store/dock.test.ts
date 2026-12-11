import assert from "node:assert/strict";
import test from "node:test";
import { builtinWorkspaces, insertLeafAtEdge, leaf, migrateDefaultWorldDock, normalizeWorkspaceLayout, normalizeWorkspaceGraphFocus, removeLeaf, setActiveTab, split, splitLeaf, tabLeafIntoTarget, workspaceDocument } from "./dock";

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

test("empty docks can be refilled after closing or floating the final panel", () => {
  const only = leaf("nodes");
  const empty = removeLeaf(only, only.id);
  assert.equal(empty.t, "empty");
  const restored = splitLeaf(empty, empty.id, "h", "game");
  assert.equal(restored.t, "leaf");
  if (restored.t !== "leaf") throw new Error("expected a panel leaf");
  assert.equal(restored.panel, "game");
});

test("workspace layout reads legacy docks and validates persisted floating windows", () => {
  const dock = leaf("nodes");
  const legacy = normalizeWorkspaceLayout(dock, leaf("game"));
  assert.equal(legacy.dock, dock);
  assert.deepEqual(legacy.floating, []);
  const saved = workspaceDocument({
    dock,
    taskbarSide: "left",
    floating: [{ id: "win-1", panel: "game", x: 20, y: 30, width: 500, height: 300, z: 3, minimized: true, maximized: false }],
  }, { "project-1": "graph-2" });
  const restored = normalizeWorkspaceLayout(saved, leaf("image"));
  assert.deepEqual(normalizeWorkspaceGraphFocus(saved), { "project-1": "graph-2" });
  assert.equal(restored.taskbarSide, "left");
  assert.equal(restored.floating.length, 1);
  assert.equal(restored.floating[0].minimized, true);
  const corrupt = { ...saved, floating: [{ id: "bad", panel: "unknown", x: NaN, y: 0, width: 10, height: 10, z: 0 }] };
  assert.equal(normalizeWorkspaceLayout(corrupt, dock).floating.length, 0);
});

test("panels insert at the requested edge while preserving target identity", () => {
  const target = leaf("inspector");
  const left = insertLeafAtEdge(target, target.id, "nodes", "source", "left");
  assert.equal(left.t, "split");
  if (left.t !== "split" || left.a.t !== "leaf" || left.b.t !== "leaf") throw new Error("expected two side-by-side leaves");
  assert.equal(left.dir, "h");
  assert.equal(left.a.id, "source");
  assert.equal(left.a.panel, "nodes");
  assert.equal(left.b.id, target.id);

  const below = insertLeafAtEdge(target, target.id, "game", "new-panel", "bottom");
  assert.equal(below.t, "split");
  if (below.t !== "split" || below.a.t !== "leaf" || below.b.t !== "leaf") throw new Error("expected two stacked leaves");
  assert.equal(below.dir, "v");
  assert.equal(below.b.panel, "game");
});

test("center drops form persistent tab groups and removing tabs selects a valid neighbor", () => {
  const target = leaf("inspector");
  const group = tabLeafIntoTarget(target, target.id, "nodes", "source");
  assert.equal(group.t, "tabs");
  if (group.t !== "tabs") throw new Error("expected a tab group");
  assert.equal(group.active, 1);
  assert.deepEqual(group.items.map((item) => item.t === "leaf" ? item.panel : "group"), ["inspector", "nodes"]);
  const switched = setActiveTab(group, group.id, 0);
  assert.equal(switched.t, "tabs");
  if (switched.t !== "tabs") throw new Error("expected the tab group to remain");
  assert.equal(switched.active, 0);
  const removedActive = removeLeaf(switched, target.id);
  assert.equal(removedActive.t, "leaf");
  if (removedActive.t !== "leaf") throw new Error("one remaining tab should unwrap");
  assert.equal(removedActive.panel, "nodes");
  const restored = normalizeWorkspaceLayout(workspaceDocument({ dock: group, floating: [], taskbarSide: "bottom" }), target);
  assert.deepEqual(restored.dock, group);
});
