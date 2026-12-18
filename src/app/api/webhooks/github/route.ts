import { after, NextResponse } from "next/server";
import { lt } from "drizzle-orm";
import { db } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { webhookDeliveries } from "@/db/schema";
import { readRawBody, RequestBodyError } from "@/lib/request-body";
import { verifyGitHubWebhookSignature } from "@/lib/github-webhook";
import { OWNER, runSync } from "@/lib/sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const MAX_WEBHOOK_BYTES = 1024 * 1024;
const DELIVERY_RETENTION_DAYS = 30;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPushFromOwner(payload: unknown): boolean {
  if (!record(payload) || !record(payload.repository) || !record(payload.repository.owner)) return false;
  return typeof payload.repository.owner.login === "string" && payload.repository.owner.login.toLowerCase() === OWNER.toLowerCase();
}

/** Verified GitHub push webhook. Respond quickly; the shared sync singleton does the work in `after()`. */
export async function POST(req: Request) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "webhook is not configured" }, { status: 503 });

  let rawBody: Uint8Array;
  try {
    rawBody = await readRawBody(req, MAX_WEBHOOK_BYTES);
  } catch (error) {
    const status = error instanceof RequestBodyError ? error.status : 400;
    return NextResponse.json({ error: error instanceof Error ? error.message : "invalid request body" }, { status });
  }
  if (!verifyGitHubWebhookSignature(rawBody, req.headers.get("x-hub-signature-256"), secret)) {
    return NextResponse.json({ error: "invalid webhook signature" }, { status: 401 });
  }

  const event = req.headers.get("x-github-event");
  if (event !== "push") return NextResponse.json({ ok: true, ignored: true });
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBody)) as unknown;
  } catch {
    return NextResponse.json({ error: "invalid JSON payload" }, { status: 400 });
  }
  if (!isPushFromOwner(payload)) return NextResponse.json({ ok: true, ignored: true });

  const deliveryId = req.headers.get("x-github-delivery");
  if (!deliveryId || deliveryId.length > 100) return NextResponse.json({ error: "valid X-GitHub-Delivery required" }, { status: 400 });
  if (!process.env.DATABASE_URL) return NextResponse.json({ error: "webhook sync requires DATABASE_URL" }, { status: 503 });

  try {
    await ensureSchema();
    const cutoff = new Date(Date.now() - DELIVERY_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    await db.delete(webhookDeliveries).where(lt(webhookDeliveries.receivedAt, cutoff));
    const inserted = await db.insert(webhookDeliveries).values({ deliveryId }).onConflictDoNothing()
      .returning({ deliveryId: webhookDeliveries.deliveryId });
    if (!inserted.length) return NextResponse.json({ ok: true, duplicate: true }, { status: 202 });

    after(async () => {
      try { await runSync("webhook"); } catch { /* failed run is surfaced through sync status when recorded */ }
    });
    return NextResponse.json({ ok: true, accepted: true }, { status: 202 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "webhook queue unavailable" }, { status: 503 });
  }
}
