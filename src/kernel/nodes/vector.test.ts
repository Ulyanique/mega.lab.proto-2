import assert from "node:assert/strict";
import test from "node:test";
import type { Value } from "../types";
import { VECTOR_NODES } from "./vector";

function run(type: string, inputs: Record<string, number | number[]>) {
  const node = VECTOR_NODES.find((candidate) => candidate.type === type);
  assert.ok(node, `${type} is registered`);
  return node.run({ p: {}, in: inputs as Record<string, Value>, all: {}, res: 16 });
}

test("vector3 constructors, component splits and arithmetic compose through typed ports", () => {
  const vector = run("vector3.make", { x: 1, y: 2, z: 3 }).out;
  assert.deepEqual(vector, [1, 2, 3]);
  assert.deepEqual(run("vector3.split", { vector: vector as number[] }), { x: 1, y: 2, z: 3 });
  assert.deepEqual(run("vector3.add", { a: [1, 2, 3], b: [4, 5, 6] }).out, [5, 7, 9]);
  assert.deepEqual(run("vector3.cross", { a: [1, 0, 0], b: [0, 1, 0] }).out, [0, 0, 1]);
  assert.equal(run("vector3.dot", { a: [1, 2, 3], b: [4, 5, 6] }).out, 32);
  assert.deepEqual(run("vector3.scale", { vector: [1, -2, 3], factor: 2 }).out, [2, -4, 6]);
});

test("vector3 normalization and input validation reject invalid math", () => {
  assert.deepEqual(run("vector3.normalize", { vector: [0, 3, 4] }).out, [0, 0.6, 0.8]);
  assert.equal(run("vector3.length", { vector: [2, 3, 6] }).out, 7);
  assert.throws(() => run("vector3.normalize", { vector: [0, 0, 0] }), /zero vector/);
  assert.throws(() => run("vector3.add", { a: [1, 2], b: [1, 2, 3] }), /exactly three finite numbers/);
});
