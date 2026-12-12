import { createHmac, timingSafeEqual } from "node:crypto";

/** Verify GitHub's SHA-256 signature over the exact raw request bytes. */
export function verifyGitHubWebhookSignature(rawBody: Uint8Array, signature: string | null, secret: string): boolean {
  if (!signature || !secret || !/^sha256=[a-f0-9]{64}$/i.test(signature)) return false;
  const received = Buffer.from(signature.slice("sha256=".length), "hex");
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  return received.length === expected.length && timingSafeEqual(received, expected);
}
