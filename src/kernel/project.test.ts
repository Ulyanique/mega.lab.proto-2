import assert from "node:assert/strict";
import test from "node:test";
import { createProject, entryGraph, migrateProject, validateProject, type GroupDefinition } from "./project";
import type { Graph } from "./types";

const graph: Graph = {
  name: "Main",
  res: 128,
  nodes: [{ id: "n1", type: "number.const", x: 10, y: 20, params: { value: 2 } }],
  edges: [],
};

test("legacy graph saves migrate to a lab.project/1 bundle", () => {
  const project = migrateProject(graph, { id: "legacy-1" });
  assert.equal(project.format, "lab.project");
  assert.equal(project.version, 1);
  assert.equal(project.id, "legacy-1");
  assert.deepEqual(entryGraph(project), graph);
  assert.deepEqual(project.modules, []);
});

test("project bundles preserve graph collections, implementation pins, and presentation metadata", () => {
  const project = createProject(graph, "demo", "Demo");
  project.graphs.push({ id: "audio", graph: { ...graph, name: "Audio" } });
  project.implementations["fx.water"] = "water.spectral@2.1.0#abc1234";
  project.presentation = { theme: "midnight", defaultView: "app" };
  const decoded = validateProject(JSON.parse(JSON.stringify(project)));
  assert.equal(decoded.graphs.length, 2);
  assert.equal(decoded.implementations["fx.water"], "water.spectral@2.1.0#abc1234");
  assert.equal(decoded.presentation?.defaultView, "app");
  assert.equal(entryGraph(decoded).name, "Demo");
});

test("project validation rejects broken entry points, duplicate IDs, and dangling edges", () => {
  const project = createProject(graph, "bad");
  assert.throws(() => validateProject({ ...project, application: { ...project.application, entryGraphId: "missing" } }), /entryGraphId/);
  assert.throws(() => validateProject({ ...project, graphs: [...project.graphs, project.graphs[0]] }), /duplicate graph id/);
  const dangling = { ...project, graphs: [{ ...project.graphs[0], graph: { ...graph, edges: [{ id: "e1", from: "missing", fromPort: "out", to: "n1", toPort: "in" }] } }] };
  assert.throws(() => validateProject(dangling), /references a missing node/);
});

test("project validation rejects recursive or unresolved group references", () => {
  const project = createProject({ ...graph, nodes: [], edges: [] }, "groups");
  const recursive: GroupDefinition = {
    id: "self",
    name: "Recursive",
    inputs: [],
    outputs: [],
    graph: { name: "inside", res: 128, nodes: [{ id: "again", type: "group:self", x: 0, y: 0, params: {} }], edges: [] },
  };
  assert.throws(() => validateProject({ ...project, groups: [recursive] }), /recursive group definition/);
  const unresolved = { ...project, graphs: [{ id: "main", graph: { ...project.graphs[0].graph, nodes: [{ id: "missing", type: "group:absent", x: 0, y: 0, params: {} }] } }] };
  assert.throws(() => validateProject(unresolved), /unknown group definition/);
});
