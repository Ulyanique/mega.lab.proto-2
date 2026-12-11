import { assertDatabaseConfigured, db } from "@/db";
import { sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    assertDatabaseConfigured();
    await db.execute(sql`select 1`);
    return Response.json({ ok: true, database: "connected" });
  } catch (e) {
    const message = e instanceof Error ? e.message : "database unavailable";
    return Response.json({ ok: false, database: "unavailable", error: message }, { status: 503 });
  }
}
