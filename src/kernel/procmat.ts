import { clamp01, fbmTile, hexToRgb, lerp, rnd, voronoi } from "./noise";
import { newTex } from "./texture";
import type { MaterialSpec } from "./types";

/**
 * Adapter for the `procmat/1` material documents of the mat.lab.* repositories.
 * Best-effort CPU interpreter for the common node set (noise, warp, stripes, rings,
 * levels, mix, ramp, grain, voronoi, invert). Unknown nodes degrade to neutral grey,
 * the result is flagged `approx`. Full fidelity = running their GLSL compiler (ROADMAP).
 */

type V = number | number[];
interface PNode {
  id: string;
  type: string;
  params?: Record<string, unknown>;
  inputs?: Record<string, unknown>;
}
export interface ProcmatDoc {
  schema?: string;
  id: string;
  name: string;
  category?: string;
  phys?: Record<string, unknown>;
  nodes: PNode[];
}

const num = (x: unknown, d: number) => (typeof x === "number" && Number.isFinite(x) ? x : d);
const asF = (v: V): number => (typeof v === "number" ? v : (v[0] + v[1] + v[2]) / 3);
const asC = (v: V): number[] => (typeof v === "number" ? [v, v, v] : v.length === 2 ? [v[0], v[1], 0] : v);

function profile(ph: number, mode: number): number {
  const f = ph - Math.floor(ph);
  switch (mode) {
    case 0:
      return 0.5 + 0.5 * Math.sin(ph * Math.PI * 2);
    case 1:
      return f;
    case 2:
      return Math.abs(f * 2 - 1);
    case 3:
      return f < 0.5 ? 1 : 0;
    default:
      return 1 - Math.abs(Math.sin(ph * Math.PI));
  }
}

function blend(a: number, b: number, mode: number): number {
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
    case 9:
      return b < 0.5 ? 2 * a * b + a * a * (1 - 2 * b) : 2 * a * (1 - b) + Math.sqrt(a) * (2 * b - 1);
    default:
      return b;
  }
}

export function procmatToMaterial(doc: ProcmatDoc, res: number): MaterialSpec {
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const out = doc.nodes.find((n) => n.type === "output");
  if (!out) throw new Error("procmat: no output node");
  const order: PNode[] = [];
  const seen = new Set<string>();
  const unsupported = new Set<string>();
  const visit = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const n = byId.get(id);
    if (!n) return;
    for (const inp of Object.values(n.inputs ?? {})) {
      if (inp && typeof inp === "object" && "node" in (inp as object)) visit(String((inp as { node: string }).node));
    }
    order.push(n);
  };
  visit(out.id);
  const idx = new Map(order.map((n, i) => [n.id, i]));
  const vals: V[] = new Array(order.length).fill(0.5);
  const colorCache = new Map<string, number[]>();
  const col = (s: string) => {
    let c = colorCache.get(s);
    if (!c) {
      c = hexToRgb(s);
      colorCache.set(s, c);
    }
    return c;
  };

  let U = 0;
  let Vv = 0;
  const inp = (n: PNode, name: string, def: V): V => {
    const x = n.inputs?.[name];
    if (x == null) return def;
    if (typeof x === "number") return x;
    if (typeof x === "string") return col(x);
    if (typeof x === "object" && "node" in (x as object)) {
      const k = idx.get(String((x as { node: string }).node));
      return k === undefined ? def : vals[k];
    }
    return def;
  };
  const uvOf = (n: PNode): [number, number] => {
    const v = inp(n, "uv", [U, Vv]);
    return typeof v === "number" ? [U, Vv] : [v[0], v[1]];
  };

  const evalNode = (n: PNode): V => {
    const p = n.params ?? {};
    switch (n.type) {
      case "coords":
        return [U, Vv];
      case "value":
        return num(p.value, 0.5);
      case "color":
        return col(String(p.color ?? "#808080"));
      case "noise": {
        const [u, v] = uvOf(n);
        return fbmTile(u, v, num(p.scaleX, 4), num(p.scaleY, 4), num(p.seed, 1), Math.round(num(p.octaves, 4)), num(p.lacunarity, 2), num(p.gain, 0.5), Math.round(num(p.mode, 0)));
      }
      case "voronoi": {
        const [u, v] = uvOf(n);
        const hit = voronoi(u, v, num(p.scaleX, num(p.scale, 6)), num(p.seed, 1), num(p.jitter, 1));
        return clamp01(hit.f1);
      }
      case "warp": {
        const [u, v] = uvOf(n);
        const s = num(p.strength, 0.05);
        const sx = num(p.scaleX, 3);
        const sy = num(p.scaleY, 3);
        const oc = Math.round(num(p.octaves, 3));
        const sd = num(p.seed, 1);
        return [u + (fbmTile(u, v, sx, sy, sd, oc) - 0.5) * 2 * s, v + (fbmTile(u + 0.37, v + 0.71, sx, sy, sd + 9, oc) - 0.5) * 2 * s];
      }
      case "stripes": {
        const [u, v] = uvOf(n);
        const off = asF(inp(n, "offset", 0));
        return profile(u * num(p.freqX, 8) + v * num(p.freqY, 0) + num(p.phase, 0) + off * num(p.warp, 0), Math.round(num(p.profile, 0)));
      }
      case "rings": {
        const [u, v] = uvOf(n);
        const off = asF(inp(n, "offset", 0));
        const r = Math.hypot(u - 0.5, (v - 0.5) * num(p.squash, 1));
        return profile(r * num(p.freq, 10) + off * num(p.warp, 0), Math.round(num(p.profile, 1)));
      }
      case "grain":
        return rnd(Math.floor(U * res), Math.floor(Vv * res), num(p.seed, 1));
      case "invert": {
        const v = inp(n, "v", inp(n, "in", 0.5));
        return typeof v === "number" ? 1 - v : v.map((x) => 1 - x);
      }
      case "levels": {
        const v = inp(n, "v", 0.5);
        const lo = num(p.inMin, 0);
        const hi = num(p.inMax, 1);
        const g = num(p.gamma, 1);
        const oLo = num(p.outMin, 0);
        const oHi = num(p.outMax, 1);
        const f = (x: number) => {
          let t = (x - lo) / (hi - lo || 1e-6);
          if (p.clamp !== false) t = clamp01(t);
          t = t > 0 ? Math.pow(t, 1 / g) : 0;
          return lerp(oLo, oHi, t);
        };
        return typeof v === "number" ? f(v) : v.map(f);
      }
      case "mix": {
        const a = inp(n, "a", 0);
        const b = inp(n, "b", 0);
        const fac = clamp01(asF(inp(n, "fac", num(p.fac, 0.5))));
        const mode = Math.round(num(p.mode, 0));
        if (typeof a === "number" && typeof b === "number") {
          const r = lerp(a, blend(a, b, mode), fac);
          return p.clamp === false ? r : clamp01(r);
        }
        const A = asC(a);
        const B = asC(b);
        return [0, 1, 2].map((k) => {
          const r = lerp(A[k], blend(A[k], B[k], mode), fac);
          return p.clamp === false ? r : clamp01(r);
        });
      }
      case "ramp": {
        const stops = (Array.isArray(p.stops) ? p.stops : []) as { pos: number; color: string }[];
        if (!stops.length) return 0.5;
        const key = Object.keys(n.inputs ?? {}).find((k) => k !== "uv") ?? "";
        const x = clamp01(asF(inp(n, key, 0.5)));
        const sorted = [...stops].sort((a, b) => a.pos - b.pos);
        if (x <= sorted[0].pos) return col(sorted[0].color);
        for (let i = 1; i < sorted.length; i++) {
          if (x <= sorted[i].pos) {
            const a = col(sorted[i - 1].color);
            const b = col(sorted[i].color);
            const t = (x - sorted[i - 1].pos) / (sorted[i].pos - sorted[i - 1].pos || 1e-6);
            return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
          }
        }
        return col(sorted[sorted.length - 1].color);
      }
      case "output":
        return 0;
      default: {
        unsupported.add(n.type);
        const k = Object.keys(n.inputs ?? {})[0];
        return k ? inp(n, k, 0.5) : 0.5;
      }
    }
  };

  const albedo = newTex(res);
  const height = newTex(res);
  const rough = newTex(res);
  let metalAcc = 0;
  const oi = idx.get(out.id) ?? 0;
  for (let y = 0; y < res; y++) {
    Vv = (y + 0.5) / res;
    for (let x = 0; x < res; x++) {
      U = (x + 0.5) / res;
      for (let k = 0; k < order.length; k++) if (k !== oi) vals[k] = evalNode(order[k]);
      const c = asC(inp(out, "color", 0.5));
      const r = asF(inp(out, "roughness", 0.6));
      const h = asF(inp(out, "height", 0.5));
      metalAcc += asF(inp(out, "metalness", 0));
      const i = (y * res + x) * 4;
      albedo.data[i] = clamp01(c[0]);
      albedo.data[i + 1] = clamp01(c[1]);
      albedo.data[i + 2] = clamp01(c[2]);
      albedo.data[i + 3] = 1;
      height.data[i] = height.data[i + 1] = height.data[i + 2] = clamp01(h);
      height.data[i + 3] = 1;
      rough.data[i] = rough.data[i + 1] = rough.data[i + 2] = clamp01(r);
      rough.data[i + 3] = 1;
    }
  }
  const phys = doc.phys ?? {};
  const mid = Math.floor(res / 2) * res * 4 + Math.floor(res / 2) * 4;
  const hx = (c: number) => Math.round(clamp01(c) * 255).toString(16).padStart(2, "0");
  return {
    name: unsupported.size ? `${doc.name} ≈` : doc.name,
    color: `#${hx(albedo.data[mid])}${hx(albedo.data[mid + 1])}${hx(albedo.data[mid + 2])}`,
    albedo,
    roughness: 0.6,
    roughnessTex: rough,
    metalness: clamp01(metalAcc / (res * res)),
    height,
    normalStrength: Math.max(0.05, Math.min(1.5, num(phys.relief, 0.02) * 40)),
    emissive: "#000000",
    emissiveIntensity: 0,
    tiling: num(phys.tiling, 1) * 0.5,
    approx: unsupported.size > 0,
  };
}
