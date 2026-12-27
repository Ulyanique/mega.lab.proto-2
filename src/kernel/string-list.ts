import type { StringListValue } from "./types";

export const MAX_STRING_LIST_ITEMS = 2048;
export const MAX_STRING_LIST_BYTES = 256 * 1024;

/** Validate and copy a bounded list of strings suitable for portable graph data. */
export function validateStringList(value: unknown): StringListValue {
  if (!Array.isArray(value) || value.length > MAX_STRING_LIST_ITEMS || Object.keys(value).length !== value.length) {
    throw new Error(`string-list/1 requires at most ${MAX_STRING_LIST_ITEMS} dense string items`);
  }
  const encoder = new TextEncoder();
  let byteLength = 0;
  const result: string[] = [];
  for (let index = 0; index < value.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor || !("value" in descriptor) || typeof descriptor.value !== "string") throw new Error("string-list/1 items must be data properties containing strings");
    byteLength += encoder.encode(descriptor.value).byteLength;
    if (byteLength > MAX_STRING_LIST_BYTES) throw new Error(`string-list/1 exceeds ${MAX_STRING_LIST_BYTES} UTF-8 bytes`);
    result.push(descriptor.value);
  }
  return result;
}
