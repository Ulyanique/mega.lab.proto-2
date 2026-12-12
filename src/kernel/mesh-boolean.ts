import { ADDITION, Brush, Evaluator, INTERSECTION, SUBTRACTION } from "three-bvh-csg";
import type { BufferGeometry } from "three";

export type MeshBooleanOperation = "union" | "subtract" | "intersect";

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
