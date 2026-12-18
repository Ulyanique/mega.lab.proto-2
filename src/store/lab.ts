"use client";
import { create } from "zustand";
import type { GEdge, GNode, Graph, ParamValue, PortType } from "@/kernel/types";
import { canConnect } from "@/kernel/types";
import { defaultParams } from "@/kernel/nodes";
import { groupIdFromNodeType, groupNodeType, resolveNodeDefinition } from "@/kernel/groups";
import { evaluate, scheduleEvaluate } from "@/kernel/runtime";
import { starterGraph } from "@/kernel/defaultGraph";
import { createProject, entryGraph, migrateProject, type GroupDefinition, type ProjectDocument } from "@/kernel/project";
import { createHistory } from "./history";
import { PANELS, builtinWorkspaces, emptyDock, findLeaf, leaves, migrateDefaultWorldDock, normalizeWorkspaceLayout, normalizeWorkspaceGraphFocus, insertLeafAtEdge, removeLeaf, setActiveTab, setPanel, tabLeafIntoTarget, setRatio, splitLeaf, swapPanels, uid, workspaceDocument, type Dock, type DockEdge, type FloatingWindow, type PanelId, type TaskbarSide, type Workspace, type WorkspaceLayout } from "./dock";

const VIEWABLE: PortType[] = ["tex", "material", "mesh", "object", "fx", "terrain", "world", "scene"];
const IMAGE: PortType[] = ["tex", "material"];

interface ProjectMeta {
  id: string;
  name: string;
}

interface LabState {
  graph: Graph;
  graphId: string;
  groupPath: string[];
  projectDocument: ProjectDocument;
  selected: string | null;
  selectedNodes: string[];
  viewTarget: string | null;
  imageTarget: string | null;
  workspaces: Workspace[];
  workspaceId: string;
  dock: Dock;
  floating: FloatingWindow[];
  taskbarSide: TaskbarSide;
  maxLeaf: string | null;
  projects: ProjectMeta[];
  projectId: string;
  palette: boolean;
  density: "comfortable" | "compact";
  hydrated: boolean;
  toast: string | null;

  hydrate: () => Promise<void>;
  say: (m: string) => void;
  // graph
  addNode: (type: string, x: number, y: number) => string;
  moveNode: (id: string, x: number, y: number) => void;
  moveNodes: (positions: Record<string, { x: number; y: number }>, key?: string) => void;
  removeNodes: (ids: string[]) => void;
  toggleNodeSelection: (id: string) => void;
  createGroupFromNodes: (ids: string[], name: string) => string | null;
  openGroup: (groupId: string) => void;
  closeGroup: () => void;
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
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  selectAll: () => void;
  setSelection: (ids: string[]) => void;
  copyNodes: (ids?: string[]) => number;
  pasteNodes: (at?: { x: number; y: number }) => string[];
  duplicateNodes: (ids?: string[]) => string[];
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
  floatPanel: (leafId: string) => void;
  closeFloating: (id: string) => void;
  minimizeFloating: (id: string) => void;
  maximizeFloating: (id: string) => void;
  focusFloating: (id: string) => void;
  setFloatingRect: (id: string, rect: Pick<FloatingWindow, "x" | "y" | "width" | "height">) => void;
  dockFloating: (id: string) => void;
  dockLeafAt: (sourceId: string, targetId: string, edge: DockEdge) => void;
  dockFloatingAt: (windowId: string, targetId: string, edge: DockEdge) => void;
  dockLeafAsTab: (sourceId: string, targetId: string) => void;
  dockFloatingAsTab: (windowId: string, targetId: string) => void;
  activateTab: (groupId: string, index: number) => void;
  openPanel: (panel: PanelId) => void;
  setTaskbarSide: (side: TaskbarSide) => void;
  setPalette: (v: boolean) => void;
  setDensity: (density: "comfortable" | "compact") => void;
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

const history = createHistory<Graph>(100);
let clipboard: { nodes: GNode[]; edges: GEdge[]; external: GEdge[]; keepInputs: boolean; pastes: number } | null = null;

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let localProjectTimer: ReturnType<typeof setTimeout> | null = null;
let wsTimer: ReturnType<typeof setTimeout> | null = null;

async function putDoc(kind: "project" | "workspace", id: string, name: string, data: unknown) {
  try {
    await fetch(`/api/store/${kind}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, name, data }) });
  } catch {
    /* offline: local copy is kept */
  }
}

function targetsFor(graph: Graph, id: string | null, prev: { v: string | null; i: string | null }, groups: ProjectDocument["groups"] = []) {
  const node = graph.nodes.find((n) => n.id === id);
  const def = node && resolveNodeDefinition(node.type, groups);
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

  const scheduleLocalProjectPersist = () => {
    if (localProjectTimer) clearTimeout(localProjectTimer);
    localProjectTimer = setTimeout(() => {
      localProjectTimer = null;
      LS.set("lab.projectDocument", get().projectDocument);
    }, 250);
  };

  const flushLocalProjectPersist = () => {
    if (!localProjectTimer) return;
    clearTimeout(localProjectTimer);
    localProjectTimer = null;
    LS.set("lab.projectDocument", get().projectDocument);
  };

  if (typeof window !== "undefined") window.addEventListener("pagehide", flushLocalProjectPersist);

  const commit = (graph: Graph, evaluateNow = true, persist = true, opts: { key?: string; history?: boolean } = {}) => {
    const s = get();
    const ctx = `${s.projectId}|${s.graphId}|${s.groupPath.join("/")}`;
    if (opts.history !== false) history.record(s.graph, graph, ctx, opts.key);
    const current = s.projectDocument;
    const editingGroupId = s.groupPath[s.groupPath.length - 1];
    const projectDocument = editingGroupId
      ? { ...current, groups: current.groups.map((group) => group.id === editingGroupId ? { ...group, graph } : group) }
      : {
          ...current,
          graphs: current.graphs.some((item) => item.id === s.graphId)
            ? current.graphs.map((item) => item.id === s.graphId ? { ...item, graph } : item)
            : [...current.graphs, { id: s.graphId, graph }],
        };
    set({ graph, projectDocument, canUndo: history.canUndo, canRedo: history.canRedo });
    if (evaluateNow) scheduleEvaluate(graph, 70, get().projectDocument.groups);
    if (persist) {
      scheduleLocalProjectPersist();
      scheduleProjectSave();
    }
  };

  const saveWorkspaceRecord = (workspace: Workspace) => {
    const data = workspaceDocument({ dock: workspace.dock, floating: workspace.floating, taskbarSide: workspace.taskbarSide }, workspace.graphFocus);
    LS.set(`lab.ws.${workspace.id}`, data);
    if (!workspace.builtin) {
      if (wsTimer) clearTimeout(wsTimer);
      wsTimer = setTimeout(() => void putDoc("workspace", workspace.id, workspace.name, data), 1000);
    }
  };

  const touchWorkspaceGraphFocus = (projectId: string, graphId: string) => {
    const s = get();
    const current = s.workspaces.find((workspace) => workspace.id === s.workspaceId);
    if (!current || current.graphFocus?.[projectId] === graphId) return;
    const updated = { ...current, graphFocus: { ...current.graphFocus, [projectId]: graphId } };
    const workspaces = s.workspaces.map((workspace) => workspace.id === current.id ? updated : workspace);
    set({ workspaces });
    saveWorkspaceRecord(updated);
  };

  const touchLayout = (patch: Partial<WorkspaceLayout>) => {
    const s = get();
    const layout: WorkspaceLayout = { dock: s.dock, floating: s.floating, taskbarSide: s.taskbarSide, ...patch };
    const workspaces = s.workspaces.map((workspace) => workspace.id === s.workspaceId ? { ...workspace, ...layout } : workspace);
    set({ ...layout, workspaces });
    const current = workspaces.find((workspace) => workspace.id === s.workspaceId);
    if (current) saveWorkspaceRecord(current);
  };
  const touchDock = (dock: Dock) => touchLayout({ dock });

  const reconcileSelection = () => {
    const s = get();
    const ids = new Set(s.graph.nodes.map((n) => n.id));
    const selectedNodes = s.selectedNodes.filter((id) => ids.has(id));
    const selected = selectedNodes.at(-1) ?? null;
    set({ selected, selectedNodes, ...targetsFor(s.graph, selected, { v: s.viewTarget, i: s.imageTarget }, s.projectDocument.groups) });
  };

  const initialWs = builtinWorkspaces();

  return {
    graph: starterGraph(),
    canUndo: false,
    canRedo: false,
    graphId: "main",
    groupPath: [],
    projectDocument: createProject(starterGraph()),
    selected: null,
    selectedNodes: [],
    viewTarget: "scene",
    imageTarget: "pbr",
    workspaces: initialWs,
    workspaceId: "lab",
    dock: initialWs[0].dock,
    floating: initialWs[0].floating,
    taskbarSide: initialWs[0].taskbarSide,
    maxLeaf: null,
    projects: [],
    projectId: "default",
    palette: false,
    density: "comfortable",
    hydrated: false,
    toast: null,

    say: (m) => {
      set({ toast: m });
      setTimeout(() => get().toast === m && set({ toast: null }), 2600);
    },

    hydrate: async () => {
      if (get().hydrated) return;
      const layoutVersion = LS.get<number>("lab.ws.layoutVersion", 1);
      const storedDensity = LS.get<unknown>("lab.ui.density", "comfortable");
      const density = storedDensity === "compact" ? "compact" : "comfortable";
      const builtins = builtinWorkspaces().map((workspace) => {
        const saved = LS.get<unknown>(`lab.ws.${workspace.id}`, null);
        const layout = normalizeWorkspaceLayout(saved, workspace.dock);
        if (workspace.id === "world" && saved && layoutVersion < 2) layout.dock = migrateDefaultWorldDock(layout.dock, workspace.dock);
        return { ...workspace, ...layout, graphFocus: normalizeWorkspaceGraphFocus(saved) };
      });
      LS.set("lab.ws.layoutVersion", 3);
      let custom: Workspace[] = [];
      let projects: ProjectMeta[] = [];
      let projectDocument: ProjectDocument | null = null;
      const projectId = LS.get<string>("lab.project", "default");
      try {
        const [w, p] = await Promise.all([fetch("/api/store/workspace").then((r) => r.json()), fetch("/api/store/project").then((r) => r.json())]);
        custom = ((w.items ?? []) as { id: string; name: string; data: unknown }[]).map((item) => ({ id: item.id, name: item.name, ...normalizeWorkspaceLayout(item.data, builtins[0].dock), graphFocus: normalizeWorkspaceGraphFocus(item.data) }));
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
      const wsId = LS.get<string>("lab.ws", "lab");
      let workspaces = [...builtins, ...custom];
      let cur = workspaces.find((workspace) => workspace.id === wsId) ?? workspaces[0];
      const rememberedGraphId = cur.graphFocus?.[projectId] ?? LS.get<string>(`lab.graph.${projectId}`, projectDocument.application.entryGraphId);
      const activeGraph = projectDocument.graphs.find((item) => item.id === rememberedGraphId);
      const graphId = activeGraph?.id ?? projectDocument.application.entryGraphId;
      const graph = activeGraph?.graph ?? entryGraph(projectDocument);
      if (cur.graphFocus?.[projectId] !== graphId) {
        cur = { ...cur, graphFocus: { ...cur.graphFocus, [projectId]: graphId } };
        workspaces = workspaces.map((workspace) => workspace.id === cur.id ? cur : workspace);
      }
      if (!projects.some((p) => p.id === projectId)) projects = [...projects, { id: projectId, name: projectDocument.name }];
      LS.set("lab.projectDocument", projectDocument);
      LS.set(`lab.graph.${projectId}`, graphId);
      saveWorkspaceRecord(cur);
      const initialSelection = graph.nodes.find((n) => n.type === "out.scene")?.id ?? graph.nodes[0]?.id ?? null;
      const focusedTargets = initialSelection
        ? targetsFor(graph, initialSelection, { v: get().viewTarget, i: get().imageTarget }, projectDocument.groups)
        : {};
      set({ graph, graphId, groupPath: [], projectDocument, projects, projectId, workspaces, workspaceId: cur.id, dock: cur.dock, floating: cur.floating, taskbarSide: cur.taskbarSide, density, selected: initialSelection, selectedNodes: initialSelection ? [initialSelection] : [], ...focusedTargets, hydrated: true });
      evaluate(graph, projectDocument.groups);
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
      commit({ ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)) }, false, true, { key: `move:${id}` });
    },

    moveNodes: (positions, key = "move:multi") => {
      const g = get().graph;
      commit({ ...g, nodes: g.nodes.map((n) => (positions[n.id] ? { ...n, ...positions[n.id] } : n)) }, false, true, { key });
    },

    removeNodes: (ids) => {
      const g = get().graph;
      const set_ = new Set(ids);
      commit({ ...g, nodes: g.nodes.filter((n) => !set_.has(n.id)), edges: g.edges.filter((e) => !set_.has(e.from) && !set_.has(e.to)) });
      const selectedNodes = get().selectedNodes.filter((id) => !set_.has(id));
      const selected = selectedNodes.at(-1) ?? null;
      set({ selected, selectedNodes, ...targetsFor(get().graph, selected, { v: get().viewTarget, i: get().imageTarget }, get().projectDocument.groups) });
    },

    toggleNodeSelection: (id) => {
      const s = get();
      if (!s.graph.nodes.some((node) => node.id === id)) return;
      const selectedNodes = s.selectedNodes.includes(id) ? s.selectedNodes.filter((item) => item !== id) : [...s.selectedNodes, id];
      const selected = selectedNodes.at(-1) ?? null;
      set({ selected, selectedNodes, ...targetsFor(s.graph, selected, { v: s.viewTarget, i: s.imageTarget }, s.projectDocument.groups) });
    },

    createGroupFromNodes: (ids, name) => {
      const s = get();
      const selectedIds = new Set(ids.filter((id) => s.graph.nodes.some((node) => node.id === id)));
      const nodes = s.graph.nodes.filter((node) => selectedIds.has(node.id));
      if (!nodes.length) {
        get().say("select one or more nodes to group");
        return null;
      }
      const definitions = new Map(nodes.map((node) => [node.id, resolveNodeDefinition(node.type, s.projectDocument.groups)]));
      if ([...definitions.values()].some((def) => !def)) {
        get().say("cannot group unresolved nodes");
        return null;
      }
      const groupId = `group-${uid()}`;
      const title = name.trim() || "Group";
      const minX = Math.min(...nodes.map((node) => node.x));
      const minY = Math.min(...nodes.map((node) => node.y));
      const groupInputs: GroupDefinition["inputs"] = [];
      const groupOutputs: GroupDefinition["outputs"] = [];
      const outerEdges: GEdge[] = [];
      const internalEdges = s.graph.edges.filter((edge) => selectedIds.has(edge.from) && selectedIds.has(edge.to));

      for (const edge of s.graph.edges) {
        const fromSelected = selectedIds.has(edge.from);
        const toSelected = selectedIds.has(edge.to);
        if (!fromSelected && toSelected) {
          const def = definitions.get(edge.to)!;
          const targetPort = def.inputs.find((port) => port.id === edge.toPort);
          if (!targetPort) {
            get().say("cannot group a node with an invalid input port");
            return null;
          }
          const id = `in${groupInputs.length + 1}`;
          groupInputs.push({ id, label: targetPort.label, type: targetPort.type, ...(targetPort.multi ? { multi: true } : {}), targetNodeId: edge.to, targetPort: edge.toPort });
          outerEdges.push({ id: `e${uid()}`, from: edge.from, fromPort: edge.fromPort, to: `instance-${groupId}`, toPort: id });
        } else if (fromSelected && !toSelected) {
          const def = definitions.get(edge.from)!;
          const sourcePort = def.outputs.find((port) => port.id === edge.fromPort);
          if (!sourcePort) {
            get().say("cannot group a node with an invalid output port");
            return null;
          }
          const id = `out${groupOutputs.length + 1}`;
          groupOutputs.push({ id, label: sourcePort.label, type: sourcePort.type, sourceNodeId: edge.from, sourcePort: edge.fromPort });
          outerEdges.push({ id: `e${uid()}`, from: `instance-${groupId}`, fromPort: id, to: edge.to, toPort: edge.toPort });
        }
      }

      const group: GroupDefinition = {
        id: groupId,
        name: title,
        inputs: groupInputs,
        outputs: groupOutputs,
        graph: {
          name: title,
          res: s.graph.res,
          nodes: nodes.map((node) => ({ ...node, x: node.x - minX, y: node.y - minY })),
          edges: internalEdges,
        },
      };
      const instanceId = `instance-${groupId}`;
      const instance: GNode = { id: instanceId, type: groupNodeType(groupId), x: minX, y: minY, params: {} };
      const projectDocument = { ...s.projectDocument, groups: [...s.projectDocument.groups, group] };
      const graph: Graph = {
        ...s.graph,
        nodes: [...s.graph.nodes.filter((node) => !selectedIds.has(node.id)), instance],
        edges: [...s.graph.edges.filter((edge) => !selectedIds.has(edge.from) && !selectedIds.has(edge.to)), ...outerEdges],
      };
      set({ projectDocument, selected: instanceId, selectedNodes: [instanceId], ...targetsFor(graph, instanceId, { v: s.viewTarget, i: s.imageTarget }, projectDocument.groups) });
      commit(graph);
      return groupId;
    },

    openGroup: (groupId) => {
      const s = get();
      const group = s.projectDocument.groups.find((item) => item.id === groupId);
      if (!group) return get().say(`group definition not found: ${groupId}`);
      set({ graph: group.graph, groupPath: [...s.groupPath, groupId], selected: null, selectedNodes: [], viewTarget: null, imageTarget: null });
      evaluate(group.graph, s.projectDocument.groups);
      const first = group.graph.nodes[0];
      if (first) get().select(first.id);
    },

    closeGroup: () => {
      const s = get();
      if (!s.groupPath.length) return;
      const groupPath = s.groupPath.slice(0, -1);
      const parentGroup = groupPath.length ? s.projectDocument.groups.find((item) => item.id === groupPath.at(-1)) : null;
      const graph = parentGroup?.graph ?? s.projectDocument.graphs.find((item) => item.id === s.graphId)?.graph;
      if (!graph) return;
      set({ graph, groupPath, selected: null, selectedNodes: [], viewTarget: null, imageTarget: null });
      evaluate(graph, s.projectDocument.groups);
      const first = graph.nodes[0];
      if (first) get().select(first.id);
    },

    connect: (from, fromPort, to, toPort) => {
      const g = get().graph;
      if (from === to) return false;
      const fn = g.nodes.find((n) => n.id === from);
      const tn = g.nodes.find((n) => n.id === to);
      const groups = get().projectDocument.groups;
      const fd = fn && resolveNodeDefinition(fn.type, groups);
      const td = tn && resolveNodeDefinition(tn.type, groups);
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
          const def = resolveNodeDefinition(n.type, get().projectDocument.groups);
          let params = { ...n.params, [key]: value };
          if (def?.onParam) params = def.onParam(params, key, value);
          return { ...n, params };
        }),
      }, true, true, { key: `param:${id}:${key}` });
    },

    setRes: (res) => {
      commit({ ...get().graph, res });
      get().say(`texture resolution ${res}`);
    },

    loadGraph: (g, projectId) => {
      const id = projectId ?? get().projectId;
      const projectDocument = createProject(g, id, g.name);
      set({ projectId: id, graphId: "main", groupPath: [], projectDocument, selected: null, selectedNodes: [], viewTarget: null, imageTarget: null });
      LS.set("lab.project", id);
      LS.set(`lab.graph.${id}`, "main");
      touchWorkspaceGraphFocus(id, "main");
      commit(g);
      const first = g.nodes.find((n) => n.type === "out.scene") ?? g.nodes[0];
      if (first) get().select(first.id);
    },

    loadProjectDocument: (raw, projectId) => {
      try {
        const projectDocument = migrateProject(raw, projectId ? { id: projectId } : {});
        const id = projectId ?? projectDocument.id;
        const normalized = { ...projectDocument, id };
        const workspaceGraphId = get().workspaces.find((workspace) => workspace.id === get().workspaceId)?.graphFocus?.[id];
        const rememberedId = workspaceGraphId ?? LS.get<string>(`lab.graph.${id}`, normalized.application.entryGraphId);
        const active = normalized.graphs.find((item) => item.id === rememberedId);
        const graphId = active?.id ?? normalized.application.entryGraphId;
        const graph = active?.graph ?? entryGraph(normalized);
        set({ projectId: id, graphId, groupPath: [], projectDocument: normalized, selected: null, selectedNodes: [], viewTarget: null, imageTarget: null });
        LS.set("lab.project", id);
        LS.set(`lab.graph.${id}`, graphId);
        touchWorkspaceGraphFocus(id, graphId);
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
      set({ graphId, graph: item.graph, groupPath: [], selected: null, selectedNodes: [], viewTarget: null, imageTarget: null });
      LS.set(`lab.graph.${get().projectId}`, graphId);
      touchWorkspaceGraphFocus(get().projectId, graphId);
      LS.set("lab.graph", item.graph);
      evaluate(item.graph, get().projectDocument.groups);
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
      set({ graphId: id, graph, groupPath: [], projectDocument, selected: null, selectedNodes: [], viewTarget: null, imageTarget: null });
      LS.set(`lab.graph.${s.projectId}`, id);
      touchWorkspaceGraphFocus(s.projectId, id);
      LS.set("lab.projectDocument", projectDocument);
      LS.set("lab.graph", graph);
      scheduleProjectSave();
      evaluate(graph, projectDocument.groups);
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
      if (s.groupPath.length) return get().say("close the group before deleting a project graph");
      if (s.projectDocument.graphs.length < 2) return get().say("a project must keep at least one graph");
      const index = s.projectDocument.graphs.findIndex((item) => item.id === graphId);
      if (index < 0) return;
      const remaining = s.projectDocument.graphs.filter((item) => item.id !== graphId);
      const fallback = remaining[Math.min(index, remaining.length - 1)];
      const entryGraphId = s.projectDocument.application.entryGraphId === graphId ? fallback.id : s.projectDocument.application.entryGraphId;
      const projectDocument = { ...s.projectDocument, application: { ...s.projectDocument.application, entryGraphId }, graphs: remaining };
      const switching = s.graphId === graphId;
      set({ projectDocument, ...(switching ? { graphId: fallback.id, graph: fallback.graph, groupPath: [], selected: null, selectedNodes: [], viewTarget: null, imageTarget: null } : {}) });
      if (switching) {
        LS.set(`lab.graph.${s.projectId}`, fallback.id);
        touchWorkspaceGraphFocus(s.projectId, fallback.id);
        LS.set("lab.graph", fallback.graph);
        evaluate(fallback.graph, projectDocument.groups);
        const first = fallback.graph.nodes.find((node) => node.type === "out.scene") ?? fallback.graph.nodes[0];
        if (first) get().select(first.id);
      }
      LS.set("lab.projectDocument", projectDocument);
      scheduleProjectSave();
    },

    setEntryGraph: (graphId) => {
      const s = get();
      if (s.groupPath.length) return get().say("close the group before changing the application entry graph");
      if (!s.projectDocument.graphs.some((item) => item.id === graphId)) return;
      const projectDocument = { ...s.projectDocument, application: { ...s.projectDocument.application, entryGraphId: graphId } };
      set({ projectDocument });
      LS.set("lab.projectDocument", projectDocument);
      scheduleProjectSave();
    },

    undo: () => {
      const s = get();
      const ctx = `${s.projectId}|${s.graphId}|${s.groupPath.join("/")}`;
      const prev = history.undo(s.graph, ctx);
      if (!prev) {
        set({ canUndo: history.canUndo, canRedo: history.canRedo });
        return;
      }
      commit(prev, true, true, { history: false });
      reconcileSelection();
      get().say("undo");
    },

    redo: () => {
      const s = get();
      const ctx = `${s.projectId}|${s.graphId}|${s.groupPath.join("/")}`;
      const next = history.redo(s.graph, ctx);
      if (!next) {
        set({ canUndo: history.canUndo, canRedo: history.canRedo });
        return;
      }
      commit(next, true, true, { history: false });
      reconcileSelection();
      get().say("redo");
    },

    selectAll: () => {
      const s = get();
      const selectedNodes = s.graph.nodes.map((n) => n.id);
      const selected = selectedNodes.at(-1) ?? null;
      set({ selected, selectedNodes, ...targetsFor(s.graph, selected, { v: s.viewTarget, i: s.imageTarget }, s.projectDocument.groups) });
    },

    copyNodes: (ids) => {
      const s = get();
      const pick = new Set(ids ?? (s.selectedNodes.length ? s.selectedNodes : s.selected ? [s.selected] : []));
      const nodes = s.graph.nodes.filter((n) => pick.has(n.id));
      if (!nodes.length) return 0;
      clipboard = {
        nodes: structuredClone(nodes),
        edges: structuredClone(s.graph.edges.filter((e) => pick.has(e.from) && pick.has(e.to))),
        external: structuredClone(s.graph.edges.filter((e) => pick.has(e.to) && !pick.has(e.from))),
        keepInputs: false,
        pastes: 0,
      };
      get().say(`copied ${nodes.length} node${nodes.length === 1 ? "" : "s"}`);
      return nodes.length;
    },

    pasteNodes: (at) => {
      if (!clipboard || !clipboard.nodes.length) {
        get().say("clipboard is empty");
        return [];
      }
      const g = get().graph;
      const taken = new Set(g.nodes.map((n) => n.id));
      const remap = new Map<string, string>();
      for (const n of clipboard.nodes) {
        let id = `${n.type.split(".")[1] ?? "n"}${uid().slice(0, 3)}`;
        while (taken.has(id)) id += "x";
        taken.add(id);
        remap.set(n.id, id);
      }
      clipboard.pastes += 1;
      const minX = Math.min(...clipboard.nodes.map((n) => n.x));
      const minY = Math.min(...clipboard.nodes.map((n) => n.y));
      const off = clipboard.pastes * 28;
      const dx = at ? Math.round(at.x - minX) + off - 28 : off;
      const dy = at ? Math.round(at.y - minY) + off - 28 : off;
      const nodes: GNode[] = clipboard.nodes.map((n) => ({ ...structuredClone(n), id: remap.get(n.id)!, x: n.x + dx, y: n.y + dy }));
      const edges: GEdge[] = clipboard.edges.map((e) => ({ ...e, id: `e${uid()}`, from: remap.get(e.from)!, to: remap.get(e.to)! }));
      if (clipboard.keepInputs) {
        // duplicates stay wired to the same upstream nodes so they remain functional
        for (const e of clipboard.external) {
          if (taken.has(e.from) && g.nodes.some((n) => n.id === e.from)) edges.push({ ...e, id: `e${uid()}`, to: remap.get(e.to)! });
        }
      }
      commit({ ...g, nodes: [...g.nodes, ...nodes], edges: [...g.edges, ...edges] });
      const ids = nodes.map((n) => n.id);
      const selected = ids.at(-1) ?? null;
      const s = get();
      set({ selected, selectedNodes: ids, ...targetsFor(s.graph, selected, { v: s.viewTarget, i: s.imageTarget }, s.projectDocument.groups) });
      return ids;
    },

    duplicateNodes: (ids) => {
      if (!get().copyNodes(ids)) return [];
      if (clipboard) {
        clipboard.pastes = 0;
        clipboard.keepInputs = true;
      }
      const out = get().pasteNodes();
      if (clipboard) clipboard.keepInputs = false;
      get().say(`duplicated ${out.length} node${out.length === 1 ? "" : "s"}`);
      return out;
    },

    setSelection: (ids) => {
      const s = get();
      const valid = new Set(s.graph.nodes.map((n) => n.id));
      const selectedNodes = ids.filter((id) => valid.has(id));
      const selected = selectedNodes.at(-1) ?? null;
      set({ selected, selectedNodes, ...targetsFor(s.graph, selected, { v: s.viewTarget, i: s.imageTarget }, s.projectDocument.groups) });
    },

    select: (id) => {
      const s = get();
      set({ selected: id, selectedNodes: id ? [id] : [], ...targetsFor(s.graph, id, { v: s.viewTarget, i: s.imageTarget }, s.projectDocument.groups) });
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
      const s = get();
      const target = s.workspaces.find((workspace) => workspace.id === id);
      if (!target) return;
      let workspaces = s.workspaces.map((workspace) => workspace.id === s.workspaceId
        ? { ...workspace, graphFocus: { ...workspace.graphFocus, [s.projectId]: s.graphId } }
        : workspace);
      let next = workspaces.find((workspace) => workspace.id === id)!;
      let graphId = next.graphFocus?.[s.projectId];
      if (!graphId || !s.projectDocument.graphs.some((item) => item.id === graphId)) graphId = s.graphId;
      next = { ...next, graphFocus: { ...next.graphFocus, [s.projectId]: graphId } };
      workspaces = workspaces.map((workspace) => workspace.id === id ? next : workspace);
      workspaces.filter((workspace) => workspace.id === id || workspace.id === s.workspaceId).forEach(saveWorkspaceRecord);
      const activeGraph = s.projectDocument.graphs.find((item) => item.id === graphId);
      const graph = activeGraph?.graph ?? s.graph;
      LS.set("lab.ws", id);
      LS.set(`lab.graph.${s.projectId}`, graphId);
      set({
        workspaceId: id,
        dock: next.dock,
        floating: next.floating,
        taskbarSide: next.taskbarSide,
        maxLeaf: null,
        workspaces,
        ...(graphId !== s.graphId ? { graphId, graph, groupPath: [], selected: null, selectedNodes: [], viewTarget: null, imageTarget: null } : {}),
      });
      if (graphId !== s.graphId) {
        LS.set("lab.graph", graph);
        evaluate(graph, s.projectDocument.groups);
        const first = graph.nodes.find((node) => node.type === "out.scene") ?? graph.nodes[0];
        if (first) get().select(first.id);
      }
    },

    saveWorkspaceAs: async (name) => {
      const s = get();
      const id = `w-${uid()}`;
      const graphFocus = { ...(s.workspaces.find((workspace) => workspace.id === s.workspaceId)?.graphFocus ?? {}), [s.projectId]: s.graphId };
      const w: Workspace = { id, name, dock: s.dock, floating: s.floating, taskbarSide: s.taskbarSide, graphFocus };
      set({ workspaces: [...s.workspaces, w], workspaceId: id });
      LS.set("lab.ws", id);
      await putDoc("workspace", id, name, workspaceDocument({ dock: w.dock, floating: w.floating, taskbarSide: w.taskbarSide }, graphFocus));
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
      const reset = { ...b, graphFocus: s.workspaces.find((workspace) => workspace.id === b.id)?.graphFocus };
      set({ dock: reset.dock, floating: reset.floating, taskbarSide: reset.taskbarSide, workspaces: s.workspaces.map((workspace) => workspace.id === b.id ? reset : workspace), maxLeaf: null });
      saveWorkspaceRecord(reset);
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
      set({ maxLeaf: null });
      touchDock(removeLeaf(get().dock, leafId));
    },
    changePanel: (leafId, panel) => touchDock(setPanel(get().dock, leafId, panel)),
    ratio: (splitId, r) => touchDock(setRatio(get().dock, splitId, r)),
    swap: (a, b) => touchDock(swapPanels(get().dock, a, b)),
    maximise: (leafId) => set({ maxLeaf: leafId }),

    floatPanel: (leafId) => {
      const s = get();
      const panel = findLeaf(s.dock, leafId);
      if (!panel) return;
      const offset = (s.floating.length % 8) * 26;
      const floating: FloatingWindow = { id: panel.id, panel: panel.panel, x: 36 + offset, y: 32 + offset, width: 600, height: 430, z: s.floating.reduce((z, w) => Math.max(z, w.z), 0) + 1, minimized: false, maximized: false };
      touchLayout({ dock: removeLeaf(s.dock, leafId), floating: [...s.floating, floating] });
      set({ maxLeaf: null });
    },

    closeFloating: (id) => touchLayout({ floating: get().floating.filter((window) => window.id !== id) }),

    minimizeFloating: (id) => touchLayout({ floating: get().floating.map((window) => window.id === id ? { ...window, minimized: true } : window) }),

    maximizeFloating: (id) => touchLayout({ floating: get().floating.map((window) => window.id === id ? { ...window, maximized: !window.maximized, minimized: false } : window) }),

    focusFloating: (id) => {
      const s = get();
      const z = s.floating.reduce((value, window) => Math.max(value, window.z), 0) + 1;
      touchLayout({ floating: s.floating.map((window) => window.id === id ? { ...window, z, minimized: false } : window) });
    },

    setFloatingRect: (id, rect) => {
      const s = get();
      touchLayout({ floating: s.floating.map((window) => window.id === id ? { ...window, x: Math.max(0, rect.x), y: Math.max(0, rect.y), width: Math.max(280, rect.width), height: Math.max(190, rect.height) } : window) });
    },

    dockFloating: (id) => {
      const s = get();
      const window = s.floating.find((item) => item.id === id);
      if (!window) return;
      const docked = leaves(s.dock);
      const dock = docked.length ? splitLeaf(s.dock, docked[docked.length - 1].id, "h", window.panel) : { t: "leaf" as const, id: window.id, panel: window.panel };
      touchLayout({ dock, floating: s.floating.filter((item) => item.id !== id) });
    },

    dockLeafAt: (sourceId, targetId, edge) => {
      const s = get();
      if (sourceId === targetId) return;
      const source = findLeaf(s.dock, sourceId);
      if (!source || !findLeaf(s.dock, targetId)) return;
      const withoutSource = removeLeaf(s.dock, sourceId);
      const dock = insertLeafAtEdge(withoutSource, targetId, source.panel, source.id, edge);
      if (dock !== withoutSource) {
        set({ maxLeaf: null });
        touchDock(dock);
      }
    },

    dockFloatingAt: (windowId, targetId, edge) => {
      const s = get();
      const window = s.floating.find((item) => item.id === windowId);
      if (!window || !findLeaf(s.dock, targetId)) return;
      const dock = insertLeafAtEdge(s.dock, targetId, window.panel, window.id, edge);
      if (dock !== s.dock) touchLayout({ dock, floating: s.floating.filter((item) => item.id !== windowId) });
    },

    dockLeafAsTab: (sourceId, targetId) => {
      const s = get();
      if (sourceId === targetId) return;
      const source = findLeaf(s.dock, sourceId);
      if (!source || !findLeaf(s.dock, targetId)) return;
      const withoutSource = removeLeaf(s.dock, sourceId);
      const dock = tabLeafIntoTarget(withoutSource, targetId, source.panel, source.id);
      if (dock !== withoutSource) {
        set({ maxLeaf: null });
        touchDock(dock);
      }
    },

    dockFloatingAsTab: (windowId, targetId) => {
      const s = get();
      const window = s.floating.find((item) => item.id === windowId);
      if (!window || !findLeaf(s.dock, targetId)) return;
      const dock = tabLeafIntoTarget(s.dock, targetId, window.panel, window.id);
      if (dock !== s.dock) touchLayout({ dock, floating: s.floating.filter((item) => item.id !== windowId) });
    },

    activateTab: (groupId, index) => touchDock(setActiveTab(get().dock, groupId, index)),

    openPanel: (panel) => {
      const s = get();
      const floating = s.floating.find((window) => window.panel === panel);
      if (floating) {
        touchLayout({ floating: s.floating.map((window) => window.id === floating.id ? { ...window, minimized: false, z: s.floating.reduce((z, item) => Math.max(z, item.z), 0) + 1 } : window) });
        return;
      }
      const docked = leaves(s.dock).find((item) => item.panel === panel);
      if (docked) {
        set({ maxLeaf: docked.id });
        return;
      }
      if (leaves(s.dock).length === 0) {
        const current = s.dock.t === "empty" ? s.dock : emptyDock();
        touchDock(splitLeaf(current, current.id, "h", panel));
        return;
      }
      const offset = (s.floating.length % 8) * 26;
      const window: FloatingWindow = { id: uid(), panel, x: 36 + offset, y: 32 + offset, width: 600, height: 430, z: s.floating.reduce((z, item) => Math.max(z, item.z), 0) + 1, minimized: false, maximized: false };
      touchLayout({ floating: [...s.floating, window] });
    },

    setTaskbarSide: (side) => touchLayout({ taskbarSide: side }),
    setPalette: (v) => set({ palette: v }),
    setDensity: (density) => {
      LS.set("lab.ui.density", density);
      set({ density });
    },
  };
});

export const PANEL_TITLE = Object.fromEntries(PANELS.map((p) => [p.id, p.title])) as Record<PanelId, string>;
