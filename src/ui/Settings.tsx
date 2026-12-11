"use client";
import { useState } from "react";
import { useLab } from "@/store/lab";
import type { TaskbarSide } from "@/store/dock";

const SIDES: { id: TaskbarSide; label: string }[] = [
  { id: "bottom", label: "Bottom" },
  { id: "left", label: "Left" },
  { id: "top", label: "Top" },
  { id: "right", label: "Right" },
];

export default function SettingsPanel({ onClose }: { onClose: () => void }) {
  const workspaces = useLab((state) => state.workspaces);
  const workspaceId = useLab((state) => state.workspaceId);
  const taskbarSide = useLab((state) => state.taskbarSide);
  const density = useLab((state) => state.density);
  const current = workspaces.find((workspace) => workspace.id === workspaceId);
  const setTaskbarSide = useLab.getState().setTaskbarSide;
  const setDensity = useLab.getState().setDensity;
  const setWorkspace = useLab.getState().setWorkspace;
  const saveWorkspaceAs = useLab.getState().saveWorkspaceAs;
  const resetWorkspace = useLab.getState().resetWorkspace;
  const deleteWorkspace = useLab.getState().deleteWorkspace;
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const saveLayout = async () => {
    const trimmed = name.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    await saveWorkspaceAs(trimmed);
    setName("");
    setSaving(false);
  };

  const deleteSaved = async (id: string, workspaceName: string) => {
    if (!window.confirm(`Delete workspace “${workspaceName}”?`)) return;
    await deleteWorkspace(id);
  };

  return (
    <div className="settings-backdrop" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="settings-panel" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <header className="settings-head">
          <div><h1 id="settings-title">Environment settings</h1><p>Preferences and workspace layouts for this lab.</p></div>
          <button className="settings-close" aria-label="Close settings" onClick={onClose}>×</button>
        </header>
        <div className="settings-scroll">
          <section className="settings-section">
            <div className="settings-section-title">Interface</div>
            <div className="settings-row">
              <div><b>Density</b><small>Choose how compact panel controls appear.</small></div>
              <div className="settings-options" role="group" aria-label="Interface density">
                <button className={density === "comfortable" ? "selected" : ""} aria-pressed={density === "comfortable"} onClick={() => setDensity("comfortable")}>Comfortable</button>
                <button className={density === "compact" ? "selected" : ""} aria-pressed={density === "compact"} onClick={() => setDensity("compact")}>Compact</button>
              </div>
            </div>
            <div className="settings-row">
              <div><b>Taskbar position</b><small>Stored with the active workspace.</small></div>
              <select aria-label="Taskbar position" value={taskbarSide} onChange={(event) => setTaskbarSide(event.target.value as TaskbarSide)}>
                {SIDES.map((side) => <option key={side.id} value={side.id}>{side.label}</option>)}
              </select>
            </div>
          </section>

          <section className="settings-section">
            <div className="settings-section-title">Workspace layouts</div>
            <div className="settings-current">
              <span>Active workspace</span>
              <b>{current?.name ?? "Lab"}</b>
              {current?.builtin
                ? <button className="settings-button subtle" onClick={() => resetWorkspace()}>Reset layout</button>
                : current && <button className="settings-button danger" onClick={() => void deleteSaved(current.id, current.name)}>Delete</button>}
            </div>
            <form className="settings-save" onSubmit={(event) => { event.preventDefault(); void saveLayout(); }}>
              <label htmlFor="workspace-save-name">Save current layout as</label>
              <div><input id="workspace-save-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Workspace name" maxLength={48} />
                <button className="settings-button" disabled={!name.trim() || saving}>{saving ? "Saving…" : "Save"}</button></div>
            </form>
            <div className="settings-workspaces" aria-label="Available workspaces">
              {workspaces.map((workspace) => (
                <div className={`settings-workspace ${workspace.id === workspaceId ? "current" : ""}`} key={workspace.id}>
                  <button className="workspace-open" onClick={() => setWorkspace(workspace.id)}>
                    <span>{workspace.name}</span><small>{workspace.builtin ? "Built in" : "Saved layout"}{workspace.id === workspaceId ? " · Active" : ""}</small>
                  </button>
                  {!workspace.builtin && <button className="settings-delete" aria-label={`Delete ${workspace.name}`} title={`Delete ${workspace.name}`} onClick={() => void deleteSaved(workspace.id, workspace.name)}>×</button>}
                </div>
              ))}
            </div>
          </section>

          <section className="settings-section">
            <div className="settings-section-title">Keyboard shortcuts</div>
            <div className="settings-shortcut"><span>Command palette</span><kbd>⌘ K</kbd><kbd>Ctrl K</kbd></div>
            <div className="settings-shortcut"><span>Environment settings</span><kbd>⌘ ,</kbd><kbd>Ctrl ,</kbd></div>
            <div className="settings-shortcut"><span>Undo / redo</span><kbd>Ctrl Z</kbd><kbd>Ctrl Shift Z</kbd></div>
            <div className="settings-shortcut"><span>Copy / paste / duplicate nodes</span><kbd>Ctrl C</kbd><kbd>Ctrl V</kbd><kbd>Ctrl D</kbd></div>
            <div className="settings-shortcut"><span>Select all / marquee select</span><kbd>Ctrl A</kbd><kbd>Shift + drag</kbd></div>
            <div className="settings-shortcut"><span>Add node / delete / fit view</span><kbd>Space</kbd><kbd>Del</kbd><kbd>F</kbd></div>
            <div className="settings-shortcut"><span>Close dialog</span><kbd>Esc</kbd></div>
          </section>
        </div>
        <footer className="settings-foot"><span>Preferences are local to this browser.</span><button className="settings-button" onClick={onClose}>Done</button></footer>
      </section>
    </div>
  );
}
