import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { ensureSchema } from "@/db/ensure";
import { savedDocs } from "@/db/schema";
import { isSameOriginRequest } from "@/lib/request-security";
import { validateProject } from "@/kernel/project";

export const dynamic = "force-dynamic";

const KINDS = new Set(["workspace", "project"]);
const MAX_BODY_BYTES = 8 * 1024 * 1024;

async function readJsonBody(req: Request): Promise<unknown> {
  const declaredSize = Number(req.headers.get("content-length") ?? 0);
  if (declaredSize > MAX_BODY_BYTES) throw new RangeError("request body exceeds 8 MiB limit");
  const text = await req.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) throw new RangeError("request body exceeds 8 MiB limit");
  return JSON.parse(text) as unknown;
}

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
  let body: unknown;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    const tooLarge = error instanceof RangeError;
    return NextResponse.json({ error: tooLarge ? error.message : "invalid JSON body" }, { status: tooLarge ? 413 : 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "JSON object required" }, { status: 400 });
  const doc = body as { id?: unknown; name?: unknown; data?: unknown };
  if (typeof doc.id !== "string" || !doc.id.trim() || doc.id.length > 160 || typeof doc.name !== "string" || !doc.name.trim() || doc.name.length > 200 || doc.data === undefined) {
    return NextResponse.json({ error: "valid id, name, and data are required" }, { status: 400 });
  }
  if (kind === "project") {
    try {
      validateProject(doc.data);
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "invalid project document" }, { status: 400 });
    }
  }
  if (!process.env.DATABASE_URL) return NextResponse.json({ ok: false, offline: true, message: "Saved locally in the browser." });
  const unavailable = await unavailableDatabase();
  if (unavailable) return unavailable;
  await db
    .insert(savedDocs)
    .values({ kind, id: doc.id, name: doc.name, data: doc.data })
    .onConflictDoUpdate({ target: [savedDocs.kind, savedDocs.id], set: { name: doc.name, data: doc.data, updatedAt: new Date() } });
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
