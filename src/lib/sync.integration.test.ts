import assert from "node:assert/strict";
import { test } from "node:test";

const databaseUrl = process.env.TEST_DATABASE_URL;

test("concurrent sync requests share one run id and one persisted run", { skip: !databaseUrl }, async () => {
  assert.ok(databaseUrl, "TEST_DATABASE_URL is required for PostgreSQL integration tests");
  const previousDatabaseUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = databaseUrl;

  const [{ startSync }, { db, pool }, { ensureSchema }, { sourceEvents, sources, syncRuns }, { eq }, { GET }] = await Promise.all([
    import("./sync"),
    import("@/db"),
    import("@/db/ensure"),
    import("@/db/schema"),
    import("drizzle-orm"),
    import("@/app/api/sync/route"),
  ]);
  const originalFetch = globalThis.fetch;
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const fixtureRepo = `sync-fixture-${suffix}`;
  const sentinelSource = `sync-sentinel-${suffix}`;
  let runId: number | null = null;

  try {
    await ensureSchema();
    // Prevent seedIfEmpty from writing the bundled production snapshot into this test database.
    await db.insert(sources).values({ name: sentinelSource }).onConflictDoNothing();

    let repoListRequests = 0;
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      if (url.startsWith("https://api.github.com/users/")) {
        repoListRequests++;
        await new Promise((resolve) => setTimeout(resolve, 40));
        return new Response(JSON.stringify([{
          name: fixtureRepo, fork: false, description: "integration fixture", language: "TypeScript",
          default_branch: "main", pushed_at: "2026-12-11T00:00:00Z", size: 1,
          homepage: null, html_url: `https://github.com/Ulyanique/${fixtureRepo}`, stargazers_count: 0,
        }]), { status: 200, headers: { "x-ratelimit-remaining": "4999" } });
      }
      if (url.startsWith("https://raw.githubusercontent.com/")) return new Response("not found", { status: 404 });
      return originalFetch(input, init);
    };

    const first = startSync("manual");
    const second = startSync("manual");
    assert.strictEqual(second, first, "overlapping callers share the same in-flight task");
    const [firstId, secondId, result] = await Promise.all([first.runId, second.runId, first.result]);

    assert.ok(firstId && firstId > 0);
    runId = firstId;
    assert.equal(secondId, firstId);
    assert.equal(result.ok, true);
    assert.equal(result.total, 1);
    assert.equal(repoListRequests, 1, "only one upstream list request is made");

    const rows = await db.select().from(syncRuns).where(eq(syncRuns.id, firstId));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, "ok");
    assert.equal(rows[0].total, 1);

    const statusResponse = await GET(new Request(`http://localhost/api/sync?id=${firstId}`, {
      headers: { origin: "http://localhost", "x-lab-ui": "1" },
    }));
    assert.equal(statusResponse.status, 200);
    const status = await statusResponse.json() as { running: boolean; run: { id: number; status: string } };
    assert.equal(status.running, false);
    assert.equal(status.run.id, firstId);
    assert.equal(status.run.status, "ok");

    const invalidIdResponse = await GET(new Request("http://localhost/api/sync?id=not-an-id", {
      headers: { origin: "http://localhost", "x-lab-ui": "1" },
    }));
    assert.equal(invalidIdResponse.status, 400);
  } finally {
    globalThis.fetch = originalFetch;
    await db.delete(sourceEvents).where(eq(sourceEvents.source, fixtureRepo));
    await db.delete(sources).where(eq(sources.name, fixtureRepo));
    await db.delete(sources).where(eq(sources.name, sentinelSource));
    if (runId !== null) await db.delete(syncRuns).where(eq(syncRuns.id, runId));
    await pool.end();
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
  }
});
