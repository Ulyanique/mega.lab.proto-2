import type { GEdge, GNode, Graph, Params } from "./types";
import { NODE_MAP, defaultParams } from "./nodes";

/** Tiny builder used for the starter graph and example graphs. */
export function buildGraph(name: string, res: number, spec: (b: Builder) => void): Graph {
  const b = new Builder();
  spec(b);
  return { name, res, nodes: b.nodes, edges: b.edges };
}

export class Builder {
  nodes: GNode[] = [];
  edges: GEdge[] = [];
  private k = 0;
  n(type: string, x: number, y: number, params: Params = {}, id?: string): string {
    const nid = id ?? `n${++this.k}`;
    let p: Params = { ...defaultParams(type), ...params };
    const def = NODE_MAP.get(type);
    // presets (fx.emitter) rewrite the whole param set; explicit overrides win
    if (def?.onParam && typeof params.preset === "string") p = { ...def.onParam(p, "preset", params.preset), ...params };
    this.nodes.push({ id: nid, type, x, y, params: p });
    return nid;
  }
  e(from: string, fromPort: string, to: string, toPort: string) {
    this.edges.push({ id: `e${this.edges.length + 1}`, from, fromPort, to, toPort });
  }
}

export function starterGraph(): Graph {
  return buildGraph("starter", 256, (b) => {
    // --- material lane: procedural wood-ish albedo from noise ---
    const noise = b.n("tex.noise", 40, 40, { kind: "fbm", scale: 4, stretch: 8, octaves: 5, seed: 3 }, "noise");
    const ramp = b.n("tex.ramp", 260, 40, { c0: "#2b1a0e", c1: "#7a4a22", c2: "#d9a868", mid: 0.55 }, "ramp");
    const pbr = b.n("mat.pbr", 480, 40, { roughness: 0.55, normal: 1.2, tiling: 1 }, "pbr");
    b.e(noise, "out", ramp, "in");
    b.e(ramp, "out", pbr, "albedo");
    b.e(noise, "out", pbr, "height");

    // --- parts lane ---
    const bolt = b.n("part.iso", 40, 250, { std: "ISO 4017", size: "M10", length: 40 }, "bolt");
    const steel = b.n("mat.preset", 40, 340, { preset: "steel" }, "steel");
    const i1 = b.n("obj.instance", 300, 280, { x: -60, scale: 1 }, "inst1");
    b.e(bolt, "out", i1, "mesh");
    b.e(steel, "out", i1, "material");

    const brg = b.n("part.iso", 40, 500, { std: "ISO 15", bearing: "6204" }, "bearing");
    const gold = b.n("mat.preset", 40, 590, { preset: "gold" }, "gold");
    const i2 = b.n("obj.instance", 300, 540, { x: 20, scale: 1 }, "inst2");
    b.e(brg, "out", i2, "mesh");
    b.e(gold, "out", i2, "material");

    const gear = b.n("part.iso", 40, 750, { std: "ISO 53", size: "M8", teeth: 22, module: 2, width: 12 }, "gear");
    const wood = b.n("obj.instance", 300, 760, { x: 100, y: 0, scale: 1 }, "inst3");
    b.e(gear, "out", wood, "mesh");
    b.e(pbr, "out", wood, "material");

    const fire = b.n("fx.emitter", 300, 660, { preset: "embers" }, "embers");

    const out = b.n("out.scene", 600, 420, { env: "studio", fxX: 20, fxZ: 70 }, "scene");
    b.e(i1, "out", out, "items");
    b.e(i2, "out", out, "items");
    b.e(wood, "out", out, "items");
    b.e(fire, "out", out, "fx");

    // --- world lane ---
    const terr = b.n("terrain.gen", 780, 20, { seed: 7, amp: 90, scale: 250 }, "terrain");
    const grass = b.n("mat.preset", 780, 250, { preset: "grass", seed: 2 }, "grass");
    const rock = b.n("mat.preset", 780, 390, { preset: "rock", seed: 4 }, "rock");
    const sand = b.n("mat.preset", 780, 530, { preset: "sand", seed: 5 }, "sand");
    const snow = b.n("mat.preset", 780, 670, { preset: "snow", seed: 6 }, "snow");
    const relic = b.n("part.iso", 780, 810, { std: "ISO 4762", size: "M16", length: 60 }, "relic");
    const rust = b.n("mat.preset", 780, 920, { preset: "rust", seed: 3 }, "rust");
    const weather = b.n("fx.emitter", 1040, 560, { preset: "snow" }, "snowfx");
    const flame = b.n("fx.emitter", 1040, 760, { preset: "fire" }, "firefx");
    const world = b.n("world.gen", 1040, 120, {}, "world");
    b.e(terr, "out", world, "terrain");
    b.e(grass, "out", world, "grass");
    b.e(rock, "out", world, "rock");
    b.e(sand, "out", world, "sand");
    b.e(snow, "out", world, "snow");
    b.e(relic, "out", world, "relic");
    b.e(rust, "out", world, "relicMat");
    b.e(weather, "out", world, "weather");
    b.e(flame, "out", world, "flame");
  });
}
