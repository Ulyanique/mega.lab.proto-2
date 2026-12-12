import { test } from "node:test";
import assert from "node:assert/strict";
import { readJsonBody, RequestBodyError } from "./request-body";

const request = (body: string, headers?: Record<string, string>) => new Request("https://lab.example/api", { method: "POST", body, headers });

test("reads bounded JSON bodies as unknown data", async () => {
  assert.deepEqual(await readJsonBody(request('{"ok":true}'), 32), { ok: true });
});

test("rejects oversized declared and streamed bodies with 413", async () => {
  await assert.rejects(readJsonBody(request("{}", { "content-length": "100" }), 8), (error: unknown) => error instanceof RequestBodyError && error.status === 413);
  await assert.rejects(readJsonBody(request('{"data":"123456"}'), 8), (error: unknown) => error instanceof RequestBodyError && error.status === 413);
});

test("rejects invalid JSON and malformed UTF-8 with 400", async () => {
  await assert.rejects(readJsonBody(request("not json"), 32), (error: unknown) => error instanceof RequestBodyError && error.status === 400);
  const malformed = new Request("https://lab.example/api", { method: "POST", body: new Uint8Array([0xff]) });
  await assert.rejects(readJsonBody(malformed, 32), (error: unknown) => error instanceof RequestBodyError && error.status === 400);
});
