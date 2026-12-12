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
import { downloadBytes, downloadText } from "./download";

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
    const drop: InstanceType<typeof THREE.Object3D>[] = [];
    clone.traverse((object) => {
      const renderable = object as InstanceType<typeof THREE.Mesh>;
      if (renderable.isMesh) {
        const materials = Array.isArray(renderable.material) ? renderable.material : [renderable.material];
        const exportMaterials = materials.map((material) => {
          const copy = material.clone();
          // Procedural previews use Three.js data-backed textures; GLTFExporter expects
          // CanvasImageSource and drawImage rejects those raw data objects. Keep material
          // colors and other scalar properties, but omit image maps from this export clone.
          if ("map" in copy) copy.map = null;
          if ("normalMap" in copy) copy.normalMap = null;
          if ("roughnessMap" in copy) copy.roughnessMap = null;
          if ("metalnessMap" in copy) copy.metalnessMap = null;
          if ("emissiveMap" in copy) copy.emissiveMap = null;
          if ("alphaMap" in copy) copy.alphaMap = null;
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
    const filename = exportFileName(name, "glb");
    downloadBytes(filename, binary, "model/gltf-binary");
    return { ok: true, filename, bytes: binary.byteLength, message: `downloaded ${filename} · ${Math.round(binary.byteLength / 1024)} KB` };
  } catch (error) {
    return { ok: false, message: `glTF failed: ${error instanceof Error ? error.message : String(error)}` };
  }
}
