import assert from "node:assert/strict";
import { test } from "node:test";

const databaseUrl = process.env.TEST_DATABASE_URL;

test("concurrent sync tasks share one run id and persisted SQLite status", { skip: !databaseUrl }, async () => {
  assert.ok(databaseUrl, "TEST_DATABASE_URL must point to an isolated SQLite test database");
  assert.ok(databaseUrl.startsWith("file:"), "integration tests require a local SQLite file URL");
  const previousDatabaseUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = databaseUrl;

  const [{ startSync }, { db, client }, { ensureSchema }, { sourceEvents, sources, syncRuns }, { eq, desc }, { GET, POST }] = await Promise.all([
    import("./sync"),
    import("@/db"),
    import("@/db/ensure"),
    import("@/db/schema"),
    import("drizzle-orm"),
    import("@/app/api/sync/route"),
  ]);
  const originalFetch = globalThis.fetch;
  const previousCronSecret = process.env.CRON_SECRET;
  delete process.env.CRON_SECRET;
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const fixtureRepo = `sync-fixture-${suffix}`;
  const sentinelSource = `sync-sentinel-${suffix}`;
  const runIds: number[] = [];

  try {
    await ensureSchema();
    assert.equal((await db.select().from(syncRuns).limit(1)).length, 0, "TEST_DATABASE_URL must refer to a fresh, isolated database");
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
    runIds.push(firstId);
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

    const postRequest = () => new Request("http://localhost/api/sync", {
      method: "POST",
      headers: { origin: "http://localhost" },
    });
    const [postA, postB] = await Promise.all([POST(postRequest()), POST(postRequest())]);
    assert.equal(postA.status, 200);
    assert.equal(postB.status, 200);
    const [postResultA, postResultB] = await Promise.all([postA.json(), postB.json()]) as Array<{ ok: boolean; total: number }>;
    assert.equal(postResultA.ok, true);
    assert.deepEqual(postResultB, postResultA);
    assert.equal(repoListRequests, 2, "concurrent HTTP POSTs share the active sync request");
    const allRuns = await db.select().from(syncRuns).orderBy(desc(syncRuns.id));
    assert.equal(allRuns.length, 2, "the parallel HTTP POST pair created one additional run");
    runIds.push(allRuns[0].id);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousCronSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previousCronSecret;
    await db.delete(sourceEvents).where(eq(sourceEvents.source, fixtureRepo));
    await db.delete(sources).where(eq(sources.name, fixtureRepo));
    await db.delete(sources).where(eq(sources.name, sentinelSource));
    for (const runId of runIds) await db.delete(syncRuns).where(eq(syncRuns.id, runId));
    await client?.close();
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
  }
});
