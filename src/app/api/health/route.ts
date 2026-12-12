import { assertDatabaseConfigured, client } from "@/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    assertDatabaseConfigured();
    if (!client) throw new Error("SQLite client is unavailable");
    await client.execute("select 1");
    return Response.json({ ok: true, database: "connected" });
  } catch (e) {
    const message = e instanceof Error ? e.message : "database unavailable";
    return Response.json({ ok: false, database: "unavailable", error: message }, { status: 503 });
  }
}
