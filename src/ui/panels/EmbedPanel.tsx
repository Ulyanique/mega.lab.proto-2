"use client";
import { useEffect, useState } from "react";

interface Src {
  name: string;
  homepage: string | null;
  kind: string;
}

function getSavedUrl(): string {
  if (typeof window === "undefined") return "";
  try {
    return localStorage.getItem("lab.embed") ?? "";
  } catch {
    return "";
  }
}

export default function EmbedPanel() {
  const [url, setUrl] = useState(getSavedUrl);
  const [draft, setDraft] = useState(getSavedUrl);
  const [list, setList] = useState<Src[]>([]);

  useEffect(() => {
    fetch("/api/sources")
      .then((r) => r.json())
      .then((d: { sources: Src[] }) => setList((d.sources ?? []).filter((s) => s.homepage)))
      .catch(() => undefined);
    const h = (e: Event) => {
      const u = (e as CustomEvent<string>).detail;
      setUrl(u);
      setDraft(u);
    };
    window.addEventListener("lab:embed", h);
    return () => window.removeEventListener("lab:embed", h);
  }, []);

  const go = (u: string) => {
    const candidate = /^https?:\/\//i.test(u) ? u : `https://${u}`;
    let parsed: URL;
    try {
      parsed = new URL(candidate);
    } catch {
      return;
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return;
    const safeUrl = parsed.toString();
    setUrl(safeUrl);
    setDraft(safeUrl);
    localStorage.setItem("lab.embed", safeUrl);
  };

  return (
    <div className="scroll" style={{ display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <div style={{ display: "flex", gap: 6, padding: "4px 8px", borderBottom: "1px solid var(--line)" }}>
        <select className="sel" style={{ maxWidth: 150 }} value="" onChange={(e) => e.target.value && go(e.target.value)}>
          <option value="">repos with demo …</option>
          {list.map((s) => (
            <option key={s.name} value={s.homepage ?? ""}>
              {s.name}
            </option>
          ))}
        </select>
        <input className="inp" style={{ flex: 1 }} value={draft} placeholder="https://… (demo page of any repo)" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go(draft)} />
        <button className="btn sm" onClick={() => go(draft)}>
          open
        </button>
        {url && (
          <a className="btn sm" href={url} target="_blank" rel="noreferrer">
            ↗
          </a>
        )}
      </div>
      <div style={{ flex: 1, minHeight: 0, position: "relative" }}>
        {url ? (
          <iframe
            key={url}
            src={url}
            title="embedded repo demo"
            sandbox="allow-scripts allow-pointer-lock allow-popups allow-forms"
            referrerPolicy="no-referrer"
            allow="fullscreen; gamepad"
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0, background: "#000" }}
          />
        ) : (
          <div className="empty">
            <div>
              run any repository demo inside the lab
              <div className="dim" style={{ marginTop: 6 }}>
                pick one above, or press “demo” in Sources. Contract bridge (postMessage) is on the roadmap.
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
