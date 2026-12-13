import type { JsonValue } from "./types";

export const MAX_JSON_DEPTH = 32;
export const MAX_JSON_ENTRIES = 2048;
export const MAX_JSON_BYTES = 256 * 1024;

/** Validate and clone bounded JSON data, rejecting class instances, cycles, unsafe keys and non-finite numbers. */
export function validateJsonValue(input: unknown): JsonValue {
  let entries = 0;
  let textBytes = 0;
  const encoder = new TextEncoder();
  const addText = (text: string) => {
    textBytes += encoder.encode(text).byteLength;
    if (textBytes > MAX_JSON_BYTES) throw new Error(`json/1 exceeds ${MAX_JSON_BYTES} bytes`);
  };
  const ancestors = new WeakSet<object>();
  const visit = (value: unknown, depth: number): JsonValue => {
    if (depth > MAX_JSON_DEPTH) throw new Error(`json/1 exceeds maximum depth ${MAX_JSON_DEPTH}`);
    if (value === null || typeof value === "boolean") return value;
    if (typeof value === "string") {
      addText(value);
      return value;
    }
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new Error("json/1 numbers must be finite");
      return value;
    }
    if (typeof value !== "object") throw new Error("json/1 contains a non-JSON value");
    if (ancestors.has(value)) throw new Error("json/1 cannot contain cyclic references");
    ancestors.add(value);
    let result: JsonValue;
    if (Array.isArray(value)) {
      if (value.length > MAX_JSON_ENTRIES) throw new Error(`json/1 collection exceeds ${MAX_JSON_ENTRIES} entries`);
      if (Object.keys(value).length !== value.length) throw new Error("json/1 arrays must not be sparse or have extra properties");
      result = Array.from({ length: value.length }, (_, index) => {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor || !("value" in descriptor)) throw new Error("json/1 does not accept array accessors");
        entries++;
        if (entries > MAX_JSON_ENTRIES) throw new Error(`json/1 exceeds ${MAX_JSON_ENTRIES} total entries`);
        return visit(descriptor.value, depth + 1);
      });
    } else {
      const prototype = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== null) throw new Error("json/1 objects must be plain records");
      const record: Record<string, JsonValue> = {};
      const keys = Object.keys(value);
      if (keys.length > MAX_JSON_ENTRIES) throw new Error(`json/1 object exceeds ${MAX_JSON_ENTRIES} properties`);
      for (const key of keys) {
        if (key === "__proto__" || key === "constructor" || key === "prototype") throw new Error(`json/1 forbids unsafe key ${key}`);
        addText(key);
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!descriptor || !("value" in descriptor)) throw new Error("json/1 does not accept accessor properties");
        entries++;
        if (entries > MAX_JSON_ENTRIES) throw new Error(`json/1 exceeds ${MAX_JSON_ENTRIES} total entries`);
        record[key] = visit(descriptor.value, depth + 1);
      }
      result = record;
    }
    ancestors.delete(value);
    return result;
  };
  const result = visit(input, 0);
  if (new TextEncoder().encode(JSON.stringify(result)).byteLength > MAX_JSON_BYTES) throw new Error(`json/1 exceeds ${MAX_JSON_BYTES} bytes`);
  return result;
}
