import { clamp01, fbm, lerp, smoothstep } from "./noise";
import type { TerrainSpec } from "./types";

export const DEFAULT_TERRAIN: TerrainSpec = {
  seed: 7,
  amp: 90,
  freq: 0.004,
  octaves: 5,
  ridged: 0.35,
  warp: 0.5,
  sea: 0,
  temperature: 0.5,
  moisture: 0.5,
};

export type Biome = "ocean" | "beach" | "desert" | "meadow" | "forest" | "tundra" | "alpine";

/** Infinite, deterministic world function. Same maths in viewport patches and in the game. */
export class Terrain {
  constructor(public spec: TerrainSpec) {}

  height(x: number, z: number): number {
    const s = this.spec;
    const f = s.freq;
    let wx = x;
    let wz = z;
    if (s.warp > 0) {
      wx += (fbm(x * f * 0.6 + 17, z * f * 0.6 - 5, s.seed + 101, 3) - 0.5) * 2 * s.warp * 140;
      wz += (fbm(x * f * 0.6 - 31, z * f * 0.6 + 9, s.seed + 102, 3) - 0.5) * 2 * s.warp * 140;
    }
    const base = fbm(wx * f, wz * f, s.seed, s.octaves, 2, 0.5, 0);
    const ridge = fbm(wx * f * 0.7, wz * f * 0.7, s.seed + 7, s.octaves, 2, 0.52, 1);
    const cont = fbm(wx * f * 0.25, wz * f * 0.25, s.seed + 55, 3);
    let shape = lerp(base, ridge, s.ridged);
    shape *= 0.4 + 0.9 * smoothstep(0.25, 0.75, cont);
    return (shape - 0.3) * s.amp;
  }

  temperature(x: number, z: number, y: number): number {
    const s = this.spec;
    const n = fbm(x * s.freq * 0.15 + 3, z * s.freq * 0.15 - 8, s.seed + 9, 3);
    return clamp01(s.temperature + (n - 0.5) * 0.7 - Math.max(0, y - s.sea) * 0.0085);
  }

  moisture(x: number, z: number): number {
    const s = this.spec;
    const n = fbm(x * s.freq * 0.3 - 5, z * s.freq * 0.3 + 11, s.seed + 21, 3);
    return clamp01(s.moisture + (n - 0.5) * 0.9);
  }

  biome(x: number, z: number): Biome {
    const y = this.height(x, z);
    const s = this.spec;
    if (y < s.sea - 0.3) return "ocean";
    if (y < s.sea + 2.2) return "beach";
    const t = this.temperature(x, z, y);
    const m = this.moisture(x, z);
    if (y > s.sea + s.amp * 0.5) return "alpine";
    if (t < 0.28) return "tundra";
    if (t > 0.68 && m < 0.38) return "desert";
    if (m > 0.52) return "forest";
    return "meadow";
  }

  /** a dry spot near the origin to spawn on */
  spawn(): { x: number; z: number } {
    const s = this.spec;
    for (let r = 0; r < 600; r += 8) {
      for (let a = 0; a < 16; a++) {
        const x = Math.cos((a / 16) * Math.PI * 2) * r;
        const z = Math.sin((a / 16) * Math.PI * 2) * r;
        const y = this.height(x, z);
        if (y > s.sea + 3 && y < s.sea + s.amp * 0.4) return { x, z };
      }
    }
    return { x: 0, z: 0 };
  }

  /** splat weights [grass, rock, sand, snow] */
  splat(x: number, z: number, y: number, ny: number, out: number[]) {
    const s = this.spec;
    const t = this.temperature(x, z, y);
    const m = this.moisture(x, z);
    const slope = 1 - ny;
    let sand = smoothstep(s.sea + 3.2, s.sea + 0.4, y);
    if (t > 0.68 && m < 0.4) sand = Math.max(sand, 0.85);
    const snow = smoothstep(0.3, 0.2, t) * smoothstep(s.sea + 1, s.sea + 6, y);
    let rock = smoothstep(0.2, 0.46, slope) + smoothstep(s.amp * 0.45, s.amp * 0.7, y - s.sea) * 0.6;
    rock = clamp01(rock);
    let grass = Math.max(0.0001, 1 - sand - snow - rock);
    const sum = grass + rock + sand + snow;
    out[0] = grass / sum;
    out[1] = rock / sum;
    out[2] = sand / sum;
    out[3] = snow / sum;
  }
}
