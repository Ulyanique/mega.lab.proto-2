import assert from "node:assert/strict";
import test from "node:test";
import { useLab } from "./lab";
import { evaluate } from "../kernel/runtime";
import { validateProject } from "../kernel/project";
import { leaves } from "./dock";
import type { Graph } from "../kernel/types";

const graph: Graph = { name: "One", res: 128, nodes: [], edges: [] };

test("projects can create, switch, designate, and delete graphs independently", () => {
  useLab.getState().loadGraph(graph, "project-switch-test");
  const mainId = useLab.getState().graphId;
  useLab.getState().createGraph("Second");
  const secondId = useLab.getState().graphId;

  assert.notEqual(secondId, mainId);
  assert.equal(useLab.getState().projectDocument.graphs.length, 2);
  assert.equal(useLab.getState().graph.name, "Second");

  useLab.getState().setEntryGraph(secondId);
  useLab.getState().switchGraph(mainId);
  assert.equal(useLab.getState().graph.name, "One");
  assert.equal(useLab.getState().projectDocument.application.entryGraphId, secondId);

  useLab.getState().deleteGraph(secondId);
  assert.equal(useLab.getState().projectDocument.graphs.length, 1);
  assert.equal(useLab.getState().projectDocument.application.entryGraphId, mainId);
  assert.equal(useLab.getState().graphId, mainId);
});

test("workspaces remember the active graph independently within a project", () => {
  const projectId = useLab.getState().projectId;
  const originalGraphId = useLab.getState().graphId;
  useLab.getState().setWorkspace("world");
  useLab.getState().createGraph("World workspace graph");
  const worldGraphId = useLab.getState().graphId;
  assert.notEqual(worldGraphId, originalGraphId);

  useLab.getState().setWorkspace("lab");
  assert.equal(useLab.getState().graphId, originalGraphId);
  useLab.getState().setWorkspace("world");
  assert.equal(useLab.getState().graphId, worldGraphId);
  assert.equal(useLab.getState().workspaces.find((workspace) => workspace.id === "world")?.graphFocus?.[projectId], worldGraphId);
});

test("selected nodes become reusable group nodes with working input and output contracts", () => {
  const graph: Graph = {
    name: "Group authoring",
    res: 128,
    nodes: [
      { id: "source", type: "tex.const", x: 0, y: 0, params: { color: "#336699" } },
      { id: "adjust", type: "tex.adjust", x: 180, y: 0, params: { brightness: 0, contrast: 1, saturation: 1, tint: "#ffffff" } },
      { id: "sink", type: "tex.levels", x: 360, y: 0, params: { inLo: 0, inHi: 1, gamma: 1, outLo: 0, outHi: 1 } },
    ],
    edges: [
      { id: "in-edge", from: "source", fromPort: "out", to: "adjust", toPort: "in" },
      { id: "out-edge", from: "adjust", fromPort: "out", to: "sink", toPort: "in" },
    ],
  };
  useLab.getState().loadGraph(graph, "group-authoring-test");
  const groupId = useLab.getState().createGroupFromNodes(["adjust"], "Reusable adjust");
  assert.ok(groupId);
  const state = useLab.getState();
  const group = state.projectDocument.groups.find((item) => item.id === groupId)!;
  assert.equal(group.inputs.length, 1);
  assert.equal(group.outputs.length, 1);
  assert.equal(state.graph.nodes.filter((node) => node.type.startsWith("group:")).length, 1);
  assert.equal(state.graph.edges.length, 2);
  assert.doesNotThrow(() => validateProject(state.projectDocument));
  assert.equal(evaluate(state.graph, state.projectDocument.groups).err.size, 0);

  useLab.getState().openGroup(groupId);
  useLab.getState().setParam("adjust", "brightness", 0.15);
  useLab.getState().closeGroup();
  const updated = useLab.getState().projectDocument.groups.find((item) => item.id === groupId)!;
  assert.equal(updated.graph.nodes[0].params.brightness, 0.15);
});

test("panels can float, minimize to the taskbar, restore, and redock", () => {
  const state = useLab.getState();
  const leavesBefore = leaves(state.dock).length;
  const panelLeaf = leaves(state.dock)[0];
  assert.ok(panelLeaf);
  useLab.getState().floatPanel(panelLeaf.id);
  const floating = useLab.getState().floating.at(-1)!;
  assert.equal(floating.panel, panelLeaf.panel);
  useLab.getState().minimizeFloating(floating.id);
  assert.equal(useLab.getState().floating.find((window) => window.id === floating.id)?.minimized, true);
  useLab.getState().focusFloating(floating.id);
  assert.equal(useLab.getState().floating.find((window) => window.id === floating.id)?.minimized, false);
  useLab.getState().dockFloating(floating.id);
  assert.equal(useLab.getState().floating.some((window) => window.id === floating.id), false);
  assert.equal(leaves(useLab.getState().dock).length, leavesBefore);
  for (const leaf of leaves(useLab.getState().dock)) useLab.getState().close(leaf.id);
  assert.equal(useLab.getState().dock.t, "empty");
  useLab.getState().openPanel("nodes");
  assert.equal(leaves(useLab.getState().dock)[0]?.panel, "nodes");
  const nodeLeaf = leaves(useLab.getState().dock)[0];
  useLab.getState().split(nodeLeaf.id, "h", "game");
  const [source, target] = leaves(useLab.getState().dock);
  useLab.getState().dockLeafAt(source.id, target.id, "left");
  assert.equal(leaves(useLab.getState().dock).length, 2);
  const floatingSource = leaves(useLab.getState().dock).find((item) => item.panel === "nodes")!;
  useLab.getState().floatPanel(floatingSource.id);
  const floatingWindow = useLab.getState().floating.at(-1)!;
  const dockTarget = leaves(useLab.getState().dock)[0];
  useLab.getState().dockFloatingAt(floatingWindow.id, dockTarget.id, "top");
  assert.equal(useLab.getState().floating.some((item) => item.id === floatingWindow.id), false);
  assert.equal(leaves(useLab.getState().dock).length, 2);
  const [tabSource, tabTarget] = leaves(useLab.getState().dock);
  useLab.getState().dockLeafAsTab(tabSource.id, tabTarget.id);
  let dock = useLab.getState().dock;
  assert.equal(dock.t, "tabs");
  if (dock.t !== "tabs") throw new Error("expected a tab group");
  assert.equal(dock.items.length, 2);
  useLab.getState().activateTab(dock.id, 0);
  dock = useLab.getState().dock;
  assert.equal(dock.t, "tabs");
  if (dock.t !== "tabs") throw new Error("expected active tab group");
  assert.equal(dock.active, 0);
  const tabPanel = leaves(dock).find((item) => item.panel === "nodes")!;
  useLab.getState().floatPanel(tabPanel.id);
  const tabWindow = useLab.getState().floating.at(-1)!;
  const remainingTab = leaves(useLab.getState().dock)[0];
  useLab.getState().dockFloatingAsTab(tabWindow.id, remainingTab.id);
  assert.equal(useLab.getState().floating.some((item) => item.id === tabWindow.id), false);
  assert.equal(useLab.getState().dock.t, "tabs");
});
