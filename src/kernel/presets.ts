import { clamp01, fbmTile, hexToRgb, lerp, rnd, smoothstep, voronoi } from "./noise";
import { newTex } from "./texture";
import type { MaterialSpec } from "./types";

export const MATERIAL_PRESETS = ["grass", "rock", "sand", "snow", "soil", "oak", "marble", "brick", "concrete", "rust", "gold", "steel"] as const;

interface Px {
  r: number;
  g: number;
  b: number;
  h: number;
  rough: number;
}
type Recipe = (u: number, v: number, s: number, o: Px) => void;

const mix3 = (o: Px, a: number[], b: number[], t: number) => {
  o.r = lerp(a[0], b[0], t);
  o.g = lerp(a[1], b[1], t);
  o.b = lerp(a[2], b[2], t);
};

const RECIPES: Record<string, { fn: Recipe; metal: number; rough: number; tiling: number }> = {
  grass: {
    metal: 0,
    rough: 0.95,
    tiling: 0.35,
    fn: (u, v, s, o) => {
      const n1 = fbmTile(u, v, 6, 6, s, 4);
      const n2 = fbmTile(u, v, 48, 48, s + 3, 3, 2, 0.55);
      const bl = fbmTile(u, v, 110, 110, s + 9, 2);
      mix3(o, [0.1, 0.22, 0.06], [0.36, 0.52, 0.15], clamp01(n1 * 0.7 + n2 * 0.45));
      const k = 0.75 + 0.5 * bl;
      o.r *= k;
      o.g *= k;
      o.b *= k;
      o.h = n2 * 0.7 + bl * 0.3;
    },
  },
  rock: {
    metal: 0,
    rough: 0.9,
    tiling: 0.18,
    fn: (u, v, s, o) => {
      const r = fbmTile(u, v, 5, 5, s, 6, 2, 0.55, 1);
      const vo = voronoi(u, v, 7, s, 0.9);
      const crack = smoothstep(0, 0.09, vo.f2 - vo.f1);
      const fine = fbmTile(u, v, 40, 40, s + 5, 3);
      mix3(o, [0.2, 0.19, 0.18], [0.52, 0.49, 0.45], clamp01(r * 0.7 + fine * 0.3));
      const k = 0.5 + 0.5 * crack;
      o.r *= k;
      o.g *= k;
      o.b *= k;
      o.h = r * 0.6 + crack * 0.3 + fine * 0.1;
    },
  },
  sand: {
    metal: 0,
    rough: 1,
    tiling: 0.3,
    fn: (u, v, s, o) => {
      const fine = fbmTile(u, v, 90, 90, s, 2);
      const w = fbmTile(u, v, 4, 4, s + 2, 3);
      const rip = Math.sin((u * 12 + w * 2.5) * Math.PI * 2) * 0.5 + 0.5;
      mix3(o, [0.6, 0.5, 0.32], [0.84, 0.74, 0.52], clamp01(fine * 0.55 + rip * 0.3 + w * 0.2));
      o.h = rip * 0.4 + fine * 0.6;
    },
  },
  snow: {
    metal: 0,
    rough: 0.6,
    tiling: 0.3,
    fn: (u, v, s, o) => {
      const n = fbmTile(u, v, 5, 5, s, 4);
      const f = fbmTile(u, v, 64, 64, s + 4, 2);
      mix3(o, [0.8, 0.86, 0.95], [0.98, 0.99, 1], n);
      const sp = rnd((u * 512) | 0, (v * 512) | 0, s) > 0.994 ? 0.12 : 0;
      o.r = Math.min(1, o.r + sp);
      o.g = Math.min(1, o.g + sp);
      o.b = Math.min(1, o.b + sp);
      o.h = n * 0.7 + f * 0.3;
    },
  },
  soil: {
    metal: 0,
    rough: 1,
    tiling: 0.3,
    fn: (u, v, s, o) => {
      const n = fbmTile(u, v, 8, 8, s, 5);
      const vo = voronoi(u, v, 22, s + 3, 1);
      mix3(o, [0.17, 0.1, 0.06], [0.4, 0.27, 0.16], clamp01(n * 0.8 + (1 - vo.f1) * 0.25));
      o.h = n * 0.6 + (1 - vo.f1) * 0.4;
    },
  },
  oak: {
    metal: 0,
    rough: 0.62,
    tiling: 1,
    fn: (u, v, s, o) => {
      const warp = fbmTile(u, v, 2, 3, s, 3);
      const ph = u * 14 + warp * 6;
      const ring = Math.pow(ph - Math.floor(ph), 1.6);
      const fib = fbmTile(u, v, 70, 3, s + 2, 4);
      mix3(o, [0.34, 0.2, 0.09], [0.66, 0.45, 0.24], clamp01(ring * 0.7 + fib * 0.5 - 0.1));
      o.h = fib * 0.4 + (1 - ring) * 0.25;
    },
  },
  marble: {
    metal: 0,
    rough: 0.18,
    tiling: 0.6,
    fn: (u, v, s, o) => {
      const n = fbmTile(u, v, 3, 3, s, 6);
      const vein = Math.pow(1 - Math.abs(Math.sin((u * 3 + v * 2 + n * 5) * Math.PI)), 7);
      const f = fbmTile(u, v, 30, 30, s + 3, 3);
      mix3(o, [0.93, 0.93, 0.9], [0.28, 0.3, 0.34], clamp01(vein * 0.85 + f * 0.08));
      o.h = 0.5 + f * 0.05;
    },
  },
  brick: {
    metal: 0,
    rough: 0.85,
    tiling: 0.5,
    fn: (u, v, s, o) => {
      const by = v * 8;
      const row = Math.floor(by);
      const fy = by - row;
      const bx = u * 4 + (row % 2) * 0.5;
      const col = Math.floor(bx);
      const fx = bx - col;
      const grain = fbmTile(u, v, 64, 64, s, 3);
      const mortar = fx < 0.045 || fy < 0.1;
      if (mortar) {
        mix3(o, [0.5, 0.49, 0.46], [0.66, 0.64, 0.6], grain);
        o.h = 0.1 + grain * 0.1;
      } else {
        const rv = rnd(((col % 4) + 4) % 4, row, s);
        mix3(o, [0.42, 0.14, 0.09], [0.66, 0.28, 0.17], rv);
        const k = 0.78 + 0.4 * grain;
        o.r *= k;
        o.g *= k;
        o.b *= k;
        o.h = 0.65 + grain * 0.3;
      }
    },
  },
  concrete: {
    metal: 0,
    rough: 0.92,
    tiling: 0.4,
    fn: (u, v, s, o) => {
      const n = fbmTile(u, v, 7, 7, s, 5);
      const f = fbmTile(u, v, 70, 70, s + 1, 3);
      const vo = voronoi(u, v, 40, s + 2, 1);
      const pit = vo.f1 < 0.12 ? 0.75 : 1;
      mix3(o, [0.38, 0.38, 0.37], [0.64, 0.63, 0.61], clamp01(n * 0.6 + f * 0.5));
      o.r *= pit;
      o.g *= pit;
      o.b *= pit;
      o.h = n * 0.5 + f * 0.4 + (pit < 1 ? -0.2 : 0);
    },
  },
  rust: {
    metal: 0.55,
    rough: 0.7,
    tiling: 0.6,
    fn: (u, v, s, o) => {
      const n = fbmTile(u, v, 4, 4, s, 6);
      const f = fbmTile(u, v, 50, 50, s + 3, 3);
      const m = smoothstep(0.42, 0.62, n + (f - 0.5) * 0.2);
      const metal = [0.34, 0.35, 0.38];
      const rustC = [lerp(0.46, 0.26, f), lerp(0.2, 0.1, f), lerp(0.08, 0.05, f)];
      mix3(o, metal, rustC, m);
      o.h = m * 0.6 + f * 0.3;
      o.rough = 0.45 + m * 0.5;
    },
  },
  gold: {
    metal: 1,
    rough: 0.26,
    tiling: 1,
    fn: (u, v, s, o) => {
      const br = fbmTile(u, v, 2, 160, s, 2);
      const k = 0.88 + 0.16 * br;
      o.r = 1.0 * k;
      o.g = 0.77 * k;
      o.b = 0.34 * k;
      o.h = br * 0.2;
      o.rough = 0.2 + br * 0.12;
    },
  },
  steel: {
    metal: 1,
    rough: 0.36,
    tiling: 1,
    fn: (u, v, s, o) => {
      const br = fbmTile(u, v, 2, 180, s, 3);
      const k = 0.84 + 0.22 * br;
      o.r = 0.64 * k;
      o.g = 0.66 * k;
      o.b = 0.69 * k;
      o.h = br * 0.25;
      o.rough = 0.28 + br * 0.15;
    },
  },
};

export function presetMaterial(id: string, res: number, seed: number, tintHex = "#ffffff", name?: string): MaterialSpec {
  const rec = RECIPES[id] ?? RECIPES.concrete;
  const albedo = newTex(res);
  const height = newTex(res);
  const rough = newTex(res);
  const [tr, tg, tb] = hexToRgb(tintHex);
  const px: Px = { r: 0, g: 0, b: 0, h: 0.5, rough: rec.rough };
  for (let y = 0; y < res; y++) {
    const v = (y + 0.5) / res;
    for (let x = 0; x < res; x++) {
      const u = (x + 0.5) / res;
      px.rough = rec.rough;
      px.h = 0.5;
      rec.fn(u, v, seed, px);
      const i = (y * res + x) * 4;
      albedo.data[i] = clamp01(px.r * tr);
      albedo.data[i + 1] = clamp01(px.g * tg);
      albedo.data[i + 2] = clamp01(px.b * tb);
      albedo.data[i + 3] = 1;
      height.data[i] = height.data[i + 1] = height.data[i + 2] = clamp01(px.h);
      height.data[i + 3] = 1;
      rough.data[i] = rough.data[i + 1] = rough.data[i + 2] = clamp01(px.rough);
      rough.data[i + 3] = 1;
    }
  }
  const mid = Math.floor(res / 2) * res * 4 + Math.floor(res / 2) * 4;
  const toHex = (c: number) => Math.round(clamp01(c) * 255).toString(16).padStart(2, "0");
  return {
    name: name ?? id,
    color: `#${toHex(albedo.data[mid])}${toHex(albedo.data[mid + 1])}${toHex(albedo.data[mid + 2])}`,
    albedo,
    roughness: rec.rough,
    roughnessTex: rough,
    metalness: rec.metal,
    height,
    normalStrength: id === "gold" || id === "steel" || id === "marble" ? 0.15 : 0.8,
    emissive: "#000000",
    emissiveIntensity: 0,
    tiling: rec.tiling,
  };
}
