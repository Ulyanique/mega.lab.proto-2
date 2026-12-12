"use client";
import { memo, useCallback, useEffect, useRef, type MutableRefObject } from "react";
import { groupIdFromNodeType, resolveNodeDefinition } from "@/kernel/groups";
import type { GroupDefinition } from "@/kernel/project";
import { PORT_COLOR, type GNode, type Value, type Tex } from "@/kernel/types";
import { constTex, texToCanvas } from "@/kernel/texture";
import { isMat, isMesh, isTex } from "@/kernel/nodes";

const W = 176;
const HEAD = 22;
const ROW = 18;
const TH = 64;

export function nodeHeight(node: GNode, groups: GroupDefinition[]): number {
  const def = resolveNodeDefinition(node.type, groups);
  const rows = Math.max(1, def ? Math.max(def.inputs.length, def.outputs.length) : 1);
  const thumb = !!def?.outputs.some((output) => output.type === "tex" || output.type === "material");
  return HEAD + rows * ROW + 6 + (thumb ? TH : 0);
}

function nodeLabel(node: GNode, output: Record<string, Value> | undefined, groups: GroupDefinition[]): string {
  if (node.type === "part.iso" || node.type === "part.catalog") {
    const mesh = output?.out;
    if (isMesh(mesh)) return mesh.designation;
    const params = node.params;
    if (node.type === "part.catalog") return String(params.partId ?? "Catalog Part");
    const standard = String(params.std ?? "ISO Part");
    if (standard === "ISO 15") return `Bearing ${String(params.bearing ?? "6204")} · ${standard}`;
    if (standard === "ISO 53") return `Gear m${String(params.module ?? 2)} z${String(params.teeth ?? 24)} · ${standard}`;
    return `${String(params.size ?? "M10")}×${String(params.length ?? 40)} · ${standard}`;
  }
  return resolveNodeDefinition(node.type, groups)?.title ?? node.type;
}

function thumbOf(output: Record<string, Value> | undefined, outputs: { id: string }[]): Tex | null {
  if (!output) return null;
  for (const item of outputs) {
    const value = output[item.id];
    if (isTex(value)) return value;
    if (isMat(value)) return value.albedo ?? constTex(8, value.color);
  }
  return null;
}

const Thumb = memo(function Thumb({ tex }: { tex: Tex | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current && tex) texToCanvas(tex, ref.current);
  }, [tex]);
  return <div className="th"><canvas ref={ref} width={8} height={8} /></div>;
});

interface NodeCardProps {
  node: GNode;
  groups: GroupDefinition[];
  output: Record<string, Value> | undefined;
  error: string | undefined;
  selected: boolean;
  connected: Set<string>;
  nodeElements: MutableRefObject<Map<string, HTMLDivElement>>;
  onOpenGroup: (id: string) => void;
}

const NodeCard = memo(function NodeCard({ node, groups, output, error, selected, connected, nodeElements, onOpenGroup }: NodeCardProps) {
  const setElement = useCallback((element: HTMLDivElement | null) => {
    if (element) nodeElements.current.set(node.id, element);
    else nodeElements.current.delete(node.id);
  }, [node.id, nodeElements]);
  const def = resolveNodeDefinition(node.type, groups);
  const label = nodeLabel(node, output, groups);
  const rows = Math.max(1, def ? Math.max(def.inputs.length, def.outputs.length) : 1);
  const thumb = !!def?.outputs.some((item) => item.type === "tex" || item.type === "material");
  const height = HEAD + rows * ROW + 6 + (thumb ? TH : 0);
  const thumbnail = thumb && def ? thumbOf(output, def.outputs) : null;
  return (
    <div
      ref={setElement}
      data-node={node.id}
      className={`nd ${selected ? "sel1" : ""} ${error ? "err" : ""}`}
      style={{ left: node.x, top: node.y, width: W, height }}
      title={error ?? label}
      onDoubleClick={(event) => {
        const groupId = groupIdFromNodeType(node.type);
        if (groupId) {
          event.stopPropagation();
          onOpenGroup(groupId);
        }
      }}
    >
      <div className="nd-h">
        <b title={label} style={{ fontWeight: 500, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{label}</b>
        <span>{def?.origin}</span>
      </div>
      {Array.from({ length: rows }).map((_, index) => {
        const input = def?.inputs[index];
        const outputPort = def?.outputs[index];
        return (
          <div className="pr" key={index}>
            {input && <>
              <span className="pt in" data-port data-node={node.id} data-pid={input.id} data-dir="in" data-type={input.type}
                title={`${input.label}: ${input.type}${input.multi ? " (multi)" : ""}`}
                style={{ color: PORT_COLOR[input.type], borderColor: PORT_COLOR[input.type], background: connected.has(`${node.id}:${input.id}:in`) ? PORT_COLOR[input.type] : undefined }} />
              <span style={{ paddingLeft: 10 }}>{input.label}</span>
            </>}
            {outputPort && <>
              <span style={{ marginLeft: "auto", paddingRight: 10 }}>{outputPort.label}</span>
              <span className="pt out" data-port data-node={node.id} data-pid={outputPort.id} data-dir="out" data-type={outputPort.type}
                title={`${outputPort.label}: ${outputPort.type}`}
                style={{ color: PORT_COLOR[outputPort.type], borderColor: PORT_COLOR[outputPort.type], background: connected.has(`${node.id}:${outputPort.id}:out`) ? PORT_COLOR[outputPort.type] : undefined }} />
            </>}
          </div>
        );
      })}
      {thumb && <Thumb tex={thumbnail} />}
    </div>
  );
});

export default NodeCard;
