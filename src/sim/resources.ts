// Resources: deposits on the map, what each village gathers, and its store.
//
// Stone, iron, gold and silver lie in deposits, mostly at the foot of the
// mountains. Each holds a fixed amount and runs dry as it is worked.
// Some deposits are known from the start; the rest are found by prospectors,
// who may also turn up fresh veins after a deposit runs dry. Wood comes from
// the forest tiles a village has claimed and never runs out.

import { CONFIG } from '../config';
import { Rng } from './rng';
import { Tile, isWalkable } from './tiles';
import type { Sim, Village } from './sim';
import { CAMP_ID_BASE, claimed, storeSpot, workSites } from './sites';
import { sameLand } from './land';

export type Ore = 'stone' | 'iron' | 'gold' | 'silver' | 'copper' | 'coal';
/** Goods from the pastures: wool from sheep, leather from cattle, and horses broken in for riding and carrying. */
export type HerdGood = 'wool' | 'leather' | 'horses';
/** Steel: forged from iron and coal (or charcoal) at a steel forge. */
export type Made = 'steel';
export type Good = 'wood' | Ore | HerdGood | Made;
export const GOODS: Good[] = ['wood', 'stone', 'iron', 'gold', 'silver', 'copper', 'coal', 'steel', 'wool', 'leather', 'horses'];
export const ORES: Ore[] = ['stone', 'iron', 'gold', 'silver', 'copper', 'coal'];

export type Store = Record<Good, number>;

export function emptyStore(): Store {
  return { wood: 0, stone: 0, iron: 0, gold: 0, silver: 0, copper: 0, coal: 0, steel: 0, wool: 0, leather: 0, horses: 0 };
}

export interface Deposit {
  id: number;
  kind: Ore;
  x: number;
  y: number;
  /** What is left to dig. */
  amount: number;
  /** What it held when found. */
  start: number;
  /** Hidden deposits exist but nobody knows of them yet. */
  found: boolean;
  /** Tick it ran dry, or -1 while it still has some left. */
  spentTick: number;
}

/** Who a village has working at what, this month. */
export interface Crew {
  /** Woodcutters, working the forest. */
  wood: number;
  /** People working each deposit, by deposit id. */
  sites: Map<number, number>;
}

export class ResourceSystem {
  deposits: Deposit[] = [];
  /** Per tile: deposit id, or 0. */
  readonly at: Int32Array;
  /** Goes up whenever a deposit appears, is found or runs dry, so drawing knows. */
  version = 0;
  private crews = new Map<number, Crew>();
  private nextId = 1;
  private rng: Rng;

  constructor(private sim: Sim, seed: number) {
    const { width, height } = sim.world;
    this.at = new Int32Array(width * height);
    // Its own random stream, so the rest of the history doesn't shift.
    this.rng = new Rng((seed ^ 0x5bd1e995) >>> 0);
    this.place();
  }

  /** Lay deposits on the map when the world is made. */
  private place(): void {
    const r = CONFIG.resources;
    const { width: W, height: H } = this.sim.world;
    const foot: number[] = [];
    const open: number[] = [];
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      const t = this.sim.world.tiles[i] as Tile;
      if (!isWalkable(t)) continue;
      if (this.nearMountains(x, y)) foot.push(i);
      else if (t === Tile.Grassland || t === Tile.Desert) open.push(i);
    }
    const land = foot.length + open.length;
    // Metals lie in a few rich regions: some peoples will have plenty, others none, and must trade or fight for it.
    for (const kind of ORES) {
      const centres: number[] = [];
      const nRegions = Math.max(1, Math.round((land / 1000) * r.regionsPerThousandLand[kind]));
      for (let k = 0; k < nRegions && foot.length > 0; k++) centres.push(foot[this.rng.int(0, foot.length - 1)]);
      this.regions.set(kind, centres);
    }
    for (const kind of ORES) {
      const n = Math.round((land / 1000) * r.perThousandLand[kind]);
      const rich = foot.filter((i) => this.inRegion(kind, i % W, Math.floor(i / W)));
      for (let k = 0; k < n; k++) {
        // Stone also turns up on open rocky ground; metals only by the mountains, and only in their regions.
        // Iron is commoner: bog iron and ironstone lie on open ground anywhere.
        const pool = kind === 'stone' && this.rng.chance(r.stoneOnOpenGround) ? open : kind === 'stone' ? foot : kind === 'iron' && this.rng.chance(r.ironOnOpenGround) ? open : rich;
        const i = this.freeSpot(pool);
        if (i < 0) continue;
        this.add(kind, i % W, Math.floor(i / W), this.rng.chance(r.knownAtStart));
      }
    }
  }

  private nearMountains(x: number, y: number): boolean {
    const { world } = this.sim;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= world.width || ny >= world.height) continue;
      if (world.tiles[ny * world.width + nx] === Tile.Mountains) return true;
    }
    return false;
  }

  /** A tile from the pool with no deposit on or next to it, or -1. */
  private freeSpot(pool: number[]): number {
    const W = this.sim.world.width;
    for (let tries = 0; tries < 20 && pool.length > 0; tries++) {
      const i = pool[Math.floor(this.rng.next() * pool.length)];
      const x = i % W, y = Math.floor(i / W);
      let clear = true;
      for (let dy = -1; dy <= 1 && clear; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (this.at[(y + dy) * W + x + dx]) clear = false;
      }
      if (clear) return i;
    }
    return -1;
  }

  private add(kind: Ore, x: number, y: number, found: boolean): Deposit {
    const r = CONFIG.resources;
    const [lo, hi] = r.depositSize[kind];
    const amount = Math.round(lo + this.rng.next() * (hi - lo));
    const d: Deposit = { id: this.nextId++, kind, x, y, amount, start: amount, found, spentTick: -1 };
    this.deposits.push(d);
    this.at[y * this.sim.world.width + x] = d.id;
    this.version++;
    return d;
  }

  deposit(id: number): Deposit | undefined {
    return this.deposits.find((d) => d.id === id);
  }

  /** Known, unspent deposits on a village's land. */
  depositsOf(v: Village): Deposit[] {
    const W = this.sim.world.width;
    // Its own, and unclaimed ones a short way past its border: digging one there pushes the border out to it.
    const reach = v.claimRadius + CONFIG.resources.woodReachTiles;
    return this.deposits.filter((d) => {
      if (!d.found || d.spentTick >= 0) return false;
      const o = this.sim.owner[d.y * W + d.x];
      if (!sameLand(this.sim.world, v.x, v.y, d.x, d.y)) return false;
      if (o === v.id) return true;
      return o === 0 && Math.hypot(d.x - v.x, d.y - v.y) <= reach && sameLand(this.sim.world, v.x, v.y, d.x, d.y);
    });
  }

  crew(v: Village): Crew {
    return this.crews.get(v.id) ?? { wood: 0, sites: new Map() };
  }

  /** Forest tiles a village has claimed. */
  /** Forest tiles on a village's land. */
  /**
   * The woods a town's woodcutters can reach: forest on its own land, and
   * unclaimed forest a short walk beyond it on the same shore. As the near
   * woods are cut bare they walk further out.
   */
  forestTilesOf(v: Village): number[] {
    const sim = this.sim;
    const world = sim.world;
    const W = world.width;
    const R = v.claimRadius + CONFIG.resources.woodReachTiles;
    const out: number[] = [];
    for (let y = Math.max(0, v.y - R); y <= Math.min(world.height - 1, v.y + R); y++) {
      for (let x = Math.max(0, v.x - R); x <= Math.min(W - 1, v.x + R); x++) {
        const i = y * W + x;
        if (world.tiles[i] !== Tile.Forest) continue;
        const own = sim.owner[i];
        if (own !== 0 && own !== v.id) continue;
        // Woodcutters walk to their trees: none across the water, even on the town's own land.
        if (!sameLand(world, v.x, v.y, x, y)) continue;
        out.push(i);
      }
    }
    return out;
  }

  /**
   * Take timber from the forest, from the tiles nearest a point first. A tile
   * cut bare turns to open grassland with stumps on it.
   */
  fell(tiles: number[], x: number, y: number, amount: number): void {
    const world = this.sim.world;
    if (!world.wood || amount <= 0 || tiles.length === 0) return;
    const W = world.width;
    const sorted = [...tiles].sort((a, b) => Math.hypot((a % W) - x, Math.floor(a / W) - y) - Math.hypot((b % W) - x, Math.floor(b / W) - y));
    let left = amount;
    for (const i of sorted) {
      if (left <= 0) break;
      const take = Math.min(left, world.wood[i]);
      world.wood[i] -= take;
      left -= take;
      if (world.wood[i] <= 0.01) {
        world.wood[i] = 0;
        world.tiles[i] = Tile.Grassland;
        world.felled![i] = 1;
        this.felledTick.set(i, this.sim.tick);
        world.version = (world.version ?? 0) + 1;
      }
    }
  }

  /** When each felled tile was cut bare. */
  private felledTick = new Map<number, number>();

  /** Once a year: forests thicken again, and felled land nobody uses slowly goes back to forest. */
  regrow(): void {
    const world = this.sim.world;
    if (!world.wood) return;
    const f = CONFIG.forests;
    for (let i = 0; i < world.tiles.length; i++) {
      if (world.tiles[i] === Tile.Forest && world.wood[i] < f.woodPerTile) world.wood[i] = Math.min(f.woodPerTile, world.wood[i] + f.regrowPerYear);
    }
    const used = claimed(this.sim);
    for (const [i, t] of this.felledTick) {
      if (world.tiles[i] !== Tile.Grassland || used.has(i)) continue;
      // A town replants the cut-over ground it holds and doesn't use as woodlots; wild land takes far longer to come back.
      const own = this.sim.owner[i] !== 0;
      const years = own ? f.replantYears : f.regrowAfterYears;
      if (this.sim.tick - t < years * CONFIG.time.ticksPerYear || !this.rng.chance(own ? f.replantChancePerYear : f.regrowChancePerYear)) continue;
      world.tiles[i] = Tile.Forest;
      world.wood[i] = f.woodPerTile * 0.3;
      world.felled![i] = 0;
      this.felledTick.delete(i);
      world.version = (world.version ?? 0) + 1;
    }
  }

  forestOf(v: Village): number {
    return this.forestTilesOf(v).length;
  }

  /** One month of gathering for a village: share out the workers, dig, carry home. */
  monthly(v: Village): void {
    const r = CONFIG.resources;
    const months = CONFIG.time.ticksPerYear;
    // Woodcutters and miners hide while a battle is near.
    const people = Math.floor(v.population * r.gatherShare * (1 - v.alarm));
    const crew: Crew = { wood: 0, sites: new Map() };
    this.crews.set(v.id, crew);
    if (people <= 0) return;

    // A deposit is worked once the village has built a quarry or mine on it.
    const sites = this.depositsOf(v).filter((d) => v.store[d.kind] < this.cap(v, d.kind) && this.sim.buildings.worked(v, d.id));
    // Woodcutters keep cutting even with a full store (it is never wasted for long: huts use it).
    const forest = this.forestOf(v);
    // Wood takes the biggest share; each deposit gets an equal part of the rest.
    const woodWeight = forest > 0 ? r.woodWeight : 0;
    const total = woodWeight + sites.length;
    if (total <= 0) return;
    crew.wood = Math.min(forest * r.woodcuttersPerForest, this.woodcutterRoom(v), Math.round((people * woodWeight) / total));
    let left = people - crew.wood;
    for (const d of sites) {
      // A bigger quarry or mine takes more hands.
      const n = Math.min(r.workersPerDeposit * this.sim.buildings.pitLevel(v, d.id), Math.ceil(left / Math.max(1, sites.length)), left);
      if (n <= 0) break;
      crew.sites.set(d.id, n);
      left -= n;
    }

    this.fitHorseCart(v);
    // Far camps lose working time to the cart going back and forth to town.
    const haul = new Map<number, number>();
    for (const s of workSites(this.sim, v)) if (s.kind !== 'hunt') haul.set(s.depositId, this.haulShare(v, s.x, s.y));
    const camp = 1 + CONFIG.buildings.campBonus * this.sim.buildings.gain(v, 'camp') + CONFIG.works.sawmillWood * this.sim.buildings.gain(v, 'sawmill') + CONFIG.works.smithyGather * this.sim.buildings.gain(v, 'smithy');
    // Each camp's woodcutters lose their own share to hauling.
    const woodSites = [...haul.entries()].filter(([id]) => id === 0 || id <= CAMP_ID_BASE);
    const woodHaul = woodSites.length > 0 ? woodSites.reduce((a, [, h]) => a + h, 0) / woodSites.length : 1;
    const cut = (crew.wood * r.yieldPerWorker.wood * camp * this.toolGain(v) * woodHaul) / months;
    v.store.wood = Math.min(this.cap(v, 'wood'), v.store.wood + cut);
    // The trees nearest the camps come down first (by hand, nearest the town).
    const camps = this.sim.buildings.peek(v)?.campAt ?? [];
    const W = this.sim.world.width;
    if (camps.length === 0) this.fell(this.forestTilesOf(v), v.x, v.y, cut);
    else for (const t of camps) this.fell(this.forestTilesOf(v), t % W, Math.floor(t / W), cut / camps.length);
    for (const [id, n] of crew.sites) {
      const d = this.deposit(id)!;
      // Better tools from the smithy; a smelter gets more iron out of the same ore.
      const tools = 1 + CONFIG.works.smithyGather * this.sim.buildings.gain(v, 'smithy') + (d.kind === 'iron' || d.kind === 'copper' ? CONFIG.works.smelterIron * this.sim.buildings.gain(v, 'smelter') * (v.store.coal >= 1 ? 1 + CONFIG.works.coalHeat : 1) : 0);
      const dug = Math.min(d.amount, (n * r.yieldPerWorker[d.kind] * (haul.get(id) ?? 1) * tools * this.toolGain(v) * this.pitGain(v, id)) / months);
      d.amount -= dug;
      v.store[d.kind] = Math.min(this.cap(v, d.kind), v.store[d.kind] + dug);
      if (d.amount <= 0.001) {
        d.amount = 0;
        d.spentTick = this.sim.tick;
        this.version++;
        this.sim.emit({ kind: 'depositSpent', tick: this.sim.tick, villageName: v.name, ore: d.kind });
      }
    }
  }

  /** Share of the work that reaches the store from a camp this far out: less for far camps, more with a horse team. */
  haulShare(v: Village, x: number, y: number): number {
    const h = CONFIG.haul;
    const [sx, sy] = storeSpot(this.sim, v);
    const far = Math.max(0, Math.hypot(x - sx, y - sy) - h.freeTiles);
    // A paved road out to the camp, or a worn track, speeds the cart too.
    const road = this.sim.trade.roadSpeed((x + sx) / 2, (y + sy) / 2);
    const loss = (far * h.lossPerTile * (v.horseCart ? h.horseLossShare : 1)) / road;
    return Math.max(h.minShare, 1 - loss);
  }

  /** A village with horses to spare puts a team in front of its haul carts. */
  private fitHorseCart(v: Village): void {
    const h = CONFIG.haul;
    if (v.horseCart || v.store.horses < h.horsesForCart + 1 || v.store.wood < h.woodForCart) return;
    v.store.horses -= h.horsesForCart;
    v.store.wood -= h.woodForCart;
    v.horseCart = true;
    this.sim.emit({ kind: 'roadNews', tick: this.sim.tick, text: `${v.name} put horses to its haul carts, and timber and ore came in from the camps faster.` });
  }

  /** Most of a good a village can keep. */
  cap(v: Village, g: Good): number {
    const r = CONFIG.resources;
    // A storehouse holds more of everything, and more again each time it is enlarged.
    const B = this.sim.buildings;
    const house = 1 + CONFIG.buildings.storehouseExtraPerLevel * Math.min(CONFIG.storage.bonusLevels, B.level(v, 'storehouse')) + CONFIG.works.warehouseCap * B.gain(v, 'warehouse');
    return (r.storeBase[g] + Math.min(v.population, B.goodsRoom(v)) * r.storePerPerson[g]) * house;
  }

  /**
   * Once a year: tools wear out and are replaced. Every worker needs a little iron a year for
   * axes, picks and ploughshares, or more copper for bronze ones where there is no iron.
   * Sets the share of the town working with metal tools.
   */
  private wearTools(v: Village): void {
    const r = CONFIG.resources;
    const need = v.population * r.toolWearPerPerson;
    if (need <= 0) return;
    const iron = Math.min(need, v.store.iron);
    v.store.iron -= iron;
    const copper = Math.min((need - iron) * r.bronzeToolWear, v.store.copper);
    v.store.copper -= copper;
    v.tools = Math.min(1, (iron + copper / r.bronzeToolWear) / need);
  }

  /** How many woodcutters the village's camps can take: a few by hand with no camp, more per camp and per level. */
  woodcutterRoom(v: Village): number {
    const r = CONFIG.resources;
    const camps = this.sim.buildings.camps(v);
    const hands = r.woodcuttersByHand + Math.floor(v.population * r.woodcuttersPerPerson);
    if (camps === 0) return hands;
    return hands + camps * r.woodcuttersPerCamp * Math.max(1, this.sim.buildings.level(v, 'camp'));
  }

  /** How much more each worker digs at an enlarged quarry or mine. */
  pitGain(v: Village, depositId: number): number {
    return 1 + CONFIG.resources.pitYieldPerLevel * (this.sim.buildings.pitLevel(v, depositId) - 1);
  }

  /** How much more the town's workers get done with metal tools. */
  toolGain(v: Village): number {
    return 1 + CONFIG.resources.metalToolsBonus * (v.tools ?? 0);
  }

  /** Once a year: prospectors search the village's land for new deposits. */
  yearly(): void {
    this.regrow();
    for (const v of this.sim.villages) this.wearTools(v);
    const r = CONFIG.resources;
    const W = this.sim.world.width;
    for (const v of this.sim.villages) {
      const tiles = this.sim.claims.get(v.id) ?? [];
      const chance = Math.min(r.prospectMaxChance * this.sim.notables.prospectGain(v), (v.population / 100) * r.prospectChancePer100People * this.sim.notables.prospectGain(v));
      if (!this.rng.chance(chance)) continue;
      // First, a deposit that was there all along.
      const hidden = this.deposits.find((d) => !d.found && d.spentTick < 0 && this.sim.owner[d.y * W + d.x] === v.id);
      if (hidden) {
        hidden.found = true;
        this.version++;
        this.sim.emit({ kind: 'depositFound', tick: this.sim.tick, villageName: v.name, ore: hidden.kind, fresh: false });
        continue;
      }
      // Otherwise, now and then, a fresh vein by the mountains.
      if (this.depositsOf(v).length >= r.enoughDeposits || !this.rng.chance(r.freshVeinShare)) continue;
      const foot = tiles.filter((i) => this.nearMountains(i % W, Math.floor(i / W)));
      const i = this.freeSpot(foot.length > 0 ? foot : tiles);
      if (i < 0) continue;
      let kind = this.pickOre();
      if (!this.inRegion(kind, i % W, Math.floor(i / W))) kind = 'stone';
      this.add(kind, i % W, Math.floor(i / W), true);
      this.sim.emit({ kind: 'depositFound', tick: this.sim.tick, villageName: v.name, ore: kind, fresh: true });
    }
    // Long-spent pits fade from the map.
    const before = this.deposits.length;
    this.deposits = this.deposits.filter((d) => {
      const gone = d.spentTick >= 0 && this.sim.tick - d.spentTick > r.spentPitYears * CONFIG.time.ticksPerYear;
      if (gone) this.at[d.y * W + d.x] = 0;
      return !gone;
    });
    if (this.deposits.length !== before) this.version++;
  }

  /** Centres of the rich regions of each ore. */
  private regions = new Map<Ore, number[]>();

  /** Is this tile inside one of the rich regions of an ore? (Stone is found everywhere.) */
  inRegion(kind: Ore, x: number, y: number): boolean {
    if (kind === 'stone') return true;
    const W = this.sim.world.width;
    const R = CONFIG.resources.regionTiles;
    return (this.regions.get(kind) ?? []).some((c) => Math.hypot((c % W) - x, Math.floor(c / W) - y) <= R);
  }

  private pickOre(): Ore {
    const w = CONFIG.resources.perThousandLand;
    let roll = this.rng.next() * ORES.reduce((s, k) => s + w[k], 0);
    for (const k of ORES) {
      roll -= w[k];
      if (roll <= 0) return k;
    }
    return 'stone';
  }

  forgetVillage(id: number): void {
    this.crews.delete(id);
  }
}
