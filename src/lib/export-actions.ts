"use client";
/**
 * Экспорт результатов лаборатории в файлы.
 *
 * Связывает чистые преобразователи `@/kernel/export` (STL/OBJ), three.js (glTF) и
 * скачивание в браузере. Панели вызывают одну функцию и показывают её сообщение.
 * Формат и приём обмена опытом с `mega.lab.proto-1` (`src/lib/export-actions.ts`):
 * мм из контракта `mesh/1` попадают в STL/OBJ без масштабирования, имена файлов — ASCII.
 */
import { exportFileName, meshToOBJ, meshToSTL, sceneToOBJ, sceneToSTL, sceneTriangleCount, triangleCount } from "@/kernel/export";
import type { MeshSpec, SceneSpec, Value } from "@/kernel/types";
import type { Texture } from "three";
import { downloadBytes, downloadText } from "./download";
import { optimizeGLB } from "./optimize-gltf";

export type ExportFormat = "stl" | "obj" | "gltf";

export interface ExportResult {
  ok: boolean;
  filename?: string;
  bytes?: number;
  triangles?: number;
  /** Готовая строка для тоста; английская, как остальной интерфейс. */
  message: string;
}

const isMesh = (value: Value | undefined): value is MeshSpec =>
  !!value && typeof value === "object" && "designation" in value && "geometry" in value;

const isScene = (value: Value | undefined): value is SceneSpec =>
  !!value && typeof value === "object" && "objects" in value && Array.isArray((value as SceneSpec).objects);

/** Можно ли что-то скачать из результата узла. FX-сцены без мешей не экспортируются. */
export function supportsExport(value: Value | undefined): boolean {
  if (isMesh(value)) return true;
  return isScene(value) && value.objects.length > 0;
}

export function trianglesOf(value: Value | undefined): number {
  if (isMesh(value)) return triangleCount(value);
  if (isScene(value)) return sceneTriangleCount(value);
  return 0;
}

/** Общее число треугольников, доступное для показа в кнопке. */
export function exportSummary(value: Value | undefined): string {
  if (isMesh(value)) return `${value.designation} · ${triangleCount(value).toLocaleString("en")} △`;
  if (isScene(value)) return `${value.objects.length} objects · ${sceneTriangleCount(value).toLocaleString("en")} △`;
  return "";
}

/** STL (бинарный) или OBJ из результата узла `mesh/1` / `scene/1`. */
export function exportValue(value: Value | undefined, name: string, format: "stl" | "obj"): ExportResult {
  if (!supportsExport(value)) return { ok: false, message: "nothing to export: select a mesh or a scene node" };
  const triangles = trianglesOf(value);

  if (format === "stl") {
    const bytes = isMesh(value) ? meshToSTL(value, name) : sceneToSTL(value as SceneSpec, name);
    const filename = exportFileName(name, "stl");
    downloadBytes(filename, bytes, "model/stl");
    return { ok: true, filename, bytes: bytes.byteLength, triangles, message: `downloaded ${filename} · ${triangles.toLocaleString("en")} △` };
  }

  const text = isMesh(value) ? meshToOBJ(value, name) : sceneToOBJ(value as SceneSpec, name);
  const filename = exportFileName(name, "obj");
  downloadText(filename, text, "model/obj");
  return { ok: true, filename, bytes: text.length, triangles, message: `downloaded ${filename} · ${triangles.toLocaleString("en")} △` };
}

/**
 * glTF (GLB) из построенной three.js-сцены панели 3D.
 * Клонируем дерево и убираем то, что glTF не умеет: частицы, спрайты, линии.
 */
export async function exportGLTF(source: unknown, name: string): Promise<ExportResult> {
  try {
    const THREE = await import("three");
    const { GLTFExporter } = await import("three/examples/jsm/exporters/GLTFExporter.js");
    const root = source as InstanceType<typeof THREE.Object3D> | null;
    if (!root || !("isObject3D" in root)) return { ok: false, message: "no built scene to export as glTF" };

    const clone = root.clone(true);
    const asCanvasTexture = (texture: InstanceType<typeof THREE.Texture>) => {
      const image = texture.image as { data?: ArrayLike<number>; width?: number; height?: number };
      if (!image.data || !image.width || !image.height) return texture.clone();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("canvas 2D context unavailable for texture export");
      const pixels = new Uint8ClampedArray(image.width * image.height * 4);
      for (let i = 0; i < pixels.length; i++) pixels[i] = image.data[i] ?? 0;
      context.putImageData(new ImageData(pixels, image.width, image.height), 0, 0);
      const output = new THREE.CanvasTexture(canvas);
      output.copy(texture as Texture<HTMLCanvasElement>);
      output.image = canvas;
      output.needsUpdate = true;
      return output;
    };
    const drop: InstanceType<typeof THREE.Object3D>[] = [];
    clone.traverse((object) => {
      const renderable = object as InstanceType<typeof THREE.Mesh>;
      if (renderable.isMesh) {
        const materials = Array.isArray(renderable.material) ? renderable.material : [renderable.material];
        const exportMaterials = materials.map((material) => {
          const copy = material.clone();
          const standard = copy as InstanceType<typeof THREE.MeshStandardMaterial>;
          for (const key of ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap", "alphaMap"] as const) {
            if (standard[key]) standard[key] = asCanvasTexture(standard[key]);
          }
          return copy;
        });
        renderable.material = Array.isArray(renderable.material) ? exportMaterials : exportMaterials[0];
      }
      const flags = object as unknown as { isPoints?: boolean; isSprite?: boolean; isLine?: boolean };
      if (flags.isPoints || flags.isSprite || flags.isLine) drop.push(object);
    });
    for (const object of drop) object.parent?.remove(object);

    const exporter = new GLTFExporter();
    const binary = (await exporter.parseAsync(clone, { binary: true })) as ArrayBuffer;
    let output: Uint8Array<ArrayBufferLike> = new Uint8Array(binary);
    let optimizationSkipped = false;
    try {
      output = await optimizeGLB(output);
    } catch {
      optimizationSkipped = true;
    }
    const filename = exportFileName(name, "glb");
    downloadBytes(filename, output.slice().buffer as ArrayBuffer, "model/gltf-binary");
    const savedPercent = binary.byteLength ? Math.round((1 - output.byteLength / binary.byteLength) * 100) : 0;
    const sizeNote = optimizationSkipped ? " · optimization skipped" : savedPercent > 0 ? ` · ${savedPercent}% smaller` : " · optimized";
    return {
      ok: true,
      filename,
      bytes: output.byteLength,
      message: `downloaded ${filename} · ${Math.round(output.byteLength / 1024)} KB${sizeNote}`,
    };
  } catch (error) {
    return { ok: false, message: `glTF failed: ${error instanceof Error ? error.message : String(error)}` };
  }
}
