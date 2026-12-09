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
import { campHasWoods, claimed, newCampSpot, ownSpot, pastureSpot, shipyardSpot } from './sites';
import { reserveLot } from './town';
import { footprintTiles, touchClaims } from './claims';
import { houseTiles, townSpread } from './town';
import { townReach } from './land';
import { walkable } from './world';
import { pairKey } from './war';

export type BuildingId =
  | 'camp' | 'fields' | 'granary' | 'storehouse' | 'pasture' | 'quarry' | 'mine' | 'windmill' | 'market' | 'shipyard'
  // Food
  | 'bakery' | 'fishery' | 'smokehouse' | 'orchard' | 'dairy' | 'brewery'
  // Materials and metal
  | 'sawmill' | 'kiln' | 'charcoal' | 'smelter' | 'smithy' | 'forge' | 'armourer' | 'weaponsmith' | 'fletcher'
  // Cloth and leather
  | 'weaver' | 'tannery'
  // Trade and money
  | 'warehouse' | 'inn' | 'mint'
  // Faith, health and the good life
  | 'library' | 'chapel' | 'church' | 'well' | 'bathhouse' | 'apothecary' | 'hospital' | 'garden' | 'fountain' | 'statue' | 'festival' | 'fair' | 'arena'
  // War
  | 'barracks' | 'stable' | 'range' | 'yard' | 'armoury' | 'tourney' | 'watchhouse'
  // The builders' yard: every town has one, and each size of it works on one more thing at a time.
  | 'builders';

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
  { id: 'fields', name: 'farm fields', tech: 'farming', cost: { wood: 20 }, work: 30 },
  { id: 'quarry', name: 'quarry', tech: 'stoneTools', cost: { wood: 20 }, work: 30, perDeposit: true },
  { id: 'mine', name: 'mine', tech: 'mining', cost: { wood: 25 }, work: 45, perDeposit: true },
  { id: 'granary', name: 'granary', tech: 'pottery', cost: { wood: 30, stone: 20 }, work: 40 },
  { id: 'storehouse', name: 'storehouse', tech: 'masonry', cost: { wood: 30, stone: 25 }, work: 40 },
  { id: 'pasture', name: 'pasture', tech: 'husbandry', cost: { wood: 25 }, work: 30 },
  { id: 'windmill', name: 'windmill', tech: 'milling', cost: { wood: 40, stone: 20 }, work: 50 },
  // Every town has a market place where traders buy and sell: a few stalls at first, more as it is enlarged
  // (with Currency, a market makes coin as well).
  { id: 'market', name: 'market place', tech: 'stoneTools', cost: { wood: 15 }, work: 20 },
  { id: 'shipyard', name: 'shipyard', tech: 'shipbuilding', cost: { wood: 50 }, work: 50 },
  // Food: more from what the land and sea give, and kept longer.
  { id: 'bakery', name: 'bakery', tech: 'milling', cost: { wood: 25, stone: 20 }, work: 30, place: 'town', minPeople: 80, needs: ['windmill'] },
  { id: 'fishery', name: 'fishery', tech: 'fishing', cost: { wood: 30 }, work: 25, place: 'own', minPeople: 50 },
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
  { id: 'smithy', name: 'smithy', tech: 'bronze', cost: { stone: 25, wood: 25 }, work: 35, place: 'town', minPeople: 60 }, // works metal; needs none to build
  { id: 'forge', name: 'steel forge', tech: 'steel', cost: { stone: 35, wood: 20, iron: 10 }, work: 45, place: 'town', minPeople: 120, needs: ['smithy'] },
  { id: 'armourer', name: 'armourer', tech: 'iron', cost: { stone: 35, wood: 20 }, work: 40, place: 'town', minPeople: 150, needs: ['smithy'] },
  { id: 'weaponsmith', name: 'weaponsmith', tech: 'iron', cost: { stone: 35, wood: 20 }, work: 40, place: 'town', minPeople: 150, needs: ['smithy'] },
  { id: 'fletcher', name: 'fletcher', tech: 'archery', cost: { wood: 25 }, work: 25, place: 'town', minPeople: 70 },
  // Cloth and leather.
  { id: 'weaver', name: "weaver's shop", tech: 'husbandry', cost: { wood: 25 }, work: 25, place: 'town', minPeople: 70 },
  { id: 'tannery', name: 'tannery', tech: 'husbandry', cost: { wood: 25, stone: 10 }, work: 30, place: 'edge', minPeople: 70 },
  // Trade and money.
  { id: 'warehouse', name: 'warehouse', tech: 'currency', cost: { wood: 50, stone: 40 }, work: 50, place: 'town', minPeople: 200, needs: ['storehouse'] },
  { id: 'inn', name: 'roadside inn', tech: 'currency', cost: { wood: 40, stone: 15 }, work: 35, place: 'edge', minPeople: 80, needs: ['market'] },
  { id: 'mint', name: 'royal mint', tech: 'currency', cost: { stone: 75 }, work: 60, place: 'town', minPeople: 200, capital: true, needs: ['market'] },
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
  // A fairground: stalls, tents, a maypole and games. People are merrier, and young families settle down to raise children.
  { id: 'fair', name: 'fairground', tech: 'pottery', cost: { wood: 45, stone: 10 }, work: 35, place: 'edge', minPeople: 160 },
  { id: 'festival', name: 'festival square', tech: 'pottery', cost: { wood: 20, stone: 20 }, work: 25, place: 'town', minPeople: 220, needs: ['market'] },
  // War: soldiers raised here are better trained and better armed.
  { id: 'barracks', name: 'barracks', tech: 'palisades', cost: { wood: 40, stone: 20 }, work: 40, place: 'town', minPeople: 120 },
  { id: 'watchhouse', name: 'secret police house', tech: 'secretPolice', cost: { wood: 30, stone: 25 }, work: 30, place: 'town', minPeople: 80 },
  { id: 'stable', name: 'stables', tech: 'horseback', cost: { wood: 35 }, work: 30, place: 'edge', minPeople: 90 },
  { id: 'range', name: 'archery range', tech: 'archery', cost: { wood: 20 }, work: 20, place: 'edge', minPeople: 100 },
  { id: 'yard', name: 'training yard', tech: 'bronze', cost: { wood: 25, stone: 10 }, work: 25, place: 'edge', minPeople: 120, needs: ['barracks'] },
  { id: 'armoury', name: 'armoury', tech: 'bronze', cost: { stone: 40, wood: 20 }, work: 40, place: 'town', minPeople: 150, needs: ['barracks'] },
  { id: 'tourney', name: 'tournament grounds', tech: 'chivalry', cost: { wood: 60 }, work: 45, place: 'edge', minPeople: 300, needs: ['stable'] },
  // An arena: tiered stands round a sanded ground, for jousts and horse races. Crowds come to cheer.
  { id: 'arena', name: 'arena', tech: 'horseback', cost: { wood: 90, stone: 50 }, work: 70, place: 'edge', minPeople: 260, needs: ['stable'] },
  // Given free to every town; enlarging it costs double each time (see costFor).
  { id: 'builders', name: "builders' yard", tech: 'stoneTools', cost: { wood: 30, stone: 15 }, work: 30, place: 'town' },
];

/** Buildings spread over land of their own that moves as the town grows: fields, the pen, the woodcutters' camp. */
const SPREAD = new Set<BuildingId>(['fields', 'pasture', 'camp']);

export type Category = 'food' | 'materials' | 'metal' | 'war' | 'cloth' | 'trade' | 'mood' | 'health' | 'learning' | 'order';

/** What each newer building is for, so a town can weigh what it needs. */
export const CATEGORY: Record<string, Category> = {
  bakery: 'food', fishery: 'food', smokehouse: 'food', orchard: 'food', dairy: 'food',
  sawmill: 'materials', kiln: 'materials', charcoal: 'materials',
  smelter: 'metal', smithy: 'metal', forge: 'metal',
  armourer: 'war', weaponsmith: 'war', fletcher: 'war', barracks: 'war', stable: 'war', range: 'war', yard: 'war', armoury: 'war', tourney: 'war',
  weaver: 'cloth', tannery: 'cloth',
  warehouse: 'trade', inn: 'trade', mint: 'trade',
  brewery: 'mood', chapel: 'mood', church: 'mood', garden: 'mood', fountain: 'mood', statue: 'mood', festival: 'mood', fair: 'mood', arena: 'mood',
  well: 'health', bathhouse: 'health', apothecary: 'health', hospital: 'health',
  library: 'learning',
  watchhouse: 'order',
};

/** The newer buildings, in the order a growing town thinks of them. */
export const CIVIC: BuildingId[] = [
  'well', 'library', 'smithy', 'chapel', 'fishery', 'orchard', 'charcoal', 'smokehouse', 'dairy', 'weaver', 'tannery', 'fletcher', 'bakery',
  'smelter', 'sawmill', 'inn', 'barracks', 'kiln', 'range', 'stable', 'apothecary', 'brewery', 'garden', 'yard', 'armoury',
  'fountain', 'bathhouse', 'statue', 'forge', 'armourer', 'weaponsmith', 'warehouse', 'mint', 'fair', 'festival', 'hospital', 'church', 'tourney', 'arena', 'watchhouse',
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
  /** Woodcutters' camps (0 before the first, or once the last has been taken down). */
  camps: number;
  /** Where each camp stands: it stays there until the woods round it are cut bare. */
  campAt: number[];
  /** Camps ever built: only the very first is free. */
  campsBuilt: number;
  /** What the builders are working on now: one at a time for each size of the builders' yard. */
  projects: Project[];
  /** Workers manning each building (they no longer farm or gather). */
  staff: Map<BuildingId, number>;
  /** Whose turn the next free place in the builders' yard is: a house, or other works. */
  turn: 'house' | 'works';
  /** A building is wanted and paid for, but the yard has no room to start it. */
  waiting: boolean;
  /** The town wants another house (set each month by the town). */
  wantsHouse: boolean;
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
      // Every town starts with a small builders' yard.
      w = { built: new Set(['builders']), levels: new Map([['builders', 1]]), pits: new Set(), pitLevels: new Map(), camps: 0, campAt: [], campsBuilt: 0, projects: [], spots: new Map(), staff: new Map(), turn: 'house', waiting: false, wantsHouse: false };
      this.byVillage.set(v.id, w);
    }
    return w;
  }

  /** A building burned to the ground (in a sack): gone, its lot freed; it must be built again from nothing. */
  raze(v: Village, id: BuildingId): void {
    const w = this.byVillage.get(v.id);
    if (!w || id === 'builders' || !w.built.has(id)) return;
    w.built.delete(id);
    w.levels.delete(id);
    w.staff.delete(id);
    w.spots.delete(id);
    w.projects = w.projects.filter((p) => p.id !== id);
    touchClaims();
  }

  has(v: Village, id: BuildingId): boolean {
    return this.of(v).built.has(id);
  }

  /** How big a building is: 0 if not built. */
  level(v: Village, id: BuildingId): number {
    return this.of(v).levels.get(id) ?? 0;
  }

  /** How many people the town's stores keep goods for (more storehouses, more room). */
  goodsRoom(v: Village): number {
    const S = CONFIG.storage;
    return S.goodsPeopleFree + S.goodsPeoplePerLevel * (this.level(v, 'storehouse') + 2 * this.gain(v, 'warehouse'));
  }

  /** How many people the town's granaries keep food for. */
  foodRoom(v: Village): number {
    const S = CONFIG.storage;
    return S.foodPeopleFree + S.foodPeoplePerLevel * this.level(v, 'granary');
  }

  /** How much of a building's bonus a village gets: none unbuilt, all at level 1, half as much again for each level above. */
  gain(v: Village, id: BuildingId): number {
    const l = this.level(v, id);
    return l === 0 ? 0 : (1 + CONFIG.buildings.extraPerLevel * (l - 1)) * this.manned(v, id);
  }

  /** Is the building standing and someone working in it? */
  working(v: Village, id: BuildingId): boolean {
    return this.has(v, id) && this.manned(v, id) > 0;
  }

  /** Workers a building needs at its size. */
  staffNeed(id: BuildingId, level: number): number {
    return (CONFIG.buildings.staff[id] ?? 0) * level;
  }

  /** Share of the workers it needs that a building has (1 for buildings that need none). */
  manned(v: Village, id: BuildingId): number {
    const need = this.staffNeed(id, this.level(v, id));
    if (need <= 0) return 1;
    return Math.min(1, (this.of(v).staff.get(id) ?? 0) / need);
  }

  /** How many of the town's people work in its buildings. */
  staffed(v: Village): number {
    let n = 0;
    for (const k of this.of(v).staff.values()) n += k;
    return n;
  }

  /** How many people the town can spare for its buildings. */
  staffPool(v: Village): number {
    return Math.floor(v.population * CONFIG.buildings.staffShare);
  }

  /**
   * Share out the town's spare hands among its buildings, the most needed
   * first; when there are too few, the least needed go unmanned.
   */
  assignStaff(v: Village): void {
    const w = this.of(v);
    let pool = this.staffPool(v);
    w.staff.clear();
    const order = [...w.built].filter((id) => this.staffNeed(id, this.level(v, id)) > 0)
      .map((id) => ({ id, p: this.staffPriority(v, id) }))
      .sort((a, b) => b.p - a.p);
    for (const { id } of order) {
      const need = this.staffNeed(id, this.level(v, id));
      const n = Math.min(need, pool);
      if (n > 0) w.staff.set(id, n);
      pool -= n;
    }
  }

  /** How much the town needs a building manned: food and stores first, then by what it lacks. */
  private staffPriority(v: Village, id: BuildingId): number {
    if (['granary', 'windmill', 'fields', 'pasture', 'storehouse', 'market', 'shipyard'].includes(id)) return 10;
    const cat = CATEGORY[id];
    if (!cat) return 5;
    if (cat === 'war' && this.sim.planner.threatened(v)) return 8;
    return this.need(v, cat);
  }

  /** The builders on one job: a crew from the yard (fewer in a small town that hasn't the hands). */
  crew(v: Village): number {
    return Math.max(1, Math.min(CONFIG.buildings.crewPerJob, v.population * CONFIG.huts.builderShare * CONFIG.buildings.builderShareOnWorks));
  }

  /** Size of the builders' yard: how many works can go up at once. */
  yardLevel(v: Village): number {
    return Math.max(1, this.level(v, 'builders'));
  }

  /** Places in the builders' yard taken: buildings, a house, walls, the keep, a house being rebuilt in stone. */
  occupied(v: Village): number {
    const sim = this.sim;
    // (Enlarging the yard itself is done by its own crew, and takes no place.)
    return this.of(v).projects.filter((p) => p.id !== 'builders').length + (v.buildProgress > 0 ? 1 : 0) + (sim.forts.rising(v) ? 1 : 0) + (v.keepWork > 0 ? 1 : 0) + ((v.stoneWork ?? 0) > 0 ? 1 : 0);
  }

  /**
   * May the builders start something new of this kind? Only with room in the
   * yard; when only one place is left, houses and other works take turns
   * (homeless families first, and walls first in a town that feels threatened).
   */
  mayStart(v: Village, kind: 'house' | 'works'): boolean {
    // Nobody builds with an enemy army at the walls or in the streets.
    if (this.sim.forts.locked(v)) return false;
    const w = this.of(v);
    const free = this.yardLevel(v) - this.occupied(v);
    // Families badly crowded in come first: the builders set other works aside to raise a house.
    const homeless = v.population > this.sim.housing(v) * (1 + CONFIG.buildings.crowdFirstAbove);
    if (kind === 'house' && homeless) return true;
    if (free <= 0) return false;
    if (free >= 2) return true;
    if (kind === 'house') {
      if (homeless) return true;
      const wall = this.sim.planner.threatened(v) && this.sim.planner.goals(v).some((g) => g.purpose === 'walls');
      if (wall) return false;
      return w.turn === 'house' || !w.waiting;
    }
    if (homeless && w.wantsHouse) return false;
    return w.turn === 'works' || !w.wantsHouse;
  }

  /** A house finished: the next free place goes to other works. */
  houseDone(v: Village): void {
    this.of(v).turn = 'works';
  }

  /** What enlarging the builders' yard to a size costs: double each time, and iron later on. */
  yardCost(level: number): Partial<Record<Good, number>> {
    return { ...(CONFIG.buildings.yardUpgrade[level - 2] ?? {}) } as Partial<Record<Good, number>>;
  }

  /** The next size of builders' yard, if the town is busy enough to want it. */
  private yardWanted(v: Village): number {
    const b = CONFIG.buildings;
    const l = this.yardLevel(v);
    if (l >= b.yardMaxLevel || v.population < b.yardPeople[l]) return 0;
    if (this.of(v).projects.some((p) => p.id === 'builders')) return 0;
    return l + 1;
  }

  /** What the town is saving for its next builders' yard, if it wants one. */
  yardGoal(v: Village): Partial<Record<Good, number>> | null {
    const l = this.yardWanted(v);
    return l ? this.yardCost(l) : null;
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
    return this.of(v).camps;
  }

  /** A camp goes up: it is pitched in the best woods in reach, and stays there. */
  private pitchCamp(v: Village, w: Works): void {
    w.camps += 1;
    w.campsBuilt += 1;
    const spot = newCampSpot(this.sim, v, w.campAt);
    if (spot >= 0) w.campAt.push(spot);
    touchClaims();
  }

  /**
   * Once a year: a camp whose woods are all cut is taken down (which costs
   * work and timber); the town must build a new one, and pay for it, where
   * there are trees.
   */
  private moveCamps(v: Village, w: Works): void {
    const r = CONFIG.resources;
    // Camps from before they were kept in place: give them their spots.
    while (w.campAt.length < w.camps) {
      const spot = newCampSpot(this.sim, v, w.campAt);
      if (spot < 0) break;
      w.campAt.push(spot);
      touchClaims();
    }
    for (const t of [...w.campAt]) {
      if (campHasWoods(this.sim, v, t)) continue;
      w.campAt = w.campAt.filter((o) => o !== t);
      w.camps = Math.max(0, w.camps - 1);
      for (const [g, n] of Object.entries(r.campDismantle)) v.store[g as Good] = Math.max(0, v.store[g as Good] - n);
      touchClaims();
      if (v.population >= 40) this.sim.emit({ kind: 'roadNews', tick: this.sim.tick, text: `The woodcutters of ${v.name} had felled every tree round their camp, and took it down to build anew where the woods still stand.` });
    }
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
      // Another camp (depositId -1): the second costs campCost, the third twice that; rebuilding
      // a camp that was taken down costs at least campCost, even the first.
      if (depositId === -1) {
        const out: Partial<Record<Good, number>> = {};
        for (const [g, c] of Object.entries(r.campCost)) out[g as Good] = c * Math.max(1, this.camps(v));
        return out;
      }
      if (level > 1) return (r.pitUpgrade.quarry[level - 2] ?? {}) as Partial<Record<Good, number>>;
      return w.campsBuilt > 0 ? { ...r.campCost } as Partial<Record<Good, number>> : {};
    }
    if (id === 'builders') return this.yardCost(level);
    return this.costAt(id, level);
  }

  /** Is there a quarry or mine on this deposit? */
  worked(v: Village, depositId: number): boolean {
    return this.of(v).pits.has(depositId);
  }

  /** Each month: builders work on each project under way; when one is done, it stands. */
  monthly(v: Village): void {
    const w = this.of(v);
    // The builders' yard needs a lot of its own once the town has room for one.
    if (!w.spots.has('builders') && v.population >= CONFIG.buildings.yardLotFrom) {
      const spot = this.spotFor(v, buildingType('builders'));
      if (spot) {
        w.spots.set('builders', spot);
        touchClaims();
      }
    }
    // Bigger towns don't wait a year between works: they start the next as soon as one is done.
    if (this.sim.tick % 3 === v.id % 3 && v.population >= CONFIG.buildings.busyFrom) this.startNext(v);
    for (const p of [...w.projects]) this.work(v, w, p);
  }

  private work(v: Village, w: Works, p: Project): void {
    // Set aside while the builders raise a house for the homeless.
    if (v.buildProgress > 0 && this.occupied(v) > this.yardLevel(v)) return;
    // Downed tools while an enemy army is at the walls or in the streets.
    if (this.sim.forts.locked(v)) return;
    // One crew of builders to each place in the yard: a bigger town doesn't put more hands on one job.
    p.progress += this.crew(v) * (1 - v.alarm) * this.sim.notables.buildGain(v);
    const t = buildingType(p.id);
    if (p.progress < this.workAt(t.id, p.level)) return;
    w.projects = w.projects.filter((o) => o !== p);
    w.turn = 'house';
    if (t.perDeposit) {
      if (p.level > 1) w.pitLevels.set(p.depositId, p.level);
      else w.pits.add(p.depositId);
      touchClaims();
    } else if (t.id === 'camp' && p.depositId === -1) {
      // Another woodcutters' camp, further into the woods (or a new one where the old was taken down).
      this.pitchCamp(v, w);
      return;
    } else {
      if (t.id === 'camp' && p.level === 1) this.pitchCamp(v, w);
      w.built.add(t.id);
      w.levels.set(t.id, p.level);
      this.assignStaff(v);
    }
    if (p.level > 1) {
      if (t.id === 'builders') this.sim.emit({ kind: 'roadNews', tick: this.sim.tick, text: `${v.name} enlarged its builders' yard, and now had ${p.level} works going up at once.` });
      return;
    }
    // Quarries and mines are many and ordinary: only the others make the Chronicle, and only some of them.
    const firstInNation = !this.sim.villagesOf(v.civId).some((o) => o !== v && this.has(o, t.id));
    if ((t.id === 'library' || t.id === 'windmill' || t.id === 'market' || t.id === 'granary' || t.id === 'shipyard' || t.id === 'church' || t.id === 'mint' || t.id === 'hospital' || t.id === 'tourney' || t.id === 'statue') && firstInNation) this.sim.emit({ kind: 'buildingBuilt', tick: this.sim.tick, villageName: v.name, building: t.name });
    if (t.id === 'pasture') this.sim.animals.tame(v);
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
      this.moveCamps(v, w);
      this.assignStaff(v);
      this.produce(v);
      if (v.population < CONFIG.buildings.minPeople) {
        // Even a hamlet puts up a market place, so traders and merchants can reach it.
        if (v.population >= CONFIG.buildings.hamletMarketFrom) this.hamletMarket(v);
        continue;
      }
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
      W.tourneyMood * g('tourney') + W.fairMood * g('fair') + W.arenaMood * g('arena')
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
    if (this.working(v, 'kiln')) {
      const want = Math.min(v.population * W.kilnStone * this.gain(v, 'kiln'), r.cap(v, 'stone') - v.store.stone);
      const byCoal = Math.min(want, v.store.coal / (W.kilnFuelWood / 4));
      const byWood = Math.min(want - byCoal, Math.max(0, v.store.wood - 10) / W.kilnFuelWood);
      v.store.coal -= byCoal * (W.kilnFuelWood / 4);
      v.store.wood -= byWood * W.kilnFuelWood;
      add('stone', Math.max(0, byCoal + byWood));
    }
    // Furnaces burn coal where there is coal; otherwise the charcoal burners eat into the timber.
    if (this.working(v, 'smelter') && v.store.coal >= W.smelterCoal) v.store.coal -= W.smelterCoal;
    else if (this.working(v, 'charcoal')) v.store.wood = Math.max(0, v.store.wood - W.charcoalWood);
    // The steel forge: iron and coal made into steel. With no coal, charcoal from the burners does, at a cost in wood.
    if (this.working(v, 'forge')) {
      let n = Math.min(W.forgeSteelMax, v.population * W.forgeSteel * this.gain(v, 'forge'), v.store.iron, r.cap(v, 'steel') - v.store.steel);
      const byCoal = Math.min(n, v.store.coal);
      const byCharcoal = this.working(v, 'charcoal') ? Math.min(n - byCoal, v.store.wood / W.forgeCharcoalWood) : 0;
      n = Math.max(0, byCoal + byCharcoal);
      v.store.iron -= n;
      v.store.coal -= byCoal;
      v.store.wood -= byCharcoal * W.forgeCharcoalWood;
      add('steel', n);
    }
    if (this.working(v, 'tannery')) add('leather', v.population * W.tanneryLeather * this.gain(v, 'tannery'));
    if (this.working(v, 'weaver')) v.coins += v.population * W.weaverCoins * this.gain(v, 'weaver');
    if (this.working(v, 'inn')) v.coins += this.manned(v, 'inn') * Math.min(W.innMax, sim.trade.pavedNear(v) * W.innCoins + sim.trade.caravans.filter((c) => c.toId === v.id || c.fromId === v.id).length * 0.5);
  }

  /** Pick the next building, pay for it, and (for the newer kinds) set its lot aside. */
  private hamletMarket(v: Village): void {
    const w = this.of(v);
    if (w.built.has('market') || w.projects.length > 0 || !this.payable(v, 'market', 1, -1) || !this.mayStart(v, 'works')) return;
    const t = buildingType('market');
    if (!w.spots.has(t.id)) {
      const spot = this.spotFor(v, t);
      if (!spot) return;
      w.spots.set(t.id, spot);
      touchClaims();
    }
    for (const [g, n] of Object.entries(this.costFor(v, 'market', 1, -1))) v.store[g as Good] -= n!;
    w.projects.push({ id: 'market', depositId: -1, level: 1, progress: 0 });
  }

  private startNext(v: Village): void {
    const w = this.of(v);
    // A bigger yard, once the town is big enough and has saved for it: started whatever else is going on.
    const yl = this.yardWanted(v);
    if (yl && this.payable(v, 'builders', yl, 0)) {
      for (const [g, n] of Object.entries(this.yardCost(yl))) v.store[g as Good] -= n!;
      w.projects.push({ id: 'builders', depositId: 0, level: yl, progress: 0 });
      return;
    }
    if (this.yardLevel(v) - this.occupied(v) <= 0) {
      w.waiting = true;
      return;
    }
    const next = this.choose(v);
    w.waiting = !!next;
    if (!next || !this.mayStart(v, 'works')) return;
    w.waiting = false;
    const t = buildingType(next.id);
    // Every building stands on a tile of its own, set aside before work starts.
    if (next.level === 1 && !t.perDeposit && !w.spots.has(t.id) && !SPREAD.has(t.id)) {
      const spot = this.spotFor(v, t);
      if (!spot) return;
      w.spots.set(t.id, spot);
      touchClaims();
    }
    for (const [g, n] of Object.entries(this.costFor(v, next.id, next.level, next.depositId))) v.store[g as Good] -= n!;
    w.projects.push({ id: next.id, depositId: next.depositId, level: next.level, progress: 0 });
  }

  /** Where a new building goes: the square, a lot in town or at its edge, or beside what it serves. */
  private spotFor(v: Village, t: BuildingType): [number, number] | null {
    const sim = this.sim;
    if (t.id === 'shipyard') {
      const s = shipyardSpot(sim, v);
      return s ? [s.x + 0.5, s.y + 0.5] : null;
    }
    if (t.id === 'fishery') return ownSpot(sim, v, 'fishery');
    if (t.id === 'windmill') return ownSpot(sim, v, t.id) ?? reserveLot(sim, v, CONFIG.buildings.edgeLots);
    if (t.place === 'square') return this.squareSpot(v);
    if (CONFIG.buildings.footprint[t.id]) return this.areaSpot(v, t.id);
    // The granary, market and storehouse stand in town like the newer halls and workshops.
    const place = t.place ?? 'town';
    return reserveLot(sim, v, place === 'edge' ? CONFIG.buildings.edgeLots : 0);
  }

  /**
   * Open ground for a building that covers a block of tiles (an arena, a fairground): just past the houses,
   * every tile dry, free, the town's own or nobody's, and clear of foreign borders. Null if there is no room.
   */
  private areaSpot(v: Village, id: BuildingId): [number, number] | null {
    const sim = this.sim;
    const W = sim.world.width;
    const taken = claimed(sim);
    const houses = houseTiles(sim, v);
    const edge = townSpread(sim, v) + 1;
    const [fw, fh] = CONFIG.buildings.footprint[id]!;
    const R = Math.ceil(edge) + 10;
    let best: [number, number] | null = null;
    let bd = Infinity;
    for (let cy = v.y - R; cy <= v.y + R; cy++) {
      for (let cx = v.x - R; cx <= v.x + R; cx++) {
        const d = Math.hypot(cx - v.x, cy - v.y);
        if (d < edge + Math.max(fw, fh) / 2 || d >= bd) continue;
        const p: [number, number] = [cx + 0.5, cy + 0.5];
        const tiles = footprintTiles(sim, id, p);
        if (tiles.length !== fw * fh) continue;
        const ok = tiles.every((i) => {
          const x = i % W;
          const y = Math.floor(i / W);
          const o = sim.owner[i];
          return walkable(sim.world, x, y) && !taken.has(i) && !houses.has(i) && (o === 0 || o === v.id) && !sim.nearForeign(v.civId, i) && townReach(sim.world, v.x, v.y, x, y);
        });
        if (!ok) continue;
        best = p;
        bd = d;
      }
    }
    return best;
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
      case 'order': {
        // Secret police: wanted where foreign spies have been caught or agitators are at work, where the town
        // is restless, and by rulers at war; a rich treasury pays for them. Kind rulers want little of it.
        const civ = sim.civ(v.civId);
        if (!civ || civ.treasury < CONFIG.unrest.police.coinsPerLevel * 10) return 0;
        const chief = sim.chiefOf(v);
        const spied = sim.spies.caughtIn(v.civId) > 0 ? 1 : 0;
        const agitated = sim.unrest.agitatorsIn(v).length > 0 ? 1.5 : 0;
        const restless = sim.unrest.of(v) > 30 ? 1 : 0;
        const war = sim.war.enemyOf(v.civId) !== null ? 0.5 : 0;
        const mind = chief?.trait === 'cruel' ? 0.6 : chief?.trait === 'wise' ? 0.3 : chief?.trait === 'kind' ? -0.5 : 0;
        return Math.max(0, 0.2 + spied + agitated + restless + war + mind);
      }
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
        return sim.fishersOf(v) >= 2 && !!shipyardSpot(sim, v);
      case 'dairy':
        return sim.animals.tamedOf(v).some((h) => h.kind === 'cattle' || h.kind === 'sheep');
      case 'tannery':
        return sim.animals.tamedOf(v).some((h) => h.kind === 'cattle');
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
    // The town's goals keep their shares back (camps, quarries and mines, which bring the goods in, excepted).
    const exempt = id === 'camp' || id === 'quarry' || id === 'mine';
    const own = id === 'builders' ? 'yard' : undefined;
    const cost = this.costFor(v, id, level, depositId);
    return Object.entries(cost).every(([g, n]) => (exempt ? v.store[g as Good] : this.sim.planner.free(v, g as Good, 'works', own)) >= n!);
  }

  /** Is this building full or stretched, so that a bigger one would help? */
  private stretched(v: Village, id: BuildingId): boolean {
    const sim = this.sim;
    switch (id) {
      case 'granary':
        return sim.trade.fill(v, 'food') > 0.85 || v.population > this.foodRoom(v) * CONFIG.storage.fullAt;
      case 'storehouse':
        return v.population > this.goodsRoom(v) * CONFIG.storage.fullAt || (['wood', 'stone', 'iron', 'wool', 'leather'] as Good[]).some((g) => v.store[g] >= sim.resources.cap(v, g) * 0.9);
      case 'pasture':
        // The pens are full: another is fenced for the herds to grow into.
        return sim.animals.tamedOf(v).reduce((n, h) => n + h.count, 0) >= this.pastureCap(v) * 0.9;
      case 'shipyard': {
        // A bigger yard builds ships faster: worth it when the nation wants more warships than it has.
        const nv = sim.war.navy;
        const have = nv.ships.filter((s) => s.civId === v.civId && s.kind === 'warship').length + nv.orders.filter((o) => o.civId === v.civId).length;
        return nv.fleetWant(v.civId) > have || nv.orders.some((o) => o.yardId === v.id);
      }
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
    // Not one already going up, and only with people free to work in it.
    const going = (id: BuildingId) => w.projects.some((p) => p.id === id);
    const spare = this.staffPool(v) - this.staffed(v) - w.projects.reduce((n, p) => n + this.staffNeed(p.id, 1), 0);
    const can = (id: BuildingId) => knows(id) && !w.built.has(id) && !going(id) && this.staffNeed(id, 1) <= spare && this.affordable(v, id);
    const hungry = v.surplus < v.population * 0.1;
    const wants: BuildingId[] = [];
    if (hungry) wants.push('fields', 'pasture', 'windmill', 'granary');
    wants.push('camp');
    // A deposit with nothing on it yet: dig it.
    for (const d of sim.resources.depositsOf(v)) {
      if (w.pits.has(d.id) || w.projects.some((p) => p.depositId === d.id)) continue;
      // Nothing new goes up near another nation's border.
      if (sim.nearForeign(v.civId, d.y * sim.world.width + d.x)) continue;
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
      if (!d || w.projects.some((p) => p.depositId === id)) continue;
      const l = this.pitLevel(v, id);
      const kind: BuildingId = d.kind === 'stone' ? 'quarry' : 'mine';
      if (l >= CONFIG.buildings.maxLevel || d.amount < r.pitUpgradeLeft * l || v.population < 80 * l) continue;
      if ((crew.sites.get(id) ?? 0) < r.workersPerDeposit * l || v.store[d.kind] > sim.resources.cap(v, d.kind) * 0.7) continue;
      if (this.payable(v, kind, l + 1, id)) return { id: kind, depositId: id, level: l + 1 };
    }
    // The camp was taken down when its woods were cut: build a new one where trees still stand.
    if (!going('camp') && w.built.has('camp') && this.camps(v) === 0 && sim.resources.forestOf(v) > 0 && newCampSpot(sim, v, []) >= 0 && this.payable(v, 'camp', 1, -1)) return { id: 'camp', depositId: -1, level: 1 };
    // Another woodcutters' camp, when the woodcutters there are all the camps can take and timber is short.
    if (!going('camp') && this.camps(v) >= 1 && this.camps(v) < r.maxCamps && crew.wood >= sim.resources.woodcutterRoom(v) && v.store.wood < sim.resources.cap(v, 'wood') * 0.6 && sim.resources.forestOf(v) * r.woodcuttersPerForest > crew.wood + r.woodcuttersPerCamp && this.payable(v, 'camp', 1, -1)) return { id: 'camp', depositId: -1, level: 1 };
    wants.push('fields', 'granary', 'storehouse', 'pasture', 'windmill', 'shipyard', 'market');
    // The newer buildings: no limit on how many, but the ones the town's situation calls for come first.
    const scored = CIVIC.filter((id) => !w.built.has(id) && this.suits(v, id))
      .map((id) => ({ id, score: this.need(v, CATEGORY[id]) * this.taste(v, id) }))
      .sort((a, b) => b.score - a.score);
    for (const s of scored) wants.push(s.id);
    // Stores first, once the town has outgrown them: without room to keep it, food and goods go to waste.
    for (const id of ['granary', 'storehouse'] as BuildingId[]) {
      const l = this.level(v, id);
      if (l >= CONFIG.storage.maxLevel || going(id)) continue;
      const room = id === 'granary' ? this.foodRoom(v) : this.goodsRoom(v);
      if (v.population <= room * CONFIG.storage.fullAt) continue;
      if (l === 0) {
        if (can(id)) return { id, depositId: 0, level: 1 };
      } else if (this.affordable(v, id, l + 1)) return { id, depositId: 0, level: l + 1 };
    }
    for (const id of wants) {
      if (id === 'pasture' && (!sim.animals.tameable(v) || !pastureSpot(sim, v))) continue;
      if (id === 'storehouse' && !this.stretched(v, 'storehouse')) continue;
      if (id === 'shipyard' && !shipyardSpot(sim, v)) continue;
      if (can(id)) return { id, depositId: 0, level: 1 };
    }
    // Nothing new to build: enlarge what is full or too small for the town.
    const b = CONFIG.buildings;
    for (const id of ['granary', 'storehouse', 'pasture', 'fields', 'windmill', 'market', 'camp', 'shipyard'] as BuildingId[]) {
      const l = this.level(v, id);
      // Stores grow as long as the town does; the rest stop at the usual size.
      const store = id === 'granary' || id === 'storehouse';
      const pens = id === 'pasture';
      if (l === 0 || l >= (store ? CONFIG.storage.maxLevel : pens ? b.pastureMaxPens : b.maxLevel) || going(id)) continue;
      if (!store && !pens && v.population < b.peopleForLevel[l + 1]) continue;
      if (!this.stretched(v, id) || !this.affordable(v, id, l + 1)) continue;
      return { id, depositId: 0, level: l + 1 };
    }
    return null;
  }

  forgetVillage(id: number): void {
    this.byVillage.delete(id);
  }
}
