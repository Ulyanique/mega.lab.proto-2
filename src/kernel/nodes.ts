import { clamp01, fbmTile, hexToRgb, lerp, rnd, smoothstep, voronoi } from "./noise";
import { constTex, fillTex, luma, newTex, normalFromHeight, sampleTex } from "./texture";
import { presetMaterial, MATERIAL_PRESETS } from "./presets";
import { BEARINGS, SIZES, STANDARDS, buildPart } from "./parts";
import { FX_NAMES, FX_PRESETS } from "./fx";
import { DEFAULT_TERRAIN } from "./terrain";
import { booleanGeometry, estimateClosedMeshVolume } from "./mesh-boolean";
import { MATH_NODES } from "./nodes/math";
import { VECTOR_NODES } from "./nodes/vector";
import { DATA_NODES } from "./nodes/data";
import { COLOR_NODES } from "./nodes/color";
import { CONVERSION_NODES } from "./nodes/conversion";
import { LIST_NODES } from "./nodes/list";
import { JSON_NODES } from "./nodes/json";
import { STRING_LIST_NODES } from "./nodes/string-list";
import { TABLE_NODES } from "./nodes/table";
import { procmatToMaterial, type ProcmatDoc } from "./procmat";
import { buildCatalogPart, PART_IDS } from "./upstream/parts-lab-4/adapter";
import type { Quality } from "./upstream/parts-lab-4/engine/build";
import type { FxSpec, MaterialSpec, MeshSpec, NodeDef, ObjectSpec, ParamDef, Params, PortDef, PortType, SceneSpec, TerrainSpec, Tex, Value, WorldSpec } from "./types";

// ---------- helpers ----------
const F = (id: string, label: string, def: number, min: number, max: number, step = 0.01, extra: Partial<ParamDef> = {}): ParamDef => ({ id, label, kind: "float", def, min, max, step, ...extra });
const I = (id: string, label: string, def: number, min: number, max: number, extra: Partial<ParamDef> = {}): ParamDef => ({ id, label, kind: "int", def, min, max, step: 1, ...extra });
const E = (id: string, label: string, options: string[], def?: string, extra: Partial<ParamDef> = {}): ParamDef => ({ id, label, kind: "enum", def: def ?? options[0], options, ...extra });
const C = (id: string, label: string, def: string): ParamDef => ({ id, label, kind: "color", def });
const B = (id: string, label: string, def: boolean): ParamDef => ({ id, label, kind: "bool", def });
const T = (id: string, label: string, def: string): ParamDef => ({ id, label, kind: "text", def });
const port = (id: string, label: string, type: PortType, multi?: boolean): PortDef => ({ id, label, type, multi });

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
export const isTex = (v: unknown): v is Tex => isObj(v) && "data" in v && "w" in v;
export const isMat = (v: unknown): v is MaterialSpec => isObj(v) && "metalness" in v && "roughness" in v;
export const isMesh = (v: unknown): v is MeshSpec => isObj(v) && "geometry" in v;
export const isFx = (v: unknown): v is FxSpec => isObj(v) && "preset" in v && "volume" in v;
export const isObject3 = (v: unknown): v is ObjectSpec => isObj(v) && "mesh" in v && "rotY" in v;
export const isScene = (v: unknown): v is SceneSpec => isObj(v) && "objects" in v;
export const isTerrain = (v: unknown): v is TerrainSpec => isObj(v) && "octaves" in v && "amp" in v;
export const isWorld = (v: unknown): v is WorldSpec => isObj(v) && "terrain" in v && "palette" in v;

const n = (p: Params, k: string) => Number(p[k]);
const s = (p: Params, k: string) => String(p[k]);

/** read texture t at pixel (x,y) of an res×res target into o[0..2] */
function reader(t: Tex | undefined, res: number, fallback: number[]) {
  if (!t) return (_x: number, _y: number, _u: number, _v: number, o: number[]) => void (o[0] = fallback[0], o[1] = fallback[1], o[2] = fallback[2]);
  if (t.w === res && t.h === res) {
    const d = t.data;
    return (x: number, y: number, _u: number, _v: number, o: number[]) => {
      const i = (y * res + x) * 4;
      o[0] = d[i];
      o[1] = d[i + 1];
      o[2] = d[i + 2];
    };
  }
  return (_x: number, _y: number, u: number, v: number, o: number[]) => sampleTex(t, u, v, o);
}

function blendCh(a: number, b: number, mode: number): number {
  switch (mode) {
    case 1:
      return a * b;
    case 2:
      return 1 - (1 - a) * (1 - b);
    case 3:
      return a < 0.5 ? 2 * a * b : 1 - 2 * (1 - a) * (1 - b);
    case 4:
      return a + b;
    case 5:
      return a - b;
    case 6:
      return Math.abs(a - b);
    case 7:
      return Math.min(a, b);
    case 8:
      return Math.max(a, b);
    default:
      return b;
  }
}
const BLEND_MODES = ["mix", "multiply", "screen", "overlay", "add", "subtract", "difference", "darken", "lighten"];

function profile(f: number, soft: number): number {
  const t = Math.abs(f - Math.floor(f) - 0.5) * 2;
  return smoothstep(0.5 - soft * 0.5, 0.5 + soft * 0.5 + 1e-3, t);
}

const defaultMesh = (): MeshSpec => buildPart({ std: "ISO 4017", size: "M10", length: 40 });

// ---------- node registry ----------
export const NODES: NodeDef[] = [
  ...MATH_NODES,
  ...VECTOR_NODES,
  ...DATA_NODES,
  ...COLOR_NODES,
  ...CONVERSION_NODES,
  ...LIST_NODES,
  ...JSON_NODES,
  ...STRING_LIST_NODES,
  ...TABLE_NODES,
  // ===== textures =====
  {
    type: "tex.noise",
    title: "Noise",
    cat: "Texture",
    origin: "mat.lab",
    inputs: [],
    outputs: [port("out", "tex", "tex")],
    params: [
      E("kind", "kind", ["fbm", "ridged", "billow", "cells"]),
      I("scale", "scale", 6, 1, 64),
      F("stretch", "stretch", 1, 0.1, 40, 0.1),
      I("octaves", "octaves", 5, 1, 8, { showIf: (p) => p.kind !== "cells" }),
      F("lacunarity", "lacunarity", 2, 1.5, 3, 0.05, { showIf: (p) => p.kind !== "cells" }),
      F("gain", "gain", 0.5, 0.1, 0.95, 0.01, { showIf: (p) => p.kind !== "cells" }),
      I("seed", "seed", 1, 0, 999),
    ],
    run: ({ p, res }) => {
      const sc = n(p, "scale");
      const sy = Math.max(1, Math.round(sc * n(p, "stretch")));
      const seed = n(p, "seed");
      const mode = ["fbm", "ridged", "billow"].indexOf(s(p, "kind"));
      const cells = p.kind === "cells";
      return {
        out: fillTex(res, (u, v, o, i) => {
          const val = cells ? clamp01(1 - voronoi(u, v, sc, seed).f1 * 1.15) : fbmTile(u, v, sc, sy, seed, n(p, "octaves"), n(p, "lacunarity"), n(p, "gain"), mode);
          o[i] = o[i + 1] = o[i + 2] = val;
        }),
      };
    },
  },
  {
    type: "tex.pattern",
    title: "Pattern",
    cat: "Texture",
    origin: "mat.lab",
    inputs: [port("warp", "warp", "tex")],
    outputs: [port("out", "tex", "tex")],
    params: [
      E("kind", "kind", ["bricks", "checker", "stripes", "rings", "waves", "linear", "radial"]),
      I("freq", "freq", 8, 1, 48),
      F("aspect", "aspect", 1, 0.25, 4, 0.05, { showIf: (p) => p.kind === "bricks" }),
      F("mortar", "mortar", 0.08, 0.01, 0.4, 0.01, { showIf: (p) => p.kind === "bricks" }),
      F("soft", "softness", 0.2, 0, 1, 0.01, { showIf: (p) => p.kind === "stripes" || p.kind === "rings" }),
      F("angle", "angle°", 0, 0, 180, 1),
      F("warpAmt", "warp amount", 0.15, 0, 1, 0.01),
      I("seed", "seed", 1, 0, 999),
    ],
    run: ({ p, in: inp, res }) => {
      const w = isTex(inp.warp) ? inp.warp : undefined;
      const kind = s(p, "kind");
      const freq = Math.round(n(p, "freq"));
      const ang = (n(p, "angle") * Math.PI) / 180;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const wa = n(p, "warpAmt");
      const aspect = n(p, "aspect");
      const mortar = n(p, "mortar");
      const soft = n(p, "soft");
      const seed = n(p, "seed");
      const tmp = [0, 0, 0];
      return {
        out: fillTex(res, (u, v, o, i) => {
          let x = u;
          let y = v;
          if (ang !== 0) {
            x = (u - 0.5) * ca - (v - 0.5) * sa + 0.5;
            y = (u - 0.5) * sa + (v - 0.5) * ca + 0.5;
          }
          if (w) {
            sampleTex(w, u, v, tmp);
            x += (tmp[0] - 0.5) * wa;
            y += (tmp[1] - 0.5) * wa;
          }
          let val = 0;
          switch (kind) {
            case "bricks": {
              const by = y * freq;
              const row = Math.floor(by);
              const fy = by - row;
              const bx = (x * freq * 0.5) / aspect + (row & 1) * 0.5;
              const col = Math.floor(bx);
              const fx = bx - col;
              val = fx < mortar * 0.5 || fy < mortar ? 0 : 0.55 + 0.45 * rnd(col, row, seed);
              break;
            }
            case "checker":
              val = (Math.floor(x * freq) + Math.floor(y * freq)) & 1;
              break;
            case "stripes":
              val = profile(x * freq, soft);
              break;
            case "rings":
              val = profile(Math.hypot(x - 0.5, y - 0.5) * freq, soft);
              break;
            case "waves":
              val = 0.5 + 0.5 * Math.sin((x * freq + 0.5 * Math.sin(y * freq * 3.14159)) * 6.28318);
              break;
            case "linear":
              val = clamp01(x);
              break;
            default:
              val = clamp01(1 - Math.hypot(x - 0.5, y - 0.5) * 2);
          }
          o[i] = o[i + 1] = o[i + 2] = val;
        }),
      };
    },
  },
  {
    type: "tex.const",
    title: "Color",
    cat: "Texture",
    origin: "mat.lab",
    inputs: [],
    outputs: [port("out", "tex", "tex")],
    params: [C("color", "color", "#808080")],
    run: ({ p, res }) => ({ out: constTex(res, s(p, "color")) }),
  },
  {
    type: "tex.ramp",
    title: "Color Ramp",
    cat: "Texture",
    origin: "mat.lab",
    inputs: [port("in", "value", "tex")],
    outputs: [port("out", "tex", "tex")],
    params: [C("c0", "low", "#1d1a16"), C("c1", "mid", "#8a6a45"), C("c2", "high", "#e9dcc3"), F("mid", "mid pos", 0.5, 0.05, 0.95, 0.01)],
    run: ({ p, in: inp, res }) => {
      const t = isTex(inp.in) ? inp.in : constTex(res, "#808080");
      const a = hexToRgb(s(p, "c0"));
      const b = hexToRgb(s(p, "c1"));
      const c = hexToRgb(s(p, "c2"));
      const mid = n(p, "mid");
      const rd = reader(t, res, [0.5, 0.5, 0.5]);
      const px = [0, 0, 0];
      return {
        out: fillTex(res, (u, v, o, i) => {
          rd(Math.min(res - 1, Math.floor(u * res)), Math.min(res - 1, Math.floor(v * res)), u, v, px);
          const x = clamp01((px[0] + px[1] + px[2]) / 3);
          const [p0, p1, tt] = x < mid ? [a, b, x / mid] : [b, c, (x - mid) / (1 - mid)];
          o[i] = lerp(p0[0], p1[0], tt);
          o[i + 1] = lerp(p0[1], p1[1], tt);
          o[i + 2] = lerp(p0[2], p1[2], tt);
        }),
      };
    },
  },
  {
    type: "tex.levels",
    title: "Levels",
    cat: "Texture",
    origin: "mat.lab",
    inputs: [port("in", "in", "tex")],
    outputs: [port("out", "tex", "tex")],
    params: [F("inLo", "in low", 0, 0, 1), F("inHi", "in high", 1, 0, 1), F("gamma", "gamma", 1, 0.2, 4), F("outLo", "out low", 0, 0, 1), F("outHi", "out high", 1, 0, 1)],
    run: ({ p, in: inp, res }) => {
      const t = isTex(inp.in) ? inp.in : constTex(res, "#808080");
      const rd = reader(t, res, [0.5, 0.5, 0.5]);
      const lo = n(p, "inLo");
      const hi = n(p, "inHi");
      const g = n(p, "gamma");
      const oLo = n(p, "outLo");
      const oHi = n(p, "outHi");
      const px = [0, 0, 0];
      const f = (x: number) => lerp(oLo, oHi, Math.pow(clamp01((x - lo) / (hi - lo || 1e-6)), 1 / g));
      return {
        out: fillTex(res, (u, v, o, i) => {
          rd(Math.min(res - 1, Math.floor(u * res)), Math.min(res - 1, Math.floor(v * res)), u, v, px);
          o[i] = f(px[0]);
          o[i + 1] = f(px[1]);
          o[i + 2] = f(px[2]);
        }),
      };
    },
  },
  {
    type: "tex.adjust",
    title: "Adjust",
    cat: "Texture",
    origin: "mat.lab",
    inputs: [port("in", "in", "tex")],
    outputs: [port("out", "tex", "tex")],
    params: [F("brightness", "brightness", 0, -1, 1), F("contrast", "contrast", 1, 0, 3), F("saturation", "saturation", 1, 0, 3), C("tint", "tint", "#ffffff")],
    run: ({ p, in: inp, res }) => {
      const t = isTex(inp.in) ? inp.in : constTex(res, "#808080");
      const rd = reader(t, res, [0.5, 0.5, 0.5]);
      const tint = hexToRgb(s(p, "tint"));
      const br = n(p, "brightness");
      const ct = n(p, "contrast");
      const sat = n(p, "saturation");
      const px = [0, 0, 0];
      return {
        out: fillTex(res, (u, v, o, i) => {
          rd(Math.min(res - 1, Math.floor(u * res)), Math.min(res - 1, Math.floor(v * res)), u, v, px);
          const l = px[0] * 0.3 + px[1] * 0.59 + px[2] * 0.11;
          for (let k = 0; k < 3; k++) {
            let c = lerp(l, px[k], sat);
            c = (c - 0.5) * ct + 0.5 + br;
            o[i + k] = clamp01(c * tint[k]);
          }
        }),
      };
    },
  },
  {
    type: "tex.blend",
    title: "Blend",
    cat: "Texture",
    origin: "mat.lab",
    inputs: [port("a", "a", "tex"), port("b", "b", "tex"), port("mask", "mask", "tex")],
    outputs: [port("out", "tex", "tex")],
    params: [E("mode", "mode", BLEND_MODES), F("fac", "factor", 0.5, 0, 1)],
    run: ({ p, in: inp, res }) => {
      const ra = reader(isTex(inp.a) ? inp.a : undefined, res, [0, 0, 0]);
      const rb = reader(isTex(inp.b) ? inp.b : undefined, res, [1, 1, 1]);
      const rm = reader(isTex(inp.mask) ? inp.mask : undefined, res, [1, 1, 1]);
      const mode = BLEND_MODES.indexOf(s(p, "mode"));
      const fac = n(p, "fac");
      const A = [0, 0, 0];
      const Bv = [0, 0, 0];
      const M = [0, 0, 0];
      return {
        out: fillTex(res, (u, v, o, i) => {
          const x = Math.min(res - 1, Math.floor(u * res));
          const y = Math.min(res - 1, Math.floor(v * res));
          ra(x, y, u, v, A);
          rb(x, y, u, v, Bv);
          rm(x, y, u, v, M);
          const f = clamp01(fac * M[0]);
          for (let k = 0; k < 3; k++) o[i + k] = clamp01(lerp(A[k], blendCh(A[k], Bv[k], mode), f));
        }),
      };
    },
  },
  {
    type: "tex.invert",
    title: "Invert",
    cat: "Texture",
    origin: "mat.lab",
    inputs: [port("in", "in", "tex")],
    outputs: [port("out", "tex", "tex")],
    params: [],
    run: ({ in: inp, res }) => {
      const rd = reader(isTex(inp.in) ? inp.in : undefined, res, [0.5, 0.5, 0.5]);
      const px = [0, 0, 0];
      return {
        out: fillTex(res, (u, v, o, i) => {
          rd(Math.min(res - 1, Math.floor(u * res)), Math.min(res - 1, Math.floor(v * res)), u, v, px);
          o[i] = 1 - px[0];
          o[i + 1] = 1 - px[1];
          o[i + 2] = 1 - px[2];
        }),
      };
    },
  },
  {
    type: "tex.warp",
    title: "Warp",
    cat: "Texture",
    origin: "mat.lab",
    inputs: [port("in", "in", "tex"), port("warp", "warp", "tex")],
    outputs: [port("out", "tex", "tex")],
    params: [F("strength", "strength", 0.08, 0, 0.5, 0.005)],
    run: ({ p, in: inp, res }) => {
      const src = isTex(inp.in) ? inp.in : constTex(res, "#808080");
      const w = isTex(inp.warp) ? inp.warp : undefined;
      const st = n(p, "strength");
      const tmp = [0, 0, 0];
      return {
        out: fillTex(res, (u, v, o, i) => {
          let x = u;
          let y = v;
          if (w) {
            sampleTex(w, u, v, tmp);
            x += (tmp[0] - 0.5) * 2 * st;
            y += (tmp[1] - 0.5) * 2 * st;
          }
          sampleTex(src, x, y, tmp);
          o[i] = tmp[0];
          o[i + 1] = tmp[1];
          o[i + 2] = tmp[2];
        }),
      };
    },
  },
  {
    type: "tex.transform",
    title: "Transform",
    cat: "Texture",
    origin: "mat.lab",
    inputs: [port("in", "in", "tex")],
    outputs: [port("out", "tex", "tex")],
    params: [F("tile", "tile", 2, 0.25, 8, 0.25), F("rotate", "rotate°", 0, 0, 360, 1), F("ox", "offset x", 0, -1, 1), F("oy", "offset y", 0, -1, 1)],
    run: ({ p, in: inp, res }) => {
      const src = isTex(inp.in) ? inp.in : constTex(res, "#808080");
      const t = n(p, "tile");
      const a = (n(p, "rotate") * Math.PI) / 180;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const tmp = [0, 0, 0];
      return {
        out: fillTex(res, (u, v, o, i) => {
          const x = ((u - 0.5) * ca - (v - 0.5) * sa) * t + 0.5 + n(p, "ox");
          const y = ((u - 0.5) * sa + (v - 0.5) * ca) * t + 0.5 + n(p, "oy");
          sampleTex(src, x, y, tmp);
          o[i] = tmp[0];
          o[i + 1] = tmp[1];
          o[i + 2] = tmp[2];
        }),
      };
    },
  },
  {
    type: "tex.normal",
    title: "Normal from Height",
    cat: "Texture",
    origin: "mat.lab",
    inputs: [port("height", "height", "tex")],
    outputs: [port("out", "normal", "tex")],
    params: [F("strength", "strength", 1, 0, 5, 0.05)],
    run: ({ p, in: inp, res }) => ({ out: normalFromHeight(isTex(inp.height) ? inp.height : constTex(res, "#808080"), n(p, "strength")) }),
  },

  // ===== materials =====
  {
    type: "mat.preset",
    title: "Material Preset",
    cat: "Material",
    origin: "mat.lab",
    inputs: [],
    outputs: [port("out", "material", "material")],
    params: [E("preset", "preset", [...MATERIAL_PRESETS], "oak"), C("tint", "tint", "#ffffff"), I("seed", "seed", 1, 0, 999)],
    run: ({ p, res }) => ({ out: presetMaterial(s(p, "preset"), Math.min(res, 256), n(p, "seed"), s(p, "tint")) }),
  },
  {
    type: "mat.pbr",
    title: "PBR Material",
    cat: "Material",
    origin: "mat.lab",
    inputs: [port("albedo", "albedo", "tex"), port("height", "height", "tex"), port("rough", "rough", "tex")],
    outputs: [port("out", "material", "material")],
    params: [C("color", "base color", "#9a9a9a"), F("roughness", "roughness", 0.6, 0, 1), F("metalness", "metalness", 0, 0, 1), F("normal", "normal", 0.8, 0, 3, 0.05), C("emissive", "emissive", "#000000"), F("glow", "glow", 1, 0, 10, 0.1), F("tiling", "tiling", 0.3, 0.05, 4, 0.05)],
    run: ({ p, in: inp }) => ({
      out: {
        name: "pbr",
        color: s(p, "color"),
        albedo: isTex(inp.albedo) ? inp.albedo : null,
        roughness: n(p, "roughness"),
        roughnessTex: isTex(inp.rough) ? inp.rough : null,
        metalness: n(p, "metalness"),
        height: isTex(inp.height) ? inp.height : null,
        normalStrength: n(p, "normal"),
        emissive: s(p, "emissive"),
        emissiveIntensity: p.emissive === "#000000" ? 0 : n(p, "glow"),
        tiling: n(p, "tiling"),
      } satisfies MaterialSpec,
    }),
  },
  {
    type: "mat.procmat",
    title: "procmat/1 import",
    cat: "Material",
    origin: "mat.lab.proto-1",
    inputs: [],
    outputs: [port("out", "material", "material")],
    params: [{ id: "doc", label: "document", kind: "text", def: "", hidden: true }, { id: "label", label: "name", kind: "text", def: "" }],
    run: ({ p, res }) => {
      const raw = s(p, "doc");
      if (!raw) throw new Error("no document — import one from Library → Remote");
      return { out: procmatToMaterial(JSON.parse(raw) as ProcmatDoc, Math.min(res, 256)) };
    },
  },

  // ===== parts =====
  {
    type: "part.iso",
    title: "ISO Part",
    cat: "Parts",
    origin: "parts.lab",
    inputs: [],
    outputs: [port("out", "mesh", "mesh")],
    params: [
      E("std", "standard", [...STANDARDS]),
      E("size", "size", [...SIZES], "M10", { showIf: (p) => p.std !== "ISO 15" }),
      F("length", "length mm", 40, 6, 200, 1, { showIf: (p) => ["ISO 4017", "ISO 4014", "ISO 4762", "ISO 3601", "Spring"].includes(String(p.std)) }),
      E("bearing", "bearing", Object.keys(BEARINGS), "6204", { showIf: (p) => p.std === "ISO 15" }),
      I("teeth", "teeth z", 24, 8, 80, { showIf: (p) => p.std === "ISO 53" }),
      F("module", "module m", 2, 0.5, 8, 0.5, { showIf: (p) => p.std === "ISO 53" }),
      F("width", "width mm", 12, 2, 60, 1, { showIf: (p) => p.std === "ISO 53" }),
    ],
    run: ({ p }) => ({ out: buildPart(p) }),
  },
  {
    type: "mesh.boolean",
    title: "Boolean",
    cat: "Mesh",
    origin: "hub",
    inputs: [port("a", "A", "mesh"), port("b", "B", "mesh")],
    outputs: [port("out", "mesh", "mesh")],
    params: [E("operation", "operation", ["union", "subtract", "intersect"], "union")],
    run: ({ p, in: inp }) => {
      if (!isMesh(inp.a) || !isMesh(inp.b)) throw new Error("boolean requires two mesh inputs");
      const geometry = booleanGeometry(inp.a.geometry, inp.b.geometry, s(p, "operation") as "union" | "subtract" | "intersect");
      const bounds = geometry.boundingBox;
      if (!bounds || geometry.attributes.position.count === 0) {
        geometry.dispose();
        throw new Error("boolean produced an empty mesh");
      }
      const size = [bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y, bounds.max.z - bounds.min.z] as [number, number, number];
      const volume = estimateClosedMeshVolume(geometry);
      const volumeA = estimateClosedMeshVolume(inp.a.geometry);
      const volumeB = estimateClosedMeshVolume(inp.b.geometry);
      const densityA = volumeA > 0 ? inp.a.massG / volumeA : 0;
      const densityB = volumeB > 0 ? inp.b.massG / volumeB : densityA;
      const density = s(p, "operation") === "union" && volumeA + volumeB > 0
        ? (inp.a.massG + inp.b.massG) / (volumeA + volumeB)
        : densityA;
      return {
        out: {
          designation: `${inp.a.designation} ${s(p, "operation")} ${inp.b.designation}`,
          family: "boolean",
          geometry,
          size,
          massG: volume * (density || densityB),
        } satisfies MeshSpec,
      };
    },
  },
  {
    type: "part.catalog",
    title: "Catalog Part",
    cat: "Parts",
    origin: "parts.lab.proto-4",
    inputs: [],
    outputs: [port("out", "mesh", "mesh")],
    params: [
      E("partId", "catalog part", [...PART_IDS], "iso4017"),
      T("overrides", "parameter overrides JSON", "{}"),
      E("quality", "mesh quality", ["draft", "standard", "fine"], "draft"),
    ],
    run: ({ p }) => ({ out: buildCatalogPart(s(p, "partId"), s(p, "overrides"), s(p, "quality") as Quality) }),
  },

  // ===== objects =====
  {
    type: "obj.instance",
    title: "Instance",
    cat: "Scene",
    origin: "hub",
    inputs: [port("mesh", "mesh", "mesh"), port("material", "material", "material")],
    outputs: [port("out", "object", "object")],
    params: [F("x", "x", 0, -200, 200, 0.5), F("y", "y", 0, -200, 200, 0.5), F("z", "z", 0, -200, 200, 0.5), F("rotY", "rot Y°", 0, 0, 360, 1), F("scale", "scale", 1, 0.05, 10, 0.05)],
    run: ({ p, in: inp }) => ({
      out: {
        mesh: isMesh(inp.mesh) ? inp.mesh : defaultMesh(),
        material: isMat(inp.material) ? inp.material : null,
        position: [n(p, "x"), n(p, "y"), n(p, "z")],
        rotY: (n(p, "rotY") * Math.PI) / 180,
        scale: n(p, "scale"),
      } satisfies ObjectSpec,
    }),
  },
  {
    type: "obj.array",
    title: "Array",
    cat: "Scene",
    origin: "hub",
    inputs: [port("in", "object", "object")],
    outputs: [port("out", "scene", "scene")],
    params: [E("mode", "mode", ["line", "grid", "ring"]), I("count", "count", 6, 1, 40), F("spacing", "spacing", 60, 1, 400, 1)],
    run: ({ p, in: inp }) => {
      const base = isObject3(inp.in) ? inp.in : null;
      const out: ObjectSpec[] = [];
      if (base) {
        const cnt = n(p, "count");
        const sp = n(p, "spacing");
        const mode = s(p, "mode");
        if (mode === "line") for (let i = 0; i < cnt; i++) out.push({ ...base, position: [base.position[0] + i * sp, base.position[1], base.position[2]] });
        else if (mode === "grid") for (let i = 0; i < cnt; i++) for (let j = 0; j < Math.min(cnt, 8); j++) out.push({ ...base, position: [base.position[0] + i * sp, base.position[1], base.position[2] + j * sp] });
        else {
          const R = (sp * cnt) / (Math.PI * 2);
          for (let i = 0; i < cnt; i++) {
            const a = (i / cnt) * Math.PI * 2;
            out.push({ ...base, position: [base.position[0] + Math.cos(a) * R, base.position[1], base.position[2] + Math.sin(a) * R], rotY: base.rotY - a });
          }
        }
      }
      return { out: { objects: out, fx: [], env: "studio" } satisfies SceneSpec };
    },
  },

  // ===== fx =====
  {
    type: "fx.emitter",
    title: "FX Emitter",
    cat: "FX",
    origin: "fx.lab",
    inputs: [],
    outputs: [port("out", "fx", "fx")],
    params: [
      E("preset", "preset", FX_NAMES, "fire"),
      I("count", "count", 320, 10, 4000),
      F("size", "size", 0.55, 0.01, 3, 0.01),
      F("speed", "speed", 1.7, 0, 10, 0.05),
      F("spread", "spread", 0.45, 0, 3, 0.01),
      F("life", "life s", 1.3, 0, 8, 0.05),
      F("gravity", "gravity", -1.2, -10, 20, 0.1),
      F("turbulence", "turbulence", 0.9, 0, 4, 0.05),
      C("colorA", "color young", "#ffd27a"),
      C("colorB", "color old", "#c21800"),
      B("additive", "additive", true),
      F("volume", "volume m", 0, 0, 80, 1),
      F("intensity", "intensity", 1, 0, 2, 0.01),
    ],
    onParam: (params, key, value) => {
      if (key !== "preset") return params;
      const pr = FX_PRESETS[String(value)];
      return pr ? { ...(pr as unknown as Params), preset: String(value) } : params;
    },
    run: ({ p }) => ({
      out: {
        preset: s(p, "preset"),
        count: n(p, "count"),
        size: n(p, "size"),
        speed: n(p, "speed"),
        spread: n(p, "spread"),
        life: n(p, "life"),
        gravity: n(p, "gravity"),
        turbulence: n(p, "turbulence"),
        colorA: s(p, "colorA"),
        colorB: s(p, "colorB"),
        additive: Boolean(p.additive),
        volume: n(p, "volume"),
        intensity: n(p, "intensity"),
      } satisfies FxSpec,
    }),
  },

  // ===== terrain / world =====
  {
    type: "terrain.gen",
    title: "Terrain",
    cat: "World",
    origin: "procedural-worlds",
    inputs: [],
    outputs: [port("out", "terrain", "terrain")],
    params: [
      I("seed", "seed", 7, 0, 9999),
      F("amp", "amplitude m", 90, 10, 300, 1),
      F("scale", "feature size m", 250, 60, 900, 5),
      I("octaves", "octaves", 5, 1, 8),
      F("ridged", "ridged", 0.35, 0, 1),
      F("warp", "domain warp", 0.5, 0, 1),
      F("sea", "sea level m", 0, -40, 40, 0.5),
      F("temperature", "temperature", 0.5, 0, 1),
      F("moisture", "moisture", 0.5, 0, 1),
    ],
    run: ({ p }) => ({
      out: {
        ...DEFAULT_TERRAIN,
        seed: n(p, "seed"),
        amp: n(p, "amp"),
        freq: 1 / n(p, "scale"),
        octaves: n(p, "octaves"),
        ridged: n(p, "ridged"),
        warp: n(p, "warp"),
        sea: n(p, "sea"),
        temperature: n(p, "temperature"),
        moisture: n(p, "moisture"),
      } satisfies TerrainSpec,
    }),
  },
  {
    type: "world.gen",
    title: "World",
    cat: "World",
    origin: "hub · game",
    inputs: [
      port("terrain", "terrain", "terrain"),
      port("grass", "grass", "material"),
      port("rock", "rock", "material"),
      port("sand", "sand", "material"),
      port("snow", "snow", "material"),
      port("relic", "relic mesh", "mesh"),
      port("relicMat", "relic material", "material"),
      port("weather", "weather", "fx"),
      port("flame", "campfire", "fx"),
    ],
    outputs: [port("out", "world", "world")],
    params: [
      F("treeDensity", "trees", 1, 0, 3, 0.05),
      F("relicDensity", "relics", 0.35, 0, 1, 0.01),
      F("relicSize", "relic size m", 1.2, 0.1, 4, 0.1),
      F("relicMinDistance", "relic min distance m", 14, 0, 100, 1),
      F("campfireRate", "campfires", 0.12, 0, 1, 0.01),
      F("fog", "fog", 0.55, 0, 2, 0.01),
      F("timeOfDay", "time of day h", 10, 0, 24, 0.1),
      F("dayLength", "day length s (0=frozen)", 240, 0, 1800, 10),
      I("viewDistance", "view distance chunks", 5, 3, 9),
    ],
    run: ({ p, in: inp }) => ({
      out: {
        terrain: isTerrain(inp.terrain) ? inp.terrain : DEFAULT_TERRAIN,
        palette: {
          grass: isMat(inp.grass) ? inp.grass : null,
          rock: isMat(inp.rock) ? inp.rock : null,
          sand: isMat(inp.sand) ? inp.sand : null,
          snow: isMat(inp.snow) ? inp.snow : null,
        },
        relic: isMesh(inp.relic) ? { mesh: inp.relic, material: isMat(inp.relicMat) ? inp.relicMat : null } : null,
        weather: isFx(inp.weather) ? inp.weather : null,
        flame: isFx(inp.flame) ? inp.flame : null,
        treeDensity: n(p, "treeDensity"),
        relicDensity: n(p, "relicDensity"),
        relicSize: Number.isFinite(Number(p.relicSize)) && Number(p.relicSize) > 0 ? n(p, "relicSize") : 1.2,
        relicMinDistance: Number.isFinite(Number(p.relicMinDistance)) ? Math.max(0, n(p, "relicMinDistance")) : 14,
        campfireRate: n(p, "campfireRate"),
        fog: n(p, "fog"),
        timeOfDay: n(p, "timeOfDay"),
        dayLength: n(p, "dayLength"),
        viewDistance: n(p, "viewDistance"),
      } satisfies WorldSpec,
    }),
  },

  // ===== output =====
  {
    type: "out.scene",
    title: "Scene Out",
    cat: "Output",
    origin: "hub",
    inputs: [port("items", "objects", "scene", true), port("fx", "fx", "fx", true)],
    outputs: [port("out", "scene", "scene")],
    params: [E("env", "environment", ["studio", "dusk", "night"]), F("fxX", "fx x", 0, -200, 200, 1), F("fxZ", "fx z", 0, -200, 200, 1)],
    run: ({ p, all }) => {
      const objects: ObjectSpec[] = [];
      const fx: SceneSpec["fx"] = [];
      for (const v of all.items ?? []) {
        if (isObject3(v)) objects.push(v);
        else if (isScene(v)) {
          objects.push(...v.objects);
          fx.push(...v.fx);
        }
      }
      for (const v of all.fx ?? []) if (isFx(v)) fx.push({ spec: v, position: [n(p, "fxX"), 0, n(p, "fxZ")] });
      return { out: { objects, fx, env: s(p, "env") } satisfies SceneSpec };
    },
  },
];

export const NODE_MAP: Map<string, NodeDef> = new Map(NODES.map((d) => [d.type, d]));

export function defaultParams(type: string): Params {
  const def = NODE_MAP.get(type);
  const out: Params = {};
  def?.params.forEach((pd) => (out[pd.id] = pd.def));
  return out;
}

/** Convert a value between port types when the contracts are compatible. */
export function coerce(v: Value, from: PortType, to: PortType, res: number): Value {
  if (from === to) return v;
  if (to === "tex" && from === "number") return constTex(res, `#${[0, 0, 0].map(() => Math.round(clamp01(Number(v)) * 255).toString(16).padStart(2, "0")).join("")}`);
  if (to === "tex" && from === "color") return constTex(res, String(v));
  if (to === "scene" && from === "object") return v;
  return v;
}

export { luma, newTex };
