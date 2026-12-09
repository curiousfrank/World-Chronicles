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
  /** The fishing banks: each a list of water tiles. */
  banks: number[][] = [];
  /** Water tile -> the bank it lies on. */
  bankAt = new Map<number, number>();
  private bankTiles: number[] = [];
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
      this.placeBanks();
    }
    return this.water;
  }

  /** Lay out the fishing banks: a few patches of shallows off the coast, far apart. Fixed by the world. */
  private placeBanks(): void {
    const F = CONFIG.fish;
    const { width: W, height: H, tiles } = this.sim.world;
    this.banks = [];
    this.bankAt.clear();
    this.bankTiles = [];
    const want = Math.max(F.minBanks, Math.min(F.maxBanks, Math.round(this.water.length / F.waterPerBank)));
    // Shallows: water near land, but not a lake shut in by land on every side.
    const near = (x: number, y: number, r: number): boolean => {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        if (tiles[ny * W + nx] !== Tile.Water) return true;
      }
      return false;
    };
    const shallows = this.water.filter((i) => {
      const x = i % W, y = Math.floor(i / W);
      return x > 2 && y > 2 && x < W - 3 && y < H - 3 && near(x, y, F.bankCoast) && !near(x, y, 1);
    });
    // A fixed shuffle from the world itself, so the banks don't move with the random stream of history.
    let h = (this.water.length * 2654435761) >>> 0;
    const rnd = () => {
      h = (h ^ (h << 13)) >>> 0; h = (h ^ (h >>> 17)) >>> 0; h = (h ^ (h << 5)) >>> 0;
      return h / 4294967296;
    };
    const centres: { x: number; y: number }[] = [];
    for (let tries = 0; tries < shallows.length && centres.length < want && tries < 20000; tries++) {
      const i = shallows[Math.floor(rnd() * shallows.length)];
      const x = i % W, y = Math.floor(i / W);
      if (centres.some((c) => Math.hypot(c.x - x, c.y - y) < F.bankApart)) continue;
      centres.push({ x, y });
      const bank: number[] = [];
      const R = F.bankRadius;
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        if (dx * dx + dy * dy > R * R + 1) continue;
        const j = (y + dy) * W + x + dx;
        if (tiles[j] !== Tile.Water || this.bankAt.has(j)) continue;
        bank.push(j);
        this.bankAt.set(j, this.banks.length);
        this.bankTiles.push(j);
      }
      this.banks.push(bank);
    }
  }

  /** Once a month: shoals come back to the banks, slowly, and the odd thin shoal turns up out on the open sea. */
  monthly(): void {
    const F = CONFIG.fish;
    const water = this.waterTiles();
    if (water.length === 0) return;
    const rng = this.sim.rng;
    const first = this.shoals.size === 0;
    let onBanks = 0;
    for (const i of this.shoals.keys()) if (this.bankAt.has(i)) onBanks++;
    const bankTarget = Math.ceil(this.bankTiles.length * F.bankShare);
    const openTarget = Math.ceil(water.length / F.openWaterPerShoal);
    // The first month the sea is stocked all at once.
    for (let k = 0; k < (first ? bankTarget * 3 : F.bankRegrowPerMonth) && onBanks < bankTarget && this.bankTiles.length > 0; k++) {
      const i = this.bankTiles[rng.int(0, this.bankTiles.length - 1)];
      if (this.shoals.has(i)) continue;
      const a = rng.int(F.bankMinFish, F.bankMaxFish);
      this.shoals.set(i, { left: a, start: a });
      onBanks++;
      this.version++;
    }
    let open = this.shoals.size - onBanks;
    for (let k = 0; k < (first ? openTarget : F.openSpawnPerMonth) && open < openTarget; k++) {
      const i = water[rng.int(0, water.length - 1)];
      if (this.shoals.has(i) || this.bankAt.has(i)) continue;
      const a = rng.int(F.minFish, F.maxFish);
      this.shoals.set(i, { left: a, start: a });
      open++;
      this.version++;
    }
  }

  /** How many fishing banks lie in a town's grounds. */
  banksIn(v: Village): number {
    const seen = new Set<number>();
    for (const i of this.sim.fishingGrounds(v)) {
      const b = this.bankAt.get(i);
      if (b !== undefined) seen.add(b);
    }
    return seen.size;
  }

  /** Fishing banks within this many tiles of a spot (for settlers choosing land). */
  banksNear(x: number, y: number, r: number): number {
    this.waterTiles();
    const W = this.sim.world.width;
    let n = 0;
    for (const b of this.banks) {
      const i = b[0];
      if (i !== undefined && Math.hypot((i % W) - x, Math.floor(i / W) - y) <= r) n++;
    }
    return n;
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

  /**
   * A ship at sea puts out lines and nets: from a shoal within reach it hauls in up to `want`, fishing the shoal down
   * (a shoal fished out is gone). Returns what it caught.
   */
  fishAt(x: number, y: number, r: number, want: number): number {
    if (want <= 0) return 0;
    const W = this.sim.world.width;
    let best = -1;
    let bestLeft = 0;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const tx = cx + dx;
      const ty = cy + dy;
      if (tx < 0 || ty < 0 || tx >= W || ty >= this.sim.world.height) continue;
      const i = ty * W + tx;
      const sh = this.shoals.get(i);
      if (sh && sh.left > bestLeft) {
        best = i;
        bestLeft = sh.left;
      }
    }
    if (best < 0) return 0;
    const sh = this.shoals.get(best)!;
    const got = Math.min(want, sh.left);
    sh.left -= got;
    if (sh.left <= 0) {
      this.shoals.delete(best);
      this.version++;
    }
    return got;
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
