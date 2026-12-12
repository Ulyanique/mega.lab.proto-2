import assert from "node:assert/strict";

const base = process.env.API_SMOKE_URL ?? "http://127.0.0.1:3000";

async function request(path, init) {
  const response = await fetch(new URL(path, base), init);
  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error(`${init?.method ?? "GET"} ${path}: expected JSON, got HTTP ${response.status}`);
  }
  return { response, body };
}

const health = await request("/api/health");
assert.equal(health.response.status, 503, "health is explicit about the missing database");
assert.equal(health.body.database, "unavailable");

const sources = await request("/api/sources");
assert.equal(sources.response.status, 200, "bundled registry remains readable offline");
assert.ok(Array.isArray(sources.body.sources));

const workspace = await request("/api/store/workspace");
assert.equal(workspace.response.status, 200);
assert.equal(workspace.body.offline, true);

const mutationHeaders = { "content-type": "application/json", origin: new URL(base).origin };
const saved = await request("/api/store/workspace", {
  method: "PUT",
  headers: mutationHeaders,
  body: JSON.stringify({ id: "api-smoke", name: "API smoke", data: {} }),
});
assert.equal(saved.response.status, 200);
assert.equal(saved.body.offline, true);

const crossSite = await request("/api/store/workspace", {
  method: "PUT",
  headers: { ...mutationHeaders, origin: "https://untrusted.invalid" },
  body: JSON.stringify({ id: "blocked", name: "Blocked", data: {} }),
});
assert.equal(crossSite.response.status, 403, "cross-origin mutation must be rejected");

const invalidPatch = await request("/api/sources/demo", {
  method: "PATCH",
  headers: mutationHeaders,
  body: JSON.stringify({ status: "administrator" }),
});
assert.equal(invalidPatch.response.status, 400, "unknown source status must be rejected before database access");

const oversizedPatch = await request("/api/sources/demo", {
  method: "PATCH",
  headers: mutationHeaders,
  body: JSON.stringify({ status: "watch", extra: "x".repeat(20_000) }),
});
assert.equal(oversizedPatch.response.status, 413, "oversized source patch must be rejected");

const syncStatus = await request("/api/sync", { headers: { origin: new URL(base).origin } });
assert.equal(syncStatus.response.status, 200);
assert.equal(syncStatus.body.offline, true);
assert.equal(syncStatus.body.run, null, "GET reports status only and does not start sync");

const syncStart = await request("/api/sync?wait=0", {
  method: "POST",
  headers: { origin: new URL(base).origin, "x-lab-ui": "1" },
});
assert.equal(syncStart.response.status, 200);
assert.equal(syncStart.body.offline, true, "offline sync must not enqueue work");

const webhookUnconfigured = await request("/api/webhooks/github", { method: "POST", body: "{}" });
assert.equal(webhookUnconfigured.response.status, 503, "webhook must stay closed without a configured secret");

console.log("API smoke passed: offline registry/store/sync, mutation guard, webhook default-closed.");
