import { after, NextResponse } from "next/server";
import { desc } from "drizzle-orm";
import { db } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { syncRuns } from "@/db/schema";
import { isSyncing, runSync } from "@/lib/sync";
import { isSameOriginRequest } from "@/lib/request-security";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorised(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return isSameOriginRequest(req);
  return req.headers.get("authorization") === `Bearer ${secret}` ||
    (req.headers.get("x-lab-ui") === "1" && isSameOriginRequest(req));
}

/** UI can enqueue with ?wait=0; cron callers wait for completion. */
export async function POST(req: Request) {
  if (!authorised(req)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ ok: false, offline: true, total: 0, changed: 0, scanned: 0, message: "Live sync needs DATABASE_URL; the bundled registry snapshot is read-only." });
  }
  const trigger = req.headers.get("x-lab-ui") === "1" ? "manual" : "auto";
  try {
    await ensureSchema();
    const work = runSync(trigger);
    if (new URL(req.url).searchParams.get("wait") === "0") {
      after(async () => {
        try { await work; } catch { /* sync run records the error when possible */ }
      });
      return NextResponse.json({ ok: true, accepted: true, running: true }, { status: 202 });
    }
    return NextResponse.json(await work);
  } catch (error) {
    return NextResponse.json({ ok: false, total: 0, changed: 0, scanned: 0, error: error instanceof Error ? error.message : "sync failed" }, { status: 503 });
  }
}

/** Status only; GET no longer starts a mutating synchronization. */
export async function GET(req: Request) {
  if (!authorised(req)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  if (!process.env.DATABASE_URL) return NextResponse.json({ offline: true, running: false, run: null });
  try {
    await ensureSchema();
    const [run] = await db.select().from(syncRuns).orderBy(desc(syncRuns.id)).limit(1);
    return NextResponse.json({ offline: false, running: isSyncing() || run?.status === "running", run: run ?? null });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "sync status unavailable" }, { status: 503 });
  }
}
