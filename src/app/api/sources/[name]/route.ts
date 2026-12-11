import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { capabilityPins, sources } from "@/db/schema";
import { isSameOriginRequest } from "@/lib/request-security";

export const dynamic = "force-dynamic";

/** PATCH { status?: "watch"|"adopted"|"ignored", pin?: string | null (capability id), unpin?: string } */
export async function PATCH(req: Request, ctx: { params: Promise<{ name: string }> }) {
  if (!isSameOriginRequest(req)) return NextResponse.json({ error: "same-origin request required" }, { status: 403 });
  if (!process.env.DATABASE_URL) return NextResponse.json({ ok: false, offline: true, message: "Source updates require DATABASE_URL." }, { status: 503 });
  try {
    await ensureSchema();
  } catch (error) {
    const message = error instanceof Error ? error.message : "database unavailable";
    return NextResponse.json({ ok: false, error: message, offline: false }, { status: 503 });
  }
  const { name } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { status?: string; pin?: string; unpin?: string };
  if (body.status && ["watch", "adopted", "ignored"].includes(body.status)) {
    await db.update(sources).set({ status: body.status }).where(eq(sources.name, name));
  }
  if (body.pin) {
    await db
      .insert(capabilityPins)
      .values({ capability: body.pin, source: name })
      .onConflictDoUpdate({ target: capabilityPins.capability, set: { source: name, pinnedAt: new Date() } });
  }
  if (body.unpin) {
    await db.delete(capabilityPins).where(eq(capabilityPins.capability, body.unpin));
  }
  return NextResponse.json({ ok: true });
}
