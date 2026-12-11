"use client";
import { create } from "zustand";
import type { GEdge, GNode, Graph, ParamValue, PortType } from "@/kernel/types";
import { canConnect } from "@/kernel/types";
import { NODE_MAP, defaultParams } from "@/kernel/nodes";
import { evaluate, scheduleEvaluate } from "@/kernel/runtime";
import { starterGraph } from "@/kernel/defaultGraph";
import { createProject, entryGraph, migrateProject, type ProjectDocument } from "@/kernel/project";
import { PANELS, builtinWorkspaces, migrateDefaultWorldDock, removeLeaf, setPanel, setRatio, splitLeaf, swapPanels, uid, type Dock, type PanelId, type Workspace } from "./dock";

const VIEWABLE: PortType[] = ["tex", "material", "mesh", "object", "fx", "terrain", "world", "scene"];
const IMAGE: PortType[] = ["tex", "material"];

interface ProjectMeta {
  id: string;
  name: string;
}

interface LabState {
  graph: Graph;
  graphId: string;
  projectDocument: ProjectDocument;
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
  loadProjectDocument: (raw: unknown, projectId?: string) => void;
  switchGraph: (graphId: string) => void;
  createGraph: (name: string) => void;
  renameGraph: (name: string) => void;
  deleteGraph: (graphId: string) => void;
  setEntryGraph: (graphId: string) => void;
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
  const scheduleProjectSave = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const latest = get();
      void putDoc("project", latest.projectId, latest.projectDocument.name, latest.projectDocument);
    }, 1500);
  };

  const commit = (graph: Graph, evaluateNow = true, persist = true) => {
    const s = get();
    const current = s.projectDocument;
    const found = current.graphs.some((item) => item.id === s.graphId);
    const graphs = found
      ? current.graphs.map((item) => item.id === s.graphId ? { ...item, graph } : item)
      : [...current.graphs, { id: s.graphId, graph }];
    const projectDocument = { ...current, graphs };
    set({ graph, projectDocument });
    if (evaluateNow) scheduleEvaluate(graph);
    if (persist) {
      LS.set("lab.graph", graph); // legacy recovery path
      LS.set("lab.projectDocument", projectDocument);
      scheduleProjectSave();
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
    graphId: "main",
    projectDocument: createProject(starterGraph()),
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
      let projectDocument: ProjectDocument | null = null;
      const projectId = LS.get<string>("lab.project", "default");
      try {
        const [w, p] = await Promise.all([fetch("/api/store/workspace").then((r) => r.json()), fetch("/api/store/project").then((r) => r.json())]);
        custom = ((w.items ?? []) as { id: string; name: string; data: Dock }[]).map((x) => ({ id: x.id, name: x.name, dock: x.data }));
        const items = (p.items ?? []) as { id: string; name: string; data: unknown }[];
        projects = items.map((x) => ({ id: x.id, name: x.name }));
        const saved = items.find((x) => x.id === projectId);
        if (saved) projectDocument = migrateProject(saved.data, { id: saved.id, name: saved.name });
      } catch {
        /* offline or an older graph-only project; local recovery below */
      }
      if (!projectDocument) {
        const local = LS.get<unknown>("lab.projectDocument", null);
        if (local) {
          try {
            projectDocument = migrateProject(local, { id: projectId });
          } catch {
            projectDocument = null;
          }
        }
      }
      if (!projectDocument) {
        const legacyGraph = LS.get<Graph | null>("lab.graph", null);
        projectDocument = migrateProject(legacyGraph ?? starterGraph(), { id: projectId });
      }
      const rememberedGraphId = LS.get<string>(`lab.graph.${projectId}`, projectDocument.application.entryGraphId);
      const activeGraph = projectDocument.graphs.find((item) => item.id === rememberedGraphId);
      const graphId = activeGraph?.id ?? projectDocument.application.entryGraphId;
      const graph = activeGraph?.graph ?? entryGraph(projectDocument);
      if (!projects.some((p) => p.id === projectId)) projects = [...projects, { id: projectId, name: projectDocument.name }];
      LS.set("lab.projectDocument", projectDocument);
      LS.set(`lab.graph.${projectId}`, graphId);
      const wsId = LS.get<string>("lab.ws", "lab");
      const workspaces = [...builtins, ...custom];
      const cur = workspaces.find((x) => x.id === wsId) ?? workspaces[0];
      const initialSelection = graph.nodes.find((n) => n.type === "out.scene")?.id ?? graph.nodes[0]?.id ?? null;
      const focusedTargets = initialSelection
        ? targetsFor(graph, initialSelection, { v: get().viewTarget, i: get().imageTarget })
        : {};
      set({ graph, graphId, projectDocument, projects, projectId, workspaces, workspaceId: cur.id, dock: cur.dock, selected: initialSelection, ...focusedTargets, hydrated: true });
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
      const id = projectId ?? get().projectId;
      const projectDocument = createProject(g, id, g.name);
      set({ projectId: id, graphId: "main", projectDocument, selected: null, viewTarget: null, imageTarget: null });
      LS.set("lab.project", id);
      LS.set(`lab.graph.${id}`, "main");
      commit(g);
      const first = g.nodes.find((n) => n.type === "out.scene") ?? g.nodes[0];
      if (first) get().select(first.id);
    },

    loadProjectDocument: (raw, projectId) => {
      try {
        const projectDocument = migrateProject(raw, projectId ? { id: projectId } : {});
        const id = projectId ?? projectDocument.id;
        const normalized = { ...projectDocument, id };
        const rememberedId = LS.get<string>(`lab.graph.${id}`, normalized.application.entryGraphId);
        const active = normalized.graphs.find((item) => item.id === rememberedId);
        const graphId = active?.id ?? normalized.application.entryGraphId;
        const graph = active?.graph ?? entryGraph(normalized);
        set({ projectId: id, graphId, projectDocument: normalized, selected: null, viewTarget: null, imageTarget: null });
        LS.set("lab.project", id);
        LS.set(`lab.graph.${id}`, graphId);
        commit(graph);
        set((state) => ({ projects: state.projects.some((p) => p.id === id) ? state.projects.map((p) => p.id === id ? { ...p, name: normalized.name } : p) : [...state.projects, { id, name: normalized.name }] }));
        const first = graph.nodes.find((n) => n.type === "out.scene") ?? graph.nodes[0];
        if (first) get().select(first.id);
      } catch (error) {
        get().say(error instanceof Error ? error.message : "invalid project document");
      }
    },

    switchGraph: (graphId) => {
      const item = get().projectDocument.graphs.find((candidate) => candidate.id === graphId);
      if (!item || graphId === get().graphId) return;
      set({ graphId, graph: item.graph, selected: null, viewTarget: null, imageTarget: null });
      LS.set(`lab.graph.${get().projectId}`, graphId);
      LS.set("lab.graph", item.graph);
      evaluate(item.graph);
      const first = item.graph.nodes.find((node) => node.type === "out.scene") ?? item.graph.nodes[0];
      if (first) get().select(first.id);
    },

    createGraph: (name) => {
      const s = get();
      const title = name.trim() || "Untitled graph";
      let id = `g-${uid()}`;
      while (s.projectDocument.graphs.some((item) => item.id === id)) id = `g-${uid()}`;
      const graph: Graph = { name: title, res: s.graph.res, nodes: [], edges: [] };
      const projectDocument = { ...s.projectDocument, graphs: [...s.projectDocument.graphs, { id, graph }] };
      set({ graphId: id, graph, projectDocument, selected: null, viewTarget: null, imageTarget: null });
      LS.set(`lab.graph.${s.projectId}`, id);
      LS.set("lab.projectDocument", projectDocument);
      LS.set("lab.graph", graph);
      scheduleProjectSave();
      evaluate(graph);
    },

    renameGraph: (name) => {
      const title = name.trim();
      if (!title) return;
      const s = get();
      const graph = { ...s.graph, name: title };
      const projectDocument = { ...s.projectDocument, graphs: s.projectDocument.graphs.map((item) => item.id === s.graphId ? { ...item, graph } : item) };
      set({ graph, projectDocument });
      LS.set("lab.projectDocument", projectDocument);
      LS.set("lab.graph", graph);
      scheduleProjectSave();
    },

    deleteGraph: (graphId) => {
      const s = get();
      if (s.projectDocument.graphs.length < 2) return get().say("a project must keep at least one graph");
      const index = s.projectDocument.graphs.findIndex((item) => item.id === graphId);
      if (index < 0) return;
      const remaining = s.projectDocument.graphs.filter((item) => item.id !== graphId);
      const fallback = remaining[Math.min(index, remaining.length - 1)];
      const entryGraphId = s.projectDocument.application.entryGraphId === graphId ? fallback.id : s.projectDocument.application.entryGraphId;
      const projectDocument = { ...s.projectDocument, application: { ...s.projectDocument.application, entryGraphId }, graphs: remaining };
      const switching = s.graphId === graphId;
      set({ projectDocument, ...(switching ? { graphId: fallback.id, graph: fallback.graph, selected: null, viewTarget: null, imageTarget: null } : {}) });
      if (switching) {
        LS.set(`lab.graph.${s.projectId}`, fallback.id);
        LS.set("lab.graph", fallback.graph);
        evaluate(fallback.graph);
        const first = fallback.graph.nodes.find((node) => node.type === "out.scene") ?? fallback.graph.nodes[0];
        if (first) get().select(first.id);
      }
      LS.set("lab.projectDocument", projectDocument);
      scheduleProjectSave();
    },

    setEntryGraph: (graphId) => {
      const s = get();
      if (!s.projectDocument.graphs.some((item) => item.id === graphId)) return;
      const projectDocument = { ...s.projectDocument, application: { ...s.projectDocument.application, entryGraphId: graphId } };
      set({ projectDocument });
      LS.set("lab.projectDocument", projectDocument);
      scheduleProjectSave();
    },

    select: (id) => {
      const s = get();
      set({ selected: id, ...targetsFor(s.graph, id, { v: s.viewTarget, i: s.imageTarget }) });
    },

    saveProject: async (name) => {
      const s = get();
      const nm = name ?? s.projectDocument.name;
      const id = name && name !== s.projectDocument.name ? `p-${uid()}` : s.projectId;
      const projectDocument = { ...s.projectDocument, id, name: nm };
      set({ projectDocument, projectId: id, projects: s.projects.some((p) => p.id === id) ? s.projects.map((p) => (p.id === id ? { ...p, name: nm } : p)) : [...s.projects, { id, name: nm }] });
      LS.set("lab.project", id);
      LS.set(`lab.graph.${id}`, s.graphId);
      LS.set("lab.graph", s.graph);
      LS.set("lab.projectDocument", projectDocument);
      await putDoc("project", id, nm, projectDocument);
      get().say(`saved “${nm}”`);
    },

    openProject: async (id) => {
      try {
        const r = await fetch("/api/store/project").then((x) => x.json());
        const hit = (r.items as { id: string; data: unknown }[]).find((x) => x.id === id);
        if (hit) get().loadProjectDocument(hit.data, id);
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
