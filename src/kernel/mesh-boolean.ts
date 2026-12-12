import { ADDITION, Brush, Evaluator, INTERSECTION, SUBTRACTION } from "three-bvh-csg";
import type { BufferGeometry } from "three";

export type MeshBooleanOperation = "union" | "subtract" | "intersect";

/** Absolute signed tetrahedron sum; valid for closed triangle meshes. */
export function estimateClosedMeshVolume(geometry: BufferGeometry): number {
  const positions = geometry.getAttribute("position");
  const index = geometry.getIndex();
  let sixVolume = 0;
  const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0];
  const read = (target: number[], vertex: number) => {
    target[0] = positions.getX(vertex);
    target[1] = positions.getY(vertex);
    target[2] = positions.getZ(vertex);
  };
  const triangleCount = index ? index.count / 3 : positions.count / 3;
  for (let triangle = 0; triangle < triangleCount; triangle++) {
    const ia = index ? index.getX(triangle * 3) : triangle * 3;
    const ib = index ? index.getX(triangle * 3 + 1) : triangle * 3 + 1;
    const ic = index ? index.getX(triangle * 3 + 2) : triangle * 3 + 2;
    read(a, ia);
    read(b, ib);
    read(c, ic);
    sixVolume += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return Math.abs(sixVolume) / 6;
}

/** Synchronous solid boolean for closed triangle meshes. Inputs are never mutated or disposed. */
export function booleanGeometry(a: BufferGeometry, b: BufferGeometry, operation: MeshBooleanOperation): BufferGeometry {
  if (operation !== "union" && operation !== "subtract" && operation !== "intersect") {
    throw new Error(`unsupported mesh boolean operation: ${String(operation)}`);
  }
  const left = new Brush(a.clone());
  const right = new Brush(b.clone());
  const evaluator = new Evaluator();
  evaluator.useGroups = false;
  evaluator.attributes = ["position"];
  try {
    left.updateMatrixWorld(true);
    right.updateMatrixWorld(true);
    const operationCode = operation === "union" ? ADDITION : operation === "subtract" ? SUBTRACTION : INTERSECTION;
    const result = evaluator.evaluate(left, right, operationCode);
    const geometry = result.geometry;
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  } catch (error) {
    throw new Error(`mesh ${operation} failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    left.geometry.dispose();
    right.geometry.dispose();
  }
}
