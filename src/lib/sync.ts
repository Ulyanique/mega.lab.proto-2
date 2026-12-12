import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { capabilityPins, sourceEvents, sources, syncRuns } from "@/db/schema";
import seed from "@/data/seed-sources.json";
import { analyze, scoreSource } from "@/lib/classify";
import { parseContractManifest } from "@/lib/contractManifest";
import { bundledOverview } from "@/lib/bundledOverview";
import { parseGitHubRateLimit } from "@/lib/github-rate";
import { contractContentHash, diffContract } from "@/lib/contract-diff";

export const OWNER = process.env.LAB_GITHUB_OWNER || "Ulyanique";
const MAX_SCANS_PER_RUN = 40;
let githubRate = { remaining: null as number | null, resetAt: null as Date | null };

interface RepoInfo {
  name: string;
  fork: boolean;
  description: string;
  language: string | null;
  defaultBranch: string;
  pushedAt: string | null;
  size: number;
  homepage: string | null;
  htmlUrl: string;
  stars: number;
}

function ghHeaders(): Record<string, string> {
  const h: Record<string, string> = { Accept: "application/vnd.github+json", "User-Agent": "labs-hub" };
  if (process.env.GITHUB_TOKEN) h.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return h;
}

async function fetchRepoList(): Promise<RepoInfo[]> {
  const out: RepoInfo[] = [];
  for (let page = 1; page <= 4; page++) {
    const res = await fetch(`https://api.github.com/users/${OWNER}/repos?per_page=100&page=${page}&sort=pushed`, {
      headers: ghHeaders(),
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
    });
    const rate = parseGitHubRateLimit(res.headers);
    githubRate = {
      remaining: rate.remaining ?? githubRate.remaining,
      resetAt: rate.resetAt ?? githubRate.resetAt,
    };
    if (!res.ok) {
      if (res.status === 403 || res.status === 429) {
        const reset = Number(res.headers.get("x-ratelimit-reset") ?? 0);
        const when = reset ? new Date(reset * 1000).toISOString().slice(11, 16) + " UTC" : "later";
        throw new Error(`GitHub rate limit — retry after ${when}; set GITHUB_TOKEN for 5000 req/h`);
      }
      throw new Error(`GitHub ${res.status}: ${(await res.text()).slice(0, 120)}`);
    }
    const rows = (await res.json()) as Record<string, unknown>[];
    for (const r of rows) {
      out.push({
        name: String(r.name),
        fork: Boolean(r.fork),
        description: (r.description as string) ?? "",
        language: (r.language as string) ?? null,
        defaultBranch: (r.default_branch as string) ?? "main",
        pushedAt: (r.pushed_at as string) ?? null,
        size: Number(r.size ?? 0),
        homepage: (r.homepage as string) || null,
        htmlUrl: String(r.html_url ?? ""),
        stars: Number(r.stargazers_count ?? 0),
      });
    }
    if (rows.length < 100) break;
  }
  return out;
}

async function raw(repo: string, branch: string, path: string): Promise<{ text: string | null; complete: boolean }> {
  try {
    const res = await fetch(`https://raw.githubusercontent.com/${OWNER}/${repo}/${branch}/${path}`, {
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (res.status === 404) return { text: null, complete: true };
    return res.ok ? { text: await res.text(), complete: true } : { text: null, complete: false };
  } catch {
    return { text: null, complete: false };
  }
}

function json<T>(s: string | null): T | null {
  if (!s) return null;
  try {
    return JSON.parse(s) as T;
  } catch {
    return null;
  }
}

const fp = (r: RepoInfo) => `${r.pushedAt}|${r.size}|${r.description}`;

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]);
      }
    }),
  );
  return out;
}

export async function seedIfEmpty(): Promise<boolean> {
  await ensureSchema();
  const existing = await db.select({ name: sources.name }).from(sources).limit(1);
  if (existing.length > 0) return false;
  const rows = (seed as unknown as Record<string, unknown>[]).map((s) => {
    const info: RepoInfo = {
      name: String(s.name),
      fork: Boolean(s.fork),
      description: String(s.description ?? ""),
      language: (s.language as string) ?? null,
      defaultBranch: String(s.defaultBranch ?? "main"),
      pushedAt: (s.pushedAt as string) ?? null,
      size: Number(s.size ?? 0),
      homepage: (s.homepage as string) ?? null,
      htmlUrl: String(s.htmlUrl ?? ""),
      stars: Number(s.stars ?? 0),
    };
    const a = analyze({ name: info.name, description: info.description, language: info.language });
    const sc = scoreSource({
      pushedAt: info.pushedAt,
      size: info.size,
      isFork: info.fork,
      description: info.description,
      readme: "",
      contractStatus: "none",
      stack: a.stack,
      stars: info.stars,
      kind: a.kind,
    });
    return {
      name: info.name,
      family: a.family,
      kind: a.kind,
      isFork: info.fork,
      description: info.description,
      language: info.language,
      stack: a.stack,
      capabilities: a.capabilities,
      homepage: info.homepage,
      htmlUrl: info.htmlUrl,
      defaultBranch: info.defaultBranch,
      stars: info.stars,
      size: info.size,
      pushedAt: info.pushedAt ? new Date(info.pushedAt) : null,
      fingerprint: fp(info),
      score: sc.score,
      scoreParts: sc.parts,
    };
  });
  if (rows.length) {
    await db.insert(sources).values(rows).onConflictDoNothing();
    await db.insert(sourceEvents).values({ source: "*", type: "seed", summary: `bundled snapshot of ${rows.length} repositories loaded` });
  }
  return true;
}

export interface SyncResult {
  ok: boolean;
  total: number;
  changed: number;
  scanned: number;
  error?: string;
  skipped?: boolean;
}

type SyncTrigger = "manual" | "auto" | "startup" | "webhook";
interface SyncTask {
  runId: Promise<number | null>;
  result: Promise<SyncResult>;
}

const g = globalThis as typeof globalThis & { __labSync?: SyncTask };

export function isSyncing(): boolean {
  return Boolean(g.__labSync);
}

export function startSync(trigger: SyncTrigger = "manual"): SyncTask {
  if (g.__labSync) return g.__labSync;
  let setRunId!: (id: number | null) => void;
  const runId = new Promise<number | null>((resolve) => { setRunId = resolve; });
  const task: SyncTask = {
    runId,
    result: doSync(trigger, setRunId).finally(() => {
      if (g.__labSync === task) g.__labSync = undefined;
    }),
  };
  g.__labSync = task;
  return task;
}

export function runSync(trigger: SyncTrigger = "manual"): Promise<SyncResult> {
  return startSync(trigger).result;
}

async function doSync(trigger: string, setRunId: (id: number | null) => void): Promise<SyncResult> {
  try {
    await ensureSchema();
    await seedIfEmpty();
  } catch (error) {
    setRunId(null);
    throw error;
  }

  let last: typeof syncRuns.$inferSelect | undefined;
  try {
    [last] = await db.select().from(syncRuns).orderBy(desc(syncRuns.id)).limit(1);
  } catch (error) {
    setRunId(null);
    throw error;
  }
  if (trigger === "manual" && last?.finishedAt && last.status === "ok" && Date.now() - last.finishedAt.getTime() < 15_000) {
    setRunId(last.id);
    return { ok: true, total: last.total, changed: last.changed, scanned: last.scanned, skipped: true };
  }

  let run: { id: number } | undefined;
  try {
    [run] = await db.insert(syncRuns).values({ trigger }).returning({ id: syncRuns.id });
  } catch (error) {
    setRunId(null);
    throw error;
  }
  if (!run) {
    setRunId(null);
    throw new Error("sync run could not be created");
  }
  setRunId(run.id);
  let result: SyncResult = { ok: false, total: 0, changed: 0, scanned: 0 };
  try {
    const list = await fetchRepoList();
    const existing = new Map((await db.select().from(sources)).map((r) => [r.name, r]));

    const todo = list
      .map((r) => {
        const prev = existing.get(r.name);
        const changed = !prev || prev.fingerprint !== fp(r);
        return { r, prev, changed, scan: changed || !prev?.deepScanned };
      })
      .sort((a, b) => Number(a.r.fork) - Number(b.r.fork));

    const toScan = new Set(todo.filter((t) => t.scan).slice(0, MAX_SCANS_PER_RUN).map((t) => t.r.name));
    let changedCount = 0;

    await pool(todo, 6, async ({ r, prev, changed }) => {
      let readme = prev?.readme ?? "";
      let contractStatus = prev?.contractStatus ?? "none";
      let manifest: Record<string, unknown> | null = (prev?.contract as Record<string, unknown> | null) ?? null;
      let contentHash = prev?.contentHash ?? null;
      let lastDiff = prev?.lastDiff ?? null;
      let contractDiff: ReturnType<typeof diffContract> = null;
      let packageJson: Record<string, unknown> | null = null;
      let cargo: string | null = null;
      const scanned = toScan.has(r.name);

      if (scanned) {
        const [c, p, cg, rd] = await Promise.all([
          raw(r.name, r.defaultBranch, "lab.contract.json"),
          raw(r.name, r.defaultBranch, "package.json"),
          raw(r.name, r.defaultBranch, "Cargo.toml"),
          raw(r.name, r.defaultBranch, "README.md"),
        ]);
        if (c.complete) {
          const parsed = parseContractManifest(json(c.text));
          contractStatus = parsed.status;
          manifest = parsed.manifest as unknown as Record<string, unknown> | null;
          const nextHash = contractContentHash({ status: contractStatus, manifest });
          if (prev?.contentHash && nextHash !== prev.contentHash) {
            contractDiff = diffContract(prev.contract, manifest);
            if (contractDiff) lastDiff = contractDiff;
          }
          contentHash = nextHash;
        }
        packageJson = json(p.text);
        cargo = cg.text;
        if (rd.complete) readme = (rd.text ?? "").replace(/\s+/g, " ").slice(0, 1200);
      }

      const a = analyze({ name: r.name, description: r.description, language: r.language, readme, packageJson, cargo });
      // keep the previously discovered stack when we did not rescan
      const stack = scanned || !prev ? a.stack : Array.from(new Set([...(prev.stack ?? []), ...a.stack])).slice(0, 8);
      const sc = scoreSource({
        pushedAt: r.pushedAt,
        size: r.size,
        isFork: r.fork,
        description: r.description,
        readme,
        contractStatus,
        stack,
        stars: r.stars,
        kind: a.kind,
      });
      const values = {
        name: r.name,
        family: a.family,
        kind: a.kind,
        isFork: r.fork,
        description: r.description,
        language: r.language,
        stack,
        capabilities: a.capabilities,
        contract: manifest,
        contractStatus,
        contentHash,
        lastDiff,
        homepage: r.homepage,
        htmlUrl: r.htmlUrl,
        defaultBranch: r.defaultBranch,
        stars: r.stars,
        size: r.size,
        pushedAt: r.pushedAt ? new Date(r.pushedAt) : null,
        fingerprint: fp(r),
        score: sc.score,
        scoreParts: sc.parts,
        readme,
        deepScanned: scanned || Boolean(prev?.deepScanned),
        checkedAt: new Date(),
        ...(changed ? { updatedAt: new Date() } : {}),
      };
      const { name: _n, ...setValues } = values;
      void _n;
      await db.insert(sources).values(values).onConflictDoUpdate({ target: sources.name, set: setValues });

      if (!prev) {
        changedCount++;
        await db.insert(sourceEvents).values({ source: r.name, type: "new", summary: `new · ${r.description.slice(0, 110) || a.kind}` });
      } else if (changed) {
        changedCount++;
        const dKb = r.size - prev.size;
        await db.insert(sourceEvents).values({
          source: r.name,
          type: "updated",
          summary: `updated · ${dKb >= 0 ? "+" : ""}${dKb} KB${prev.contractStatus !== contractStatus ? ` · contract ${prev.contractStatus}→${contractStatus}` : ""}`,
        });
      } else if (prev.contractStatus !== contractStatus) {
        await db.insert(sourceEvents).values({ source: r.name, type: "contract", summary: `contract ${prev.contractStatus}→${contractStatus}` });
      }
      if (prev?.contentHash && contentHash !== prev.contentHash && contractDiff) {
        await db.insert(sourceEvents).values({
          source: r.name,
          type: "contract-content",
          summary: `contract content · +${contractDiff.added} −${contractDiff.removed} ~${contractDiff.changed} capabilities · total ${contractDiff.total}`,
        });
      }
    });

    result = { ok: true, total: list.length, changed: changedCount, scanned: toScan.size };
    await db
      .update(syncRuns)
      .set({
        finishedAt: new Date(), status: "ok", total: result.total, changed: result.changed, scanned: result.scanned,
        rateRemaining: githubRate.remaining, rateResetAt: githubRate.resetAt,
      })
      .where(eq(syncRuns.id, run.id));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    result = { ok: false, total: 0, changed: 0, scanned: 0, error: msg };
    await db.update(syncRuns).set({
      finishedAt: new Date(), status: "error", error: msg.slice(0, 400),
      rateRemaining: githubRate.remaining, rateResetAt: githubRate.resetAt,
    }).where(eq(syncRuns.id, run.id));
  }
  return result;
}

export async function getOverview() {
  if (!process.env.DATABASE_URL) return bundledOverview(OWNER);
  await ensureSchema();
  await seedIfEmpty();
  const [rows, events, runs, pins] = await Promise.all([
    db.select().from(sources).orderBy(desc(sources.pushedAt)),
    db.select().from(sourceEvents).orderBy(desc(sourceEvents.id)).limit(60),
    db.select().from(syncRuns).orderBy(desc(syncRuns.id)).limit(5),
    db.select().from(capabilityPins),
  ]);
  return { owner: OWNER, sources: rows, events, runs, pins };
}
