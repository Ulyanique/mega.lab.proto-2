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

export type Dock = { t: "leaf"; id: string; panel: PanelId } | { t: "split"; id: string; dir: "h" | "v"; ratio: number; a: Dock; b: Dock };

export const uid = () => Math.random().toString(36).slice(2, 8);

export const leaf = (panel: PanelId): Dock => ({ t: "leaf", id: uid(), panel });
export const split = (dir: "h" | "v", ratio: number, a: Dock, b: Dock): Dock => ({ t: "split", id: uid(), dir, ratio, a, b });

export function mapDock(d: Dock, fn: (d: Dock) => Dock): Dock {
  const r = fn(d);
  if (r.t === "split") return { ...r, a: mapDock(r.a, fn), b: mapDock(r.b, fn) };
  return r;
}

export function findLeaf(d: Dock, id: string): Dock | null {
  if (d.id === id) return d;
  if (d.t === "split") return findLeaf(d.a, id) ?? findLeaf(d.b, id);
  return null;
}

export function leaves(d: Dock): Dock[] {
  return d.t === "leaf" ? [d] : [...leaves(d.a), ...leaves(d.b)];
}

export function splitLeaf(d: Dock, id: string, dir: "h" | "v", panel: PanelId): Dock {
  if (d.t === "leaf") return d.id === id ? split(dir, 0.5, d, leaf(panel)) : d;
  return { ...d, a: splitLeaf(d.a, id, dir, panel), b: splitLeaf(d.b, id, dir, panel) };
}

export function removeLeaf(d: Dock, id: string): Dock {
  if (d.t === "leaf") return d;
  if (d.a.id === id) return d.b;
  if (d.b.id === id) return d.a;
  return { ...d, a: removeLeaf(d.a, id), b: removeLeaf(d.b, id) };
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
  if (!la || !lb || la.t !== "leaf" || lb.t !== "leaf") return d;
  return mapDock(d, (x) => {
    if (x.t === "leaf" && x.id === a) return { ...x, panel: lb.panel };
    if (x.t === "leaf" && x.id === b) return { ...x, panel: la.panel };
    return x;
  });
}

export interface Workspace {
  id: string;
  name: string;
  dock: Dock;
  builtin?: boolean;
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
  return [
    {
      id: "lab",
      name: "Lab",
      builtin: true,
      dock: split("h", 0.55, split("v", 0.7, leaf("nodes"), leaf("inspector")), split("v", 0.58, leaf("viewport"), leaf("image"))),
    },
    {
      id: "world",
      name: "World",
      builtin: true,
      dock: split("h", 0.58, leaf("game"), split("v", 0.67, leaf("nodes"), leaf("inspector"))),
    },
    { id: "play", name: "Play", builtin: true, dock: leaf("game") },
    {
      id: "textures",
      name: "Textures",
      builtin: true,
      dock: split("h", 0.5, split("v", 0.74, leaf("nodes"), leaf("inspector")), leaf("image")),
    },
    {
      id: "hub",
      name: "Hub",
      builtin: true,
      dock: split("h", 0.6, leaf("sources"), split("v", 0.5, leaf("library"), leaf("embed"))),
    },
  ];
}
