import assert from "node:assert/strict";
import test from "node:test";
import { BoxGeometry } from "three";
import { isMesh, NODES } from "./nodes";
import { booleanGeometry, estimateClosedMeshVolume } from "./mesh-boolean";
import type { MeshSpec } from "./types";

test("closed mesh volume estimate handles indexed box geometry", () => {
  const box = new BoxGeometry(2, 3, 4);
  assert.ok(Math.abs(estimateClosedMeshVolume(box) - 24) < 1e-6);
  box.dispose();
});

test("mesh boolean union returns a distinct bounded geometry without mutating inputs", () => {
  const a = new BoxGeometry(2, 2, 2);
  const b = new BoxGeometry(2, 2, 2);
  b.translate(1, 0, 0);
  const beforeA = a.attributes.position.count;
  const beforeB = b.attributes.position.count;
  const result = booleanGeometry(a, b, "union");
  assert.notEqual(result, a);
  assert.notEqual(result, b);
  assert.ok(result.attributes.position.count > 0);
  result.computeBoundingBox();
  assert.ok(Math.abs(result.boundingBox!.max.x - result.boundingBox!.min.x - 3) < 1e-5);
  assert.equal(a.attributes.position.count, beforeA);
  assert.equal(b.attributes.position.count, beforeB);
  result.dispose();
  a.dispose();
  b.dispose();
});

test("mesh boolean supports subtract and intersect for overlapping closed solids", () => {
  for (const operation of ["subtract", "intersect"] as const) {
    const a = new BoxGeometry(2, 2, 2);
    const b = new BoxGeometry(2, 2, 2);
    b.translate(1, 0, 0);
    const result = booleanGeometry(a, b, operation);
    assert.ok(result.attributes.position.count > 0, `${operation} produces triangles`);
    result.dispose();
    a.dispose();
    b.dispose();
  }
});

test("Boolean graph node exposes the result as a mesh with estimated volume-derived mass", () => {
  const makeMesh = (designation: string, geometry: BoxGeometry): MeshSpec => {
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox!;
    return {
      designation,
      family: "fixture",
      geometry,
      size: [bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y, bounds.max.z - bounds.min.z],
      massG: 8,
    };
  };
  const a = makeMesh("A", new BoxGeometry(2, 2, 2));
  const bGeometry = new BoxGeometry(2, 2, 2);
  bGeometry.translate(1, 0, 0);
  const b = makeMesh("B", bGeometry);
  const node = NODES.find(({ type }) => type === "mesh.boolean");
  assert.ok(node, "boolean node is registered for the graph editor");
  const result = node.run({ p: { operation: "union" }, in: { a, b }, all: {}, res: 32 }).out;
  assert.ok(isMesh(result));
  assert.ok(result.massG > 0);
  result.geometry.dispose();
  a.geometry.dispose();
  b.geometry.dispose();
});

test("mesh boolean rejects an unsupported operation without leaking cloned inputs", () => {
  const a = new BoxGeometry(1, 1, 1);
  const b = new BoxGeometry(1, 1, 1);
  assert.throws(() => booleanGeometry(a, b, "unknown" as never), /unsupported mesh boolean operation/);
  a.dispose();
  b.dispose();
});
