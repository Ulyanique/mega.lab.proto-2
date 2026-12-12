export class RequestBodyError extends Error {
  constructor(message: string, readonly status: 400 | 413) {
    super(message);
    this.name = "RequestBodyError";
  }
}

/** Read JSON incrementally with a hard byte cap; do not buffer unbounded request bodies. */
export async function readJsonBody(req: Request, maxBytes: number): Promise<unknown> {
  const declaredHeader = req.headers.get("content-length");
  if (declaredHeader) {
    const declared = Number(declaredHeader);
    if (Number.isFinite(declared) && declared > maxBytes) throw new RequestBodyError(`request body exceeds ${maxBytes} byte limit`, 413);
  }
  if (!req.body) throw new RequestBodyError("JSON body required", 400);

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new RequestBodyError(`request body exceeds ${maxBytes} byte limit`, 413);
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof RequestBodyError) throw error;
    throw new RequestBodyError("could not read request body", 400);
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return JSON.parse(text) as unknown;
  } catch {
    throw new RequestBodyError("invalid JSON body", 400);
  }
}
