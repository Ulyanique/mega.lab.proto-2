import type { NodeDef, ParamDef, PortDef, Params } from "../types";

const input = (id: string, label: string): PortDef => ({ id, label, type: "number" });
const output: PortDef = { id: "out", label: "value", type: "number" };
const booleanOutput: PortDef = { id: "out", label: "result", type: "boolean" };
const enumeration = (id: string, label: string, options: string[], def: string): ParamDef => ({ id, label, kind: "enum", options, def });
const number = (id: string, label: string, def: number): ParamDef => ({ id, label, kind: "float", min: -1_000_000, max: 1_000_000, step: 0.01, def });
const value = (params: Params, key: string): number => Number(params[key]);
const requireFinite = (result: number, node: string): number => {
  if (!Number.isFinite(result)) throw new Error(`${node} produced a non-finite result`);
  return result;
};

export const MATH_NODES: NodeDef[] = [
  {
    type: "math.arithmetic",
    title: "Arithmetic",
    cat: "Math",
    origin: "hub",
    inputs: [input("a", "A"), input("b", "B")],
    outputs: [output],
    params: [enumeration("operation", "operation", ["add", "subtract", "multiply", "divide", "power", "modulo", "min", "max"], "add")],
    run: ({ p, in: inputs }) => {
      const a = Number(inputs.a ?? 0), b = Number(inputs.b ?? 0);
      const operation = String(p.operation);
      if (operation === "divide" && b === 0) throw new Error("Arithmetic cannot divide by zero");
      if (operation === "modulo" && b === 0) throw new Error("Arithmetic cannot take modulo by zero");
      const result = operation === "add" ? a + b
        : operation === "subtract" ? a - b
        : operation === "multiply" ? a * b
        : operation === "divide" ? a / b
        : operation === "power" ? a ** b
        : operation === "modulo" ? a % b
        : operation === "min" ? Math.min(a, b)
        : operation === "max" ? Math.max(a, b)
        : NaN;
      return { out: requireFinite(result, "Arithmetic") };
    },
  },
  {
    type: "math.clamp",
    title: "Clamp",
    cat: "Math",
    origin: "hub",
    inputs: [input("value", "value"), input("min", "min"), input("max", "max")],
    outputs: [output],
    params: [],
    run: ({ in: inputs }) => {
      const min = Number(inputs.min ?? 0), max = Number(inputs.max ?? 1);
      if (min > max) throw new Error("Clamp min must not exceed max");
      return { out: Math.min(max, Math.max(min, Number(inputs.value ?? 0))) };
    },
  },
  {
    type: "math.lerp",
    title: "Lerp",
    cat: "Math",
    origin: "hub",
    inputs: [input("a", "A"), input("b", "B"), input("t", "factor")],
    outputs: [output],
    params: [number("t", "factor", 0.5)],
    run: ({ p, in: inputs }) => {
      const t = inputs.t === undefined ? value(p, "t") : Number(inputs.t);
      return { out: requireFinite(Number(inputs.a ?? 0) + (Number(inputs.b ?? 0) - Number(inputs.a ?? 0)) * t, "Lerp") };
    },
  },
  {
    type: "math.unary",
    title: "Unary Math",
    cat: "Math",
    origin: "hub",
    inputs: [input("value", "value")],
    outputs: [output],
    params: [enumeration("operation", "operation", ["abs", "sqrt", "sin", "cos", "tan", "asin", "acos", "atan", "floor", "ceil", "round", "fract", "sign", "exp", "log"], "abs")],
    run: ({ p, in: inputs }) => {
      const x = Number(inputs.value ?? 0);
      const operations: Record<string, (x: number) => number> = {
        abs: Math.abs, sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan,
        asin: Math.asin, acos: Math.acos, atan: Math.atan, floor: Math.floor,
        ceil: Math.ceil, round: Math.round, fract: (n) => n - Math.floor(n), sign: Math.sign,
        exp: Math.exp, log: Math.log,
      };
      const operation = String(p.operation);
      const fn = operations[operation];
      if (!fn) throw new Error(`Unary Math does not support ${operation}`);
      return { out: requireFinite(fn(x), "Unary Math") };
    },
  },
  {
    type: "math.compare",
    title: "Compare",
    cat: "Math",
    origin: "hub",
    inputs: [input("a", "A"), input("b", "B")],
    outputs: [booleanOutput],
    params: [enumeration("operation", "test", ["equal", "not equal", "less", "less or equal", "greater", "greater or equal"], "equal")],
    run: ({ p, in: inputs }) => {
      const a = Number(inputs.a ?? 0), b = Number(inputs.b ?? 0);
      const operation = String(p.operation);
      const matched = operation === "equal" ? a === b
        : operation === "not equal" ? a !== b
        : operation === "less" ? a < b
        : operation === "less or equal" ? a <= b
        : operation === "greater" ? a > b
        : operation === "greater or equal" ? a >= b
        : false;
      if (!["equal", "not equal", "less", "less or equal", "greater", "greater or equal"].includes(operation)) throw new Error(`Compare does not support ${operation}`);
      return { out: matched };
    },
  },
  {
    type: "math.remap",
    title: "Remap Range",
    cat: "Math",
    origin: "hub",
    inputs: [input("value", "value"), input("inMin", "input min"), input("inMax", "input max"), input("outMin", "output min"), input("outMax", "output max")],
    outputs: [output],
    params: [],
    run: ({ in: inputs }) => {
      const x = Number(inputs.value ?? 0), inMin = Number(inputs.inMin ?? 0), inMax = Number(inputs.inMax ?? 1);
      const outMin = Number(inputs.outMin ?? 0), outMax = Number(inputs.outMax ?? 1);
      if (inMin === inMax) throw new Error("Remap Range input bounds must differ");
      return { out: requireFinite(outMin + ((x - inMin) / (inMax - inMin)) * (outMax - outMin), "Remap Range") };
    },
  },
];

