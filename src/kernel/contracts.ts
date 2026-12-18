import type { PortType } from "./types";

/** Human readable shape of every contract (mirrors docs/CONTRACTS.md). */
export const CONTRACT_DOCS: Record<PortType, string> = {
  number: "float",
  boolean: "true or false",
  string: "UTF-8 text",
  vector3: "three finite components [x, y, z]",
  numberList: "bounded list of finite numbers (max 2048)",
  stringList: "bounded list of strings (max 2048 items and 256 KiB UTF-8)",
  json: "bounded JSON values, no functions or non-finite numbers",
  table: "bounded rectangular typed columns with scalar cells",
  color: "#rrggbb sRGB",
  tex: "RGBA f32, w×h, tileable, row0 = v0",
  material: "albedo · height · rough maps or flat PBR constants",
  mesh: "triangle soup, mm, Y-up, origin at base · designation · mass",
  object: "mesh + material + transform",
  fx: "particle spec: preset, count, size, life, gravity, colors, volume",
  terrain: "deterministic height(x,z) parameters, infinite domain",
  world: "terrain + palette + relics + weather + atmosphere",
  scene: "objects[] + fx[] + environment",
};
