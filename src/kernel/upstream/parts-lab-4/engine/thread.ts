import { MeshBuilder, MeshData, orient } from "./mesh";

/**
 * Винтовая резьба по основному профилю ISO 68-1 / ISO 262 (угол профиля 60°).
 *   H = (√3/2)·P,  глубина наружной резьбы по основному профилю 5H/8 + скругление впадины R ≥ H/6 (d3 = d − 1,2269·P).
 *   Внутренняя резьба: D1 = D − 1,0825·P, вершина профиля P/4, впадина P/8.
 *
 * Поверхность задана как r(θ, z) = f(z − hand·P·θ/2π). Для каждого азимута строится колонка
 * вершин в точных точках излома профиля, плоскости обреза z0/z1 попадают в колонку точно,
 * клип-огибающая (фаска торца/зенковка) вводится с точными точками пересечения. Соседние колонки
 * сшиваются «застёжкой» (zipper) — сетка герметична, торцы плоские и точные.
 */
export interface ThreadSpec {
  major: number; // наружная: диаметр вершин; внутренняя: диаметр впадин (D)
  pitch: number;
  z0: number;
  z1: number;
  internal: boolean;
  hand: number; // +1 правая, −1 левая
  outer?: number; // внутренняя: радиус наружной цилиндрической поверхности гильзы
  clip?: [number, number][]; // кусочно-линейная огибающая r(z): ограничивает сверху (наружная) / снизу (внутренняя)
  steps: number; // колонок на виток
}

const SQ3_2 = 0.8660254037844386;

function externalProfile(R: number, P: number) {
  const H = SQ3_2 * P;
  const rb = R - (17 * H) / 24;
  const rr = H / 6;
  const zs: number[] = [];
  const rs: number[] = [];
  const nArc = 4;
  for (let j = 0; j <= nArc; j++) {
    const a = ((-90 + (60 * j) / nArc) * Math.PI) / 180;
    zs.push(-P / 2 + rr * Math.cos(a));
    rs.push(rb + rr + rr * Math.sin(a));
  }
  zs.push(-P / 16, P / 16);
  rs.push(R, R);
  for (let j = 0; j <= nArc; j++) {
    const a = ((-150 + (60 * j) / nArc) * Math.PI) / 180;
    zs.push(P / 2 + rr * Math.cos(a));
    rs.push(rb + rr + rr * Math.sin(a));
  }
  return { zs, rs };
}

function internalProfile(R: number, P: number) {
  const H = SQ3_2 * P;
  const rc = R - (5 * H) / 8;
  return {
    zs: [-P / 2, (-3 * P) / 8, -P / 16, P / 16, (3 * P) / 8, P / 2],
    rs: [rc, rc, R, R, rc, rc],
  };
}

function evalProf(zs: number[], rs: number[], P: number, u: number): number {
  let t = u + P / 2;
  t -= P * Math.floor(t / P);
  const x = t - P / 2;
  let lo = 0,
    hi = zs.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (zs[mid] <= x) lo = mid;
    else hi = mid;
  }
  const a = zs[lo],
    b = zs[hi];
  const tt = b === a ? 0 : (x - a) / (b - a);
  return rs[lo] + (rs[hi] - rs[lo]) * Math.min(1, Math.max(0, tt));
}

export function buildThread(sp: ThreadSpec): MeshData {
  const P = sp.pitch;
  const R = sp.major / 2;
  const K = Math.max(12, Math.round(sp.steps));
  const { zs: pz, rs: pr } = sp.internal ? internalProfile(R, P) : externalProfile(R, P);
  const Ro = sp.outer ?? R;
  const { z0, z1 } = sp;
  const clip = sp.clip && sp.clip.length ? [...sp.clip].sort((a, b) => a[0] - b[0]) : null;

  const envAt = (z: number) => {
    const c = clip!;
    if (z <= c[0][0]) return c[0][1];
    if (z >= c[c.length - 1][0]) return c[c.length - 1][1];
    for (let i = 0; i < c.length - 1; i++) {
      if (z <= c[i + 1][0]) {
        const t = (z - c[i][0]) / (c[i + 1][0] - c[i][0] || 1);
        return c[i][1] + (c[i + 1][1] - c[i][1]) * t;
      }
    }
    return c[c.length - 1][1];
  };

  const clipZ: number[] = [];
  if (clip) {
    for (let i = 0; i < clip.length; i++) {
      clipZ.push(clip[i][0]);
      if (i < clip.length - 1 && Math.abs(clip[i + 1][1] - clip[i][1]) > 1e-9) {
        const n = Math.max(1, Math.ceil(Math.abs(clip[i + 1][0] - clip[i][0]) / (P / 6)));
        for (let k = 1; k < n; k++) clipZ.push(clip[i][0] + ((clip[i + 1][0] - clip[i][0]) * k) / n);
      }
    }
  }

  const raw = (z: number, ph: number) => evalProf(pz, pr, P, z - ph);
  const rad = (z: number, ph: number) => {
    const f = raw(z, ph);
    if (!clip) return sp.internal ? Math.min(Ro, f) : f;
    const e = envAt(z);
    return sp.internal ? Math.min(Ro, Math.max(f, e)) : Math.min(f, e);
  };
  const diffs = (z: number, ph: number): number[] => {
    if (!clip) return sp.internal ? [] : [];
    const f = raw(z, ph),
      e = envAt(z);
    return sp.internal ? [f - e, e - Ro] : [f - e];
  };

  const b = new MeshBuilder();
  type Col = { z: number[]; v: number[] };
  const cols: Col[] = [];
  const eps = 1e-7;

  for (let k = 0; k <= K; k++) {
    const th = (2 * Math.PI * k) / K;
    const ph = (sp.hand * P * k) / K;
    let zl: number[] = [z0, z1];
    const m0 = Math.floor((z0 - ph) / P) - 1;
    const m1 = Math.ceil((z1 - ph) / P) + 1;
    for (let m = m0; m <= m1; m++) {
      for (let j = 0; j < pz.length; j++) {
        const z = ph + m * P + pz[j];
        if (z > z0 + eps && z < z1 - eps) zl.push(z);
      }
    }
    for (const z of clipZ) if (z > z0 + eps && z < z1 - eps) zl.push(z);
    zl.sort((a, c) => a - c);
    // уникальные
    const u: number[] = [];
    for (const z of zl) if (!u.length || z - u[u.length - 1] > eps) u.push(z);
    zl = u;
    // точные пересечения с огибающей
    if (clip) {
      const extra: number[] = [];
      for (let i = 0; i < zl.length - 1; i++) {
        const da = diffs(zl[i], ph),
          db = diffs(zl[i + 1], ph);
        for (let q = 0; q < da.length; q++) {
          if ((da[q] > 1e-10 && db[q] < -1e-10) || (da[q] < -1e-10 && db[q] > 1e-10)) {
            const zc = zl[i] + ((zl[i + 1] - zl[i]) * da[q]) / (da[q] - db[q]);
            if (zc - zl[i] > eps && zl[i + 1] - zc > eps) extra.push(zc);
          }
        }
      }
      if (extra.length) {
        zl = zl.concat(extra).sort((a, c) => a - c);
        const u2: number[] = [];
        for (const z of zl) if (!u2.length || z - u2[u2.length - 1] > eps) u2.push(z);
        zl = u2;
      }
    }
    const cs = Math.cos(th),
      sn = Math.sin(th);
    const v = zl.map((z) => {
      const r = rad(z, ph);
      return b.v(r * cs, r * sn, z);
    });
    cols.push({ z: zl, v });
  }

  const zip = (A: Col, B: Col, flip: boolean) => {
    let i = 0,
      j = 0;
    const na = A.v.length,
      nb = B.v.length;
    while (i < na - 1 || j < nb - 1) {
      let advA: boolean;
      if (i >= na - 1) advA = false;
      else if (j >= nb - 1) advA = true;
      else advA = A.z[i + 1] <= B.z[j + 1];
      if (advA) {
        if (flip) b.t(A.v[i], A.v[i + 1], B.v[j]);
        else b.t(A.v[i], B.v[j], A.v[i + 1]);
        i++;
      } else {
        if (flip) b.t(A.v[i], B.v[j + 1], B.v[j]);
        else b.t(A.v[i], B.v[j], B.v[j + 1]);
        j++;
      }
    }
  };

  for (let k = 0; k < K; k++) zip(cols[k], cols[k + 1], sp.internal);

  if (!sp.internal) {
    const c0 = b.v(0, 0, z0);
    const c1 = b.v(0, 0, z1);
    for (let k = 0; k < K; k++) {
      const A = cols[k],
        B = cols[k + 1];
      b.t(c0, B.v[0], A.v[0]);
      b.t(c1, A.v[A.v.length - 1], B.v[B.v.length - 1]);
    }
  } else {
    const oA: number[] = [];
    const oB: number[] = [];
    for (let k = 0; k <= K; k++) {
      const th = (2 * Math.PI * k) / K;
      oA.push(b.v(Ro * Math.cos(th), Ro * Math.sin(th), z0));
      oB.push(b.v(Ro * Math.cos(th), Ro * Math.sin(th), z1));
    }
    for (let k = 0; k < K; k++) {
      // наружный цилиндр
      b.t(oA[k], oA[k + 1], oB[k]);
      b.t(oB[k], oA[k + 1], oB[k + 1]);
      // торцевые кольца
      const A = cols[k],
        B = cols[k + 1];
      const ia = A.v[0],
        ib = B.v[0];
      b.t(ia, oA[k + 1], oA[k]);
      b.t(ia, ib, oA[k + 1]);
      const ta = A.v[A.v.length - 1],
        tb = B.v[B.v.length - 1];
      b.t(ta, oB[k], oB[k + 1]);
      b.t(ta, oB[k + 1], tb);
    }
  }
  return orient(b.done());
}
