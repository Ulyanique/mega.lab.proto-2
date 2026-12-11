import * as THREE from "three";
import type { MaterialSpec, Tex } from "./types";
import { normalFromHeight } from "./texture";

const texCache = new WeakMap<Tex, Map<string, THREE.DataTexture>>();

export function texToThree(t: Tex, srgb: boolean, repeat = 1): THREE.DataTexture {
  let m = texCache.get(t);
  if (!m) {
    m = new Map();
    texCache.set(t, m);
  }
  const key = `${srgb ? "s" : "l"}${repeat}`;
  const hit = m.get(key);
  if (hit) return hit;
  const u8 = new Uint8Array(t.w * t.h * 4);
  for (let i = 0; i < u8.length; i++) {
    const v = t.data[i];
    u8[i] = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0;
  }
  const tex = new THREE.DataTexture(u8, t.w, t.h, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.repeat.set(repeat, repeat);
  tex.needsUpdate = true;
  m.set(key, tex);
  return tex;
}

const normalCache = new WeakMap<MaterialSpec, Tex>();
export function normalOf(spec: MaterialSpec): Tex | null {
  if (!spec.height) return null;
  let n = normalCache.get(spec);
  if (!n) {
    n = normalFromHeight(spec.height, spec.normalStrength);
    normalCache.set(spec, n);
  }
  return n;
}

const matCache = new WeakMap<MaterialSpec, Map<number, THREE.MeshStandardMaterial>>();

export function materialToThree(spec: MaterialSpec, repeat = 1): THREE.MeshStandardMaterial {
  let m = matCache.get(spec);
  if (!m) {
    m = new Map();
    matCache.set(spec, m);
  }
  const hit = m.get(repeat);
  if (hit) return hit;
  const normal = normalOf(spec);
  const mat = new THREE.MeshStandardMaterial({
    color: spec.albedo ? "#ffffff" : spec.color,
    map: spec.albedo ? texToThree(spec.albedo, true, repeat) : null,
    roughness: spec.roughnessTex ? 1 : spec.roughness,
    roughnessMap: spec.roughnessTex ? texToThree(spec.roughnessTex, false, repeat) : null,
    metalness: spec.metalness,
    normalMap: normal ? texToThree(normal, false, repeat) : null,
    emissive: spec.emissive,
    emissiveIntensity: spec.emissiveIntensity,
    side: THREE.DoubleSide,
  });
  if (normal) mat.normalScale.set(1, 1);
  m.set(repeat, mat);
  return mat;
}

export function defaultSteel(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: "#b9bcc2", metalness: 1, roughness: 0.38, side: THREE.DoubleSide });
}

/** Free GPU resources of a rendered group — geometries flagged `shared` belong to the kernel cache. */
export function disposeGroup(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry && !m.geometry.userData.shared) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    const list = Array.isArray(mat) ? mat : mat ? [mat] : [];
    for (const x of list) {
      const s = x as THREE.MeshStandardMaterial;
      for (const k of ["map", "roughnessMap", "normalMap"] as const) s[k]?.dispose();
      x.dispose();
    }
  });
}
