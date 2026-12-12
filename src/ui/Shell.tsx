"use client";
import { useCallback, useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useLab } from "@/store/lab";
import DockView from "./Dock";
import Palette from "./Palette";
import SettingsPanel from "./Settings";
import { useResult } from "./hooks";

interface Upstream {
  unseen: number;
  last: string | null;
  error: boolean;
  message: string;
}

function useUpstream(): Upstream {
  const [u, setU] = useState<Upstream>({ unseen: 0, last: null, error: false, message: "" });
  const load = useCallback(async () => {
    try {
      const r = (await fetch("/api/sources").then((x) => x.json())) as { events: { id: number; type: string }[]; runs: { status: string; finishedAt: string | null; error: string | null }[] };
      const seen = Number(localStorage.getItem("lab.seenEvent") ?? 0);
      const unseen = r.events.filter((e) => e.id > seen && (e.type === "new" || e.type === "updated")).length;
      const run = r.runs.find((x) => x.status === "ok");
      setU({ unseen, last: run?.finishedAt ?? null, error: r.runs[0]?.status === "error", message: r.runs[0]?.error ?? "" });
    } catch {
      setU((x) => ({ ...x, error: true, message: "registry unreachable" }));
    }
  }, []);
  useEffect(() => {
    const initial = window.setTimeout(() => void load(), 0);
    const t = setInterval(load, 5 * 60_000);
    const h = () => void load();
    window.addEventListener("lab:synced", h);
    window.addEventListener("lab:seen", h);
    return () => {
      window.clearTimeout(initial);
      clearInterval(t);
      window.removeEventListener("lab:synced", h);
      window.removeEventListener("lab:seen", h);
    };
  }, [load]);
  return u;
}

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform);
const MOD = isMac ? "⌘" : "Ctrl";

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export default function Shell() {
  const { workspaces, workspaceId, setWorkspace, hydrate, toast, setPalette, density } = useLab(useShallow((s) => ({
    workspaces: s.workspaces,
    workspaceId: s.workspaceId,
    setWorkspace: s.setWorkspace,
    hydrate: s.hydrate,
    toast: s.toast,
    setPalette: s.setPalette,
    density: s.density,
  })));
  const projectName = useLab((st) => st.projectDocument.name);
  const graphName = useLab((st) => st.graph.name);
  const groupDepth = useLab((st) => st.groupPath.length);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const res = useResult();
  const up = useUpstream();

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) || el.isContentEditable || !!el.closest(".ne"));
      if ((e.metaKey || e.ctrlKey) && !typing && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) useLab.getState().redo();
        else useLab.getState().undo();
      } else if ((e.metaKey || e.ctrlKey) && !typing && e.key.toLowerCase() === "y") {
        e.preventDefault();
        useLab.getState().redo();
      } else if ((e.metaKey || e.ctrlKey) && e.key === ",") {
        e.preventDefault();
        setSettingsOpen((open) => !open);
        setPalette(false);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette(!useLab.getState().palette);
      } else if (e.key === "Escape" && settingsOpen) setSettingsOpen(false);
      else if (e.key === "Escape" && useLab.getState().palette) setPalette(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setPalette, settingsOpen]);

  const errs = res.err.size;

  return (
    <div className={`shell density-${density}`}>
      <div className="bar">
        <div className="mark">
          <i /> LABS.HUB
        </div>
        {workspaces.map((w) => (
          <button key={w.id} className={`tab ${w.id === workspaceId ? "on" : ""}`} onClick={() => setWorkspace(w.id)}>
            {w.name}
          </button>
        ))}
        <span className="grow" />
        <span className="stat ctx" title={`project · graph${groupDepth ? " · inside a group" : ""}`}>
          {projectName !== graphName && (<>{projectName} <span className="sl">/</span> </>)}<b>{graphName}</b>
          {groupDepth > 0 && <span className="sl"> / group</span>}
        </span>
        <span className="stat" title="last graph evaluation">
          <b>{res.ms.toFixed(0)} ms</b>
          {errs > 0 && <span className="bad"> · {errs} err</span>}
        </span>
        <button
          className="stat statbtn"
          title={up.error ? `last sync failed: ${up.message || "no response"} — showing the last known registry` : up.unseen > 0 ? "upstream changes since you last looked — open Hub" : "repositories are up to date — open Hub"}
          onClick={() => setWorkspace("hub")}
        >
          {up.error ? <b className="warn">● sync issue</b> : up.unseen > 0 ? <b className="acc">● {up.unseen} new upstream</b> : <b>○ upstream</b>}
        </button>
        <button className="kbd icon" aria-label="Environment settings" onClick={() => { setPalette(false); setSettingsOpen(true); }} title={`Environment settings (${MOD}+,)`} aria-haspopup="dialog">
          <Icon d="M2 4.5h7M12 4.5h2M2 11.5h2M7 11.5h7M10.5 3v3M5.5 10v3" />
        </button>
        <button className="kbd" onClick={() => setPalette(true)} title={`Command palette (${MOD}+K)`} aria-label="Open command palette">
          {MOD} K
        </button>
      </div>
      <div className="work">
        <DockView />
      </div>
      <Palette />
      {settingsOpen && <SettingsPanel onClose={() => setSettingsOpen(false)} />}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
