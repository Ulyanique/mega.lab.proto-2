import * as THREE from "three";
import { gnoise } from "@/kernel/noise";
import type { Terrain } from "@/kernel/terrain";
import type { MaterialSpec } from "@/kernel/types";
import { texToThree } from "@/kernel/bridge";
import { constTex } from "@/kernel/texture";
import { presetMaterial } from "@/kernel/presets";

export const CHUNK = 48;
export const RES = 33;

let sharedIndex: THREE.BufferAttribute | null = null;
function indexAttr(): THREE.BufferAttribute {
  if (sharedIndex) return sharedIndex;
  const idx = new Uint16Array((RES - 1) * (RES - 1) * 6);
  let k = 0;
  for (let j = 0; j < RES - 1; j++) {
    for (let i = 0; i < RES - 1; i++) {
      const a = j * RES + i;
      const b = a + 1;
      const c = a + RES;
      const d = c + 1;
      idx[k++] = a;
      idx[k++] = c;
      idx[k++] = b;
      idx[k++] = b;
      idx[k++] = c;
      idx[k++] = d;
    }
  }
  sharedIndex = new THREE.BufferAttribute(idx, 1);
  return sharedIndex;
}

/** Terrain tile geometry: local positions (origin = chunk corner), smooth normals from the border-padded grid. */
export function buildChunkGeometry(t: Terrain, cx: number, cz: number): THREE.BufferGeometry {
  const ox = cx * CHUNK;
  const oz = cz * CHUNK;
  const step = CHUNK / (RES - 1);
  const G = RES + 2;
  const H = new Float32Array(G * G);
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) H[j * G + i] = t.height(ox + (i - 1) * step, oz + (j - 1) * step);

  const pos = new Float32Array(RES * RES * 3);
  const nor = new Float32Array(RES * RES * 3);
  const col = new Float32Array(RES * RES * 3);
  const spl = new Float32Array(RES * RES * 4);
  const w = [0, 0, 0, 0];
  const seed = t.spec.seed;
  for (let j = 0; j < RES; j++) {
    for (let i = 0; i < RES; i++) {
      const gi = i + 1;
      const gj = j + 1;
      const y = H[gj * G + gi];
      const dx = H[gj * G + gi - 1] - H[gj * G + gi + 1];
      const dz = H[(gj - 1) * G + gi] - H[(gj + 1) * G + gi];
      const inv = 1 / Math.sqrt(dx * dx + dz * dz + 4 * step * step);
      const k = j * RES + i;
      pos[k * 3] = i * step;
      pos[k * 3 + 1] = y;
      pos[k * 3 + 2] = j * step;
      nor[k * 3] = dx * inv;
      nor[k * 3 + 1] = 2 * step * inv;
      nor[k * 3 + 2] = dz * inv;
      const wx = ox + i * step;
      const wz = oz + j * step;
      t.splat(wx, wz, y, nor[k * 3 + 1], w);
      spl[k * 4] = w[0];
      spl[k * 4 + 1] = w[1];
      spl[k * 4 + 2] = w[2];
      spl[k * 4 + 3] = w[3];
      const c = 1 + 0.14 * gnoise(wx * 0.013, wz * 0.013, seed + 3);
      const warm = (t.temperature(wx, wz, y) - 0.5) * 0.12;
      col[k * 3] = c * (1 + warm);
      col[k * 3 + 1] = c;
      col[k * 3 + 2] = c * (1 - warm);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("splat", new THREE.BufferAttribute(spl, 4));
  g.setIndex(indexAttr());
  g.computeBoundingSphere();
  return g;
}

let matCounter = 0;
type Palette = { grass: MaterialSpec | null; rock: MaterialSpec | null; sand: MaterialSpec | null; snow: MaterialSpec | null };

const fallback: Partial<Record<keyof Palette, MaterialSpec>> = {};
function layer(key: keyof Palette, spec: MaterialSpec | null): MaterialSpec {
  if (spec) return spec;
  if (!fallback[key]) fallback[key] = presetMaterial(key, 128, 3);
  return fallback[key]!;
}

function layerTex(spec: MaterialSpec): THREE.Texture {
  return spec.albedo ? texToThree(spec.albedo, true) : texToThree(constTex(8, spec.color), true);
}

/** Four-layer splat material on world-space UVs (no seams between chunks). */
export function makeTerrainMaterial(p: Palette): THREE.MeshStandardMaterial {
  const specs = [layer("grass", p.grass), layer("rock", p.rock), layer("sand", p.sand), layer("snow", p.snow)];
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  const tex = specs.map(layerTex);
  const tile = new THREE.Vector4(specs[0].tiling, specs[1].tiling, specs[2].tiling, specs[3].tiling);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tG = { value: tex[0] };
    sh.uniforms.tR = { value: tex[1] };
    sh.uniforms.tS = { value: tex[2] };
    sh.uniforms.tN = { value: tex[3] };
    sh.uniforms.uTile = { value: tile };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 splat;\nvarying vec4 vSplat;\nvarying vec3 vWPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSplat = splat;\nvWPos = (modelMatrix * vec4(position, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec4 vSplat;\nvarying vec3 vWPos;\nuniform sampler2D tG;\nuniform sampler2D tR;\nuniform sampler2D tS;\nuniform sampler2D tN;\nuniform vec4 uTile;\n" +
          "vec3 lay(sampler2D t, float s) { vec2 p = vWPos.xz * s; return mix(texture2D(t, p).rgb, texture2D(t, p * 0.173 + vec2(0.37, 0.11)).rgb, 0.45); }",
      )
      .replace(
        "#include <map_fragment>",
        "vec3 alb = lay(tG, uTile.x) * vSplat.x + lay(tR, uTile.y) * vSplat.y + lay(tS, uTile.z) * vSplat.z + lay(tN, uTile.w) * vSplat.w;\ndiffuseColor.rgb *= alb;",
      );
  };
  const id = ++matCounter;
  mat.customProgramCacheKey = () => `lab-terrain-splat-${id}`;
  return mat;
}

export function avgColor(spec: MaterialSpec | null, def: string): THREE.Color {
  return new THREE.Color(spec?.color ?? def);
}
