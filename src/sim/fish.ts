// Fish in the sea: shoals that turn up on open water, are fished out by the boats of the towns whose
// grounds they lie in, and turn up again somewhere else. Pure logic: no drawing, no browser code.

import { CONFIG } from '../config';
import type { Sim, Village } from './sim';
import { Tile } from './tiles';

export interface Shoal {
  /** Fish left, as food. */
  left: number;
  start: number;
}

export class FishSystem {
  /** Shoals by water tile. */
  shoals = new Map<number, Shoal>();
  private water: number[] = [];
  private waterFor: unknown = null;
  private inCache = new Map<number, { tick: number; key: number; tiles: number[] }>();
  private version = 0;

  constructor(private sim: Sim) {}

  private waterTiles(): number[] {
    const tiles = this.sim.world.tiles;
    if (this.waterFor !== tiles) {
      this.water = [];
      for (let i = 0; i < tiles.length; i++) if (tiles[i] === Tile.Water) this.water.push(i);
      this.waterFor = tiles;
    }
    return this.water;
  }

  /** Once a month: new shoals turn up on the open water, until the sea holds its usual share of them. */
  monthly(): void {
    const F = CONFIG.fish;
    const water = this.waterTiles();
    if (water.length === 0) return;
    const target = Math.ceil(water.length / F.waterPerShoal);
    // The first month the sea is stocked all at once.
    const n = this.shoals.size === 0 ? target : F.spawnPerMonth;
    const rng = this.sim.rng;
    for (let k = 0; k < n && this.shoals.size < target; k++) {
      const i = water[rng.int(0, water.length - 1)];
      if (this.shoals.has(i)) continue;
      const a = rng.int(F.minFish, F.maxFish);
      this.shoals.set(i, { left: a, start: a });
      this.version++;
    }
  }

  /** The shoals in a town's fishing grounds. */
  shoalsIn(v: Village): number[] {
    const c = this.inCache.get(v.id);
    const grounds = this.sim.fishingGrounds(v);
    if (c && c.key === this.version && c.tick === grounds.length) return c.tiles;
    const tiles = grounds.filter((i) => this.shoals.has(i));
    this.inCache.set(v.id, { tick: grounds.length, key: this.version, tiles });
    return tiles;
  }

  /** The town's boats bring in this much food, from the shoals in its grounds; a shoal fished out is gone. */
  take(v: Village, food: number): void {
    const tiles = this.shoalsIn(v);
    if (tiles.length === 0 || food <= 0) return;
    const each = food / tiles.length;
    for (const i of tiles) {
      const s = this.shoals.get(i);
      if (!s) continue;
      s.left -= each;
      if (s.left <= 0) {
        this.shoals.delete(i);
        this.version++;
      }
    }
  }
}
