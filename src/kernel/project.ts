import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";
import schema from "../../schemas/lab.project.schema.json";
import type { Graph } from "./types";

export interface ProjectGraph {
  id: string;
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
  /** Definitions are versioned project data; a later group schema will narrow this type. */
  groups: Record<string, unknown>[];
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
