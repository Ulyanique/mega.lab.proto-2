import * as THREE from "three";
import catalogJson from "@/data/upstream/parts-lab-proto-4.catalog.json";
import { buildCatalog, buildEntry, type Catalog, type PartDef, type Quality } from "./engine/build";
import type { MeshData } from "./engine/mesh";
import type { MeshSpec } from "@/kernel/types";

type CatalogInput = Parameters<typeof buildCatalog>[0];
const sourceCatalog = catalogJson as unknown as CatalogInput;
export const catalog: Catalog = buildCatalog(sourceCatalog);
export const PART_IDS = Object.keys(catalog.parts).filter((id) => !catalog.parts[id].hidden).sort();

const meshCache = new Map<string, MeshSpec>();

function appendMesh(
  data: MeshData,
  matrix: THREE.Matrix4,
  vertices: number[],
  indices: number[],
  offset: number,
  bounds: THREE.Box3,
): number {
  const point = new THREE.Vector3();
  for (let i = 0; i < data.pos.length; i += 3) {
    point.set(data.pos[i], data.pos[i + 1], data.pos[i + 2]).applyMatrix4(matrix);
    // Upstream uses Z-up; lab mesh/1 uses Y-up.
    const x = point.x;
    const y = point.z;
    const z = -point.y;
    vertices.push(x, y, z);
    bounds.expandByPoint(new THREE.Vector3(x, y, z));
  }
  for (const index of data.idx) indices.push(offset + index);
  return offset + data.pos.length / 3;
}

function parseOverrides(raw: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw || "{}");
  } catch {
    throw new Error("Parameter overrides must be valid JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Parameter overrides must be a JSON object");
  }
  return parsed as Record<string, unknown>;
}

/** Adapt parts.lab.proto-4's typed parametric catalog to the lab's mesh/1 contract. */
export function buildCatalogPart(partId: string, rawOverrides = "{}", quality: Quality = "draft"): MeshSpec {
  const def: PartDef | undefined = catalog.parts[partId];
  if (!def || def.hidden) throw new Error(`Unknown catalog part: ${partId}`);
  const overrides = parseOverrides(rawOverrides);
  const key = JSON.stringify([partId, overrides, quality]);
  const cached = meshCache.get(key);
  if (cached) return cached;

  const built = buildEntry(def, catalog, overrides, {}, quality);
  const vertices: number[] = [];
  const indices: number[] = [];
  const bounds = new THREE.Box3();
  let vertexOffset = 0;

  for (const instance of built.instances) {
    for (const body of instance.part.bodies) {
      vertexOffset = appendMesh(body.mesh, instance.matrix, vertices, indices, vertexOffset, bounds);
    }
  }
  if (!indices.length || bounds.isEmpty()) throw new Error(`Catalog part ${partId} produced an empty mesh`);

  const centerX = (bounds.min.x + bounds.max.x) / 2;
  const centerZ = (bounds.min.z + bounds.max.z) / 2;
  const baseY = bounds.min.y;
  for (let i = 0; i < vertices.length; i += 3) {
    vertices[i] -= centerX;
    vertices[i + 1] -= baseY;
    vertices[i + 2] -= centerZ;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  const size = geometry.boundingBox!.getSize(new THREE.Vector3());
  const mesh: MeshSpec = {
    designation: built.resolved.designation || def.name.ru,
    family: def.category,
    geometry,
    size: [size.x, size.y, size.z],
    massG: built.mass,
  };
  if (meshCache.size >= 32) meshCache.clear();
  meshCache.set(key, mesh);
  return mesh;
}

export function defaultCatalogOverrides(partId: string): Record<string, unknown> {
  const def = catalog.parts[partId];
  if (!def) throw new Error(`Unknown catalog part: ${partId}`);
  return { ...buildEntry(def, catalog, {}, {}, "draft").resolved.values };
}
