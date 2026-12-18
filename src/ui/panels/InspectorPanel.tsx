"use client";
import { useLab } from "@/store/lab";
import { isFx, isMat, isMesh, isObject3, isScene, isTerrain, isTex, isWorld } from "@/kernel/nodes";
import { groupIdFromNodeType, resolveNodeDefinition } from "@/kernel/groups";
import type { ParamDef, ParamValue, Value } from "@/kernel/types";
import { PORT_COLOR, CONTRACT_OF } from "@/kernel/types";
import { exportValue, supportsExport } from "@/lib/export-actions";
import { useResult } from "../hooks";

function Field({ def, value, onChange }: { def: ParamDef; value: ParamValue; onChange: (v: ParamValue) => void }) {
  switch (def.kind) {
    case "float":
    case "int": {
      const v = Number(value);
      return (
        <div className="v">
          <input type="range" min={def.min} max={def.max} step={def.step ?? 0.01} value={v} onChange={(e) => onChange(def.kind === "int" ? Math.round(Number(e.target.value)) : Number(e.target.value))} />
          <input className="inp n" type="number" min={def.min} max={def.max} step={def.step ?? 0.01} value={Number.isFinite(v) ? Number(v.toFixed(3)) : 0} onChange={(e) => onChange(Number(e.target.value))} />
        </div>
      );
    }
    case "enum":
      return (
        <div className="v">
          <select className="sel" style={{ width: "100%" }} value={String(value)} onChange={(e) => onChange(e.target.value)}>
            {def.options?.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        </div>
      );
    case "color":
      return (
        <div className="v">
          <input type="color" value={String(value)} onChange={(e) => onChange(e.target.value)} />
          <input className="inp" style={{ width: 76 }} value={String(value)} onChange={(e) => /^#[0-9a-f]{6}$/i.test(e.target.value) && onChange(e.target.value)} />
        </div>
      );
    case "bool":
      return (
        <div className="v">
          <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />
        </div>
      );
    default:
      return (
        <div className="v">
          <input className="inp" style={{ width: "100%" }} value={String(value)} onChange={(e) => onChange(e.target.value)} />
        </div>
      );
  }
}

function summary(v: Value | undefined): string[] {
  if (v === undefined) return [];
  if (typeof v === "number") return [`scalar ${v}`];
  if (typeof v === "string") return [`color ${v}`];
  if (isTex(v)) return [`texture ${v.w}×${v.h} RGBA f32`];
  if (isMat(v)) return [`material “${v.name}”${v.approx ? " ≈" : ""}`, `metal ${v.metalness.toFixed(2)} · rough ${v.roughness.toFixed(2)} · ${v.albedo ? "albedo map" : "flat"}${v.height ? " · height" : ""}`];
  if (isMesh(v)) return [v.designation, `${v.size.map((x) => x.toFixed(1)).join(" × ")} mm · ≈${v.massG.toFixed(1)} g steel`, `${(v.geometry.getAttribute("position").count / 3) | 0} triangles`];
  if (isObject3(v)) return [`object · ${v.mesh.designation}`];
  if (isScene(v)) return [`scene · ${v.objects.length} objects · ${v.fx.length} fx`];
  if (isFx(v)) return [`fx ${v.preset} · ${v.count} particles${v.volume ? ` · volume ${v.volume}m` : ""}`];
  if (isTerrain(v)) return [`terrain seed ${v.seed} · amp ${v.amp}m · sea ${v.sea}m`];
  if (isWorld(v)) return [`world · view ${v.viewDistance} chunks · palette ${Object.values(v.palette).filter(Boolean).length}/4${v.relic ? " · relic " + v.relic.mesh.designation : ""}`];
  return [];
}

export default function InspectorPanel() {
  const graph = useLab((s) => s.graph);
  const selected = useLab((s) => s.selected);
  const groups = useLab((s) => s.projectDocument.groups);
  const groupPath = useLab((s) => s.groupPath);
  const { setParam, removeNodes, duplicateNodes, setRes, renameGraph, openGroup, closeGroup } = useLab.getState();
  const selectedCount = useLab((s) => s.selectedNodes.length);
  const res = useResult();
  const node = graph.nodes.find((n) => n.id === selected);
  const def = node && resolveNodeDefinition(node.type, groups);

  if (!node || !def) {
    return (
      <div className="scroll pad">
        <div className="h2" style={{ paddingLeft: 0, display: "flex", alignItems: "center" }}>
          {groupPath.length ? `group · ${groups.find((item) => item.id === groupPath.at(-1))?.name ?? "unknown"}` : "graph"}
          {groupPath.length > 0 && <button className="btn sm" style={{ marginLeft: "auto" }} onClick={closeGroup}>back to parent</button>}
        </div>
        <div className="grid-p">
          <div className="row">
            <span className="lbl">name</span>
            <input className="inp" value={graph.name} onChange={(e) => renameGraph(e.target.value)} />
          </div>
          <div className="row">
            <span className="lbl">resolution</span>
            <div className="v">
              {[128, 256, 512].map((r) => (
                <button key={r} className={`btn sm ${graph.res === r ? "pri" : ""}`} onClick={() => setRes(r)}>
                  {r}
                </button>
              ))}
            </div>
          </div>
          <div className="row">
            <span className="lbl">nodes</span>
            <span>
              {graph.nodes.length} · {graph.edges.length} links · {res.ms.toFixed(0)} ms
            </span>
          </div>
        </div>
        <div className="dim" style={{ marginTop: 10 }}>
          select a node to edit its parameters · modified parameters are brighter, double-click a label to reset
        </div>
      </div>
    );
  }

  const out = res.out.get(node.id);
  const err = res.err.get(node.id);
  const primary = def.outputs[0] ? out?.[def.outputs[0].id] : undefined;
  const exportable = supportsExport(primary);
  const sayResult = (result: { ok: boolean; message: string }) => useLab.getState().say(result.message);
  return (
    <div className="scroll pad">
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <b style={{ fontWeight: 600 }}>{def.title}</b>
        <span className="dim">{node.id}</span>
        <span className="tag">{def.origin}</span>
        {def.outputs.map((o) => (
          <span key={o.id} className="tag" style={{ color: PORT_COLOR[o.type] }}>
            {CONTRACT_OF[o.type]}
          </span>
        ))}
        <span className="grow" />
        {groupIdFromNodeType(node.type) && <button className="btn sm" onClick={() => openGroup(groupIdFromNodeType(node.type)!)}>edit group</button>}
        {selectedCount > 1 && <span className="dim">+{selectedCount - 1} selected</span>}
        <button className="btn sm" onClick={() => duplicateNodes([node.id])} title="Duplicate (Ctrl+D)">
          duplicate
        </button>
        <button className="btn sm danger" onClick={() => removeNodes([node.id])} title="Delete (Del)">
          delete
        </button>
      </div>
      {err && <div className="bad" style={{ marginBottom: 8 }}>⚠ {err}</div>}
      <div className="grid-p">
        {def.params
          .filter((p) => !p.hidden && (!p.showIf || p.showIf(node.params)))
          .map((p) => (
            <div className="row" key={p.id}>
              <span className="lbl" title={`${p.id}${p.def !== undefined ? ` · default ${String(p.def)}` : ""}${(node.params[p.id] ?? p.def) !== p.def ? " — double-click to reset" : ""}`} onDoubleClick={() => (node.params[p.id] ?? p.def) !== p.def && setParam(node.id, p.id, p.def)} style={(node.params[p.id] ?? p.def) !== p.def ? { color: "var(--fg)" } : undefined}>
                {p.label}
              </span>
              <Field def={p} value={node.params[p.id] ?? p.def} onChange={(v) => setParam(node.id, p.id, v)} />
            </div>
          ))}
      </div>
      {def.params.length === 0 && <div className="dim">no parameters</div>}
      {exportable && (
        <div className="row" style={{ marginTop: 8 }}>
          <span className="lbl">export</span>
          <div className="v">
            <button className="btn sm" aria-label="export STL" onClick={() => sayResult(exportValue(primary, `${def.title} ${node.id}`, "stl"))} title="binary STL in millimetres — 3D printing and CAD">
              STL
            </button>
            <button className="btn sm" aria-label="export OBJ" onClick={() => sayResult(exportValue(primary, `${def.title} ${node.id}`, "obj"))} title="OBJ with groups and normals — CAD and DCC">
              OBJ
            </button>
          </div>
        </div>
      )}
      <div className="h2" style={{ paddingLeft: 0 }}>
        output
      </div>
      {def.outputs.flatMap((o) => summary(out?.[o.id]).map((l, i) => (
        <div key={o.id + i} className={i ? "dim" : ""}>
          {l}
        </div>
      )))}
    </div>
  );
}
