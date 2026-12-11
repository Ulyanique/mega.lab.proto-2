"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLab } from "@/store/lab";
import { PANELS, leaves } from "@/store/dock";
import { NODES } from "@/kernel/nodes";
import { focus } from "./Dock";
import type { Graph } from "@/kernel/types";
import { starterGraph } from "@/kernel/defaultGraph";

interface Cmd {
  id: string;
  label: string;
  hint?: string;
  run: () => void | Promise<void>;
}

export async function syncNow() {
  const say = useLab.getState().say;
  say("checking upstream …");
  try {
    const r = await fetch("/api/sync", { method: "POST", headers: { "x-lab-ui": "1" } }).then((x) => x.json());
    if (r.ok) say(r.skipped ? "already up to date (just synced)" : `synced ${r.total} repos · ${r.changed} changed · ${r.scanned} scanned`);
    else say(`sync failed: ${r.error ?? "unknown"}`);
    window.dispatchEvent(new Event("lab:synced"));
  } catch {
    say("sync failed: network");
  }
}

export default function Palette() {
  const s = useLab();
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!s.palette) return;
    const timer = window.setTimeout(() => {
      setQ("");
      setI(0);
      ref.current?.focus();
    }, 10);
    return () => window.clearTimeout(timer);
  }, [s.palette]);

  const cmds = useMemo<Cmd[]>(() => {
    const st = useLab.getState();
    const list: Cmd[] = [];
    st.workspaces.forEach((w) => list.push({ id: `ws-${w.id}`, label: `Workspace: ${w.name}`, hint: w.builtin ? "built-in" : "custom", run: () => st.setWorkspace(w.id) }));
    list.push({
      id: "ws-save",
      label: "Workspace: save current layout as …",
      run: async () => {
        const n = window.prompt("Workspace name");
        if (n) await st.saveWorkspaceAs(n);
      },
    });
    list.push({ id: "ws-reset", label: "Workspace: reset layout", run: () => st.resetWorkspace() });
    st.workspaces
      .filter((w) => !w.builtin)
      .forEach((w) => list.push({ id: `ws-del-${w.id}`, label: `Workspace: delete “${w.name}”`, run: () => st.deleteWorkspace(w.id) }));
    PANELS.forEach((p) =>
      list.push({
        id: `pn-${p.id}`,
        label: `Panel: open ${p.title}`,
        hint: p.hint,
        run: () => {
          const d = useLab.getState().dock;
          const ls = leaves(d);
          const target = ls.find((l) => l.id === focus.leaf) ?? ls[ls.length - 1];
          useLab.getState().split(target.id, "h", p.id);
        },
      }),
    );
    list.push({ id: "pj-save", label: "Project: save", run: () => st.saveProject() });
    list.push({
      id: "pj-saveas",
      label: "Project: save as …",
      run: async () => {
        const n = window.prompt("Project name", st.graph.name);
        if (n) await st.saveProject(n);
      },
    });
    st.projects.forEach((p) => list.push({ id: `pj-${p.id}`, label: `Project: open “${p.name}”`, run: () => st.openProject(p.id) }));
    list.push({ id: "pj-new", label: "Project: new from starter", run: () => st.loadGraph(starterGraph()) });
    list.push({
      id: "pj-export",
      label: "Project: export graph JSON",
      run: () => {
        const blob = new Blob([JSON.stringify(st.graph, null, 1)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${st.graph.name || "graph"}.lab.json`;
        a.click();
      },
    });
    list.push({ id: "pj-import", label: "Project: import graph JSON …", run: () => document.getElementById("graph-import-file")?.click() });
    [128, 256, 512].forEach((r) => list.push({ id: `res-${r}`, label: `Graph: texture resolution ${r}`, hint: st.graph.res === r ? "current" : "", run: () => st.setRes(r) }));
    list.push({ id: "sync", label: "Sources: check upstream now", hint: "GitHub", run: syncNow });
    NODES.forEach((n) =>
      list.push({
        id: `nd-${n.type}`,
        label: `Add node: ${n.title}`,
        hint: `${n.cat} · ${n.origin}`,
        run: () => void useLab.getState().addNode(n.type, 120 + Math.random() * 200, 120 + Math.random() * 200),
      }),
    );
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.workspaces, s.projects, s.graph.res, s.palette]);

  const toks = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = cmds.filter((c) => toks.every((t) => `${c.label} ${c.hint ?? ""}`.toLowerCase().includes(t))).slice(0, 60);

  const onImport = async (f: File | undefined) => {
    if (!f) return;
    try {
      const g = JSON.parse(await f.text()) as Graph;
      if (!Array.isArray(g.nodes) || !Array.isArray(g.edges)) throw new Error("not a graph");
      useLab.getState().loadGraph({ name: g.name ?? "imported", res: g.res ?? 256, nodes: g.nodes, edges: g.edges });
    } catch {
      useLab.getState().say("invalid graph file");
    }
  };

  const run = (c?: Cmd) => {
    if (!c) return;
    useLab.getState().setPalette(false);
    void c.run();
  };

  return (
    <>
      <input id="graph-import-file" type="file" accept=".json" hidden onChange={(e) => onImport(e.target.files?.[0])} />
      {s.palette && (
        <div className="pal-bg" onPointerDown={() => s.setPalette(false)}>
          <div className="pal" onPointerDown={(e) => e.stopPropagation()}>
            <input
              ref={ref}
              autoFocus
              value={q}
              placeholder="command, workspace, node …"
              onChange={(e) => {
                setQ(e.target.value);
                setI(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setI((x) => Math.min(shown.length - 1, x + 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setI((x) => Math.max(0, x - 1));
                } else if (e.key === "Enter") run(shown[i]);
                else if (e.key === "Escape") s.setPalette(false);
              }}
            />
            <div className="list">
              {shown.map((c, k) => (
                <div key={c.id} className={`it ${k === i ? "on" : ""}`} onMouseEnter={() => setI(k)} onClick={() => run(c)}>
                  <span>{c.label}</span>
                  <small>{c.hint}</small>
                </div>
              ))}
              {!shown.length && <div className="it dim">nothing found</div>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
