// World generation. Pure simulation code: no drawing, no browser APIs.

import { createNoise2D } from 'simplex-noise';
import { EUROPE_BOUNDS, europeLand, rangeDistance } from './europe';
import { CONFIG } from '../config';
import { Rng } from './rng';
import { Tile, isWalkable } from './tiles';

export interface World {
  seed: number;
  width: number;
  height: number;
  /** Row-major tile grid: tiles[y * width + x]. */
  tiles: Uint8Array;
  type?: MapType;
  /** Standing timber on each forest tile; woodcutters fell it, and a tile cut bare turns to open grass. */
  wood?: Float32Array;
  /** Tiles where a forest was cut down (stumps are drawn there). */
  felled?: Uint8Array;
  /** Goes up whenever a tile changes (a forest felled or grown back), so drawing can rebuild the land. */
  version?: number;
}

type Noise2D = (x: number, y: number) => number;

/** The shape of the land: one big continent, a few continents with sea between, or many islands. */
export type MapType = 'continent' | 'continents' | 'islands' | 'europe';
export const MAP_TYPES: { id: MapType; name: string }[] = [
  { id: 'continent', name: 'One continent' },
  { id: 'continents', name: 'Several continents' },
  { id: 'islands', name: 'Islands' },
  { id: 'europe', name: 'Europe' },
];
/** The map type new worlds are made with (set from the toolbar). */
export const worldOptions: { type: MapType } = { type: 'continent' };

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

export function generateWorld(seed: number, type: MapType = worldOptions.type): World {
  const c = CONFIG.world;
  const rng = new Rng(seed);
  const heightNoise = createNoise2D(() => rng.next());
  const moistureNoise = createNoise2D(() => rng.next());
  // Several continents: three to six centres of land, kept apart so the sea runs between them,
  // and now and then a narrow neck of land joining two neighbours.
  const centres: [number, number][] = [];
  const bridges: [number, number, number, number][] = [];
  if (type === 'continents') {
    const want = 3 + Math.floor(rng.next() * 4);
    let gap = 0.66;
    for (let tries = 0; centres.length < want && tries < 600; tries++) {
      if (tries % 150 === 149) gap *= 0.9;
      const p: [number, number] = [(rng.next() * 2 - 1) * 0.65, (rng.next() * 2 - 1) * 0.65];
      if (centres.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) > gap)) centres.push(p);
    }
    for (let i = 0; i < centres.length; i++) {
      // Each continent may be joined to its nearest neighbour.
      let j = -1;
      let d = Infinity;
      for (let k = 0; k < centres.length; k++) {
        if (k === i) continue;
        const e = Math.hypot(centres[i][0] - centres[k][0], centres[i][1] - centres[k][1]);
        if (e < d) {
          d = e;
          j = k;
        }
      }
      if (j > i && rng.next() < 0.45) bridges.push([...centres[i], ...centres[j]]);
    }
  }
  const E = EUROPE_BOUNDS;

  const { width, height } = c;
  const tiles = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Distance from centre, 0 in the middle and 1 at the edge midpoints.
      const nx = (x / (width - 1)) * 2 - 1;
      const ny = (y / (height - 1)) * 2 - 1;
      const dist = Math.min(1, Math.sqrt(nx * nx + ny * ny));

      let h: number;
      if (type === 'islands') {
        // Small-scale noise, cut off well above the middle: many islands of all sizes.
        h = fbm(heightNoise, x, y, c.heightScale * 0.4, c.heightOctaves);
        h = h - 0.07 - Math.pow(dist, 6) * c.edgeFalloff;
      } else if (type === 'europe') {
        // Hand-traced coasts, roughened by noise; mountains along the great ranges.
        const wx = (fbm(moistureNoise, x + 911, y, 18, 3) - 0.5) * 1.6;
        const wy = (fbm(moistureNoise, x, y + 577, 18, 3) - 0.5) * 1.6;
        const lon = E.west + (x / (width - 1)) * (E.east - E.west) + wx;
        const lat = E.north - (y / (height - 1)) * (E.north - E.south) + wy;
        const n = fbm(heightNoise, x, y, c.heightScale * 0.6, c.heightOctaves);
        if (!europeLand(lon, lat)) h = c.waterLevel - 0.05;
        else {
          const r = rangeDistance(lon, lat);
          h = 0.5 + (n - 0.5) * 0.3 + Math.max(0, 1 - r / 1.6) * 0.4;
        }
      } else if (type === 'continents' && centres.length > 0) {
        // Land rises near any of the centres and falls away between them.
        let d = Infinity;
        for (const [cx, cy] of centres) d = Math.min(d, Math.hypot(nx - cx, ny - cy) / 0.37);
        h = fbm(heightNoise, x, y, c.heightScale * 0.75, c.heightOctaves);
        h = h + 0.36 - Math.pow(Math.min(1.5, d), 3) * 0.6 - Math.pow(dist, 6) * 0.4;
        // Necks of land between joined continents.
        for (const [ax, ay, bx, by] of bridges) {
          const dx = bx - ax;
          const dy = by - ay;
          const t = Math.max(0, Math.min(1, ((nx - ax) * dx + (ny - ay) * dy) / (dx * dx + dy * dy)));
          const off = Math.hypot(nx - ax - t * dx, ny - ay - t * dy);
          if (off < 0.05) h = Math.max(h, c.waterLevel + 0.04 + (0.05 - off) * 1.5);
        }
      } else {
        h = fbm(heightNoise, x, y, c.heightScale, c.heightOctaves);
        // Push the edges down so the map is an island with water all round.
        h = h + 0.25 - Math.pow(dist, 2) * c.edgeFalloff;
      }

      let t: Tile;
      if (h < c.waterLevel) {
        t = Tile.Water;
      } else if (h > c.mountainLevel + (type === 'islands' ? -0.12 : type === 'continents' ? 0.05 : 0)) {
        t = Tile.Mountains;
      } else {
        let m = fbm(moistureNoise, x, y, c.moistureScale, c.moistureOctaves);
        // Europe: dry in the south (the Sahara and Arabia), wooded in the north.
        if (type === 'europe') {
          const lat = E.north - (y / (height - 1)) * (E.north - E.south);
          m += (lat - 40) * 0.015 - (lat < 33 ? 0.25 : 0);
        }
        if (m < c.desertBelow) t = Tile.Desert;
        else if (m > c.forestAbove) t = Tile.Forest;
        else t = Tile.Grassland;
      }

      // Guarantee a ring of water at the very edge.
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) t = Tile.Water;

      tiles[y * width + x] = t;
    }
  }

  const wood = new Float32Array(width * height);
  for (let i = 0; i < tiles.length; i++) if (tiles[i] === Tile.Forest) wood[i] = CONFIG.forests.woodPerTile;
  return { seed, width, height, tiles, type, wood, felled: new Uint8Array(width * height), version: 0 };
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
