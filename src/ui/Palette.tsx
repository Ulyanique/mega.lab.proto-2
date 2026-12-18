"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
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

interface SyncStatus {
  offline?: boolean;
  running?: boolean;
  run?: { status: string; total: number; changed: number; scanned: number; error: string | null } | null;
}

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

export async function syncNow(signal?: AbortSignal) {
  const say = useLab.getState().say;
  say("checking upstream …");
  try {
    const response = await fetch("/api/sync?wait=0", { method: "POST", headers: { "x-lab-ui": "1" }, signal });
    const accepted = await response.json() as { ok?: boolean; offline?: boolean; message?: string; error?: string; runId?: number };
    if (accepted.offline) {
      say(accepted.message ?? "live sync unavailable offline");
      return;
    }
    if (!response.ok || !accepted.ok) throw new Error(accepted.error ?? "sync request rejected");
    if (!Number.isSafeInteger(accepted.runId) || (accepted.runId ?? 0) < 1) throw new Error("sync response omitted its run id");

    const deadline = Date.now() + 90_000;
    let pollDelay = 1200;
    while (Date.now() < deadline && !signal?.aborted) {
      await sleep(Math.min(pollDelay, Math.max(0, deadline - Date.now())));
      if (signal?.aborted) return;
      pollDelay = Math.min(pollDelay * 1.7, 6000);
      const statusResponse = await fetch(`/api/sync?id=${accepted.runId}`, { headers: { "x-lab-ui": "1" }, cache: "no-store", signal });
      if (!statusResponse.ok) throw new Error("sync status unavailable");
      const status = await statusResponse.json() as SyncStatus;
      if (status.offline) {
        say("live sync unavailable offline");
        return;
      }
      const run = status.run;
      if (!status.running && run && run.status !== "running") {
        say(run.status === "ok"
          ? `synced ${run.total} repos · ${run.changed} changed · ${run.scanned} scanned`
          : `sync failed: ${run.error ?? "unknown"}`);
        window.dispatchEvent(new Event("lab:synced"));
        return;
      }
    }
    if (!signal?.aborted) say("sync is taking longer than expected; check status again shortly");
  } catch (error) {
    if (!signal?.aborted) say(`sync failed: ${error instanceof Error ? error.message : "network"}`);
  }
}

export default function Palette() {
  const s = useLab(useShallow((state) => ({
    workspaces: state.workspaces,
    projects: state.projects,
    graph: state.graph,
    graphId: state.graphId,
    projectDocument: state.projectDocument,
    selectedNodes: state.selectedNodes,
    groupPath: state.groupPath,
    palette: state.palette,
    canUndo: state.canUndo,
    canRedo: state.canRedo,
    setPalette: state.setPalette,
  })));
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  const syncAbort = useRef<AbortController | null>(null);

  useEffect(() => () => syncAbort.current?.abort(), []);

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
    const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform);
    const mod = mac ? "⌘" : "Ctrl+";
    const shiftZ = mac ? "⌘⇧Z" : "Ctrl+Shift+Z";
    list.push({ id: "ed-undo", label: "Edit: undo", hint: `${mod}Z${st.canUndo ? "" : " · nothing to undo"}`, run: () => useLab.getState().undo() });
    list.push({ id: "ed-redo", label: "Edit: redo", hint: `${shiftZ}${st.canRedo ? "" : " · nothing to redo"}`, run: () => useLab.getState().redo() });
    list.push({ id: "ed-all", label: "Edit: select all nodes", hint: `${mod}A`, run: () => useLab.getState().selectAll() });
    if (st.selectedNodes.length > 0) {
      list.push({ id: "ed-copy", label: "Edit: copy selected", hint: `${mod}C`, run: () => void useLab.getState().copyNodes() });
      list.push({ id: "ed-dup", label: "Edit: duplicate selected", hint: `${mod}D`, run: () => void useLab.getState().duplicateNodes() });
      list.push({ id: "ed-del", label: "Edit: delete selected", hint: "Del", run: () => useLab.getState().removeNodes(useLab.getState().selectedNodes) });
    }
    list.push({ id: "ed-paste", label: "Edit: paste", hint: `${mod}V`, run: () => void useLab.getState().pasteNodes() });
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
  }, [s.workspaces, s.projects, s.graph.res, s.graphId, s.projectDocument, s.selectedNodes, s.groupPath, s.palette, s.canUndo, s.canRedo]);

  const toks = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = useMemo(() => {
    const matched = cmds.filter((c) => toks.every((t) => `${c.label} ${c.hint ?? ""}`.toLowerCase().includes(t)));
    if (!toks.length) return matched.slice(0, 80);
    // rank: label starts with query > word-start match > anywhere
    const score = (c: Cmd) => {
      const l = c.label.toLowerCase();
      const tail = l.includes(": ") ? l.slice(l.indexOf(": ") + 2) : l;
      if (toks.every((t) => tail.startsWith(t) || l.startsWith(t))) return 0;
      if (toks.every((t) => l.includes(` ${t}`) || l.startsWith(t))) return 1;
      return 2;
    };
    return matched.map((c, idx) => ({ c, idx, sc: score(c) })).sort((a, b) => a.sc - b.sc || a.idx - b.idx).map((x) => x.c).slice(0, 80);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cmds, q]);

  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(".it.on")?.scrollIntoView({ block: "nearest" });
  }, [i, shown]);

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
    if (c.id === "sync") {
      syncAbort.current?.abort();
      const controller = new AbortController();
      syncAbort.current = controller;
      void syncNow(controller.signal).finally(() => {
        if (syncAbort.current === controller) syncAbort.current = null;
      });
      return;
    }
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
            <div className="list" ref={listRef} role="listbox">
              {shown.map((c, k) => {
                const group = c.label.includes(": ") ? c.label.slice(0, c.label.indexOf(": ")) : "";
                const prev = k > 0 ? shown[k - 1].label : "";
                const prevGroup = prev.includes(": ") ? prev.slice(0, prev.indexOf(": ")) : "";
                const title = !toks.length && group && group !== prevGroup ? group : null;
                const label = group ? c.label.slice(group.length + 2) : c.label;
                return (
                  <div key={c.id}>
                    {title && <div className="pal-cat">{title}</div>}
                    <div className={`it ${k === i ? "on" : ""}`} role="option" aria-selected={k === i} onMouseEnter={() => setI(k)} onClick={() => run(c)}>
                      <span>
                        {toks.length > 0 && group && <span className="dim">{group} · </span>}
                        {label}
                      </span>
                      <small>{c.hint}</small>
                    </div>
                  </div>
                );
              })}
              {!shown.length && <div className="it dim">nothing found</div>}
            </div>
            <div className="pal-foot">
              <span><kbd>Up</kbd> <kbd>Down</kbd> navigate</span>
              <span><kbd>Enter</kbd> run</span>
              <span><kbd>esc</kbd> close</span>
              <span className="grow" />
              <span>{shown.length} result{shown.length === 1 ? "" : "s"}</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
