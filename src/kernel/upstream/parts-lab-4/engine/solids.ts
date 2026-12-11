import { BufferAttribute, BufferGeometry, ShapeUtils, Vector2 } from "three";
import { Brush, Evaluator, ADDITION, SUBTRACTION, INTERSECTION } from "three-bvh-csg";
import { MeshBuilder, MeshData, healTJunctions, mergeMeshes, orient } from "./mesh";
import { cleanLoop, polygonArea, V2 } from "./path2d";

/** Тело вращения: замкнутый профиль (r, z) вокруг оси Z */
export function revolve(profileIn: V2[], seg: number): MeshData {
  const prof = cleanLoop(
    profileIn.map(([r, z]) => [Math.max(0, r), z] as V2),
    true,
    1e-9,
  );
  const n = prof.length;
  const b = new MeshBuilder();
  const ring: number[][] = prof.map(([r, z]) => {
    if (r < 1e-7) return [b.v(0, 0, z)];
    const a: number[] = [];
    for (let k = 0; k < seg; k++) {
      const th = (2 * Math.PI * k) / seg;
      a.push(b.v(r * Math.cos(th), r * Math.sin(th), z));
    }
    return a;
  });
  for (let i = 0; i < n; i++) {
    const A = ring[i],
      B = ring[(i + 1) % n];
    for (let k = 0; k < seg; k++) {
      const k2 = (k + 1) % seg;
      const a0 = A.length === 1 ? A[0] : A[k];
      const a1 = A.length === 1 ? A[0] : A[k2];
      const b0 = B.length === 1 ? B[0] : B[k];
      const b1 = B.length === 1 ? B[0] : B[k2];
      b.t(a0, b0, b1);
      b.t(a0, b1, a1);
    }
  }
  return orient(b.done());
}

/** Тело по сечениям: [{z, loops}] — одинаковая топология контуров в каждом сечении */
export function loft(secs: { z: number; loops: V2[][] }[]): MeshData {
  const S: V2[][][] = secs.map((sec) =>
    sec.loops.map((l, i) => {
      let p = cleanLoop(l, true, 1e-9);
      const a = polygonArea(p);
      if ((i === 0 && a < 0) || (i > 0 && a > 0)) p = p.slice().reverse();
      return p;
    }),
  );
  for (let i = 1; i < S.length; i++) {
    if (S[i].length !== S[0].length || S[i].some((l, k) => l.length !== S[0][k].length))
      throw new Error("loft: сечения имеют разную топологию контуров");
  }
  const b = new MeshBuilder();
  const rings: number[][][] = S.map((loops, si) => loops.map((l) => l.map(([x, y]) => b.v(x, y, secs[si].z))));
  for (let s = 0; s < S.length - 1; s++) {
    for (let li = 0; li < S[0].length; li++) {
      const n = S[0][li].length;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const A = rings[s][li][i],
          B = rings[s][li][j],
          C = rings[s + 1][li][j],
          D = rings[s + 1][li][i];
        b.t(A, B, C);
        b.t(A, C, D);
      }
    }
  }
  const cap = (si: number, up: boolean) => {
    const loops = S[si];
    const contour = loops[0].map(([x, y]) => new Vector2(x, y));
    const holes = loops.slice(1).map((l) => l.map(([x, y]) => new Vector2(x, y)));
    const flat: V2[] = [...loops[0], ...loops.slice(1).flat()];
    const ids = rings[si].flat();
    for (const [a, c, d] of ShapeUtils.triangulateShape(contour, holes)) {
      const area = (flat[c][0] - flat[a][0]) * (flat[d][1] - flat[a][1]) - (flat[d][0] - flat[a][0]) * (flat[c][1] - flat[a][1]);
      const ccw = area >= 0;
      if (ccw === up) b.t(ids[a], ids[c], ids[d]);
      else b.t(ids[a], ids[d], ids[c]);
    }
  };
  cap(S.length - 1, true);
  cap(0, false);
  return orient(b.done());
}

/** Призма / винтовая призма (twist, град на всю высоту) по контурам [внешний, ...отверстия] */
export function extrude(loops: V2[][], z0: number, z1: number, twistDeg = 0): MeshData {
  const slices = twistDeg === 0 ? 1 : Math.min(90, Math.max(2, Math.ceil(Math.abs(twistDeg) / 2.5)));
  const secs: { z: number; loops: V2[][] }[] = [];
  for (let s = 0; s <= slices; s++) {
    const t = s / slices;
    const ang = (twistDeg * t * Math.PI) / 180;
    const c = Math.cos(ang),
      sn = Math.sin(ang);
    secs.push({ z: z0 + (z1 - z0) * t, loops: loops.map((l) => l.map(([x, y]) => [x * c - y * sn, x * sn + y * c] as V2)) });
  }
  return loft(secs);
}

/* ------------------------------ CSG ------------------------------ */

const evaluator = new Evaluator();
evaluator.useGroups = false;
evaluator.attributes = ["position"];

function toBrush(m: MeshData): Brush {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(Float32Array.from(m.pos), 3));
  g.setIndex(new BufferAttribute(Uint32Array.from(m.idx), 1));
  const br = new Brush(g);
  br.updateMatrixWorld(true);
  return br;
}

function fromGeometry(g: BufferGeometry): MeshData {
  const pa = g.attributes.position;
  const pos = new Float64Array(pa.count * 3);
  for (let i = 0; i < pa.count; i++) {
    pos[3 * i] = pa.getX(i);
    pos[3 * i + 1] = pa.getY(i);
    pos[3 * i + 2] = pa.getZ(i);
  }
  let idx: Uint32Array;
  if (g.index) idx = Uint32Array.from(g.index.array as ArrayLike<number>);
  else {
    idx = new Uint32Array(pa.count);
    for (let i = 0; i < idx.length; i++) idx[i] = i;
  }
  return { pos, idx };
}

export type BoolOp = "union" | "subtract" | "intersect";

export const csgWarnings: string[] = [];

export function csg(op: BoolOp, a: MeshData, b: MeshData): MeshData {
  if (!a.idx.length) return op === "union" ? b : a;
  if (!b.idx.length) return a;
  try {
    const A = toBrush(a);
    const B = toBrush(b);
    const res = evaluator.evaluate(A, B, op === "union" ? ADDITION : op === "subtract" ? SUBTRACTION : INTERSECTION);
    const out = fromGeometry(res.geometry);
    res.geometry.dispose();
    A.geometry.dispose();
    B.geometry.dispose();
    return orient(healTJunctions(out));
  } catch (e) {
    csgWarnings.push(`CSG ${op}: ${(e as Error).message}`);
    return op === "union" ? mergeMeshes([a, b]) : a;
  }
}
