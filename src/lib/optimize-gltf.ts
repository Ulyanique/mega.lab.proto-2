/** Optimize a GLB produced by the live Three.js preview without changing its scene contract. */
export async function optimizeGLB(input: Uint8Array): Promise<Uint8Array> {
  const [{ WebIO }, { dedup, prune, weld }] = await Promise.all([
    import("@gltf-transform/core"),
    import("@gltf-transform/functions"),
  ]);
  const io = new WebIO();
  const document = await io.readBinary(input);
  await document.transform(dedup(), weld(), prune());
  return io.writeBinary(document);
}
