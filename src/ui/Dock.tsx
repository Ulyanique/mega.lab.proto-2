"use client";
import { useRef, useState, type ReactNode } from "react";
import { useLab } from "@/store/lab";
import { PANELS, findLeaf, leaves, type Dock, type FloatingWindow, type PanelId, type TaskbarSide } from "@/store/dock";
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

function Frame({ leaf, maximised }: { leaf: Extract<Dock, { t: "leaf" }>; maximised?: boolean }) {
  const { split, close, changePanel, swap, maximise, floatPanel } = useLab.getState();
  const meta = PANELS.find((p) => p.id === leaf.panel)?.hint ?? "";
  return (
    <div className="frame" onPointerDownCapture={() => (focus.leaf = leaf.id)}>
      <div
        className="head"
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData("text/lab-leaf", leaf.id);
          e.dataTransfer.effectAllowed = "move";
        }}
        onDragOver={(e) => e.dataTransfer.types.includes("text/lab-leaf") && e.preventDefault()}
        onDrop={(e) => {
          const src = e.dataTransfer.getData("text/lab-leaf");
          if (src && src !== leaf.id) swap(src, leaf.id);
        }}
        onDoubleClick={() => maximise(maximised ? null : leaf.id)}
      >
        <select value={leaf.panel} onChange={(e) => changePanel(leaf.id, e.target.value as PanelId)} aria-label="panel type">
          {PANELS.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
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
    </div>
  );
}

function EmptyDock() {
  return <div className="empty-dock"><b>Workspace is clear</b><span>Open a panel from the taskbar, or press ⌘K.</span></div>;
}

function Tree({ d }: { d: Dock }) {
  const ratio = useLab((s) => s.ratio);
  const ref = useRef<HTMLDivElement>(null);
  if (d.t === "empty") return <EmptyDock />;
  if (d.t === "leaf") return <Frame leaf={d} />;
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
        if ((event.target as HTMLElement).closest("button")) return;
        beginDrag(event, "move");
      }} onDoubleClick={() => maximizeFloating(win.id)}>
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
