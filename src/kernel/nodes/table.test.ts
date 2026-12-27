import assert from "node:assert/strict";
import test from "node:test";
import type { Value } from "../types";
import { TABLE_NODES } from "./table";

function run(type: string, inputs: Record<string, Value> = {}, params: Record<string, string | number | boolean> = {}) {
  const node = TABLE_NODES.find((candidate) => candidate.type === type);
  assert.ok(node, `${type} is registered`);
  return node.run({ p: params, in: inputs, all: {}, res: 16 }).out;
}

const csv = 'id,name,active,note\r\n2,"B, Inc",false,"line one\nline two"\r\n1,A,true,"say ""hello"""';

test("table nodes import typed CSV, preserve quoted data, and export parseable CSV", () => {
  const table = run("table.parseCsv", { text: csv, delimiter: "," });
  assert.deepEqual(table, {
    rowCount: 2,
    columns: [
      { name: "id", type: "number", values: [2, 1] },
      { name: "name", type: "string", values: ["B, Inc", "A"] },
      { name: "active", type: "boolean", values: [false, true] },
      { name: "note", type: "string", values: ["line one\nline two", 'say "hello"'] },
    ],
  });
  const exported = run("table.toCsv", { table });
  assert.deepEqual(run("table.parseCsv", { text: exported, delimiter: "," }), table);
});

test("table nodes select, inspect, slice, count and sort rows", () => {
  const table = {
    rowCount: 3,
    columns: [
      { name: "score", type: "number", values: [8, 2, 5] },
      { name: "label", type: "string", values: ["eight", "two", "five"] },
    ],
  } as Value;
  assert.equal(run("table.rowCount", { table }), 3);
  assert.equal(run("table.columnCount", { table }), 2);
  assert.deepEqual(run("table.columnNames", { table }), ["score", "label"]);
  assert.deepEqual(run("table.row", { table, index: 1 }), { score: 2, label: "two" });
  assert.deepEqual(run("table.column", { table, name: "label" }), ["eight", "two", "five"]);
  assert.deepEqual(run("table.appendRows", {
    a: table,
    b: { rowCount: 1, columns: [{ name: "score", type: "number", values: [3] }, { name: "label", type: "string", values: ["three"] }] },
  }), {
    rowCount: 4,
    columns: [{ name: "score", type: "number", values: [8, 2, 5, 3] }, { name: "label", type: "string", values: ["eight", "two", "five", "three"] }],
  });
  assert.throws(() => run("table.appendRows", {
    a: table,
    b: { rowCount: 1, columns: [{ name: "label", type: "string", values: ["three"] }, { name: "score", type: "number", values: [3] }] },
  }), /matching column names/);
  assert.deepEqual(run("table.selectColumns", { table, names: ["label"] }), {
    rowCount: 3,
    columns: [{ name: "label", type: "string", values: ["eight", "two", "five"] }],
  });
  assert.deepEqual(run("table.renameColumn", { table, name: "label", newName: "description" }), {
    rowCount: 3,
    columns: [{ name: "score", type: "number", values: [8, 2, 5] }, { name: "description", type: "string", values: ["eight", "two", "five"] }],
  });
  assert.throws(() => run("table.renameColumn", { table, name: "label", newName: "score" }), /already exists/);
  assert.throws(() => run("table.renameColumn", { table, name: "label", newName: "__proto__" }), /unsafe/);
  assert.deepEqual(run("table.slice", { table, start: 1, end: 3 }), {
    rowCount: 2,
    columns: [{ name: "score", type: "number", values: [2, 5] }, { name: "label", type: "string", values: ["two", "five"] }],
  });
  assert.deepEqual(run("table.filterEquals", { table, name: "label", value: "five" }), {
    rowCount: 1,
    columns: [{ name: "score", type: "number", values: [5] }, { name: "label", type: "string", values: ["five"] }],
  });
  assert.throws(() => run("table.filterEquals", { table, name: "score", value: "8" }), /value must be number/);
  assert.deepEqual(run("table.filterRange", { table, name: "score", min: 3, max: 8 }), {
    rowCount: 2,
    columns: [{ name: "score", type: "number", values: [8, 5] }, { name: "label", type: "string", values: ["eight", "five"] }],
  });
  assert.throws(() => run("table.filterRange", { table, name: "label", min: 1, max: 2 }), /requires a number column/);
  assert.throws(() => run("table.filterRange", { table, name: "score", min: 9, max: 2 }), /bounds are invalid/);
  assert.deepEqual(run("table.mapNumber", { table, name: "score", value: 2 }, { operation: "multiply" }), {
    rowCount: 3,
    columns: [{ name: "score", type: "number", values: [16, 4, 10] }, { name: "label", type: "string", values: ["eight", "two", "five"] }],
  });
  assert.throws(() => run("table.mapNumber", { table, name: "label", value: 2 }), /requires a number column/);
  assert.throws(() => run("table.mapNumber", { table, name: "score", value: 0 }, { operation: "divide" }), /divide by zero/);
  assert.throws(() => run("table.mapNumber", { table, name: "score", value: Number.MAX_VALUE }, { operation: "multiply" }), /finite number/);
  assert.deepEqual(run("table.numericStats", { table, name: "score" }), {
    count: 3,
    sum: 15,
    min: 2,
    max: 8,
    mean: 5,
  });
  assert.deepEqual(run("table.numericStats", {
    table: { rowCount: 0, columns: [{ name: "empty", type: "number", values: [] }] },
    name: "empty",
  }), { count: 0, sum: 0, min: null, max: null, mean: null });
  assert.throws(() => run("table.numericStats", { table, name: "label" }), /requires a number column/);
  const duplicates = {
    rowCount: 4,
    columns: [
      { name: "key", type: "number", values: [0, 0, 1, 0] },
      { name: "flag", type: "boolean", values: [false, false, true, true] },
    ],
  } as Value;
  assert.deepEqual(run("table.uniqueRows", { table: duplicates }), {
    rowCount: 3,
    columns: [
      { name: "key", type: "number", values: [0, 1, 0] },
      { name: "flag", type: "boolean", values: [false, true, true] },
    ],
  });
  assert.deepEqual(run("table.sort", { table, name: "score" }), {
    rowCount: 3,
    columns: [{ name: "score", type: "number", values: [2, 5, 8] }, { name: "label", type: "string", values: ["two", "five", "eight"] }],
  });
});

test("CSV parser and table nodes reject malformed or unbounded tables", () => {
  assert.throws(() => run("table.parseCsv", { text: 'a,b\n1,"unterminated' }), /unterminated quoted cell/);
  assert.throws(() => run("table.parseCsv", { text: "a,a\n1,2" }), /must be unique/);
  assert.throws(() => run("table.parseCsv", { text: "a,b\n1" }), /same number of cells/);
  assert.throws(() => run("table.row", { table: { rowCount: 0, columns: [] }, index: 0 }), /out of range/);
});
