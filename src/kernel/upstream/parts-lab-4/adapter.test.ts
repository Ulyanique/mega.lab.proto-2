import assert from "node:assert/strict";
import test from "node:test";
import { buildCatalogPart, catalog, PART_IDS } from "./adapter";

test("pinned parts catalog is available through the mesh/1 adapter", () => {
  assert.ok(PART_IDS.length >= 20);
  assert.ok(catalog.tables && Object.keys(catalog.tables).length > 0);

  const bolt = buildCatalogPart("iso4017", JSON.stringify({ size: "M8", l: 30 }));
  assert.match(bolt.designation, /M8×30/);
  assert.equal(bolt.geometry.getAttribute("position").itemSize, 3);
  assert.ok(bolt.geometry.getAttribute("position").count > 0);
  assert.ok(bolt.massG > 0);
  assert.ok(bolt.size.every((dimension) => Number.isFinite(dimension) && dimension > 0));
  assert.ok(Math.abs(bolt.geometry.boundingBox!.min.y) < 1e-4, "converted mesh is seated on the Y-up ground plane");
});

test("catalog adapter builds assemblies and rejects malformed requests", () => {
  const bearing = buildCatalogPart("bearing_dgbb");
  assert.match(bearing.designation, /6204/);
  assert.ok(bearing.massG > 0);
  assert.ok(bearing.geometry.getAttribute("position").count > 1000);

  assert.throws(() => buildCatalogPart("not-a-catalog-part"), /Unknown catalog part/);
  assert.throws(() => buildCatalogPart("iso4017", "[]"), /JSON object/);
  assert.throws(() => buildCatalogPart("iso4017", "{"), /valid JSON/);
});
