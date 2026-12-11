"use client";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useLab } from "@/store/lab";
import { NODES, isMat, isMesh, isTex } from "@/kernel/nodes";
import { groupIdFromNodeType, resolveNodeDefinition } from "@/kernel/groups";
import type { GroupDefinition } from "@/kernel/project";
import { PORT_COLOR, canConnect, type GNode, type PortType, type Tex, type Value } from "@/kernel/types";
import { constTex, texToCanvas } from "@/kernel/texture";
import { useResult } from "../hooks";

const W = 176;
const HEAD = 22;
const ROW = 18;
const TH = 64;

function metrics(n: GNode, groups: GroupDefinition[]) {
  const d = resolveNodeDefinition(n.type, groups);
  const rows = Math.max(1, d ? Math.max(d.inputs.length, d.outputs.length) : 1);
  const thumb = !!d?.outputs.some((o) => o.type === "tex" || o.type === "material");
  return { d, rows, thumb, h: HEAD + rows * ROW + 6 + (thumb ? TH : 0) };
}

function nodeLabel(n: GNode, output: Record<string, Value> | undefined, groups: GroupDefinition[]): string {
  if (n.type === "part.iso" || n.type === "part.catalog") {
    const mesh = output?.out;
    if (isMesh(mesh)) return mesh.designation;

    const params = n.params;
    if (n.type === "part.catalog") return String(params.partId ?? "Catalog Part");
    const standard = String(params.std ?? "ISO Part");
    if (standard === "ISO 15") return `Bearing ${String(params.bearing ?? "6204")} · ${standard}`;
    if (standard === "ISO 53") return `Gear m${String(params.module ?? 2)} z${String(params.teeth ?? 24)} · ${standard}`;
    const size = String(params.size ?? "M10");
    const length = String(params.length ?? 40);
    return `${size}×${length} · ${standard}`;
  }
  return resolveNodeDefinition(n.type, groups)?.title ?? n.type;
}

const portY = (n: GNode, i: number) => n.y + HEAD + i * ROW + ROW / 2 + 1;

function thumbOf(out: Record<string, Value> | undefined, outs: { id: string }[]): Tex | null {
  if (!out) return null;
  for (const o of outs) {
    const v = out[o.id];
    if (isTex(v)) return v;
    if (isMat(v)) return v.albedo ?? constTex(8, v.color);
  }
  return null;
}

const Thumb = memo(function Thumb({ tex }: { tex: Tex | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current && tex) texToCanvas(tex, ref.current);
  }, [tex]);
  return (
    <div className="th">
      <canvas ref={ref} width={8} height={8} />
    </div>
  );
});

interface MenuState {
  sx: number;
  sy: number;
  wx: number;
  wy: number;
  from?: { node: string; port: string; type: PortType };
}

export default function NodesPanel() {
  const graph = useLab((s) => s.graph);
  const groups = useLab((s) => s.projectDocument.groups);
  const groupPath = useLab((s) => s.groupPath);
  const selected = useLab((s) => s.selected);
  const selectedNodes = useLab((s) => s.selectedNodes);
  const { select, toggleNodeSelection, moveNodes, setSelection, undo, redo, copyNodes, pasteNodes, duplicateNodes, selectAll, connect, removeEdge, removeNodes, addNode, openGroup, closeGroup } = useLab.getState();
  const res = useResult();
  const root = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ x: 30, y: 20, k: 0.85 });
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);
  const drag = useRef<
    | { t: "pan"; sx: number; sy: number; vx: number; vy: number; moved: boolean }
    | { t: "node"; id: string; sx: number; sy: number; ox: number; oy: number; group: Record<string, { x: number; y: number }> }
    | { t: "box"; x0: number; y0: number; additive: boolean }
    | { t: "link"; from: string; fromPort: string; type: PortType }
    | null
  >(null);
  const [link, setLink] = useState<{ x: number; y: number; from: string; fromPort: string } | null>(null);
  const [selEdge, setSelEdge] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const canUndo = useLab((s) => s.canUndo);
  const canRedo = useLab((s) => s.canRedo);
  const mouse = useRef({ x: 200, y: 120 });

  const byId = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph.nodes]);
  const connected = useMemo(() => {
    const s = new Set<string>();
    graph.edges.forEach((e) => {
      s.add(`${e.from}:${e.fromPort}:out`);
      s.add(`${e.to}:${e.toPort}:in`);
    });
    return s;
  }, [graph.edges]);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const h = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      setView((v) => {
        const k2 = Math.max(0.25, Math.min(1.8, v.k * Math.exp(-e.deltaY * 0.0015)));
        const wx = (mx - v.x) / v.k;
        const wy = (my - v.y) / v.k;
        return { k: k2, x: mx - wx * k2, y: my - wy * k2 };
      });
    };
    el.addEventListener("wheel", h, { passive: false });
    return () => el.removeEventListener("wheel", h);
  }, []);

  const toWorld = (cx: number, cy: number) => {
    const r = root.current!.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (cx - r.left - v.x) / v.k, y: (cy - r.top - v.y) / v.k, sx: cx - r.left, sy: cy - r.top };
  };

  const onDown = (e: React.PointerEvent) => {
    root.current?.focus({ preventScroll: true });
    setMenu(null);
    const t = e.target as HTMLElement;
    const portEl = t.closest("[data-port]") as HTMLElement | null;
    const nodeEl = t.closest("[data-node]") as HTMLElement | null;
    root.current!.setPointerCapture(e.pointerId);
    if (portEl) {
      const node = portEl.dataset.node!;
      const pid = portEl.dataset.pid!;
      if (portEl.dataset.dir === "out") {
        drag.current = { t: "link", from: node, fromPort: pid, type: portEl.dataset.type as PortType };
        const w = toWorld(e.clientX, e.clientY);
        setLink({ x: w.x, y: w.y, from: node, fromPort: pid });
      } else {
        const ed = [...graph.edges].reverse().find((x) => x.to === node && x.toPort === pid);
        if (ed) {
          removeEdge(ed.id);
          const src = byId.get(ed.from);
          const type = resolveNodeDefinition(src?.type ?? "", groups)?.outputs.find((o) => o.id === ed.fromPort)?.type ?? "number";
          drag.current = { t: "link", from: ed.from, fromPort: ed.fromPort, type };
          const w = toWorld(e.clientX, e.clientY);
          setLink({ x: w.x, y: w.y, from: ed.from, fromPort: ed.fromPort });
        }
      }
      return;
    }
    if (nodeEl) {
      const id = nodeEl.dataset.node!;
      if (e.ctrlKey || e.metaKey || e.shiftKey) {
        toggleNodeSelection(id);
        drag.current = null;
        return;
      }
      const n = byId.get(id)!;
      const current = useLab.getState().selectedNodes;
      if (!(current.length > 1 && current.includes(id))) select(id);
      setSelEdge(null);
      const ids = useLab.getState().selectedNodes.includes(id) ? useLab.getState().selectedNodes : [id];
      const group: Record<string, { x: number; y: number }> = {};
      for (const gid of ids) {
        const gn = byId.get(gid);
        if (gn) group[gid] = { x: gn.x, y: gn.y };
      }
      drag.current = { t: "node", id, sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y, group };
      return;
    }
    if (e.shiftKey) {
      const w = toWorld(e.clientX, e.clientY);
      drag.current = { t: "box", x0: w.x, y0: w.y, additive: e.ctrlKey || e.metaKey };
      setBox({ x0: w.x, y0: w.y, x1: w.x, y1: w.y });
      return;
    }
    drag.current = { t: "pan", sx: e.clientX, sy: e.clientY, vx: viewRef.current.x, vy: viewRef.current.y, moved: false };
  };

  const onMove = (e: React.PointerEvent) => {
    const w = toWorld(e.clientX, e.clientY);
    mouse.current = { x: w.sx, y: w.sy };
    const d = drag.current;
    if (!d) return;
    if (d.t === "pan") {
      const dx = e.clientX - d.sx;
      const dy = e.clientY - d.sy;
      if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
      setView((v) => ({ ...v, x: d.vx + dx, y: d.vy + dy }));
    } else if (d.t === "node") {
      const dx = Math.round((e.clientX - d.sx) / viewRef.current.k);
      const dy = Math.round((e.clientY - d.sy) / viewRef.current.k);
      const next: Record<string, { x: number; y: number }> = {};
      for (const [gid, o] of Object.entries(d.group)) next[gid] = { x: o.x + dx, y: o.y + dy };
      moveNodes(next, `move:${d.id}`);
    } else if (d.t === "box") {
      setBox({ x0: d.x0, y0: d.y0, x1: w.x, y1: w.y });
    } else {
      setLink((l) => (l ? { ...l, x: w.x, y: w.y } : l));
    }
  };

  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.t === "box") {
      const b = box;
      setBox(null);
      if (b) {
        const xa = Math.min(b.x0, b.x1);
        const xb = Math.max(b.x0, b.x1);
        const ya = Math.min(b.y0, b.y1);
        const yb = Math.max(b.y0, b.y1);
        const hit = graph.nodes.filter((n) => n.x < xb && n.x + W > xa && n.y < yb && n.y + metrics(n, groups).h > ya).map((n) => n.id);
        setSelection(d.additive ? [...new Set([...selectedNodes, ...hit])] : hit);
        setSelEdge(null);
      }
      return;
    }
    if (d.t === "pan" && !d.moved) {
      select(null);
      setSelEdge(null);
    }
    if (d.t === "link") {
      setLink(null);
      const el = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest("[data-port]") as HTMLElement | null;
      if (el && el.dataset.dir === "in") connect(d.from, d.fromPort, el.dataset.node!, el.dataset.pid!);
      else if (!el) {
        const w = toWorld(e.clientX, e.clientY);
        setMenu({ sx: w.sx, sy: w.sy, wx: w.x, wy: w.y, from: { node: d.from, port: d.fromPort, type: d.type } });
      }
    }
  };

  const onKey = (e: React.KeyboardEvent) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && k === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && k === "y") {
      e.preventDefault();
      redo();
      return;
    }
    if (mod && k === "a") {
      e.preventDefault();
      selectAll();
      return;
    }
    if (mod && k === "c") {
      e.preventDefault();
      copyNodes();
      return;
    }
    if (mod && k === "v") {
      e.preventDefault();
      const m = mouse.current;
      const v = viewRef.current;
      pasteNodes({ x: (m.x - v.x) / v.k, y: (m.y - v.y) / v.k });
      return;
    }
    if (mod && k === "d") {
      e.preventDefault();
      duplicateNodes();
      return;
    }
    if (mod) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      if (selEdge) {
        removeEdge(selEdge);
        setSelEdge(null);
      } else if (selectedNodes.length) removeNodes(selectedNodes);
      else if (selected) removeNodes([selected]);
    } else if (e.key === " ") {
      e.preventDefault();
      const m = mouse.current;
      const v = viewRef.current;
      setMenu({ sx: m.x, sy: m.y, wx: (m.x - v.x) / v.k, wy: (m.y - v.y) / v.k });
    } else if (e.key === "Escape") setMenu(null);
    else if (e.key === "f" || e.key === "F") fitAll();
  };

  const fitAll = () => {
    const el = root.current;
    if (!el || !graph.nodes.length) return;
    let x0 = 1e9;
    let y0 = 1e9;
    let x1 = -1e9;
    let y1 = -1e9;
    for (const n of graph.nodes) {
      const m = metrics(n, groups);
      x0 = Math.min(x0, n.x);
      y0 = Math.min(y0, n.y);
      x1 = Math.max(x1, n.x + W);
      y1 = Math.max(y1, n.y + m.h);
    }
    const k = Math.max(0.25, Math.min(1.2, Math.min((el.clientWidth - 60) / (x1 - x0), (el.clientHeight - 60) / (y1 - y0))));
    setView({ k, x: (el.clientWidth - (x1 - x0) * k) / 2 - x0 * k, y: (el.clientHeight - (y1 - y0) * k) / 2 - y0 * k });
  };

  const zoomBy = (f: number) => {
    const el = root.current;
    if (!el) return;
    setView((v) => {
      const k2 = Math.max(0.25, Math.min(1.8, v.k * f));
      const mx = el.clientWidth / 2;
      const my = el.clientHeight / 2;
      const wx = (mx - v.x) / v.k;
      const wy = (my - v.y) / v.k;
      return { k: k2, x: mx - wx * k2, y: my - wy * k2 };
    });
  };

  const pick = (type: string) => {
    if (!menu) return;
    const id = addNode(type, Math.round(menu.wx), Math.round(menu.wy));
    if (menu.from) {
      const def = resolveNodeDefinition(type, groups)!;
      const target = def.inputs.find((p) => canConnect(menu.from!.type, p.type));
      if (target) connect(menu.from.node, menu.from.port, id, target.id);
    }
    setMenu(null);
    root.current?.focus();
  };

  const edgePath = (ax: number, ay: number, bx: number, by: number) => {
    const dx = Math.max(40, Math.abs(bx - ax) * 0.5);
    return `M${ax},${ay} C${ax + dx},${ay} ${bx - dx},${by} ${bx},${by}`;
  };

  return (
    <div
      ref={root}
      className="ne"
      tabIndex={0}
      style={{ backgroundSize: `${24 * view.k}px ${24 * view.k}px`, backgroundPosition: `${view.x}px ${view.y}px`, outline: "none" }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onKeyDown={onKey}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest("[data-node]")) return;
        const w = toWorld(e.clientX, e.clientY);
        setMenu({ sx: w.sx, sy: w.sy, wx: w.x, wy: w.y });
      }}
    >
      {groupPath.length > 0 && (
        <div style={{ position: "absolute", zIndex: 5, top: 8, left: 8, display: "flex", alignItems: "center", gap: 8, padding: "5px 8px", background: "var(--panel)", border: "1px solid var(--line2)", borderRadius: 4 }} onPointerDown={(event) => event.stopPropagation()}>
          <button className="btn sm" onClick={closeGroup}>← parent</button>
          <span className="dim">Editing group: {groupPath.map((id) => groups.find((group) => group.id === id)?.name ?? id).join(" / ")}</span>
        </div>
      )}
      <div className="ne-layer" style={{ transform: `translate(${view.x}px,${view.y}px) scale(${view.k})` }}>
        <svg style={{ position: "absolute", left: 0, top: 0, overflow: "visible", pointerEvents: "none" }} width={1} height={1}>
          {graph.edges.map((e) => {
            const a = byId.get(e.from);
            const b = byId.get(e.to);
            if (!a || !b) return null;
            const ad = resolveNodeDefinition(a.type, groups);
            const bd = resolveNodeDefinition(b.type, groups);
            const oi = ad?.outputs.findIndex((p) => p.id === e.fromPort) ?? 0;
            const ii = bd?.inputs.findIndex((p) => p.id === e.toPort) ?? 0;
            const type = ad?.outputs[oi]?.type ?? "number";
            const p = edgePath(a.x + W, portY(a, oi), b.x, portY(b, ii));
            return (
              <g key={e.id}>
                <path d={p} stroke={selEdge === e.id ? "#fff" : PORT_COLOR[type]} strokeWidth={selEdge === e.id ? 2 : 1.4} fill="none" opacity={selEdge === e.id ? 1 : 0.75} />
                <path
                  d={p}
                  stroke="transparent"
                  strokeWidth={12}
                  fill="none"
                  style={{ pointerEvents: "stroke", cursor: "pointer" }}
                  onPointerDown={(ev) => {
                    ev.stopPropagation();
                    setSelEdge(e.id);
                    select(null);
                    root.current?.focus();
                  }}
                />
              </g>
            );
          })}
          {link &&
            (() => {
              const a = byId.get(link.from);
              if (!a) return null;
              const oi = resolveNodeDefinition(a.type, groups)?.outputs.findIndex((p) => p.id === link.fromPort) ?? 0;
              return <path d={edgePath(a.x + W, portY(a, oi), link.x, link.y)} stroke="#fff" strokeDasharray="4 3" strokeWidth={1.3} fill="none" opacity={0.8} />;
            })()}
        </svg>

        {graph.nodes.map((n) => {
          const m = metrics(n, groups);
          const d = m.d;
          const err = res.err.get(n.id);
          const label = nodeLabel(n, res.out.get(n.id), groups);
          return (
            <div
              key={n.id}
              data-node={n.id}
              className={`nd ${selectedNodes.includes(n.id) ? "sel1" : ""} ${err ? "err" : ""}`}
              style={{ left: n.x, top: n.y, width: W, height: m.h }}
              title={err ?? label}
              onDoubleClick={(event) => {
                const groupId = groupIdFromNodeType(n.type);
                if (groupId) {
                  event.stopPropagation();
                  openGroup(groupId);
                }
              }}
            >
              <div className="nd-h">
                <b title={label} style={{ fontWeight: 500, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{label}</b>
                <span>{d?.origin}</span>
              </div>
              {Array.from({ length: m.rows }).map((_, i) => {
                const inp = d?.inputs[i];
                const out = d?.outputs[i];
                return (
                  <div className="pr" key={i}>
                    {inp && (
                      <>
                        <span
                          className="pt in"
                          data-port
                          data-node={n.id}
                          data-pid={inp.id}
                          data-dir="in"
                          data-type={inp.type}
                          title={`${inp.label}: ${inp.type}${inp.multi ? " (multi)" : ""}`}
                          style={{ color: PORT_COLOR[inp.type], borderColor: PORT_COLOR[inp.type], background: connected.has(`${n.id}:${inp.id}:in`) ? PORT_COLOR[inp.type] : undefined }}
                        />
                        <span style={{ paddingLeft: 10 }}>{inp.label}</span>
                      </>
                    )}
                    {out && (
                      <>
                        <span style={{ marginLeft: "auto", paddingRight: 10 }}>{out.label}</span>
                        <span
                          className="pt out"
                          data-port
                          data-node={n.id}
                          data-pid={out.id}
                          data-dir="out"
                          data-type={out.type}
                          title={`${out.label}: ${out.type}`}
                          style={{ color: PORT_COLOR[out.type], borderColor: PORT_COLOR[out.type], background: connected.has(`${n.id}:${out.id}:out`) ? PORT_COLOR[out.type] : undefined }}
                        />
                      </>
                    )}
                  </div>
                );
              })}
              {m.thumb && d && <Thumb tex={thumbOf(res.out.get(n.id), d.outputs)} />}
            </div>
          );
        })}
      </div>

      {menu && <AddMenu menu={menu} onPick={pick} onClose={() => setMenu(null)} />}
      {box && (
        <div
          className="marquee"
          style={{
            left: Math.min(box.x0, box.x1) * view.k + view.x,
            top: Math.min(box.y0, box.y1) * view.k + view.y,
            width: Math.abs(box.x1 - box.x0) * view.k,
            height: Math.abs(box.y1 - box.y0) * view.k,
          }}
        />
      )}
      {graph.nodes.length === 0 && (
        <div className="ne-empty">
          <b>Empty graph</b>
          <span>Press <kbd>Space</kbd> or double-click to add a node</span>
        </div>
      )}
      <div className="ne-bar" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
        <button className="ib" disabled={!canUndo} onClick={undo} title="Undo (Ctrl+Z)" aria-label="Undo">
          <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.4"><path d="M5.5 3 2.5 6l3 3M3 6h6.5a3.5 3.5 0 0 1 0 7H6" /></svg>
        </button>
        <button className="ib" disabled={!canRedo} onClick={redo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
          <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.4"><path d="m10.5 3 3 3-3 3M13 6H6.5a3.5 3.5 0 0 0 0 7H10" /></svg>
        </button>
        <i className="sep" />
        <button className="ib" onClick={() => zoomBy(1 / 1.2)} title="Zoom out" aria-label="Zoom out">−</button>
        <button className="ib txt" onClick={() => setView((v) => ({ ...v, k: 1 }))} title="Reset zoom">{Math.round(view.k * 100)}%</button>
        <button className="ib" onClick={() => zoomBy(1.2)} title="Zoom in" aria-label="Zoom in">+</button>
        <button className="ib txt" onClick={fitAll} title="Fit all (F)">fit</button>
        <i className="sep" />
        <span className="ne-meta">{graph.nodes.length} nodes · {graph.edges.length} links{selectedNodes.length > 1 ? ` · ${selectedNodes.length} selected` : ""}</span>
        <span className="grow" />
        <span className="ne-keys" title="Space add · drag port to empty: add & connect · Del remove · Ctrl+C/V/D copy, paste, duplicate · Ctrl+A all · Shift-drag: marquee · F fit · wheel zoom">
          <kbd>Space</kbd> add · <kbd>Del</kbd> remove · <kbd>Shift</kbd>+drag select · <kbd>Ctrl D</kbd> duplicate
        </span>
      </div>
    </div>
  );
}

function AddMenu({ menu, onPick, onClose }: { menu: MenuState; onPick: (t: string) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const list = useMemo(() => {
    const toks = q.toLowerCase().split(/\s+/).filter(Boolean);
    return NODES.filter((n) => (!menu.from || n.inputs.some((p) => canConnect(menu.from!.type, p.type)))).filter((n) => toks.every((t) => `${n.title} ${n.cat} ${n.origin} ${n.type}`.toLowerCase().includes(t)));
  }, [q, menu.from]);
  return (
    <div className="menu" style={{ left: Math.max(4, menu.sx), top: Math.max(4, menu.sy) }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <input
        ref={ref}
        value={q}
        placeholder={menu.from ? `nodes accepting ${menu.from.type} …` : "add node …"}
        onChange={(e) => {
          setQ(e.target.value);
          setI(0);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "ArrowDown") setI((x) => Math.min(list.length - 1, x + 1));
          else if (e.key === "ArrowUp") setI((x) => Math.max(0, x - 1));
          else if (e.key === "Enter" && list[i]) onPick(list[i].type);
          else if (e.key === "Escape") onClose();
        }}
      />
      <div className="list">
        {list.map((n, k) => {
          const head = k === 0 || n.cat !== list[k - 1]?.cat ? n.cat : null;
          return (
            <div key={n.type}>
              {head && <div className="cat">{head}</div>}
              <div className={`it ${k === i ? "on" : ""}`} onMouseEnter={() => setI(k)} onClick={() => onPick(n.type)}>
                <span>{n.title}</span>
                <span className="dim">{n.origin}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
