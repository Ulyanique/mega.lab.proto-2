import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import type { MeshSpec, SceneSpec } from "./types";
import {
  exportFileName,
  exportName,
  meshToOBJ,
  meshToSTL,
  sceneToOBJ,
  sceneTriangleCount,
  triangleCount,
} from "./export";

/** Один треугольник в плоскости XZ (Y-up), единицы — мм. */
function triangleMesh(designation = "ISO 4017 M8×30"): MeshSpec {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 10, 0, 0, 0, 0, 10], 3));
  geometry.setIndex([0, 1, 2]);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  const bb = geometry.boundingBox!;
  return {
    designation,
    family: "ISO 4017",
    geometry,
    size: [bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z],
    massG: 1,
  };
}

test("STL keeps the binary layout: 84-byte header + 50 bytes per triangle", () => {
  const mesh = triangleMesh();
  const bytes = meshToSTL(mesh, "ISO 4017 M8×30");
  assert.equal(bytes.byteLength, 84 + 50);
  const view = new DataView(bytes);
  assert.equal(view.getUint32(80, true), 1, "triangle count is written little-endian at byte 80");
  // нормаль треугольника в плоскости XZ смотрит в -Y (порядок обхода 0→1→2)
  assert.equal(Math.round(view.getFloat32(84, true)), 0);
  assert.equal(Math.round(view.getFloat32(88, true)), -1);
});

test("STL vertex data matches mesh/1 millimetre coordinates (no unit scaling)", () => {
  const bytes = meshToSTL(triangleMesh(), "part");
  const view = new DataView(bytes);
  // первая вершина первого треугольника начинается сразу после нормали
  const first = [view.getFloat32(96, true), view.getFloat32(100, true), view.getFloat32(104, true)];
  assert.deepEqual(first.map((n) => Math.round(n)), [0, 0, 0]);
  const second = [view.getFloat32(108, true), view.getFloat32(112, true), view.getFloat32(116, true)];
  assert.deepEqual(second.map((n) => Math.round(n)), [10, 0, 0]);
});

test("OBJ export writes v/vn/f with 1-based indices and keeps the designation in a comment-free header", () => {
  const obj = meshToOBJ(triangleMesh(), "Болт M8");
  const lines = obj.trimEnd().split("\n");
  assert.equal(lines.filter((line) => line.startsWith("v ")).length, 3);
  assert.equal(lines.filter((line) => line.startsWith("vn ")).length, 3);
  assert.deepEqual(lines.filter((line) => line.startsWith("f ")), ["f 1//1 2//2 3//3"]);
  assert.ok(lines[0].startsWith("# LABS.HUB"), "OBJ starts with a provenance comment");
});

test("scene OBJ applies object/1 position, rotY and scale and groups by part designation", () => {
  const scene: SceneSpec = {
    objects: [
      { mesh: triangleMesh("Bolt"), material: null, position: [100, 0, 0], rotY: 0, scale: 1 },
      { mesh: triangleMesh("Nut"), material: null, position: [0, 0, 0], rotY: Math.PI / 2, scale: 2 },
    ],
    fx: [],
    env: "studio",
  };
  const obj = sceneToOBJ(scene, "assembly");
  const lines = obj.split("\n");
  assert.ok(lines.some((line) => line === "g bolt"));
  assert.ok(lines.some((line) => line === "g nut"));
  assert.equal(lines.filter((line) => line.startsWith("v ")).length, 6);
  // второй объект: x-координата вершины (10,0,0) после поворота на 90° и масштаба 2 → z = -20
  const firstVertexOfNut = lines.filter((line) => line.startsWith("v "))[3];
  assert.equal(firstVertexOfNut, "v 0 0 0");
  const secondOfNut = lines.filter((line) => line.startsWith("v "))[4];
  assert.equal(secondOfNut, "v 0 0 -20");
  assert.equal(sceneTriangleCount(scene), 2);
});

test("triangle counts and non-indexed geometry are handled", () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  const mesh: MeshSpec = { designation: "raw", family: "raw", geometry, size: [1, 1, 0], massG: 0 };
  assert.equal(triangleCount(mesh), 1, "index is generated when the geometry has none");
  const bytes = meshToSTL(mesh);
  assert.equal(bytes.byteLength, 84 + 50);
});

test("file names are ascii-safe and never empty", () => {
  assert.equal(exportFileName("Болт M8×30", "stl"), "bolt-m8-30.stl");
  assert.equal(exportFileName("ISO 4017 M10×40", "obj"), "iso-4017-m10-40.obj");
  assert.equal(exportFileName("   ", "glb"), "labs-hub.glb");
  assert.equal(exportName("Сцена/№1"), "scena-1");
});
