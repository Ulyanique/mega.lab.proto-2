"use client";
import { useEffect, useRef } from "react";
import { useLab } from "@/store/lab";
import { NODE_MAP } from "@/kernel/nodes";
import { ViewEngine } from "../viewEngine";
import { useResult, useSize } from "../hooks";

export default function ViewportPanel() {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const eng = useRef<ViewEngine | null>(null);
  const size = useSize(host);
  const res = useResult();
  const target = useLab((s) => s.viewTarget);
  const graph = useLab((s) => s.graph);

  useEffect(() => {
    if (!canvas.current) return;
    const e = new ViewEngine(canvas.current);
    eng.current = e;
    return () => {
      e.dispose();
      eng.current = null;
    };
  }, []);

  useEffect(() => {
    eng.current?.resize(size.w, size.h);
  }, [size]);

  const node = graph.nodes.find((n) => n.id === target);
  const def = node && NODE_MAP.get(node.type);
  const port = def?.outputs[0];
  const value = node && port ? res.out.get(node.id)?.[port.id] : undefined;

  useEffect(() => {
    eng.current?.show(target ?? "", port?.type ?? null, value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, target, port?.type]);

  return (
    <div ref={host} className="scroll" style={{ overflow: "hidden" }}>
      <canvas ref={canvas} className="fill" />
      <div className="hud">
        {node ? `${def?.title}  ·  ${port?.type}` : ""}
        {res.err.get(target ?? "") ? `\n⚠ ${res.err.get(target ?? "")}` : ""}
      </div>
      {!node && <div className="empty">select a node to preview it</div>}
    </div>
  );
}
