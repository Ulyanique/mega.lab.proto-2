import { NextResponse } from "next/server";
import { runSync } from "@/lib/sync";
import { isSameOriginRequest } from "@/lib/request-security";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorised(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return isSameOriginRequest(req);
  return req.headers.get("authorization") === `Bearer ${secret}` ||
    (req.headers.get("x-lab-ui") === "1" && isSameOriginRequest(req));
}

/** Manual trigger from the UI, or an external cron (`curl -X POST /api/sync -H "Authorization: Bearer $CRON_SECRET"`). */
export async function POST(req: Request) {
  if (!authorised(req)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const trigger = req.headers.get("x-lab-ui") === "1" ? "manual" : "auto";
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ ok: false, offline: true, total: 0, changed: 0, scanned: 0, message: "Live sync needs DATABASE_URL; the bundled registry snapshot is read-only." });
  }
  try {
    return NextResponse.json(await runSync(trigger));
  } catch (error) {
    return NextResponse.json({ ok: false, total: 0, changed: 0, scanned: 0, error: error instanceof Error ? error.message : "sync failed" }, { status: 503 });
  }
}

export async function GET(req: Request) {
  return POST(req);
}
