import Ajv2020, { type ErrorObject } from "ajv/dist/2020";
import addFormats from "ajv-formats";
import schema from "../../schemas/lab.contract.schema.json";

export interface ContractProvision {
  capability: string;
  contract: string;
  entry?: string;
}

export interface ContractRequirement {
  capability: string;
  contract: string;
}

export interface ContractManifest {
  schema: string;
  id: string;
  provides: ContractProvision[];
  consumes?: ContractRequirement[];
  embed?: string;
  bridge?: string;
}

export interface ContractParseResult {
  status: "declared" | "partial" | "none";
  manifest: ContractManifest | null;
  errors: string[];
}

const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);
const validate = ajv.compile<ContractManifest>(schema);
const idPattern = /^[a-z0-9][a-z0-9._-]{0,127}$/;
const capabilityPattern = /^[a-z][a-z0-9._-]{0,127}$/;
const contractPattern = /^[a-z][a-z0-9._-]*\/[1-9][0-9]*$/;
const entryPattern = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._/-]+$/;
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function safeEntries<T extends ContractProvision | ContractRequirement>(value: unknown, allowEntry: boolean): T[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is T => {
    if (!record(item) || typeof item.capability !== "string" || typeof item.contract !== "string") return false;
    if (!capabilityPattern.test(item.capability) || !contractPattern.test(item.contract)) return false;
    if ("entry" in item && (!allowEntry || typeof item.entry !== "string" || !entryPattern.test(item.entry))) return false;
    return true;
  });
}

function errorMessages(errors: ErrorObject[] | null | undefined): string[] {
  return (errors ?? []).map((error) => `${error.instancePath || "/"} ${error.message ?? "is invalid"}`);
}

/** Validate an untrusted repository declaration. Partial manifests are sanitized before storage. */
export function parseContractManifest(raw: unknown): ContractParseResult {
  if (!record(raw)) return { status: "none", manifest: null, errors: [] };

  if (validate(raw)) return { status: "declared", manifest: raw, errors: [] };

  const manifest: ContractManifest = {
    schema: typeof raw.schema === "string" ? raw.schema : "",
    id: typeof raw.id === "string" && idPattern.test(raw.id) ? raw.id : "unknown",
    provides: safeEntries<ContractProvision>(raw.provides, true),
  };
  const consumes = safeEntries<ContractRequirement>(raw.consumes, false);
  if (consumes.length) manifest.consumes = consumes;
  if (typeof raw.embed === "string" && raw.embed.startsWith("https://")) manifest.embed = raw.embed;
  if (typeof raw.bridge === "string" && contractPattern.test(raw.bridge)) manifest.bridge = raw.bridge;

  return { status: "partial", manifest, errors: errorMessages(validate.errors) };
}
