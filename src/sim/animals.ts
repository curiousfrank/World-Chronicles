// Wild animals: herds that roam the island, grow back each year, and are hunted.
//
// Every herd lives on its kind of land (deer by forest edges, boar in the
// woods, cattle and horses on open grass, sheep and goats in the hills). It
// drifts about near its home ground, grows a little each year, and when big
// enough sends part of itself off to find new ground far from people.
// Villages hunt the herds within reach. Hunt a herd harder than it can grow
// and it shrinks; hunt it to nothing and it is gone. Wise chiefs take only
// what a herd can spare.

import { CONFIG } from '../config';
import { Rng } from './rng';
import { Tile, isWalkable } from './tiles';
import type { Sim, Village } from './sim';

export type AnimalKind = 'deer' | 'boar' | 'cattle' | 'horse' | 'sheep';
export const ANIMALS: AnimalKind[] = ['deer', 'boar', 'cattle', 'horse', 'sheep'];

export interface Herd {
  id: number;
  kind: AnimalKind;
  /** Where the herd is now (tile space), and where it was a month ago, for smooth drawing. */
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  /** Its home ground: it wanders within a few tiles of here. */
  homeX: number;
  homeY: number;
  count: number;
}

export interface Hunt {
  /** Hunters out this month, and the herds they are after. */
  hunters: number;
  herds: number[];
  /** Food a year the hunt brings in, at this month's rate. */
  food: number;
}

export class AnimalSystem {
  herds: Herd[] = [];
  private hunts = new Map<number, Hunt>();
  /** Village and animal pairs already in the Chronicle: told once. */
  private told = new Set<string>();
  private nextId = 1;
  private rng: Rng;

  constructor(private sim: Sim, seed: number) {
    this.rng = new Rng((seed ^ 0x27d4eb2f) >>> 0);
    this.place();
  }

  /** Does this kind of animal like this tile? */
  likes(kind: AnimalKind, x: number, y: number): boolean {
    const { world } = this.sim;
    if (x < 1 || y < 1 || x >= world.width - 1 || y >= world.height - 1) return false;
    const t = world.tiles[y * world.width + x] as Tile;
    if (!isWalkable(t)) return false;
    switch (kind) {
      case 'deer':
        return t === Tile.Grassland || t === Tile.Forest;
      case 'boar':
        return t === Tile.Forest;
      case 'cattle':
      case 'horse':
        return t === Tile.Grassland;
      case 'sheep':
        return t !== Tile.Desert && this.nearMountains(x, y, 2);
    }
  }

  private nearMountains(x: number, y: number, r: number): boolean {
    const { world } = this.sim;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < world.width && ny < world.height && world.tiles[ny * world.width + nx] === Tile.Mountains) return true;
    }
    return false;
  }

  private place(): void {
    const a = CONFIG.animals;
    const { width: W, height: H } = this.sim.world;
    let land = 0;
    for (const t of this.sim.world.tiles) if (isWalkable(t as Tile)) land++;
    for (const kind of ANIMALS) {
      const n = Math.round((land / 1000) * a.herdsPerThousandLand[kind]);
      for (let k = 0; k < n; k++) {
        for (let tries = 0; tries < 40; tries++) {
          const x = this.rng.int(1, W - 2);
          const y = this.rng.int(1, H - 2);
          if (!this.likes(kind, x, y) || this.crowded(x, y)) continue;
          this.add(kind, x, y, this.rng.int(a.herdSize[kind][0], a.herdSize[kind][1]));
          break;
        }
      }
    }
  }

  private crowded(x: number, y: number): boolean {
    return this.herds.some((h) => Math.abs(h.homeX - x) < 4 && Math.abs(h.homeY - y) < 4);
  }

  private add(kind: AnimalKind, x: number, y: number, count: number): Herd {
    const h: Herd = { id: this.nextId++, kind, x: x + 0.5, y: y + 0.5, prevX: x + 0.5, prevY: y + 0.5, homeX: x + 0.5, homeY: y + 0.5, count };
    this.herds.push(h);
    return h;
  }

  hunt(v: Village): Hunt {
    return this.hunts.get(v.id) ?? { hunters: 0, herds: [], food: 0 };
  }

  /** Herds within a village's hunting grounds. */
  herdsNear(v: Village): Herd[] {
    const r = v.claimRadius + CONFIG.animals.huntBeyondClaimTiles;
    return this.herds.filter((h) => Math.hypot(h.x - v.x - 0.5, h.y - v.y - 0.5) <= r);
  }

  /** Each month: herds drift about, and every village hunts. */
  monthly(): void {
    const a = CONFIG.animals;
    for (const h of this.herds) {
      h.prevX = h.x;
      h.prevY = h.y;
      // Far from home (a young herd moving to new ground): walk straight there.
      const fx = h.homeX - h.x;
      const fy = h.homeY - h.y;
      const far = Math.hypot(fx, fy);
      if (far > a.rangeTiles) {
        const step = Math.min(far, a.migrateTilesPerMonth);
        h.x += (fx / far) * step;
        h.y += (fy / far) * step;
        continue;
      }
      // Otherwise a random amble near home, onto land it likes.
      for (let tries = 0; tries < 4; tries++) {
        const ang = this.rng.next() * Math.PI * 2;
        let nx = h.x + Math.cos(ang) * a.wanderTilesPerMonth;
        let ny = h.y + Math.sin(ang) * a.wanderTilesPerMonth;
        const dx = nx - h.homeX;
        const dy = ny - h.homeY;
        const d = Math.hypot(dx, dy);
        if (d > a.rangeTiles) {
          nx = h.homeX + (dx / d) * a.rangeTiles;
          ny = h.homeY + (dy / d) * a.rangeTiles;
        }
        if (!this.likes(h.kind, Math.floor(nx), Math.floor(ny))) continue;
        h.x = nx;
        h.y = ny;
        break;
      }
    }
    const months = CONFIG.time.ticksPerYear;
    for (const v of this.sim.villages) {
      const near = this.herdsNear(v).filter((h) => h.count >= 1);
      const hunters = near.length > 0 ? Math.max(1, Math.floor(v.population * a.huntShare)) : 0;
      const hunt: Hunt = { hunters, herds: near.map((h) => h.id), food: 0 };
      this.hunts.set(v.id, hunt);
      if (hunters === 0) continue;
      // Hunters go after the biggest herds first.
      near.sort((p, q) => q.count - p.count || p.id - q.id);
      let catchLeft = (hunters * a.killsPerHunterPerYear) / months;
      const chief = this.sim.chiefOf(v);
      const careful = chief?.trait === 'wise';
      for (const h of near) {
        if (catchLeft <= 0) break;
        // A careful hunt leaves enough to grow back.
        const spare = careful ? (h.count * a.growthPerYear[h.kind]) / months : h.count;
        const take = Math.min(catchLeft, spare, h.count);
        if (take <= 0) continue;
        h.count -= take;
        catchLeft -= take;
        hunt.food += take * a.foodPerAnimal[h.kind] * months;
      }
    }
    // Herds hunted to nothing are gone.
    const gone = this.herds.filter((h) => h.count < a.minHerd);
    if (gone.length) {
      for (const h of gone) {
        const v = this.sim.nearestVillage(Math.floor(h.x), Math.floor(h.y));
        const key = `${v?.id}-${h.kind}`;
        if (!v || this.told.has(key)) continue;
        this.told.add(key);
        this.sim.emit({ kind: 'herdHuntedOut', tick: this.sim.tick, villageName: v.name, animal: h.kind });
      }
      this.herds = this.herds.filter((h) => h.count >= a.minHerd);
    }
  }

  /** Once a year: herds grow, and big ones split to find new ground away from people. */
  yearly(): void {
    const a = CONFIG.animals;
    const born: Herd[] = [];
    for (const h of this.herds) {
      const max = a.herdSize[h.kind][1] * a.maxOverStart;
      h.count = Math.min(max, h.count * (1 + a.growthPerYear[h.kind]));
      if (h.count < max * 0.9 || this.herds.length + born.length >= a.maxHerds) continue;
      // Half the herd sets off for fresh ground nobody is living on.
      for (let tries = 0; tries < 12; tries++) {
        const ang = this.rng.next() * Math.PI * 2;
        const d = a.splitTiles[0] + this.rng.next() * (a.splitTiles[1] - a.splitTiles[0]);
        const x = Math.floor(h.homeX + Math.cos(ang) * d);
        const y = Math.floor(h.homeY + Math.sin(ang) * d);
        if (!this.likes(h.kind, x, y) || this.crowded(x, y)) continue;
        const v = this.sim.nearestVillage(x, y);
        if (v && Math.hypot(v.x - x, v.y - y) < a.wildTilesFromVillage) continue;
        const half = Math.floor(h.count / 2);
        h.count -= half;
        born.push({ id: this.nextId++, kind: h.kind, x: h.x, y: h.y, prevX: h.x, prevY: h.y, homeX: x + 0.5, homeY: y + 0.5, count: half });
        break;
      }
    }
    this.herds.push(...born);
  }

  forgetVillage(id: number): void {
    this.hunts.delete(id);
  }
}
