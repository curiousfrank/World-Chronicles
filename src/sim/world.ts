// World generation. Pure simulation code: no drawing, no browser APIs.

import { createNoise2D } from 'simplex-noise';
import { CONFIG } from '../config';
import { Rng } from './rng';
import { Tile, isWalkable } from './tiles';

export interface World {
  seed: number;
  width: number;
  height: number;
  /** Row-major tile grid: tiles[y * width + x]. */
  tiles: Uint8Array;
}

type Noise2D = (x: number, y: number) => number;

/** Layered noise in roughly [0, 1]. */
function fbm(noise: Noise2D, x: number, y: number, scale: number, octaves: number): number {
  let amp = 1;
  let freq = 1 / scale;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise(x * freq, y * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return (sum / norm + 1) / 2;
}

export function generateWorld(seed: number): World {
  const c = CONFIG.world;
  const rng = new Rng(seed);
  const heightNoise = createNoise2D(() => rng.next());
  const moistureNoise = createNoise2D(() => rng.next());

  const { width, height } = c;
  const tiles = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Distance from centre, 0 in the middle and 1 at the edge midpoints.
      const nx = (x / (width - 1)) * 2 - 1;
      const ny = (y / (height - 1)) * 2 - 1;
      const dist = Math.min(1, Math.sqrt(nx * nx + ny * ny));

      let h = fbm(heightNoise, x, y, c.heightScale, c.heightOctaves);
      // Push the edges down so the map is an island with water all round.
      h = h + 0.25 - Math.pow(dist, 2) * c.edgeFalloff;

      let t: Tile;
      if (h < c.waterLevel) {
        t = Tile.Water;
      } else if (h > c.mountainLevel) {
        t = Tile.Mountains;
      } else {
        const m = fbm(moistureNoise, x, y, c.moistureScale, c.moistureOctaves);
        if (m < c.desertBelow) t = Tile.Desert;
        else if (m > c.forestAbove) t = Tile.Forest;
        else t = Tile.Grassland;
      }

      // Guarantee a ring of water at the very edge.
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) t = Tile.Water;

      tiles[y * width + x] = t;
    }
  }

  return { seed, width, height, tiles };
}

export function tileAt(world: World, x: number, y: number): Tile {
  if (x < 0 || y < 0 || x >= world.width || y >= world.height) return Tile.Water;
  return world.tiles[y * world.width + x] as Tile;
}

export function walkable(world: World, x: number, y: number): boolean {
  return isWalkable(tileAt(world, x, y));
}

/** Count of each tile type, used by checks and the summary. */
export function tileCounts(world: World): Record<number, number> {
  const counts: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const t of world.tiles) counts[t]++;
  return counts;
}
