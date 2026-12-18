/**
 * Экспорт результатов лаборатории в обменные форматы — без DOM и без сети.
 *
 * Обмен опытом с `Ulyanique/mega.lab.proto-1`: там проверенный экспорт (STL → 3D-печать,
 * OBJ → CAD/DCC) живёт в `src/lab/exporters.ts`. Здесь тот же приём адаптирован к нашему
 * контракту `mesh/1` и `scene/1`: на вход идут `MeshSpec` (мм, Y-up, origin в центре базы)
 * и `SceneSpec`, на выход — байты STL (бинарный) и текст OBJ.
 *
 * Всё — чистые функции: удобно покрывать тестами без three.js. Вызов three.js (glTF)
 * и скачивание файла живут в `src/lib/export-actions.ts`.
 */
import type { MeshSpec, ObjectSpec, SceneSpec } from "./types";

const MM_TO_M = 0.001;

/** Геометрия трёхмерных мешей: позиции/индексы читаются один раз. */
interface Triangles {
  positions: Float32Array;
  indices: Uint32Array;
}

function trianglesOf(mesh: MeshSpec): Triangles {
  const position = mesh.geometry.getAttribute("position");
  const index = mesh.geometry.getIndex();
  const positions = new Float32Array(position.array as ArrayLike<number>);
  const indices = index
    ? Uint32Array.from(index.array as ArrayLike<number>)
    : Uint32Array.from({ length: position.count }, (_unused, i) => i);
  return { positions, indices };
}

function fmt(n: number, digits = 5): string {
  const factor = 10 ** digits;
  const rounded = Math.round(n * factor) / factor;
  return Number.isFinite(rounded) ? String(rounded) : "0";
}

/** Имя объекта: кириллица транслитерируется, остальное чистится до `[a-z0-9._-]`. */
const TRANSLIT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y",
  к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f",
  х: "h", ц: "c", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

export function exportName(raw: string): string {
  const latin = raw
    .toLowerCase()
    .replace(/[а-яёъь]/g, (ch) => TRANSLIT[ch] ?? ch)
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return latin || "labs-hub";
}

/** Имя файла с расширением, пригодное для браузера и файловых систем. */
export function exportFileName(raw: string, ext: string): string {
  return `${exportName(raw || "labs-hub")}.${ext}`;
}

export function triangleCount(mesh: MeshSpec): number {
  return Math.floor(trianglesOf(mesh).indices.length / 3);
}

export function sceneTriangleCount(scene: SceneSpec): number {
  return scene.objects.reduce((sum, object) => sum + triangleCount(object.mesh), 0);
}

interface Placed {
  mesh: MeshSpec;
  position: [number, number, number];
  rotY: number;
  scale: number;
}

function objectsOf(scene: SceneSpec): Placed[] {
  return scene.objects.filter((object): object is ObjectSpec => Boolean(object?.mesh));
}

/** Бинарный STL: 80-байтный заголовок, затем треугольники по 50 байт (нормаль + 3 вершины + attr). */
export function meshToSTL(mesh: MeshSpec, name = "labs-hub"): ArrayBuffer {
  const { positions, indices } = trianglesOf(mesh);
  const tris = Math.floor(indices.length / 3);
  const buffer = new ArrayBuffer(84 + tris * 50);
  const view = new DataView(buffer);
  const header = `LABS.HUB ${name}`.slice(0, 80);
  for (let i = 0; i < header.length; i++) view.setUint8(i, header.charCodeAt(i) & 0x7f);
  view.setUint32(80, tris, true);

  // mesh/1 задан в миллиметрах; STL-конвенция — тоже мм, поэтому единицы не меняем.
  const a = [0, 0, 0];
  const b = [0, 0, 0];
  const c = [0, 0, 0];
  let offset = 84;
  for (let i = 0; i < indices.length; i += 3) {
    for (let axis = 0; axis < 3; axis++) {
      a[axis] = positions[indices[i] * 3 + axis];
      b[axis] = positions[indices[i + 1] * 3 + axis];
      c[axis] = positions[indices[i + 2] * 3 + axis];
    }
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    view.setFloat32(offset, nx / len, true);
    view.setFloat32(offset + 4, ny / len, true);
    view.setFloat32(offset + 8, nz / len, true);
    offset += 12;
    for (const vertex of [a, b, c]) {
      view.setFloat32(offset, vertex[0], true);
      view.setFloat32(offset + 4, vertex[1], true);
      view.setFloat32(offset + 8, vertex[2], true);
      offset += 12;
    }
    view.setUint16(offset, 0, true);
    offset += 2;
  }
  return buffer;
}

/** STL сцены: все объекты сливаются в один бинарный STL с учётом position/rotY/scale. */
export function sceneToSTL(scene: SceneSpec, name = "labs-hub"): ArrayBuffer {
  const objects = objectsOf(scene).map((object) => ({
    mesh: object.mesh,
    position: object.position,
    rotY: object.rotY,
    scale: object.scale,
  }));
  if (objects.length === 1) return meshToSTL(objects[0].mesh, name);
  if (objects.length === 0) {
    const buffer = new ArrayBuffer(84);
    return buffer;
  }

  const tris = objects.reduce((sum, object) => sum + triangleCount(object.mesh), 0);
  const buffer = new ArrayBuffer(84 + tris * 50);
  const view = new DataView(buffer);
  const header = `LABS.HUB ${name}`.slice(0, 80);
  for (let i = 0; i < header.length; i++) view.setUint8(i, header.charCodeAt(i) & 0x7f);
  view.setUint32(80, tris, true);

  let offset = 84;
  for (const { mesh, position, rotY, scale } of objects) {
    const vertices = placedVertices(mesh, position, rotY, scale);
    for (let i = 0; i < vertices.length; i += 9) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = vertices.subarray(i, i + 9);
      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = cx - ax, vy = cy - ay, vz = cz - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      view.setFloat32(offset, nx / len, true);
      view.setFloat32(offset + 4, ny / len, true);
      view.setFloat32(offset + 8, nz / len, true);
      offset += 12;
      for (const value of [ax, ay, az, bx, by, bz, cx, cy, cz]) {
        view.setFloat32(offset, value, true);
        offset += 4;
      }
      view.setUint16(offset, 0, true);
      offset += 2;
    }
  }
  return buffer;
}

/** Позиции треугольников меша после object/1 (position, rotY, scale). */
function placedVertices(mesh: MeshSpec, position: [number, number, number], rotY: number, scale: number): Float32Array {
  const { positions, indices } = trianglesOf(mesh);
  const out = new Float32Array(indices.length * 3);
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  for (let i = 0; i < indices.length; i++) {
    const x = positions[indices[i] * 3] * scale;
    const y = positions[indices[i] * 3 + 1] * scale;
    const z = positions[indices[i] * 3 + 2] * scale;
    out[i * 3] = x * cos + z * sin + position[0];
    out[i * 3 + 1] = y + position[1];
    out[i * 3 + 2] = -x * sin + z * cos + position[2];
  }
  return out;
}

/** OBJ одного меша: `v`/`vn`/`f`, индексация с 1. */
export function meshToOBJ(mesh: MeshSpec, name = "labs-hub"): string {
  return objectsToOBJ([{ mesh, position: [0, 0, 0], rotY: 0, scale: 1 }], name, false);
}

/** OBJ сцены: группы `o`/`g` по объектам, позиция/поворот/масштаб из `object/1`. */
export function sceneToOBJ(scene: SceneSpec, name = "labs-hub"): string {
  const objects = objectsOf(scene).map((object) => ({
    mesh: object.mesh,
    position: object.position,
    rotY: object.rotY,
    scale: object.scale,
  }));
  return objectsToOBJ(objects, name, true);
}

function objectsToOBJ(objects: Placed[], name: string, groups: boolean): string {
  const out: string[] = [
    "# LABS.HUB — scene export",
    "# units: millimetres · mesh/1 contract (Y-up, origin at the base centre)",
    `o ${exportName(name)}`,
  ];
  let vertexBase = 0;
  for (const { mesh, position, rotY, scale } of objects) {
    const { positions, indices } = trianglesOf(mesh);
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const count = positions.length / 3;
    const normals = mesh.geometry.getAttribute("normal");
    if (groups) out.push(`g ${exportName(mesh.designation)}`);
    for (let i = 0; i < count; i++) {
      const x = positions[i * 3] * scale;
      const y = positions[i * 3 + 1] * scale;
      const z = positions[i * 3 + 2] * scale;
      out.push(`v ${fmt(x * cos + z * sin + position[0])} ${fmt(y + position[1])} ${fmt(-x * sin + z * cos + position[2])}`);
    }
    if (normals) {
      for (let i = 0; i < count; i++) {
        const x = normals.getComponent(i, 0);
        const y = normals.getComponent(i, 1);
        const z = normals.getComponent(i, 2);
        out.push(`vn ${fmt(x * cos + z * sin)} ${fmt(y)} ${fmt(-x * sin + z * cos)}`);
      }
    }
    const hasNormal = Boolean(normals);
    for (let i = 0; i < indices.length; i += 3) {
      const faces = [0, 1, 2].map((k) => {
        const v = vertexBase + indices[i + k] + 1;
        return hasNormal ? `${v}//${v}` : `${v}`;
      });
      out.push(`f ${faces.join(" ")}`);
    }
    vertexBase += count;
  }
  return `${out.join("\n")}\n`;
}

/** Метры → миллиметры не нужны: контракт уже в мм; хелпер оставлен для будущих форматов в метрах. */
export const mmToMetres = (mm: number) => mm * MM_TO_M;
