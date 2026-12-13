import type { NodeDef, ParamDef, PortDef, Vector3Value } from "../types";

const boolInput = (id: string, label: string): PortDef => ({ id, label, type: "boolean" });
const stringInput = (id: string, label: string): PortDef => ({ id, label, type: "string" });
const numberInput = (id: string, label: string): PortDef => ({ id, label, type: "number" });
const boolOutput: PortDef = { id: "out", label: "value", type: "boolean" };
const stringOutput: PortDef = { id: "out", label: "text", type: "string" };
const param = (id: string, label: string, kind: ParamDef["kind"], def: ParamDef["def"]): ParamDef => ({ id, label, kind, def });
const boolValue = (value: unknown): boolean => {
  if (typeof value !== "boolean") throw new Error("Boolean input is not a boolean value");
  return value;
};
const stringValue = (value: unknown): string => {
  if (typeof value !== "string") throw new Error("String input is not a string value");
  return value;
};

export const DATA_NODES: NodeDef[] = [
  {
    type: "boolean.constant",
    title: "Boolean",
    cat: "Data",
    origin: "hub",
    inputs: [],
    outputs: [boolOutput],
    params: [param("value", "value", "bool", false)],
    run: ({ p }) => ({ out: Boolean(p.value) }),
  },
  {
    type: "boolean.not",
    title: "NOT",
    cat: "Data",
    origin: "hub",
    inputs: [boolInput("value", "value")],
    outputs: [boolOutput],
    params: [],
    run: ({ in: inputs }) => ({ out: !boolValue(inputs.value ?? false) }),
  },
  {
    type: "boolean.logic",
    title: "Boolean Logic",
    cat: "Data",
    origin: "hub",
    inputs: [boolInput("a", "A"), boolInput("b", "B")],
    outputs: [boolOutput],
    params: [{ id: "operation", label: "operation", kind: "enum", options: ["and", "or", "xor", "nand", "nor"], def: "and" }],
    run: ({ p, in: inputs }) => {
      const a = boolValue(inputs.a ?? false), b = boolValue(inputs.b ?? false);
      const operation = String(p.operation);
      const result = operation === "and" ? a && b
        : operation === "or" ? a || b
        : operation === "xor" ? a !== b
        : operation === "nand" ? !(a && b)
        : operation === "nor" ? !(a || b)
        : undefined;
      if (result === undefined) throw new Error(`Boolean Logic does not support ${operation}`);
      return { out: result };
    },
  },
  {
    type: "boolean.select",
    title: "Select Boolean",
    cat: "Data",
    origin: "hub",
    inputs: [boolInput("condition", "condition"), boolInput("true", "if true"), boolInput("false", "if false")],
    outputs: [boolOutput],
    params: [],
    run: ({ in: inputs }) => ({ out: boolValue(inputs.condition ?? false) ? boolValue(inputs.true ?? true) : boolValue(inputs.false ?? false) }),
  },
  {
    type: "string.constant",
    title: "Text",
    cat: "Data",
    origin: "hub",
    inputs: [],
    outputs: [stringOutput],
    params: [param("value", "value", "text", "")],
    run: ({ p }) => ({ out: String(p.value) }),
  },
  {
    type: "string.concat",
    title: "Join Text",
    cat: "Data",
    origin: "hub",
    inputs: [stringInput("a", "A"), stringInput("b", "B")],
    outputs: [stringOutput],
    params: [param("separator", "separator", "text", "")],
    run: ({ p, in: inputs }) => ({ out: `${stringValue(inputs.a ?? "")}${String(p.separator)}${stringValue(inputs.b ?? "")}` }),
  },
  {
    type: "string.length",
    title: "Text Length",
    cat: "Data",
    origin: "hub",
    inputs: [stringInput("text", "text")],
    outputs: [{ id: "out", label: "length", type: "number" }],
    params: [],
    run: ({ in: inputs }) => ({ out: Array.from(stringValue(inputs.text ?? "")).length }),
  },
  {
    type: "string.contains",
    title: "Text Contains",
    cat: "Data",
    origin: "hub",
    inputs: [stringInput("text", "text"), stringInput("search", "search")],
    outputs: [boolOutput],
    params: [],
    run: ({ in: inputs }) => ({ out: stringValue(inputs.text ?? "").includes(stringValue(inputs.search ?? "")) }),
  },
  {
    type: "string.replace",
    title: "Replace Text",
    cat: "Data",
    origin: "hub",
    inputs: [stringInput("text", "text"), stringInput("search", "find"), stringInput("replacement", "replace with")],
    outputs: [stringOutput],
    params: [],
    run: ({ in: inputs }) => {
      const text = stringValue(inputs.text ?? ""), search = stringValue(inputs.search ?? "");
      if (!search) throw new Error("Replace Text search term must not be empty");
      return { out: text.split(search).join(stringValue(inputs.replacement ?? "")) };
    },
  },
  {
    type: "string.slice",
    title: "Slice Text",
    cat: "Data",
    origin: "hub",
    inputs: [stringInput("text", "text"), numberInput("start", "start"), numberInput("end", "end")],
    outputs: [stringOutput],
    params: [],
    run: ({ in: inputs }) => {
      const text = stringValue(inputs.text ?? ""), chars = Array.from(text);
      const start = Math.trunc(Number(inputs.start ?? 0)), end = Math.trunc(Number(inputs.end ?? chars.length));
      return { out: chars.slice(start, end).join("") };
    },
  },
  {
    type: "string.select",
    title: "Select Text",
    cat: "Data",
    origin: "hub",
    inputs: [boolInput("condition", "condition"), stringInput("true", "if true"), stringInput("false", "if false")],
    outputs: [stringOutput],
    params: [],
    run: ({ in: inputs }) => ({ out: boolValue(inputs.condition ?? false) ? stringValue(inputs.true ?? "") : stringValue(inputs.false ?? "") }),
  },
  {
    type: "vector3.select",
    title: "Select Vector3",
    cat: "Data",
    origin: "hub",
    inputs: [boolInput("condition", "condition"), { id: "true", label: "if true", type: "vector3" }, { id: "false", label: "if false", type: "vector3" }],
    outputs: [{ id: "out", label: "vector", type: "vector3" }],
    params: [],
    run: ({ in: inputs }) => {
      const vector = (value: unknown): Vector3Value => {
        if (!Array.isArray(value) || value.length !== 3 || !value.every((component) => typeof component === "number" && Number.isFinite(component))) throw new Error("Select Vector3 requires three finite components");
        return value as Vector3Value;
      };
      return { out: vector(boolValue(inputs.condition ?? false) ? inputs.true : inputs.false) };
    },
  },
];
