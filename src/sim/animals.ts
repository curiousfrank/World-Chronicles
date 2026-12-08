// Animals: a few fixed animal grounds, each a herd that never leaves and can't be hunted out.
//
// There is no hunting. Four kinds of animal live on the land, each on its own kind of ground and
// each good for one thing no other gives: horses (mounts for riders and knights, and cart teams;
// never eaten), cattle (milk, leather, and oxen for the plough), sheep (wool for clothes and for
// sails) and pigs (meat, and salt pork for armies and besieged towns).
//
// A ground works like an ore deposit: whoever's land takes it in holds the herd. Pigs are kept from
// the start; the other kinds only once a nation knows Animal Husbandry and the town fences a pasture.
// A penned herd grows into its pens and gives its yield each year; a second ground of a kind doubles
// what a nation gets. A ground nobody holds stays wild and full, a prize for whoever settles or takes it.

import { CONFIG } from '../config';
import { Rng } from './rng';
import { Tile, isWalkable } from './tiles';
import type { Sim, Village } from './sim';

export type AnimalKind = 'horse' | 'cattle' | 'sheep' | 'pig';
export const ANIMALS: AnimalKind[] = ['horse', 'cattle', 'sheep', 'pig'];

export interface Herd {
  id: number;
  kind: AnimalKind;
  /** Where the herd is now (tile space), and where it was a month ago, for smooth drawing. */
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  /** Its ground: it grazes within a tile or two of here, and never leaves. */
  homeX: number;
  homeY: number;
  count: number;
  /** Head a wild ground holds (and goes back to when its keepers are gone). */
  start: number;
  /** The village whose pens this herd is kept in, or 0 for a wild herd. */
  tamedBy: number;
}

export class AnimalSystem {
  herds: Herd[] = [];
  /** Village and animal pairs already in the Chronicle: told once. */
  private told = new Set<string>();
  private nextId = 1;
  private rng: Rng;

  constructor(private sim: Sim, seed: number) {
    this.rng = new Rng((seed ^ 0x27d4eb2f) >>> 0);
    this.place();
  }

  /** Does this kind of animal's ground suit this tile? */
  likes(kind: AnimalKind, x: number, y: number): boolean {
    const { world } = this.sim;
    if (x < 2 || y < 2 || x >= world.width - 2 || y >= world.height - 2) return false;
    const t = world.tiles[y * world.width + x] as Tile;
    if (!isWalkable(t)) return false;
    switch (kind) {
      case 'horse':
        // Open grassland, away from woods and hills.
        return t === Tile.Grassland && !this.near(x, y, 2, Tile.Forest) && !this.near(x, y, 3, Tile.Mountains);
      case 'cattle':
        // Grassland by water.
        return t === Tile.Grassland && this.near(x, y, 3, Tile.Water);
      case 'sheep':
        // Hill pasture under the mountains.
        return t !== Tile.Desert && t !== Tile.Forest && this.near(x, y, 2, Tile.Mountains);
      case 'pig':
        // The forest edge: acorns and beech mast.
        return t === Tile.Forest && this.near(x, y, 1, Tile.Grassland);
    }
  }

  private near(x: number, y: number, r: number, tile: Tile): boolean {
    const { world } = this.sim;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < world.width && ny < world.height && world.tiles[ny * world.width + nx] === tile) return true;
    }
    return false;
  }

  /** Lay out the grounds, far apart, each on land its kind likes. */
  private place(): void {
    const a = CONFIG.animals;
    const { width: W, height: H } = this.sim.world;
    let land = 0;
    for (const t of this.sim.world.tiles) if (isWalkable(t as Tile)) land++;
    // Fewer grounds on a small world, never fewer than a couple of each.
    const scale = Math.min(1.3, Math.max(0.4, land / a.typicalLand));
    for (const kind of ANIMALS) {
      const n = Math.max(2, Math.round(a.grounds[kind] * scale));
      let placed = 0;
      for (let tries = 0; tries < 4000 && placed < n; tries++) {
        const x = this.rng.int(2, W - 3);
        const y = this.rng.int(2, H - 3);
        if (!this.likes(kind, x, y)) continue;
        if (this.herds.some((h) => Math.hypot(h.homeX - x, h.homeY - y) < a.groundApart)) continue;
        const size = a.groundSize[kind];
        this.herds.push({ id: this.nextId++, kind, x: x + 0.5, y: y + 0.5, prevX: x + 0.5, prevY: y + 0.5, homeX: x + 0.5, homeY: y + 0.5, count: size, start: size, tamedBy: 0 });
        placed++;
      }
    }
  }

  /** The village whose land takes in this ground (0 if none). */
  holder(h: Herd): number {
    return this.sim.owner[Math.floor(h.homeY) * this.sim.world.width + Math.floor(h.homeX)] ?? 0;
  }

  /** The grounds on a village's land, penned or not. */
  groundsOf(v: Village): Herd[] {
    return this.herds.filter((h) => this.holder(h) === v.id);
  }

  /** Grounds a nation holds, of one kind or all. */
  groundsOfCiv(civId: number, kind?: AnimalKind): Herd[] {
    const ids = new Set(this.sim.villagesOf(civId).map((v) => v.id));
    return this.herds.filter((h) => (!kind || h.kind === kind) && ids.has(this.holder(h)));
  }

  /** Can this village keep this herd now? Pigs from the start; the rest need husbandry and a pasture. */
  private canKeep(v: Village, h: Herd): boolean {
    if (h.kind === 'pig') return true;
    return this.sim.tech.knows(v.civId, 'husbandry') && this.sim.buildings.has(v, 'pasture');
  }

  /** Each month the herds graze about their grounds, and are penned by whoever holds them. */
  monthly(): void {
    const a = CONFIG.animals;
    for (const h of this.herds) {
      h.prevX = h.x;
      h.prevY = h.y;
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
        if (!isWalkable(this.sim.world.tiles[Math.floor(ny) * this.sim.world.width + Math.floor(nx)] as Tile)) continue;
        h.x = nx;
        h.y = ny;
        break;
      }
    }
    if (this.sim.tick % 3 === 0) for (const h of this.herds) this.settle(h);
  }

  /** Who keeps this herd now: penned by the town that holds its ground and can keep it, or wild. */
  private settle(h: Herd): void {
    const id = this.holder(h);
    const v = id ? this.sim.village(id) : undefined;
    const keeper = v && this.canKeep(v, h) ? v.id : 0;
    if (keeper === h.tamedBy) return;
    h.tamedBy = keeper;
    if (v && keeper) {
      const key = `${v.id}-${h.kind}`;
      if (!this.told.has(key)) {
        this.told.add(key);
        this.sim.emit({ kind: 'herdTamed', tick: this.sim.tick, villageName: v.name, animal: h.kind });
      }
    }
  }

  /** Head a penned herd can grow to: a pasture's pens hold more as it grows (pigs need none). */
  cap(h: Herd, v: Village | undefined): number {
    const a = CONFIG.animals;
    const base = a.groundSize[h.kind];
    if (!v) return base;
    const level = h.kind === 'pig' ? Math.max(1, this.sim.buildings.level(v, 'pasture') + 1) : Math.max(1, this.sim.buildings.level(v, 'pasture'));
    return Math.min(base * a.maxOverGround, base + (level - 1) * a.headPerPastureLevel);
  }

  /** Once a year: penned herds give their yield and grow into their pens; wild ones grow back to full. */
  yearly(): void {
    const a = CONFIG.animals;
    for (const h of this.herds) this.settle(h);
    for (const v of this.sim.villages) {
      for (const h of this.tamedOf(v)) {
        if (h.kind === 'sheep') v.store.wool = Math.min(this.sim.resources.cap(v, 'wool'), v.store.wool + h.count * a.woolPerSheep);
        if (h.kind === 'cattle') v.store.leather = Math.min(this.sim.resources.cap(v, 'leather'), v.store.leather + h.count * a.leatherPerCow);
        if (h.kind === 'horse') v.store.horses = Math.min(this.sim.resources.cap(v, 'horses'), v.store.horses + h.count * a.horsesPerHorse * (1 + CONFIG.works.stableBreed * this.sim.buildings.gain(v, 'stable')));
      }
    }
    for (const h of this.herds) {
      const growth = a.growthPerYear[h.kind];
      if (h.tamedBy) {
        const owner = this.sim.village(h.tamedBy);
        // A hungry town slaughters its stock (but never the last of the breeding herd).
        if (owner && owner.food <= 0 && owner.surplus < 0) h.count = Math.max(a.minHerd, h.count * (1 - CONFIG.buildings.hungryHerdLossPerYear));
        else h.count = Math.min(this.cap(h, owner), h.count * (1 + growth));
        continue;
      }
      h.count = Math.min(h.start, Math.max(a.minHerd, h.count) * (1 + growth));
    }
  }

  private ploughCache = { tick: -1, towns: new Set<number>() };

  /** Does this town plough with ox (or horse) teams? Heavy Plough, and among the towns nearest a kept cattle or horse ground. */
  ploughs(v: Village): boolean {
    if (this.ploughCache.tick !== this.sim.tick) {
      const towns = new Set<number>();
      const byCiv = new Map<number, Herd[]>();
      for (const h of this.herds) {
        if (!h.tamedBy || (h.kind !== 'cattle' && h.kind !== 'horse')) continue;
        const k = this.sim.village(h.tamedBy);
        if (!k || !this.sim.tech.knows(k.civId, 'heavyPlough')) continue;
        const l = byCiv.get(k.civId) ?? [];
        l.push(h);
        byCiv.set(k.civId, l);
      }
      for (const [civId, hs] of byCiv) {
        const vs = this.sim.villagesOf(civId);
        for (const h of hs) {
          const near = vs.filter((o) => !towns.has(o.id)).sort((a, b) => Math.hypot(a.x - h.homeX, a.y - h.homeY) - Math.hypot(b.x - h.homeX, b.y - h.homeY));
          for (const o of near.slice(0, CONFIG.animals.ploughTownsPerGround)) towns.add(o.id);
        }
      }
      this.ploughCache = { tick: this.sim.tick, towns };
    }
    return this.ploughCache.towns.has(v.id);
  }

  /** Grounds within this distance that no town holds yet. */
  freeGroundsNear(x: number, y: number, r: number): number {
    let n = 0;
    for (const h of this.herds) if (Math.hypot(h.homeX - x, h.homeY - y) <= r && this.holder(h) === 0) n++;
    return n;
  }

  forgetVillage(id: number): void {
    // Its herds go wild again, and fill their grounds.
    for (const h of this.herds) if (h.tamedBy === id) {
      h.tamedBy = 0;
      h.count = Math.max(h.count, h.start);
    }
  }

  /** A ground on the village's land that a pasture would let it pen (pigs need none). */
  tameable(v: Village): Herd | null {
    if (!this.sim.tech.knows(v.civId, 'husbandry')) return null;
    return this.groundsOf(v).find((h) => h.kind !== 'pig' && !h.tamedBy) ?? null;
  }

  /** Pen what the village can now keep (a pasture just built). */
  tame(v: Village): void {
    for (const h of this.groundsOf(v)) this.settle(h);
  }

  /** Herds kept by a village. */
  tamedOf(v: Village): Herd[] {
    return this.herds.filter((h) => h.tamedBy === v.id);
  }

  /** Food a year from a village's kept herds: milk and cheese, mutton, pork. */
  tameFood(v: Village): number {
    let n = 0;
    const dairy = 1 + CONFIG.works.dairy * this.sim.buildings.gain(v, 'dairy');
    for (const h of this.herds) if (h.tamedBy === v.id) n += h.count * (CONFIG.buildings.tameFood[h.kind] ?? 0) * (h.kind === 'cattle' || h.kind === 'sheep' ? dairy : 1);
    return n;
  }

  /** Food a year the village's livestock eat: penned herds (less what the pasture's grass gives) and stabled horses. */
  fodder(v: Village): number {
    const b = CONFIG.buildings;
    const graze = Math.min(0.8, b.grazeShare * this.sim.buildings.gain(v, 'pasture'));
    let n = 0;
    for (const h of this.herds) if (h.tamedBy === v.id) n += h.count * (b.fodder[h.kind] ?? 0) * (h.kind === 'pig' ? 1 : 1 - graze);
    return n + Math.max(0, v.store.horses) * b.storedHorseFodder;
  }
}
