import type { NodeDef, NumberListValue, PortDef } from "../types";

const listInput = (id: string, label: string): PortDef => ({ id, label, type: "numberList" });
const numberInput = (id: string, label: string): PortDef => ({ id, label, type: "number" });
const listOutput: PortDef = { id: "out", label: "numbers", type: "numberList" };
const numberOutput: PortDef = { id: "out", label: "value", type: "number" };
const MAX_LIST_ITEMS = 2048;
function readList(value: unknown): NumberListValue {
  if (!Array.isArray(value) || value.length > MAX_LIST_ITEMS || !value.every((item) => typeof item === "number" && Number.isFinite(item))) {
    throw new Error(`number list must contain at most ${MAX_LIST_ITEMS} finite numbers`);
  }
  return value as NumberListValue;
}
function checkListSize(length: number): void {
  if (length > MAX_LIST_ITEMS) throw new Error(`number list exceeds ${MAX_LIST_ITEMS} items`);
}

export const LIST_NODES: NodeDef[] = [
  {
    type: "list.range",
    title: "Number Range",
    cat: "List",
    origin: "hub",
    inputs: [numberInput("start", "start"), numberInput("step", "step"), numberInput("count", "count")],
    outputs: [listOutput],
    params: [],
    run: ({ in: inputs }) => {
      const start = Number(inputs.start ?? 0), step = Number(inputs.step ?? 1), count = Number(inputs.count ?? 0);
      if (!Number.isInteger(count) || count < 0 || count > MAX_LIST_ITEMS) throw new Error(`Number Range count must be an integer from 0 to ${MAX_LIST_ITEMS}`);
      if (!Number.isFinite(start) || !Number.isFinite(step)) throw new Error("Number Range start and step must be finite");
      return { out: Array.from({ length: count }, (_, index) => start + index * step) };
    },
  },
  {
    type: "list.parse",
    title: "Parse Number List",
    cat: "List",
    origin: "hub",
    inputs: [{ id: "text", label: "comma-separated text", type: "string" }],
    outputs: [listOutput],
    params: [],
    run: ({ in: inputs }) => {
      const text = inputs.text ?? "";
      if (typeof text !== "string") throw new Error("Parse Number List requires text input");
      if (text.trim() === "") return { out: [] };
      const parts = text.split(",").map((part) => part.trim());
      if (parts.length > MAX_LIST_ITEMS || parts.some((part) => part === "")) throw new Error("Parse Number List has empty values or exceeds the list limit");
      const values = parts.map(Number);
      if (!values.every(Number.isFinite)) throw new Error("Parse Number List contains a non-finite number");
      return { out: values };
    },
  },
  {
    type: "list.length",
    title: "List Length",
    cat: "List",
    origin: "hub",
    inputs: [listInput("list", "list")],
    outputs: [numberOutput],
    params: [],
    run: ({ in: inputs }) => ({ out: readList(inputs.list ?? []).length }),
  },
  {
    type: "list.get",
    title: "List Item",
    cat: "List",
    origin: "hub",
    inputs: [listInput("list", "list"), numberInput("index", "index")],
    outputs: [numberOutput],
    params: [],
    run: ({ in: inputs }) => {
      const list = readList(inputs.list ?? []), index = Number(inputs.index ?? 0);
      if (!Number.isInteger(index) || index < 0 || index >= list.length) throw new Error("List Item index is out of range");
      return { out: list[index] };
    },
  },
  {
    type: "list.append",
    title: "Append Number",
    cat: "List",
    origin: "hub",
    inputs: [listInput("list", "list"), numberInput("value", "value")],
    outputs: [listOutput],
    params: [],
    run: ({ in: inputs }) => {
      const list = readList(inputs.list ?? []), value = Number(inputs.value ?? 0);
      if (!Number.isFinite(value)) throw new Error("Append Number needs a finite value");
      checkListSize(list.length + 1);
      return { out: [...list, value] };
    },
  },
  {
    type: "list.concat",
    title: "Concatenate Lists",
    cat: "List",
    origin: "hub",
    inputs: [listInput("a", "A"), listInput("b", "B")],
    outputs: [listOutput],
    params: [],
    run: ({ in: inputs }) => {
      const a = readList(inputs.a ?? []), b = readList(inputs.b ?? []);
      checkListSize(a.length + b.length);
      return { out: [...a, ...b] };
    },
  },
  {
    type: "list.slice",
    title: "Slice List",
    cat: "List",
    origin: "hub",
    inputs: [listInput("list", "list"), numberInput("start", "start"), numberInput("end", "end")],
    outputs: [listOutput],
    params: [],
    run: ({ in: inputs }) => {
      const list = readList(inputs.list ?? []), start = Number(inputs.start ?? 0), end = Number(inputs.end ?? list.length);
      if (!Number.isInteger(start) || !Number.isInteger(end)) throw new Error("Slice List bounds must be integers");
      return { out: list.slice(start, end) };
    },
  },
  {
    type: "list.sort",
    title: "Sort Numbers",
    cat: "List",
    origin: "hub",
    inputs: [listInput("list", "list")],
    outputs: [listOutput],
    params: [{ id: "order", label: "order", kind: "enum", options: ["ascending", "descending"], def: "ascending" }],
    run: ({ p, in: inputs }) => {
      const sign = p.order === "descending" ? -1 : 1;
      return { out: readList(inputs.list ?? []).slice().sort((a, b) => sign * (a - b)) };
    },
  },
  {
    type: "list.unique",
    title: "Unique Numbers",
    cat: "List",
    origin: "hub",
    inputs: [listInput("list", "list")],
    outputs: [listOutput],
    params: [],
    run: ({ in: inputs }) => ({ out: [...new Set(readList(inputs.list ?? []))] }),
  },
  {
    type: "list.sum",
    title: "Sum List",
    cat: "List",
    origin: "hub",
    inputs: [listInput("list", "list")],
    outputs: [numberOutput],
    params: [],
    run: ({ in: inputs }) => ({ out: readList(inputs.list ?? []).reduce((sum, item) => sum + item, 0) }),
  },
  {
    type: "list.average",
    title: "Average List",
    cat: "List",
    origin: "hub",
    inputs: [listInput("list", "list")],
    outputs: [numberOutput],
    params: [],
    run: ({ in: inputs }) => {
      const list = readList(inputs.list ?? []);
      if (!list.length) throw new Error("Average List cannot average an empty list");
      return { out: list.reduce((sum, item) => sum + item, 0) / list.length };
    },
  },
];
