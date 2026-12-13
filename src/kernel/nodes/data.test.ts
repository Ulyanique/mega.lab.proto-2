import assert from "node:assert/strict";
import test from "node:test";
import type { Value } from "../types";
import { DATA_NODES } from "./data";

function run(type: string, params: Record<string, string | number | boolean> = {}, inputs: Record<string, Value> = {}) {
  const node = DATA_NODES.find((candidate) => candidate.type === type);
  assert.ok(node, `${type} is registered`);
  return node.run({ p: params, in: inputs, all: {}, res: 16 });
}

test("typed Boolean nodes compose values and implement all declared logic", () => {
  assert.equal(run("boolean.constant", { value: true }).out, true);
  assert.equal(run("boolean.not", {}, { value: true }).out, false);
  assert.equal(run("boolean.logic", { operation: "xor" }, { a: true, b: true }).out, false);
  assert.equal(run("boolean.logic", { operation: "nand" }, { a: true, b: true }).out, false);
  assert.equal(run("boolean.select", {}, { condition: true, true: false, false: true }).out, false);
});

test("text nodes operate on literal strings, including Unicode and safe replacement", () => {
  assert.equal(run("string.constant", { value: "héllo 🌍" }).out, "héllo 🌍");
  assert.equal(run("string.concat", { separator: ":" }, { a: "north", b: "star" }).out, "north:star");
  assert.equal(run("string.length", {}, { text: "🌍é" }).out, 2);
  assert.equal(run("string.contains", {}, { text: "vector3", search: "tor" }).out, true);
  assert.equal(run("string.replace", {}, { text: "red-red", search: "red", replacement: "blue" }).out, "blue-blue");
  assert.equal(run("string.slice", {}, { text: "🌍abc", start: 1, end: 3 }).out, "ab");
  assert.throws(() => run("string.replace", {}, { text: "x", search: "", replacement: "y" }), /must not be empty/);
});

test("typed selects preserve boolean, string and vector3 values", () => {
  assert.equal(run("string.select", {}, { condition: false, true: "A", false: "B" }).out, "B");
  assert.deepEqual(run("vector3.select", {}, { condition: true, true: [1, 2, 3], false: [4, 5, 6] }).out, [1, 2, 3]);
});
