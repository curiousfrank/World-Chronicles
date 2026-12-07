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
import { pastureSpot } from './sites';
import { sameLand } from './land';
import type { Walker } from './nav';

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
  /** The village whose pasture this herd lives in, or 0 for a wild herd. */
  tamedBy: number;
}

export interface Hunt {
  /** Hunters out this month, and the herds they are after. */
  hunters: number;
  herds: number[];
  /** Food a year the hunt brings in, at this month's rate. */
  food: number;
}

/** Where in the pasture each kind is penned, so herds don't stand on each other. */
const PEN_OFFSET: Record<string, [number, number]> = { cattle: [-0.35, -0.3], sheep: [0.35, -0.3], horse: [0, 0.4] };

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
    const h: Herd = { id: this.nextId++, kind, x: x + 0.5, y: y + 0.5, prevX: x + 0.5, prevY: y + 0.5, homeX: x + 0.5, homeY: y + 0.5, count, tamedBy: 0 };
    this.herds.push(h);
    return h;
  }

  hunt(v: Village): Hunt {
    return this.hunts.get(v.id) ?? { hunters: 0, herds: [], food: 0 };
  }

  /** Herds within a village's hunting grounds. */
  herdsNear(v: Village): Herd[] {
    const r = v.claimRadius + CONFIG.animals.huntBeyondClaimTiles;
    // Only herds on the village's own land: hunters don't swim.
    return this.herds.filter((h) => !h.tamedBy && Math.hypot(h.x - v.x - 0.5, h.y - v.y - 0.5) <= r && sameLand(this.sim.world, v.x, v.y, Math.floor(h.x), Math.floor(h.y)));
  }

  /** Each month: herds drift about, and every village hunts. */
  monthly(): void {
    const a = CONFIG.animals;
    for (const h of this.herds) {
      h.prevX = h.x;
      h.prevY = h.y;
      // Far from home (a young herd moving to new ground): walk straight there.
      // Tamed herds stay in their pasture.
      if (h.tamedBy) {
        // The pasture moves out as the town grows; the herd goes with it.
        const owner = this.sim.village(h.tamedBy);
        const spot = owner ? pastureSpot(this.sim, owner) : null;
        if (spot) {
          const [ox, oy] = PEN_OFFSET[h.kind] ?? [0, 0];
          h.homeX = spot[0] + ox;
          h.homeY = spot[1] + oy;
        }
        // Driven to the pen (newly penned, or the pen moved) by the land way round; once in it, they mill about.
        if (Math.hypot(h.homeX - h.x, h.homeY - h.y) > 1) {
          if (this.sim.nav.step(h as unknown as Walker, h.homeX, h.homeY, a.migrateTilesPerMonth, {}, 0.8) !== 'stuck') continue;
        }
        const a2 = this.rng.next() * Math.PI * 2;
        h.x = h.homeX + Math.cos(a2) * 0.15;
        h.y = h.homeY + Math.sin(a2) * 0.15;
        continue;
      }
      const fx = h.homeX - h.x;
      const fy = h.homeY - h.y;
      const far = Math.hypot(fx, fy);
      if (far > a.rangeTiles) {
        // A herd moving to new ground walks round water and rock, never over it; with no way there, it stays.
        if (this.sim.nav.step(h as unknown as Walker, h.homeX, h.homeY, a.migrateTilesPerMonth, {}, a.rangeTiles) === 'stuck') {
          h.homeX = h.x;
          h.homeY = h.y;
        }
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
      // People who know how to keep herds leave wild horses be: they are worth more broken in than eaten.
      const keepers = this.sim.tech.knows(v.civId, 'husbandry');
      const near = this.herdsNear(v).filter((h) => h.count >= 1 && !(keepers && h.kind === 'horse'));
      const hunters = near.length > 0 ? Math.max(1, Math.floor(v.population * a.huntShare)) : 0;
      const hunt: Hunt = { hunters, herds: near.map((h) => h.id), food: 0 };
      this.hunts.set(v.id, hunt);
      if (hunters === 0) continue;
      // Hunters go after the biggest herds first.
      near.sort((p, q) => q.count - p.count || p.id - q.id);
      const lodge = 1 + CONFIG.buildings.lodgeBonus * this.sim.buildings.gain(v, 'lodge');
      let catchLeft = (hunters * a.killsPerHunterPerYear * lodge) / months;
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
    // Pastures: what the penned herds give, and perhaps another kind of herd penned.
    for (const v of this.sim.villages) {
      if (!this.sim.buildings.has(v, 'pasture')) continue;
      for (const h of this.tamedOf(v)) {
        if (h.kind === 'sheep') v.store.wool = Math.min(this.sim.resources.cap(v, 'wool'), v.store.wool + h.count * a.woolPerSheep);
        if (h.kind === 'cattle') v.store.leather = Math.min(this.sim.resources.cap(v, 'leather'), v.store.leather + h.count * a.leatherPerCow);
        if (h.kind === 'horse') v.store.horses = Math.min(this.sim.resources.cap(v, 'horses'), v.store.horses + h.count * a.horsesPerHorse * (1 + CONFIG.works.stableBreed * this.sim.buildings.gain(v, 'stable')));
      }
      if (this.rng.next() < a.tameMoreChancePerYear) this.tame(v);
    }
    const born: Herd[] = [];
    this.wander(born);
    for (const h of this.herds) {
      if (h.tamedBy) {
        const owner = this.sim.village(h.tamedBy);
        // All the town's tamed animals share its pens: each herd grows only into the room the others leave.
        const others = owner ? this.tamedOf(owner).reduce((n, o) => n + (o === h ? 0 : o.count), 0) : 0;
        const cap = Math.max(CONFIG.animals.minTameHerd, (owner ? this.sim.buildings.pastureCap(owner) : CONFIG.buildings.pastureCapacity) - others);
        // Fed herds breed; a hungry village slaughters or loses its stock.
        if (owner && owner.food <= 0 && owner.surplus < 0) h.count = Math.max(CONFIG.animals.minTameHerd, h.count * (1 - CONFIG.buildings.hungryHerdLossPerYear));
        else h.count = Math.min(cap, h.count * (1 + CONFIG.buildings.tameGrowthPerYear));
        continue;
      }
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
        born.push({ id: this.nextId++, kind: h.kind, x: h.x, y: h.y, prevX: h.x, prevY: h.y, homeX: x + 0.5, homeY: y + 0.5, count: half, tamedBy: 0 });
        break;
      }
    }
    this.herds.push(...born);
  }

  /**
   * Now and then a new wild herd wanders in from beyond the known lands, so animals
   * hunted out near the towns are not gone for good: rarer kinds more likely.
   */
  private wander(born: Herd[]): void {
    const a = CONFIG.animals;
    if (this.herds.length >= a.maxHerds || !this.rng.chance(a.wanderInChancePerYear)) return;
    const wild = (k: string) => this.herds.filter((h) => !h.tamedBy && h.kind === k).length;
    // The scarcest kind, measured against how common it is meant to be.
    const kinds = ['deer', 'boar', 'cattle', 'horse', 'sheep'] as const;
    const kind = [...kinds].sort((p, q) => wild(p) / a.herdsPerThousandLand[p] - wild(q) / a.herdsPerThousandLand[q])[0];
    const W = this.sim.world.width;
    const H = this.sim.world.height;
    for (let tries = 0; tries < 40; tries++) {
      const x = Math.floor(this.rng.next() * W);
      const y = Math.floor(this.rng.next() * H);
      if (!this.likes(kind, x, y) || this.crowded(x, y)) continue;
      const v = this.sim.nearestVillage(x, y);
      if (v && Math.hypot(v.x - x, v.y - y) < a.wildTilesFromVillage) continue;
      const [lo, hi] = a.herdSize[kind];
      const count = Math.round(lo + this.rng.next() * (hi - lo) * 0.6);
      born.push({ id: this.nextId++, kind, x: x + 0.5, y: y + 0.5, prevX: x + 0.5, prevY: y + 0.5, homeX: x + 0.5, homeY: y + 0.5, count, tamedBy: 0 });
      return;
    }
  }

  forgetVillage(id: number): void {
    this.hunts.delete(id);
    // Its tamed herds go wild again.
    for (const h of this.herds) if (h.tamedBy === id) h.tamedBy = 0;
  }

  /** A wild herd near the village that could be penned and tamed (deer can't be). */
  tameable(v: Village): Herd | null {
    let best: Herd | null = null;
    const kept = new Set(this.tamedOf(v).map((h) => h.kind));
    // Herders range further than hunters: a wild herd within a few days' walk can be rounded up and driven home.
    const r = v.claimRadius + CONFIG.animals.tameReachTiles;
    for (const h of this.herds.filter((q) => !q.tamedBy && Math.hypot(q.x - v.x - 0.5, q.y - v.y - 0.5) <= r)) {
      if (h.kind === 'deer' || h.kind === 'boar' || kept.has(h.kind) || h.count < CONFIG.animals.minTameHerd) continue;
      // Cattle give the most; horses are kept for riding once a nation can.
      const score = CONFIG.animals.foodPerAnimal[h.kind] * h.count;
      if (!best || score > CONFIG.animals.foodPerAnimal[best.kind] * best.count) best = h;
    }
    return best;
  }

  /** Pen the best nearby herd in the village's new pasture. */
  tame(v: Village): void {
    const h = this.tameable(v);
    const spot = pastureSpot(this.sim, v);
    if (!h || !spot) return;
    // The pens hold only so many: a herd bigger than the room left is split, and the rest stay wild.
    const room = this.sim.buildings.pastureCap(v) - this.tamedOf(v).reduce((n, o) => n + o.count, 0);
    if (room < CONFIG.animals.minTameHerd) return;
    if (h.count > room) {
      const rest = h.count - room;
      h.count = room;
      this.herds.push({ ...h, id: this.nextId++, count: rest });
    }
    const [ox, oy] = PEN_OFFSET[h.kind] ?? [0, 0];
    const px = spot[0] + ox;
    const py = spot[1] + oy;
    h.tamedBy = v.id;
    // The herders drive them home to the pen (they walk there month by month).
    h.homeX = px;
    h.homeY = py;
    this.sim.emit({ kind: 'herdTamed', tick: this.sim.tick, villageName: v.name, animal: h.kind });
  }

  /** Herds living in a village's pastures. */
  tamedOf(v: Village): Herd[] {
    return this.herds.filter((h) => h.tamedBy === v.id);
  }

  /** Food a year from a village's tamed herds. */
  tameFood(v: Village): number {
    let n = 0;
    const dairy = 1 + CONFIG.works.dairy * this.sim.buildings.gain(v, 'dairy');
    for (const h of this.herds) if (h.tamedBy === v.id) n += h.count * (CONFIG.buildings.tameFood[h.kind] ?? 0) * (h.kind === 'horse' ? 1 : dairy);
    return n;
  }

  /** Food a year the village's livestock eat: penned herds (less what the pasture's grass gives) and stabled horses. */
  fodder(v: Village): number {
    const b = CONFIG.buildings;
    const graze = Math.min(0.8, b.grazeShare * this.sim.buildings.gain(v, 'pasture'));
    let n = 0;
    for (const h of this.herds) if (h.tamedBy === v.id) n += h.count * (b.fodder[h.kind] ?? 0) * (1 - graze);
    return n + Math.max(0, v.store.horses) * b.storedHorseFodder;
  }
}
