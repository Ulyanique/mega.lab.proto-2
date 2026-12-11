"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLab } from "@/store/lab";
import { isMat, isTex } from "@/kernel/nodes";
import { resolveNodeDefinition } from "@/kernel/groups";
import { normalOf } from "@/kernel/bridge";
import { channelTex, texToCanvas } from "@/kernel/texture";
import type { Tex } from "@/kernel/types";
import { useResult } from "../hooks";

type Ch = "rgb" | "r" | "g" | "b" | "luma";

export default function ImagePanel() {
  const target = useLab((s) => s.imageTarget);
  const graph = useLab((s) => s.graph);
  const groups = useLab((s) => s.projectDocument.groups);
  const res = useResult();
  const cv = useRef<HTMLCanvasElement>(null);
  const [map, setMap] = useState("");
  const [tiles, setTiles] = useState(1);
  const [ch, setCh] = useState<Ch>("rgb");

  const node = graph.nodes.find((n) => n.id === target);
  const def = node && resolveNodeDefinition(node.type, groups);
  const out = node ? res.out.get(node.id) : undefined;

  const maps = useMemo(() => {
    const list: { id: string; tex: Tex }[] = [];
    if (!def || !out) return list;
    for (const p of def.outputs) {
      const v = out[p.id];
      if (isTex(v)) list.push({ id: p.label, tex: v });
      else if (isMat(v)) {
        if (v.albedo) list.push({ id: "albedo", tex: v.albedo });
        if (v.height) list.push({ id: "height", tex: v.height });
        const n = normalOf(v);
        if (n) list.push({ id: "normal", tex: n });
        if (v.roughnessTex) list.push({ id: "roughness", tex: v.roughnessTex });
      }
    }
    return list;
  }, [def, out]);

  const cur = maps.find((m) => m.id === map) ?? maps[0];

  useEffect(() => {
    if (!cv.current || !cur) return;
    const t = ch === "rgb" ? cur.tex : channelTex(cur.tex, ch);
    texToCanvas(t, cv.current, tiles);
  }, [cur, ch, tiles]);

  const exportPng = () => {
    cv.current?.toBlob((b) => {
      if (!b) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b);
      a.download = `${node?.id ?? "image"}-${cur?.id ?? "map"}.png`;
      a.click();
    });
  };

  return (
    <div className="scroll" style={{ display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <div style={{ display: "flex", gap: 6, padding: "4px 8px", borderBottom: "1px solid var(--line)", alignItems: "center", flexWrap: "wrap" }}>
        <span className="dim">{node ? `${def?.title}` : "—"}</span>
        {maps.length > 1 &&
          maps.map((m) => (
            <button key={m.id} className={`tag ${cur?.id === m.id ? "on" : ""}`} style={{ background: "none", cursor: "pointer" }} onClick={() => setMap(m.id)}>
              {m.id}
            </button>
          ))}
        <span className="grow" />
        {(["rgb", "r", "g", "b", "luma"] as Ch[]).map((c) => (
          <button key={c} className={`tag ${ch === c ? "on" : ""}`} style={{ background: "none", cursor: "pointer" }} onClick={() => setCh(c)}>
            {c}
          </button>
        ))}
        <select className="sel" value={tiles} onChange={(e) => setTiles(Number(e.target.value))} title="tiling preview">
          <option value={1}>1×</option>
          <option value={2}>2×2</option>
          <option value={3}>3×3</option>
        </select>
        <button className="btn sm" onClick={exportPng} disabled={!cur}>
          png
        </button>
      </div>
      <div style={{ flex: 1, minHeight: 0, display: "grid", placeItems: "center", padding: 8, background: "#050506" }}>
        {cur ? (
          <canvas ref={cv} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", imageRendering: "auto", border: "1px solid var(--line)" }} />
        ) : (
          <div className="dim">select a texture or material node</div>
        )}
      </div>
      {cur && (
        <div className="hud" style={{ top: "auto", bottom: 6 }}>
          {cur.tex.w}×{cur.tex.h} · {cur.id}
        </div>
      )}
    </div>
  );
}
