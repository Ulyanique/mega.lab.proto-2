/** Deterministic noise kit shared by textures, terrain and the game. No allocations in hot paths. */

const GRAD_N = 256;
const GX = new Float32Array(GRAD_N);
const GY = new Float32Array(GRAD_N);
for (let i = 0; i < GRAD_N; i++) {
  const a = (i / GRAD_N) * Math.PI * 2;
  GX[i] = Math.cos(a);
  GY[i] = Math.sin(a);
}

export function ihash(x: number, y: number, s: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return h >>> 0;
}

/** hash → [0,1) */
export function rnd(x: number, y: number, s: number): number {
  return ihash(x, y, s) / 4294967296;
}

const mod = (a: number, n: number) => ((a % n) + n) % n;
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Perlin gradient noise in ~[-1,1]. If px/py > 0 the lattice wraps (tileable). */
export function gnoise(x: number, y: number, seed: number, px = 0, py = 0): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  let ax = x0;
  let bx = x0 + 1;
  let ay = y0;
  let by = y0 + 1;
  if (px > 0) {
    ax = mod(ax, px);
    bx = mod(bx, px);
  }
  if (py > 0) {
    ay = mod(ay, py);
    by = mod(by, py);
  }
  const g00 = ihash(ax, ay, seed) & 255;
  const g10 = ihash(bx, ay, seed) & 255;
  const g01 = ihash(ax, by, seed) & 255;
  const g11 = ihash(bx, by, seed) & 255;
  const n00 = GX[g00] * fx + GY[g00] * fy;
  const n10 = GX[g10] * (fx - 1) + GY[g10] * fy;
  const n01 = GX[g01] * fx + GY[g01] * (fy - 1);
  const n11 = GX[g11] * (fx - 1) + GY[g11] * (fy - 1);
  const u = fade(fx);
  const v = fade(fy);
  const a = n00 + (n10 - n00) * u;
  const b = n01 + (n11 - n01) * u;
  return (a + (b - a) * v) * 1.41;
}

/** fBm / ridged / billow in [0,1] — infinite domain (terrain). */
export function fbm(x: number, y: number, seed: number, oct = 5, lac = 2, gain = 0.5, mode = 0): number {
  let amp = 1;
  let f = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < oct; i++) {
    let n = gnoise(x * f, y * f, seed + i * 31);
    if (mode === 1) n = 1 - Math.abs(n);
    else if (mode === 2) n = Math.abs(n) * 2 - 1;
    sum += n * amp;
    norm += amp;
    amp *= gain;
    f *= lac;
  }
  let r = sum / norm;
  if (mode === 1) r = r * r * 1.0;
  else r = r * 0.5 + 0.5;
  return r < 0 ? 0 : r > 1 ? 1 : r;
}

/** Tileable fBm over uv in [0,1): sx,sy are integer cell counts at the base octave. */
export function fbmTile(u: number, v: number, sx: number, sy: number, seed: number, oct = 5, lac = 2, gain = 0.5, mode = 0): number {
  let amp = 1;
  let fx = Math.max(1, Math.round(sx));
  let fy = Math.max(1, Math.round(sy));
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < oct; i++) {
    let n = gnoise(u * fx, v * fy, seed + i * 31, fx, fy);
    if (mode === 1) n = 1 - Math.abs(n);
    else if (mode === 2) n = Math.abs(n) * 2 - 1;
    sum += n * amp;
    norm += amp;
    amp *= gain;
    fx = Math.max(1, Math.round(fx * lac));
    fy = Math.max(1, Math.round(fy * lac));
  }
  let r = sum / norm;
  if (mode === 1) r = r * r;
  else r = r * 0.5 + 0.5;
  return r < 0 ? 0 : r > 1 ? 1 : r;
}

export interface VoronoiHit {
  f1: number;
  f2: number;
  id: number;
}
const VH: VoronoiHit = { f1: 0, f2: 0, id: 0 };

/** Tileable cellular noise. Returned object is reused — read immediately. */
export function voronoi(u: number, v: number, cells: number, seed: number, jitter = 1): VoronoiHit {
  const n = Math.max(1, Math.round(cells));
  const x = u * n;
  const y = v * n;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let f1 = 8;
  let f2 = 8;
  let id = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cx = ix + i;
      const cy = iy + j;
      const wx = mod(cx, n);
      const wy = mod(cy, n);
      const px = cx + 0.5 + (rnd(wx, wy, seed) - 0.5) * jitter;
      const py = cy + 0.5 + (rnd(wx, wy, seed + 77) - 0.5) * jitter;
      const dx = px - x;
      const dy = py - y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < f1) {
        f2 = f1;
        f1 = d;
        id = rnd(wx, wy, seed + 13);
      } else if (d < f2) f2 = d;
    }
  }
  VH.f1 = f1;
  VH.f2 = f2;
  VH.id = id;
  return VH;
}

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a || 1e-6));
  return t * t * (3 - 2 * t);
};

export function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6) || "808080", 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const c = (x: number) => Math.round(clamp01(x) * 255).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}
