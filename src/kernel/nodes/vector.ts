import type { NodeDef, PortDef, Vector3Value } from "../types";

const numberIn = (id: string, label: string): PortDef => ({ id, label, type: "number" });
const vectorIn = (id: string, label: string): PortDef => ({ id, label, type: "vector3" });
const numberOut = (id: string, label: string): PortDef => ({ id, label, type: "number" });
const vectorOut: PortDef = { id: "out", label: "vector", type: "vector3" };
const read = (value: unknown): Vector3Value => {
  if (!Array.isArray(value) || value.length !== 3 || !value.every((component) => typeof component === "number" && Number.isFinite(component))) {
    throw new Error("Vector3 input must contain exactly three finite numbers");
  }
  return value as Vector3Value;
};

export const VECTOR_NODES: NodeDef[] = [
  {
    type: "vector3.make",
    title: "Make Vector3",
    cat: "Vector",
    origin: "hub",
    inputs: [numberIn("x", "X"), numberIn("y", "Y"), numberIn("z", "Z")],
    outputs: [vectorOut],
    params: [],
    run: ({ in: inputs }) => ({ out: [Number(inputs.x ?? 0), Number(inputs.y ?? 0), Number(inputs.z ?? 0)] as Vector3Value }),
  },
  {
    type: "vector3.split",
    title: "Split Vector3",
    cat: "Vector",
    origin: "hub",
    inputs: [vectorIn("vector", "vector")],
    outputs: [numberOut("x", "X"), numberOut("y", "Y"), numberOut("z", "Z")],
    params: [],
    run: ({ in: inputs }) => {
      const [x, y, z] = read(inputs.vector);
      return { x, y, z };
    },
  },
  {
    type: "vector3.add",
    title: "Add Vectors",
    cat: "Vector",
    origin: "hub",
    inputs: [vectorIn("a", "A"), vectorIn("b", "B")],
    outputs: [vectorOut],
    params: [],
    run: ({ in: inputs }) => {
      const a = read(inputs.a), b = read(inputs.b);
      return { out: [a[0] + b[0], a[1] + b[1], a[2] + b[2]] as Vector3Value };
    },
  },
  {
    type: "vector3.subtract",
    title: "Subtract Vectors",
    cat: "Vector",
    origin: "hub",
    inputs: [vectorIn("a", "A"), vectorIn("b", "B")],
    outputs: [vectorOut],
    params: [],
    run: ({ in: inputs }) => {
      const a = read(inputs.a), b = read(inputs.b);
      return { out: [a[0] - b[0], a[1] - b[1], a[2] - b[2]] as Vector3Value };
    },
  },
  {
    type: "vector3.scale",
    title: "Scale Vector3",
    cat: "Vector",
    origin: "hub",
    inputs: [vectorIn("vector", "vector"), numberIn("factor", "factor")],
    outputs: [vectorOut],
    params: [],
    run: ({ in: inputs }) => {
      const vector = read(inputs.vector), factor = Number(inputs.factor ?? 1);
      return { out: vector.map((component) => component * factor) as Vector3Value };
    },
  },
  {
    type: "vector3.dot",
    title: "Dot Product",
    cat: "Vector",
    origin: "hub",
    inputs: [vectorIn("a", "A"), vectorIn("b", "B")],
    outputs: [numberOut("out", "dot")],
    params: [],
    run: ({ in: inputs }) => {
      const a = read(inputs.a), b = read(inputs.b);
      return { out: a[0] * b[0] + a[1] * b[1] + a[2] * b[2] };
    },
  },
  {
    type: "vector3.cross",
    title: "Cross Product",
    cat: "Vector",
    origin: "hub",
    inputs: [vectorIn("a", "A"), vectorIn("b", "B")],
    outputs: [vectorOut],
    params: [],
    run: ({ in: inputs }) => {
      const a = read(inputs.a), b = read(inputs.b);
      return { out: [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] as Vector3Value };
    },
  },
  {
    type: "vector3.normalize",
    title: "Normalize Vector3",
    cat: "Vector",
    origin: "hub",
    inputs: [vectorIn("vector", "vector")],
    outputs: [vectorOut],
    params: [],
    run: ({ in: inputs }) => {
      const vector = read(inputs.vector), length = Math.hypot(...vector);
      if (length === 0) throw new Error("cannot normalize a zero vector");
      return { out: vector.map((component) => component / length) as Vector3Value };
    },
  },
  {
    type: "vector3.length",
    title: "Vector Length",
    cat: "Vector",
    origin: "hub",
    inputs: [vectorIn("vector", "vector")],
    outputs: [numberOut("out", "length")],
    params: [],
    run: ({ in: inputs }) => ({ out: Math.hypot(...read(inputs.vector)) }),
  },
];
