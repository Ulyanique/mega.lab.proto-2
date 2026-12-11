import { NextResponse } from "next/server";
import { runSync } from "@/lib/sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function sameOriginUIRequest(req: Request): boolean {
  if (req.headers.get("x-lab-ui") !== "1") return false;
  const origin = req.headers.get("origin");
  const host = req.headers.get("host") ?? new URL(req.url).host;
  if (!origin || !host) return false;

  try {
    if (new URL(origin).host.toLowerCase() !== host.toLowerCase()) return false;
  } catch {
    return false;
  }

  const fetchSite = req.headers.get("sec-fetch-site");
  return !fetchSite || fetchSite === "same-origin";
}

function authorised(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true;
  return req.headers.get("authorization") === `Bearer ${secret}` || sameOriginUIRequest(req);
}

/** Manual trigger from the UI, or an external cron (`curl -X POST /api/sync -H "Authorization: Bearer $CRON_SECRET"`). */
export async function POST(req: Request) {
  if (!authorised(req)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const trigger = req.headers.get("x-lab-ui") === "1" ? "manual" : "auto";
  return NextResponse.json(await runSync(trigger));
}

export async function GET(req: Request) {
  return POST(req);
}
