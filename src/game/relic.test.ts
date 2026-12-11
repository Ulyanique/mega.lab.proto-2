import assert from "node:assert/strict";
import test from "node:test";
import { isOutsideRelicSpawnZone, relicScaleForSize } from "./relic";

test("world relic scaling targets a readable metre-sized prop from millimetre geometry", () => {
  const scale = relicScaleForSize([12, 60, 12], 1.2);
  assert.equal(60 * scale, 1.2);
  assert.equal(12 * scale, 0.24);
  assert.equal(60 * relicScaleForSize([12, 60, 12], 1.2, 1.1), 1.32);
});

test("world relics stay outside the configured spawn safety radius", () => {
  const spawn = { x: 3, z: -4 };
  assert.equal(isOutsideRelicSpawnZone(3, 7, spawn, 12), false);
  assert.equal(isOutsideRelicSpawnZone(3, 8, spawn, 12), true);
  assert.equal(isOutsideRelicSpawnZone(3, -4, spawn, 0), true);
});
