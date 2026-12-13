import assert from "node:assert/strict";
import test from "node:test";
import type { Value } from "../types";
import { LIST_NODES } from "./list";

function run(type: string, inputs: Record<string, Value> = {}, params: Record<string, string | number | boolean> = {}) {
  const node = LIST_NODES.find((candidate) => candidate.type === type);
  assert.ok(node, `${type} is registered`);
  return node.run({ p: params, in: inputs, all: {}, res: 16 }).out;
}

test("bounded numeric list nodes generate, parse, compose and summarize values", () => {
  assert.deepEqual(run("list.range", { start: 2, step: 0.5, count: 4 }), [2, 2.5, 3, 3.5]);
  assert.deepEqual(run("list.parse", { text: "1, -2.5, 3e2" }), [1, -2.5, 300]);
  assert.deepEqual(run("list.append", { list: [1, 2], value: 3 }), [1, 2, 3]);
  assert.deepEqual(run("list.concat", { a: [1, 2], b: [3] }), [1, 2, 3]);
  assert.deepEqual(run("list.slice", { list: [0, 1, 2, 3], start: 1, end: 3 }), [1, 2]);
  assert.deepEqual(run("list.sort", { list: [5, -1, 2] }), [-1, 2, 5]);
  assert.deepEqual(run("list.unique", { list: [2, 2, 1] }), [2, 1]);
  assert.equal(run("list.length", { list: [1, 2, 3] }), 3);
  assert.equal(run("list.get", { list: [4, 5], index: 1 }), 5);
  assert.equal(run("list.sum", { list: [1, 2, 3] }), 6);
  assert.equal(run("list.average", { list: [1, 2, 3] }), 2);
  assert.equal(run("list.sum", { list: [] }), 0);
});

test("numeric list nodes reject malformed values and enforce bounds", () => {
  assert.throws(() => run("list.range", { count: 2049 }), /count must be an integer/);
  assert.throws(() => run("list.parse", { text: "1,,2" }), /empty values/);
  assert.throws(() => run("list.get", { list: [1], index: 3 }), /out of range/);
  assert.throws(() => run("list.average", { list: [] }), /empty list/);
  assert.throws(() => run("list.length", { list: [Number.NaN] }), /finite numbers/);
});
