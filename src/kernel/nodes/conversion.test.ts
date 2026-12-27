import assert from "node:assert/strict";
import test from "node:test";
import type { Value } from "../types";
import { CONVERSION_NODES } from "./conversion";

function run(type: string, value: Value, params: Record<string, string | number | boolean> = {}) {
  const node = CONVERSION_NODES.find((candidate) => candidate.type === type);
  assert.ok(node, `${type} is registered`);
  return node.run({ p: params, in: { value }, all: {}, res: 16 }).out;
}

test("explicit primitive converters round-trip boolean, numeric, text and vector values", () => {
  assert.equal(run("convert.numberToBoolean", 0), false);
  assert.equal(run("convert.numberToBoolean", -2), true);
  assert.equal(run("convert.booleanToNumber", true), 1);
  assert.equal(run("convert.numberToString", 120, { precision: 3 }), "120");
  assert.equal(run("convert.numberToString", 1.25, { precision: 3 }), "1.25");
  assert.equal(run("convert.stringToNumber", "-1.25e2"), -125);
  assert.equal(run("convert.booleanToString", false), "false");
  assert.equal(run("convert.stringToBoolean", " TRUE "), true);
  assert.deepEqual(run("convert.stringToVector3", "[1, -2.5, 3e2]"), [1, -2.5, 300]);
  assert.equal(run("convert.vector3ToString", [1, -2.5, 300]), "[1,-2.5,300]");
});

test("converters reject ambiguous, malformed or non-finite values rather than guessing", () => {
  assert.throws(() => run("convert.stringToNumber", ""), /non-empty numeric string/);
  assert.throws(() => run("convert.stringToNumber", "12px"), /not finite numeric text/);
  assert.throws(() => run("convert.stringToBoolean", "yes"), /only true or false/);
  assert.throws(() => run("convert.stringToVector3", "1,2"), /three comma-separated/);
});
