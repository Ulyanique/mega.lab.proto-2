type ShaderPrecisionContext = Pick<
  WebGLRenderingContext,
  "VERTEX_SHADER" | "FRAGMENT_SHADER" | "HIGH_FLOAT" | "MEDIUM_FLOAT" | "getShaderPrecisionFormat"
>;

/** Three.js reads `.precision` from both highp and mediump results without null checks. */
export function supportsThreeShaderPrecision(gl: ShaderPrecisionContext): boolean {
  try {
    const vertexHigh = gl.getShaderPrecisionFormat(gl.VERTEX_SHADER, gl.HIGH_FLOAT);
    const fragmentHigh = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
    const vertexMedium = gl.getShaderPrecisionFormat(gl.VERTEX_SHADER, gl.MEDIUM_FLOAT);
    const fragmentMedium = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.MEDIUM_FLOAT);

    if (!vertexHigh || !fragmentHigh || !vertexMedium || !fragmentMedium) return false;
    return (vertexHigh.precision > 0 && fragmentHigh.precision > 0) || (vertexMedium.precision > 0 && fragmentMedium.precision > 0);
  } catch {
    // Context loss or browser-specific WebGL implementations can throw here.
    return false;
  }
}
