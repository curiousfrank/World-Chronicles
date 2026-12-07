// Everyday buildings: what a village builds once it knows how, and what each one does.
//
// Each technology unlocks a building. A village looks at what it lacks and
// what it can afford, picks one building at a time, pays for it out of its
// store, and its builders put it up over some months. Work buildings stand out
// at the land they use: the woodcutters' camp in the forest, a quarry or mine
// on its deposit, fields and a windmill on the grass, a pasture for a tamed
// herd, a hunting lodge at the forest edge. The granary and the market stand
// in town by the square.

import { CONFIG } from '../config';
import type { Sim, Village } from './sim';
import type { TechId } from './tech';
import type { Good } from './resources';
import { claimed, ownSpot, pastureSpot, shipyardSpot } from './sites';
import { reserveLot } from './town';
import { touchClaims } from './claims';
import { pairKey } from './war';

export type BuildingId =
  | 'camp' | 'lodge' | 'fields' | 'granary' | 'storehouse' | 'pasture' | 'quarry' | 'mine' | 'windmill' | 'market' | 'shipyard'
  // Food
  | 'bakery' | 'fishery' | 'smokehouse' | 'orchard' | 'dairy' | 'brewery'
  // Materials and metal
  | 'sawmill' | 'kiln' | 'charcoal' | 'smelter' | 'smithy' | 'forge' | 'armourer' | 'weaponsmith' | 'fletcher'
  // Cloth and leather
  | 'weaver' | 'tannery'
  // Trade and money
  | 'warehouse' | 'inn' | 'mint'
  // Faith, health and the good life
  | 'library' | 'chapel' | 'church' | 'well' | 'bathhouse' | 'apothecary' | 'hospital' | 'garden' | 'fountain' | 'statue' | 'festival'
  // War
  | 'barracks' | 'stable' | 'range' | 'yard' | 'armoury' | 'tourney';

/** Where a building stands: on a lot in town, on a lot out past the houses, or at its own special place. */
export type Placement = 'town' | 'edge' | 'square' | 'own';

export interface BuildingType {
  id: BuildingId;
  name: string;
  tech: TechId;
  cost: Partial<Record<Good, number>>;
  /** Builder-months of work. */
  work: number;
  /** One per deposit (quarries and mines) rather than one per village. */
  perDeposit?: boolean;
  /** Where it goes (the old buildings place themselves). */
  place?: Placement;
  /** A village needs at least this many people to want one. */
  minPeople?: number;
  /** Other buildings it needs first. */
  needs?: BuildingId[];
  /** Only in the capital. */
  capital?: boolean;
}

export const BUILDINGS: BuildingType[] = [
  // The first camp and the first quarry cost nothing but work; more of them, and enlarging them, cost (see costFor).
  { id: 'camp', name: "woodcutters' camp", tech: 'stoneTools', cost: {}, work: 20 },
  { id: 'lodge', name: 'hunting lodge', tech: 'hunting', cost: { wood: 20 }, work: 20 },
  { id: 'fields', name: 'farm fields', tech: 'farming', cost: { wood: 20 }, work: 30 },
  { id: 'quarry', name: 'quarry', tech: 'stoneTools', cost: { wood: 20 }, work: 30, perDeposit: true },
  { id: 'mine', name: 'mine', tech: 'mining', cost: { wood: 25 }, work: 45, perDeposit: true },
  { id: 'granary', name: 'granary', tech: 'pottery', cost: { wood: 30, stone: 20 }, work: 40 },
  { id: 'storehouse', name: 'storehouse', tech: 'masonry', cost: { wood: 30, stone: 25 }, work: 40 },
  { id: 'pasture', name: 'pasture', tech: 'husbandry', cost: { wood: 25 }, work: 30 },
  { id: 'windmill', name: 'windmill', tech: 'milling', cost: { wood: 40, stone: 20 }, work: 50 },
  { id: 'market', name: 'market', tech: 'currency', cost: { stone: 40, wood: 20 }, work: 60 },
  { id: 'shipyard', name: 'shipyard', tech: 'shipbuilding', cost: { wood: 50 }, work: 50 },
  // Food: more from what the land and sea give, and kept longer.
  { id: 'bakery', name: 'bakery', tech: 'milling', cost: { wood: 25, stone: 20 }, work: 30, place: 'town', minPeople: 80, needs: ['windmill'] },
  { id: 'fishery', name: 'fishery', tech: 'shipbuilding', cost: { wood: 30 }, work: 25, place: 'own', minPeople: 50 },
  { id: 'smokehouse', name: 'smokehouse', tech: 'pottery', cost: { wood: 25, stone: 10 }, work: 25, place: 'edge', minPeople: 60 },
  { id: 'orchard', name: 'orchard', tech: 'farming', cost: { wood: 15 }, work: 30, place: 'edge', minPeople: 70 },
  { id: 'dairy', name: 'dairy', tech: 'husbandry', cost: { wood: 25, stone: 10 }, work: 25, place: 'edge', minPeople: 60, needs: ['pasture'] },
  { id: 'brewery', name: 'brewery', tech: 'milling', cost: { wood: 30, stone: 15 }, work: 30, place: 'town', minPeople: 120, needs: ['windmill'] },
  // Materials: planks, bricks and charcoal.
  { id: 'sawmill', name: 'sawmill', tech: 'masonry', cost: { wood: 40, stone: 10, iron: 2 }, work: 40, place: 'edge', minPeople: 90, needs: ['camp'] },
  { id: 'kiln', name: 'brick kiln', tech: 'pottery', cost: { wood: 20, stone: 25 }, work: 35, place: 'edge', minPeople: 100 },
  { id: 'charcoal', name: "charcoal burners' clamp", tech: 'bronze', cost: { wood: 30 }, work: 20, place: 'edge', minPeople: 60 },
  // Metal: iron goes further.
  { id: 'smelter', name: 'smelter', tech: 'bronze', cost: { stone: 40, wood: 20 }, work: 45, place: 'edge', minPeople: 80 },
  { id: 'smithy', name: 'smithy', tech: 'bronze', cost: { stone: 20, wood: 20, iron: 5 }, work: 35, place: 'town', minPeople: 60 },
  { id: 'forge', name: 'steel forge', tech: 'steel', cost: { stone: 35, wood: 20, iron: 10 }, work: 45, place: 'town', minPeople: 120, needs: ['smithy'] },
  { id: 'armourer', name: 'armourer', tech: 'iron', cost: { stone: 25, wood: 15, iron: 10 }, work: 40, place: 'town', minPeople: 150, needs: ['smithy'] },
  { id: 'weaponsmith', name: 'weaponsmith', tech: 'iron', cost: { stone: 25, wood: 15, iron: 10 }, work: 40, place: 'town', minPeople: 150, needs: ['smithy'] },
  { id: 'fletcher', name: 'fletcher', tech: 'archery', cost: { wood: 25 }, work: 25, place: 'town', minPeople: 70 },
  // Cloth and leather.
  { id: 'weaver', name: "weaver's shop", tech: 'husbandry', cost: { wood: 25 }, work: 25, place: 'town', minPeople: 70 },
  { id: 'tannery', name: 'tannery', tech: 'husbandry', cost: { wood: 25, stone: 10 }, work: 30, place: 'edge', minPeople: 70 },
  // Trade and money.
  { id: 'warehouse', name: 'warehouse', tech: 'currency', cost: { wood: 50, stone: 40 }, work: 50, place: 'town', minPeople: 200, needs: ['storehouse'] },
  { id: 'inn', name: 'roadside inn', tech: 'currency', cost: { wood: 40, stone: 15 }, work: 35, place: 'edge', minPeople: 80, needs: ['market'] },
  { id: 'mint', name: 'royal mint', tech: 'currency', cost: { stone: 60, iron: 10 }, work: 60, place: 'town', minPeople: 200, capital: true, needs: ['market'] },
  // Faith, health and the good life.
  { id: 'library', name: 'library', tech: 'writing', cost: { wood: 30, stone: 30 }, work: 40, place: 'town', minPeople: 120 },
  { id: 'chapel', name: 'chapel', tech: 'faith', cost: { wood: 30, stone: 20 }, work: 35, place: 'town', minPeople: 60 },
  { id: 'church', name: 'church', tech: 'faith', cost: { stone: 90, wood: 30 }, work: 90, place: 'town', minPeople: 300, needs: ['chapel'] },
  { id: 'well', name: 'well', tech: 'stoneTools', cost: { stone: 10, wood: 5 }, work: 12, place: 'square', minPeople: 40 },
  { id: 'bathhouse', name: 'bathhouse', tech: 'masonry', cost: { stone: 45, wood: 25 }, work: 45, place: 'town', minPeople: 180, needs: ['well'] },
  { id: 'apothecary', name: 'apothecary', tech: 'medicine', cost: { wood: 20, stone: 15 }, work: 25, place: 'town', minPeople: 100 },
  { id: 'hospital', name: 'almshouse and hospital', tech: 'medicine', cost: { stone: 60, wood: 30 }, work: 60, place: 'town', minPeople: 250, needs: ['apothecary'] },
  { id: 'garden', name: 'gardens', tech: 'farming', cost: { wood: 10 }, work: 15, place: 'town', minPeople: 150 },
  { id: 'fountain', name: 'fountain', tech: 'masonry', cost: { stone: 30 }, work: 25, place: 'square', minPeople: 150, needs: ['well'] },
  { id: 'statue', name: 'statue of a hero', tech: 'masonry', cost: { stone: 40 }, work: 30, place: 'square', minPeople: 200, needs: ['fountain'] },
  { id: 'festival', name: 'festival square', tech: 'pottery', cost: { wood: 20, stone: 20 }, work: 25, place: 'town', minPeople: 220, needs: ['market'] },
  // War: soldiers raised here are better trained and better armed.
  { id: 'barracks', name: 'barracks', tech: 'palisades', cost: { wood: 40, stone: 20 }, work: 40, place: 'town', minPeople: 120 },
  { id: 'stable', name: 'stables', tech: 'horseback', cost: { wood: 35 }, work: 30, place: 'edge', minPeople: 90 },
  { id: 'range', name: 'archery range', tech: 'archery', cost: { wood: 20 }, work: 20, place: 'edge', minPeople: 100 },
  { id: 'yard', name: 'training yard', tech: 'bronze', cost: { wood: 25, stone: 10 }, work: 25, place: 'edge', minPeople: 120, needs: ['barracks'] },
  { id: 'armoury', name: 'armoury', tech: 'bronze', cost: { stone: 40, wood: 20 }, work: 40, place: 'town', minPeople: 150, needs: ['barracks'] },
  { id: 'tourney', name: 'tournament grounds', tech: 'chivalry', cost: { wood: 60 }, work: 45, place: 'edge', minPeople: 300, needs: ['stable'] },
];

/** Buildings spread over land of their own that moves as the town grows: fields, the pen, the woodcutters' camp. */
const SPREAD = new Set<BuildingId>(['fields', 'pasture', 'camp']);

export type Category = 'food' | 'materials' | 'metal' | 'war' | 'cloth' | 'trade' | 'mood' | 'health' | 'learning';

/** What each newer building is for, so a town can weigh what it needs. */
export const CATEGORY: Record<string, Category> = {
  bakery: 'food', fishery: 'food', smokehouse: 'food', orchard: 'food', dairy: 'food',
  sawmill: 'materials', kiln: 'materials', charcoal: 'materials',
  smelter: 'metal', smithy: 'metal', forge: 'metal',
  armourer: 'war', weaponsmith: 'war', fletcher: 'war', barracks: 'war', stable: 'war', range: 'war', yard: 'war', armoury: 'war', tourney: 'war',
  weaver: 'cloth', tannery: 'cloth',
  warehouse: 'trade', inn: 'trade', mint: 'trade',
  brewery: 'mood', chapel: 'mood', church: 'mood', garden: 'mood', fountain: 'mood', statue: 'mood', festival: 'mood',
  well: 'health', bathhouse: 'health', apothecary: 'health', hospital: 'health',
  library: 'learning',
};

/** The newer buildings, in the order a growing town thinks of them. */
export const CIVIC: BuildingId[] = [
  'well', 'library', 'smithy', 'chapel', 'fishery', 'orchard', 'charcoal', 'smokehouse', 'dairy', 'weaver', 'tannery', 'fletcher', 'bakery',
  'smelter', 'sawmill', 'inn', 'barracks', 'kiln', 'range', 'stable', 'apothecary', 'brewery', 'garden', 'yard', 'armoury',
  'fountain', 'bathhouse', 'statue', 'forge', 'armourer', 'weaponsmith', 'warehouse', 'mint', 'festival', 'hospital', 'church', 'tourney',
];
const BY_ID = new Map(BUILDINGS.map((b) => [b.id, b]));
export function buildingType(id: BuildingId): BuildingType {
  return BY_ID.get(id)!;
}

export interface Project {
  id: BuildingId;
  /** The level it will stand at when done: 1 for a new building, more for an enlargement. */
  level: number;
  /** For quarries and mines: which deposit. */
  depositId: number;
  progress: number;
}

export interface Works {
  built: Set<BuildingId>;
  /** Where each newer building stands (or is going up). */
  spots: Map<BuildingId, [number, number]>;
  /** How big each building has grown: 1 when first built, up to buildings.maxLevel. */
  levels: Map<BuildingId, number>;
  /** Deposits with a quarry or mine on them. */
  pits: Set<number>;
  /** How far each quarry or mine has been enlarged (1 when first dug). */
  pitLevels: Map<number, number>;
  /** Woodcutters' camps (0 before the first). */
  camps: number;
  project: Project | null;
}

export class BuildingSystem {
  private byVillage = new Map<number, Works>();

  constructor(private sim: Sim) {}

  /** A village's works, if it has any yet (never makes them). */
  peek(v: Village): Works | undefined {
    return this.byVillage.get(v.id);
  }

  of(v: Village): Works {
    let w = this.byVillage.get(v.id);
    if (!w) {
      w = { built: new Set(), levels: new Map(), pits: new Set(), pitLevels: new Map(), camps: 0, project: null, spots: new Map() };
      this.byVillage.set(v.id, w);
    }
    return w;
  }

  has(v: Village, id: BuildingId): boolean {
    return this.of(v).built.has(id);
  }

  /** How big a building is: 0 if not built. */
  level(v: Village, id: BuildingId): number {
    return this.of(v).levels.get(id) ?? 0;
  }

  /** How much of a building's bonus a village gets: none unbuilt, all at level 1, half as much again for each level above. */
  gain(v: Village, id: BuildingId): number {
    const l = this.level(v, id);
    return l === 0 ? 0 : 1 + CONFIG.buildings.extraPerLevel * (l - 1);
  }

  /** What building (or enlarging) a building to a level costs: the first cost, times the level. */
  costAt(id: BuildingId, level: number): Partial<Record<Good, number>> {
    const out: Partial<Record<Good, number>> = {};
    for (const [g, n] of Object.entries(buildingType(id).cost)) out[g as Good] = n! * level;
    return out;
  }

  workAt(id: BuildingId, level: number): number {
    if ((id === 'quarry' || id === 'mine') && level > 1) return CONFIG.resources.pitUpgradeWork[level - 2];
    return buildingType(id).work * level;
  }

  /** How far a quarry or mine has been enlarged. */
  pitLevel(v: Village, depositId: number): number {
    return this.of(v).pitLevels.get(depositId) ?? 1;
  }

  /** How many woodcutters' camps a village has. */
  camps(v: Village): number {
    const w = this.of(v);
    return Math.max(w.camps, w.built.has('camp') ? 1 : 0);
  }

  /**
   * What a project costs this village. The first woodcutters' camp and the first quarry cost only
   * the work; every further one costs more than the last (an investment in more output), and
   * enlarging a camp, quarry or mine has its own price.
   */
  costFor(v: Village, id: BuildingId, level: number, depositId: number): Partial<Record<Good, number>> {
    const r = CONFIG.resources;
    const w = this.of(v);
    if (id === 'quarry' || id === 'mine') {
      if (level > 1) return (r.pitUpgrade[id][level - 2] ?? {}) as Partial<Record<Good, number>>;
      const k = [...w.pits].filter((d) => this.sim.resources.deposit(d)?.kind === 'stone' ? id === 'quarry' : id === 'mine').length;
      // The first quarry is free; the second costs the base price, each after that more again. Every mine costs.
      const n = id === 'quarry' ? k : k + 1;
      if (n === 0) return {};
      const out: Partial<Record<Good, number>> = {};
      for (const [g, c] of Object.entries(buildingType(id).cost)) out[g as Good] = Math.round(c! * (1 + r.pitCostStep * (n - 1)));
      return out;
    }
    if (id === 'camp') {
      // Another camp (depositId -1): the second costs campCost, the third twice that...
      if (depositId === -1) {
        const out: Partial<Record<Good, number>> = {};
        for (const [g, c] of Object.entries(r.campCost)) out[g as Good] = c * (this.camps(v) - 0);
        return out;
      }
      if (level > 1) return (r.pitUpgrade.quarry[level - 2] ?? {}) as Partial<Record<Good, number>>;
      return {};
    }
    return this.costAt(id, level);
  }

  /** Is there a quarry or mine on this deposit? */
  worked(v: Village, depositId: number): boolean {
    return this.of(v).pits.has(depositId);
  }

  /** Each month: builders work on the current project; when it's done, it stands. */
  monthly(v: Village): void {
    const w = this.of(v);
    // Bigger towns don't wait a year between works: they start the next as soon as one is done.
    if (!w.project && this.sim.tick % 3 === v.id % 3 && v.population >= CONFIG.buildings.busyFrom) this.startNext(v);
    if (!w.project) return;
    w.project.progress += v.population * CONFIG.huts.builderShare * CONFIG.buildings.builderShareOnWorks * (1 - v.alarm) * this.sim.notables.buildGain(v);
    const t = buildingType(w.project.id);
    if (w.project.progress < this.workAt(t.id, w.project.level)) return;
    if (t.perDeposit) {
      if (w.project.level > 1) w.pitLevels.set(w.project.depositId, w.project.level);
      else w.pits.add(w.project.depositId);
      touchClaims();
    } else if (t.id === 'camp' && w.project.depositId === -1) {
      // Another woodcutters' camp, further into the woods.
      w.camps = this.camps(v) + 1;
      touchClaims();
      w.project = null;
      return;
    } else {
      if (t.id === 'camp') w.camps = Math.max(1, w.camps);
      w.built.add(t.id);
      w.levels.set(t.id, w.project.level);
    }
    if (w.project.level > 1) {
      w.project = null;
      return;
    }
    // Quarries and mines are many and ordinary: only the others make the Chronicle, and only some of them.
    const firstInNation = !this.sim.villagesOf(v.civId).some((o) => o !== v && this.has(o, t.id));
    if ((t.id === 'library' || t.id === 'windmill' || t.id === 'market' || t.id === 'granary' || t.id === 'shipyard' || t.id === 'church' || t.id === 'mint' || t.id === 'hospital' || t.id === 'tourney' || t.id === 'statue') && firstInNation) this.sim.emit({ kind: 'buildingBuilt', tick: this.sim.tick, villageName: v.name, building: t.name });
    if (t.id === 'pasture') this.sim.animals.tame(v);
    w.project = null;
  }

  /** Once a year: a village with no project picks its next building, if it can pay. */
  yearly(): void {
    for (const id of [...this.byVillage.keys()]) if (!this.sim.village(id)) this.byVillage.delete(id);
    for (const v of this.sim.villages) {
      const w = this.of(v);
      // Pits on spent or lost deposits are abandoned.
      for (const d of [...w.pits]) {
        const dep = this.sim.resources.deposit(d);
        if (!dep || dep.spentTick >= 0 || !this.sim.resources.depositsOf(v).includes(dep)) {
          w.pits.delete(d);
          touchClaims();
        }
      }
      this.produce(v);
      if (w.project || v.population < CONFIG.buildings.minPeople) continue;
      this.startNext(v);
    }
  }

  /** Mood the town's chapels, church, gardens, fountain, statue, festivals, bathhouse, brewery and tournaments give. */
  mood(v: Village): number {
    const W = CONFIG.works;
    const g = (id: BuildingId) => Math.min(1.5, this.gain(v, id));
    return (
      W.chapelMood * g('chapel') + W.churchMood * g('church') + W.gardenMood * g('garden') + W.fountainMood * g('fountain') +
      W.statueMood * g('statue') + W.festivalMood * g('festival') + W.bathhouseMood * g('bathhouse') + W.breweryMood * g('brewery') +
      W.tourneyMood * g('tourney')
    );
  }

  /** Once a year: what the kiln, the charcoal burners, the tannery, the weaver and the inn make. */
  private produce(v: Village): void {
    const W = CONFIG.works;
    const sim = this.sim;
    const r = sim.resources;
    const add = (g: Good, n: number) => {
      v.store[g] = Math.min(r.cap(v, g), v.store[g] + n);
    };
    // The brick kiln fires clay into bricks: every brick burns fuel, coal where there is some, else wood.
    if (this.has(v, 'kiln')) {
      const want = Math.min(v.population * W.kilnStone * this.gain(v, 'kiln'), r.cap(v, 'stone') - v.store.stone);
      const byCoal = Math.min(want, v.store.coal / (W.kilnFuelWood / 4));
      const byWood = Math.min(want - byCoal, Math.max(0, v.store.wood - 10) / W.kilnFuelWood);
      v.store.coal -= byCoal * (W.kilnFuelWood / 4);
      v.store.wood -= byWood * W.kilnFuelWood;
      add('stone', Math.max(0, byCoal + byWood));
    }
    // Furnaces burn coal where there is coal; otherwise the charcoal burners eat into the timber.
    if (this.has(v, 'smelter') && v.store.coal >= W.smelterCoal) v.store.coal -= W.smelterCoal;
    else if (this.has(v, 'charcoal')) v.store.wood = Math.max(0, v.store.wood - W.charcoalWood);
    // The steel forge: iron and coal made into steel. With no coal, charcoal from the burners does, at a cost in wood.
    if (this.has(v, 'forge')) {
      let n = Math.min(W.forgeSteelMax, v.population * W.forgeSteel * this.gain(v, 'forge'), v.store.iron, r.cap(v, 'steel') - v.store.steel);
      const byCoal = Math.min(n, v.store.coal);
      const byCharcoal = this.has(v, 'charcoal') ? Math.min(n - byCoal, v.store.wood / W.forgeCharcoalWood) : 0;
      n = Math.max(0, byCoal + byCharcoal);
      v.store.iron -= n;
      v.store.coal -= byCoal;
      v.store.wood -= byCharcoal * W.forgeCharcoalWood;
      add('steel', n);
    }
    if (this.has(v, 'tannery')) add('leather', v.population * W.tanneryLeather * this.gain(v, 'tannery'));
    if (this.has(v, 'weaver')) v.coins += v.population * W.weaverCoins * this.gain(v, 'weaver');
    if (this.has(v, 'inn')) v.coins += Math.min(W.innMax, sim.trade.pavedNear(v) * W.innCoins + sim.trade.caravans.filter((c) => c.toId === v.id || c.fromId === v.id).length * 0.5);
  }

  /** Pick the next building, pay for it, and (for the newer kinds) set its lot aside. */
  private startNext(v: Village): void {
    const w = this.of(v);
    const next = this.choose(v);
    if (!next) return;
    const t = buildingType(next.id);
    // Every building stands on a tile of its own, set aside before work starts.
    if (next.level === 1 && !t.perDeposit && !w.spots.has(t.id) && !SPREAD.has(t.id)) {
      const spot = this.spotFor(v, t);
      if (!spot) return;
      w.spots.set(t.id, spot);
      touchClaims();
    }
    for (const [g, n] of Object.entries(this.costFor(v, next.id, next.level, next.depositId))) v.store[g as Good] -= n!;
    w.project = { id: next.id, depositId: next.depositId, level: next.level, progress: 0 };
  }

  /** Where a new building goes: the square, a lot in town or at its edge, or beside what it serves. */
  private spotFor(v: Village, t: BuildingType): [number, number] | null {
    const sim = this.sim;
    if (t.id === 'shipyard') {
      const s = shipyardSpot(sim, v);
      return s ? [s.x + 0.5, s.y + 0.5] : null;
    }
    if (t.id === 'fishery') return ownSpot(sim, v, 'fishery');
    if (t.id === 'windmill' || t.id === 'lodge') return ownSpot(sim, v, t.id) ?? reserveLot(sim, v, CONFIG.buildings.edgeLots);
    if (t.place === 'square') return this.squareSpot(v);
    // The granary, market and storehouse stand in town like the newer halls and workshops.
    const place = t.place ?? 'town';
    return reserveLot(sim, v, place === 'edge' ? CONFIG.buildings.edgeLots : 0);
  }

  /** A quarter of the square for a well, fountain or statue, clear of the flag in the middle. */
  private squareSpot(v: Village): [number, number] | null {
    const used = [...this.of(v).spots.values()];
    for (const [dx, dy] of [[0.27, 0.27], [-0.27, -0.27], [0.27, -0.27], [-0.27, 0.27]]) {
      const p: [number, number] = [v.x + 0.5 + dx, v.y + 0.5 + dy];
      if (!used.some((q) => Math.abs(q[0] - p[0]) < 0.1 && Math.abs(q[1] - p[1]) < 0.1)) return p;
    }
    return null;
  }

  /** How much this town needs a kind of building right now. */
  private need(v: Village, cat: Category): number {
    const sim = this.sim;
    const eaten = v.population * CONFIG.economy.foodEatenPerPerson;
    switch (cat) {
      case 'food':
        return v.food <= 0 || v.surplus < 0 ? 3 : v.surplus < eaten * 0.2 ? 2 : 0.6;
      case 'war': {
        const atWar = sim.war.enemyOf(v.civId) !== null;
        const chief = sim.chiefOf(v);
        const bold = chief && (chief.trait === 'brave' || chief.trait === 'cruel') ? 0.6 : 0;
        const border = sim.livingCivs().some((o) => o.id !== v.civId && sim.metPairs.has(pairKey(o.id, v.civId))) ? 0.5 : 0;
        return (atWar ? 2.5 : 0.5) + bold + border;
      }
      case 'mood':
        return v.mood < 45 ? 2.5 : v.mood < 65 ? 1.5 : 0.4;
      case 'health':
        return sim.plagueIn(v) ? 3 : v.population > 300 ? 1.8 : v.population > 150 ? 1.1 : 0.4;
      case 'materials':
        return v.store.wood < sim.resources.cap(v, 'wood') * 0.3 || v.store.stone < 30 ? 1.6 : 0.8;
      case 'metal':
        return sim.resources.depositsOf(v).some((d) => d.kind === 'iron' || d.kind === 'copper') ? 1.6 : 0.6;
      case 'trade':
        return v.coins > 100 || this.has(v, 'market') ? 1.3 : 0.6;
      case 'learning':
        return 0.6 + sim.studyDriveOf(v.civId) * 1.6;
      default:
        return 1;
    }
  }

  /** Each town has its own leanings: a fixed liking for some buildings over others. */
  private taste(v: Village, id: BuildingId): number {
    let h = v.id * 2654435761;
    for (let i = 0; i < id.length; i++) h = (h ^ id.charCodeAt(i)) * 16777619;
    return 0.75 + ((h >>> 0) % 1000) / 2000;
  }

  /** Can this newer building go up here at all (the land, the town, what it already has)? */
  private suits(v: Village, id: BuildingId): boolean {
    const sim = this.sim;
    const t = buildingType(id);
    if (v.population < (t.minPeople ?? 0) * CONFIG.buildings.minPeopleFactor) return false;
    if (t.needs && !t.needs.every((n) => this.has(v, n))) return false;
    if (t.capital && sim.civ(v.civId)?.capitalId !== v.id) return false;
    switch (id) {
      case 'fishery':
        return sim.tech.knows(v.civId, 'fishing') && !!shipyardSpot(sim, v);
      case 'dairy':
        return sim.animals.tamedOf(v).some((h) => h.kind === 'cattle' || h.kind === 'sheep');
      case 'tannery':
        return sim.animals.hunt(v).hunters > 0 || sim.animals.tamedOf(v).some((h) => h.kind === 'cattle');
      case 'weaver':
        return v.store.wool > 5 || sim.animals.tamedOf(v).some((h) => h.kind === 'sheep');
      case 'smelter':
        // Ore to smelt, and fuel: charcoal from the burners, or coal.
        return (sim.resources.depositsOf(v).some((d) => d.kind === 'iron' || d.kind === 'copper') || v.store.iron > 10) && (this.has(v, 'charcoal') || v.store.coal >= 5);
      case 'charcoal':
        return v.store.coal < 5;
      case 'forge':
        return (v.store.iron >= 10 || sim.resources.depositsOf(v).some((d) => d.kind === 'iron')) && (v.store.coal >= 5 || this.has(v, 'charcoal'));
      case 'inn':
        return sim.trade.pavedNear(v) >= 2 || sim.trade.caravans.length > 0;
      case 'statue':
        return sim.heroesEver(v.civId) > 0;
      case 'stable':
        return v.store.horses >= 2 || sim.animals.tamedOf(v).some((h) => h.kind === 'horse');
      default:
        return true;
    }
  }

  private affordable(v: Village, id: BuildingId, level = 1): boolean {
    return this.payable(v, id, level, 0);
  }

  private payable(v: Village, id: BuildingId, level: number, depositId: number): boolean {
    // A capital saving up for the nation's next age keeps that much back (camps and quarries that bring it in excepted).
    const civ = this.sim.civ(v.civId);
    const saving = civ?.capitalId === v.id && id !== 'camp' && id !== 'quarry' && id !== 'mine';
    return Object.entries(this.costFor(v, id, level, depositId)).every(([g, n]) => v.store[g as Good] - (saving ? this.sim.tech.reserve(v.civId, g) + (g === 'wood' ? this.sim.settlerWood(v) : 0) : 0) >= n!);
  }

  /** Is this building full or stretched, so that a bigger one would help? */
  private stretched(v: Village, id: BuildingId): boolean {
    const sim = this.sim;
    switch (id) {
      case 'granary':
        return sim.trade.fill(v, 'food') > 0.85;
      case 'storehouse':
        return (['wood', 'stone', 'iron', 'wool', 'leather'] as Good[]).some((g) => v.store[g] >= sim.resources.cap(v, g) * 0.9);
      case 'pasture':
        return sim.animals.tamedOf(v).some((h) => h.count >= this.pastureCap(v) * 0.95);
      default:
        // Fields, mills, lodges, camps and markets: worth enlarging for a bigger town.
        return true;
    }
  }

  /** Most animals one herd in this village's pasture can number. */
  pastureCap(v: Village): number {
    return CONFIG.buildings.pastureCapacity * Math.max(1, this.level(v, 'pasture'));
  }

  /** What this village needs most that it knows how to build and can pay for. */
  private choose(v: Village): { id: BuildingId; depositId: number; level: number } | null {
    const sim = this.sim;
    const w = this.of(v);
    const knows = (id: BuildingId) => sim.tech.knows(v.civId, buildingType(id).tech);
    const can = (id: BuildingId) => knows(id) && !w.built.has(id) && this.affordable(v, id);
    const hungry = v.surplus < v.population * 0.1;
    const wants: BuildingId[] = [];
    if (hungry) wants.push('fields', 'pasture', 'windmill', 'lodge', 'granary');
    wants.push('camp');
    // A deposit with nothing on it yet: dig it.
    for (const d of sim.resources.depositsOf(v)) {
      if (w.pits.has(d.id)) continue;
      // Not where a house, building or wall already stands (fields and pens make way).
      const on = claimed(sim).get(d.y * sim.world.width + d.x);
      if (on && on !== 'field' && on !== 'pen' && on !== 'camp') continue;
      const kind: BuildingId = d.kind === 'stone' ? 'quarry' : 'mine';
      if (knows(kind) && this.payable(v, kind, 1, d.id)) return { id: kind, depositId: d.id, level: 1 };
    }
    // Enlarge a quarry or mine that is working flat out, with plenty left in it and room in the store.
    const r = CONFIG.resources;
    const crew = sim.resources.crew(v);
    for (const id of w.pits) {
      const d = sim.resources.deposit(id);
      if (!d) continue;
      const l = this.pitLevel(v, id);
      const kind: BuildingId = d.kind === 'stone' ? 'quarry' : 'mine';
      if (l >= CONFIG.buildings.maxLevel || d.amount < r.pitUpgradeLeft * l || v.population < 80 * l) continue;
      if ((crew.sites.get(id) ?? 0) < r.workersPerDeposit * l || v.store[d.kind] > sim.resources.cap(v, d.kind) * 0.7) continue;
      if (this.payable(v, kind, l + 1, id)) return { id: kind, depositId: id, level: l + 1 };
    }
    // Another woodcutters' camp, when the woodcutters there are all the camps can take and timber is short.
    if (this.camps(v) >= 1 && this.camps(v) < r.maxCamps && crew.wood >= sim.resources.woodcutterRoom(v) && v.store.wood < sim.resources.cap(v, 'wood') * 0.6 && sim.resources.forestOf(v) * r.woodcuttersPerForest > crew.wood + r.woodcuttersPerCamp && this.payable(v, 'camp', 1, -1)) return { id: 'camp', depositId: -1, level: 1 };
    wants.push('fields', 'lodge', 'granary', 'storehouse', 'pasture', 'windmill', 'shipyard', 'market');
    // The newer buildings: no limit on how many, but the ones the town's situation calls for come first.
    const scored = CIVIC.filter((id) => !w.built.has(id) && this.suits(v, id))
      .map((id) => ({ id, score: this.need(v, CATEGORY[id]) * this.taste(v, id) }))
      .sort((a, b) => b.score - a.score);
    for (const s of scored) wants.push(s.id);
    for (const id of wants) {
      if (id === 'lodge' && sim.animals.hunt(v).hunters === 0) continue;
      if (id === 'pasture' && (!sim.animals.tameable(v) || !pastureSpot(sim, v))) continue;
      if (id === 'storehouse' && !this.stretched(v, 'storehouse')) continue;
      if (id === 'shipyard' && !shipyardSpot(sim, v)) continue;
      if (can(id)) return { id, depositId: 0, level: 1 };
    }
    // Nothing new to build: enlarge what is full or too small for the town.
    const b = CONFIG.buildings;
    for (const id of ['granary', 'storehouse', 'pasture', 'fields', 'windmill', 'market', 'camp', 'lodge'] as BuildingId[]) {
      const l = this.level(v, id);
      if (l === 0 || l >= b.maxLevel) continue;
      if (v.population < b.peopleForLevel[l + 1]) continue;
      if (!this.stretched(v, id) || !this.affordable(v, id, l + 1)) continue;
      return { id, depositId: 0, level: l + 1 };
    }
    return null;
  }

  forgetVillage(id: number): void {
    this.byVillage.delete(id);
  }
}
