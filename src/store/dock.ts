export type PanelId = "nodes" | "viewport" | "image" | "game" | "inspector" | "library" | "sources" | "embed";

export const PANELS: { id: PanelId; title: string; hint: string }[] = [
  { id: "nodes", title: "Nodes", hint: "dataflow graph" },
  { id: "viewport", title: "3D", hint: "preview of the selected node" },
  { id: "image", title: "Image", hint: "textures, maps, channels" },
  { id: "game", title: "Game", hint: "infinite procedural world, first person" },
  { id: "inspector", title: "Inspector", hint: "params of the selected node" },
  { id: "library", title: "Library", hint: "nodes, contracts, remote assets" },
  { id: "sources", title: "Sources", hint: "repositories, sync, best-of" },
  { id: "embed", title: "Embed", hint: "run a repo demo inside the lab" },
];

export type Dock =
  | { t: "leaf"; id: string; panel: PanelId }
  | { t: "empty"; id: string }
  | { t: "tabs"; id: string; active: number; items: Dock[] }
  | { t: "split"; id: string; dir: "h" | "v"; ratio: number; a: Dock; b: Dock };

export type TaskbarSide = "top" | "right" | "bottom" | "left";
export type DockEdge = "left" | "right" | "top" | "bottom";
export interface FloatingWindow {
  id: string;
  panel: PanelId;
  x: number;
  y: number;
  width: number;
  height: number;
  z: number;
  minimized: boolean;
  maximized: boolean;
}
export interface WorkspaceLayout {
  dock: Dock;
  floating: FloatingWindow[];
  taskbarSide: TaskbarSide;
}
export interface Workspace extends WorkspaceLayout {
  id: string;
  name: string;
  builtin?: boolean;
  graphFocus?: Record<string, string>;
}

export const uid = () => Math.random().toString(36).slice(2, 8);

export const leaf = (panel: PanelId): Dock => ({ t: "leaf", id: uid(), panel });
export const emptyDock = (): Dock => ({ t: "empty", id: uid() });
export const split = (dir: "h" | "v", ratio: number, a: Dock, b: Dock): Dock => ({ t: "split", id: uid(), dir, ratio, a, b });

export function mapDock(d: Dock, fn: (d: Dock) => Dock): Dock {
  const r = fn(d);
  if (r.t === "split") return { ...r, a: mapDock(r.a, fn), b: mapDock(r.b, fn) };
  if (r.t === "tabs") return { ...r, items: r.items.map((item) => mapDock(item, fn)) };
  return r;
}

export function findLeaf(d: Dock, id: string): Extract<Dock, { t: "leaf" }> | null {
  if (d.t === "leaf") return d.id === id ? d : null;
  if (d.t === "split") return findLeaf(d.a, id) ?? findLeaf(d.b, id);
  if (d.t === "tabs") return d.items.map((item) => findLeaf(item, id)).find((item) => item !== null) ?? null;
  return null;
}

export function leaves(d: Dock): Extract<Dock, { t: "leaf" }>[] {
  if (d.t === "leaf") return [d];
  if (d.t === "split") return [...leaves(d.a), ...leaves(d.b)];
  return d.t === "tabs" ? d.items.flatMap(leaves) : [];
}

export function splitLeaf(d: Dock, id: string, dir: "h" | "v", panel: PanelId): Dock {
  if (d.t === "empty") return d.id === id ? leaf(panel) : d;
  if (d.t === "leaf") return d.id === id ? split(dir, 0.5, d, leaf(panel)) : d;
  if (d.t === "split") return { ...d, a: splitLeaf(d.a, id, dir, panel), b: splitLeaf(d.b, id, dir, panel) };
  return { ...d, items: d.items.map((item) => splitLeaf(item, id, dir, panel)) };
}

export function removeLeaf(d: Dock, id: string): Dock {
  if (d.t === "empty") return d;
  if (d.t === "leaf") return d.id === id ? emptyDock() : d;
  if (d.t === "tabs") {
    const items = d.items.map((item) => removeLeaf(item, id));
    const kept = items.flatMap((item) => item.t === "empty" ? [] : [item]);
    if (!kept.length) return emptyDock();
    if (kept.length === 1) return kept[0];
    const active = items.slice(0, d.active).filter((item) => item.t !== "empty").length;
    return { ...d, items: kept, active: Math.min(active, kept.length - 1) };
  }
  if (d.a.t === "leaf" && d.a.id === id) return d.b;
  if (d.b.t === "leaf" && d.b.id === id) return d.a;
  const a = removeLeaf(d.a, id);
  const b = removeLeaf(d.b, id);
  if (a.t === "empty") return b;
  if (b.t === "empty") return a;
  return { ...d, a, b };
}

export function insertLeafAtEdge(d: Dock, targetId: string, panel: PanelId, id: string, edge: DockEdge): Dock {
  if (d.t === "empty") return d;
  if (d.t === "leaf") {
    if (d.id !== targetId) return d;
    const inserted: Dock = { t: "leaf", id, panel };
    const horizontal = edge === "left" || edge === "right";
    const before = edge === "left" || edge === "top";
    return horizontal
      ? split("h", 0.5, before ? inserted : d, before ? d : inserted)
      : split("v", 0.5, before ? inserted : d, before ? d : inserted);
  }
  if (d.t === "tabs") {
    const items = d.items.map((item) => insertLeafAtEdge(item, targetId, panel, id, edge));
    return items.some((item, index) => item !== d.items[index]) ? { ...d, items } : d;
  }
  const a = insertLeafAtEdge(d.a, targetId, panel, id, edge);
  if (a !== d.a) return { ...d, a };
  const b = insertLeafAtEdge(d.b, targetId, panel, id, edge);
  return b !== d.b ? { ...d, b } : d;
}

export function tabLeafIntoTarget(d: Dock, targetId: string, panel: PanelId, id: string): Dock {
  if (d.t === "empty") return d;
  if (d.t === "leaf") {
    return d.id === targetId ? { t: "tabs", id: uid(), active: 1, items: [d, { t: "leaf", id, panel }] } : d;
  }
  if (d.t === "split") {
    const a = tabLeafIntoTarget(d.a, targetId, panel, id);
    if (a !== d.a) return { ...d, a };
    const b = tabLeafIntoTarget(d.b, targetId, panel, id);
    return b !== d.b ? { ...d, b } : d;
  }
  const directTab = d.items.findIndex((item) => item.t === "leaf" && item.id === targetId);
  if (directTab >= 0) return { ...d, active: d.items.length, items: [...d.items, { t: "leaf", id, panel }] };
  const items = d.items.map((item) => tabLeafIntoTarget(item, targetId, panel, id));
  return items.some((item, index) => item !== d.items[index]) ? { ...d, items } : d;
}

export function setActiveTab(d: Dock, groupId: string, active: number): Dock {
  if (d.t === "tabs" && d.id === groupId) return { ...d, active: Math.max(0, Math.min(d.items.length - 1, active)) };
  if (d.t === "split") {
    const a = setActiveTab(d.a, groupId, active);
    if (a !== d.a) return { ...d, a };
    const b = setActiveTab(d.b, groupId, active);
    return b !== d.b ? { ...d, b } : d;
  }
  if (d.t === "tabs") {
    const items = d.items.map((item) => setActiveTab(item, groupId, active));
    return items.some((item, index) => item !== d.items[index]) ? { ...d, items } : d;
  }
  return d;
}

export function setPanel(d: Dock, id: string, panel: PanelId): Dock {
  return mapDock(d, (x) => (x.t === "leaf" && x.id === id ? { ...x, panel } : x));
}

export function setRatio(d: Dock, id: string, ratio: number): Dock {
  return mapDock(d, (x) => (x.t === "split" && x.id === id ? { ...x, ratio: Math.min(0.9, Math.max(0.1, ratio)) } : x));
}

export function swapPanels(d: Dock, a: string, b: string): Dock {
  const la = findLeaf(d, a);
  const lb = findLeaf(d, b);
  if (!la || !lb) return d;
  return mapDock(d, (x) => {
    if (x.t === "leaf" && x.id === a) return { ...x, panel: lb.panel };
    if (x.t === "leaf" && x.id === b) return { ...x, panel: la.panel };
    return x;
  });
}

const SIDES: TaskbarSide[] = ["top", "right", "bottom", "left"];
const PANEL_IDS = new Set(PANELS.map((panel) => panel.id));

export function isDock(value: unknown): value is Dock {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const node = value as Record<string, unknown>;
  if (node.t === "empty") return typeof node.id === "string";
  if (node.t === "leaf") return typeof node.id === "string" && typeof node.panel === "string" && PANEL_IDS.has(node.panel as PanelId);
  if (node.t === "tabs") return typeof node.id === "string" && Array.isArray(node.items) && node.items.length > 0 && Number.isInteger(node.active) && (node.active as number) >= 0 && (node.active as number) < node.items.length && node.items.every(isDock);
  return node.t === "split" && typeof node.id === "string" && (node.dir === "h" || node.dir === "v") && typeof node.ratio === "number" && Number.isFinite(node.ratio) && node.ratio > 0 && node.ratio < 1 && isDock(node.a) && isDock(node.b);
}

export function normalizeWorkspaceLayout(raw: unknown, fallbackDock: Dock): WorkspaceLayout {
  if (isDock(raw)) return { dock: raw, floating: [], taskbarSide: "bottom" };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { dock: fallbackDock, floating: [], taskbarSide: "bottom" };
  const data = raw as Partial<WorkspaceLayout> & { format?: string; version?: number };
  if (data.format !== "lab.workspace" || data.version !== 1 || !isDock(data.dock)) return { dock: fallbackDock, floating: [], taskbarSide: "bottom" };
  const floating = Array.isArray(data.floating) ? data.floating.flatMap((item): FloatingWindow[] => {
    if (!item || typeof item !== "object") return [];
    const w = item as FloatingWindow;
    if (typeof w.id !== "string" || !PANEL_IDS.has(w.panel) || ![w.x, w.y, w.width, w.height, w.z].every((v) => Number.isFinite(v))) return [];
    return [{ id: w.id, panel: w.panel, x: w.x, y: w.y, width: Math.max(240, w.width), height: Math.max(160, w.height), z: w.z, minimized: Boolean(w.minimized), maximized: Boolean(w.maximized) }];
  }) : [];
  return { dock: data.dock, floating, taskbarSide: SIDES.includes(data.taskbarSide as TaskbarSide) ? data.taskbarSide! : "bottom" };
}

export function normalizeWorkspaceGraphFocus(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const focus = (raw as { graphFocus?: unknown }).graphFocus;
  if (!focus || typeof focus !== "object" || Array.isArray(focus)) return {};
  return Object.fromEntries(Object.entries(focus).filter(([projectId, graphId]) => projectId.length > 0 && typeof graphId === "string" && graphId.length > 0));
}

export function workspaceDocument(layout: WorkspaceLayout, graphFocus: Record<string, string> = {}) {
  return { format: "lab.workspace" as const, version: 1 as const, ...layout, graphFocus };
}

/** Upgrade only the untouched v1 World layout; preserve user-arranged docks. */
export function migrateDefaultWorldDock(saved: Dock, currentDefault: Dock): Dock {
  if (
    saved.t !== "split" ||
    saved.dir !== "h" ||
    Math.abs(saved.ratio - 0.62) > 0.001 ||
    saved.a.t !== "leaf" ||
    saved.a.panel !== "game" ||
    saved.b.t !== "split" ||
    saved.b.dir !== "v" ||
    Math.abs(saved.b.ratio - 0.6) > 0.001 ||
    saved.b.a.t !== "leaf" ||
    saved.b.a.panel !== "nodes" ||
    saved.b.b.t !== "leaf" ||
    saved.b.b.panel !== "inspector" ||
    currentDefault.t !== "split" ||
    currentDefault.b.t !== "split"
  ) return saved;

  return { ...saved, ratio: currentDefault.ratio, b: { ...saved.b, ratio: currentDefault.b.ratio } };
}

export function builtinWorkspaces(): Workspace[] {
  const layout = (dock: Dock): WorkspaceLayout => ({ dock, floating: [], taskbarSide: "bottom" });
  return [
    {
      id: "lab",
      name: "Lab",
      builtin: true,
      ...layout(split("h", 0.55, split("v", 0.7, leaf("nodes"), leaf("inspector")), split("v", 0.58, leaf("viewport"), leaf("image")))),
    },
    {
      id: "world",
      name: "World",
      builtin: true,
      ...layout(split("h", 0.58, leaf("game"), split("v", 0.67, leaf("nodes"), leaf("inspector")))),
    },
    { id: "play", name: "Play", builtin: true, ...layout(leaf("game")) },
    {
      id: "textures",
      name: "Textures",
      builtin: true,
      ...layout(split("h", 0.5, split("v", 0.74, leaf("nodes"), leaf("inspector")), leaf("image"))),
    },
    {
      id: "hub",
      name: "Hub",
      builtin: true,
      ...layout(split("h", 0.6, leaf("sources"), split("v", 0.5, leaf("library"), leaf("embed")))),
    },
  ];
}
