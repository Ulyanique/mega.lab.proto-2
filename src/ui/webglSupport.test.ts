import assert from "node:assert/strict";
import test from "node:test";
import { supportsThreeShaderPrecision } from "./webglSupport";

function mockContext(precision: (shader: number, kind: number) => number | null) {
  return {
    VERTEX_SHADER: 1,
    FRAGMENT_SHADER: 2,
    HIGH_FLOAT: 3,
    MEDIUM_FLOAT: 4,
    getShaderPrecisionFormat(shader: number, kind: number) {
      const value = precision(shader, kind);
      return value === null ? null : ({ precision: value } as WebGLShaderPrecisionFormat);
    },
  } as unknown as WebGLRenderingContext;
}

test("WebGL guard requires safe shader precision results for Three.js probes", () => {
  assert.equal(supportsThreeShaderPrecision(mockContext(() => 23)), true);
  assert.equal(supportsThreeShaderPrecision(mockContext((shader, kind) => (kind === 3 && shader === 1 ? 0 : 12))), true);
  assert.equal(supportsThreeShaderPrecision(mockContext((shader) => (shader === 1 ? null : 12))), false);
  assert.equal(supportsThreeShaderPrecision(mockContext((_, kind) => (kind === 4 ? null : 23))), false);
  assert.equal(supportsThreeShaderPrecision(mockContext(() => { throw new Error("lost context"); })), false);
});
