import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { procmatToMaterial, type ProcmatDoc } from "./procmat";

const materialsDir = join(process.cwd(), "public/upstream/mat.lab.proto-1/materials");

test("every pinned mat.lab.proto-1 document renders through the procmat/1 adapter", () => {
  const files = readdirSync(materialsDir).filter((file) => file.endsWith(".json") && file !== "index.json");
  assert.ok(files.length > 0, "the upstream material snapshot should be present");

  for (const file of files) {
    const doc = JSON.parse(readFileSync(join(materialsDir, file), "utf8")) as ProcmatDoc;
    const material = procmatToMaterial(doc, 8);
    assert.equal(material.name.length > 0, true, `${file} should keep its display name`);
    assert.equal(material.albedo?.data.length, 8 * 8 * 4, `${file} should produce an RGBA albedo map`);
    assert.equal(material.roughnessTex?.data.length, 8 * 8 * 4, `${file} should produce a roughness map`);
  }
});
