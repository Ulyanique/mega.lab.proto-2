import type { NodeDef, PortDef, Vector3Value } from "../types";

const port = (id: string, label: string, type: PortDef["type"]): PortDef => ({ id, label, type });
const precisionParam: NodeDef["params"][number] = { id: "precision", label: "decimal places", kind: "int", def: 3, min: 0, max: 12 };

export const CONVERSION_NODES: NodeDef[] = [
  {
    type: "convert.numberToBoolean",
    title: "Number to Boolean",
    cat: "Convert",
    origin: "hub",
    inputs: [port("value", "number", "number")],
    outputs: [port("out", "boolean", "boolean")],
    params: [],
    run: ({ in: inputs }) => {
      const value = Number(inputs.value ?? 0);
      if (!Number.isFinite(value)) throw new Error("Number to Boolean requires a finite number");
      return { out: value !== 0 };
    },
  },
  {
    type: "convert.booleanToNumber",
    title: "Boolean to Number",
    cat: "Convert",
    origin: "hub",
    inputs: [port("value", "boolean", "boolean")],
    outputs: [port("out", "number", "number")],
    params: [],
    run: ({ in: inputs }) => {
      if (typeof inputs.value !== "boolean") throw new Error("Boolean to Number requires a boolean");
      return { out: inputs.value ? 1 : 0 };
    },
  },
  {
    type: "convert.numberToString",
    title: "Number to Text",
    cat: "Convert",
    origin: "hub",
    inputs: [port("value", "number", "number")],
    outputs: [port("out", "text", "string")],
    params: [precisionParam],
    run: ({ p, in: inputs }) => {
      const value = Number(inputs.value ?? 0), precision = Number(p.precision);
      if (!Number.isFinite(value) || !Number.isInteger(precision) || precision < 0 || precision > 12) throw new Error("Number to Text requires a finite value and precision from 0 to 12");
      return { out: value.toFixed(precision).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "") };
    },
  },
  {
    type: "convert.stringToNumber",
    title: "Text to Number",
    cat: "Convert",
    origin: "hub",
    inputs: [port("value", "text", "string")],
    outputs: [port("out", "number", "number")],
    params: [],
    run: ({ in: inputs }) => {
      if (typeof inputs.value !== "string" || inputs.value.trim() === "") throw new Error("Text to Number needs a non-empty numeric string");
      const value = Number(inputs.value.trim());
      if (!Number.isFinite(value)) throw new Error("Text to Number input is not finite numeric text");
      return { out: value };
    },
  },
  {
    type: "convert.booleanToString",
    title: "Boolean to Text",
    cat: "Convert",
    origin: "hub",
    inputs: [port("value", "boolean", "boolean")],
    outputs: [port("out", "text", "string")],
    params: [],
    run: ({ in: inputs }) => {
      if (typeof inputs.value !== "boolean") throw new Error("Boolean to Text requires a boolean");
      return { out: String(inputs.value) };
    },
  },
  {
    type: "convert.stringToBoolean",
    title: "Text to Boolean",
    cat: "Convert",
    origin: "hub",
    inputs: [port("value", "text", "string")],
    outputs: [port("out", "boolean", "boolean")],
    params: [],
    run: ({ in: inputs }) => {
      if (typeof inputs.value !== "string") throw new Error("Text to Boolean requires text");
      const value = inputs.value.trim().toLowerCase();
      if (value === "true") return { out: true };
      if (value === "false") return { out: false };
      throw new Error("Text to Boolean accepts only true or false");
    },
  },
  {
    type: "convert.vector3ToString",
    title: "Vector3 to Text",
    cat: "Convert",
    origin: "hub",
    inputs: [port("value", "vector", "vector3")],
    outputs: [port("out", "text", "string")],
    params: [],
    run: ({ in: inputs }) => {
      const value = inputs.value;
      if (!Array.isArray(value) || value.length !== 3 || !value.every((part) => typeof part === "number" && Number.isFinite(part))) throw new Error("Vector3 to Text requires three finite components");
      return { out: JSON.stringify(value) };
    },
  },
  {
    type: "convert.stringToVector3",
    title: "Text to Vector3",
    cat: "Convert",
    origin: "hub",
    inputs: [port("value", "text", "string")],
    outputs: [port("out", "vector", "vector3")],
    params: [],
    run: ({ in: inputs }) => {
      if (typeof inputs.value !== "string") throw new Error("Text to Vector3 requires text");
      const match = /^\s*\[?\s*(-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*,\s*(-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*,\s*(-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*\]?\s*$/i.exec(inputs.value);
      if (!match) throw new Error("Text to Vector3 expects three comma-separated finite numbers");
      const value = match.slice(1).map(Number);
      if (!value.every(Number.isFinite)) throw new Error("Text to Vector3 components must be finite");
      return { out: value as Vector3Value };
    },
  },
];
