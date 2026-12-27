import type { JsonValue, NodeDef, PortDef } from "../types";
import { validateJsonValue } from "../json-value";
import { validateTable, parseCsvTable, tableToCsv, type TableColumn, type TableSpec } from "../table";
import { validateStringList } from "../string-list";

const tableIn = (id: string, label: string): PortDef => ({ id, label, type: "table" });
const textIn = (id: string, label: string): PortDef => ({ id, label, type: "string" });
const numberIn = (id: string, label: string): PortDef => ({ id, label, type: "number" });
const tableOut: PortDef = { id: "out", label: "table", type: "table" };
const numberOut: PortDef = { id: "out", label: "count", type: "number" };
function readText(value: unknown, fallback = ""): string {
  if (value === undefined) return fallback;
  if (typeof value !== "string") throw new Error("Table node expects text input");
  return value;
}
function findColumn(table: TableSpec, name: string): TableColumn {
  const column = table.columns.find((item) => item.name === name);
  if (!column) throw new Error(`Table column not found: ${name}`);
  return column;
}

export const TABLE_NODES: NodeDef[] = [
  {
    type: "table.parseCsv",
    title: "Parse CSV Table",
    cat: "Table",
    origin: "hub",
    inputs: [textIn("text", "CSV text"), textIn("delimiter", "delimiter")],
    outputs: [tableOut],
    params: [],
    run: ({ in: inputs }) => ({ out: parseCsvTable(readText(inputs.text), readText(inputs.delimiter, ",")) }),
  },
  {
    type: "table.toCsv",
    title: "Table to CSV",
    cat: "Table",
    origin: "hub",
    inputs: [tableIn("table", "table"), textIn("delimiter", "delimiter")],
    outputs: [{ id: "out", label: "CSV text", type: "string" }],
    params: [],
    run: ({ in: inputs }) => ({ out: tableToCsv(inputs.table ?? { columns: [], rowCount: 0 }, readText(inputs.delimiter, ",")) }),
  },
  {
    type: "table.rowCount",
    title: "Table Row Count",
    cat: "Table",
    origin: "hub",
    inputs: [tableIn("table", "table")],
    outputs: [numberOut],
    params: [],
    run: ({ in: inputs }) => ({ out: validateTable(inputs.table ?? { columns: [], rowCount: 0 }).rowCount }),
  },
  {
    type: "table.columnCount",
    title: "Table Column Count",
    cat: "Table",
    origin: "hub",
    inputs: [tableIn("table", "table")],
    outputs: [numberOut],
    params: [],
    run: ({ in: inputs }) => ({ out: validateTable(inputs.table ?? { columns: [], rowCount: 0 }).columns.length }),
  },
  {
    type: "table.columnNames",
    title: "Table Column Names",
    cat: "Table",
    origin: "hub",
    inputs: [tableIn("table", "table")],
    outputs: [{ id: "out", label: "names", type: "stringList" }],
    params: [],
    run: ({ in: inputs }) => ({ out: validateStringList(validateTable(inputs.table ?? { columns: [], rowCount: 0 }).columns.map(({ name }) => name)) }),
  },
  {
    type: "table.row",
    title: "Table Row",
    cat: "Table",
    origin: "hub",
    inputs: [tableIn("table", "table"), numberIn("index", "row index")],
    outputs: [{ id: "out", label: "row", type: "json" }],
    params: [],
    run: ({ in: inputs }) => {
      const table = validateTable(inputs.table ?? { columns: [], rowCount: 0 }), index = Number(inputs.index ?? 0);
      if (!Number.isInteger(index) || index < 0 || index >= table.rowCount) throw new Error("Table Row index is out of range");
      const row: Record<string, JsonValue> = {};
      for (const column of table.columns) row[column.name] = column.values[index];
      return { out: validateJsonValue(row) };
    },
  },
  {
    type: "table.column",
    title: "Table Column",
    cat: "Table",
    origin: "hub",
    inputs: [tableIn("table", "table"), textIn("name", "column name")],
    outputs: [{ id: "out", label: "values", type: "json" }],
    params: [],
    run: ({ in: inputs }) => ({ out: validateJsonValue(findColumn(validateTable(inputs.table ?? { columns: [], rowCount: 0 }), readText(inputs.name)).values) }),
  },
  {
    type: "table.appendRows",
    title: "Append Table Rows",
    cat: "Table",
    origin: "hub",
    inputs: [tableIn("a", "table A"), tableIn("b", "table B")],
    outputs: [tableOut],
    params: [],
    run: ({ in: inputs }) => {
      const a = validateTable(inputs.a ?? { columns: [], rowCount: 0 });
      const b = validateTable(inputs.b ?? { columns: [], rowCount: 0 });
      if (a.columns.length !== b.columns.length || a.columns.some((column, index) => column.name !== b.columns[index]?.name || column.type !== b.columns[index]?.type)) {
        throw new Error("Append Table Rows requires matching column names, order, and types");
      }
      return { out: validateTable({
        rowCount: a.rowCount + b.rowCount,
        columns: a.columns.map((column, index) => ({ ...column, values: [...column.values, ...b.columns[index].values] })),
      }) };
    },
  },
  {
    type: "table.selectColumns",
    title: "Select Table Columns",
    cat: "Table",
    origin: "hub",
    inputs: [tableIn("table", "table"), { id: "names", label: "column names", type: "stringList" }],
    outputs: [tableOut],
    params: [],
    run: ({ in: inputs }) => {
      const table = validateTable(inputs.table ?? { columns: [], rowCount: 0 });
      const names = validateStringList(inputs.names ?? []);
      const columns = names.map((name) => findColumn(table, name));
      if (new Set(columns.map(({ name }) => name)).size !== columns.length) throw new Error("Select Table Columns names must be unique");
      return { out: validateTable({ columns, rowCount: table.rowCount }) };
    },
  },
  {
    type: "table.renameColumn",
    title: "Rename Table Column",
    cat: "Table",
    origin: "hub",
    inputs: [tableIn("table", "table"), textIn("name", "current name"), textIn("newName", "new name")],
    outputs: [tableOut],
    params: [],
    run: ({ in: inputs }) => {
      const table = validateTable(inputs.table ?? { columns: [], rowCount: 0 });
      const currentName = readText(inputs.name);
      const newName = readText(inputs.newName);
      findColumn(table, currentName);
      if (table.columns.some((column) => column.name === newName && column.name !== currentName)) {
        throw new Error(`Rename Table Column name already exists: ${newName}`);
      }
      return { out: validateTable({
        rowCount: table.rowCount,
        columns: table.columns.map((column) => column.name === currentName ? { ...column, name: newName } : column),
      }) };
    },
  },
  {
    type: "table.slice",
    title: "Slice Table Rows",
    cat: "Table",
    origin: "hub",
    inputs: [tableIn("table", "table"), numberIn("start", "start"), numberIn("end", "end")],
    outputs: [tableOut],
    params: [],
    run: ({ in: inputs }) => {
      const table = validateTable(inputs.table ?? { columns: [], rowCount: 0 }), start = Number(inputs.start ?? 0), end = Number(inputs.end ?? table.rowCount);
      if (!Number.isInteger(start) || !Number.isInteger(end)) throw new Error("Slice Table Rows bounds must be integers");
      const rowIndexes = Array.from({ length: table.rowCount }, (_, index) => index).slice(start, end);
      return { out: validateTable({ rowCount: rowIndexes.length, columns: table.columns.map((column) => ({ ...column, values: rowIndexes.map((index) => column.values[index]) })) }) };
    },
  },
  {
    type: "table.filterEquals",
    title: "Filter Table Rows",
    cat: "Table",
    origin: "hub",
    inputs: [tableIn("table", "table"), textIn("name", "column name"), { id: "value", label: "equals", type: "json" }],
    outputs: [tableOut],
    params: [],
    run: ({ in: inputs }) => {
      const table = validateTable(inputs.table ?? { columns: [], rowCount: 0 });
      const column = findColumn(table, readText(inputs.name));
      const target = inputs.value;
      if (typeof target !== column.type) throw new Error(`Filter Table Rows value must be ${column.type}`);
      const indexes = column.values.flatMap((value, index) => value === target ? [index] : []);
      return { out: validateTable({ rowCount: indexes.length, columns: table.columns.map((item) => ({ ...item, values: indexes.map((index) => item.values[index]) })) }) };
    },
  },
  {
    type: "table.filterRange",
    title: "Filter Table Numeric Range",
    cat: "Table",
    origin: "hub",
    inputs: [tableIn("table", "table"), textIn("name", "column name"), numberIn("min", "minimum"), numberIn("max", "maximum")],
    outputs: [tableOut],
    params: [],
    run: ({ in: inputs }) => {
      const table = validateTable(inputs.table ?? { columns: [], rowCount: 0 });
      const column = findColumn(table, readText(inputs.name));
      if (column.type !== "number") throw new Error("Filter Table Numeric Range requires a number column");
      const min = Number(inputs.min ?? Number.NEGATIVE_INFINITY), max = Number(inputs.max ?? Number.POSITIVE_INFINITY);
      if ((inputs.min !== undefined && !Number.isFinite(min)) || (inputs.max !== undefined && !Number.isFinite(max)) || min > max) throw new Error("Filter Table Numeric Range bounds are invalid");
      const numericValues = column.values as number[];
      const indexes = numericValues.flatMap((value, index) => value >= min && value <= max ? [index] : []);
      return { out: validateTable({ rowCount: indexes.length, columns: table.columns.map((item) => ({ ...item, values: indexes.map((index) => item.values[index]) })) }) };
    },
  },
  {
    type: "table.mapNumber",
    title: "Transform Numeric Column",
    cat: "Table",
    origin: "hub",
    inputs: [tableIn("table", "table"), textIn("name", "column name"), numberIn("value", "operand")],
    outputs: [tableOut],
    params: [{ id: "operation", label: "operation", kind: "enum", options: ["add", "subtract", "multiply", "divide"], def: "add" }],
    run: ({ p, in: inputs }) => {
      const table = validateTable(inputs.table ?? { columns: [], rowCount: 0 });
      const name = readText(inputs.name);
      const column = findColumn(table, name);
      if (column.type !== "number") throw new Error("Transform Numeric Column requires a number column");
      const operand = Number(inputs.value ?? 0);
      if (!Number.isFinite(operand)) throw new Error("Transform Numeric Column operand must be finite");
      const operation = p.operation;
      if (operation === "divide" && operand === 0) throw new Error("Transform Numeric Column cannot divide by zero");
      const values = (column.values as number[]).map((value) => {
        switch (operation) {
          case "add": return value + operand;
          case "subtract": return value - operand;
          case "multiply": return value * operand;
          case "divide": return value / operand;
          default: throw new Error("Transform Numeric Column operation is invalid");
        }
      });
      return { out: validateTable({ rowCount: table.rowCount, columns: table.columns.map((item) => item.name === name ? { ...item, values } : item) }) };
    },
  },
  {
    type: "table.numericStats",
    title: "Numeric Column Statistics",
    cat: "Table",
    origin: "hub",
    inputs: [tableIn("table", "table"), textIn("name", "column name")],
    outputs: [{ id: "out", label: "statistics", type: "json" }],
    params: [],
    run: ({ in: inputs }) => {
      const table = validateTable(inputs.table ?? { columns: [], rowCount: 0 });
      const column = findColumn(table, readText(inputs.name));
      if (column.type !== "number") throw new Error("Numeric Column Statistics requires a number column");
      const values = column.values as number[];
      const count = values.length;
      const sum = values.reduce((total, value) => total + value, 0);
      const result: JsonValue = {
        count,
        sum,
        min: count ? Math.min(...values) : null,
        max: count ? Math.max(...values) : null,
        mean: count ? sum / count : null,
      };
      return { out: validateJsonValue(result) };
    },
  },
  {
    type: "table.uniqueRows",
    title: "Unique Table Rows",
    cat: "Table",
    origin: "hub",
    inputs: [tableIn("table", "table")],
    outputs: [tableOut],
    params: [],
    run: ({ in: inputs }) => {
      const table = validateTable(inputs.table ?? { columns: [], rowCount: 0 });
      const seen = new Set<string>();
      const indexes: number[] = [];
      for (let row = 0; row < table.rowCount; row++) {
        const key = JSON.stringify(table.columns.map((column) => column.values[row]));
        if (!seen.has(key)) {
          seen.add(key);
          indexes.push(row);
        }
      }
      return { out: validateTable({
        rowCount: indexes.length,
        columns: table.columns.map((column) => ({ ...column, values: indexes.map((index) => column.values[index]) })),
      }) };
    },
  },
  {
    type: "table.sort",
    title: "Sort Table Rows",
    cat: "Table",
    origin: "hub",
    inputs: [tableIn("table", "table"), textIn("name", "sort column")],
    outputs: [tableOut],
    params: [{ id: "order", label: "order", kind: "enum", options: ["ascending", "descending"], def: "ascending" }],
    run: ({ p, in: inputs }) => {
      const table = validateTable(inputs.table ?? { columns: [], rowCount: 0 }), column = findColumn(table, readText(inputs.name));
      const sign = p.order === "descending" ? -1 : 1;
      const indexes = Array.from({ length: table.rowCount }, (_, index) => index).sort((a, b) => {
        const av = column.values[a], bv = column.values[b];
        const compare = typeof av === "number" && typeof bv === "number" ? av - bv : av === bv ? 0 : av < bv ? -1 : 1;
        return sign * compare || a - b;
      });
      return { out: validateTable({ rowCount: table.rowCount, columns: table.columns.map((item) => ({ ...item, values: indexes.map((index) => item.values[index]) })) }) };
    },
  },
];
