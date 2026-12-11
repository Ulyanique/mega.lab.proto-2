import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { savedDocs } from "@/db/schema";

export const dynamic = "force-dynamic";

const KINDS = new Set(["workspace", "project"]);

async function kindOf(ctx: { params: Promise<{ kind: string }> }) {
  const { kind } = await ctx.params;
  return KINDS.has(kind) ? kind : null;
}

export async function GET(_req: Request, ctx: { params: Promise<{ kind: string }> }) {
  const kind = await kindOf(ctx);
  if (!kind) return NextResponse.json({ error: "unknown kind" }, { status: 404 });
  await ensureSchema();
  const rows = await db.select().from(savedDocs).where(eq(savedDocs.kind, kind)).orderBy(desc(savedDocs.updatedAt));
  return NextResponse.json({ items: rows });
}

export async function PUT(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  const kind = await kindOf(ctx);
  if (!kind) return NextResponse.json({ error: "unknown kind" }, { status: 404 });
  await ensureSchema();
  const body = (await req.json()) as { id?: string; name?: string; data?: unknown };
  if (!body.id || !body.name || body.data === undefined) return NextResponse.json({ error: "id, name, data required" }, { status: 400 });
  await db
    .insert(savedDocs)
    .values({ kind, id: body.id, name: body.name, data: body.data })
    .onConflictDoUpdate({ target: [savedDocs.kind, savedDocs.id], set: { name: body.name, data: body.data, updatedAt: new Date() } });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  const kind = await kindOf(ctx);
  if (!kind) return NextResponse.json({ error: "unknown kind" }, { status: 404 });
  await ensureSchema();
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  await db.delete(savedDocs).where(and(eq(savedDocs.kind, kind), eq(savedDocs.id, id)));
  return NextResponse.json({ ok: true });
}
