import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";
import schema from "../../schemas/lab.project.schema.json";
import { canConnect, type Graph } from "./types";
import { resolveNodeDefinition } from "./groups";

export interface ProjectGraph {
  id: string;
  graph: Graph;
}

export interface GroupInputPort {
  id: string;
  label: string;
  type: import("./types").PortType;
  multi?: boolean;
  targetNodeId: string;
  targetPort: string;
}

export interface GroupOutputPort {
  id: string;
  label: string;
  type: import("./types").PortType;
  sourceNodeId: string;
  sourcePort: string;
}

export interface GroupDefinition {
  id: string;
  name: string;
  inputs: GroupInputPort[];
  outputs: GroupOutputPort[];
  graph: Graph;
}

export interface ProjectModulePin {
  moduleId: string;
  version: string;
  repository: string;
  commit: string;
  integrity: string;
  license: string;
}

export interface ProjectAssetRef {
  id: string;
  mediaType: string;
  uri: string;
  sha256?: string;
  source?: string;
}

export interface ProjectDocument {
  format: "lab.project";
  version: 1;
  id: string;
  name: string;
  application: { templateId: string | null; entryGraphId: string };
  graphs: ProjectGraph[];
  groups: GroupDefinition[];
  modules: ProjectModulePin[];
  /** capability slot -> immutable implementation/module identity */
  implementations: Record<string, string>;
  assets: ProjectAssetRef[];
  settings: Record<string, unknown>;
  presentation?: {
    theme?: string;
    navigation?: Record<string, unknown>[];
    views?: Record<string, unknown>[];
    defaultView?: string;
    [key: string]: unknown;
  };
}

const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);
const validate = ajv.compile<ProjectDocument>(schema);

function requireGraph(value: unknown): asserts value is Graph {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("project graph must be an object");
  const graph = value as Partial<Graph>;
  if (typeof graph.name !== "string" || !Number.isInteger(graph.res) || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
    throw new Error("project graph is missing name, resolution, nodes, or edges");
  }
}

export function createProject(graph: Graph, id = "default", name = graph.name): ProjectDocument {
  requireGraph(graph);
  return {
    format: "lab.project",
    version: 1,
    id,
    name: name || "Untitled project",
    application: { templateId: null, entryGraphId: "main" },
    graphs: [{ id: "main", graph: structuredClone({ ...graph, name: name || graph.name }) }],
    groups: [],
    modules: [],
    implementations: {},
    assets: [],
    settings: {},
  };
}

export function validateProject(raw: unknown): ProjectDocument {
  if (!validate(raw)) {
    const detail = (validate.errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message ?? "is invalid"}`).join("; ");
    throw new Error(`invalid lab.project/1 document: ${detail}`);
  }
  const project = raw as ProjectDocument;
  const graphIds = new Set<string>();
  for (const item of project.graphs) {
    if (graphIds.has(item.id)) throw new Error(`duplicate graph id: ${item.id}`);
    graphIds.add(item.id);
    requireGraph(item.graph);
    const nodeIds = new Set<string>();
    for (const node of item.graph.nodes) {
      if (nodeIds.has(node.id)) throw new Error(`duplicate node id in graph ${item.id}: ${node.id}`);
      nodeIds.add(node.id);
    }
    for (const edge of item.graph.edges) {
      if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) throw new Error(`edge ${edge.id} references a missing node in graph ${item.id}`);
    }
  }
  if (!graphIds.has(project.application.entryGraphId)) throw new Error("project entryGraphId does not reference a graph in this project");
  const groupMap = new Map<string, GroupDefinition>();
  for (const group of project.groups) {
    if (groupMap.has(group.id)) throw new Error(`duplicate group id: ${group.id}`);
    groupMap.set(group.id, group);
    requireGraph(group.graph);
    const nestedNodeIds = new Set<string>();
    for (const node of group.graph.nodes) {
      if (nestedNodeIds.has(node.id)) throw new Error(`duplicate node id in group ${group.id}: ${node.id}`);
      nestedNodeIds.add(node.id);
    }
    for (const edge of group.graph.edges) {
      if (!nestedNodeIds.has(edge.from) || !nestedNodeIds.has(edge.to)) throw new Error(`group ${group.id} edge ${edge.id} references a missing node`);
    }
    const inputIds = new Set<string>();
    for (const input of group.inputs) {
      if (inputIds.has(input.id)) throw new Error(`duplicate input id in group ${group.id}: ${input.id}`);
      inputIds.add(input.id);
      if (!nestedNodeIds.has(input.targetNodeId)) throw new Error(`group ${group.id} input references missing node ${input.targetNodeId}`);
    }
    const outputIds = new Set<string>();
    for (const output of group.outputs) {
      if (outputIds.has(output.id)) throw new Error(`duplicate output id in group ${group.id}: ${output.id}`);
      outputIds.add(output.id);
      if (!nestedNodeIds.has(output.sourceNodeId)) throw new Error(`group ${group.id} output references missing node ${output.sourceNodeId}`);
    }
  }
  const visitedGroups = new Set<string>();
  const visitingGroups = new Set<string>();
  const visitGroup = (id: string) => {
    if (visitingGroups.has(id)) throw new Error(`recursive group definition: ${id}`);
    if (visitedGroups.has(id)) return;
    const group = groupMap.get(id);
    if (!group) throw new Error(`unknown group definition: ${id}`);
    visitingGroups.add(id);
    for (const node of group.graph.nodes) {
      if (node.type.startsWith("group:")) visitGroup(node.type.slice("group:".length));
    }
    visitingGroups.delete(id);
    visitedGroups.add(id);
  };
  for (const id of groupMap.keys()) visitGroup(id);
  const validateGraphPorts = (graph: Graph, label: string) => {
    const definitions = new Map(graph.nodes.map((node) => [node.id, resolveNodeDefinition(node.type, project.groups)]));
    for (const edge of graph.edges) {
      const sourceDef = definitions.get(edge.from);
      const targetDef = definitions.get(edge.to);
      if (!sourceDef || !targetDef) continue; // Keep unresolved third-party nodes loadable for offline recovery.
      const sourcePort = sourceDef.outputs.find((port) => port.id === edge.fromPort);
      const targetPort = targetDef.inputs.find((port) => port.id === edge.toPort);
      if (!sourcePort || !targetPort || !canConnect(sourcePort.type, targetPort.type)) {
        throw new Error(`${label} edge ${edge.id} has incompatible or missing ports`);
      }
    }
  };
  for (const group of project.groups) {
    for (const input of group.inputs) {
      const targetDef = resolveNodeDefinition(group.graph.nodes.find((node) => node.id === input.targetNodeId)?.type ?? "", project.groups);
      const targetPort = targetDef?.inputs.find((port) => port.id === input.targetPort);
      if (targetPort && targetPort.type !== input.type) throw new Error(`group ${group.id} input ${input.id} has an incompatible contract`);
    }
    for (const output of group.outputs) {
      const sourceDef = resolveNodeDefinition(group.graph.nodes.find((node) => node.id === output.sourceNodeId)?.type ?? "", project.groups);
      const sourcePort = sourceDef?.outputs.find((port) => port.id === output.sourcePort);
      if (sourcePort && sourcePort.type !== output.type) throw new Error(`group ${group.id} output ${output.id} has an incompatible contract`);
    }
    validateGraphPorts(group.graph, `group ${group.id}`);
  }
  for (const graphItem of project.graphs) {
    for (const node of graphItem.graph.nodes) {
      if (node.type.startsWith("group:") && !groupMap.has(node.type.slice("group:".length))) {
        throw new Error(`unknown group definition: ${node.type.slice("group:".length)}`);
      }
    }
    validateGraphPorts(graphItem.graph, `graph ${graphItem.id}`);
  }
  const moduleIds = new Set<string>();
  for (const pin of project.modules) {
    if (moduleIds.has(pin.moduleId)) throw new Error(`duplicate module pin: ${pin.moduleId}`);
    moduleIds.add(pin.moduleId);
  }
  return project;
}

/** Accept current graph-only files and the v1 application bundle; return a v1 project either way. */
export function migrateProject(raw: unknown, options: { id?: string; name?: string } = {}): ProjectDocument {
  if (raw && typeof raw === "object" && !Array.isArray(raw) && (raw as { format?: unknown }).format === "lab.project") {
    const project = validateProject(raw);
    if (options.id || options.name) return validateProject({ ...project, id: options.id ?? project.id, name: options.name ?? project.name });
    return project;
  }
  requireGraph(raw);
  return validateProject(createProject(raw, options.id, options.name ?? raw.name));
}

export function entryGraph(project: ProjectDocument): Graph {
  const graph = project.graphs.find((item) => item.id === project.application.entryGraphId)?.graph;
  if (!graph) throw new Error(`project entry graph not found: ${project.application.entryGraphId}`);
  return graph;
}
