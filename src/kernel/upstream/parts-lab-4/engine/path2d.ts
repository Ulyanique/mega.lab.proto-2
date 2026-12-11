import { ev, evNum, Scope } from "./expr";

export type V2 = [number, number];

const D2R = Math.PI / 180;

/** число шагов дуги: 720/segFull градусов на шаг (96 → 7.5°) */
export function arcSteps(sweepDeg: number, segFull: number, R = 10): number {
  let n = Math.ceil(Math.abs(sweepDeg) / (720 / segFull));
  if (R < 0.8) n = Math.ceil(n * 0.6);
  return Math.max(2, n);
}

interface PN {
  x: number;
  y: number;
  r: number;
  c: number;
}

export function cleanLoop(pts: V2[], closed: boolean, eps = 1e-9): V2[] {
  const out: V2[] = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q || Math.abs(q[0] - p[0]) > eps || Math.abs(q[1] - p[1]) > eps) out.push(p);
  }
  if (closed) {
    while (out.length > 1) {
      const a = out[0],
        b = out[out.length - 1];
      if (Math.abs(a[0] - b[0]) <= eps && Math.abs(a[1] - b[1]) <= eps) out.pop();
      else break;
    }
  }
  return out;
}

function roundCorners(nodes: PN[], closed: boolean, segFull: number): V2[] {
  // убрать подряд идущие дубликаты, сохраняя скругление
  const nn: PN[] = [];
  for (const n of nodes) {
    const q = nn[nn.length - 1];
    if (q && Math.abs(q.x - n.x) < 1e-9 && Math.abs(q.y - n.y) < 1e-9) {
      q.r = Math.max(q.r, n.r);
      q.c = Math.max(q.c, n.c);
    } else nn.push({ ...n });
  }
  if (closed && nn.length > 1) {
    const a = nn[0],
      b = nn[nn.length - 1];
    if (Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9) {
      a.r = Math.max(a.r, b.r);
      a.c = Math.max(a.c, b.c);
      nn.pop();
    }
  }
  const n = nn.length;
  const out: V2[] = [];
  const rounded = (i: number) => nn[(i + n) % n].r > 0 || nn[(i + n) % n].c > 0;
  for (let i = 0; i < n; i++) {
    const nd = nn[i];
    const hasPrev = closed || i > 0;
    const hasNext = closed || i < n - 1;
    if ((nd.r > 0 || nd.c > 0) && hasPrev && hasNext) {
      const A = nn[(i - 1 + n) % n];
      const C = nn[(i + 1) % n];
      let ux = A.x - nd.x,
        uy = A.y - nd.y;
      let vx = C.x - nd.x,
        vy = C.y - nd.y;
      const lu = Math.hypot(ux, uy),
        lv = Math.hypot(vx, vy);
      if (lu < 1e-9 || lv < 1e-9) {
        out.push([nd.x, nd.y]);
        continue;
      }
      ux /= lu;
      uy /= lu;
      vx /= lv;
      vy /= lv;
      const phi = Math.acos(Math.max(-1, Math.min(1, ux * vx + uy * vy)));
      if (phi < 1e-3 || Math.abs(phi - Math.PI) < 1e-3) {
        out.push([nd.x, nd.y]);
        continue;
      }
      const lim = Math.min(lu * (rounded(i - 1) ? 0.5 : 1), lv * (rounded(i + 1) ? 0.5 : 1));
      if (nd.c > 0) {
        const t = Math.min(nd.c, lim);
        out.push([nd.x + ux * t, nd.y + uy * t], [nd.x + vx * t, nd.y + vy * t]);
      } else {
        let r = nd.r;
        let t = r / Math.tan(phi / 2);
        if (t > lim) {
          t = lim;
          r = t * Math.tan(phi / 2);
        }
        const t1: V2 = [nd.x + ux * t, nd.y + uy * t];
        const t2: V2 = [nd.x + vx * t, nd.y + vy * t];
        let bx = ux + vx,
          by = uy + vy;
        const bl = Math.hypot(bx, by);
        bx /= bl;
        by /= bl;
        const dist = r / Math.sin(phi / 2);
        const cx = nd.x + bx * dist,
          cy = nd.y + by * dist;
        const a1 = Math.atan2(t1[1] - cy, t1[0] - cx);
        const a2 = Math.atan2(t2[1] - cy, t2[0] - cx);
        let d = a2 - a1;
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d < -Math.PI) d += 2 * Math.PI;
        const steps = arcSteps((d * 180) / Math.PI, segFull, r);
        for (let k = 0; k <= steps; k++) {
          const a = a1 + (d * k) / steps;
          out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
        }
      }
    } else out.push([nd.x, nd.y]);
  }
  return cleanLoop(out, closed);
}

/**
 * Путь из JSON: элементы
 *   [x, y]  |  [x, y, r]  |  [x, y, r, c]   — вершина (r — радиус скругления, c — фаска)
 *   {p:[x,y], r, c}                          — то же объектом
 *   {arc:[cx, cy, R, a0°, a1°]}              — дуга (a1<a0 — по часовой)
 */
export function buildPath(items: any[], scope: Scope, segFull: number, closed: boolean): V2[] {
  const nodes: PN[] = [];
  for (const raw of items) {
    if (Array.isArray(raw)) {
      const e = raw.map((x) => ev(x, scope));
      nodes.push({ x: e[0], y: e[1], r: e[2] || 0, c: e[3] || 0 });
    } else if (raw && raw.arc) {
      const [cx, cy, R, a0, a1] = raw.arc.map((x: any) => ev(x, scope)) as number[];
      const n = arcSteps(a1 - a0, segFull, R);
      for (let k = 0; k <= n; k++) {
        const a = (a0 + ((a1 - a0) * k) / n) * D2R;
        nodes.push({ x: cx + R * Math.cos(a), y: cy + R * Math.sin(a), r: 0, c: 0 });
      }
    } else if (raw && raw.p) {
      const p = raw.p.map((x: any) => ev(x, scope));
      nodes.push({ x: p[0], y: p[1], r: evNum(raw.r, scope, 0), c: evNum(raw.c, scope, 0) });
    } else throw new Error("Неверный элемент пути: " + JSON.stringify(raw));
  }
  return roundCorners(nodes, closed, segFull);
}

export function polygonArea(p: V2[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i][0] * q[1] - q[0] * p[i][1];
  }
  return a / 2;
}

/* ------------------------------------------------------------------ */
/*  Формы (замкнутые контуры) для выдавливания                          */
/* ------------------------------------------------------------------ */

function xf(pts: V2[], at: V2 | null, rotDeg: number): V2[] {
  if (!at && !rotDeg) return pts;
  const c = Math.cos(rotDeg * D2R),
    s = Math.sin(rotDeg * D2R);
  return pts.map(([x, y]) => [x * c - y * s + (at ? at[0] : 0), x * s + y * c + (at ? at[1] : 0)] as V2);
}

function outline(sh: any, scope: Scope, segFull: number): V2[] {
  switch (sh.type) {
    case "circle": {
      const r = sh.r != null ? evNum(sh.r, scope) : evNum(sh.d, scope) / 2;
      const n = sh.seg ? evNum(sh.seg, scope) : segFull;
      const pts: V2[] = [];
      for (let i = 0; i < n; i++) pts.push([r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n)]);
      return pts;
    }
    case "polygon": {
      const n = evNum(sh.n, scope);
      const rc = sh.ac != null ? evNum(sh.ac, scope) / 2 : evNum(sh.af, scope) / 2 / Math.cos(Math.PI / n);
      const rot = evNum(sh.rot, scope, 0);
      const rr = evNum(sh.round, scope, 0);
      const nodes: PN[] = [];
      for (let i = 0; i < n; i++) {
        const a = (rot + (360 * i) / n) * D2R;
        nodes.push({ x: rc * Math.cos(a), y: rc * Math.sin(a), r: rr, c: 0 });
      }
      return roundCorners(nodes, true, segFull);
    }
    case "rect": {
      const w = evNum(sh.w, scope),
        h = evNum(sh.h, scope);
      const r = evNum(sh.r, scope, 0),
        c = evNum(sh.c, scope, 0);
      const nodes: PN[] = [
        { x: -w / 2, y: -h / 2, r, c },
        { x: w / 2, y: -h / 2, r, c },
        { x: w / 2, y: h / 2, r, c },
        { x: -w / 2, y: h / 2, r, c },
      ];
      return roundCorners(nodes, true, segFull);
    }
    case "slot": {
      // овал / шпонка: l — полная длина, w — ширина; ends: ["round"|"square", "round"|"square"]
      const l = evNum(sh.l, scope),
        w = evNum(sh.w, scope);
      const ends: string[] = typeof sh.ends === "string" ? (ev(sh.ends, scope) as string[]) : sh.ends || ["round", "round"];
      const hl = l / 2,
        hw = w / 2;
      const rl = ends[0] === "round",
        rr = ends[1] === "round";
      const na = Math.max(4, Math.ceil(180 / (720 / segFull)));
      const pts: V2[] = [];
      pts.push([-hl + (rl ? hw : 0), -hw]);
      if (rr) for (let i = 0; i <= na; i++) { const a = (-90 + (180 * i) / na) * D2R; pts.push([hl - hw + hw * Math.cos(a), hw * Math.sin(a)]); }
      else pts.push([hl, -hw], [hl, hw]);
      if (rl) for (let i = 0; i <= na; i++) { const a = (90 + (180 * i) / na) * D2R; pts.push([-hl + hw + hw * Math.cos(a), hw * Math.sin(a)]); }
      else pts.push([-hl, hw], [-hl, -hw]);
      return cleanLoop(pts, true);
    }
    case "path":
      return buildPath(sh.pts, scope, segFull, true);
    case "keyed_bore": {
      // отверстие со шпоночным пазом (ISO 773 / DIN 6885-1): d, b, t2 (от низа отверстия: d + t2)
      const d = evNum(sh.d, scope),
        b = evNum(sh.b, scope),
        t2 = evNum(sh.t2, scope);
      const R = d / 2,
        hb = b / 2;
      const yc = Math.sqrt(R * R - hb * hb);
      const top = R + t2;
      const pts: V2[] = [
        [hb, yc],
        [hb, top],
        [-hb, top],
        [-hb, yc],
      ];
      const a0 = Math.atan2(yc, -hb);
      const a1 = Math.atan2(yc, hb) + 2 * Math.PI;
      const n = Math.max(8, Math.ceil((segFull * (a1 - a0)) / (2 * Math.PI)));
      for (let i = 1; i < n; i++) {
        const a = a0 + ((a1 - a0) * i) / n;
        pts.push([R * Math.cos(a), R * Math.sin(a)]);
      }
      return pts;
    }
    case "gear":
      return gearOutline(sh, scope, segFull);
    default:
      throw new Error("Неизвестный тип формы: " + sh.type);
  }
}

/** Список контуров: [внешний, ...отверстия] */
export function buildLoops(sh: any, scope: Scope, segFull: number): V2[][] {
  const at = sh.at ? (ev(sh.at, scope) as V2) : null;
  const rot = evNum(sh.rot, scope, 0);
  const loops: V2[][] = [xf(outline(sh, scope, segFull), at, rot)];
  for (const h of sh.holes || []) {
    const hl = buildLoops(h, scope, segFull);
    loops.push(hl[0]);
  }
  return loops;
}

/* ------------------------------------------------------------------ */
/*  Эвольвентное зубчатое колесо (ISO 53 / ГОСТ 13755-81)               */
/* ------------------------------------------------------------------ */

function gearOutline(sh: any, scope: Scope, segFull: number): V2[] {
  const m = evNum(sh.m, scope);
  const z = Math.round(evNum(sh.z, scope));
  const alpha = evNum(sh.alpha, scope, 20) * D2R;
  const ha = evNum(sh.ha, scope, 1);
  const cc = evNum(sh.c, scope, 0.25);
  const x = evNum(sh.x, scope, 0);
  const beta = evNum(sh.beta, scope, 0) * D2R;
  const rhoF = evNum(sh.root_r, scope, 0.38) * m;
  const cb = Math.cos(beta);
  const alphaT = Math.atan(Math.tan(alpha) / cb);
  const r = (m / cb) * z / 2;
  const rb = r * Math.cos(alphaT);
  const ra = r + (ha + x) * m;
  const rf = r - (ha + cc - x) * m;
  const st = (Math.PI * m / 2 + 2 * x * m * Math.tan(alpha)) / cb;
  const psiP = st / (2 * r);
  const invA = Math.tan(alphaT) - alphaT;
  const psiOf = (xi: number) => psiP + invA - xi + Math.atan(xi); // ξ = tg α_ρ
  const rStart = Math.max(rb, rf);
  const xi0 = Math.sqrt(Math.max(0, (rStart / rb) ** 2 - 1));
  const xia = Math.sqrt((ra / rb) ** 2 - 1);
  const nF = Math.max(6, Math.round(segFull / 8));
  const fl: { rho: number; psi: number }[] = [];
  for (let i = 0; i <= nF; i++) {
    const xi = xi0 + ((xia - xi0) * i) / nF;
    fl.push({ rho: rb * Math.sqrt(1 + xi * xi), psi: psiOf(xi) });
  }
  const nodes: PN[] = [];
  const pol = (rho: number, a: number, rr = 0): PN => ({ x: rho * Math.cos(a), y: rho * Math.sin(a), r: rr, c: 0 });
  const pitchA = (2 * Math.PI) / z;
  const psiB = psiOf(0);
  for (let i = 0; i < z; i++) {
    const th = i * pitchA;
    // правый корневой угол
    if (rf < rb) {
      nodes.push(pol(rf, th - psiB, rhoF));
    } else {
      nodes.push(pol(fl[0].rho, th - fl[0].psi, rhoF));
    }
    const start = rf < rb ? 0 : 1;
    for (let k = start; k < fl.length; k++) nodes.push(pol(fl[k].rho, th - fl[k].psi));
    // головка
    const pa = fl[fl.length - 1].psi;
    const nt = 4;
    for (let k = 1; k < nt; k++) nodes.push(pol(ra, th - pa + (2 * pa * k) / nt));
    for (let k = fl.length - 1; k >= start; k--) nodes.push(pol(fl[k].rho, th + fl[k].psi));
    if (rf < rb) nodes.push(pol(rf, th + psiB, rhoF));
    else nodes.push({ ...pol(fl[0].rho, th + fl[0].psi, rhoF) });
    // дно впадины
    const aL = th + (rf < rb ? psiB : fl[0].psi);
    const aR = th + pitchA - (rf < rb ? psiB : fl[0].psi);
    const nr = 3;
    for (let k = 1; k < nr; k++) nodes.push(pol(rf, aL + ((aR - aL) * k) / nr));
  }
  // дубль корневого угла при rf>=rb: удалить повтор первой точки правого фланка
  return roundCorners(nodes, true, segFull);
}
