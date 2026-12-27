import { createHmac } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyGitHubWebhookSignature } from "./github-webhook";

const body = new TextEncoder().encode('{"ref":"refs/heads/main"}');
const secret = "test-webhook-secret";
const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

test("accepts the matching SHA-256 HMAC for the exact raw bytes", () => {
  assert.equal(verifyGitHubWebhookSignature(body, signature, secret), true);
});

test("rejects missing, malformed, incorrect, and wrong-secret signatures", () => {
  assert.equal(verifyGitHubWebhookSignature(body, null, secret), false);
  assert.equal(verifyGitHubWebhookSignature(body, "sha1=abcd", secret), false);
  assert.equal(verifyGitHubWebhookSignature(body, signature, "wrong-secret"), false);
  assert.equal(verifyGitHubWebhookSignature(new TextEncoder().encode('{"ref":"refs/heads/dev"}'), signature, secret), false);
});
