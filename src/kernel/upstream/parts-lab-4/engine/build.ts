import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { ev, evNum, evaluate, template, Scope, setTableResolver } from "./expr";
import {
  BBox,
  MeshData,
  bboxOf,
  emptyMesh,
  mergeMeshes,
  signedVolume,
  transformBox,
  transformMesh,
  triCount,
  unionBox,
} from "./mesh";
import { buildLoops, buildPath } from "./path2d";
import { csg, csgWarnings, extrude, loft, revolve } from "./solids";
import { buildThread, ThreadSpec } from "./thread";

/* ------------------------------------------------------------------ */
/*  Типы каталога                                                       */
/* ------------------------------------------------------------------ */

export interface Table {
  id: string;
  title?: string;
  source?: string;
  cols: string[];
  rows: Record<string, any[]>;
}
export interface MaterialDef {
  name: string;
  color: string;
  metalness: number;
  roughness: number;
  density: number; // кг/м³
  micro?: "turned" | "fine" | "none";
  clearcoat?: number;
  clearcoatRoughness?: number;
  sheen?: number;
  family?: string;
}
export interface CategoryDef {
  id: string;
  name: string;
  children?: CategoryDef[];
}
export interface PartDef {
  id: string;
  kind: "part" | "assembly";
  category: string;
  name: { ru: string; en: string };
  designations: string[];
  description?: string;
  hidden?: boolean;
  tags?: string[];
  extends?: string;
  table?: { ref: string; key: string };
  params?: Record<string, any>;
  slots?: Record<string, { label: string; options: string[]; default: string }>;
  derive?: Record<string, any>;
  designation?: string;
  show?: { k?: string; expr?: string; label: string; unit?: string; prec?: number }[];
  bodies?: any[];
  components?: any[];
  [k: string]: any;
}
export interface Catalog {
  parts: Record<string, PartDef>;
  tables: Record<string, Table>;
  materials: Record<string, MaterialDef>;
  lists: Record<string, any>;
  categories: CategoryDef[];
}

function merge(base: any, over: any): any {
  if (over === null || typeof over !== "object" || Array.isArray(over)) return over;
  const out: any = { ...(base || {}) };
  for (const k of Object.keys(over)) {
    if (over[k] === null) delete out[k];
    else if (base && typeof base[k] === "object" && base[k] !== null && !Array.isArray(base[k]) && typeof over[k] === "object" && !Array.isArray(over[k]))
      out[k] = merge(base[k], over[k]);
    else out[k] = over[k];
  }
  return out;
}

export function buildCatalog(raw: {
  parts: any[];
  tables: any[];
  materials: Record<string, MaterialDef>;
  lists: Record<string, any>;
  categories: CategoryDef[];
}): Catalog {
  const rawById: Record<string, any> = {};
  for (const p of raw.parts) rawById[p.id] = p;
  const resolved: Record<string, PartDef> = {};
  const resolveOne = (id: string, stack: string[] = []): PartDef => {
    if (resolved[id]) return resolved[id];
    const r = rawById[id];
    if (!r) throw new Error(`extends: нет детали «${id}»`);
    if (stack.includes(id)) throw new Error("extends: циклическая ссылка " + [...stack, id].join(" → "));
    let out = r;
    if (r.extends) {
      const base = resolveOne(r.extends, [...stack, id]);
      const { extends: _e, ...rest } = r;
      out = merge(base, rest);
      out.id = r.id;
    }
    resolved[id] = out as PartDef;
    return resolved[id];
  };
  for (const id of Object.keys(rawById)) resolveOne(id);
  const tables: Record<string, Table> = {};
  for (const t of raw.tables) tables[t.id] = t;
  const cat: Catalog = { parts: resolved, tables, materials: raw.materials, lists: raw.lists, categories: raw.categories };
  setTableResolver((n) => tables[n]);
  return cat;
}

/* ------------------------------------------------------------------ */
/*  Разрешение параметров                                               */
/* ------------------------------------------------------------------ */

export interface ParamInfo {
  key: string;
  label: string;
  unit?: string;
  type: "select" | "number" | "toggle";
  value: any;
  options?: { v: any; l: string }[];
  min?: number;
  max?: number;
  step?: number;
  hidden?: boolean;
  hint?: string;
}
export interface SlotInfo {
  key: string;
  label: string;
  options: string[];
  value: string;
}
export interface ShowRow {
  label: string;
  value: string;
  unit?: string;
}
export interface Resolved {
  scope: Scope;
  params: ParamInfo[];
  slots: SlotInfo[];
  values: Record<string, any>;
  slotVals: Record<string, string>;
  designation: string;
  show: ShowRow[];
  error?: string;
}

const fmtNum = (v: number, prec = 3) => String(parseFloat(v.toFixed(prec)));

export function resolve(def: PartDef, cat: Catalog, userValues: Record<string, any>, userSlots: Record<string, string>): Resolved {
  const scope: Scope = { ...cat.lists };
  const params: ParamInfo[] = [];
  const values: Record<string, any> = {};
  const slotVals: Record<string, string> = {};
  const slots: SlotInfo[] = [];
  try {
    const table = def.table ? cat.tables[def.table.ref] : null;
    if (def.table && !table) throw new Error(`Нет таблицы «${def.table.ref}»`);
    const keys = Object.keys(def.params || {});
    if (table && def.table && !keys.includes(def.table.key)) keys.unshift(def.table.key);
    for (const key of keys) {
      const spec = (def.params || {})[key] || {};
      const isKey = !!table && def.table!.key === key;
      let value = userValues[key] !== undefined ? userValues[key] : spec.default;
      const info: ParamInfo = { key, label: spec.label || key, unit: spec.unit, type: spec.type || "select", value, hint: spec.hint };
      if (spec.if !== undefined) info.hidden = !ev(spec.if, scope);
      if (isKey) {
        const rows = Object.keys(table!.rows);
        info.type = "select";
        info.label = spec.label || "Типоразмер";
        info.options = rows.map((r) => ({ v: r, l: r }));
        if (!rows.includes(String(value))) value = rows.includes(String(spec.default)) ? spec.default : rows[0];
        scope[key] = value;
        const row = table!.rows[String(value)];
        table!.cols.forEach((c, i) => (scope[c] = row[i]));
      } else if (info.type === "select") {
        let opts: { v: any; l: string }[];
        if (spec.values) opts = (ev(spec.values, scope) as any[]).map((v) => ({ v, l: String(v) }));
        else opts = (spec.options || []).map((o: any) => (o !== null && typeof o === "object" ? o : { v: o, l: String(o) }));
        if (!opts.length) opts = [{ v: value, l: String(value) }];
        info.options = opts;
        if (!opts.some((o) => o.v === value)) {
          const nv = Number(value);
          if (Number.isFinite(nv) && opts.every((o) => typeof o.v === "number")) {
            value = opts.reduce((best, o) => (Math.abs(o.v - nv) < Math.abs(best.v - nv) ? o : best), opts[0]).v;
          } else value = opts[0].v;
        }
        scope[key] = value;
      } else if (info.type === "number") {
        const mn = spec.min != null ? evNum(spec.min, scope) : undefined;
        const mx = spec.max != null ? evNum(spec.max, scope) : undefined;
        let nv = Number(value);
        if (!Number.isFinite(nv)) nv = Number(ev(spec.default, scope));
        if (mn !== undefined) nv = Math.max(mn, nv);
        if (mx !== undefined) nv = Math.min(mx, nv);
        if (spec.step) nv = Math.round(nv / spec.step) * spec.step;
        nv = parseFloat(nv.toFixed(6));
        value = nv;
        info.min = mn;
        info.max = mx;
        info.step = spec.step;
        scope[key] = nv;
      } else {
        value = !!value;
        scope[key] = value;
      }
      info.value = value;
      values[key] = value;
      params.push(info);
    }
    for (const [sk, ss] of Object.entries(def.slots || {})) {
      let v = userSlots[sk] ?? ss.default;
      if (!ss.options.includes(v)) v = ss.default;
      slotVals[sk] = v;
      scope["mat_" + sk] = v;
      slots.push({ key: sk, label: ss.label, options: ss.options, value: v });
    }
    for (const [k, ex] of Object.entries(def.derive || {})) scope[k] = ev(ex, scope);
    const designation = def.designation ? template(def.designation, scope) : def.designations[0];
    const show: ShowRow[] = [];
    for (const r of def.show || []) {
      let v: any = r.expr ? evaluate(r.expr, scope) : scope[r.k as string];
      if (typeof v === "number") v = fmtNum(v, r.prec ?? 3);
      show.push({ label: r.label, value: String(v), unit: r.unit });
    }
    return { scope, params, slots, values, slotVals, designation, show };
  } catch (e) {
    return { scope, params, slots, values, slotVals, designation: def.designations[0], show: [], error: (e as Error).message };
  }
}

/* ------------------------------------------------------------------ */
/*  Генерация геометрии                                                 */
/* ------------------------------------------------------------------ */

export type Quality = "draft" | "standard" | "fine";
const QUALITY: Record<Quality, { seg: number; thread: number }> = {
  draft: { seg: 48, thread: 36 },
  standard: { seg: 96, thread: 60 },
  fine: { seg: 160, thread: 96 },
};

interface Ctx {
  scope: Scope;
  seg: number;
  thread: number;
}

const D2R = Math.PI / 180;

function matrixFrom(at: any, rot: any, scale: any, scope: Scope): Matrix4 | null {
  if (at == null && rot == null && scale == null) return null;
  const t = at != null ? (ev(at, scope) as number[]) : [0, 0, 0];
  const r = rot != null ? (ev(rot, scope) as number[]) : [0, 0, 0];
  let s: number[] = [1, 1, 1];
  if (scale != null) {
    const sv = ev(scale, scope);
    s = Array.isArray(sv) ? sv : [sv, sv, sv];
  }
  const m = new Matrix4();
  m.compose(new Vector3(t[0], t[1], t[2]), new Quaternion().setFromEuler(new Euler(r[0] * D2R, r[1] * D2R, r[2] * D2R, "XYZ")), new Vector3(s[0], s[1], s[2]));
  return m;
}

function evalNode(node: any, c: Ctx): MeshData {
  if (node.if !== undefined && !ev(node.if, c.scope)) return emptyMesh();
  const sc = c.scope;
  const seg = node.seg ? Math.round(evNum(node.seg, sc)) : c.seg;
  let m: MeshData;
  switch (node.type) {
    case "revolve": {
      const items = typeof node.profile === "string" ? (ev(node.profile, sc) as any[]) : node.profile;
      m = revolve(buildPath(items, sc, seg, true), seg);
      break;
    }
    case "extrude": {
      const loops = buildLoops(node.shape, sc, seg);
      m = extrude(loops, evNum(node.z0, sc, 0), evNum(node.z1, sc), evNum(node.twist, sc, 0));
      break;
    }
    case "loft": {
      const secs = (node.sections as any[]).map((sec) => ({ z: evNum(sec.z, sc), loops: buildLoops(sec.shape, sc, seg) }));
      m = loft(secs);
      break;
    }
    case "thread": {
      const pitch = evNum(node.pitch, sc);
      const z0 = evNum(node.z0, sc),
        z1 = evNum(node.z1, sc);
      let steps = node.steps ? Math.round(evNum(node.steps, sc)) : c.thread;
      const turns = Math.abs(z1 - z0) / pitch;
      if (turns * steps > 5200) steps = Math.max(24, Math.floor(5200 / turns));
      const spec: ThreadSpec = {
        major: evNum(node.major, sc),
        pitch,
        z0: Math.min(z0, z1),
        z1: Math.max(z0, z1),
        internal: !!node.internal,
        hand: (() => { const hv = node.hand != null ? ev(node.hand, sc) : 1; return hv === "left" || hv < 0 ? -1 : 1; })(),
        outer: node.outer != null ? evNum(node.outer, sc) : undefined,
        clip: node.clip ? (ev(node.clip, sc) as [number, number][]) : undefined,
        steps,
      };
      m = buildThread(spec);
      break;
    }
    case "union":
    case "subtract":
    case "intersect": {
      const kids = (node.children as any[]).map((k) => evalNode(k, c));
      let acc = kids[0] ?? emptyMesh();
      for (let i = 1; i < kids.length; i++) acc = csg(node.type, acc, kids[i]);
      m = acc;
      break;
    }
    case "merge": {
      m = mergeMeshes((node.children as any[]).map((k) => evalNode(k, c)));
      break;
    }
    case "pattern": {
      const child = evalNode(node.child, c);
      const pieces: MeshData[] = [];
      if (node.polar) {
        const count = Math.round(evNum(node.polar.count, sc));
        const total = evNum(node.polar.angle, sc, 360);
        const phase = evNum(node.polar.phase, sc, 0);
        const step = Math.abs(total) >= 360 ? total / count : count > 1 ? total / (count - 1) : 0;
        for (let i = 0; i < count; i++) {
          const q = new Matrix4().makeRotationZ((phase + i * step) * D2R);
          pieces.push(transformMesh(child, q));
        }
      } else if (node.linear) {
        const count = Math.round(evNum(node.linear.count, sc));
        const st = ev(node.linear.step, sc) as number[];
        for (let i = 0; i < count; i++) pieces.push(transformMesh(child, new Matrix4().makeTranslation(st[0] * i, st[1] * i, st[2] * i)));
      } else throw new Error("pattern: нужен polar или linear");
      m = mergeMeshes(pieces);
      break;
    }
    default:
      throw new Error("Неизвестный тип узла: " + node.type);
  }
  const mat = matrixFrom(node.at, node.rot, node.scale, sc);
  return mat ? transformMesh(m, mat) : m;
}

export interface BuiltBody {
  name: string;
  material: string;
  mesh: MeshData;
  volume: number; // мм³
  mass: number; // г
}
export interface BuiltPart {
  id: string;
  bodies: BuiltBody[];
  volume: number;
  mass: number;
  bbox: BBox | null;
}

function buildPartGeometry(def: PartDef, cat: Catalog, r: Resolved, quality: Quality, matOverride?: string): BuiltPart {
  const q = QUALITY[quality];
  const ctx: Ctx = { scope: r.scope, seg: q.seg, thread: q.thread };
  const bodies: BuiltBody[] = [];
  let bbox: BBox | null = null;
  for (const body of def.bodies || []) {
    if (body.if !== undefined && !ev(body.if, r.scope)) continue;
    let mesh: MeshData;
    try {
      mesh = evalNode(body.solid, ctx);
    } catch (e) {
      throw new Error(`[${def.id} / ${body.name}] ${(e as Error).message}`);
    }
    if (!mesh.idx.length) continue;
    const slot = body.material as string;
    const matId = matOverride ?? r.slotVals[slot] ?? (cat.materials[slot] ? slot : "steel_plain");
    const volume = Math.abs(signedVolume(mesh));
    const dens = cat.materials[matId]?.density ?? 7850;
    bodies.push({ name: body.name, material: matId, mesh, volume, mass: (volume * dens) / 1e6 });
    bbox = unionBox(bbox, bboxOf(mesh));
  }
  const volume = bodies.reduce((s, b) => s + b.volume, 0);
  const mass = bodies.reduce((s, b) => s + b.mass, 0);
  return { id: def.id, bodies, volume, mass, bbox };
}

export interface Instance {
  key: string;
  group: string;
  name: string;
  partId: string;
  part: BuiltPart;
  matrix: Matrix4;
  explode: [number, number, number];
  radial: number;
}
export interface BuildResult {
  id: string;
  resolved: Resolved;
  instances: Instance[];
  mass: number;
  volume: number;
  bbox: BBox | null;
  warnings: string[];
  ms: number;
  triangles: number;
}

export function buildEntry(
  def: PartDef,
  cat: Catalog,
  values: Record<string, any>,
  slots: Record<string, string>,
  quality: Quality,
): BuildResult {
  const t0 = performance.now();
  csgWarnings.length = 0;
  const resolved = resolve(def, cat, values, slots);
  if (resolved.error) throw new Error(resolved.error);
  const instances: Instance[] = [];
  if (def.kind === "assembly") {
    const cache = new Map<string, BuiltPart>();
    for (const comp of def.components || []) {
      if (comp.if !== undefined && !ev(comp.if, resolved.scope)) continue;
      const pd = cat.parts[comp.ref];
      if (!pd) throw new Error(`Компонент: нет детали «${comp.ref}»`);
      const pv: Record<string, any> = {};
      for (const [k, v] of Object.entries(comp.params || {})) pv[k] = ev(v, resolved.scope);
      const cr = resolve(pd, cat, pv, {});
      if (cr.error) throw new Error(`[${comp.name}] ${cr.error}`);
      const matOverride = comp.material ? resolved.slotVals[comp.material] : undefined;
      const ck = comp.ref + "|" + JSON.stringify(pv) + "|" + (matOverride || "");
      let built = cache.get(ck);
      if (!built) {
        built = buildPartGeometry(pd, cat, cr, quality, matOverride);
        cache.set(ck, built);
      }
      const base = matrixFrom(comp.at, comp.rot, null, resolved.scope) ?? new Matrix4();
      const ex = (comp.explode ? ev(comp.explode, resolved.scope) : [0, 0, 0]) as [number, number, number];
      const radial = comp.explode_radial ? evNum(comp.explode_radial, resolved.scope) : 0;
      const gid = comp.id || comp.name;
      if (comp.pattern?.polar) {
        const count = Math.round(evNum(comp.pattern.polar.count, resolved.scope));
        const phase = evNum(comp.pattern.polar.phase, resolved.scope, 0);
        for (let i = 0; i < count; i++) {
          const rz = new Matrix4().makeRotationZ((phase + (360 * i) / count) * D2R);
          instances.push({
            key: `${gid}#${i}`,
            group: gid,
            name: comp.name,
            partId: comp.ref,
            part: built,
            matrix: rz.multiply(base),
            explode: ex,
            radial,
          });
        }
      } else {
        instances.push({ key: gid, group: gid, name: comp.name, partId: comp.ref, part: built, matrix: base, explode: ex, radial });
      }
    }
  } else {
    const built = buildPartGeometry(def, cat, resolved, quality);
    instances.push({ key: def.id, group: def.id, name: def.name.ru, partId: def.id, part: built, matrix: new Matrix4(), explode: [0, 0, 0], radial: 0 });
  }
  let bbox: BBox | null = null;
  let mass = 0,
    volume = 0;
  const seen = new Set<BuiltPart>();
  let triangles = 0;
  for (const ins of instances) {
    mass += ins.part.mass;
    volume += ins.part.volume;
    if (ins.part.bbox) bbox = unionBox(bbox, transformBox(ins.part.bbox, ins.matrix));
    if (!seen.has(ins.part)) {
      seen.add(ins.part);
      for (const b of ins.part.bodies) triangles += triCount(b.mesh);
    }
  }
  return {
    id: def.id,
    resolved,
    instances,
    mass,
    volume,
    bbox,
    warnings: [...csgWarnings],
    ms: performance.now() - t0,
    triangles,
  };
}
