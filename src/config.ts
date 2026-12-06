// Every tuning number for the game lives here.
// Change a number here to change how the game behaves.

export const CONFIG = {
  world: {
    width: 96,
    height: 96,
    // Height noise: bigger scale = bigger, smoother landmasses.
    heightScale: 28,
    heightOctaves: 4,
    // How strongly the map edges are pushed down into ocean (island shape).
    edgeFalloff: 0.7,
    // Height thresholds (height runs roughly 0..1 after falloff).
    waterLevel: 0.33,
    mountainLevel: 0.78,
    // Moisture noise decides desert / grassland / forest on land.
    moistureScale: 22,
    moistureOctaves: 3,
    desertBelow: 0.36,
    forestAbove: 0.6,
  },

  // Food each land tile gives per year (used from step 4).
  tileFood: {
    water: 0,
    grassland: 3,
    forest: 2,
    desert: 0.5,
    mountains: 0,
  },

  time: {
    ticksPerYear: 12, // 1 tick = 1 in-game month
    normalTicksPerSecond: 2,
    fastTicksPerSecond: 12,
  },

  view: {
    minTilePx: 3,
    maxTilePx: 48,
    zoomStep: 1.15,
  },
} as const;
