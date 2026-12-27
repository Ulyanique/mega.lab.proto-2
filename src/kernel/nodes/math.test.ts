import assert from "node:assert/strict";
import test from "node:test";
import { MATH_NODES } from "./math";

function run(type: string, params: Record<string, string | number | boolean>, inputs: Record<string, number>) {
  const node = MATH_NODES.find((candidate) => candidate.type === type);
  assert.ok(node, `${type} is registered`);
  return node.run({ p: params, in: inputs, all: {}, res: 16 }).out;
}

test("arithmetic node covers core binary operations and rejects invalid numeric results", () => {
  assert.equal(run("math.arithmetic", { operation: "power" }, { a: 3, b: 2 }), 9);
  assert.equal(run("math.arithmetic", { operation: "modulo" }, { a: -5, b: 2 }), -1);
  assert.throws(() => run("math.arithmetic", { operation: "divide" }, { a: 1, b: 0 }), /divide by zero/);
  assert.throws(() => run("math.arithmetic", { operation: "power" }, { a: -1, b: 0.5 }), /non-finite/);
});

test("unary math, comparison and range operations handle edge conditions", () => {
  assert.equal(run("math.unary", { operation: "fract" }, { value: -1.25 }), 0.75);
  assert.equal(run("math.compare", { operation: "greater or equal" }, { a: 4, b: 4 }), true);
  assert.equal(run("math.remap", {}, { value: 5, inMin: 0, inMax: 10, outMin: -1, outMax: 1 }), 0);
  assert.equal(run("math.clamp", {}, { value: 5, min: 0, max: 1 }), 1);
  assert.equal(run("math.lerp", {}, { a: 2, b: 8, t: 0.25 }), 3.5);
  assert.throws(() => run("math.remap", {}, { value: 1, inMin: 1, inMax: 1, outMin: 0, outMax: 1 }), /bounds must differ/);
});
