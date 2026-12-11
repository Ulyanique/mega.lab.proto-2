"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLab } from "@/store/lab";
import { isWorld } from "@/kernel/nodes";
import { GameEngine, type Hud } from "@/game/engine";
import { supportsThreeShaderPrecision } from "../webglSupport";
import { fallbackWorld } from "@/game/defaultWorld";
import { useDebounced, useResult, useSize } from "../hooks";

export default function GamePanel() {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const eng = useRef<GameEngine | null>(null);
  const size = useSize(host);
  const res = useResult();
  const graph = useLab((s) => s.graph);
  const selected = useLab((s) => s.selected);
  const [hud, setHud] = useState<Hud | null>(null);
  const [rendererError, setRendererError] = useState<string | null>(null);

  const worldId = useMemo(() => {
    const sel = graph.nodes.find((n) => n.id === selected && n.type === "world.gen");
    return (sel ?? graph.nodes.find((n) => n.type === "world.gen"))?.id;
  }, [graph.nodes, selected]);
  const out = worldId ? res.out.get(worldId)?.out : undefined;
  const world = useMemo(() => (isWorld(out) ? out : fallbackWorld()), [out]);
  const live = useDebounced(world, 350);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;

    try {
      const gl = element.getContext("webgl2", { antialias: true, powerPreference: "high-performance" }) ?? element.getContext("webgl", { antialias: true, powerPreference: "high-performance" });
      if (!gl || !supportsThreeShaderPrecision(gl)) {
        window.setTimeout(() => setRendererError("3D game unavailable: this browser does not provide the shader precision required by Three.js."), 0);
        return;
      }
      const engine = new GameEngine(element, gl, setHud);
      eng.current = engine;
      return () => {
        engine.dispose();
        eng.current = null;
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown renderer error";
      window.setTimeout(() => setRendererError(`3D game unavailable: ${message}`), 0);
    }
  }, []);

  useEffect(() => {
    eng.current?.resize(size.w, size.h);
  }, [size]);

  useEffect(() => {
    eng.current?.setWorld(live);
  }, [live]);

  return (
    <div ref={host} className="scroll" style={{ overflow: "hidden", background: "#000" }}>
      <canvas ref={canvas} className="fill" style={rendererError ? { display: "none" } : undefined} />
      {rendererError && <div className="empty preview-error">{rendererError}</div>}
      {hud && (
        <div className="hud">
          {`${hud.fps.toFixed(0)} fps · ${hud.chunks} chunks${hud.pending ? ` (+${hud.pending})` : ""}\n`}
          {`${hud.x.toFixed(0)}, ${hud.z.toFixed(0)} · alt ${hud.y.toFixed(1)} m · ${hud.biome} · ${hud.time}`}
          {hud.fly ? "\nfly" : ""}
          {hud.underwater ? "\nunderwater" : ""}
        </div>
      )}
      {hud?.locked && <div className="cross" />}
      {!hud?.locked && (
        <div className="veil" onClick={() => eng.current?.lock()}>
          <div>
            <div style={{ fontSize: 13, marginBottom: 8, letterSpacing: "0.16em" }}>CLICK TO ENTER</div>
            <div className="dim" style={{ lineHeight: 1.8 }}>
              WASD move · Shift sprint · Space jump
              <br />
              F fly · T +1h · R respawn · Esc release
              <br />
              <span style={{ color: "var(--mut)" }}>{worldId ? `world ← node ${worldId}` : "default world (no World node in graph)"}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
