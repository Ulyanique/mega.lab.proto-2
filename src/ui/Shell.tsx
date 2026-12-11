"use client";
import { useCallback, useEffect, useState } from "react";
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

export default function Shell() {
  const { workspaces, workspaceId, setWorkspace, hydrate, toast, setPalette, palette, density } = useLab();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const res = useResult();
  const up = useUpstream();

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ",") {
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

  void palette;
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
        <span className="stat" title="last graph evaluation">
          <b>{res.ms.toFixed(0)}ms</b>
          {errs > 0 && <span className="bad"> · {errs} err</span>}
        </span>
        <button className={`stat live`} style={{ background: "none", border: 0, cursor: "pointer", font: "inherit" }} title={up.error ? `last sync failed: ${up.message} (showing the last known registry)` : "upstream changes since you last looked — open Hub"} onClick={() => setWorkspace("hub")}>
          {up.error ? <b style={{ color: "var(--bad)" }}>● sync failed</b> : up.unseen > 0 ? <b>● {up.unseen} new upstream</b> : <b style={{ color: "var(--dim)" }}>○ upstream</b>}
        </button>
        <button className="kbd settings-toggle" aria-label="Environment settings" onClick={() => { setPalette(false); setSettingsOpen(true); }} title="Environment settings (⌘,)" aria-haspopup="dialog">
          ⚙
        </button>
        <button className="kbd" onClick={() => setPalette(true)} title="command palette">
          ⌘K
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
