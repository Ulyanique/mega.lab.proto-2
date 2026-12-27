import type * as THREE from "three";
import type { TableSpec } from "./table";

/**
 * Lab contracts. Every port of every node has one of these types; a connection is
 * legal only if the contract of the producer is compatible with the consumer.
 * External repositories plug in by declaring which contracts they provide/consume
 * (see docs/CONTRACTS.md and `lab.contract.json`).
 */
export type PortType = "number" | "boolean" | "string" | "vector3" | "numberList" | "stringList" | "json" | "table" | "color" | "tex" | "material" | "mesh" | "object" | "fx" | "terrain" | "world" | "scene";
export type Vector3Value = [number, number, number];
export type NumberListValue = number[];
export type StringListValue = string[];
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export interface Tex {
  w: number;
  h: number;
  /** RGBA float32, row 0 = v 0 (bottom in GL uv space). Colors are sRGB-encoded. */
  data: Float32Array;
}

export interface MaterialSpec {
  name: string;
  color: string;
  albedo: Tex | null;
  roughness: number;
  roughnessTex: Tex | null;
  metalness: number;
  height: Tex | null;
  normalStrength: number;
  emissive: string;
  emissiveIntensity: number;
  /** world-space repeats per meter in the game, uv repeats in the viewport */
  tiling: number;
  approx?: boolean;
}

export interface MeshSpec {
  /** e.g. "ISO 4017 M8×30" */
  designation: string;
  family: string;
  /** shared geometry — consumers must not dispose it. Units: mm, axis Y, origin at base centre. */
  geometry: THREE.BufferGeometry;
  size: [number, number, number];
  massG: number;
}

export interface ObjectSpec {
  mesh: MeshSpec;
  material: MaterialSpec | null;
  position: [number, number, number];
  rotY: number;
  scale: number;
}

export interface FxSpec {
  preset: string;
  count: number;
  size: number;
  speed: number;
  spread: number;
  life: number;
  gravity: number;
  turbulence: number;
  colorA: string;
  colorB: string;
  additive: boolean;
  /** >0: particles live in a box of this edge length that wraps around an anchor (snow, rain, dust) */
  volume: number;
  intensity: number;
}

export interface TerrainSpec {
  seed: number;
  amp: number;
  freq: number;
  octaves: number;
  ridged: number;
  warp: number;
  sea: number;
  temperature: number;
  moisture: number;
}

export interface SceneSpec {
  objects: ObjectSpec[];
  fx: { spec: FxSpec; position: [number, number, number] }[];
  env: string;
}

export interface WorldSpec {
  terrain: TerrainSpec;
  palette: { grass: MaterialSpec | null; rock: MaterialSpec | null; sand: MaterialSpec | null; snow: MaterialSpec | null };
  relic: { mesh: MeshSpec; material: MaterialSpec | null } | null;
  weather: FxSpec | null;
  flame: FxSpec | null;
  treeDensity: number;
  relicDensity: number;
  relicSize: number;
  relicMinDistance: number;
  campfireRate: number;
  fog: number;
  timeOfDay: number;
  dayLength: number;
  viewDistance: number;
}

export type Value = number | boolean | string | Vector3Value | NumberListValue | StringListValue | JsonValue | TableSpec | Tex | MaterialSpec | MeshSpec | ObjectSpec | FxSpec | TerrainSpec | WorldSpec | SceneSpec;
export type ParamValue = number | string | boolean;
export type Params = Record<string, ParamValue>;

export interface PortDef {
  id: string;
  label: string;
  type: PortType;
  multi?: boolean;
}

export interface ParamDef {
  id: string;
  label: string;
  kind: "float" | "int" | "enum" | "color" | "bool" | "text";
  def: ParamValue;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
  hidden?: boolean;
  showIf?: (p: Params) => boolean;
}

export interface RunCtx {
  p: Params;
  /** single value per input port (first connection) */
  in: Record<string, Value | undefined>;
  /** all values for multi ports */
  all: Record<string, Value[]>;
  res: number;
}

export interface NodeDef {
  type: string;
  title: string;
  cat: string;
  /** which repository / lineage this node is distilled from */
  origin: string;
  inputs: PortDef[];
  outputs: PortDef[];
  params: ParamDef[];
  run: (c: RunCtx) => Record<string, Value>;
  /** lets a node rewrite its params when one changes (e.g. preset switch) */
  onParam?: (params: Params, key: string, value: ParamValue) => Params;
}

export interface GNode {
  id: string;
  type: string;
  /** Optional pinned implementation identity, distinct from the logical node contract. */
  implementation?: string;
  x: number;
  y: number;
  params: Params;
}

export interface GEdge {
  id: string;
  from: string;
  fromPort: string;
  to: string;
  toPort: string;
}

export interface Graph {
  name: string;
  res: number;
  nodes: GNode[];
  edges: GEdge[];
}

export const PORT_COLOR: Record<PortType, string> = {
  number: "#8a8a92",
  boolean: "#d38b54",
  string: "#8fc0d8",
  vector3: "#71a6da",
  numberList: "#8dbb77",
  stringList: "#79b6a3",
  json: "#c58abe",
  table: "#c9a267",
  color: "#d6a35c",
  tex: "#6fb4a4",
  material: "#b48ad6",
  mesh: "#d9d9de",
  object: "#7a9bd6",
  fx: "#e0793f",
  terrain: "#8fb86a",
  world: "#e6e6ea",
  scene: "#c46a8e",
};

export const CONTRACT_OF: Record<PortType, string> = {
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

export function canConnect(from: PortType, to: PortType): boolean {
  if (from === to) return true;
  if (to === "tex" && (from === "number" || from === "color")) return true;
  if (to === "color" && from === "number") return false;
  if (to === "scene" && from === "object") return true;
  return false;
}
