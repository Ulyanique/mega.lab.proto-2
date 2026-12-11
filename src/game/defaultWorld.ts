import type { WorldSpec } from "@/kernel/types";
import { DEFAULT_TERRAIN } from "@/kernel/terrain";
import { presetMaterial } from "@/kernel/presets";
import { FX_PRESETS } from "@/kernel/fx";

let cached: WorldSpec | null = null;

/** Used when the graph has no `World` node, so the game is always playable. */
export function fallbackWorld(): WorldSpec {
  if (cached) return cached;
  cached = {
    terrain: DEFAULT_TERRAIN,
    palette: {
      grass: presetMaterial("grass", 128, 2),
      rock: presetMaterial("rock", 128, 4),
      sand: presetMaterial("sand", 128, 5),
      snow: presetMaterial("snow", 128, 6),
    },
    relic: null,
    weather: FX_PRESETS.snow,
    flame: FX_PRESETS.fire,
    treeDensity: 1,
    relicDensity: 0,
    relicSize: 1.2,
    relicMinDistance: 14,
    campfireRate: 0.1,
    fog: 0.55,
    timeOfDay: 10,
    dayLength: 240,
    viewDistance: 5,
  };
  return cached;
}
