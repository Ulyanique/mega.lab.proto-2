"use client";
import { useRef, useState, type ReactNode } from "react";
import { useLab } from "@/store/lab";
import { PANELS, findLeaf, leaves, type Dock, type DockEdge, type FloatingWindow, type PanelId, type TaskbarSide } from "@/store/dock";
import NodesPanel from "./panels/NodesPanel";
import ViewportPanel from "./panels/ViewportPanel";
import ImagePanel from "./panels/ImagePanel";
import GamePanel from "./panels/GamePanel";
import InspectorPanel from "./panels/InspectorPanel";
import LibraryPanel from "./panels/LibraryPanel";
import SourcesPanel from "./panels/SourcesPanel";
import EmbedPanel from "./panels/EmbedPanel";

export const focus = { leaf: "" };

function Panel({ id }: { id: PanelId }): ReactNode {
  switch (id) {
    case "nodes": return <NodesPanel />;
    case "viewport": return <ViewportPanel />;
    case "image": return <ImagePanel />;
    case "game": return <GamePanel />;
    case "inspector": return <InspectorPanel />;
    case "library": return <LibraryPanel />;
    case "sources": return <SourcesPanel />;
    case "embed": return <EmbedPanel />;
  }
}

const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 12 12"><path d={d} /></svg>;

const PANEL_DRAG_TYPE = "application/x-lab-panel";

interface PanelDragPayload {
  kind: "dock" | "floating";
  id: string;
}

type DropTarget = { kind: "edge"; edge: DockEdge } | { kind: "tab" };

function parsePanelDrag(value: string): PanelDragPayload | null {
  try {
    const payload = JSON.parse(value) as Partial<PanelDragPayload>;
    return (payload.kind === "dock" || payload.kind === "floating") && typeof payload.id === "string" ? payload as PanelDragPayload : null;
  } catch {
    return null;
  }
}

function Frame({ leaf, maximised }: { leaf: Extract<Dock, { t: "leaf" }>; maximised?: boolean }) {
  const { split, close, changePanel, maximise, floatPanel, dockLeafAt, dockFloatingAt, dockLeafAsTab, dockFloatingAsTab } = useLab.getState();
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const meta = PANELS.find((p) => p.id === leaf.panel)?.hint ?? "";
  const targetAt = (event: React.DragEvent<HTMLDivElement>): DropTarget => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width;
    const y = (event.clientY - bounds.top) / bounds.height;
    const distances: [DockEdge, number][] = [["left", x], ["right", 1 - x], ["top", y], ["bottom", 1 - y]];
    const [edge, distance] = distances.reduce((closest, candidate) => candidate[1] < closest[1] ? candidate : closest);
    return distance <= 0.26 ? { kind: "edge", edge } : { kind: "tab" };
  };
  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes(PANEL_DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const target = targetAt(event);
    setDropTarget((current) => current?.kind === target.kind && (current.kind === "tab" || (target.kind === "edge" && current.edge === target.edge)) ? current : target);
  };
  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    const payload = parsePanelDrag(event.dataTransfer.getData(PANEL_DRAG_TYPE));
    if (!payload) return;
    event.preventDefault();
    event.stopPropagation();
    const target = targetAt(event);
    if (target.kind === "edge") {
      if (payload.kind === "dock") dockLeafAt(payload.id, leaf.id, target.edge);
      else dockFloatingAt(payload.id, leaf.id, target.edge);
    } else if (payload.kind === "dock") {
      dockLeafAsTab(payload.id, leaf.id);
    } else {
      dockFloatingAsTab(payload.id, leaf.id);
    }
    setDropTarget(null);
  };
  const leaveFrame = (event: React.DragEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(null);
  };
  const previewClass = dropTarget?.kind === "edge" ? `preview-${dropTarget.edge}` : "preview-tab";
  const dropLabel = dropTarget?.kind === "tab"
    ? "Add as tab"
    : dropTarget?.edge === "left" ? "Dock left" : dropTarget?.edge === "right" ? "Dock right" : dropTarget?.edge === "top" ? "Dock above" : dropTarget?.edge === "bottom" ? "Dock below" : "";
  return (
    <div className={`frame ${dropTarget ? `drop-target drop-${dropTarget.kind}` : ""}`} onPointerDownCapture={() => (focus.leaf = leaf.id)} onDragOver={handleDragOver} onDragLeave={leaveFrame} onDrop={handleDrop}>
      <div
        className="head"
        draggable
        onDragStart={(event) => {
          event.dataTransfer.setData(PANEL_DRAG_TYPE, JSON.stringify({ kind: "dock", id: leaf.id } satisfies PanelDragPayload));
          event.dataTransfer.effectAllowed = "move";
        }}
        onDragEnd={() => setDropTarget(null)}
        onDoubleClick={() => maximise(maximised ? null : leaf.id)}
      >
        <select value={leaf.panel} onChange={(event) => changePanel(leaf.id, event.target.value as PanelId)} aria-label="panel type">
          {PANELS.map((panel) => <option key={panel.id} value={panel.id}>{panel.title}</option>)}
        </select>
        <span className="meta">{meta}</span>
        <span className="grow" />
        <div className="tools">
          <button className="ib" title="split right" onClick={() => split(leaf.id, "h")}><Icon d="M1.5 1.5h9v9h-9zM6 1.5v9" /></button>
          <button className="ib" title="split down" onClick={() => split(leaf.id, "v")}><Icon d="M1.5 1.5h9v9h-9zM1.5 6h9" /></button>
          <button className="ib" title="detach as floating window" onClick={() => floatPanel(leaf.id)}><Icon d="M4 2h6v6M10 2L5 7M2 5v5h5" /></button>
          <button className="ib" title={maximised ? "restore" : "maximise"} onClick={() => maximise(maximised ? null : leaf.id)}>
            <Icon d={maximised ? "M3 1.5v1.5h-1.5M9 1.5v1.5h1.5M3 10.5v-1.5h-1.5M9 10.5v-1.5h1.5" : "M1.5 4.5v-3h3M10.5 4.5v-3h-3M1.5 7.5v3h3M10.5 7.5v3h-3"} />
          </button>
          <button className="ib" title="close panel" onClick={() => close(leaf.id)}><Icon d="M2.5 2.5l7 7M9.5 2.5l-7 7" /></button>
        </div>
      </div>
      <div className="body"><Panel id={leaf.panel} /></div>
      {dropTarget && <div className={`dock-drop-preview ${previewClass}`} aria-hidden="true"><span>{dropLabel}</span></div>}
    </div>
  );
}

function EmptyDock() {
  return <div className="empty-dock"><b>Workspace is clear</b><span>Open a panel from the taskbar, or press ⌘K.</span></div>;
}

function Tree({ d }: { d: Dock }) {
  const ratio = useLab((s) => s.ratio);
  const activateTab = useLab((s) => s.activateTab);
  const ref = useRef<HTMLDivElement>(null);
  if (d.t === "empty") return <EmptyDock />;
  if (d.t === "leaf") return <Frame leaf={d} />;
  if (d.t === "tabs") {
    const active = d.items[d.active];
    return (
      <div className="tab-group">
        <div className="tab-strip" role="tablist" aria-label="Panel tabs">
          {d.items.map((item, index) => {
            const panel = leaves(item)[0]?.panel;
            const title = PANELS.find((candidate) => candidate.id === panel)?.title ?? "Panel";
            return <button key={item.id} className={`dock-tab ${index === d.active ? "active" : ""}`} role="tab" aria-selected={index === d.active} onClick={() => activateTab(d.id, index)}>{title}</button>;
          })}
        </div>
        <div className="tab-content" role="tabpanel">{active && <Tree d={active} />}</div>
      </div>
    );
  }
  const onDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const rect = ref.current!.getBoundingClientRect();
    document.body.style.cursor = d.dir === "h" ? "col-resize" : "row-resize";
    const move = (ev: PointerEvent) => ratio(d.id, d.dir === "h" ? (ev.clientX - rect.left) / rect.width : (ev.clientY - rect.top) / rect.height);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.style.cursor = "";
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  return (
    <div ref={ref} className="split" style={{ flexDirection: d.dir === "h" ? "row" : "column" }}>
      <div style={{ flex: `${d.ratio} 1 0`, minWidth: 0, minHeight: 0 }}><Tree d={d.a} /></div>
      <div className={`gutter ${d.dir}`} onPointerDown={onDown} />
      <div style={{ flex: `${1 - d.ratio} 1 0`, minWidth: 0, minHeight: 0 }}><Tree d={d.b} /></div>
    </div>
  );
}

interface WindowDrag {
  mode: "move" | "resize";
  x: number;
  y: number;
  rect: { x: number; y: number; width: number; height: number };
}

function FloatingFrame({ window: win }: { window: FloatingWindow }) {
  const { focusFloating, minimizeFloating, maximizeFloating, closeFloating, dockFloating, setFloatingRect } = useLab.getState();
  const drag = useRef<WindowDrag | null>(null);
  const [rect, setRect] = useState({ x: win.x, y: win.y, width: win.width, height: win.height });
  const panel = PANELS.find((p) => p.id === win.panel);
  if (win.minimized) return null;
  const style: React.CSSProperties = win.maximized
    ? { inset: 0, zIndex: win.z }
    : { left: rect.x, top: rect.y, width: rect.width, height: rect.height, zIndex: win.z };
  const beginDrag = (event: React.PointerEvent, mode: WindowDrag["mode"]) => {
    event.preventDefault();
    event.stopPropagation();
    focusFloating(win.id);
    if (win.maximized) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { mode, x: event.clientX, y: event.clientY, rect: { ...rect } };
  };
  const moveDrag = (event: React.PointerEvent) => {
    const start = drag.current;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    setRect(start.mode === "move"
      ? { ...start.rect, x: Math.max(0, start.rect.x + dx), y: Math.max(0, start.rect.y + dy) }
      : { ...start.rect, width: Math.max(280, start.rect.width + dx), height: Math.max(190, start.rect.height + dy) });
  };
  const endDrag = (event: React.PointerEvent) => {
    const start = drag.current;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const next = start.mode === "move"
      ? { ...start.rect, x: Math.max(0, start.rect.x + dx), y: Math.max(0, start.rect.y + dy) }
      : { ...start.rect, width: Math.max(280, start.rect.width + dx), height: Math.max(190, start.rect.height + dy) };
    drag.current = null;
    setRect(next);
    setFloatingRect(win.id, next);
  };
  return (
    <div
      className={`floating-window ${win.maximized ? "maximized" : ""}`}
      style={style}
      onPointerDown={() => focusFloating(win.id)}
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <div className="floating-head" onPointerDown={(event) => {
        if ((event.target as HTMLElement).closest("button, .floating-drag-handle")) return;
        beginDrag(event, "move");
      }} onDoubleClick={() => maximizeFloating(win.id)}>
        <span className="floating-drag-handle" draggable title="Drag onto a dock panel edge" onDragStart={(event) => {
          event.dataTransfer.setData(PANEL_DRAG_TYPE, JSON.stringify({ kind: "floating", id: win.id } satisfies PanelDragPayload));
          event.dataTransfer.effectAllowed = "move";
        }}><Icon d="M3 2h6M3 5h6M3 8h6M3 11h6" /></span>
        <b>{panel?.title ?? win.panel}</b><span className="floating-meta">{panel?.hint}</span><span className="grow" />
        <button className="ib" title="dock back into workspace" onClick={() => dockFloating(win.id)}><Icon d="M2 2h8v8H2zM2 5h8" /></button>
        <button className="ib" title="minimize to taskbar" onClick={() => minimizeFloating(win.id)}><Icon d="M2 8.5h8" /></button>
        <button className="ib" title={win.maximized ? "restore window" : "maximize window"} onClick={() => maximizeFloating(win.id)}><Icon d={win.maximized ? "M3 2h7v7H3zM2 4v6h6" : "M1.5 1.5h9v9h-9z"} /></button>
        <button className="ib" title="close window" onClick={() => closeFloating(win.id)}><Icon d="M2.5 2.5l7 7M9.5 2.5l-7 7" /></button>
      </div>
      <div className="floating-body"><Panel id={win.panel} /></div>
      {!win.maximized && <div className="window-resize" title="resize window" onPointerDown={(event) => beginDrag(event, "resize")} />}
    </div>
  );
}

function Taskbar({ side }: { side: TaskbarSide }) {
  const floating = useLab((s) => s.floating);
  const workspaceId = useLab((s) => s.workspaceId);
  const { openPanel, focusFloating, setTaskbarSide } = useLab.getState();
  const sides: TaskbarSide[] = ["bottom", "left", "top", "right"];
  const next = sides[(sides.indexOf(side) + 1) % sides.length];
  return (
    <div className={`taskbar taskbar-${side}`}>
      <button className="taskbar-move" title={`Move taskbar to ${next}`} onClick={() => setTaskbarSide(next)}>⠿</button>
      {floating.filter((window) => window.minimized).map((window) => (
        <button key={`${workspaceId}-${window.id}`} className="taskbar-item minimized" title={`Restore ${PANELS.find((p) => p.id === window.panel)?.title ?? window.panel}`} onClick={() => focusFloating(window.id)}>
          {PANELS.find((p) => p.id === window.panel)?.title ?? window.panel}
        </button>
      ))}
      <span className="taskbar-divider" />
      {PANELS.map((panel) => (
        <button key={panel.id} className="taskbar-item" title={`Open ${panel.title} in a window`} onClick={() => openPanel(panel.id)}>{panel.title}</button>
      ))}
    </div>
  );
}

function FloatingLayer() {
  const floating = useLab((s) => s.floating);
  const workspaceId = useLab((s) => s.workspaceId);
  return <div className="floating-layer">{floating.map((window) => <FloatingFrame key={`${workspaceId}-${window.id}`} window={window} />)}</div>;
}

export default function DockView() {
  const dock = useLab((s) => s.dock);
  const maxLeaf = useLab((s) => s.maxLeaf);
  const taskbarSide = useLab((s) => s.taskbarSide);
  let content: ReactNode = <Tree d={dock} />;
  if (maxLeaf) {
    const leaf = findLeaf(dock, maxLeaf);
    if (leaf) content = <Frame leaf={leaf} maximised />;
  }
  return (
    <div className={`dock-shell taskbar-${taskbarSide}`}>
      <div className="workspace-canvas">{content}<FloatingLayer /></div>
      <Taskbar side={taskbarSide} />
    </div>
  );
}
