"use client";
import { useEffect, useMemo, useState } from "react";
import { useLab } from "@/store/lab";
import { NODES } from "@/kernel/nodes";
import { CONTRACT_OF, PORT_COLOR, type PortType } from "@/kernel/types";
import { CONTRACT_DOCS } from "@/kernel/contracts";

interface RemoteItem {
  id: string;
  name: string;
  category: string;
}

interface UpstreamPart {
  id: string;
  kind: "part" | "assembly";
  category: string;
  name: { ru: string; en: string };
  designations: string[];
  description?: string;
}

type Tab = "nodes" | "contracts" | "parts" | "remote";

export default function LibraryPanel() {
  const [tab, setTab] = useState<Tab>("nodes");
  const [q, setQ] = useState("");
  const addNode = useLab((s) => s.addNode);
  const say = useLab((s) => s.say);
  const [remote, setRemote] = useState<RemoteItem[] | null>(null);
  const [parts, setParts] = useState<UpstreamPart[] | null>(null);
  const [err, setErr] = useState("");
  const [partsErr, setPartsErr] = useState("");
  const [busy, setBusy] = useState("");

  useEffect(() => {
    if (tab !== "remote" || remote) return;
    fetch("/upstream/mat.lab.proto-1/materials/index.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`upstream ${r.status}`))))
      .then((j: RemoteItem[]) => setRemote(j))
      .catch((e: Error) => setErr(e.message));
  }, [tab, remote]);

  useEffect(() => {
    if (tab !== "parts" || parts) return;
    fetch("/upstream/parts.lab.proto-4/catalog-index.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`catalog ${r.status}`))))
      .then((items: UpstreamPart[]) => setParts(items))
      .catch((e: Error) => setPartsErr(e.message));
  }, [tab, parts]);

  const nodes = useMemo(() => {
    const toks = q.toLowerCase().split(/\s+/).filter(Boolean);
    return NODES.filter((n) => toks.every((t) => `${n.title} ${n.cat} ${n.origin}`.toLowerCase().includes(t)));
  }, [q]);

  const importMat = async (it: RemoteItem) => {
    setBusy(it.id);
    try {
      const doc = await fetch(`/upstream/mat.lab.proto-1/materials/${encodeURIComponent(it.id)}.json`).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`upstream ${r.status}`))));
      const index = useLab.getState().graph.nodes.length;
      const id = addNode("mat.procmat", 180 + (index % 5) * 24, 120 + Math.floor(index / 5) * 24);
      useLab.getState().setParam(id, "doc", doc);
      useLab.getState().setParam(id, "label", it.name);
      say(`imported ${it.name} (procmat/1, approximated)`);
    } catch (e) {
      say(`import failed: ${(e as Error).message}`);
    }
    setBusy("");
  };

  const importPart = (part: UpstreamPart) => {
    const index = useLab.getState().graph.nodes.length;
    const id = addNode("part.catalog", 180 + (index % 5) * 28, 120 + Math.floor(index / 5) * 28);
    useLab.getState().setParam(id, "partId", part.id);
    say(`added ${part.name.ru} from parts.lab.proto-4`);
  };

  let lastCat = "";
  const cats = remote ? Array.from(new Set(remote.map((r) => r.category))) : [];
  const partCats = parts ? Array.from(new Set(parts.map((part) => part.category))).sort() : [];

  return (
    <div className="scroll">
      <div style={{ display: "flex", gap: 6, padding: "5px 8px", borderBottom: "1px solid var(--line)", alignItems: "center", position: "sticky", top: 0, background: "var(--panel)", zIndex: 3 }}>
        {(["nodes", "parts", "contracts", "remote"] as Tab[]).map((t) => (
          <button key={t} className={`tag ${tab === t ? "on" : ""}`} style={{ background: "none", cursor: "pointer" }} onClick={() => setTab(t)}>
            {t === "remote" ? "materials" : t}
          </button>
        ))}
        {tab === "nodes" && <input className="inp" style={{ marginLeft: "auto", width: 140 }} placeholder="filter" value={q} onChange={(e) => setQ(e.target.value)} />}
      </div>

      {tab === "nodes" &&
        nodes.map((n) => {
          const head = n.cat !== lastCat ? n.cat : null;
          lastCat = n.cat;
          return (
            <div key={n.type}>
              {head && <div className="h2">{head}</div>}
              <div className="menu-it" style={{ display: "flex", gap: 8, padding: "3px 10px", cursor: "pointer", alignItems: "center" }} onClick={() => addNode(n.type, 160 + Math.random() * 200, 100 + Math.random() * 200)}>
                <span style={{ display: "flex", gap: 2 }}>
                  {n.outputs.map((o) => (
                    <i key={o.id} style={{ width: 6, height: 6, borderRadius: "50%", background: PORT_COLOR[o.type], display: "inline-block" }} />
                  ))}
                </span>
                <span>{n.title}</span>
                <span className="grow" />
                <span className="dim">{n.origin}</span>
              </div>
            </div>
          );
        })}

      {tab === "parts" && (
        <div className="pad">
          <div className="dim" style={{ marginBottom: 8, lineHeight: 1.6 }}>
            Pinned MIT catalog from <span style={{ color: "var(--fg)" }}>parts.lab.proto-4</span>. Add any ISO part or assembly as a mesh/1 node; adjust its source parameters in the inspector.
          </div>
          {partsErr && <div className="bad">{partsErr}</div>}
          {!parts && !partsErr && <div className="dim">loading part catalog …</div>}
          {partCats.map((category) => (
            <div key={category}>
              <div className="h2" style={{ paddingLeft: 0 }}>{category}</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                {parts!
                  .filter((part) => part.category === category)
                  .map((part) => (
                    <button key={part.id} className="btn sm" onClick={() => importPart(part)} title={`${part.designations.join(" · ")} — ${part.description ?? ""}`}>
                      {part.name.ru}
                    </button>
                  ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "contracts" && (
        <div className="pad">
          <div className="dim" style={{ marginBottom: 8, lineHeight: 1.6 }}>
            A connection is legal only when the contract of the producer fits the consumer. Repositories join the lab by declaring <span style={{ color: "var(--fg)" }}>lab.contract.json</span> (see docs/CONTRACTS.md); the sync reads it and raises their score.
          </div>
          <table className="tbl">
            <thead>
              <tr>
                <th>contract</th>
                <th>shape</th>
                <th>produced by</th>
                <th>consumed by</th>
              </tr>
            </thead>
            <tbody>
              {(Object.keys(CONTRACT_OF) as PortType[]).map((t) => {
                const prod = NODES.filter((n) => n.outputs.some((o) => o.type === t)).map((n) => n.title);
                const cons = NODES.filter((n) => n.inputs.some((i) => i.type === t)).map((n) => n.title);
                return (
                  <tr key={t}>
                    <td style={{ color: PORT_COLOR[t] }}>{CONTRACT_OF[t]}</td>
                    <td className="dim" style={{ whiteSpace: "normal", maxWidth: 220 }}>
                      {CONTRACT_DOCS[t]}
                    </td>
                    <td style={{ whiteSpace: "normal", maxWidth: 200 }}>{prod.join(", ") || "—"}</td>
                    <td style={{ whiteSpace: "normal", maxWidth: 200 }}>{cons.join(", ") || "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === "remote" && (
        <div className="pad">
          <div className="dim" style={{ marginBottom: 8, lineHeight: 1.6 }}>
            Pinned MIT snapshot from <span style={{ color: "var(--fg)" }}>mat.lab.proto-1</span>, available offline. The CPU adapter interprets common procmat/1 nodes; unsupported nodes degrade (marked ≈).
          </div>
          {err && <div className="bad">{err}</div>}
          {!remote && !err && <div className="dim">loading catalog …</div>}
          {cats.map((c) => (
            <div key={c}>
              <div className="h2" style={{ paddingLeft: 0 }}>
                {c}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                {remote!
                  .filter((r) => r.category === c)
                  .map((r) => (
                    <button key={r.id} className="btn sm" disabled={busy === r.id} onClick={() => importMat(r)} title={r.id}>
                      {busy === r.id ? "…" : r.name}
                    </button>
                  ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
