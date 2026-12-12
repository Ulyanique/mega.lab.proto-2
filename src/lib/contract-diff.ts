import { createHash } from "node:crypto";

export interface ContractDiff {
  added: number;
  removed: number;
  changed: number;
  total: number;
}

type ContractEntry = { capability: string; contract?: string; entry?: string };

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function entries(value: unknown): Map<string, ContractEntry> {
  if (!record(value) || !Array.isArray(value.provides)) return new Map();
  return new Map(value.provides.filter((item): item is ContractEntry => record(item) && typeof item.capability === "string")
    .map((item) => [item.capability, item]));
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (record(value)) return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

function canonicalManifest(manifest: unknown): unknown {
  if (!record(manifest)) return manifest;
  const normalized: Record<string, unknown> = { ...manifest };
  for (const key of ["provides", "consumes"]) {
    const value = manifest[key];
    if (Array.isArray(value)) {
      normalized[key] = [...value].sort((a, b) => {
        const left = record(a) ? `${String(a.capability)}|${String(a.contract)}` : stable(a);
        const right = record(b) ? `${String(b.capability)}|${String(b.contract)}` : stable(b);
        return left.localeCompare(right);
      });
    }
  }
  return normalized;
}

export function contractContentHash(manifest: unknown): string {
  return createHash("sha256").update(stable(canonicalManifest(manifest))).digest("hex");
}

/** Compare provided capabilities; null means the previous manifest is unknown (initial baseline). */
export function diffContract(previous: unknown, current: unknown): ContractDiff | null {
  if (previous === null || previous === undefined) return null;
  const before = entries(previous);
  const after = entries(current);
  let added = 0;
  let removed = 0;
  let changed = 0;
  for (const [id, next] of after) {
    const prev = before.get(id);
    if (!prev) added++;
    else if (stable(prev) !== stable(next)) changed++;
  }
  for (const id of before.keys()) if (!after.has(id)) removed++;
  return { added, removed, changed, total: after.size };
}
