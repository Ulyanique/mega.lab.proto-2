export type TableCell = string | number | boolean;
export type TableColumnType = "string" | "number" | "boolean";
export interface TableColumn {
  name: string;
  type: TableColumnType;
  values: TableCell[];
}
export interface TableSpec {
  columns: TableColumn[];
  rowCount: number;
}

export const MAX_TABLE_COLUMNS = 128;
export const MAX_TABLE_ROWS = 10_000;
export const MAX_TABLE_BYTES = 1024 * 1024;
const encoder = new TextEncoder();
function recordField(record: Record<string, unknown>, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(record, key);
  if (!descriptor || !("value" in descriptor)) throw new Error(`table/1 field ${key} must be a data property`);
  return descriptor.value;
}
function denseArray(value: unknown, name: string, maxItems: number): unknown[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length > maxItems || Object.keys(value).length !== value.length) {
    throw new Error(`${name} must be a dense array with at most ${maxItems} items`);
  }
  const result: unknown[] = [];
  for (let index = 0; index < value.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor || !("value" in descriptor)) throw new Error(`${name}[${index}] must be a data property`);
    result.push(descriptor.value);
  }
  return result;
}

/** Validate/copy rectangular typed columns with practical bounds for graph values. */
export function validateTable(value: unknown): TableSpec {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("table/1 must be an object");
  const raw = value as Record<string, unknown>;
  if (!Number.isInteger(raw.rowCount) || Number(raw.rowCount) < 0 || Number(raw.rowCount) > MAX_TABLE_ROWS) throw new Error(`table/1 rowCount must be from 0 to ${MAX_TABLE_ROWS}`);
  if (!Array.isArray(raw.columns) || raw.columns.length > MAX_TABLE_COLUMNS) throw new Error(`table/1 supports at most ${MAX_TABLE_COLUMNS} columns`);
  const rowCount = Number(raw.rowCount);
  const names = new Set<string>();
  let bytes = 0;
  const columns = raw.columns.map((column, index): TableColumn => {
    if (!column || typeof column !== "object" || Array.isArray(column)) throw new Error(`table/1 column ${index} must be an object`);
    const item = column as Record<string, unknown>;
    if (typeof item.name !== "string" || !item.name.trim() || item.name.length > 128) throw new Error(`table/1 column ${index} has an invalid name`);
    if (["__proto__", "constructor", "prototype"].includes(item.name)) throw new Error(`table/1 column name is unsafe: ${item.name}`);
    if (names.has(item.name)) throw new Error(`table/1 column names must be unique: ${item.name}`);
    names.add(item.name);
    if (item.type !== "string" && item.type !== "number" && item.type !== "boolean") throw new Error(`table/1 column ${item.name} has an unsupported type`);
    if (!Array.isArray(item.values) || item.values.length !== rowCount) throw new Error(`table/1 column ${item.name} must have ${rowCount} rows`);
    const values = item.values.map((cell, row) => {
      if (item.type === "string") {
        if (typeof cell !== "string") throw new Error(`table/1 ${item.name}[${row}] must be a string`);
        bytes += encoder.encode(cell).byteLength;
        return cell;
      }
      if (item.type === "number") {
        if (typeof cell !== "number" || !Number.isFinite(cell)) throw new Error(`table/1 ${item.name}[${row}] must be a finite number`);
        bytes += 8;
        return cell;
      }
      if (typeof cell !== "boolean") throw new Error(`table/1 ${item.name}[${row}] must be a boolean`);
      bytes++;
      return cell;
    });
    bytes += encoder.encode(item.name).byteLength;
    return { name: item.name, type: item.type, values };
  });
  if (bytes > MAX_TABLE_BYTES) throw new Error(`table/1 exceeds ${MAX_TABLE_BYTES} data bytes`);
  return { columns, rowCount };
}

function parseCsvRows(text: string, delimiter: string): string[][] {
  if (delimiter.length !== 1 || delimiter === "\r" || delimiter === "\n" || delimiter === '"') throw new Error("CSV delimiter must be one non-quote character");
  if (encoder.encode(text).byteLength > MAX_TABLE_BYTES) throw new Error(`CSV input exceeds ${MAX_TABLE_BYTES} bytes`);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;
  const pushField = () => {
    if (encoder.encode(field).byteLength > 64 * 1024) throw new Error("CSV cell exceeds 64 KiB");
    row.push(field);
    if (row.length > MAX_TABLE_COLUMNS) throw new Error(`CSV exceeds ${MAX_TABLE_COLUMNS} columns`);
    field = "";
    closedQuote = false;
  };
  const pushRow = () => {
    pushField();
    rows.push(row);
    if (rows.length > MAX_TABLE_ROWS + 1) throw new Error(`CSV exceeds ${MAX_TABLE_ROWS} data rows`);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
        closedQuote = true;
      } else field += char;
      continue;
    }
    if (closedQuote && char !== delimiter && char !== "\r" && char !== "\n") throw new Error("CSV has characters after a closing quote");
    if (char === '"') {
      if (field) throw new Error("CSV quote must begin at the start of a cell");
      quoted = true;
    } else if (char === delimiter) pushField();
    else if (char === "\r" || char === "\n") {
      pushRow();
      if (char === "\r" && text[i + 1] === "\n") i++;
    } else field += char;
  }
  if (quoted) throw new Error("CSV has an unterminated quoted cell");
  if (field || row.length || (text.length > 0 && !text.endsWith("\n") && !text.endsWith("\r"))) pushRow();
  return rows;
}

function inferColumn(name: string, cells: string[]): TableColumn {
  if (cells.length && cells.every((cell) => cell.trim() !== "" && Number.isFinite(Number(cell)))) {
    return { name, type: "number", values: cells.map(Number) };
  }
  if (cells.length && cells.every((cell) => /^(true|false)$/i.test(cell.trim()))) {
    return { name, type: "boolean", values: cells.map((cell) => cell.trim().toLowerCase() === "true") };
  }
  return { name, type: "string", values: cells };
}

/** Parse RFC 4180-style CSV with a single-character delimiter and strict rectangular rows. */
export function parseCsvTable(text: string, delimiter = ","): TableSpec {
  const rows = parseCsvRows(text, delimiter);
  if (!rows.length) return { columns: [], rowCount: 0 };
  const headers = rows[0].map((name) => name.trim());
  if (!headers.length || headers.some((name) => !name)) throw new Error("CSV header names must not be empty");
  if (new Set(headers).size !== headers.length) throw new Error("CSV header names must be unique");
  const dataRows = rows.slice(1);
  if (dataRows.some((cells) => cells.length !== headers.length)) throw new Error("CSV rows must have the same number of cells as the header");
  return validateTable({
    rowCount: dataRows.length,
    columns: headers.map((name, index) => inferColumn(name, dataRows.map((cells) => cells[index]))),
  });
}

function csvCell(value: TableCell, delimiter: string): string {
  const text = String(value);
  return text.includes(delimiter) || /["\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function tableToCsv(value: unknown, delimiter = ","): string {
  const table = validateTable(value);
  if (delimiter.length !== 1 || delimiter === "\r" || delimiter === "\n" || delimiter === '"') throw new Error("CSV delimiter must be one non-quote character");
  const rows = [table.columns.map((column) => csvCell(column.name, delimiter)).join(delimiter)];
  for (let row = 0; row < table.rowCount; row++) rows.push(table.columns.map((column) => csvCell(column.values[row], delimiter)).join(delimiter));
  const result = rows.join("\r\n");
  if (encoder.encode(result).byteLength > MAX_TABLE_BYTES) throw new Error(`CSV output exceeds ${MAX_TABLE_BYTES} bytes`);
  return result;
}
