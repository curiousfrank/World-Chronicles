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
  /** Builder-months put into the hut under construction. */
  buildProgress: number;
  /** Fractional births carried over between months. */
  birthProgress: number;
  /** People who died this year (famine etc.), for mood. */
  deathsThisYear: number;
  /** Food made minus food eaten, per year, at the last update. */
  surplus: number;
  /** Food the village's land can give per year at most. */
  landFood: number;
  /** Highest population milestone reached (for the Chronicle later). */
  peakPopulation: number;
}

/** Things that happened this tick, for the UI (and later the Chronicle). */
export type SimEvent =
  | { kind: 'bandDropped'; tick: number; bandId: number; x: number; y: number; population: number }
  | { kind: 'bandJoined'; tick: number; bandId: number; villageId: number; population: number }
  | { kind: 'bandDiedOut'; tick: number; bandId: number }
  | { kind: 'villageFounded'; tick: number; villageId: number; bandId: number }
  | { kind: 'famine'; tick: number; villageId: number; deaths: number }
  | { kind: 'villageDiedOut'; tick: number; villageId: number; name: string }
  | { kind: 'hutBuilt'; tick: number; villageId: number; huts: number };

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
    for (const v of [...this.villages]) this.updateVillage(v);
    this.tick++;
    if (this.tick % CONFIG.time.ticksPerYear === 0) {
      for (const v of this.villages) v.deathsThisYear = 0;
    }
  }

  /** People who can live in a village's huts. */
  housing(v: Village): number {
    return v.huts * CONFIG.huts.peoplePerHut;
  }

  /** Food a village makes per year right now. */
  foodProduced(v: Village): number {
    const e = CONFIG.economy;
    const workers = v.population * e.workingShare;
    return Math.min(v.landFood, workers * e.foodPerWorker);
  }

  /** One month of life in a village: eat, store, grow or starve, build, feel. */
  private updateVillage(v: Village): void {
    const e = CONFIG.economy;
    const months = CONFIG.time.ticksPerYear;

    // Food.
    const produced = this.foodProduced(v);
    const eaten = v.population * e.foodEatenPerPerson;
    v.surplus = produced - eaten;
    v.food += v.surplus / months;
    v.food = Math.min(v.food, v.population * e.foodEatenPerPerson * e.maxStoredYears);

    // Famine: when stores run out, some of the unfed die.
    if (v.food < 0) {
      const unfed = Math.min(v.population, (-v.food / e.foodEatenPerPerson) * months);
      const deaths = Math.min(v.population, Math.max(1, Math.round(unfed * e.famineDeathShare / months)));
      v.population -= deaths;
      v.deathsThisYear += deaths;
      v.food = 0;
      this.events.push({ kind: 'famine', tick: this.tick, villageId: v.id, deaths });
    }

    // Growth: only with food to spare and room in the huts.
    if (v.surplus > 0 && v.food > 0 && v.population < this.housing(v)) {
      v.birthProgress += (v.population * e.growthPerYear) / months;
      const births = Math.min(Math.floor(v.birthProgress), this.housing(v) - v.population);
      if (births > 0) {
        v.population += births;
        v.birthProgress -= births;
      }
    } else {
      v.birthProgress = 0;
    }
    v.peakPopulation = Math.max(v.peakPopulation, v.population);

    // Building: a new hut when nearly full and there is food to spare,
    // or whenever people have no roof at all.
    const h = CONFIG.huts;
    const crowded = v.population > this.housing(v);
    const nearlyFull = v.population >= this.housing(v) * h.buildWhenFullAbove;
    if (crowded || (nearlyFull && v.surplus > 0 && v.food > 0)) {
      v.buildProgress += v.population * h.builderShare;
      if (v.buildProgress >= h.workMonthsPerHut) {
        v.buildProgress -= h.workMonthsPerHut;
        v.huts++;
        this.events.push({ kind: 'hutBuilt', tick: this.tick, villageId: v.id, huts: v.huts });
      }
    } else {
      v.buildProgress = 0;
    }

    // Mood drifts toward a target set by food and recent deaths.
    const m = CONFIG.mood;
    const perPerson = v.population > 0 ? v.surplus / (v.population * e.foodEatenPerPerson) : 0;
    let target = m.base;
    target += perPerson >= 0 ? Math.min(m.surplusBonusMax, perPerson * 100) : -Math.min(m.shortageMax, -perPerson * 100);
    if (v.food <= 0 && v.surplus < 0) target -= m.shortageMax / 2;
    target -= (v.deathsThisYear / Math.max(1, v.population)) * m.deathPenaltyPerShare;
    target = Math.max(0, Math.min(100, target));
    v.mood += (target - v.mood) * m.changePerMonth;
    v.mood = Math.max(0, Math.min(100, v.mood));

    // Nobody left.
    if (v.population <= 0) {
      v.population = 0;
      this.villages = this.villages.filter((x) => x !== v);
      this.events.push({ kind: 'villageDiedOut', tick: this.tick, villageId: v.id, name: v.name });
    }
  }

  private updateBands(): void {
    const speed = CONFIG.bands.walkTilesPerTick;
    for (const band of [...this.bands]) {
      band.ticksWalked++;
      // Walk along the path.
      let budget = speed;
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
      food: band.population * CONFIG.economy.startingFoodPerPerson,
      huts: 0,
      mood: CONFIG.mood.start,
      foundedTick: this.tick,
      buildProgress: 0,
      birthProgress: 0,
      deathsThisYear: 0,
      surplus: 0,
      landFood: this.siteFood(tx, ty, CONFIG.economy.landRadius),
      peakPopulation: band.population,
    };
    this.villages.push(village);
    this.events.push({ kind: 'villageFounded', tick: this.tick, villageId: village.id, bandId: band.id });
  }

  private joinVillage(band: Band, village: Village): void {
    village.population += band.population;
    village.food += band.population * CONFIG.economy.startingFoodPerPerson;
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
  siteFood(x: number, y: number, r: number = CONFIG.bands.foodRadius): number {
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
