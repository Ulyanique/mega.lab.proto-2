import assert from "node:assert/strict";
import * as THREE from "three";
import test from "node:test";
import type { FxSpec, MaterialSpec, MeshSpec, ObjectSpec, PortType, SceneSpec, TerrainSpec, Tex, Value, WorldSpec } from "./types";
import { deserializePortableValue, deserializeValue, serializeValue } from "./portable";

const tex: Tex = { w: 2, h: 1, data: new Float32Array([1, 0.5, 0.25, 1, 0.1, 0.2, 0.3, 1]) };
const material: MaterialSpec = {
  name: "test brass",
  color: "#d6a44a",
  albedo: tex,
  roughness: 0.35,
  roughnessTex: null,
  metalness: 0.8,
  height: null,
  normalStrength: 0.6,
  emissive: "#000000",
  emissiveIntensity: 0,
  tiling: 1,
};
const geometry = new THREE.BufferGeometry();
geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
geometry.setIndex([0, 1, 2]);
geometry.computeVertexNormals();
const mesh: MeshSpec = { designation: "test triangle", family: "fixture", geometry, size: [1, 1, 0], massG: 1 };
const object: ObjectSpec = { mesh, material, position: [2, 3, 4], rotY: 0.5, scale: 2 };
const fx: FxSpec = {
  preset: "test",
  count: 8,
  size: 0.1,
  speed: 1,
  spread: 2,
  life: 3,
  gravity: -1,
  turbulence: 0.2,
  colorA: "#ffffff",
  colorB: "#000000",
  additive: true,
  volume: 0,
  intensity: 1,
};
const terrain: TerrainSpec = { seed: 17, amp: 40, freq: 0.01, octaves: 4, ridged: 0.2, warp: 0.4, sea: 0, temperature: 0.5, moisture: 0.6 };
const world: WorldSpec = {
  terrain,
  palette: { grass: material, rock: null, sand: material, snow: null },
  relic: { mesh, material },
  weather: fx,
  flame: null,
  treeDensity: 1,
  relicDensity: 0.3,
  relicSize: 1.2,
  relicMinDistance: 14,
  campfireRate: 0.1,
  fog: 0.5,
  timeOfDay: 10,
  dayLength: 240,
  viewDistance: 5,
};
const scene: SceneSpec = { objects: [object], fx: [{ spec: fx, position: [0, 1, 2] }], env: "studio" };

const fixtures: [PortType, unknown, string][] = [
  ["number", 12.5, "scalar/1"],
  ["boolean", true, "boolean/1"],
  ["string", "hello · world", "string/1"],
  ["vector3", [1.25, -2, 3] as [number, number, number], "vector3/1"],
  ["numberList", [1, -2.5, 3], "number-list/1"],
  ["stringList", ["alpha", "βeta"], "string-list/1"],
  ["table", { rowCount: 2, columns: [{ name: "id", type: "number", values: [1, 2] }, { name: "name", type: "string", values: ["A", "B"] }] }, "table/1"],
  ["json", { hello: "world", nested: [true, null, 4] }, "json/1"],
  ["color", "#aabbcc", "color/1"],
  ["tex", tex, "texture/1"],
  ["material", material, "material/1"],
  ["mesh", mesh, "mesh/1"],
  ["object", object, "object/1"],
  ["fx", fx, "fx/1"],
  ["terrain", terrain, "terrain/1"],
  ["world", world, "world/1"],
  ["scene", scene, "scene/1"],
];

test("every current graph port type serializes to JSON and round-trips", () => {
  for (const [port, input, expectedContract] of fixtures) {
    const portable = JSON.parse(JSON.stringify(serializeValue(port, input as Value))) as unknown;
    assert.equal((portable as { contract: string }).contract, expectedContract, `${port} contract envelope`);
    const output = deserializeValue(port, portable);
    const anyOutput = output as unknown as Record<string, unknown>;
    if (["number", "boolean", "string", "vector3", "numberList", "stringList", "json", "table", "color"].includes(port)) assert.deepEqual(output, input);
    if (port === "tex") assert.deepEqual(Array.from((output as Tex).data), Array.from(tex.data));
    if (port === "mesh") {
      const decoded = output as MeshSpec;
      assert.deepEqual(Array.from(decoded.geometry.getAttribute("position").array), Array.from(mesh.geometry.getAttribute("position").array));
      assert.deepEqual(Array.from(decoded.geometry.getIndex()!.array), Array.from(mesh.geometry.getIndex()!.array));
    }
    if (port === "material") assert.deepEqual(Array.from((anyOutput.albedo as Tex).data), Array.from(tex.data));
    if (port === "object") assert.deepEqual((output as ObjectSpec).position, object.position);
    if (port === "fx") assert.equal((output as FxSpec).preset, fx.preset);
    if (port === "terrain") assert.equal((output as TerrainSpec).seed, terrain.seed);
    if (port === "world") assert.equal((output as WorldSpec).relicMinDistance, world.relicMinDistance);
    if (port === "scene") assert.equal((output as SceneSpec).objects.length, 1);
  }
});

test("json portable contract rejects unsafe, cyclic, deep and oversized values", () => {
  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  assert.throws(() => serializeValue("json", cycle as Value), /cyclic references/);
  assert.throws(() => serializeValue("json", { constructor: "unsafe" } as Value), /unsafe key/);
  const accessor = Object.defineProperty({}, "value", { enumerable: true, get: () => "not data" });
  assert.throws(() => serializeValue("json", accessor as Value), /accessor properties/);
  let nested: unknown = null;
  for (let depth = 0; depth < 34; depth++) nested = [nested];
  assert.throws(() => serializeValue("json", nested as Value), /maximum depth/);
  assert.throws(() => serializeValue("json", "x".repeat(256 * 1024) as Value), /exceeds 262144 bytes/);
});

test("string-list portable contract enforces item and UTF-8 bounds", () => {
  assert.throws(() => serializeValue("stringList", Array(2049).fill("x")), /at most 2048/);
  assert.throws(() => serializeValue("stringList", ["x".repeat(256 * 1024 + 1)]), /exceeds 262144/);
  assert.deepEqual(deserializeValue("stringList", { contract: "string-list/1", data: ["a", "b"] }), ["a", "b"]);
});

test("number-list portable contract rejects oversized and non-finite collections", () => {
  assert.throws(() => serializeValue("numberList", Array(2049).fill(1)), /at most 2048/);
  assert.throws(() => serializeValue("numberList", [1, Number.POSITIVE_INFINITY]), /finite numbers/);
  assert.deepEqual(deserializeValue("numberList", { contract: "number-list/1", data: [] }), []);
});

test("portable values are self-describing and reject malformed buffers or mismatched contracts", () => {
  const portable = JSON.parse(JSON.stringify(serializeValue("tex", tex))) as { contract: string; data: { pixels: { data: string } } };
  const decoded = deserializePortableValue(portable);
  assert.ok(decoded instanceof Object);
  assert.deepEqual(Array.from((decoded as Tex).data), Array.from(tex.data));

  const malformed = structuredClone(portable);
  malformed.data.pixels.data = "AAAA";
  assert.throws(() => deserializePortableValue(malformed), /byte length/);
  assert.throws(() => deserializeValue("mesh", portable), /expected mesh\/1, received texture\/1/);
  assert.throws(() => serializeValue("number", Number.NaN), /finite/);
});
