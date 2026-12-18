import assert from "node:assert/strict";
import test from "node:test";
import type { Value } from "../types";
import { COLOR_NODES } from "./color";

function run(type: string, inputs: Record<string, Value> = {}, params: Record<string, string | number | boolean> = {}) {
  const node = COLOR_NODES.find((candidate) => candidate.type === type);
  assert.ok(node, `${type} is registered`);
  return node.run({ p: params, in: inputs, all: {}, res: 16 });
}

test("color nodes normalize hex, mix in linear light, and transform channels", () => {
  assert.equal(run("color.constant", {}, { value: "#AABBCC" }).out, "#aabbcc");
  assert.equal(run("color.mix", { a: "#000000", b: "#ffffff", factor: 0.5 }).out, "#bcbcbc");
  assert.equal(run("color.invert", { color: "#123456" }).out, "#edcba9");
  assert.equal(run("color.grayscale", { color: "#ff0000" }).out, "#7f7f7f");
  assert.deepEqual(run("color.channels", { color: "#ff8000" }), { r: 1, g: 128 / 255, b: 0 });
  assert.equal(run("color.fromChannels", { r: 1, g: 0.5, b: -1 }).out, "#ff8000");
});

test("color nodes reject malformed colors and non-finite channels", () => {
  assert.throws(() => run("color.invert", { color: "red" }), /#RRGGBB/);
  assert.throws(() => run("color.fromChannels", { r: Number.NaN, g: 0, b: 0 }), /must be finite/);
});
