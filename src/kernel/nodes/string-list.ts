import type { NodeDef, PortDef } from "../types";
import { MAX_STRING_LIST_BYTES, validateStringList } from "../string-list";

const stringsIn = (id: string, label: string): PortDef => ({ id, label, type: "stringList" });
const stringIn = (id: string, label: string): PortDef => ({ id, label, type: "string" });
const numberIn = (id: string, label: string): PortDef => ({ id, label, type: "number" });
const stringsOut: PortDef = { id: "out", label: "strings", type: "stringList" };
const numberOut: PortDef = { id: "out", label: "value", type: "number" };
const booleanOut: PortDef = { id: "out", label: "matches", type: "boolean" };
function readText(value: unknown, fallback = ""): string {
  if (value === undefined) return fallback;
  if (typeof value !== "string") throw new Error("Text list node requires string inputs");
  return value;
}
function boundedText(value: string): string {
  if (new TextEncoder().encode(value).byteLength > MAX_STRING_LIST_BYTES) throw new Error(`string-list text exceeds ${MAX_STRING_LIST_BYTES} UTF-8 bytes`);
  return value;
}

export const STRING_LIST_NODES: NodeDef[] = [
  {
    type: "stringList.split",
    title: "Split Text List",
    cat: "List",
    origin: "hub",
    inputs: [stringIn("text", "text"), stringIn("delimiter", "delimiter")],
    outputs: [stringsOut],
    params: [],
    run: ({ in: inputs }) => {
      const text = boundedText(readText(inputs.text)), delimiter = readText(inputs.delimiter, ",");
      if (!delimiter) throw new Error("Split Text List delimiter must not be empty");
      return { out: validateStringList(text === "" ? [] : text.split(delimiter)) };
    },
  },
  {
    type: "stringList.join",
    title: "Join Text List",
    cat: "List",
    origin: "hub",
    inputs: [stringsIn("list", "list"), stringIn("delimiter", "delimiter")],
    outputs: [{ id: "out", label: "text", type: "string" }],
    params: [],
    run: ({ in: inputs }) => ({ out: boundedText(validateStringList(inputs.list ?? []).join(readText(inputs.delimiter, ","))) }),
  },
  {
    type: "stringList.length",
    title: "Text List Length",
    cat: "List",
    origin: "hub",
    inputs: [stringsIn("list", "list")],
    outputs: [numberOut],
    params: [],
    run: ({ in: inputs }) => ({ out: validateStringList(inputs.list ?? []).length }),
  },
  {
    type: "stringList.get",
    title: "Text List Item",
    cat: "List",
    origin: "hub",
    inputs: [stringsIn("list", "list"), numberIn("index", "index")],
    outputs: [{ id: "out", label: "text", type: "string" }],
    params: [],
    run: ({ in: inputs }) => {
      const list = validateStringList(inputs.list ?? []), index = Number(inputs.index ?? 0);
      if (!Number.isInteger(index) || index < 0 || index >= list.length) throw new Error("Text List Item index is out of range");
      return { out: list[index] };
    },
  },
  {
    type: "stringList.append",
    title: "Append Text",
    cat: "List",
    origin: "hub",
    inputs: [stringsIn("list", "list"), stringIn("value", "text")],
    outputs: [stringsOut],
    params: [],
    run: ({ in: inputs }) => ({ out: validateStringList([...validateStringList(inputs.list ?? []), readText(inputs.value)]) }),
  },
  {
    type: "stringList.concat",
    title: "Concatenate Text Lists",
    cat: "List",
    origin: "hub",
    inputs: [stringsIn("a", "A"), stringsIn("b", "B")],
    outputs: [stringsOut],
    params: [],
    run: ({ in: inputs }) => ({ out: validateStringList([...validateStringList(inputs.a ?? []), ...validateStringList(inputs.b ?? [])]) }),
  },
  {
    type: "stringList.slice",
    title: "Slice Text List",
    cat: "List",
    origin: "hub",
    inputs: [stringsIn("list", "list"), numberIn("start", "start"), numberIn("end", "end")],
    outputs: [stringsOut],
    params: [],
    run: ({ in: inputs }) => {
      const list = validateStringList(inputs.list ?? []), start = Number(inputs.start ?? 0), end = Number(inputs.end ?? list.length);
      if (!Number.isInteger(start) || !Number.isInteger(end)) throw new Error("Slice Text List bounds must be integers");
      return { out: validateStringList(list.slice(start, end)) };
    },
  },
  {
    type: "stringList.unique",
    title: "Unique Text",
    cat: "List",
    origin: "hub",
    inputs: [stringsIn("list", "list")],
    outputs: [stringsOut],
    params: [],
    run: ({ in: inputs }) => ({ out: validateStringList([...new Set(validateStringList(inputs.list ?? []))]) }),
  },
  {
    type: "stringList.sort",
    title: "Sort Text List",
    cat: "List",
    origin: "hub",
    inputs: [stringsIn("list", "list")],
    outputs: [stringsOut],
    params: [{ id: "order", label: "order", kind: "enum", options: ["ascending", "descending"], def: "ascending" }],
    run: ({ p, in: inputs }) => {
      const sign = p.order === "descending" ? -1 : 1;
      return { out: validateStringList(validateStringList(inputs.list ?? []).slice().sort((a, b) => sign * (a < b ? -1 : a > b ? 1 : 0))) };
    },
  },
  {
    type: "stringList.contains",
    title: "Text List Contains",
    cat: "List",
    origin: "hub",
    inputs: [stringsIn("list", "list"), stringIn("value", "text")],
    outputs: [booleanOut],
    params: [],
    run: ({ in: inputs }) => ({ out: validateStringList(inputs.list ?? []).includes(readText(inputs.value)) }),
  },
];
