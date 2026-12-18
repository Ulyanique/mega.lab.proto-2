import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { capabilityPins, sources } from "@/db/schema";
import { isSameOriginRequest } from "@/lib/request-security";
import { readJsonBody, RequestBodyError } from "@/lib/request-body";

export const dynamic = "force-dynamic";
const MAX_BODY_BYTES = 16 * 1024;
const STATUSES = new Set(["watch", "adopted", "ignored"]);
const CAPABILITY_ID = /^[a-z][a-z0-9._-]{0,127}$/;
const REPO_NAME = /^[A-Za-z0-9._-]{1,100}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** PATCH { status?: "watch"|"adopted"|"ignored", pin?: capability id, unpin?: capability id } */
export async function PATCH(req: Request, ctx: { params: Promise<{ name: string }> }) {
  if (!isSameOriginRequest(req)) return NextResponse.json({ error: "same-origin request required" }, { status: 403 });
  const { name } = await ctx.params;
  if (!REPO_NAME.test(name)) return NextResponse.json({ error: "invalid source name" }, { status: 400 });

  let rawBody: unknown;
  try {
    rawBody = await readJsonBody(req, MAX_BODY_BYTES);
  } catch (error) {
    const status = error instanceof RequestBodyError ? error.status : 400;
    return NextResponse.json({ error: error instanceof Error ? error.message : "invalid JSON body" }, { status });
  }
  if (!isRecord(rawBody)) return NextResponse.json({ error: "JSON object required" }, { status: 400 });
  const unknownKeys = Object.keys(rawBody).filter((key) => !["status", "pin", "unpin"].includes(key));
  if (unknownKeys.length) return NextResponse.json({ error: `unsupported field: ${unknownKeys[0]}` }, { status: 400 });
  if (!Object.keys(rawBody).length) return NextResponse.json({ error: "at least one update is required" }, { status: 400 });
  if ("status" in rawBody && (typeof rawBody.status !== "string" || !STATUSES.has(rawBody.status))) {
    return NextResponse.json({ error: "status must be watch, adopted, or ignored" }, { status: 400 });
  }
  for (const key of ["pin", "unpin"] as const) {
    const value = rawBody[key];
    if (key in rawBody && (typeof value !== "string" || !CAPABILITY_ID.test(value))) {
      return NextResponse.json({ error: `${key} must be a valid capability id` }, { status: 400 });
    }
  }
  if ("pin" in rawBody && "unpin" in rawBody) return NextResponse.json({ error: "pin and unpin cannot be combined" }, { status: 400 });
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ ok: false, offline: true, message: "Source updates require DATABASE_URL." }, { status: 503 });
  }

  try {
    await ensureSchema();
    if (typeof rawBody.status === "string") {
      await db.update(sources).set({ status: rawBody.status }).where(eq(sources.name, name));
    }
    if (typeof rawBody.pin === "string") {
      await db.insert(capabilityPins).values({ capability: rawBody.pin, source: name })
        .onConflictDoUpdate({ target: capabilityPins.capability, set: { source: name, pinnedAt: new Date() } });
    }
    if (typeof rawBody.unpin === "string") {
      await db.delete(capabilityPins).where(eq(capabilityPins.capability, rawBody.unpin));
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "database unavailable" }, { status: 503 });
  }
}
