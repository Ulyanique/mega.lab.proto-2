import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGitHubRateLimit } from "./github-rate";

test("parses GitHub rate-limit remaining and reset epoch", () => {
  const parsed = parseGitHubRateLimit(new Headers({ "x-ratelimit-remaining": "42", "x-ratelimit-reset": "1800000000" }));
  assert.equal(parsed.remaining, 42);
  assert.equal(parsed.resetAt?.getTime(), 1_800_000_000_000);
});

test("missing or invalid rate-limit headers remain unknown", () => {
  assert.deepEqual(parseGitHubRateLimit(new Headers({ "x-ratelimit-remaining": "-1", "x-ratelimit-reset": "nope" })), { remaining: null, resetAt: null });
  assert.deepEqual(parseGitHubRateLimit(new Headers()), { remaining: null, resetAt: null });
});
