"use client";
import { useEffect, useRef, useState } from "react";
import { exportGLTF } from "@/lib/export-actions";
import { useLab } from "@/store/lab";
import { resolveNodeDefinition } from "@/kernel/groups";
import { ViewEngine } from "../viewEngine";
import { supportsThreeShaderPrecision } from "../webglSupport";
import { useResult, useSize } from "../hooks";

export default function ViewportPanel() {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const eng = useRef<ViewEngine | null>(null);
  const [rendererError, setRendererError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const size = useSize(host);
  const res = useResult();
  const target = useLab((s) => s.viewTarget);
  const graph = useLab((s) => s.graph);
  const groups = useLab((s) => s.projectDocument.groups);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;

    try {
      const gl = element.getContext("webgl2", { antialias: true }) ?? element.getContext("webgl", { antialias: true });
      if (!gl || !supportsThreeShaderPrecision(gl)) {
        window.setTimeout(() => setRendererError("3D preview unavailable: this browser does not provide the shader precision required by Three.js."), 0);
        return;
      }
      const engine = new ViewEngine(element, gl, (message) => {
        window.setTimeout(() => setRendererError(`3D preview unavailable: ${message}`), 0);
      });
      eng.current = engine;
      return () => {
        engine.dispose();
        eng.current = null;
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown renderer error";
      window.setTimeout(() => setRendererError(`3D preview unavailable: ${message}`), 0);
    }
  }, []);

  useEffect(() => {
    eng.current?.resize(size.w, size.h);
  }, [size]);

  const node = graph.nodes.find((n) => n.id === target);
  const def = node && resolveNodeDefinition(node.type, groups);
  const port = def?.outputs[0];
  const value = node && port ? res.out.get(node.id)?.[port.id] : undefined;

  useEffect(() => {
    eng.current?.show(target ?? "", port?.type ?? null, value);
  }, [value, target, port?.type]);

  const canExportGLB = Boolean(node && port && ["mesh", "object", "scene"].includes(port.type));
  const exportCurrentGLB = async () => {
    if (!node) return;
    setExporting(true);
    try {
      const result = await exportGLTF(eng.current?.exportRoot() ?? null, `${node.type}-${node.id}`);
      useLab.getState().say(result.message);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div ref={host} className="scroll" style={{ overflow: "hidden" }}>
      <canvas ref={canvas} className="fill" style={rendererError ? { display: "none" } : undefined} />
      {!rendererError && (
        <div className="hud">
          {node ? `${def?.title}  ·  ${port?.type}` : ""}
          {res.err.get(target ?? "") ? `\n⚠ ${res.err.get(target ?? "")}` : ""}
        </div>
      )}
      {!rendererError && canExportGLB && (
        <button
          className="btn sm"
          aria-label="Export preview as GLB"
          disabled={exporting}
          onClick={() => void exportCurrentGLB()}
          style={{ position: "absolute", top: 6, right: 8, zIndex: 2 }}
        >
          {exporting ? "exporting…" : "GLB"}
        </button>
      )}
      {rendererError ? <div className="empty preview-error">{rendererError}</div> : !node && <div className="empty">select a node to preview it</div>}
    </div>
  );
}
