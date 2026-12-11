import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { capabilityPins, sources } from "@/db/schema";

export const dynamic = "force-dynamic";

/** PATCH { status?: "watch"|"adopted"|"ignored", pin?: string | null (capability id), unpin?: string } */
export async function PATCH(req: Request, ctx: { params: Promise<{ name: string }> }) {
  await ensureSchema();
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
