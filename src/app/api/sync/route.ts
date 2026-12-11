import { NextResponse } from "next/server";
import { runSync } from "@/lib/sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorised(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true;
  const h = req.headers.get("authorization");
  const url = new URL(req.url);
  return h === `Bearer ${secret}` || url.searchParams.get("token") === secret || req.headers.get("x-lab-ui") === "1";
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
