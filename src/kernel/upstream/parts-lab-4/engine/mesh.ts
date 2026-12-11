import { Matrix4 } from "three";

/** Индексированная треугольная сетка. Единицы — миллиметры, ось Z — вверх. */
export interface MeshData {
  pos: Float64Array;
  idx: Uint32Array;
}

export class MeshBuilder {
  pos: number[] = [];
  idx: number[] = [];
  v(x: number, y: number, z: number): number {
    this.pos.push(x, y, z);
    return this.pos.length / 3 - 1;
  }
  t(a: number, b: number, c: number) {
    if (a === b || b === c || a === c) return;
    this.idx.push(a, b, c);
  }
  done(): MeshData {
    return { pos: Float64Array.from(this.pos), idx: Uint32Array.from(this.idx) };
  }
}

export const emptyMesh = (): MeshData => ({ pos: new Float64Array(0), idx: new Uint32Array(0) });
export const triCount = (m: MeshData) => m.idx.length / 3;

export function signedVolume(m: MeshData): number {
  const p = m.pos;
  const ix = m.idx;
  let v = 0;
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i] * 3,
      b = ix[i + 1] * 3,
      c = ix[i + 2] * 3;
    v +=
      p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) -
      p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) +
      p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return v / 6;
}

export function surfaceArea(m: MeshData): number {
  const p = m.pos;
  const ix = m.idx;
  let s = 0;
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i] * 3,
      b = ix[i + 1] * 3,
      c = ix[i + 2] * 3;
    const ux = p[b] - p[a],
      uy = p[b + 1] - p[a + 1],
      uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a],
      vy = p[c + 1] - p[a + 1],
      vz = p[c + 2] - p[a + 2];
    s += 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  }
  return s;
}

export function flipMesh(m: MeshData): MeshData {
  const idx = new Uint32Array(m.idx.length);
  for (let i = 0; i < idx.length; i += 3) {
    idx[i] = m.idx[i];
    idx[i + 1] = m.idx[i + 2];
    idx[i + 2] = m.idx[i + 1];
  }
  return { pos: m.pos, idx };
}

/** Гарантирует внешние нормали (положительный объём) */
export function orient(m: MeshData): MeshData {
  return signedVolume(m) < 0 ? flipMesh(m) : m;
}

export function mergeMeshes(list: MeshData[]): MeshData {
  let np = 0,
    ni = 0;
  for (const m of list) {
    np += m.pos.length;
    ni += m.idx.length;
  }
  const pos = new Float64Array(np);
  const idx = new Uint32Array(ni);
  let po = 0,
    io = 0;
  for (const m of list) {
    const base = po / 3;
    pos.set(m.pos, po);
    for (let i = 0; i < m.idx.length; i++) idx[io + i] = m.idx[i] + base;
    po += m.pos.length;
    io += m.idx.length;
  }
  return { pos, idx };
}

export function transformMesh(m: MeshData, mat: Matrix4): MeshData {
  const e = mat.elements;
  const pos = new Float64Array(m.pos.length);
  for (let i = 0; i < m.pos.length; i += 3) {
    const x = m.pos[i],
      y = m.pos[i + 1],
      z = m.pos[i + 2];
    pos[i] = e[0] * x + e[4] * y + e[8] * z + e[12];
    pos[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    pos[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
  }
  const out = { pos, idx: m.idx };
  return mat.determinant() < 0 ? flipMesh(out) : out;
}

export interface BBox {
  min: [number, number, number];
  max: [number, number, number];
}

export function bboxOf(m: MeshData): BBox | null {
  if (!m.pos.length) return null;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.pos.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = m.pos[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  return { min, max };
}

export function unionBox(a: BBox | null, b: BBox | null): BBox | null {
  if (!a) return b;
  if (!b) return a;
  return {
    min: [Math.min(a.min[0], b.min[0]), Math.min(a.min[1], b.min[1]), Math.min(a.min[2], b.min[2])],
    max: [Math.max(a.max[0], b.max[0]), Math.max(a.max[1], b.max[1]), Math.max(a.max[2], b.max[2])],
  };
}

export function transformBox(b: BBox, mat: Matrix4): BBox {
  const e = mat.elements;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < 8; i++) {
    const x = i & 1 ? b.max[0] : b.min[0];
    const y = i & 2 ? b.max[1] : b.min[1];
    const z = i & 4 ? b.max[2] : b.min[2];
    const p = [
      e[0] * x + e[4] * y + e[8] * z + e[12],
      e[1] * x + e[5] * y + e[9] * z + e[13],
      e[2] * x + e[6] * y + e[10] * z + e[14],
    ];
    for (let k = 0; k < 3; k++) {
      if (p[k] < min[k]) min[k] = p[k];
      if (p[k] > max[k]) max[k] = p[k];
    }
  }
  return { min, max };
}

/* ------------------------------------------------------------------ */
/*  Нормали с порогом излома (crease) и бокс-проекция UV                */
/* ------------------------------------------------------------------ */

export interface RenderData {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
}

export function toRenderData(m: MeshData, creaseDeg = 32, uvScale = 0.12): RenderData {
  const P = m.pos;
  const I = m.idx;
  const nv = P.length / 3;
  const nt = I.length / 3;

  // 1. сварка вершин по координатам (допуск 1e-4 мм)
  const Q = 1e4;
  const weld = new Int32Array(nv);
  const map = new Map<string, number>();
  let wc = 0;
  for (let i = 0; i < nv; i++) {
    const k = Math.round(P[3 * i] * Q) + "," + Math.round(P[3 * i + 1] * Q) + "," + Math.round(P[3 * i + 2] * Q);
    let w = map.get(k);
    if (w === undefined) {
      w = wc++;
      map.set(k, w);
    }
    weld[i] = w;
  }

  // 2. грани: нормаль и площадь, отбрасываем вырожденные
  const valid: number[] = [];
  const fn = new Float64Array(nt * 3);
  const fa = new Float64Array(nt);
  for (let t = 0; t < nt; t++) {
    const a = I[3 * t] * 3,
      b = I[3 * t + 1] * 3,
      c = I[3 * t + 2] * 3;
    const ux = P[b] - P[a],
      uy = P[b + 1] - P[a + 1],
      uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a],
      vy = P[c + 1] - P[a + 1],
      vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) continue;
    const wa = weld[I[3 * t]],
      wb = weld[I[3 * t + 1]],
      wcc = weld[I[3 * t + 2]];
    if (wa === wb || wb === wcc || wa === wcc) continue;
    fn[3 * t] = nx / l;
    fn[3 * t + 1] = ny / l;
    fn[3 * t + 2] = nz / l;
    fa[t] = l * 0.5;
    valid.push(t);
  }

  // 3. CSR: грани, инцидентные сваренной вершине
  const cnt = new Int32Array(wc + 1);
  for (const t of valid) for (let k = 0; k < 3; k++) cnt[weld[I[3 * t + k]] + 1]++;
  for (let i = 0; i < wc; i++) cnt[i + 1] += cnt[i];
  const fill = cnt.slice(0, wc);
  const inc = new Int32Array(cnt[wc]);
  for (const t of valid) for (let k = 0; k < 3; k++) inc[fill[weld[I[3 * t + k]]]++] = t;

  const cosC = Math.cos((creaseDeg * Math.PI) / 180);
  const nOut = valid.length;
  const position = new Float32Array(nOut * 9);
  const normal = new Float32Array(nOut * 9);
  const uv = new Float32Array(nOut * 6);

  let o = 0;
  for (const t of valid) {
    const fx = fn[3 * t],
      fy = fn[3 * t + 1],
      fz = fn[3 * t + 2];
    // проекция UV по доминирующей оси нормали грани
    const ax = Math.abs(fx),
      ay = Math.abs(fy),
      az = Math.abs(fz);
    const mode = az >= ax && az >= ay ? 0 : ay >= ax ? 1 : 2;
    for (let k = 0; k < 3; k++) {
      const vi = I[3 * t + k];
      const w = weld[vi];
      let sx = 0,
        sy = 0,
        sz = 0;
      for (let q = cnt[w]; q < cnt[w + 1]; q++) {
        const g = inc[q];
        const d = fn[3 * g] * fx + fn[3 * g + 1] * fy + fn[3 * g + 2] * fz;
        if (d >= cosC) {
          const a = fa[g];
          sx += fn[3 * g] * a;
          sy += fn[3 * g + 1] * a;
          sz += fn[3 * g + 2] * a;
        }
      }
      const l = Math.hypot(sx, sy, sz);
      if (l > 1e-12) {
        sx /= l;
        sy /= l;
        sz /= l;
      } else {
        sx = fx;
        sy = fy;
        sz = fz;
      }
      const x = P[3 * vi],
        y = P[3 * vi + 1],
        z = P[3 * vi + 2];
      position[o * 9 + k * 3] = x;
      position[o * 9 + k * 3 + 1] = y;
      position[o * 9 + k * 3 + 2] = z;
      normal[o * 9 + k * 3] = sx;
      normal[o * 9 + k * 3 + 1] = sy;
      normal[o * 9 + k * 3 + 2] = sz;
      const u = mode === 0 ? x : mode === 1 ? x : y;
      const v = mode === 0 ? y : z;
      uv[o * 6 + k * 2] = u * uvScale;
      uv[o * 6 + k * 2 + 1] = v * uvScale;
    }
    o++;
  }
  return { position, normal, uv };
}

/** Проверка герметичности: число «открытых» и неманифолдных рёбер (для тестов) */
export function edgeReport(m: MeshData): { open: number; nonManifold: number; edges: number } {
  const P = m.pos;
  const Q = 1e4;
  const nv = P.length / 3;
  const weld = new Int32Array(nv);
  const map = new Map<string, number>();
  let wc = 0;
  for (let i = 0; i < nv; i++) {
    const k = Math.round(P[3 * i] * Q) + "," + Math.round(P[3 * i + 1] * Q) + "," + Math.round(P[3 * i + 2] * Q);
    let w = map.get(k);
    if (w === undefined) {
      w = wc++;
      map.set(k, w);
    }
    weld[i] = w;
  }
  const edges = new Map<number, number>();
  const key = (a: number, b: number) => a * 4294967 + b; // направленное ребро
  for (let t = 0; t < m.idx.length; t += 3) {
    const a = weld[m.idx[t]],
      b = weld[m.idx[t + 1]],
      c = weld[m.idx[t + 2]];
    if (a === b || b === c || a === c) continue;
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      const k = key(u, v);
      edges.set(k, (edges.get(k) || 0) + 1);
    }
  }
  let open = 0,
    nonManifold = 0;
  for (const [k, c] of edges) {
    const u = Math.floor(k / 4294967);
    const v = k - u * 4294967;
    const rev = edges.get(key(v, u)) || 0;
    if (c > 1) nonManifold++;
    if (rev === 0) open++;
  }
  return { open, nonManifold, edges: edges.size };
}

/**
 * Залечивание T-стыков после булевых операций: вершины, лежащие на «открытых» рёбрах,
 * вставляются в соседние треугольники. Возвращает сварную сетку.
 */
export function healTJunctions(m: MeshData, tol = 3e-4): MeshData {
  const P = m.pos;
  const Q = 1e4;
  const nv = P.length / 3;
  const weld = new Int32Array(nv);
  const map = new Map<string, number>();
  const wp: number[] = [];
  for (let i = 0; i < nv; i++) {
    const k = Math.round(P[3 * i] * Q) + "," + Math.round(P[3 * i + 1] * Q) + "," + Math.round(P[3 * i + 2] * Q);
    let w = map.get(k);
    if (w === undefined) {
      w = wp.length / 3;
      map.set(k, w);
      wp.push(P[3 * i], P[3 * i + 1], P[3 * i + 2]);
    }
    weld[i] = w;
  }
  const N = wp.length / 3 + 1;
  let tris: number[] = [];
  for (let t = 0; t < m.idx.length; t += 3) {
    const a = weld[m.idx[t]],
      b = weld[m.idx[t + 1]],
      c = weld[m.idx[t + 2]];
    if (a !== b && b !== c && a !== c) tris.push(a, b, c);
  }
  for (let pass = 0; pass < 6; pass++) {
    const nt = tris.length / 3;
    const ed = new Map<number, number>();
    for (let t = 0; t < nt; t++) {
      for (let e = 0; e < 3; e++) ed.set(tris[3 * t + e] * N + tris[3 * t + ((e + 1) % 3)], t * 3 + e);
    }
    const openE: number[] = []; // t*3+e
    const ov = new Set<number>();
    for (const [k, te] of ed) {
      const a = Math.floor(k / N),
        b = k - a * N;
      if (!ed.has(b * N + a)) {
        openE.push(te);
        ov.add(a);
        ov.add(b);
      }
    }
    if (!openE.length || ov.size > 60000) break;
    const ovl = Array.from(ov).sort((a, b) => wp[3 * a] - wp[3 * b]);
    const ox = ovl.map((v) => wp[3 * v]);
    const splits = new Map<number, number[]>(); // te → вершины
    for (const te of openE) {
      const t = Math.floor(te / 3),
        e = te % 3;
      const a = tris[3 * t + e],
        b = tris[3 * t + ((e + 1) % 3)];
      const ax = wp[3 * a],
        ay = wp[3 * a + 1],
        az = wp[3 * a + 2];
      const dx = wp[3 * b] - ax,
        dy = wp[3 * b + 1] - ay,
        dz = wp[3 * b + 2] - az;
      const L2 = dx * dx + dy * dy + dz * dz;
      const xlo = Math.min(ax, wp[3 * b]) - tol,
        xhi = Math.max(ax, wp[3 * b]) + tol;
      let lo = 0,
        hi = ox.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (ox[mid] < xlo) lo = mid + 1;
        else hi = mid;
      }
      const hits: [number, number][] = [];
      for (let q = lo; q < ovl.length && ox[q] <= xhi; q++) {
        const v = ovl[q];
        if (v === a || v === b) continue;
        const px = wp[3 * v] - ax,
          py = wp[3 * v + 1] - ay,
          pz = wp[3 * v + 2] - az;
        const s = (px * dx + py * dy + pz * dz) / L2;
        if (s <= 1e-6 || s >= 1 - 1e-6) continue;
        const qx = px - dx * s,
          qy = py - dy * s,
          qz = pz - dz * s;
        if (qx * qx + qy * qy + qz * qz < tol * tol) hits.push([s, v]);
      }
      if (hits.length) {
        hits.sort((u, v) => u[0] - v[0]);
        splits.set(te, hits.map((h) => h[1]));
      }
    }
    if (!splits.size) break;
    const out: number[] = [];
    const done = new Set<number>();
    for (const [te] of splits) done.add(Math.floor(te / 3));
    for (let t = 0; t < nt; t++) {
      if (!done.has(t)) {
        out.push(tris[3 * t], tris[3 * t + 1], tris[3 * t + 2]);
        continue;
      }
      // расщепляем по первому ребру с вершинами; остальные — на следующем проходе
      let te = -1;
      for (let e = 0; e < 3; e++) if (splits.has(t * 3 + e)) {
        te = t * 3 + e;
        break;
      }
      const e = te % 3;
      const a = tris[3 * t + e],
        b = tris[3 * t + ((e + 1) % 3)],
        c = tris[3 * t + ((e + 2) % 3)];
      const chain = [a, ...splits.get(te)!, b];
      for (let i = 0; i < chain.length - 1; i++) out.push(chain[i], chain[i + 1], c);
    }
    tris = out;
  }
  return { pos: Float64Array.from(wp), idx: Uint32Array.from(tris) };
}
