import type { Graph, Value } from "./types";
import type { GroupDefinition } from "./project";
import { expandGroups } from "./groups";
import { coerce } from "./nodes";

export interface EvalResult {
  out: Map<string, Record<string, Value>>;
  err: Map<string, string>;
  ms: number;
  rev: number;
}

let last: EvalResult = { out: new Map(), err: new Map(), ms: 0, rev: 0 };
const listeners = new Set<() => void>();
const cache = new Map<string, { sig: number; out: Record<string, Value> }>();
let timer: ReturnType<typeof setTimeout> | null = null;

export const getResult = () => last;
export function subscribeResult(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function hash(str: string, seed = 5381): number {
  let h = seed;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h) ^ str.charCodeAt(i);
  return h | 0;
}

export function evaluate(g: Graph, groups: GroupDefinition[] = []): EvalResult {
  const t0 = performance.now();
  let expanded: ReturnType<typeof expandGroups>;
  try {
    expanded = expandGroups(g, groups);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const groupNode = g.nodes.find((node) => node.type.startsWith("group:"));
    const result: EvalResult = { out: new Map(), err: new Map(groupNode ? [[groupNode.id, message]] : [["project", message]]), ms: performance.now() - t0, rev: last.rev + 1 };
    last = result;
    listeners.forEach((listener) => listener());
    return result;
  }
  const graph = expanded.graph;
  const nodeDefs = expanded.definitions;
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const incoming = new Map<string, typeof graph.edges>();
  for (const e of graph.edges) {
    const l = incoming.get(e.to) ?? [];
    l.push(e);
    incoming.set(e.to, l);
  }
  const sigs = new Map<string, number>();
  const visiting = new Set<string>();
  const out = new Map<string, Record<string, Value>>();
  const err = new Map<string, string>();

  const sigOf = (id: string): number => {
    const hit = sigs.get(id);
    if (hit !== undefined) return hit;
    if (visiting.has(id)) throw new Error("cycle");
    visiting.add(id);
    const n = byId.get(id)!;
    let h = hash(`${n.type}|${graph.res}|${JSON.stringify(n.params)}`);
    for (const e of (incoming.get(id) ?? []).slice().sort((a, b) => (a.toPort + a.from).localeCompare(b.toPort + b.from))) {
      if (byId.has(e.from)) h = hash(`${e.toPort}<${e.fromPort}`, h ^ sigOf(e.from));
    }
    visiting.delete(id);
    sigs.set(id, h);
    return h;
  };

  const done = new Set<string>();
  const run = (id: string): void => {
    if (done.has(id)) return;
    done.add(id);
    const n = byId.get(id);
    const def = n && nodeDefs.get(n.type);
    if (!n || !def) return;
    let sig: number;
    try {
      sig = sigOf(id);
    } catch {
      err.set(id, "cycle in graph");
      return;
    }
    for (const e of incoming.get(id) ?? []) run(e.from);
    const hit = cache.get(id);
    if (hit && hit.sig === sig) {
      out.set(id, hit.out);
      return;
    }
    const inputs: Record<string, Value | undefined> = {};
    const all: Record<string, Value[]> = {};
    for (const e of incoming.get(id) ?? []) {
      const srcDef = nodeDefs.get(byId.get(e.from)?.type ?? "");
      const srcPort = srcDef?.outputs.find((o) => o.id === e.fromPort);
      const dstPort = def.inputs.find((i) => i.id === e.toPort);
      const val = out.get(e.from)?.[e.fromPort];
      if (val === undefined || !srcPort || !dstPort) continue;
      const v = coerce(val, srcPort.type, dstPort.type, graph.res);
      if (dstPort.multi) (all[dstPort.id] ??= []).push(v);
      else if (inputs[dstPort.id] === undefined) inputs[dstPort.id] = v;
    }
    try {
      const res = def.run({ p: n.params, in: inputs, all, res: graph.res });
      cache.set(id, { sig, out: res });
      out.set(id, res);
    } catch (e) {
      err.set(id, e instanceof Error ? e.message : String(e));
    }
  };

  for (const n of graph.nodes) run(n.id);
  for (const [nodeId, message] of [...err]) {
    const parts = nodeId.split("::");
    for (let i = 1; i < parts.length; i++) {
      const groupNodeId = parts.slice(0, i).join("::");
      const groupNode = byId.get(groupNodeId);
      if (groupNode && nodeDefs.get(groupNode.type)?.cat === "Groups") err.set(groupNodeId, `group contains an error: ${message}`);
    }
  }
  for (const k of [...cache.keys()]) if (!byId.has(k)) cache.delete(k);
  last = { out, err, ms: performance.now() - t0, rev: last.rev + 1 };
  listeners.forEach((l) => l());
  return last;
}

/** Debounced evaluation — called by the store on every graph change. */
export function scheduleEvaluate(g: Graph, delay = 70, groups: GroupDefinition[] = []) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    evaluate(g, groups);
  }, delay);
}
