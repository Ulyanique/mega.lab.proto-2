import type { NodeDef, PortDef } from "../types";

const colorInput = (id: string, label: string): PortDef => ({ id, label, type: "color" });
const numberInput = (id: string, label: string): PortDef => ({ id, label, type: "number" });
const colorOutput: PortDef = { id: "out", label: "color", type: "color" };
const numberOutput = (id: string, label: string): PortDef => ({ id, label, type: "number" });

type RGB = [number, number, number];
function parseHex(value: unknown): RGB {
  if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) throw new Error("Color node expects #RRGGBB sRGB input");
  return [1, 3, 5].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16) / 255) as RGB;
}
function toHex(rgb: RGB): string {
  return `#${rgb.map((channel) => {
    if (!Number.isFinite(channel)) throw new Error("Color node channels must be finite");
    return Math.round(Math.min(1, Math.max(0, channel)) * 255).toString(16).padStart(2, "0");
  }).join("")}`;
}
function toLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}
function toSrgb(channel: number): number {
  const bounded = Math.max(0, channel);
  return bounded <= 0.0031308 ? 12.92 * bounded : 1.055 * bounded ** (1 / 2.4) - 0.055;
}

export const COLOR_NODES: NodeDef[] = [
  {
    type: "color.constant",
    title: "Color",
    cat: "Color",
    origin: "hub",
    inputs: [],
    outputs: [colorOutput],
    params: [{ id: "value", label: "value", kind: "color", def: "#808080" }],
    run: ({ p }) => ({ out: toHex(parseHex(p.value)) }),
  },
  {
    type: "color.mix",
    title: "Mix Colors",
    cat: "Color",
    origin: "hub",
    inputs: [colorInput("a", "A"), colorInput("b", "B"), numberInput("factor", "factor")],
    outputs: [colorOutput],
    params: [],
    run: ({ in: inputs }) => {
      const a = parseHex(inputs.a ?? "#000000"), b = parseHex(inputs.b ?? "#ffffff"), factor = Math.min(1, Math.max(0, Number(inputs.factor ?? 0.5)));
      return { out: toHex(a.map((channel, index) => toSrgb(toLinear(channel) * (1 - factor) + toLinear(b[index]) * factor)) as RGB) };
    },
  },
  {
    type: "color.invert",
    title: "Invert Color",
    cat: "Color",
    origin: "hub",
    inputs: [colorInput("color", "color")],
    outputs: [colorOutput],
    params: [],
    run: ({ in: inputs }) => ({ out: toHex(parseHex(inputs.color ?? "#000000").map((channel) => 1 - channel) as RGB) }),
  },
  {
    type: "color.grayscale",
    title: "Grayscale",
    cat: "Color",
    origin: "hub",
    inputs: [colorInput("color", "color")],
    outputs: [colorOutput],
    params: [],
    run: ({ in: inputs }) => {
      const rgb = parseHex(inputs.color ?? "#000000");
      const luminance = 0.2126 * toLinear(rgb[0]) + 0.7152 * toLinear(rgb[1]) + 0.0722 * toLinear(rgb[2]);
      const gray = toSrgb(luminance);
      return { out: toHex([gray, gray, gray]) };
    },
  },
  {
    type: "color.channels",
    title: "Split Color",
    cat: "Color",
    origin: "hub",
    inputs: [colorInput("color", "color")],
    outputs: [numberOutput("r", "red"), numberOutput("g", "green"), numberOutput("b", "blue")],
    params: [],
    run: ({ in: inputs }) => {
      const [r, g, b] = parseHex(inputs.color ?? "#000000");
      return { r, g, b };
    },
  },
  {
    type: "color.fromChannels",
    title: "Make Color",
    cat: "Color",
    origin: "hub",
    inputs: [numberInput("r", "red"), numberInput("g", "green"), numberInput("b", "blue")],
    outputs: [colorOutput],
    params: [],
    run: ({ in: inputs }) => ({ out: toHex([Number(inputs.r ?? 0), Number(inputs.g ?? 0), Number(inputs.b ?? 0)]) }),
  },
];
