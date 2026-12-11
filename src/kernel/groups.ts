import { NODE_MAP } from "./nodes";
import type { Graph, NodeDef, Value } from "./types";
import type { GroupDefinition } from "./project";

export const GROUP_NODE_PREFIX = "group:";
export const groupNodeType = (groupId: string) => `${GROUP_NODE_PREFIX}${groupId}`;
export const groupIdFromNodeType = (type: string) => type.startsWith(GROUP_NODE_PREFIX) ? type.slice(GROUP_NODE_PREFIX.length) : null;

export function groupNodeDefinition(group: GroupDefinition): NodeDef {
  return {
    type: groupNodeType(group.id),
    title: group.name,
    cat: "Groups",
    origin: "Project",
    inputs: group.inputs.map(({ id, label, type, multi }) => ({ id, label, type, multi })),
    outputs: group.outputs.map(({ id, label, type }) => ({ id, label, type })),
    params: [],
    run: () => ({}),
  };
}

export function resolveNodeDefinition(type: string, groups: GroupDefinition[] = []): NodeDef | undefined {
  const groupId = groupIdFromNodeType(type);
  if (!groupId) return NODE_MAP.get(type);
  const group = groups.find((item) => item.id === groupId);
  return group ? groupNodeDefinition(group) : undefined;
}

export interface PortEndpoint {
  nodeId: string;
  portId: string;
}

export interface ExpandedGraph {
  graph: Graph;
  definitions: Map<string, NodeDef>;
  /** Maps IDs in this graph to the IDs in the fully expanded graph. */
  nodeIds: Map<string, string>;
  inputEndpoints: Map<string, Map<string, PortEndpoint>>;
  outputEndpoints: Map<string, Map<string, PortEndpoint>>;
}

/** Inline group definitions into an ephemeral execution graph; project JSON stays compositional. */
export function expandGroups(graph: Graph, groups: GroupDefinition[]): ExpandedGraph {
  const groupMap = new Map(groups.map((group) => [group.id, group]));
  const definitions = new Map(NODE_MAP);
  const expand = (current: Graph, prefix: string, ancestry: string[]): ExpandedGraph => {
    const nodeIds = new Map(current.nodes.map((node) => [node.id, `${prefix}${node.id}`]));
    const nodes: Graph["nodes"] = [];
    const edges: Graph["edges"] = [];
    const nestedGroups = new Map<string, { group: GroupDefinition; inner: ExpandedGraph; proxyId: string }>();

    for (const node of current.nodes) {
      const groupId = groupIdFromNodeType(node.type);
      if (!groupId) {
        nodes.push({ ...node, id: nodeIds.get(node.id)! });
        continue;
      }
      const group = groupMap.get(groupId);
      if (!group) throw new Error(`unresolved group definition: ${groupId}`);
      if (ancestry.includes(groupId)) throw new Error(`recursive group definition: ${groupId}`);
      const proxyId = nodeIds.get(node.id)!;
      const inner = expand(group.graph, `${proxyId}::`, [...ancestry, groupId]);
      nodes.push(...inner.graph.nodes);
      edges.push(...inner.graph.edges);

      const proxyType = `__group_proxy__${proxyId}`;
      const proxyInputs = group.outputs.map((port) => ({ id: `input:${port.id}`, label: port.label, type: port.type }));
      const proxyOutputs = group.outputs.map(({ id, label, type }) => ({ id, label, type }));
      const proxyDef: NodeDef = {
        type: proxyType,
        title: group.name,
        cat: "Groups",
        origin: "Project",
        inputs: proxyInputs,
        outputs: proxyOutputs,
        params: [],
        run: ({ in: inputs }) => Object.fromEntries(group.outputs.flatMap((port) => {
          const value = inputs[`input:${port.id}`];
          return value === undefined ? [] : [[port.id, value as Value]];
        })),
      };
      definitions.set(proxyType, proxyDef);
      nodes.push({ ...node, id: proxyId, type: proxyType, params: {} });
      nestedGroups.set(node.id, { group, inner, proxyId });

    }

    const inputEndpoints = new Map<string, Map<string, PortEndpoint>>();
    const outputEndpoints = new Map<string, Map<string, PortEndpoint>>();
    for (const node of current.nodes) {
      const nested = nestedGroups.get(node.id);
      if (nested) {
        const groupInputs = new Map<string, PortEndpoint>();
        for (const port of nested.group.inputs) {
          const endpoint = nested.inner.inputEndpoints.get(port.targetNodeId)?.get(port.targetPort);
          if (!endpoint) throw new Error(`group ${nested.group.id} input target ${port.targetNodeId}.${port.targetPort} is missing`);
          groupInputs.set(port.id, endpoint);
        }
        const groupOutputs = new Map<string, PortEndpoint>();
        for (const port of nested.group.outputs) {
          const endpoint = nested.inner.outputEndpoints.get(port.sourceNodeId)?.get(port.sourcePort);
          if (!endpoint) throw new Error(`group ${nested.group.id} output source ${port.sourceNodeId}.${port.sourcePort} is missing`);
          groupOutputs.set(port.id, endpoint);
          edges.push({
            id: `${nested.proxyId}::out::${port.id}`,
            from: endpoint.nodeId,
            fromPort: endpoint.portId,
            to: nested.proxyId,
            toPort: `input:${port.id}`,
          });
        }
        inputEndpoints.set(node.id, groupInputs);
        outputEndpoints.set(node.id, groupOutputs);
      } else {
        const def = definitions.get(node.type);
        inputEndpoints.set(node.id, new Map(def?.inputs.map((port) => [port.id, { nodeId: nodeIds.get(node.id)!, portId: port.id }])));
        outputEndpoints.set(node.id, new Map(def?.outputs.map((port) => [port.id, { nodeId: nodeIds.get(node.id)!, portId: port.id }])));
      }
    }

    for (const edge of current.edges) {
      const from = outputEndpoints.get(edge.from)?.get(edge.fromPort) ?? { nodeId: nodeIds.get(edge.from)!, portId: edge.fromPort };
      const to = inputEndpoints.get(edge.to)?.get(edge.toPort) ?? { nodeId: nodeIds.get(edge.to)!, portId: edge.toPort };
      edges.push({ ...edge, id: `${prefix}${edge.id}`, from: from.nodeId, fromPort: from.portId, to: to.nodeId, toPort: to.portId });
    }
    return { graph: { ...current, nodes, edges }, definitions, nodeIds, inputEndpoints, outputEndpoints };
  };

  return expand(graph, "", []);
}
