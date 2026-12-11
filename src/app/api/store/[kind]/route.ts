import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { savedDocs } from "@/db/schema";
import { isSameOriginRequest } from "@/lib/request-security";

export const dynamic = "force-dynamic";

const KINDS = new Set(["workspace", "project"]);

async function kindOf(ctx: { params: Promise<{ kind: string }> }) {
  const { kind } = await ctx.params;
  return KINDS.has(kind) ? kind : null;
}

async function unavailableDatabase(): Promise<NextResponse | null> {
  try {
    await ensureSchema();
    return null;
  } catch (error) {
    const message = error instanceof Error ? error.message : "database unavailable";
    return NextResponse.json({ error: message, offline: !process.env.DATABASE_URL }, { status: 503 });
  }
}

export async function GET(_req: Request, ctx: { params: Promise<{ kind: string }> }) {
  const kind = await kindOf(ctx);
  if (!kind) return NextResponse.json({ error: "unknown kind" }, { status: 404 });
  if (!process.env.DATABASE_URL) return NextResponse.json({ items: [], offline: true });
  const unavailable = await unavailableDatabase();
  if (unavailable) return unavailable;
  const rows = await db.select().from(savedDocs).where(eq(savedDocs.kind, kind)).orderBy(desc(savedDocs.updatedAt));
  return NextResponse.json({ items: rows });
}

export async function PUT(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  if (!isSameOriginRequest(req)) return NextResponse.json({ error: "same-origin request required" }, { status: 403 });
  const kind = await kindOf(ctx);
  if (!kind) return NextResponse.json({ error: "unknown kind" }, { status: 404 });
  const body = (await req.json()) as { id?: string; name?: string; data?: unknown };
  if (!body.id || !body.name || body.data === undefined) return NextResponse.json({ error: "id, name, data required" }, { status: 400 });
  if (!process.env.DATABASE_URL) return NextResponse.json({ ok: false, offline: true, message: "Saved locally in the browser." });
  const unavailable = await unavailableDatabase();
  if (unavailable) return unavailable;
  await db
    .insert(savedDocs)
    .values({ kind, id: body.id, name: body.name, data: body.data })
    .onConflictDoUpdate({ target: [savedDocs.kind, savedDocs.id], set: { name: body.name, data: body.data, updatedAt: new Date() } });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  if (!isSameOriginRequest(req)) return NextResponse.json({ error: "same-origin request required" }, { status: 403 });
  const kind = await kindOf(ctx);
  if (!kind) return NextResponse.json({ error: "unknown kind" }, { status: 404 });
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  if (!process.env.DATABASE_URL) return NextResponse.json({ ok: true, offline: true });
  const unavailable = await unavailableDatabase();
  if (unavailable) return unavailable;
  await db.delete(savedDocs).where(and(eq(savedDocs.kind, kind), eq(savedDocs.id, id)));
  return NextResponse.json({ ok: true });
}
