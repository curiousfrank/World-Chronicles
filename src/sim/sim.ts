// The simulation: everything that changes over time.
// Pure logic: no drawing, no browser code. One tick = one in-game month.

import { CONFIG } from '../config';
import { Rng } from './rng';
import { generateWorld, tileAt, walkable, type World } from './world';
import { TILE_NAMES } from './tiles';
import { makePlaceName } from './names';

export interface Point {
  x: number;
  y: number;
}

export interface Band {
  id: number;
  /** Position in tiles (fractional while walking). */
  x: number;
  y: number;
  population: number;
  /** Tile path the band is walking along, ending at its chosen site. */
  path: Point[];
  ticksWalked: number;
}

export interface Village {
  id: number;
  name: string;
  color: string;
  /** Centre tile. */
  x: number;
  y: number;
  population: number;
  food: number;
  huts: number;
  /** 0-100, from food and recent deaths. */
  mood: number;
  foundedTick: number;
}

/** Things that happened this tick, for the UI (and later the Chronicle). */
export type SimEvent =
  | { kind: 'bandDropped'; tick: number; bandId: number; x: number; y: number; population: number }
  | { kind: 'bandJoined'; tick: number; bandId: number; villageId: number; population: number }
  | { kind: 'bandDiedOut'; tick: number; bandId: number }
  | { kind: 'villageFounded'; tick: number; villageId: number; bandId: number };

export class Sim {
  readonly world: World;
  readonly rng: Rng;
  tick = 0;
  bands: Band[] = [];
  villages: Village[] = [];
  events: SimEvent[] = [];
  private nextId = 1;
  private colorIndex = 0;

  constructor(seed: number) {
    this.world = generateWorld(seed);
    // A separate random stream from world generation, still fixed by the seed.
    this.rng = new Rng((seed ^ 0x9e3779b9) >>> 0);
  }

  get year(): number {
    return Math.floor(this.tick / CONFIG.time.ticksPerYear);
  }

  get month(): number {
    return this.tick % CONFIG.time.ticksPerYear;
  }

  // ---------------------------------------------------------------- player actions

  /**
   * Drop a band of people at a tile. Returns a reason string if it can't be
   * done (for example on water), or null on success.
   */
  dropBand(tx: number, ty: number, population: number = CONFIG.bands.dropSize): string | null {
    const x = Math.floor(tx);
    const y = Math.floor(ty);
    if (!walkable(this.world, x, y)) {
      return `People can't live on ${TILE_NAMES[tileAt(this.world, x, y)]}. Pick land.`;
    }
    const band: Band = { id: this.nextId++, x: x + 0.5, y: y + 0.5, population, path: [], ticksWalked: 0 };
    this.events.push({ kind: 'bandDropped', tick: this.tick, bandId: band.id, x, y, population });

    // Dropped right next to a village: join it straight away.
    const near = this.nearestVillage(x, y);
    if (near && dist(near, { x, y }) <= CONFIG.bands.joinVillageRadius) {
      this.joinVillage(band, near);
      return null;
    }

    band.path = this.planRoute({ x, y });
    this.bands.push(band);
    return null;
  }

  // ---------------------------------------------------------------- the tick

  step(): void {
    this.events = [];
    this.updateBands();
    this.tick++;
  }

  private updateBands(): void {
    const speed = CONFIG.bands.walkTilesPerTick;
    for (const band of [...this.bands]) {
      band.ticksWalked++;
      // Walk along the path.
      let budget: number = speed;
      while (budget > 0 && band.path.length > 0) {
        const next = band.path[0];
        const tx = next.x + 0.5;
        const ty = next.y + 0.5;
        const d = Math.hypot(tx - band.x, ty - band.y);
        if (d <= budget) {
          band.x = tx;
          band.y = ty;
          band.path.shift();
          budget -= d;
        } else {
          band.x += ((tx - band.x) / d) * budget;
          band.y += ((ty - band.y) / d) * budget;
          budget = 0;
        }
      }
      const arrived = band.path.length === 0;
      if (arrived || band.ticksWalked >= CONFIG.bands.maxWalkTicks) {
        this.settle(band);
      }
    }
  }

  private settle(band: Band): void {
    this.bands = this.bands.filter((b) => b !== band);
    const tx = Math.floor(band.x);
    const ty = Math.floor(band.y);

    // Too small to found a village: join the nearest one, or die out.
    if (band.population < CONFIG.bands.minSettleSize) {
      const near = this.nearestVillage(tx, ty);
      if (near) this.joinVillage(band, near);
      else this.events.push({ kind: 'bandDiedOut', tick: this.tick, bandId: band.id });
      return;
    }

    // Settled next to an existing village: join it rather than crowd it.
    const near = this.nearestVillage(tx, ty);
    if (near && dist(near, { x: tx, y: ty }) <= CONFIG.bands.joinVillageRadius) {
      this.joinVillage(band, near);
      return;
    }

    const colors = CONFIG.villages.colors;
    const village: Village = {
      id: this.nextId++,
      name: makePlaceName(this.rng, new Set(this.villages.map((v) => v.name))),
      color: colors[this.colorIndex++ % colors.length],
      x: tx,
      y: ty,
      population: band.population,
      food: 0,
      huts: 0,
      mood: 60,
      foundedTick: this.tick,
    };
    this.villages.push(village);
    this.events.push({ kind: 'villageFounded', tick: this.tick, villageId: village.id, bandId: band.id });
  }

  private joinVillage(band: Band, village: Village): void {
    village.population += band.population;
    this.bands = this.bands.filter((b) => b !== band);
    this.events.push({ kind: 'bandJoined', tick: this.tick, bandId: band.id, villageId: village.id, population: band.population });
  }

  // ---------------------------------------------------------------- helpers

  nearestVillage(x: number, y: number): Village | null {
    let best: Village | null = null;
    let bestD = Infinity;
    for (const v of this.villages) {
      const d = dist(v, { x, y });
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    return best;
  }

  /** Total food value of walkable land within the food radius of a tile. */
  siteFood(x: number, y: number): number {
    const r = CONFIG.bands.foodRadius;
    let sum = 0;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const t = tileAt(this.world, x + dx, y + dy);
        sum += CONFIG.tileFood[TILE_NAMES[t] as keyof typeof CONFIG.tileFood];
      }
    }
    return sum;
  }

  /**
   * Find the best site the band can walk to within its search range,
   * and the tile path to get there (breadth-first search over walkable tiles).
   * Sites next to other villages are skipped so bands spread out.
   */
  planRoute(start: Point): Point[] {
    const { width } = this.world;
    const range = CONFIG.bands.searchRange;
    const prev = new Map<number, number>();
    const startKey = start.y * width + start.x;
    prev.set(startKey, -1);
    const queue: Point[] = [start];
    let best = start;
    let bestScore = this.siteScore(start, start);

    while (queue.length > 0) {
      const p = queue.shift()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = { x: p.x + dx, y: p.y + dy };
        const key = n.y * width + n.x;
        if (prev.has(key) || !walkable(this.world, n.x, n.y)) continue;
        if (Math.abs(n.x - start.x) > range || Math.abs(n.y - start.y) > range) continue;
        prev.set(key, p.y * width + p.x);
        queue.push(n);
        const score = this.siteScore(n, start);
        if (score > bestScore) {
          bestScore = score;
          best = n;
        }
      }
    }

    // Rebuild the path from the start to the best site.
    const path: Point[] = [];
    let key = best.y * width + best.x;
    while (key !== startKey && key !== -1) {
      path.unshift({ x: key % width, y: Math.floor(key / width) });
      key = prev.get(key)!;
    }
    return path;
  }

  private siteScore(p: Point, start: Point): number {
    const near = this.nearestVillage(p.x, p.y);
    if (near && dist(near, p) <= CONFIG.bands.joinVillageRadius * 2) return -Infinity;
    // Mostly food, with a small preference for not walking too far.
    return this.siteFood(p.x, p.y) - dist(p, start) * 0.3;
  }
}

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
