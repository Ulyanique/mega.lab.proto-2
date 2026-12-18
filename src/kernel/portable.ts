import * as THREE from "three";
import Ajv2020 from "ajv/dist/2020";
import schema from "../../schemas/lab.values.schema.json";
import type { FxSpec, MaterialSpec, MeshSpec, ObjectSpec, PortType, SceneSpec, TerrainSpec, Tex, Value, WorldSpec, JsonValue } from "./types";
import { validateJsonValue } from "./json-value";
import { validateStringList } from "./string-list";
import { validateTable, type TableSpec } from "./table";

export type BinaryFormat = "f32le" | "u32le";
export interface BinaryBlock {
  format: BinaryFormat;
  itemSize: number;
  count: number;
  data: string;
}
export interface PortableTexture {
  w: number;
  h: number;
  colorSpace: "srgb";
  rowOrder: "bottom-up";
  pixels: BinaryBlock;
}
export interface PortableMaterial extends Omit<MaterialSpec, "albedo" | "roughnessTex" | "height"> {
  albedo: PortableEnvelope<"texture/1", PortableTexture> | null;
  roughnessTex: PortableEnvelope<"texture/1", PortableTexture> | null;
  height: PortableEnvelope<"texture/1", PortableTexture> | null;
}
export interface PortableMesh extends Omit<MeshSpec, "geometry"> {
  geometry: {
    position: BinaryBlock;
    index?: BinaryBlock;
    normal?: BinaryBlock;
    uv?: BinaryBlock;
  };
}
export type PortableEnvelope<C extends string, D> = { contract: C; data: D };
export type PortableValue =
  | PortableEnvelope<"scalar/1", number>
  | PortableEnvelope<"boolean/1", boolean>
  | PortableEnvelope<"string/1", string>
  | PortableEnvelope<"vector3/1", [number, number, number]>
  | PortableEnvelope<"number-list/1", number[]>
  | PortableEnvelope<"string-list/1", string[]>
  | PortableEnvelope<"json/1", JsonValue>
  | PortableEnvelope<"table/1", TableSpec>
  | PortableEnvelope<"color/1", string>
  | PortableEnvelope<"texture/1", PortableTexture>
  | PortableEnvelope<"material/1", PortableMaterial>
  | PortableEnvelope<"mesh/1", PortableMesh>
  | PortableEnvelope<"object/1", Record<string, unknown>>
  | PortableEnvelope<"fx/1", FxSpec>
  | PortableEnvelope<"terrain/1", TerrainSpec>
  | PortableEnvelope<"world/1", Record<string, unknown>>
  | PortableEnvelope<"scene/1", Record<string, unknown>>;

const ajv = new Ajv2020({ allErrors: true, strict: true });
const validatePortableValue = ajv.compile<PortableValue>(schema);
const EXPECTED_CONTRACT: Record<PortType, PortableValue["contract"]> = {
  number: "scalar/1",
  boolean: "boolean/1",
  string: "string/1",
  vector3: "vector3/1",
  numberList: "number-list/1",
  stringList: "string-list/1",
  json: "json/1",
  table: "table/1",
  color: "color/1",
  tex: "texture/1",
  material: "material/1",
  mesh: "mesh/1",
  object: "object/1",
  fx: "fx/1",
  terrain: "terrain/1",
  world: "world/1",
  scene: "scene/1",
};

function requireRecord(value: unknown, name: string): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${name} must be an object`);
}

function requireFinite(value: number, name: string): number {
  if (!Number.isFinite(value)) throw new Error(`${name} must be finite`);
  return value;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) binary += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(binary);
}

function base64ToBytes(data: string): Uint8Array {
  let binary: string;
  try {
    binary = atob(data);
  } catch {
    throw new Error("binary block contains invalid base64");
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function floatBlock(values: ArrayLike<number>, itemSize: number): BinaryBlock {
  if (values.length === 0 || values.length % itemSize !== 0) throw new Error("float buffer has invalid length");
  const bytes = new Uint8Array(values.length * 4);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < values.length; i++) view.setFloat32(i * 4, requireFinite(Number(values[i]), `float[${i}]`), true);
  return { format: "f32le", itemSize, count: values.length / itemSize, data: bytesToBase64(bytes) };
}

function attributeBlock(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, itemSize: number): BinaryBlock {
  if (attribute.itemSize !== itemSize) throw new Error(`geometry attribute must have ${itemSize} components`);
  const values = new Float32Array(attribute.count * itemSize);
  for (let vertex = 0; vertex < attribute.count; vertex++) {
    for (let component = 0; component < itemSize; component++) values[vertex * itemSize + component] = attribute.getComponent(vertex, component);
  }
  return floatBlock(values, itemSize);
}

function indexBlock(values: ArrayLike<number>): BinaryBlock {
  if (values.length === 0) throw new Error("index buffer must not be empty");
  const bytes = new Uint8Array(values.length * 4);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < values.length; i++) {
    const index = Number(values[i]);
    if (!Number.isInteger(index) || index < 0 || index > 0xffffffff) throw new Error(`index[${i}] must be an unsigned 32-bit integer`);
    view.setUint32(i * 4, index, true);
  }
  return { format: "u32le", itemSize: 1, count: values.length, data: bytesToBase64(bytes) };
}

function readFloatBlock(block: BinaryBlock, itemSize: number, expectedCount?: number): Float32Array {
  if (block.format !== "f32le" || block.itemSize !== itemSize || (expectedCount !== undefined && block.count !== expectedCount)) {
    throw new Error("float buffer format or dimensions do not match the contract");
  }
  const bytes = base64ToBytes(block.data);
  const length = block.count * block.itemSize;
  if (bytes.byteLength !== length * 4) throw new Error("float buffer byte length does not match its dimensions");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const result = new Float32Array(length);
  for (let i = 0; i < length; i++) result[i] = view.getFloat32(i * 4, true);
  return result;
}

function readIndexBlock(block: BinaryBlock): Uint32Array {
  if (block.format !== "u32le" || block.itemSize !== 1) throw new Error("index buffer format does not match the contract");
  const bytes = base64ToBytes(block.data);
  if (bytes.byteLength !== block.count * 4) throw new Error("index buffer byte length does not match its count");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const result = new Uint32Array(block.count);
  for (let i = 0; i < result.length; i++) result[i] = view.getUint32(i * 4, true);
  return result;
}

function encodeTexture(value: Tex): PortableEnvelope<"texture/1", PortableTexture> {
  if (!Number.isInteger(value.w) || !Number.isInteger(value.h) || value.w < 1 || value.h < 1 || !(value.data instanceof Float32Array)) {
    throw new Error("texture/1 requires positive dimensions and Float32 RGBA pixels");
  }
  if (value.data.length !== value.w * value.h * 4) throw new Error("texture/1 pixel count does not match dimensions");
  return {
    contract: "texture/1",
    data: { w: value.w, h: value.h, colorSpace: "srgb", rowOrder: "bottom-up", pixels: floatBlock(value.data, 4) },
  };
}

function decodeTexture(value: PortableEnvelope<"texture/1", PortableTexture>): Tex {
  const { w, h, pixels } = value.data;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1) throw new Error("texture/1 has invalid dimensions");
  return { w, h, data: readFloatBlock(pixels, 4, w * h) };
}

function encodeMaterial(value: MaterialSpec): PortableEnvelope<"material/1", PortableMaterial> {
  requireRecord(value, "material/1");
  return {
    contract: "material/1",
    data: {
      ...value,
      albedo: value.albedo ? encodeTexture(value.albedo) : null,
      roughnessTex: value.roughnessTex ? encodeTexture(value.roughnessTex) : null,
      height: value.height ? encodeTexture(value.height) : null,
    },
  };
}

function decodeMaterial(value: PortableEnvelope<"material/1", PortableMaterial>): MaterialSpec {
  const data = value.data;
  return {
    ...data,
    albedo: data.albedo ? decodeTexture(data.albedo) : null,
    roughnessTex: data.roughnessTex ? decodeTexture(data.roughnessTex) : null,
    height: data.height ? decodeTexture(data.height) : null,
  };
}

function encodeMesh(value: MeshSpec): PortableEnvelope<"mesh/1", PortableMesh> {
  requireRecord(value, "mesh/1");
  const geometry = value.geometry;
  const position = geometry.getAttribute("position");
  if (!position || position.itemSize !== 3) throw new Error("mesh/1 requires a vec3 position attribute");
  const index = geometry.getIndex();
  const normal = geometry.getAttribute("normal");
  const uv = geometry.getAttribute("uv");
  const portableGeometry: PortableMesh["geometry"] = { position: attributeBlock(position, 3) };
  if (index) {
    const indices = new Uint32Array(index.count);
    for (let i = 0; i < index.count; i++) indices[i] = index.getX(i);
    portableGeometry.index = indexBlock(indices);
  }
  if (normal) portableGeometry.normal = attributeBlock(normal, 3);
  if (uv) portableGeometry.uv = attributeBlock(uv, 2);
  return {
    contract: "mesh/1",
    data: { designation: value.designation, family: value.family, size: value.size, massG: value.massG, geometry: portableGeometry },
  };
}

function decodeMesh(value: PortableEnvelope<"mesh/1", PortableMesh>): MeshSpec {
  const { data } = value;
  const geometry = new THREE.BufferGeometry();
  const positions = readFloatBlock(data.geometry.position, 3);
  if (positions.length % 3 !== 0 || positions.length < 9) throw new Error("mesh/1 needs at least one triangle");
  const vertexCount = positions.length / 3;
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  if (data.geometry.index) {
    const indices = readIndexBlock(data.geometry.index);
    if (indices.length % 3 !== 0 || indices.some((index) => index >= vertexCount)) throw new Error("mesh/1 index buffer references invalid vertices");
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  } else if (vertexCount % 3 !== 0) {
    throw new Error("non-indexed mesh/1 position count must be a multiple of three");
  }
  if (data.geometry.normal) geometry.setAttribute("normal", new THREE.BufferAttribute(readFloatBlock(data.geometry.normal, 3, vertexCount), 3));
  if (data.geometry.uv) geometry.setAttribute("uv", new THREE.BufferAttribute(readFloatBlock(data.geometry.uv, 2, vertexCount), 2));
  if (!data.geometry.normal) geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return { designation: data.designation, family: data.family, geometry, size: [...data.size], massG: data.massG };
}

function expectContract<C extends PortableValue["contract"]>(value: unknown, contract: C): Extract<PortableValue, { contract: C }> {
  if (!validatePortableValue(value)) {
    const detail = (validatePortableValue.errors ?? []).map((error) => `${error.instancePath || "/"} ${error.message ?? "is invalid"}`).join("; ");
    throw new Error(`invalid portable contract value ${JSON.stringify(value)?.slice(0, 180)}: ${detail}`);
  }
  if (value.contract !== contract) throw new Error(`expected ${contract}, received ${value.contract}`);
  return value as Extract<PortableValue, { contract: C }>;
}

export function serializeValue(type: PortType, value: Value): PortableValue {
  let portable: PortableValue;
  switch (type) {
    case "number":
      if (typeof value !== "number") throw new Error("scalar/1 requires a number");
      portable = { contract: "scalar/1", data: requireFinite(value, "scalar/1") };
      break;
    case "boolean":
      if (typeof value !== "boolean") throw new Error("boolean/1 requires a boolean");
      portable = { contract: "boolean/1", data: value };
      break;
    case "string":
      if (typeof value !== "string") throw new Error("string/1 requires text");
      portable = { contract: "string/1", data: value };
      break;
    case "vector3": {
      if (!Array.isArray(value) || value.length !== 3) throw new Error("vector3/1 requires exactly three components");
      const vector = value.map((component, index) => requireFinite(Number(component), `vector3/1[${index}]`)) as [number, number, number];
      portable = { contract: "vector3/1", data: vector };
      break;
    }
    case "json":
      portable = { contract: "json/1", data: validateJsonValue(value) };
      break;
    case "table":
      portable = { contract: "table/1", data: validateTable(value) };
      break;
    case "numberList": {
      if (!Array.isArray(value) || value.length > 2048 || !value.every((item) => typeof item === "number" && Number.isFinite(item))) throw new Error("number-list/1 requires at most 2048 finite numbers");
      portable = { contract: "number-list/1", data: (value as number[]).slice() };
      break;
    }
    case "stringList":
      portable = { contract: "string-list/1", data: validateStringList(value) };
      break;
    case "color":
      if (typeof value !== "string" || !/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(value)) throw new Error("color/1 requires a hex color");
      portable = { contract: "color/1", data: value };
      break;
    case "tex":
      portable = encodeTexture(value as Tex);
      break;
    case "material":
      portable = encodeMaterial(value as MaterialSpec);
      break;
    case "mesh":
      portable = encodeMesh(value as MeshSpec);
      break;
    case "object": {
      const item = value as ObjectSpec;
      portable = {
        contract: "object/1",
        data: {
          mesh: encodeMesh(item.mesh),
          material: item.material ? encodeMaterial(item.material) : null,
          position: item.position.map((v) => requireFinite(v, "object.position")),
          rotY: requireFinite(item.rotY, "object.rotY"),
          scale: requireFinite(item.scale, "object.scale"),
        },
      };
      break;
    }
    case "fx":
      portable = { contract: "fx/1", data: { ...(value as FxSpec) } };
      break;
    case "terrain":
      portable = { contract: "terrain/1", data: { ...(value as TerrainSpec) } };
      break;
    case "world": {
      const item = value as WorldSpec;
      portable = {
        contract: "world/1",
        data: {
          terrain: { contract: "terrain/1", data: { ...item.terrain } },
          palette: {
            grass: item.palette.grass ? encodeMaterial(item.palette.grass) : null,
            rock: item.palette.rock ? encodeMaterial(item.palette.rock) : null,
            sand: item.palette.sand ? encodeMaterial(item.palette.sand) : null,
            snow: item.palette.snow ? encodeMaterial(item.palette.snow) : null,
          },
          relic: item.relic ? { mesh: encodeMesh(item.relic.mesh), material: item.relic.material ? encodeMaterial(item.relic.material) : null } : null,
          weather: item.weather ? { contract: "fx/1", data: { ...item.weather } } : null,
          flame: item.flame ? { contract: "fx/1", data: { ...item.flame } } : null,
          treeDensity: item.treeDensity,
          relicDensity: item.relicDensity,
          relicSize: item.relicSize,
          relicMinDistance: item.relicMinDistance,
          campfireRate: item.campfireRate,
          fog: item.fog,
          timeOfDay: item.timeOfDay,
          dayLength: item.dayLength,
          viewDistance: item.viewDistance,
        },
      };
      break;
    }
    case "scene": {
      const item = value as SceneSpec;
      portable = {
        contract: "scene/1",
        data: {
          objects: item.objects.map((object) => serializeValue("object", object)),
          fx: item.fx.map((effect) => ({ spec: serializeValue("fx", effect.spec), position: effect.position })),
          env: item.env,
        },
      };
      break;
    }
  }
  expectContract(portable, EXPECTED_CONTRACT[type]);
  return portable;
}

export function deserializeValue(type: PortType, raw: unknown): Value {
  const value = expectContract(raw, EXPECTED_CONTRACT[type]);
  switch (type) {
    case "number":
    case "boolean":
    case "string":
    case "vector3":
    case "numberList":
    case "stringList":
    case "color":
      return value.data as number | boolean | string | [number, number, number] | number[] | string[];
    case "json":
      return validateJsonValue(value.data);
    case "table":
      return validateTable(value.data);
    case "tex":
      return decodeTexture(value as Extract<PortableValue, { contract: "texture/1" }>);
    case "material":
      return decodeMaterial(value as Extract<PortableValue, { contract: "material/1" }>);
    case "mesh":
      return decodeMesh(value as Extract<PortableValue, { contract: "mesh/1" }>);
    case "object": {
      const data = value.data as { mesh: PortableValue; material: PortableValue | null; position: [number, number, number]; rotY: number; scale: number };
      return {
        mesh: decodeMesh(expectContract(data.mesh, "mesh/1")),
        material: data.material ? decodeMaterial(expectContract(data.material, "material/1")) : null,
        position: [...data.position],
        rotY: data.rotY,
        scale: data.scale,
      } satisfies ObjectSpec;
    }
    case "fx":
      return { ...(value.data as FxSpec) };
    case "terrain":
      return { ...(value.data as TerrainSpec) };
    case "world": {
      const data = value.data as {
        terrain: PortableValue;
        palette: Record<string, PortableValue | null>;
        relic: { mesh: PortableValue; material: PortableValue | null } | null;
        weather: PortableValue | null;
        flame: PortableValue | null;
        treeDensity: number;
        relicDensity: number;
        relicSize: number;
        relicMinDistance: number;
        campfireRate: number;
        fog: number;
        timeOfDay: number;
        dayLength: number;
        viewDistance: number;
      };
      return {
        terrain: deserializeValue("terrain", data.terrain) as TerrainSpec,
        palette: {
          grass: data.palette.grass ? (deserializeValue("material", data.palette.grass) as MaterialSpec) : null,
          rock: data.palette.rock ? (deserializeValue("material", data.palette.rock) as MaterialSpec) : null,
          sand: data.palette.sand ? (deserializeValue("material", data.palette.sand) as MaterialSpec) : null,
          snow: data.palette.snow ? (deserializeValue("material", data.palette.snow) as MaterialSpec) : null,
        },
        relic: data.relic
          ? {
              mesh: decodeMesh(expectContract(data.relic.mesh, "mesh/1")),
              material: data.relic.material ? decodeMaterial(expectContract(data.relic.material, "material/1")) : null,
            }
          : null,
        weather: data.weather ? (deserializeValue("fx", data.weather) as FxSpec) : null,
        flame: data.flame ? (deserializeValue("fx", data.flame) as FxSpec) : null,
        treeDensity: data.treeDensity,
        relicDensity: data.relicDensity,
        relicSize: data.relicSize,
        relicMinDistance: data.relicMinDistance,
        campfireRate: data.campfireRate,
        fog: data.fog,
        timeOfDay: data.timeOfDay,
        dayLength: data.dayLength,
        viewDistance: data.viewDistance,
      } satisfies WorldSpec;
    }
    case "scene": {
      const data = value.data as { objects: PortableValue[]; fx: { spec: PortableValue; position: [number, number, number] }[]; env: string };
      return {
        objects: data.objects.map((object) => deserializeValue("object", object) as ObjectSpec),
        fx: data.fx.map((effect) => ({ spec: deserializeValue("fx", effect.spec) as FxSpec, position: [...effect.position] })),
        env: data.env,
      } satisfies SceneSpec;
    }
  }
}

export function deserializePortableValue(raw: unknown): Value {
  if (!validatePortableValue(raw)) {
    const detail = (validatePortableValue.errors ?? []).map((error) => `${error.instancePath || "/"} ${error.message ?? "is invalid"}`).join("; ");
    throw new Error(`invalid portable contract value: ${detail}`);
  }
  const port = (Object.entries(EXPECTED_CONTRACT) as [PortType, string][]).find(([, contract]) => contract === raw.contract)?.[0];
  if (!port) throw new Error(`unsupported contract: ${raw.contract}`);
  return deserializeValue(port, raw);
}
