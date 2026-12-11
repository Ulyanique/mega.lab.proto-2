"use client";
import { useRef, type ReactNode } from "react";
import { useLab } from "@/store/lab";
import { PANELS, findLeaf, type Dock, type PanelId } from "@/store/dock";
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
    case "nodes":
      return <NodesPanel />;
    case "viewport":
      return <ViewportPanel />;
    case "image":
      return <ImagePanel />;
    case "game":
      return <GamePanel />;
    case "inspector":
      return <InspectorPanel />;
    case "library":
      return <LibraryPanel />;
    case "sources":
      return <SourcesPanel />;
    case "embed":
      return <EmbedPanel />;
  }
}

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 12 12">
    <path d={d} />
  </svg>
);

function Frame({ leaf, maximised }: { leaf: Extract<Dock, { t: "leaf" }>; maximised?: boolean }) {
  const { split, close, changePanel, swap, maximise } = useLab.getState();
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
          {PANELS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
        <span className="meta">{meta}</span>
        <span className="grow" />
        <div className="tools">
          <button className="ib" title="split right" onClick={() => split(leaf.id, "h")}>
            <Icon d="M1.5 1.5h9v9h-9zM6 1.5v9" />
          </button>
          <button className="ib" title="split down" onClick={() => split(leaf.id, "v")}>
            <Icon d="M1.5 1.5h9v9h-9zM1.5 6h9" />
          </button>
          <button className="ib" title={maximised ? "restore" : "maximise (double-click header)"} onClick={() => maximise(maximised ? null : leaf.id)}>
            <Icon d={maximised ? "M3 1.5v1.5h-1.5M9 1.5v1.5h1.5M3 10.5v-1.5h-1.5M9 10.5v-1.5h1.5" : "M1.5 4.5v-3h3M10.5 4.5v-3h-3M1.5 7.5v3h3M10.5 7.5v3h-3"} />
          </button>
          <button className="ib" title="close panel" onClick={() => close(leaf.id)}>
            <Icon d="M2.5 2.5l7 7M9.5 2.5l-7 7" />
          </button>
        </div>
      </div>
      <div className="body">
        <Panel id={leaf.panel} />
      </div>
    </div>
  );
}

function Tree({ d }: { d: Dock }) {
  const ratio = useLab((s) => s.ratio);
  const ref = useRef<HTMLDivElement>(null);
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
      <div style={{ flex: `${d.ratio} 1 0`, minWidth: 0, minHeight: 0 }}>
        <Tree d={d.a} />
      </div>
      <div className={`gutter ${d.dir}`} onPointerDown={onDown} />
      <div style={{ flex: `${1 - d.ratio} 1 0`, minWidth: 0, minHeight: 0 }}>
        <Tree d={d.b} />
      </div>
    </div>
  );
}

export default function DockView() {
  const dock = useLab((s) => s.dock);
  const maxLeaf = useLab((s) => s.maxLeaf);
  if (maxLeaf) {
    const l = findLeaf(dock, maxLeaf);
    if (l && l.t === "leaf") return <Frame leaf={l} maximised />;
  }
  return <Tree d={dock} />;
}
