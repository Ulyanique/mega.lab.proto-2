import assert from "node:assert/strict";
import test from "node:test";
import type { Value } from "../types";
import { STRING_LIST_NODES } from "./string-list";

function run(type: string, inputs: Record<string, Value> = {}, params: Record<string, string | number | boolean> = {}) {
  const node = STRING_LIST_NODES.find((candidate) => candidate.type === type);
  assert.ok(node, `${type} is registered`);
  return node.run({ p: params, in: inputs, all: {}, res: 16 }).out;
}

test("string list nodes split, join, edit, sort and query Unicode text safely", () => {
  assert.deepEqual(run("stringList.split", { text: "red|green|blue", delimiter: "|" }), ["red", "green", "blue"]);
  assert.equal(run("stringList.join", { list: ["one", "two"], delimiter: " / " }), "one / two");
  assert.equal(run("stringList.length", { list: ["a", "β"] }), 2);
  assert.equal(run("stringList.get", { list: ["🌍", "text"], index: 0 }), "🌍");
  assert.deepEqual(run("stringList.append", { list: ["a"], value: "b" }), ["a", "b"]);
  assert.deepEqual(run("stringList.concat", { a: ["a"], b: ["b"] }), ["a", "b"]);
  assert.deepEqual(run("stringList.slice", { list: ["a", "b", "c"], start: 1, end: 3 }), ["b", "c"]);
  assert.deepEqual(run("stringList.unique", { list: ["b", "a", "b"] }), ["b", "a"]);
  assert.deepEqual(run("stringList.sort", { list: ["z", "a", "m"] }), ["a", "m", "z"]);
  assert.equal(run("stringList.contains", { list: ["a", "b"], value: "b" }), true);
});

test("string list nodes reject empty delimiters, invalid indexes and oversized joined text", () => {
  assert.throws(() => run("stringList.split", { text: "abc", delimiter: "" }), /delimiter must not be empty/);
  assert.throws(() => run("stringList.get", { list: ["a"], index: -1 }), /out of range/);
  assert.throws(() => run("stringList.join", { list: ["x", "y"], delimiter: "z".repeat(256 * 1024) }), /exceeds 262144/);
});
