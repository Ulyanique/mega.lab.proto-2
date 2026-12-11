"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLab } from "@/store/lab";
import { PANELS, leaves } from "@/store/dock";
import { NODES } from "@/kernel/nodes";
import { groupNodeType } from "@/kernel/groups";
import { focus } from "./Dock";
import { starterGraph } from "@/kernel/defaultGraph";
import { uid } from "@/store/dock";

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
        const n = window.prompt("Project name", st.projectDocument.name);
        if (n) await st.saveProject(n);
      },
    });
    st.projects.forEach((p) => list.push({ id: `pj-${p.id}`, label: `Project: open “${p.name}”`, run: () => st.openProject(p.id) }));
    list.push({ id: "pj-new", label: "Project: new from starter", run: () => st.loadGraph(starterGraph()) });
    list.push({
      id: "gr-create",
      label: "Graph: create…",
      run: () => {
        const n = window.prompt("Graph name", "New graph");
        if (n) useLab.getState().createGraph(n);
      },
    });
    list.push({
      id: "gr-rename",
      label: "Graph: rename current…",
      run: () => {
        const current = useLab.getState();
        const n = window.prompt("Graph name", current.graph.name);
        if (n) current.renameGraph(n);
      },
    });
    st.projectDocument.graphs.forEach((item) => {
      list.push({
        id: `gr-open-${item.id}`,
        label: `Graph: open “${item.graph.name}”`,
        hint: `${item.id === st.projectDocument.application.entryGraphId ? "application entry · " : ""}${item.id === st.graphId ? "current" : ""}`,
        run: () => useLab.getState().switchGraph(item.id),
      });
    });
    list.push({
      id: "gr-entry",
      label: "Graph: use current as application entry",
      hint: st.graphId === st.projectDocument.application.entryGraphId ? "current entry" : "",
      run: () => useLab.getState().setEntryGraph(useLab.getState().graphId),
    });
    if (st.selectedNodes.length > 0) {
      list.push({
        id: "group-create",
        label: `Group: create from ${st.selectedNodes.length} selected node${st.selectedNodes.length === 1 ? "" : "s"}…`,
        run: () => {
          const current = useLab.getState();
          const n = window.prompt("Group name", "Reusable group");
          if (n) current.createGroupFromNodes(current.selectedNodes, n);
        },
      });
    }
    if (st.groupPath.length > 0) list.push({ id: "group-close", label: "Group: return to parent graph", run: () => useLab.getState().closeGroup() });
    st.projectDocument.groups.forEach((group) => list.push({
      id: `group-add-${group.id}`,
      label: `Add node: ${group.name}`,
      hint: "Group · current project",
      run: () => void useLab.getState().addNode(groupNodeType(group.id), 120 + Math.random() * 200, 120 + Math.random() * 200),
    }));
    if (st.projectDocument.graphs.length > 1) {
      list.push({
        id: "gr-delete",
        label: "Graph: delete current…",
        run: () => {
          const current = useLab.getState();
          if (window.confirm(`Delete graph “${current.graph.name}”?`)) current.deleteGraph(current.graphId);
        },
      });
    }
    list.push({
      id: "pj-export",
      label: "Project: export project bundle",
      run: () => {
        const blob = new Blob([JSON.stringify(st.projectDocument, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${st.projectDocument.name || "project"}.labproj.json`;
        a.click();
        URL.revokeObjectURL(url);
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
  }, [s.workspaces, s.projects, s.graph.res, s.graphId, s.projectDocument, s.selectedNodes, s.groupPath, s.palette]);

  const toks = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = cmds.filter((c) => toks.every((t) => `${c.label} ${c.hint ?? ""}`.toLowerCase().includes(t))).slice(0, 60);

  const onImport = async (f: File | undefined) => {
    if (!f) return;
    try {
      const project = JSON.parse(await f.text()) as unknown;
      useLab.getState().loadProjectDocument(project, `p-${uid()}`);
    } catch {
      useLab.getState().say("invalid project file");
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
