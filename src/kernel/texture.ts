import type { Tex } from "./types";
import { clamp01, hexToRgb } from "./noise";

export function newTex(w: number, h = w): Tex {
  return { w, h, data: new Float32Array(w * h * 4) };
}

/** Fill a texture from a per-pixel callback writing rgba into `o` at index `i`. */
export function fillTex(res: number, cb: (u: number, v: number, o: Float32Array, i: number) => void): Tex {
  const t = newTex(res);
  const d = t.data;
  for (let y = 0; y < res; y++) {
    const v = (y + 0.5) / res;
    for (let x = 0; x < res; x++) {
      const i = (y * res + x) * 4;
      d[i + 3] = 1;
      cb((x + 0.5) / res, v, d, i);
    }
  }
  return t;
}

export function constTex(res: number, hex: string): Tex {
  const [r, g, b] = hexToRgb(hex);
  return fillTex(Math.min(res, 8), (_u, _v, o, i) => {
    o[i] = r;
    o[i + 1] = g;
    o[i + 2] = b;
  });
}

export function grayTex(res: number, value: number): Tex {
  return fillTex(Math.min(res, 8), (_u, _v, o, i) => {
    o[i] = o[i + 1] = o[i + 2] = value;
  });
}

/** Bilinear wrapped sample into out (r,g,b). */
export function sampleTex(t: Tex, u: number, v: number, out: number[]) {
  const x = (u - Math.floor(u)) * t.w - 0.5;
  const y = (v - Math.floor(v)) * t.h - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const xa = ((x0 % t.w) + t.w) % t.w;
  const xb = (xa + 1) % t.w;
  const ya = ((y0 % t.h) + t.h) % t.h;
  const yb = (ya + 1) % t.h;
  const d = t.data;
  const i00 = (ya * t.w + xa) * 4;
  const i10 = (ya * t.w + xb) * 4;
  const i01 = (yb * t.w + xa) * 4;
  const i11 = (yb * t.w + xb) * 4;
  for (let c = 0; c < 3; c++) {
    const a = d[i00 + c] + (d[i10 + c] - d[i00 + c]) * fx;
    const b = d[i01 + c] + (d[i11 + c] - d[i01 + c]) * fx;
    out[c] = a + (b - a) * fy;
  }
}

export function luma(t: Tex, i: number): number {
  return t.data[i] * 0.3 + t.data[i + 1] * 0.59 + t.data[i + 2] * 0.11;
}

/** Height → tangent-space normal map (OpenGL convention, wraps). */
export function normalFromHeight(h: Tex, strength: number): Tex {
  const { w, h: H } = h;
  const out = newTex(w, H);
  const hv = new Float32Array(w * H);
  for (let i = 0; i < hv.length; i++) hv[i] = luma(h, i * 4);
  const k = strength * 4;
  for (let y = 0; y < H; y++) {
    const ym = ((y - 1 + H) % H) * w;
    const yp = ((y + 1) % H) * w;
    const yc = y * w;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w;
      const xp = (x + 1) % w;
      const dx = (hv[yc + xm] - hv[yc + xp]) * k;
      const dy = (hv[ym + x] - hv[yp + x]) * k;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const i = (yc + x) * 4;
      out.data[i] = dx * inv * 0.5 + 0.5;
      out.data[i + 1] = dy * inv * 0.5 + 0.5;
      out.data[i + 2] = inv * 0.5 + 0.5;
      out.data[i + 3] = 1;
    }
  }
  return out;
}

/** Draw to a canvas (flipped so that on-screen orientation equals the uv mapping on a plane). */
export function texToCanvas(t: Tex, canvas: HTMLCanvasElement, tiles = 1) {
  const W = t.w * tiles;
  const H = t.h * tiles;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const img = ctx.createImageData(t.w, t.h);
  for (let y = 0; y < t.h; y++) {
    const sy = t.h - 1 - y;
    for (let x = 0; x < t.w; x++) {
      const s = (sy * t.w + x) * 4;
      const d = (y * t.w + x) * 4;
      img.data[d] = clamp01(t.data[s]) * 255;
      img.data[d + 1] = clamp01(t.data[s + 1]) * 255;
      img.data[d + 2] = clamp01(t.data[s + 2]) * 255;
      img.data[d + 3] = 255;
    }
  }
  if (tiles === 1) {
    ctx.putImageData(img, 0, 0);
    return;
  }
  const tmp = document.createElement("canvas");
  tmp.width = t.w;
  tmp.height = t.h;
  tmp.getContext("2d")?.putImageData(img, 0, 0);
  for (let j = 0; j < tiles; j++) for (let i = 0; i < tiles; i++) ctx.drawImage(tmp, i * t.w, j * t.h);
}

export function channelTex(t: Tex, ch: "r" | "g" | "b" | "luma"): Tex {
  const o = newTex(t.w, t.h);
  for (let i = 0; i < t.w * t.h; i++) {
    const s = i * 4;
    const v = ch === "r" ? t.data[s] : ch === "g" ? t.data[s + 1] : ch === "b" ? t.data[s + 2] : luma(t, s);
    o.data[s] = o.data[s + 1] = o.data[s + 2] = v;
    o.data[s + 3] = 1;
  }
  return o;
}
