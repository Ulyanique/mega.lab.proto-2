import { test } from "node:test";
import assert from "node:assert/strict";
import { isSameOriginRequest } from "./request-security";

const request = (headers: Record<string, string>, url = "https://lab.example/api/write") =>
  new Request(url, { method: "POST", headers: { host: "lab.example", ...headers } });

test("same-origin guard allows matching origin and same-origin fetch metadata", () => {
  assert.equal(isSameOriginRequest(request({ origin: "https://lab.example", "sec-fetch-site": "same-origin" })), true);
});

test("same-origin guard rejects missing, foreign, malformed, and cross-site origins", () => {
  assert.equal(isSameOriginRequest(request({})), false);
  assert.equal(isSameOriginRequest(request({ origin: "https://evil.example" })), false);
  assert.equal(isSameOriginRequest(request({ origin: "not-a-url" })), false);
  assert.equal(isSameOriginRequest(request({ origin: "https://lab.example", "sec-fetch-site": "cross-site" })), false);
});

test("same-origin guard accepts a matching referer when Origin is omitted", () => {
  assert.equal(isSameOriginRequest(request({ referer: "https://lab.example/page" })), true);
});

test("same-origin guard rejects a protocol mismatch", () => {
  assert.equal(isSameOriginRequest(request({ origin: "http://lab.example" })), false);
});
