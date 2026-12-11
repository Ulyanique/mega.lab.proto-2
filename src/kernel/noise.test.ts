import assert from "node:assert/strict";
import test from "node:test";
import { gnoise, ihash, rnd } from "./noise";

test("integer hash and random values are deterministic", () => {
  assert.equal(ihash(-17, 9, 42), ihash(-17, 9, 42));
  assert.equal(rnd(3, 5, 99), rnd(3, 5, 99));
  assert.ok(rnd(3, 5, 99) >= 0 && rnd(3, 5, 99) < 1);
});

test("gradient noise repeats on configured tile periods", () => {
  const value = gnoise(2.375, 7.125, 1234, 16, 12);
  assert.ok(Math.abs(value - gnoise(18.375, 7.125, 1234, 16, 12)) < 1e-6);
  assert.ok(Math.abs(value - gnoise(2.375, 19.125, 1234, 16, 12)) < 1e-6);
});
