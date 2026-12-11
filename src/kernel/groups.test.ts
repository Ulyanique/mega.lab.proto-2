import assert from "node:assert/strict";
import test from "node:test";
import { evaluate } from "./runtime";
import { groupNodeType } from "./groups";
import type { Graph } from "./types";
import type { GroupDefinition } from "./project";

const groupGraph: Graph = {
  name: "texture inner",
  res: 8,
  nodes: [{ id: "ramp", type: "tex.const", x: 0, y: 0, params: { color: "#336699" } }],
  edges: [],
};
const textureGroup: GroupDefinition = {
  id: "texture-output",
  name: "Texture output",
  inputs: [],
  outputs: [{ id: "texture", label: "texture", type: "tex", sourceNodeId: "ramp", sourcePort: "out" }],
  graph: groupGraph,
};

test("group nodes execute their nested graph and expose mapped outputs", () => {
  const graph: Graph = {
    name: "outer",
    res: 8,
    nodes: [{ id: "group1", type: groupNodeType(textureGroup.id), x: 0, y: 0, params: {} }],
    edges: [],
  };
  const result = evaluate(graph, [textureGroup]);
  assert.equal(result.err.size, 0);
  const value = result.out.get("group1")?.texture;
  assert.ok(value && typeof value === "object" && "data" in value);
  assert.ok(Math.abs((value as { data: Float32Array }).data[2] - 0.6) < 1e-6);
});

test("group inputs are mapped into nested graph ports and group outputs reconnect to callers", () => {
  const passthrough: GroupDefinition = {
    id: "passthrough",
    name: "Texture passthrough",
    inputs: [{ id: "source", label: "source", type: "tex", targetNodeId: "adjust", targetPort: "in" }],
    outputs: [{ id: "result", label: "result", type: "tex", sourceNodeId: "adjust", sourcePort: "out" }],
    graph: {
      name: "passthrough inner",
      res: 8,
      nodes: [{ id: "adjust", type: "tex.adjust", x: 0, y: 0, params: { brightness: 0, contrast: 1, saturation: 1, tint: "#ffffff" } }],
      edges: [],
    },
  };
  const graph: Graph = {
    name: "caller",
    res: 8,
    nodes: [
      { id: "color", type: "tex.const", x: 0, y: 0, params: { color: "#336699" } },
      { id: "group1", type: groupNodeType(passthrough.id), x: 180, y: 0, params: {} },
      { id: "levels", type: "tex.levels", x: 360, y: 0, params: { inLo: 0, inHi: 1, gamma: 1, outLo: 0, outHi: 1 } },
    ],
    edges: [
      { id: "e1", from: "color", fromPort: "out", to: "group1", toPort: "source" },
      { id: "e2", from: "group1", fromPort: "result", to: "levels", toPort: "in" },
    ],
  };
  const result = evaluate(graph, [passthrough]);
  assert.equal(result.err.size, 0);
  assert.ok(result.out.get("group1")?.result);
  assert.ok(result.out.get("levels")?.out);
});

test("group interface mappings resolve through nested group instances", () => {
  const inner: GroupDefinition = {
    id: "inner-pass",
    name: "Inner pass",
    inputs: [{ id: "in", label: "in", type: "tex", targetNodeId: "adjust", targetPort: "in" }],
    outputs: [{ id: "out", label: "out", type: "tex", sourceNodeId: "adjust", sourcePort: "out" }],
    graph: { name: "inner", res: 16, nodes: [{ id: "adjust", type: "tex.adjust", x: 0, y: 0, params: { brightness: 0, contrast: 1, saturation: 1, tint: "#ffffff" } }], edges: [] },
  };
  const outer: GroupDefinition = {
    id: "outer-pass",
    name: "Outer pass",
    inputs: [{ id: "input", label: "input", type: "tex", targetNodeId: "nested", targetPort: "in" }],
    outputs: [{ id: "output", label: "output", type: "tex", sourceNodeId: "nested", sourcePort: "out" }],
    graph: { name: "outer", res: 16, nodes: [{ id: "nested", type: groupNodeType(inner.id), x: 0, y: 0, params: {} }], edges: [] },
  };
  const graph: Graph = {
    name: "top",
    res: 16,
    nodes: [
      { id: "source", type: "tex.const", x: 0, y: 0, params: { color: "#ff0000" } },
      { id: "wrapped", type: groupNodeType(outer.id), x: 200, y: 0, params: {} },
    ],
    edges: [{ id: "edge", from: "source", fromPort: "out", to: "wrapped", toPort: "input" }],
  };
  const result = evaluate(graph, [inner, outer]);
  assert.equal(result.err.size, 0);
  assert.ok(result.out.get("wrapped")?.output);
});
