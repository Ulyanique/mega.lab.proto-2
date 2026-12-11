export type SpawnPoint = { x: number; z: number };

/** Scale an ISO mesh (authored in millimetres) so its largest dimension matches a world-space size in metres. */
export function relicScaleForSize(meshSize: readonly number[], sizeMeters: number, variation = 1): number {
  const largestDimension = Math.max(...meshSize.map((dimension) => Math.abs(dimension)), 1e-6);
  const target = Number.isFinite(sizeMeters) && sizeMeters > 0 ? sizeMeters : 1.2;
  const jitter = Number.isFinite(variation) && variation > 0 ? variation : 1;
  return (target / largestDimension) * jitter;
}

/** Keep authored relics out of the immediate player spawn area. */
export function isOutsideRelicSpawnZone(x: number, z: number, spawn: SpawnPoint, minDistance: number): boolean {
  const safeDistance = Number.isFinite(minDistance) ? Math.max(0, minDistance) : 14;
  return Math.hypot(x - spawn.x, z - spawn.z) >= safeDistance;
}
