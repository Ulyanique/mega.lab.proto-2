"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLab } from "@/store/lab";
import { CAPABILITIES, KIND_LABEL } from "@/lib/classify";
import { ago } from "../hooks";
import { syncNow } from "../Palette";

interface Src {
  name: string;
  family: string;
  kind: string;
  isFork: boolean;
  description: string;
  language: string | null;
  stack: string[];
  capabilities: string[];
  contract: Record<string, unknown> | null;
  contractStatus: string;
  contentHash: string | null;
  lastDiff: { added: number; removed: number; changed: number; total: number } | null;
  homepage: string | null;
  htmlUrl: string;
  stars: number;
  size: number;
  pushedAt: string | null;
  score: number;
  scoreParts: Record<string, number>;
  status: string;
  readme: string;
  deepScanned: boolean;
}
interface Ev {
  id: number;
  source: string;
  type: string;
  summary: string;
  at: string;
}
interface Run {
  id: number;
  trigger: string;
  finishedAt: string | null;
  status: string;
  total: number;
  changed: number;
  scanned: number;
  error: string | null;
  rateRemaining: number | null;
  rateResetAt: string | null;
}
interface Data {
  owner: string;
  sources: Src[];
  events: Ev[];
  runs: Run[];
  pins: { capability: string; source: string }[];
  offline?: boolean;
}

type Tab = "best" | "changes" | "repos";

export default function SourcesPanel() {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<Tab>("best");
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [own, setOwn] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [prevSeen, setPrevSeen] = useState<number | null>(null);
  const say = useLab((s) => s.say);

  const load = useCallback(async () => {
    try {
      const d = (await fetch("/api/sources").then((r) => r.json())) as Data & { error?: string };
      if (d.error) throw new Error(d.error);
      setData(d);
      setErr("");
      const max = Math.max(0, ...d.events.map((e) => e.id));
      setPrevSeen((p) => p ?? Number(localStorage.getItem("lab.seenEvent") ?? 0));
      localStorage.setItem("lab.seenEvent", String(max));
      window.dispatchEvent(new Event("lab:seen"));
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);

  useEffect(() => {
    const initial = window.setTimeout(() => void load(), 0);
    const h = () => void load();
    window.addEventListener("lab:synced", h);
    return () => {
      window.clearTimeout(initial);
      window.removeEventListener("lab:synced", h);
    };
  }, [load]);

  const patch = async (name: string, body: Record<string, string>) => {
    await fetch(`/api/sources/${encodeURIComponent(name)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    await load();
  };

  const champions = useMemo(() => {
    const m = new Map<string, string>();
    if (!data) return m;
    for (const s of data.sources) {
      const cur = m.get(s.family);
      const best = cur ? data.sources.find((x) => x.name === cur)! : null;
      if (!best || s.score > best.score) m.set(s.family, s.name);
    }
    return m;
  }, [data]);

  const slots = useMemo(() => {
    if (!data) return [];
    return CAPABILITIES.map((c) => {
      const cands = data.sources.filter((s) => s.capabilities.includes(c.id) && s.status !== "ignored").sort((a, b) => b.score - a.score);
      const pin = data.pins.find((p) => p.capability === c.id);
      const champ = (pin && cands.find((x) => x.name === pin.source)) || cands[0];
      return { cap: c, cands, champ, pinned: Boolean(pin && champ && pin.source === champ.name) };
    }).filter((s) => s.cands.length > 0);
  }, [data]);

  const repos = useMemo(() => {
    if (!data) return [];
    const toks = q.toLowerCase().split(/\s+/).filter(Boolean);
    return data.sources
      .filter((s) => (kind === "all" || s.kind === kind) && (!own || !s.isFork))
      .filter((s) => toks.every((t) => `${s.name} ${s.description} ${s.stack.join(" ")} ${s.capabilities.join(" ")}`.toLowerCase().includes(t)))
      .sort((a, b) => b.score - a.score);
  }, [data, q, kind, own]);

  const doSync = async () => {
    setBusy(true);
    await syncNow();
    await load();
    setBusy(false);
  };

  const lastOk = data?.runs.find((r) => r.status === "ok");
  const kinds = data ? Array.from(new Set(data.sources.map((s) => s.kind))) : [];

  const sendDemo = (s: Src) => {
    const url = s.homepage || `https://ulyanique.github.io/${s.name}/`;
    localStorage.setItem("lab.embed", url);
    window.dispatchEvent(new CustomEvent("lab:embed", { detail: url }));
    say("sent to Embed panel (⌘K → Panel: open Embed)");
  };

  return (
    <div className="scroll">
      <div style={{ display: "flex", gap: 6, padding: "5px 8px", borderBottom: "1px solid var(--line)", alignItems: "center", position: "sticky", top: 0, background: "var(--panel)", zIndex: 4, flexWrap: "wrap" }}>
        {(["best", "changes", "repos"] as Tab[]).map((t) => (
          <button key={t} className={`tag ${tab === t ? "on" : ""}`} style={{ background: "none", cursor: "pointer" }} onClick={() => setTab(t)}>
            {t === "best" ? "best-of" : t}
          </button>
        ))}
        <span className="dim">
          {data ? `${data.owner} · ${data.sources.length} repos` : "…"}
          {lastOk ? ` · synced ${ago(lastOk.finishedAt)} ago` : ""}
          {data?.runs[0]?.rateRemaining !== null && data?.runs[0]?.rateRemaining !== undefined
            ? ` · GitHub API ${data.runs[0].rateRemaining} left${data.runs[0].rateResetAt ? ` · reset ${new Date(data.runs[0].rateResetAt).toLocaleTimeString()}` : ""}`
            : ""}
          {data?.runs[0]?.status === "error" ? <span className="bad"> · last run failed</span> : null}
        </span>
        <span className="grow" />
        {tab === "repos" && (
          <>
            <input className="inp" style={{ width: 110 }} placeholder="filter" value={q} onChange={(e) => setQ(e.target.value)} />
            <select className="sel" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="all">all kinds</option>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k as keyof typeof KIND_LABEL] ?? k}
                </option>
              ))}
            </select>
            <label className="dim" style={{ display: "flex", gap: 4, alignItems: "center" }}>
              <input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} /> own
            </label>
          </>
        )}
        <button className="btn sm pri" onClick={doSync} disabled={busy || Boolean(data?.offline)} title={data?.offline ? "Configure DATABASE_URL to enable upstream sync" : ""}>
          {busy ? "syncing …" : data?.offline ? "offline snapshot" : "sync now"}
        </button>
      </div>

      {data?.offline && <div className="pad dim">Bundled repository snapshot · configure DATABASE_URL to enable live sync and server-side pins.</div>}
      {err && <div className="pad bad">{err}</div>}
      {!data && !err && <div className="pad dim">loading registry …</div>}

      {data && tab === "best" && (
        <div>
          <div className="pad dim" style={{ lineHeight: 1.6 }}>
            One slot per capability. The champion is the highest-scoring implementation across all repos (score: freshness · declared contract · depth · docs · originality), unless you pin another. Pins survive syncs.
          </div>
          <table className="tbl">
            <thead>
              <tr>
                <th>capability</th>
                <th>contract</th>
                <th>champion</th>
                <th>score</th>
                <th>candidates</th>
              </tr>
            </thead>
            <tbody>
              {slots.map(({ cap, cands, champ, pinned }) => (
                <tr key={cap.id}>
                  <td>{cap.label}</td>
                  <td className="dim">{cap.contract}</td>
                  <td>
                    <a href={champ.htmlUrl} target="_blank" rel="noreferrer" style={{ color: "var(--fg)" }}>
                      {champ.name}
                    </a>{" "}
                    {pinned ? (
                      <button className="tag on" style={{ background: "none", cursor: "pointer" }} title="unpin" onClick={() => patch(champ.name, { unpin: cap.id })}>
                        pinned
                      </button>
                    ) : null}
                  </td>
                  <td>{champ.score}</td>
                  <td style={{ whiteSpace: "normal" }}>
                    {cands.slice(0, 5).map((c) => (
                      <button key={c.name} className={`tag ${c.name === champ.name ? "on" : ""}`} style={{ background: "none", cursor: "pointer", marginRight: 4 }} title={`pin ${c.name} as champion`} onClick={() => patch(c.name, { pin: cap.id })}>
                        {c.name} · {c.score}
                      </button>
                    ))}
                    {cands.length > 5 && <span className="dim">+{cands.length - 5}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && tab === "changes" && (
        <table className="tbl">
          <thead>
            <tr>
              <th>when</th>
              <th>event</th>
              <th>repo</th>
              <th>what</th>
            </tr>
          </thead>
          <tbody>
            {data.events.map((e) => (
              <tr key={e.id}>
                <td className="dim">{ago(e.at)}</td>
                <td>
                  <span className={`tag ${prevSeen !== null && e.id > prevSeen && (e.type === "new" || e.type === "updated") ? "on" : ""}`}>{e.type}</span>
                </td>
                <td>{e.source}</td>
                <td className="dim" style={{ whiteSpace: "normal" }}>
                  {e.summary}
                </td>
              </tr>
            ))}
            {!data.events.length && (
              <tr>
                <td className="dim" colSpan={4}>
                  no events yet — run a sync
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}

      {data && tab === "repos" && (
        <table className="tbl">
          <thead>
            <tr>
              <th>repo</th>
              <th>kind</th>
              <th>stack</th>
              <th>score</th>
              <th>push</th>
              <th>contract</th>
              <th>status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {repos.map((s) => (
              <FragmentRow key={s.name} s={s} champion={champions.get(s.family) === s.name} open={open === s.name} toggle={() => setOpen(open === s.name ? null : s.name)} onStatus={(v) => patch(s.name, { status: v })} onDemo={() => sendDemo(s)} />
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function FragmentRow({ s, champion, open, toggle, onStatus, onDemo }: { s: Src; champion: boolean; open: boolean; toggle: () => void; onStatus: (v: string) => void; onDemo: () => void }) {
  return (
    <>
      <tr style={{ opacity: s.status === "ignored" ? 0.4 : 1 }}>
        <td style={{ cursor: "pointer" }} onClick={toggle}>
          {champion && <span className="acc" title="best of its family">★ </span>}
          {s.name}
          {!s.isFork && <span className="tag" style={{ marginLeft: 6 }}>own</span>}
        </td>
        <td className="dim">{s.kind}</td>
        <td className="dim">{s.stack.slice(0, 4).join(" ")}</td>
        <td>
          <span style={{ display: "inline-block", width: 36, height: 3, background: "var(--line2)", verticalAlign: "middle", marginRight: 6 }}>
            <i style={{ display: "block", height: 3, width: `${s.score}%`, background: s.score > 60 ? "var(--acc)" : "var(--mut)" }} />
          </span>
          {s.score}
        </td>
        <td className="dim">{ago(s.pushedAt)}</td>
        <td className={s.contractStatus === "declared" ? "acc" : "dim"}>{s.contractStatus}</td>
        <td>
          <select className="sel" value={s.status} onChange={(e) => onStatus(e.target.value)}>
            <option>watch</option>
            <option>adopted</option>
            <option>ignored</option>
          </select>
        </td>
        <td>
          <button className="btn sm" onClick={onDemo} title="load demo into the Embed panel">
            demo
          </button>
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={8} style={{ whiteSpace: "normal", background: "#0b0b0d", lineHeight: 1.6 }}>
            <div>{s.description || <span className="dim">no description</span>}</div>
            <div className="dim" style={{ marginTop: 4 }}>
              caps: {s.capabilities.join(", ") || "—"} · {s.size} KB · {s.language ?? "n/a"} · family <span style={{ color: "var(--fg)" }}>{s.family}</span> ·{" "}
              <a href={s.htmlUrl} target="_blank" rel="noreferrer" style={{ color: "var(--fg)" }}>
                github
              </a>
            </div>
            {s.lastDiff && <div className="dim">contract changes: +{s.lastDiff.added} −{s.lastDiff.removed} ~{s.lastDiff.changed} · {s.lastDiff.total} provided</div>}
            <div className="dim">
              score:{" "}
              {Object.entries(s.scoreParts)
                .map(([k, v]) => `${k} ${v}`)
                .join(" · ")}
            </div>
            {s.readme && <div className="dim" style={{ marginTop: 4, maxHeight: 60, overflow: "hidden" }}>{s.readme.slice(0, 280)}</div>}
            {s.contract && <pre style={{ margin: "6px 0 0", color: "var(--mut)" }}>{JSON.stringify(s.contract, null, 1)}</pre>}
          </td>
        </tr>
      )}
    </>
  );
}
