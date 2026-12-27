import type { JsonValue, NodeDef, PortDef } from "../types";
import { validateJsonValue } from "../json-value";

const jsonInput = (id: string, label: string): PortDef => ({ id, label, type: "json" });
const stringInput = (id: string, label: string): PortDef => ({ id, label, type: "string" });
const jsonOutput: PortDef = { id: "out", label: "value", type: "json" };
const stringOutput: PortDef = { id: "out", label: "text", type: "string" };
function objectValue(value: unknown): Record<string, JsonValue> {
  const checked = validateJsonValue(value);
  if (!checked || typeof checked !== "object" || Array.isArray(checked)) throw new Error("JSON node requires an object value");
  return checked;
}
function parseText(value: unknown): JsonValue {
  if (typeof value !== "string") throw new Error("JSON Parse requires text input");
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch (error) {
    throw new Error(`JSON Parse failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  return validateJsonValue(parsed);
}

export const JSON_NODES: NodeDef[] = [
  {
    type: "json.constant",
    title: "JSON Value",
    cat: "JSON",
    origin: "hub",
    inputs: [],
    outputs: [jsonOutput],
    params: [{ id: "value", label: "JSON text", kind: "text", def: "{}" }],
    run: ({ p }) => ({ out: parseText(p.value) }),
  },
  {
    type: "json.parse",
    title: "Parse JSON",
    cat: "JSON",
    origin: "hub",
    inputs: [stringInput("text", "JSON text")],
    outputs: [jsonOutput],
    params: [],
    run: ({ in: inputs }) => ({ out: parseText(inputs.text ?? "") }),
  },
  {
    type: "json.stringify",
    title: "Stringify JSON",
    cat: "JSON",
    origin: "hub",
    inputs: [jsonInput("value", "value")],
    outputs: [stringOutput],
    params: [],
    run: ({ in: inputs }) => ({ out: JSON.stringify(validateJsonValue(inputs.value ?? null)) }),
  },
  {
    type: "json.object",
    title: "Make JSON Object",
    cat: "JSON",
    origin: "hub",
    inputs: [stringInput("keyA", "key A"), jsonInput("valueA", "value A"), stringInput("keyB", "key B"), jsonInput("valueB", "value B")],
    outputs: [jsonOutput],
    params: [],
    run: ({ in: inputs }) => {
      const keyA = String(inputs.keyA ?? "a"), keyB = String(inputs.keyB ?? "b");
      const result: Record<string, JsonValue> = {};
      if (keyA) result[keyA] = validateJsonValue(inputs.valueA ?? null);
      if (keyB) result[keyB] = validateJsonValue(inputs.valueB ?? null);
      return { out: validateJsonValue(result) };
    },
  },
  {
    type: "json.get",
    title: "Get JSON Property",
    cat: "JSON",
    origin: "hub",
    inputs: [jsonInput("object", "object"), stringInput("key", "key")],
    outputs: [jsonOutput],
    params: [],
    run: ({ in: inputs }) => {
      const object = objectValue(inputs.object ?? {}), key = String(inputs.key ?? "");
      if (!Object.hasOwn(object, key)) throw new Error(`JSON property not found: ${key}`);
      return { out: object[key] };
    },
  },
  {
    type: "json.merge",
    title: "Merge JSON Objects",
    cat: "JSON",
    origin: "hub",
    inputs: [jsonInput("a", "A"), jsonInput("b", "B")],
    outputs: [jsonOutput],
    params: [],
    run: ({ in: inputs }) => ({ out: validateJsonValue({ ...objectValue(inputs.a ?? {}), ...objectValue(inputs.b ?? {}) }) }),
  },
  {
    type: "json.keys",
    title: "JSON Object Keys",
    cat: "JSON",
    origin: "hub",
    inputs: [jsonInput("object", "object")],
    outputs: [jsonOutput],
    params: [],
    run: ({ in: inputs }) => ({ out: validateJsonValue(Object.keys(objectValue(inputs.object ?? {}))) }),
  },
  {
    type: "json.array",
    title: "Make JSON Array",
    cat: "JSON",
    origin: "hub",
    inputs: [jsonInput("a", "item A"), jsonInput("b", "item B"), jsonInput("c", "item C")],
    outputs: [jsonOutput],
    params: [],
    run: ({ in: inputs }) => ({ out: validateJsonValue([validateJsonValue(inputs.a ?? null), validateJsonValue(inputs.b ?? null), validateJsonValue(inputs.c ?? null)]) }),
  },
  {
    type: "json.select",
    title: "Select JSON Value",
    cat: "JSON",
    origin: "hub",
    inputs: [{ id: "condition", label: "condition", type: "boolean" }, jsonInput("true", "if true"), jsonInput("false", "if false")],
    outputs: [jsonOutput],
    params: [],
    run: ({ in: inputs }) => {
      if (typeof inputs.condition !== "boolean") throw new Error("Select JSON Value requires a boolean condition");
      return { out: validateJsonValue(inputs.condition ? inputs.true ?? null : inputs.false ?? null) };
    },
  },
];
