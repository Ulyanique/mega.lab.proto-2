import assert from "node:assert/strict";
import test from "node:test";
import { useLab } from "./lab";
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
