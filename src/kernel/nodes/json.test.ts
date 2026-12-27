import assert from "node:assert/strict";
import test from "node:test";
import type { Value } from "../types";
import { JSON_NODES } from "./json";

function run(type: string, inputs: Record<string, Value> = {}, params: Record<string, string | number | boolean> = {}) {
  const node = JSON_NODES.find((candidate) => candidate.type === type);
  assert.ok(node, `${type} is registered`);
  return node.run({ p: params, in: inputs, all: {}, res: 16 }).out;
}

test("JSON nodes parse, stringify, construct, inspect and merge bounded data", () => {
  const parsed = run("json.parse", { text: "{\"name\":\"lab\",\"values\":[1,true,null]}" });
  assert.deepEqual(parsed, { name: "lab", values: [1, true, null] });
  assert.equal(run("json.stringify", { value: parsed }), "{\"name\":\"lab\",\"values\":[1,true,null]}");
  assert.deepEqual(run("json.constant", {}, { value: "[1,2]" }), [1, 2]);
  assert.deepEqual(run("json.object", { keyA: "a", valueA: 1, keyB: "b", valueB: false }), { a: 1, b: false });
  assert.deepEqual(run("json.get", { object: { nested: { value: 42 } }, key: "nested" }), { value: 42 });
  assert.deepEqual(run("json.merge", { a: { shared: 1, left: true }, b: { shared: 2, right: null } }), { shared: 2, left: true, right: null });
  assert.deepEqual(run("json.keys", { object: { alpha: 1, beta: 2 } }), ["alpha", "beta"]);
  assert.deepEqual(run("json.array", { a: 1, b: "two", c: null }), [1, "two", null]);
  assert.equal(run("json.select", { condition: false, true: "yes", false: 0 }), 0);
});

test("JSON nodes reject malformed text, unsafe keys and non-object property access", () => {
  assert.throws(() => run("json.parse", { text: "{broken" }), /JSON Parse failed/);
  assert.throws(() => run("json.parse", { text: "{\"__proto__\":{}}" }), /unsafe key/);
  assert.throws(() => run("json.get", { object: [1, 2], key: "0" }), /requires an object/);
  assert.throws(() => run("json.get", { object: { a: 1 }, key: "missing" }), /property not found/);
});
