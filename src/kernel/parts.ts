import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { MeshSpec, Params } from "./types";

/**
 * ISO / DIN part generator (distilled from the parts.lab.* lineage).
 * Units: millimetres. Axis: Y. Origin: centre of the base. Closed-form mass (steel, 7.85 g/cm³).
 */

export const SIZES = ["M3", "M4", "M5", "M6", "M8", "M10", "M12", "M16", "M20", "M24"] as const;
const D = [3, 4, 5, 6, 8, 10, 12, 16, 20, 24];
const P = [0.5, 0.7, 0.8, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const S_AF = [5.5, 7, 8, 10, 13, 16, 18, 24, 30, 36];
const K_HEX = [2, 2.8, 3.5, 4, 5.3, 6.4, 7.5, 10, 12.5, 15];
const M_NUT = [2.4, 3.2, 4.7, 5.2, 6.8, 8.4, 10.8, 14.8, 18, 21.5];
const DK_SOC = [5.5, 7, 8.5, 10, 13, 16, 18, 24, 30, 36];
const S_SOC = [2.5, 3, 4, 5, 6, 8, 10, 14, 17, 19];
const W_D1 = [3.2, 4.3, 5.3, 6.4, 8.4, 10.5, 13, 17, 21, 25];
const W_D2 = [7, 9, 10, 12, 16, 20, 24, 30, 37, 44];
const W_H = [0.5, 0.8, 1, 1.6, 1.6, 2, 2.5, 3, 3, 4];

export const BEARINGS: Record<string, [number, number, number]> = {
  "6000": [10, 26, 8],
  "6001": [12, 28, 8],
  "6002": [15, 32, 9],
  "6003": [17, 35, 10],
  "6004": [20, 42, 12],
  "6005": [25, 47, 12],
  "6200": [10, 30, 9],
  "6201": [12, 32, 10],
  "6202": [15, 35, 11],
  "6203": [17, 40, 12],
  "6204": [20, 47, 14],
  "6205": [25, 52, 15],
  "6206": [30, 62, 16],
  "6207": [35, 72, 17],
  "6208": [40, 80, 18],
  "6300": [10, 35, 11],
  "6302": [15, 42, 13],
  "6304": [20, 52, 15],
  "6305": [25, 62, 17],
};

export const STANDARDS = ["ISO 4017", "ISO 4014", "ISO 4762", "ISO 4032", "ISO 7089", "ISO 15", "ISO 3601", "ISO 53", "Spring"] as const;
const DENSITY = 7.85e-3; // g per mm³

const pi = Math.PI;

function threaded(d: number, pitch: number, L: number, y0 = 0): THREE.BufferGeometry {
  const r = d / 2;
  const depth = pitch * 0.55;
  const segU = 28;
  const segV = Math.min(520, Math.max(2, Math.ceil((L / pitch) * 9)));
  const pos: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= segV; j++) {
    const z = (j / segV) * L;
    for (let i = 0; i <= segU; i++) {
      const th = (i / segU) * pi * 2;
      const phase = z / pitch - th / (pi * 2);
      const f = phase - Math.floor(phase);
      const tri = Math.abs(f - 0.5) * 2; // 0..1
      const tip = Math.min(1, z / (pitch * 1.4));
      const rr = (r - depth * Math.min(1, tri * 1.35)) * (0.82 + 0.18 * tip);
      pos.push(rr * Math.cos(th), y0 + z, rr * Math.sin(th));
    }
  }
  const row = segU + 1;
  for (let j = 0; j < segV; j++) {
    for (let i = 0; i < segU; i++) {
      const a = j * row + i;
      const b = (j + 1) * row + i;
      const c = a + 1;
      const e = b + 1;
      idx.push(a, b, c, c, b, e);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  // tip cap
  const cap = new THREE.CircleGeometry(r * 0.82 - depth * 0.4, 20);
  cap.rotateX(pi / 2);
  cap.translate(0, y0, 0);
  g.computeVertexNormals();
  return mergeAll([g, cap]);
}

function cyl(r: number, h: number, y: number, seg = 28, rTop = r): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, r, h, seg, 1);
  g.translate(0, y + h / 2, 0);
  return g;
}

function mergeAll(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared = list.map((g) => {
    const n = g.index ? g.toNonIndexed() : g.clone();
    n.deleteAttribute("uv");
    if (!n.getAttribute("normal")) n.computeVertexNormals();
    for (const k of Object.keys(n.attributes)) if (k !== "position" && k !== "normal") n.deleteAttribute(k);
    return n;
  });
  return mergeGeometries(prepared, false) ?? new THREE.BufferGeometry();
}

function hexShape(s: number): THREE.Shape {
  const R = s / Math.sqrt(3);
  const sh = new THREE.Shape();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * pi * 2;
    const x = R * Math.cos(a);
    const y = R * Math.sin(a);
    if (i === 0) sh.moveTo(x, y);
    else sh.lineTo(x, y);
  }
  sh.closePath();
  return sh;
}

function extrudeY(shape: THREE.Shape, depth: number, y: number, bevel = 0): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.6,
    bevelSegments: 1,
    curveSegments: 24,
  });
  g.rotateX(-pi / 2);
  g.translate(0, y, 0);
  return g;
}

function hexHead(s: number, k: number, y: number): THREE.BufferGeometry[] {
  const e = s / Math.cos(pi / 6);
  const g1 = cyl(e / 2, k * 0.78, y, 6);
  const g2 = new THREE.CylinderGeometry(s / 2, e / 2, k * 0.22, 6, 1);
  g2.translate(0, y + k * 0.78 + k * 0.11, 0);
  return [g1, g2];
}

function lathe(points: [number, number][], seg = 48): THREE.BufferGeometry {
  return new THREE.LatheGeometry(
    points.map(([x, y]) => new THREE.Vector2(x, y)),
    seg,
  );
}

function bearing(d: number, Do: number, B: number): { g: THREE.BufferGeometry; vol: number } {
  const H = (Do - d) / 2;
  const t = H * 0.2;
  const Dw = H * 0.6;
  const gr = Dw * 0.14;
  const Rp = (d + Do) / 4;
  const ri = d / 2;
  const ro = Do / 2;
  const inner = lathe([
    [ri, 0],
    [ri + t, 0],
    [ri + t, B * 0.3],
    [ri + t - gr, B * 0.5],
    [ri + t, B * 0.7],
    [ri + t, B],
    [ri, B],
    [ri, 0],
  ]);
  const outer = lathe([
    [ro - t, 0],
    [ro, 0],
    [ro, B],
    [ro - t, B],
    [ro - t, B * 0.7],
    [ro - t + gr, B * 0.5],
    [ro - t, B * 0.3],
    [ro - t, 0],
  ]);
  const parts = [inner, outer];
  const Z = Math.max(6, Math.min(16, Math.round((pi * 2 * Rp) / (Dw * 1.4))));
  for (let i = 0; i < Z; i++) {
    const a = (i / Z) * pi * 2;
    const b = new THREE.SphereGeometry(Dw / 2, 14, 10);
    b.translate(Rp * Math.cos(a), B / 2, Rp * Math.sin(a));
    parts.push(b);
  }
  const cage = new THREE.TorusGeometry(Rp, Dw * 0.13, 8, 48);
  cage.rotateX(pi / 2);
  cage.translate(0, B / 2, 0);
  parts.push(cage);
  const vol = pi * (ro * ro - ri * ri) * B * 0.38 + Z * (4 / 3) * pi * Math.pow(Dw / 2, 3);
  return { g: mergeAll(parts), vol };
}

function gear(m: number, z: number, w: number, bore: number): { g: THREE.BufferGeometry; vol: number } {
  const Rp = (m * z) / 2;
  const Ra = Rp + m;
  const Rf = Rp - 1.25 * m;
  const a = (pi * 2) / z;
  const sh = new THREE.Shape();
  let first = true;
  const pt = (R: number, th: number) => {
    const x = R * Math.cos(th);
    const y = R * Math.sin(th);
    if (first) {
      sh.moveTo(x, y);
      first = false;
    } else sh.lineTo(x, y);
  };
  for (let i = 0; i < z; i++) {
    const c = i * a;
    pt(Rf, c - 0.3 * a);
    pt(Rp, c - 0.24 * a);
    pt(Ra, c - 0.11 * a);
    pt(Ra, c + 0.11 * a);
    pt(Rp, c + 0.24 * a);
    pt(Rf, c + 0.3 * a);
    pt(Rf, c + 0.5 * a);
  }
  sh.closePath();
  const hole = new THREE.Path();
  hole.absarc(0, 0, Math.min(bore / 2, Rf * 0.6), 0, pi * 2, true);
  sh.holes.push(hole);
  return { g: extrudeY(sh, w, 0), vol: pi * Rp * Rp * w * 0.82 - pi * (bore / 2) ** 2 * w };
}

function spring(d: number, L: number): { g: THREE.BufferGeometry; vol: number } {
  const wire = d * 0.26;
  const R = d * 1.1;
  const turns = Math.max(3, L / (wire * 2.6));
  const pts: THREE.Vector3[] = [];
  const n = Math.round(turns * 20);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push(new THREE.Vector3(R * Math.cos(t * turns * pi * 2), wire / 2 + t * (L - wire), R * Math.sin(t * turns * pi * 2)));
  }
  const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, wire / 2, 8, false);
  return { g, vol: pi * (wire / 2) ** 2 * 2 * pi * R * turns };
}

function finalize(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  n.deleteAttribute("uv");
  const pos = n.getAttribute("position") as THREE.BufferAttribute;
  n.computeBoundingBox();
  const bb = n.boundingBox!;
  const dim = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z, 1e-3);
  const uv = new Float32Array(pos.count * 2);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    nrm.crossVectors(b.sub(a), c.sub(a));
    const ax = Math.abs(nrm.x);
    const ay = Math.abs(nrm.y);
    const az = Math.abs(nrm.z);
    for (let k = 0; k < 3; k++) {
      const x = pos.getX(i + k);
      const y = pos.getY(i + k);
      const z = pos.getZ(i + k);
      let u = x;
      let v = z;
      if (ax > ay && ax > az) {
        u = z;
        v = y;
      } else if (az > ay) {
        u = x;
        v = y;
      }
      uv[(i + k) * 2] = u / dim + 0.5;
      uv[(i + k) * 2 + 1] = v / dim + 0.5;
    }
  }
  n.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  n.computeBoundingBox();
  n.userData.shared = true;
  return n;
}

const cache = new Map<string, MeshSpec>();

export function buildPart(p: Params): MeshSpec {
  const std = String(p.std);
  const si = Math.max(0, SIZES.indexOf(String(p.size) as (typeof SIZES)[number]));
  const d = D[si];
  const L = Number(p.length) || 30;
  const key = JSON.stringify([std, si, L, p.bearing, p.teeth, p.module, p.width]);
  const hit = cache.get(key);
  if (hit) return hit;

  let geo: THREE.BufferGeometry;
  let vol = 0;
  let designation = "";

  switch (std) {
    case "ISO 4017":
    case "ISO 4014": {
      const full = std === "ISO 4017";
      const b = Math.min(L, 2 * d + 6);
      const parts: THREE.BufferGeometry[] = [];
      if (full) parts.push(threaded(d, P[si], L));
      else {
        parts.push(threaded(d, P[si], b));
        if (L > b) parts.push(cyl(d / 2, L - b, b, 24));
      }
      parts.push(...hexHead(S_AF[si], K_HEX[si], L));
      geo = mergeAll(parts);
      vol = 0.866 * S_AF[si] ** 2 * K_HEX[si] * 0.96 + pi * (d / 2) ** 2 * L * 0.82;
      designation = `${std} ${SIZES[si]}×${L}`;
      break;
    }
    case "ISO 4762": {
      const dk = DK_SOC[si];
      const k = d;
      const sr = S_SOC[si] / Math.cos(pi / 6) / 2;
      const head = lathe(
        [
          [0, L],
          [dk / 2, L],
          [dk / 2, L + k * 0.9],
          [dk / 2 - k * 0.07, L + k],
          [sr, L + k],
          [sr * 0.85, L + k - k * 0.5],
          [0, L + k - k * 0.5],
        ],
        32,
      );
      const bth = Math.min(L, 2 * d + 12);
      const parts = [head, threaded(d, P[si], bth)];
      if (L > bth) parts.push(cyl(d / 2, L - bth, bth, 24));
      geo = mergeAll(parts);
      vol = pi * (dk / 2) ** 2 * k - 0.866 * S_SOC[si] ** 2 * k * 0.5 + pi * (d / 2) ** 2 * L * 0.82;
      designation = `${std} ${SIZES[si]}×${L}`;
      break;
    }
    case "ISO 4032": {
      const sh = hexShape(S_AF[si]);
      const hole = new THREE.Path();
      hole.absarc(0, 0, d * 0.42, 0, pi * 2, true);
      sh.holes.push(hole);
      geo = mergeAll([extrudeY(sh, M_NUT[si], 0, M_NUT[si] * 0.04)]);
      vol = (0.866 * S_AF[si] ** 2 - pi * (d * 0.42) ** 2) * M_NUT[si];
      designation = `${std} ${SIZES[si]}`;
      break;
    }
    case "ISO 7089": {
      const sh = new THREE.Shape();
      sh.absarc(0, 0, W_D2[si] / 2, 0, pi * 2, false);
      const hole = new THREE.Path();
      hole.absarc(0, 0, W_D1[si] / 2, 0, pi * 2, true);
      sh.holes.push(hole);
      geo = mergeAll([extrudeY(sh, W_H[si], 0)]);
      vol = pi * ((W_D2[si] / 2) ** 2 - (W_D1[si] / 2) ** 2) * W_H[si];
      designation = `${std} ${SIZES[si]}`;
      break;
    }
    case "ISO 15": {
      const key6 = String(p.bearing) in BEARINGS ? String(p.bearing) : "6204";
      const [bd, bD, bB] = BEARINGS[key6];
      const r = bearing(bd, bD, bB);
      geo = r.g;
      vol = r.vol;
      designation = `ISO 15 · ${key6} (${bd}×${bD}×${bB})`;
      break;
    }
    case "ISO 3601": {
      const cs = Math.max(1, d * 0.35);
      const id = Math.max(3, L / 2);
      const g = new THREE.TorusGeometry((id + cs) / 2, cs / 2, 14, 48);
      g.rotateX(pi / 2);
      g.translate(0, cs / 2, 0);
      geo = mergeAll([g]);
      vol = 2 * pi * pi * ((id + cs) / 2) * (cs / 2) ** 2;
      designation = `ISO 3601 ${id.toFixed(1)}×${cs.toFixed(1)}`;
      break;
    }
    case "ISO 53": {
      const z = Math.max(8, Math.min(80, Math.round(Number(p.teeth) || 24)));
      const m = Number(p.module) || 2;
      const w = Number(p.width) || 12;
      const r = gear(m, z, w, d * 1.2);
      geo = mergeAll([r.g]);
      vol = r.vol;
      designation = `ISO 53 m${m} z${z} ×${w}`;
      break;
    }
    default: {
      const r = spring(d, L);
      geo = mergeAll([r.g]);
      vol = r.vol;
      designation = `Spring ⌀${(d * 2.2).toFixed(0)}×${L}`;
    }
  }

  const g = finalize(geo);
  const bb = g.boundingBox!;
  const spec: MeshSpec = {
    designation,
    family: std,
    geometry: g,
    size: [bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z],
    massG: Math.max(0, vol * DENSITY),
  };
  if (cache.size > 80) cache.clear();
  cache.set(key, spec);
  return spec;
}
