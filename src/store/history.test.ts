import assert from "node:assert/strict";
import test from "node:test";
import { createHistory } from "./history";

test("history undoes and redoes snapshots", () => {
  const h = createHistory<{ v: number }>();
  const a = { v: 1 };
  const b = { v: 2 };
  const c = { v: 3 };
  h.record(a, b, "x");
  h.record(b, c, "x");
  assert.equal(h.undo(c, "x"), b);
  assert.equal(h.undo(b, "x"), a);
  assert.equal(h.undo(a, "x"), null);
  assert.equal(h.redo(a, "x"), b);
  assert.equal(h.canRedo, true);
  h.record(b, { v: 9 }, "x");
  assert.equal(h.canRedo, false);
});

test("history coalesces keyed edits inside the window", () => {
  const h = createHistory<{ v: number }>();
  const s0 = { v: 0 };
  const s1 = { v: 1 };
  const s2 = { v: 2 };
  const s3 = { v: 3 };
  h.record(s0, s1, "x", "drag", 1000);
  h.record(s1, s2, "x", "drag", 1100);
  h.record(s2, s3, "x", "drag", 1200);
  assert.equal(h.undo(s3, "x"), s0);
  assert.equal(h.undo(s0, "x"), null);
});

test("history is discarded when the context or snapshot changes externally", () => {
  const h = createHistory<{ v: number }>();
  const a = { v: 1 };
  const b = { v: 2 };
  h.record(a, b, "g1");
  assert.equal(h.undo(b, "g2"), null);
  h.record(a, b, "g1");
  assert.equal(h.undo({ v: 7 }, "g1"), null);
});

test("history is bounded", () => {
  const h = createHistory<{ v: number }>(3);
  let cur = { v: 0 };
  for (let i = 1; i <= 10; i++) {
    const next = { v: i };
    h.record(cur, next, "x");
    cur = next;
  }
  let n = 0;
  for (let prev = h.undo(cur, "x"); prev; prev = h.undo(cur, "x")) {
    cur = prev;
    n++;
  }
  assert.equal(n, 3);
});
