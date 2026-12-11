"use client";
import { create } from "zustand";
import type { GEdge, GNode, Graph, ParamValue, PortType } from "@/kernel/types";
import { canConnect } from "@/kernel/types";
import { NODE_MAP, defaultParams } from "@/kernel/nodes";
import { evaluate, scheduleEvaluate } from "@/kernel/runtime";
import { starterGraph } from "@/kernel/defaultGraph";
import { PANELS, builtinWorkspaces, migrateDefaultWorldDock, removeLeaf, setPanel, setRatio, splitLeaf, swapPanels, uid, type Dock, type PanelId, type Workspace } from "./dock";

const VIEWABLE: PortType[] = ["tex", "material", "mesh", "object", "fx", "terrain", "world", "scene"];
const IMAGE: PortType[] = ["tex", "material"];

interface ProjectMeta {
  id: string;
  name: string;
}

interface LabState {
  graph: Graph;
  selected: string | null;
  viewTarget: string | null;
  imageTarget: string | null;
  workspaces: Workspace[];
  workspaceId: string;
  dock: Dock;
  maxLeaf: string | null;
  projects: ProjectMeta[];
  projectId: string;
  palette: boolean;
  hydrated: boolean;
  toast: string | null;

  hydrate: () => Promise<void>;
  say: (m: string) => void;
  // graph
  addNode: (type: string, x: number, y: number) => string;
  moveNode: (id: string, x: number, y: number) => void;
  removeNodes: (ids: string[]) => void;
  connect: (from: string, fromPort: string, to: string, toPort: string) => boolean;
  removeEdge: (id: string) => void;
  setParam: (id: string, key: string, value: ParamValue) => void;
  setRes: (res: number) => void;
  loadGraph: (g: Graph, projectId?: string) => void;
  select: (id: string | null) => void;
  // projects
  saveProject: (name?: string) => Promise<void>;
  openProject: (id: string) => Promise<void>;
  // layout
  setWorkspace: (id: string) => void;
  saveWorkspaceAs: (name: string) => Promise<void>;
  resetWorkspace: () => void;
  deleteWorkspace: (id: string) => Promise<void>;
  split: (leafId: string, dir: "h" | "v", panel?: PanelId) => void;
  close: (leafId: string) => void;
  changePanel: (leafId: string, panel: PanelId) => void;
  ratio: (splitId: string, r: number) => void;
  swap: (a: string, b: string) => void;
  maximise: (leafId: string | null) => void;
  setPalette: (v: boolean) => void;
}

const LS = {
  get<T>(k: string, d: T): T {
    try {
      const v = localStorage.getItem(k);
      return v ? (JSON.parse(v) as T) : d;
    } catch {
      return d;
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {
      /* quota */
    }
  },
};

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let wsTimer: ReturnType<typeof setTimeout> | null = null;

async function putDoc(kind: "project" | "workspace", id: string, name: string, data: unknown) {
  try {
    await fetch(`/api/store/${kind}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, name, data }) });
  } catch {
    /* offline: local copy is kept */
  }
}

function targetsFor(graph: Graph, id: string | null, prev: { v: string | null; i: string | null }) {
  const node = graph.nodes.find((n) => n.id === id);
  const def = node && NODE_MAP.get(node.type);
  const t = def?.outputs[0]?.type;
  return {
    viewTarget: t && VIEWABLE.includes(t) ? id : prev.v,
    imageTarget: t && IMAGE.includes(t) ? id : prev.i,
  };
}

export const useLab = create<LabState>((set, get) => {
  const commit = (graph: Graph, evaluateNow = true, persist = true) => {
    set({ graph });
    if (evaluateNow) scheduleEvaluate(graph);
    if (persist) {
      LS.set("lab.graph", graph);
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        const s = get();
        void putDoc("project", s.projectId, s.graph.name, s.graph);
      }, 1500);
    }
  };

  const touchDock = (dock: Dock) => {
    const s = get();
    set({ dock });
    const ws = s.workspaces.map((w) => (w.id === s.workspaceId ? { ...w, dock } : w));
    set({ workspaces: ws });
    LS.set(`lab.ws.${s.workspaceId}`, dock);
    const cur = ws.find((w) => w.id === s.workspaceId);
    if (cur && !cur.builtin) {
      if (wsTimer) clearTimeout(wsTimer);
      wsTimer = setTimeout(() => void putDoc("workspace", cur.id, cur.name, cur.dock), 1000);
    }
  };

  const initialWs = builtinWorkspaces();

  return {
    graph: starterGraph(),
    selected: null,
    viewTarget: "scene",
    imageTarget: "pbr",
    workspaces: initialWs,
    workspaceId: "lab",
    dock: initialWs[0].dock,
    maxLeaf: null,
    projects: [],
    projectId: "default",
    palette: false,
    hydrated: false,
    toast: null,

    say: (m) => {
      set({ toast: m });
      setTimeout(() => get().toast === m && set({ toast: null }), 2600);
    },

    hydrate: async () => {
      if (get().hydrated) return;
      const layoutVersion = LS.get<number>("lab.ws.layoutVersion", 1);
      const builtins = builtinWorkspaces().map((w) => {
        const saved = LS.get<Dock | null>(`lab.ws.${w.id}`, null);
        let dock = saved ?? w.dock;
        if (w.id === "world" && saved && layoutVersion < 2) dock = migrateDefaultWorldDock(saved, w.dock);
        return { ...w, dock };
      });
      LS.set("lab.ws.layoutVersion", 2);
      let custom: Workspace[] = [];
      let projects: ProjectMeta[] = [];
      let graph: Graph | null = null;
      const projectId = LS.get<string>("lab.project", "default");
      try {
        const [w, p] = await Promise.all([fetch("/api/store/workspace").then((r) => r.json()), fetch("/api/store/project").then((r) => r.json())]);
        custom = ((w.items ?? []) as { id: string; name: string; data: Dock }[]).map((x) => ({ id: x.id, name: x.name, dock: x.data }));
        const items = (p.items ?? []) as { id: string; name: string; data: Graph }[];
        projects = items.map((x) => ({ id: x.id, name: x.name }));
        graph = items.find((x) => x.id === projectId)?.data ?? null;
      } catch {
        /* offline */
      }
      graph = graph ?? LS.get<Graph | null>("lab.graph", null) ?? starterGraph();
      const wsId = LS.get<string>("lab.ws", "lab");
      const workspaces = [...builtins, ...custom];
      const cur = workspaces.find((x) => x.id === wsId) ?? workspaces[0];
      const initialSelection = graph.nodes.find((n) => n.type === "out.scene")?.id ?? graph.nodes[0]?.id ?? null;
      const focusedTargets = initialSelection
        ? targetsFor(graph, initialSelection, { v: get().viewTarget, i: get().imageTarget })
        : {};
      set({ graph, projects, projectId, workspaces, workspaceId: cur.id, dock: cur.dock, selected: initialSelection, ...focusedTargets, hydrated: true });
      evaluate(graph);
    },

    addNode: (type, x, y) => {
      const g = get().graph;
      let id = `${type.split(".")[1] ?? "n"}${uid().slice(0, 3)}`;
      while (g.nodes.some((n) => n.id === id)) id += "x";
      const node: GNode = { id, type, x, y, params: defaultParams(type) };
      commit({ ...g, nodes: [...g.nodes, node] });
      get().select(id);
      return id;
    },

    moveNode: (id, x, y) => {
      const g = get().graph;
      commit({ ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)) }, false);
    },

    removeNodes: (ids) => {
      const g = get().graph;
      const set_ = new Set(ids);
      commit({ ...g, nodes: g.nodes.filter((n) => !set_.has(n.id)), edges: g.edges.filter((e) => !set_.has(e.from) && !set_.has(e.to)) });
      if (get().selected && set_.has(get().selected!)) set({ selected: null });
    },

    connect: (from, fromPort, to, toPort) => {
      const g = get().graph;
      if (from === to) return false;
      const fn = g.nodes.find((n) => n.id === from);
      const tn = g.nodes.find((n) => n.id === to);
      const fd = fn && NODE_MAP.get(fn.type);
      const td = tn && NODE_MAP.get(tn.type);
      const fp = fd?.outputs.find((p) => p.id === fromPort);
      const tp = td?.inputs.find((p) => p.id === toPort);
      if (!fp || !tp || !canConnect(fp.type, tp.type)) {
        get().say(fp && tp ? `contract mismatch: ${fp.type} → ${tp.type}` : "invalid port");
        return false;
      }
      // cycle check: is `from` reachable from `to`?
      const adj = new Map<string, string[]>();
      g.edges.forEach((e) => adj.set(e.from, [...(adj.get(e.from) ?? []), e.to]));
      const stack = [to];
      const seen = new Set<string>();
      while (stack.length) {
        const c = stack.pop()!;
        if (c === from) {
          get().say("would create a cycle");
          return false;
        }
        if (seen.has(c)) continue;
        seen.add(c);
        stack.push(...(adj.get(c) ?? []));
      }
      let edges = g.edges.filter((e) => !(e.to === to && e.toPort === toPort && !tp.multi));
      if (edges.some((e) => e.from === from && e.fromPort === fromPort && e.to === to && e.toPort === toPort)) return false;
      const edge: GEdge = { id: `e${uid()}`, from, fromPort, to, toPort };
      edges = [...edges, edge];
      commit({ ...g, edges });
      return true;
    },

    removeEdge: (id) => {
      const g = get().graph;
      commit({ ...g, edges: g.edges.filter((e) => e.id !== id) });
    },

    setParam: (id, key, value) => {
      const g = get().graph;
      commit({
        ...g,
        nodes: g.nodes.map((n) => {
          if (n.id !== id) return n;
          const def = NODE_MAP.get(n.type);
          let params = { ...n.params, [key]: value };
          if (def?.onParam) params = def.onParam(params, key, value);
          return { ...n, params };
        }),
      });
    },

    setRes: (res) => {
      commit({ ...get().graph, res });
      get().say(`texture resolution ${res}`);
    },

    loadGraph: (g, projectId) => {
      if (projectId) {
        set({ projectId });
        LS.set("lab.project", projectId);
      }
      set({ selected: null, viewTarget: null, imageTarget: null });
      commit(g);
      const first = g.nodes.find((n) => n.type === "out.scene") ?? g.nodes[0];
      if (first) get().select(first.id);
    },

    select: (id) => {
      const s = get();
      set({ selected: id, ...targetsFor(s.graph, id, { v: s.viewTarget, i: s.imageTarget }) });
    },

    saveProject: async (name) => {
      const s = get();
      const nm = name ?? s.graph.name;
      const id = name && name !== s.graph.name ? `p-${uid()}` : s.projectId;
      const graph = { ...s.graph, name: nm };
      set({ graph, projectId: id, projects: s.projects.some((p) => p.id === id) ? s.projects.map((p) => (p.id === id ? { ...p, name: nm } : p)) : [...s.projects, { id, name: nm }] });
      LS.set("lab.project", id);
      LS.set("lab.graph", graph);
      await putDoc("project", id, nm, graph);
      get().say(`saved “${nm}”`);
    },

    openProject: async (id) => {
      try {
        const r = await fetch("/api/store/project").then((x) => x.json());
        const hit = (r.items as { id: string; data: Graph }[]).find((x) => x.id === id);
        if (hit) get().loadGraph(hit.data, id);
      } catch {
        get().say("could not open project");
      }
    },

    setWorkspace: (id) => {
      const w = get().workspaces.find((x) => x.id === id);
      if (!w) return;
      LS.set("lab.ws", id);
      set({ workspaceId: id, dock: w.dock, maxLeaf: null });
    },

    saveWorkspaceAs: async (name) => {
      const s = get();
      const id = `w-${uid()}`;
      const w: Workspace = { id, name, dock: s.dock };
      set({ workspaces: [...s.workspaces, w], workspaceId: id });
      LS.set("lab.ws", id);
      await putDoc("workspace", id, name, s.dock);
      get().say(`workspace “${name}” saved`);
    },

    resetWorkspace: () => {
      const s = get();
      const b = builtinWorkspaces().find((w) => w.id === s.workspaceId);
      if (!b) return get().say("only built-in workspaces can be reset");
      try {
        localStorage.removeItem(`lab.ws.${b.id}`);
      } catch {
        /* ignore */
      }
      set({ dock: b.dock, workspaces: s.workspaces.map((w) => (w.id === b.id ? b : w)), maxLeaf: null });
    },

    deleteWorkspace: async (id) => {
      const s = get();
      const w = s.workspaces.find((x) => x.id === id);
      if (!w || w.builtin) return;
      await fetch(`/api/store/workspace?id=${id}`, { method: "DELETE" }).catch(() => undefined);
      const workspaces = s.workspaces.filter((x) => x.id !== id);
      set({ workspaces });
      if (s.workspaceId === id) get().setWorkspace("lab");
    },

    split: (leafId, dir, panel) => touchDock(splitLeaf(get().dock, leafId, dir, panel ?? "inspector")),
    close: (leafId) => {
      const d = get().dock;
      if (d.t === "leaf") return get().say("last panel cannot be closed");
      set({ maxLeaf: null });
      touchDock(removeLeaf(d, leafId));
    },
    changePanel: (leafId, panel) => touchDock(setPanel(get().dock, leafId, panel)),
    ratio: (splitId, r) => touchDock(setRatio(get().dock, splitId, r)),
    swap: (a, b) => touchDock(swapPanels(get().dock, a, b)),
    maximise: (leafId) => set({ maxLeaf: leafId }),
    setPalette: (v) => set({ palette: v }),
  };
});

export const PANEL_TITLE = Object.fromEntries(PANELS.map((p) => [p.id, p.title])) as Record<PanelId, string>;
