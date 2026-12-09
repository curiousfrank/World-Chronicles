// The simulation: everything that changes over time.
// Pure logic: no drawing, no browser code. One tick = one in-game month.

import type { CommandTraitId } from './command';
import { CONFIG } from '../config';
import { householdSize, houseTiles, townLots, townSpread } from './town';
import { fieldStillGood, fieldTiles, newFieldTile, newPenTile, penStillGood } from './sites';
import { OutpostSystem } from './outposts';
import { Rng } from './rng';
import { generateWorld, tileAt, walkable, type World } from './world';
import { TILE_NAMES, Tile } from './tiles';
import { makeFamilyName, makeGivenName, makePlaceName } from './names';
import { Chronicle } from './chronicle';
import { FireSystem } from './fire';
import { PatrolSystem } from './patrols';
import { RoyalSystem } from './royals';
import { LeaverSystem } from './leavers';
import { FishSystem } from './fish';
import { sameLand } from './land';
import { Nav } from './nav';
import { RuinSystem, type Ruin } from './ruins';
import { BanditSystem } from './bandits';
import { WarSystem, pairKey } from './war';
import { FortSystem } from './forts';
import { TradeSystem } from './trade';
import { AnimalSystem } from './animals';
import { LoyaltySystem } from './loyalty';
import { NotableSystem } from './notables';
import { Planner } from './planner';
import { SeasonSystem } from './seasons';
import { GovernorSystem } from './governors';
import { LordSystem } from './lords';
import { DiplomacySystem } from './diplomacy';
import { BuildingSystem } from './buildings';
import { SpySystem } from './spies';
import { UnrestSystem } from './unrest';
import { StrongholdSystem } from './strongholds';
import { TechSystem, type TechId } from './tech';
import { ResourceSystem, emptyStore, type Ore, type Store } from './resources';

export interface Point {
  x: number;
  y: number;
}

export type Trait = 'kind' | 'cruel' | 'wise' | 'foolish' | 'brave';
export const TRAITS: Trait[] = ['kind', 'cruel', 'wise', 'foolish', 'brave'];
export type Sex = 'f' | 'm';

/** A named person: a chief or an heir. Everyone else is just a number. */
export interface Character {
  id: number;
  name: string;
  /** Family name. A chief's family is their dynasty. */
  family: string;
  sex: Sex;
  age: number;
  trait: Trait;
  alive: boolean;
  /** The chief this person is the child of, if any. */
  parentId: number | null;
  /** Enemies felled in battle (heroes). */
  kills?: number;
  /** Set for heroes: the people they are a hero of. */
  heroOf?: number;
  /** The age at which old age will take them (60 to 90), unless something else does first. */
  lifespan?: number;
  /** Heirs: standing won with the villages and in war (0 to 100). */
  renown?: number;
  /** Generals: experience of leading armies in battle. */
  xp?: number;
  /** Generals: what kind of commander they are (gifts and failings in the field). */
  command?: CommandTraitId[];
  /** Held captive (by outlaws, or by an enemy in war) until ransomed. */
  captive?: boolean;
  /** A governor's favour with the crown, won by royal visits: adds to the town's loyalty. */
  favour?: number;
  /** Lords, heroes and heirs: how much they want, 0 to 1. */
  ambition?: number;
  /** Rulers: the name their deeds have earned them (the Faithful, the Treacherous...). */
  epithet?: string;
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
  /** Player-dropped bands have a chief and heir; settler groups don't. */
  chiefId: number;
  heirIds: number[];
  /** Set for settlers: the civilization and village that sent them. */
  civId: number | null;
  fromVillageId: number | null;
  /** Settlers turned away from their site: how many times they have looked again, and whether they are walking home. */
  retries?: number;
  homeward?: boolean;
}

/** A people with one name, one colour and one chief. */
export interface Civ {
  id: number;
  name: string;
  color: string;
  capitalId: number;
  chiefId: number;
  heirIds: number[];
  alive: boolean;
  foundedTick: number;
  /** How many chiefs this civilization has had. */
  chiefCount: number;
  /** How many villages it has ever founded. */
  villagesFounded: number;
  /** Living heroes of this people. */
  heroIds: number[];
  /** Enemy soldiers its soldiers (and towers) have killed, and its own soldiers lost: in battle, and to hunger or anything else. */
  kills?: number;
  lostInBattle?: number;
  lostOther?: number;
  /** The throne is empty until this tick (no heir or hero was left to take it). */
  interregnumUntil?: number;
  /** Coins in the nation's treasury at the capital, filled by taxes. */
  treasury: number;
  /** The ruler's husband or wife, who reigns beside them as king or queen. */
  consortId?: number;
  /** Founded by outlaws: how far other rulers distrust it (0 to 100); it fades year by year. */
  stigma?: number;
  /** Broke away from this nation: rebels until rebelUntil, unrecognised by other rulers, then a lawful kingdom. */
  rebelOf?: number;
  rebelUntil?: number;
  /** Royal guards at home in the capital (undefined: not yet counted, a new nation's few). */
  guards?: number;
}

export interface Village {
  id: number;
  civId: number;
  name: string;
  color: string;
  /** Centre tile. */
  x: number;
  y: number;
  population: number;
  food: number;
  huts: number;
  /** How many of its houses (the oldest, by the square, first) are built of stone. */
  stoneHouses?: number;
  /** Builder-months put into the stone house going up. */
  stoneWork?: number;
  /** Share of its workers with metal tools this year (1 = all). */
  tools?: number;
  /** 0-100, from food and recent deaths. */
  mood: number;
  /** Houses are on fire until this tick (troops set them alight). */
  burnUntil: number;
  /** Huts burned in the latest fires; their ruins stand until rebuilt or cleared. */
  burnedHuts: number;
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
  /** Largest population ever reached. */
  peakPopulation: number;
  /** Years in a row with spare food (for sending settlers). */
  surplusYears: number;
  /** Tick settlers last left, or -Infinity. */
  lastSettlersTick: number;
  /** Radius of land claimed so far. */
  claimRadius: number;
  /** Wood, stone and metals in the village store (food is kept in food). */
  store: Store;
  /** Share of its people with wool for clothes this month (0 to 1). */
  clothed: number;
  /** What moved this village's mood last month, for the panel: reason and points. */
  moodWhy?: [string, number][];
  /** Share of its outside workers hiding from a battle nearby (0 to 1). */
  alarm: number;
  /** Coins in the village purse. */
  coins: number;
  /** The royal keep: 0 none, 1 timber, 2 stone; and work done on the next stage. */
  keepLevel: number;
  keepWork: number;
  /** Fields it has made (each one tile of fertile land), and work done on the next. */
  farms: number;
  farmWork: number;
  /** The tiles its fields lie on: fixed once made (see makeFields). */
  fieldAt: number[];
  /** The tile of its livestock pen, once it has one; -1 before. */
  penAt: number;
  /** Its founders have cleared their first fields. */
  firstFields?: boolean;
  /** Years of famine or misery in a row. */
  hardYears?: number;
  /** Years in a row it has been a hamlet too small to build anything. */
  smallYears?: number;
  /** Until when a royal visit lifts the town (tick). */
  royalVisit?: number;
  /** Had a famine this year. */
  famished?: boolean;
  /** The furthest its houses have ever reached from the square (tiles). */
  reach?: number;
  /** Its haul carts have a horse team: loads reach town faster. */
  horseCart?: boolean;
}

/** A copy of a character at the moment of an event, so history keeps it. */
export interface CharSnap {
  id: number;
  name: string;
  family: string;
  sex: Sex;
  age: number;
  trait: Trait;
}

/** Things that happened this tick, for the Chronicle and the UI. */
export type SimEvent =
  | { kind: 'bandDropped'; tick: number; bandId: number; x: number; y: number; population: number; chief: CharSnap; terrain: string }
  | { kind: 'bandJoined'; tick: number; bandId: number; villageId: number; villageName: string; population: number }
  | { kind: 'bandDiedOut'; tick: number; bandId: number; chief: CharSnap }
  | { kind: 'villageFounded'; tick: number; villageId: number; villageName: string; civName: string; chief: CharSnap; population: number; terrain: string }
  | { kind: 'famine'; tick: number; villageId: number; villageName: string; deaths: number }
  | { kind: 'villageDiedOut'; tick: number; villageId: number; villageName: string; civName: string; cause: string }
  | { kind: 'hutBuilt'; tick: number; villageId: number; huts: number }
  | { kind: 'chiefDied'; tick: number; civId: number; civName: string; villageName: string; chief: CharSnap; cause: string; successor: CharSnap | null; relation: string | null; newDynasty: boolean }
  | { kind: 'heirBorn'; tick: number; civId: number; civName: string; chief: CharSnap; heir: CharSnap }
  | { kind: 'heirDied'; tick: number; civId: number; civName: string; chief: CharSnap; heir: CharSnap }
  | { kind: 'civEnded'; tick: number; civId: number; civName: string; chief: CharSnap | null; cause: string; multiVillage: boolean }
  // Used from step 7 (god powers) and step 8 (expansion):
  | { kind: 'godPower'; tick: number; text: string }
  | { kind: 'settlersLeft'; tick: number; fromName: string; civName: string; chiefName: string; population: number }
  | { kind: 'colonyFounded'; tick: number; villageId: number; villageName: string; fromName: string; civName: string; distance: number }
  | { kind: 'bordersMet'; tick: number; civA: string; civB: string; placeName: string }
  | { kind: 'capitalMoved'; tick: number; civName: string; oldName: string; newName: string; chiefName: string }
  | { kind: 'warDeclared'; tick: number; attacker: string; defender: string; attackerChief: CharSnap; defenderChief: CharSnap; target: string; cause: string }
  | { kind: 'battle'; tick: number; attacker: string; defender: string; placeName: string }
  | { kind: 'villageCaptured'; tick: number; villageName: string; winner: string; loser: string; winnerChief: CharSnap; sacked: number; wasCapital: boolean; terms?: string; broken?: boolean }
  | { kind: 'warEnded'; tick: number; attacker: string; defender: string; result: string; deadAttackers: number; deadDefenders: number; years: number }
  | { kind: 'chiefRidesOut'; tick: number; civName: string; chief: CharSnap }
  | { kind: 'armyBroke'; tick: number; civName: string; fled: number }
  | { kind: 'fortBuilt'; tick: number; villageName: string; civName: string; what: 'palisade' | 'towers' | 'stoneWalls' | 'keep' }
  | { kind: 'siegeEngine'; tick: number; villageName: string; attacker: string; engine: 'ram' | 'tower' | 'catapult' }
  | { kind: 'wallBreached'; tick: number; villageName: string; attacker: string; gate: boolean; stone: boolean }
  | { kind: 'villageBurned'; tick: number; villageName: string; attacker: string; defender: string; huts: number }
  | { kind: 'heroRises'; tick: number; civName: string; hero: CharSnap; kills: number; placeName: string }
  | { kind: 'heroFell'; tick: number; civName: string; hero: CharSnap; kills: number; placeName: string }
  | { kind: 'depositFound'; tick: number; villageName: string; ore: Ore; fresh: boolean }
  | { kind: 'depositSpent'; tick: number; villageName: string; ore: Ore }
  | { kind: 'tradeBegan'; tick: number; fromName: string; toName: string; ware: string; sameCiv: boolean }
  | { kind: 'caravanRobbed'; tick: number; victim: string; robber: string; tax: boolean; coins: number; ware: string | null; amount: number }
  | { kind: 'herdHuntedOut'; tick: number; villageName: string; animal: string }
  | { kind: 'techLearned'; tick: number; civName: string; tech: TechId; chiefName: string; newAge: string | null }
  | { kind: 'governorFell'; tick: number; villageName: string; governor: CharSnap; how: string }
  | { kind: 'armyUnpaid'; tick: number; civName: string }
  | { kind: 'villagersFled'; tick: number; villageName: string; walled: boolean }
  | { kind: 'traderTurnedBack'; tick: number; villageName: string; besieger: string }
  | { kind: 'townStarved'; tick: number; villageName: string; attacker: string }
  | { kind: 'sallyOut'; tick: number; villageName: string; defenders: number; attackers: number; why?: 'hungry' | 'strong' | 'relief' }
  | { kind: 'sallyBroken'; tick: number; villageName: string }
  | { kind: 'outpostFounded'; tick: number; villageName: string; what: string; tiles: number }
  | { kind: 'outpostSpent'; tick: number; villageName: string }
  | { kind: 'militiaRaised'; tick: number; villageName: string; count: number }
  | { kind: 'siegeCamp'; tick: number; civName: string; villageName: string }
  | { kind: 'villageCoerced'; tick: number; civName: string; villageName: string; soldiers: number; food: number }
  | { kind: 'armySplit'; tick: number; civName: string; leader: CharSnap; royal: boolean; soldiers: number; villageName: string; mainTarget: string }
  | { kind: 'columnStruck'; tick: number; civName: string; leader: CharSnap | null; villageName: string; killed: number }
  | { kind: 'royalFell'; tick: number; civName: string; who: CharSnap; placeName: string; governor: boolean }
  | { kind: 'governorLeads'; tick: number; civName: string; governor: CharSnap; villageName: string }
  | { kind: 'banditNews'; tick: number; text: string }
  | { kind: 'roadNews'; tick: number; text: string }
  | { kind: 'strongholdBuilt'; tick: number; civName: string; fortName: string; from: string; toward: string; supply: boolean }
  | { kind: 'strongholdFell'; tick: number; civName: string; fortName: string; enemy: string; garrison: number }
  | { kind: 'strongholdSpotted'; tick: number; civName: string; enemy: string; soldiers: number }
  | { kind: 'riot'; tick: number; villageName: string; civName: string; killed: number; food: number; agitated: boolean }
  | { kind: 'uprising'; tick: number; villageName: string; civName: string; rebels: number; soldiers: number; won: boolean; rebelsDead: number; soldiersDead: number; agitated: boolean; governor: CharSnap | null }
  | { kind: 'agitatorCaught'; tick: number; spyCiv: string; villageName: string; months: number; police: boolean }
  | { kind: 'spyCaught'; tick: number; spyCiv: string; hostCiv: string; villageName: string; hostChief: string; hanged: boolean }
  | { kind: 'ransomPaid'; tick: number; payer: string; holder: string; who: CharSnap | null; count: number; coins: number }
  | { kind: 'heroTaken'; tick: number; civName: string; captor: string; who: CharSnap; placeName: string }
  | { kind: 'townFire'; tick: number; villageName: string; houses: number; lost: number; months: number; cause: string; firefightersDied?: number }
  | { kind: 'fleetSailed'; tick: number; civName: string; port: string; target: string; transports: number; warships: number }
  | { kind: 'warshipsOut'; tick: number; civName: string; port: string; count: number }
  | { kind: 'armyLanded'; tick: number; civName: string; target: string; soldiers: number }
  | { kind: 'shipSunk'; tick: number; civName: string; kind2: 'transport' | 'warship'; drowned: number }
  | { kind: 'seaBattle'; tick: number; attacker: string; defender: string; placeName: string }
  | { kind: 'pillaged'; tick: number; civName: string; villageName: string }
  | { kind: 'foodRaid'; tick: number; civName: string; villageName: string; food: number; soldiers: number; killed: number; target: string }
  | { kind: 'armyHungry'; tick: number; civName: string }
  | { kind: 'generalSeasoned'; tick: number; civName: string; general: CharSnap; rank: number }
  | { kind: 'villageRaided'; tick: number; villageName: string; raider: string; victim: string; killed: number; loot: number }
  | { kind: 'discovered'; tick: number; civA: string; civB: string; placeName: string; how: string }
  | { kind: 'peopleLeft'; tick: number; villageName: string; count: number; toOwn: number; abroad: number; wilds: number }
  | { kind: 'consortDied'; tick: number; civName: string; chief: CharSnap; consort: CharSnap }
  | { kind: 'outpostBurned'; tick: number; villageName: string; raider: string; what: string }
  | { kind: 'villageRevolted'; tick: number; villageName: string; oldCiv: string; newCiv: string; leader: CharSnap; wasGovernor: boolean }
  | { kind: 'civilWar'; tick: number; oldCiv: string; newCiv: string; king: CharSnap; claimant: CharSnap; seat: string; villages: number }
  | { kind: 'buildingBuilt'; tick: number; villageName: string; building: string }
  | { kind: 'herdTamed'; tick: number; villageName: string; animal: string }
  | { kind: 'heroDied'; tick: number; civName: string; hero: CharSnap; kills: number };

export function snap(c: Character): CharSnap {
  return { id: c.id, name: c.name, family: c.family, sex: c.sex, age: c.age, trait: c.trait };
}

export class Sim {
  readonly world: World;
  readonly rng: Rng;
  tick = 0;
  bands: Band[] = [];
  villages: Village[] = [];
  civs: Civ[] = [];
  characters = new Map<number, Character>();
  events: SimEvent[] = [];
  readonly chronicle: Chronicle;
  readonly war: WarSystem;
  readonly spies: SpySystem;
  readonly unrest: UnrestSystem;
  readonly strongholds: StrongholdSystem;
  readonly fire: FireSystem;
  readonly bandits: BanditSystem;
  readonly patrols: PatrolSystem;
  readonly royals: RoyalSystem;
  readonly leavers: LeaverSystem;
  readonly fish: FishSystem;
  /** Towns looted or sacked lately, and the month they were last plundered (for the map's fire badges). */
  readonly looted = new Map<number, number>();
  /** Towns taken in war lately, and the month they fell (for the map's breaking-shield badges). */
  readonly captured = new Map<number, number>();
  readonly nav: Nav;
  readonly notables: NotableSystem;
  readonly seasons: SeasonSystem;
  readonly planner: Planner;
  readonly ruins: RuinSystem;
  readonly forts: FortSystem;
  readonly resources: ResourceSystem;
  readonly outposts: OutpostSystem;
  readonly trade: TradeSystem;
  readonly animals: AnimalSystem;
  readonly tech: TechSystem;
  readonly governors: GovernorSystem;
  readonly lords: LordSystem;
  readonly diplomacy: DiplomacySystem;
  readonly loyalty: LoyaltySystem;
  readonly buildings: BuildingSystem;
  /** Per tile: the tick a drought there ends (0 = no drought). */
  readonly droughtUntil: Int32Array;
  /** Per tile: the id of the village that claimed it (0 = nobody). */
  readonly owner: Int32Array;
  /** Tiles each village has claimed. */
  readonly claims = new Map<number, number[]>();
  /** Goes up whenever claims change, so drawing knows to refresh. */
  claimVersion = 0;
  private buffers = new Map<number, { ver: number; near: Uint8Array }>();

  /**
   * Per tile, 1 where it lies within CONFIG.expansion.foreignBufferTiles of land another nation
   * holds: a nation founds no town, raises no building and claims no new land there.
   * civId -1 (a band with no nation) counts every nation's land as foreign.
   */
  foreignBuffer(civId: number): Uint8Array {
    const c = this.buffers.get(civId);
    if (c && c.ver === this.claimVersion) return c.near;
    const W = this.world.width;
    const H = this.world.height;
    const N = W * H;
    const civOf = new Map<number, number>();
    for (const v of this.villages) civOf.set(v.id, v.civId);
    // Chamfer distance in thirds of a tile (3 straight, 4 diagonal), out to the buffer.
    const R = CONFIG.expansion.foreignBufferTiles * 3;
    const d = new Uint16Array(N).fill(R + 1);
    for (let i = 0; i < N; i++) {
      const o = this.owner[i];
      if (o !== 0 && civOf.get(o) !== civId) d[i] = 0;
    }
    // Other peoples' frontier forts hold the land round them as a border would.
    for (const f of this.strongholds.heldBy()) if (f.civId !== civId) d[f.y * W + f.x] = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let m = d[i];
      if (m === 0) continue;
      if (x > 0) m = Math.min(m, d[i - 1] + 3);
      if (y > 0) {
        m = Math.min(m, d[i - W] + 3);
        if (x > 0) m = Math.min(m, d[i - W - 1] + 4);
        if (x < W - 1) m = Math.min(m, d[i - W + 1] + 4);
      }
      d[i] = m;
    }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      let m = d[i];
      if (m === 0) continue;
      if (x < W - 1) m = Math.min(m, d[i + 1] + 3);
      if (y < H - 1) {
        m = Math.min(m, d[i + W] + 3);
        if (x < W - 1) m = Math.min(m, d[i + W + 1] + 4);
        if (x > 0) m = Math.min(m, d[i + W - 1] + 4);
      }
      d[i] = m;
    }
    const near = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (d[i] <= R) near[i] = 1;
    this.buffers.set(civId, { ver: this.claimVersion, near });
    return near;
  }

  /** Is this tile too close to a foreign border for this nation to found, build or claim on? */
  nearForeign(civId: number | null, i: number): boolean {
    return this.foreignBuffer(civId ?? -1)[i] === 1;
  }

  /** Pairs of civilizations whose borders have met (for the Chronicle). */
  readonly metPairs = new Set<string>();
  /** Nation id -> the foreign towns its people have seen. Nobody knows of a town until someone has been near it. */
  readonly known = new Map<number, Set<number>>();

  /** Does this nation know of this town? (Its own towns it always knows.) */
  knowsOf(civId: number, v: Village): boolean {
    return v.civId === civId || (this.known.get(civId)?.has(v.id) ?? false);
  }

  /** A nation learns of a foreign town. The first town of a people it learns of, it meets that people. */
  learnOf(civId: number, v: Village, how: string): void {
    if (v.civId === civId) return;
    let set = this.known.get(civId);
    if (!set) this.known.set(civId, (set = new Set()));
    if (set.has(v.id)) return;
    set.add(v.id);
    const key = pairKey(civId, v.civId);
    if (this.metPairs.has(key)) return;
    this.metPairs.add(key);
    const a = this.civ(civId);
    const b = this.civ(v.civId);
    if (a && b) this.emit({ kind: 'discovered', tick: this.tick, civA: a.name, civB: b.name, placeName: v.name, how });
  }

  /**
   * Every few months: what each people's eyes see. Towns see the land round
   * them; scouts, traders, soldiers, settlers and camp workers see what they
   * pass. Soldiers who come to attack give away the town they marched from.
   */
  private lookAround(): void {
    const s = CONFIG.discovery;
    const eyes: { civId: number; x: number; y: number; r: number; how: string }[] = [];
    for (const v of this.villages) eyes.push({ civId: v.civId, x: v.x, y: v.y, r: v.claimRadius + s.townSight, how: 'herders' });
    for (const o of this.outposts.outposts) eyes.push({ civId: o.civId, x: o.x, y: o.y, r: s.campSight, how: 'woodcutters' });
    for (const sc of this.outposts.scouts) eyes.push({ civId: sc.civId, x: sc.x, y: sc.y, r: s.scoutSight, how: 'scouts' });
    for (const f of this.strongholds.forts) if (f.built >= 1) eyes.push({ civId: f.civId, x: f.x, y: f.y, r: CONFIG.strongholds.sight, how: 'lookouts' });
    for (const sp of this.spies.missions) eyes.push({ civId: sp.civId, x: sp.x, y: sp.y, r: CONFIG.spies.sight, how: 'spies' });
    for (const c of this.trade.caravans) eyes.push({ civId: c.civId, x: c.x, y: c.y, r: s.travellerSight, how: 'traders' });
    for (const b of this.bands) if (b.civId !== null) eyes.push({ civId: b.civId, x: b.x, y: b.y, r: s.travellerSight, how: 'settlers' });
    for (const so of this.war.soldiers) eyes.push({ civId: so.civId, x: so.x, y: so.y, r: s.soldierSight, how: 'soldiers' });
    for (const sh of this.war.navy.ships) eyes.push({ civId: sh.civId, x: sh.x, y: sh.y, r: s.scoutSight, how: 'sailors' });
    for (const v of this.villages) {
      for (const e of eyes) {
        if (e.civId === v.civId || this.knowsOf(e.civId, v)) continue;
        if (Math.abs(e.x - v.x) > e.r || Math.abs(e.y - v.y) > e.r) continue;
        if (Math.hypot(e.x - v.x, e.y - v.y) <= e.r) this.learnOf(e.civId, v, e.how);
      }
    }
    // Attackers seen at the gates give away where they came from.
    for (const so of this.war.soldiers) {
      const home = this.village(so.homeId);
      if (!home) continue;
      for (const v of this.villages) {
        if (v.civId === so.civId || this.knowsOf(v.civId, home)) continue;
        if (Math.hypot(so.x - v.x, so.y - v.y) <= v.claimRadius + s.townSight) this.learnOf(v.civId, home, 'prisoners');
      }
    }
  }

  /** Events from player actions between ticks, written at the next tick. */
  private pendingEvents: SimEvent[] = [];
  private nextId = 1;
  private colorIndex = 0;

  constructor(seed: number) {
    this.world = generateWorld(seed);
    // A separate random stream from world generation, still fixed by the seed.
    this.rng = new Rng((seed ^ 0x9e3779b9) >>> 0);
    this.chronicle = new Chronicle(seed);
    this.war = new WarSystem(this);
    this.spies = new SpySystem(this);
    this.unrest = new UnrestSystem(this);
    this.strongholds = new StrongholdSystem(this);
    this.forts = new FortSystem(this);
    this.droughtUntil = new Int32Array(this.world.width * this.world.height);
    this.owner = new Int32Array(this.world.width * this.world.height);
    this.resources = new ResourceSystem(this, seed);
    this.outposts = new OutpostSystem(this);
    this.trade = new TradeSystem(this);
    this.animals = new AnimalSystem(this, seed);
    this.tech = new TechSystem(this, seed);
    this.governors = new GovernorSystem(this);
    this.lords = new LordSystem(this);
    this.diplomacy = new DiplomacySystem(this);
    this.loyalty = new LoyaltySystem(this);
    this.buildings = new BuildingSystem(this);
    this.fire = new FireSystem(this);
    this.bandits = new BanditSystem(this);
    this.patrols = new PatrolSystem(this);
    this.royals = new RoyalSystem(this);
    this.leavers = new LeaverSystem(this);
    this.fish = new FishSystem(this);
    this.nav = new Nav(this);
    this.notables = new NotableSystem(this);
    this.seasons = new SeasonSystem(this);
    this.planner = new Planner(this);
    this.ruins = new RuinSystem(this);
  }

  /**
   * Settlers level the ground where they build: the land inside the town
   * evens out to the height of its centre, blending into the hills round it.
   */
  levelSite(v: Village): void {
    const w = this.world;
    if (!w.elev) return;
    const W = w.width;
    const c = w.elev[v.y * W + v.x];
    const r = CONFIG.town.maxRadius + 2;
    for (let dy = -r - 2; dy <= r + 2; dy++) for (let dx = -r - 2; dx <= r + 2; dx++) {
      const x = v.x + dx;
      const y = v.y + dy;
      if (x < 0 || y < 0 || x >= W || y >= w.height) continue;
      const t = w.tiles[y * W + x];
      if (t === 0 || t === 4) continue;
      const d = Math.hypot(dx, dy);
      const k = d <= r ? 1 : Math.max(0, 1 - (d - r) / 2);
      const i = y * W + x;
      w.elev[i] = w.elev[i] * (1 - k) + c * k;
    }
    w.version = (w.version ?? 0) + 1;
  }

  /** Record an event now; it is written into the Chronicle straight away. */
  emit(e: SimEvent): void {
    this.events.push(e);
    this.pendingEvents.push(e);
  }

  flushChronicle(): void {
    this.chronicle.record(this.pendingEvents, this.year, this.villages);
    this.pendingEvents = [];
  }

  get year(): number {
    return Math.floor(this.tick / CONFIG.time.ticksPerYear);
  }

  get month(): number {
    return this.tick % CONFIG.time.ticksPerYear;
  }

  char(id: number): Character {
    const c = this.characters.get(id);
    if (!c) throw new Error(`No character ${id}`);
    return c;
  }

  civ(id: number): Civ | undefined {
    return this.civs.find((c) => c.id === id);
  }

  village(id: number): Village | undefined {
    return this.villages.find((v) => v.id === id);
  }

  livingCivs(): Civ[] {
    return this.civs.filter((c) => c.alive);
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
    const c = CONFIG.chiefs;
    const family = makeFamilyName(this.rng, this.takenFamilies());
    const chief = this.newCharacter(family, this.rng.int(c.chiefStartAge[0], c.chiefStartAge[1]), null);
    const heir = this.newCharacter(family, this.rng.int(c.heirStartAge[0], c.heirStartAge[1]), chief.id);
    const band: Band = { id: this.nextId++, x: x + 0.5, y: y + 0.5, population, path: [], ticksWalked: 0, chiefId: chief.id, heirIds: [heir.id], civId: null, fromVillageId: null };
    this.emit({ kind: 'bandDropped', tick: this.tick, bandId: band.id, x, y, population, chief: snap(chief), terrain: TILE_NAMES[tileAt(this.world, x, y)] });

    // Dropped right next to a village: join it straight away.
    const near = this.nearestVillage(x, y);
    if (near && dist(near, { x, y }) <= CONFIG.bands.joinVillageRadius) {
      this.joinVillage(band, near);
      return null;
    }

    band.path = this.onFoot(x, y, this.planRoute({ x, y }));
    this.bands.push(band);
    return null;
  }

  // ---------------------------------------------------------------- the tick

  step(): void {
    this.events = [];
    this.updateBands();
    this.refreshLandFood(); // cheap, and picks up droughts starting or ending
    this.animals.monthly();
    this.seasons.monthly();
    for (const v of [...this.villages]) this.updateVillage(v);
    this.outposts.monthly();
    if (this.tick % CONFIG.discovery.everyMonths === 0) this.lookAround();
    this.spies.monthly();
    this.unrest.monthly();
    this.strongholds.monthly();
    this.war.monthly();
    this.trade.monthly();
    this.bandits.monthly();
    this.patrols.monthly();
    this.royals.monthly();
    this.leavers.monthly();
    this.fish.monthly();
    this.desertSieges();
    for (const civ of this.civs) if (civ.alive && civ.interregnumUntil !== undefined && this.tick >= civ.interregnumUntil) this.endInterregnum(civ);
    // This month's happenings belong to the year that is ending.
    this.flushChronicle();
    this.tick++;
    if (this.tick % CONFIG.time.ticksPerYear === 0) {
      this.chronicle.endOfYear(this.year - 1, (id) => this.village(id)?.population ?? null);
      for (const v of this.villages) v.deathsThisYear = 0;
      this.yearlyCharacters();
      this.governors.yearly();
      this.lords.yearly();
      this.diplomacy.yearly();
      this.loyalty.yearly();
      this.unrest.yearly();
      this.strongholds.yearly();
      this.migrate();
      this.leaveCrowdedTowns();
      this.abandonHardTowns();
      this.ruins.yearly();
      this.royals.yearly();
      this.notables.yearly();
      this.outlawsYearly();
      this.rebelsYearly();
      this.buildings.yearly();
      this.plagueYear();
      this.studyYear();
      this.yearlyExpansion();
      this.resources.yearly();
      this.outposts.yearly();
      this.animals.yearly();
      this.tech.yearly();
      this.trade.yearly();
      this.forts.yearly();
      this.spies.yearly();
      this.war.yearly();
      this.flushChronicle();
    }
    // Rounding in all the taking and giving can leave a store a hair below nothing: call it empty.
    for (const v of this.villages) {
      if (v.food < 0 && v.food > -1e-6) v.food = 0;
      if (v.coins < 0 && v.coins > -1e-6) v.coins = 0;
      for (const g of Object.keys(v.store) as (keyof typeof v.store)[]) if (v.store[g] < 0 && v.store[g] > -1e-6) v.store[g] = 0;
    }
  }

  /** Write player actions taken while paused into the Chronicle at once. */
  flushPlayerActions(): void {
    if (this.pendingEvents.length > 0) this.flushChronicle();
  }

  /** Give a ruler a husband or wife of about their age, from another family. */
  marry(civ: Civ): void {
    const chief = this.char(civ.chiefId);
    if (!chief || !chief.alive || chief.age < CONFIG.chiefs.adultAge || civ.consortId !== undefined) return;
    const age = Math.max(CONFIG.chiefs.adultAge, chief.age + this.rng.int(-6, 4));
    const spouse = this.newCharacter(makeFamilyName(this.rng, this.takenFamilies()), age, null);
    spouse.sex = chief.sex === 'f' ? 'm' : 'f';
    spouse.name = makeGivenName(this.rng, spouse.sex);
    civ.consortId = spouse.id;
  }

  newCharacter(family: string, age: number, parentId: number | null): Character {
    const sex: Sex = this.rng.chance(0.5) ? 'f' : 'm';
    const ch: Character = {
      id: this.nextId++,
      name: makeGivenName(this.rng, sex),
      family,
      sex,
      age,
      trait: this.rng.pick(TRAITS),
      alive: true,
      parentId,
    };
    // Old age comes for most in their seventies, for a few at 60 and a lucky few at 90.
    const c = CONFIG.chiefs;
    const u = Math.max(1e-9, this.rng.next());
    const gauss = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.rng.next());
    ch.lifespan = Math.round(Math.max(c.lifespanRange[0], Math.min(c.lifespanRange[1], c.lifespanMean + gauss * c.lifespanSpread)));
    this.characters.set(ch.id, ch);
    return ch;
  }

  /** What a people's living heroes add to the whole nation. */
  heroEffects(civId: number): { soldierHit: number; mood: number; food: number } {
    const out = { soldierHit: 0, mood: 0, food: 0 };
    const civ = this.civ(civId);
    if (!civ) return out;
    for (const id of civ.heroIds) {
      const h = this.characters.get(id);
      if (!h?.alive) continue;
      const e = CONFIG.leaders.heroNation[h.trait];
      out.soldierHit += e.soldierHit;
      out.mood += e.mood;
      out.food += e.food;
    }
    return out;
  }

  /** How keen each nation is to set people to study this year (0 to 1). */
  private studyDrive = new Map<number, number>();

  studyDriveOf(civId: number): number {
    return this.studyDrive.get(civId) ?? 0;
  }

  /** People studying in a town's libraries instead of working. */
  scholarsIn(v: Village): number {
    const lib = this.buildings.gain(v, 'library');
    if (lib <= 0) return 0;
    const S = CONFIG.scholars;
    const drive = this.studyDrive.get(v.civId) ?? 0;
    return Math.floor(Math.min(S.perLibrary * lib, v.population * S.maxShare) * drive);
  }

  /** Once a year: each nation decides how much it needs its scholars, and pays them. */
  private studyYear(): void {
    const S = CONFIG.scholars;
    for (const civ of this.livingCivs()) {
      const vs = this.villagesOf(civ.id);
      const hungry = vs.some((v) => v.food <= 0 && v.surplus < 0);
      const atWar = this.war.enemyOf(civ.id) !== null;
      // Behind a people it has met by a whole age: study harder.
      const mine = this.tech.age(civ.id);
      const behind = this.livingCivs().some((o) => o !== civ && this.metPairs.has(pairKey(civ.id, o.id)) && this.tech.age(o.id) > mine);
      let drive = hungry ? 0 : S.calm * (atWar ? 0.5 : 1) + (behind ? S.behind : 0);
      const chief = this.char(civ.chiefId);
      if (chief.trait === 'wise') drive += 0.2;
      if (chief.trait === 'foolish') drive -= 0.2;
      this.studyDrive.set(civ.id, Math.max(0, Math.min(1, drive)));
      for (const v of vs) v.coins = Math.max(0, v.coins - this.scholarsIn(v) * S.wage);
    }
  }

  /** Towns with plague, and the month it burns out. */
  private plague = new Map<number, number>();

  plagueIn(v: Village): boolean {
    return (this.plague.get(v.id) ?? -1) > this.tick;
  }

  /** How likely a town is to keep plague out (1 = no help): wells, bathhouses and fountains. */
  private plagueGuard(v: Village): number {
    const W = CONFIG.works;
    const b = this.buildings;
    return Math.max(0.15, 1 - W.wellPlague * Math.min(1, b.gain(v, 'well')) - W.bathhousePlague * Math.min(1, b.gain(v, 'bathhouse')) - W.fountainPlague * Math.min(1, b.gain(v, 'fountain')));
  }

  /** Plague comes to a town: by itself in a crowded one, or with a trader from a sick one. */
  catchPlague(v: Village, from: Village | null): void {
    const W = CONFIG.works;
    if (this.plagueIn(v) || v.population < 20) return;
    if (from ? !this.plagueIn(from) || !this.rng.chance(W.plagueSpreadChance * this.plagueGuard(v)) : false) return;
    this.plague.set(v.id, this.tick + W.plagueMonths);
    this.emit({
      kind: 'roadNews',
      tick: this.tick,
      text: from ? `A trader from ${from.name} brought the plague to ${v.name}.` : `Plague broke out in the crowded streets of ${v.name}.`,
    });
  }

  /** Once a year: crowded towns may catch plague of their own. */
  private plagueYear(): void {
    const W = CONFIG.works;
    for (const v of this.villages) {
      if (v.population < W.plagueFrom * 0.5 || this.plagueIn(v)) continue;
      const crowd = this.housing(v) > 0 ? Math.max(1, v.population / this.housing(v)) : 1;
      const chance = W.plagueChancePerYear * (v.population / W.plagueFrom) * crowd * this.plagueGuard(v);
      if (this.rng.chance(chance)) this.catchPlague(v, null);
    }
  }

  /** A month of plague: some die, fewer with an apothecary and a hospital. */
  private plagueMonth(v: Village): void {
    if (!this.plagueIn(v)) return;
    const W = CONFIG.works;
    const care = Math.max(0.1, 1 - W.apothecaryDeaths * Math.min(1, this.buildings.gain(v, 'apothecary')) - W.hospitalDeaths * Math.min(1, this.buildings.gain(v, 'hospital')));
    const deaths = Math.min(v.population - 1, Math.round(v.population * W.plagueDeathsPerMonth * care * this.notables.plagueShare(v)));
    if (deaths <= 0) return;
    v.population -= deaths;
    v.deathsThisYear += deaths;
  }

  /** How many heroes a people has ever had (a statue needs one to honour). */
  heroesEver(civId: number): number {
    return this.civ(civId)?.heroIds.length ?? 0;
  }

  /** A new hero of a people, risen from the ranks. */
  newHero(civ: Civ): Character {
    const l = CONFIG.leaders;
    const h = this.newCharacter(makeFamilyName(this.rng, this.takenFamilies()), this.rng.int(l.heroAge[0], l.heroAge[1]), null);
    h.kills = 0;
    h.heroOf = civ.id;
    civ.heroIds.push(h.id);
    return h;
  }

  /**
   * Once a year: people leave villages where life is worse for a better-off
   * village of their own people with empty homes. Nobody is pushed: they go
   * where there is food, room and a happier crowd, which is usually the
   * capital, since the nation's treasury pays for its building.
   */
  /**
   * Unhappy people in a crowded town leave: for a town of their own people
   * with room, or failing that a foreign town nearby, or off into the wilds.
   */
  private leftTold = new Map<number, number>();

  private leaveCrowdedTowns(): void {
    const m = CONFIG.migration;
    for (const v of [...this.villages]) {
      const room = this.housing(v);
      // Past what even crammed huts can hold, the homeless go whatever their mood.
      // (A newly founded village is still putting up its first huts: its people wait for them.)
      // (With no timber they put up mud huts instead, slowly, but they still stay and build.)
      // (Nor do the people of a town lately taken: they patch up what the war left and wait to see.)
      const settling = this.tick - v.foundedTick < m.settleYears * CONFIG.time.ticksPerYear || this.tick - (this.captured.get(v.id) ?? -1e9) < CONFIG.ruins.takenGraceYears * CONFIG.time.ticksPerYear;
      const homeless = settling ? 0 : Math.max(0, v.population - Math.floor(room * (1 + m.crowdMax)));
      // (Even a hamlet's homeless go: with no timber to mend its roofs, nobody can stay.)
      if (v.population <= room || (homeless === 0 && (v.population < 20 || v.mood >= m.leaveBelowMood))) continue;
      const share = v.mood < m.leaveBelowMood ? m.leaveSharePerYear * Math.min(1, (m.leaveBelowMood - v.mood) / 20) : 0;
      let n = Math.min(v.population - room, Math.max(homeless, Math.ceil(v.population * share)));
      if (n <= 0) continue;
      const total = n;
      // Somewhere with beds to spare: their own people first, then anyone they have met.
      const options = this.villages
        .filter((o) => o !== v && this.housing(o) > o.population && o.mood >= v.mood)
        .map((o) => ({ o, d: Math.hypot(o.x - v.x, o.y - v.y), own: o.civId === v.civId }))
        .filter(({ o, d, own }) => (own ? d <= m.maxTiles : d <= m.foreignTiles && this.knowsOf(v.civId, o)))
        .sort((a, b) => Number(b.own) - Number(a.own) || a.d - b.d);
      let abroad = 0;
      let toOwn = 0;
      const before = v.population;
      v.population -= total;
      // They walk there, on the roads, with what they can carry; those with nowhere to go walk off into the wilds.
      for (const { o, own } of options) {
        if (n <= 0) break;
        const k = Math.min(n, this.housing(o) - o.population - this.walkingTo(o));
        if (k <= 0) continue;
        this.leavers.send(v, o, k, own ? 'moving' : 'crowded', before);
        n -= k;
        if (own) toOwn += k;
        else abroad += k;
      }
      if (n > 0) this.leavers.send(v, null, n, 'crowded', before);
      const told = this.leftTold.get(v.id) ?? -Infinity;
      if (total >= 5 && this.tick - told >= 10 * CONFIG.time.ticksPerYear) this.leftTold.set(v.id, this.tick);
      else continue;
      this.emit({ kind: 'peopleLeft', tick: this.tick, villageName: v.name, count: total, toOwn, abroad, wilds: n });
    }
  }

  /** People already on the road to a town (so it isn't promised more than it has room for). */
  walkingTo(v: Village): number {
    let n = 0;
    for (const p of this.leavers.parties) if (p.toId === v.id) n += p.people;
    return n;
  }

  /**
   * A besieged town: when the food is gone or the people despair, some try to slip away each month,
   * out through a gate and past the siege lines, to a town of their own people or into the wilds.
   */
  private desertSieges(): void {
    const L = CONFIG.leavers;
    const m = CONFIG.migration;
    for (const v of [...this.villages]) {
      if (v.population < 10 || !this.war.besieged(v)) continue;
      const hungry = v.food <= 0 ? L.desertHungry : 0;
      const sad = v.mood < m.leaveBelowMood ? L.desertUnhappy * (1 - v.mood / m.leaveBelowMood) : 0;
      const share = hungry + sad;
      if (share <= 0) continue;
      const n = Math.floor(v.population * share + this.rng.next());
      if (n <= 0) continue;
      // To the nearest town of their own people with room for them; the rest into the wilds.
      let to: Village | null = null;
      let best = Infinity;
      let room = 0;
      for (const o of this.villagesOf(v.civId)) {
        if (o === v || this.war.besieged(o)) continue;
        const free = Math.floor(this.housing(o) * (1 + m.crowdMax)) - o.population - this.walkingTo(o);
        const d = dist(o, v);
        if (free > 0 && d < best) {
          best = d;
          to = o;
          room = free;
        }
      }
      const before = v.population;
      v.population -= n;
      const there = to ? Math.min(n, room) : 0;
      if (to && there > 0) this.leavers.send(v, to, there, 'deserting', before);
      if (n - there > 0) this.leavers.send(v, null, n - there, 'deserting', before);
    }
  }

  private migrate(): void {
    const m = CONFIG.migration;
    for (const v of [...this.villages]) {
      if (v.population < CONFIG.war.minVillageToRaise) continue;
      let best: Village | null = null;
      let bestGap = m.moodGap;
      for (const o of this.villages) {
        if (o === v || o.civId !== v.civId || o.surplus <= 0) continue;
        if (this.housing(o) - o.population <= 0) continue;
        if (Math.hypot(o.x - v.x, o.y - v.y) > m.maxTiles) continue;
        const gap = o.mood - v.mood;
        if (gap >= bestGap) {
          bestGap = gap;
          best = o;
        }
      }
      if (!best) continue;
      const n = Math.min(Math.floor(v.population * m.sharePerYear), this.housing(best) - best.population - this.walkingTo(best));
      if (n <= 0) continue;
      const before = v.population;
      v.population -= n;
      this.leavers.send(v, best, n, 'moving', before);
    }
  }

  /** A fresh family name, not yet used by anyone. */
  newFamily(): string {
    return makeFamilyName(this.rng, this.takenFamilies());
  }

  takenFamilies(): Set<string> {
    const s = new Set<string>();
    for (const c of this.characters.values()) s.add(c.family);
    return s;
  }

  /**
   * Rebuild wooden houses in stone, the oldest (by the square) first: a stone house is far
   * harder to set alight and stands up to more. Only with Masonry, stone to spare, and content people.
   */
  private stoneHouse(v: Village, hands: number): void {
    const h = CONFIG.huts;
    const done = v.stoneHouses ?? 0;
    if (done >= v.huts || hands <= 0 || !this.tech.knows(v.civId, 'masonry')) return;
    if (v.mood < h.stoneHouseMinMood || v.alarm > 0.2) return;
    if (this.planner.free(v, 'stone', 'works') < h.stoneHouseStone + h.stoneHouseReserve || this.planner.free(v, 'wood', 'works') < h.stoneHouseWood) return;
    // A new start needs room in the builders' yard.
    if (this.forts.locked(v) || (!(v.stoneWork ?? 0) && !this.buildings.mayStart(v, 'works'))) return;
    v.stoneWork = (v.stoneWork ?? 0) + hands;
    if (v.stoneWork < h.stoneHouseWork) return;
    v.stoneWork = 0;
    v.store.stone -= h.stoneHouseStone;
    v.store.wood -= h.stoneHouseWood;
    v.stoneHouses = done + 1;
    if (v.stoneHouses === v.huts && v.huts >= 20) this.emit({ kind: 'roadNews', tick: this.tick, text: `The last wooden house of ${v.name} was rebuilt in stone: the whole town now stands in stone.` });
  }

  /** People who can live in a village's houses: one family each, two grown-ups and their children (on average fewer than two). */
  housing(v: Village): number {
    return Math.floor(Math.max(0, v.huts - this.fire.unfit(v)) * householdSize());
  }

  chiefOf(v: Village): Character | null {
    const civ = this.civ(v.civId);
    return civ ? this.char(civ.chiefId) : null;
  }

  /** Years of food a village can keep: more once it has pots to keep it in. */
  storedYears(v: Village): number {
    // A town that fears war, or has walls to hold, lays in more against a siege.
    const siege = this.planner.threatened(v) || !!this.forts.fortOf(v) ? CONFIG.storage.siegeYears : 0;
    return CONFIG.economy.maxStoredYears + siege + CONFIG.tech.potteryStoredYears * Math.min(CONFIG.storage.bonusLevels, this.buildings.level(v, 'granary')) + CONFIG.works.smokehouse * this.buildings.gain(v, 'smokehouse');
  }

  /** People free to work the fields or gather: not studying, on patrol or staffing the town's buildings. */
  workersOf(v: Village): number {
    return Math.max(0, this.handsOf(v) - this.fishersOf(v));
  }

  /** Everyone free to work out of doors, fishers included. */
  private handsOf(v: Village): number {
    return Math.max(0, v.population * CONFIG.economy.workingShare - this.scholarsIn(v) - this.patrols.away(v) - this.buildings.staffed(v));
  }

  private groundCache = new Map<number, { key: string; tiles: number[] }>();

  /** A coastal town's fishing grounds: the water within reach of its shore (further out with a shipyard's boats). */
  fishingGrounds(v: Village): number[] {
    if (!this.tech.knows(v.civId, 'fishing')) return [];
    const yard = this.buildings.has(v, 'shipyard');
    const key = `${this.claimVersion}|${yard}`;
    const c = this.groundCache.get(v.id);
    if (c && c.key === key) return c.tiles;
    const S = CONFIG.sea;
    const W = this.world.width;
    const H = this.world.height;
    const R = Math.min(v.claimRadius, 14) + (yard ? S.fishReachYard : S.fishReach);
    const tiles: number[] = [];
    for (let y = Math.max(0, v.y - R); y <= Math.min(H - 1, v.y + R); y++) {
      for (let x = Math.max(0, v.x - R); x <= Math.min(W - 1, v.x + R); x++) {
        if ((x - v.x) ** 2 + (y - v.y) ** 2 > R * R) continue;
        const i = y * W + x;
        if (this.world.tiles[i] !== Tile.Water) continue;
        tiles.push(i);
      }
    }
    // Only if the town reaches the water at all.
    const shore = (this.claims.get(v.id) ?? []).some((i) => {
      const x = i % W;
      const y = Math.floor(i / W);
      return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => x + dx >= 0 && y + dy >= 0 && x + dx < W && y + dy < H && this.world.tiles[(y + dy) * W + x + dx] === Tile.Water);
    });
    const out = shore ? tiles : [];
    this.groundCache.set(v.id, { key, tiles: out });
    return out;
  }

  /** People out in the boats: as many as the grounds keep busy, up to a share of the town's hands. */
  /** How many kinds of food a town eats: grain from fields, fish, milk and meat from its herds, fruit. */
  foodSources(v: Village): number {
    let n = 0;
    if (this.buildings.has(v, 'fields')) n++;
    if (this.fishersOf(v) > 0) n++;
    if (this.animals.tamedOf(v).some((h) => h.kind === 'cattle' || h.kind === 'sheep')) n++;
    if (this.buildings.has(v, 'orchard')) n++;
    if (this.buildings.has(v, 'smokehouse') || this.animals.tamedOf(v).some((h) => h.kind === 'pig')) n++;
    return n;
  }

  /** Share of the wild land's worth a town's foragers gather: more in the first age. */
  forageShare(v: Village): number {
    return this.tech.age(v.civId) === 0 ? CONFIG.farms.forageShareFirstAge : CONFIG.farms.forageShare;
  }

  fishersOf(v: Village): number {
    // Only where the fish are: the shoals in its grounds.
    const g = this.fish.shoalsIn(v).length;
    if (g === 0) return 0;
    return Math.min(this.handsOf(v) * CONFIG.tech.fishersShare, g * CONFIG.fish.fishersPerShoal);
  }

  /** Enemy warships lying off a town's harbour keep its boats in: unless its own warships are there to meet them. */
  blockaded(v: Village): boolean {
    const foes = this.war.enemiesOf(v.civId);
    if (foes.length === 0) return false;
    const R = CONFIG.sea.blockadeTiles;
    // Enemy warships close by, more of them than the town's own: its boats stay in, and its ships can't get out.
    const near = (civ: number) => this.war.navy.ships.filter((s) => s.civId === civ && s.kind === 'warship' && Math.abs(s.x - v.x) < R && Math.abs(s.y - v.y) < R).length;
    const theirs = foes.reduce((n, f) => n + near(f), 0);
    return theirs > 0 && theirs > near(v.civId);
  }

  /** The fields that have farmers working them this year (the rest lie fallow). */
  workedFields(v: Village): number[] {
    const n = Math.min(v.fieldAt.length, Math.floor((this.workersOf(v) * (1 - v.alarm)) / CONFIG.farms.farmersPerField));
    return v.fieldAt.slice(0, n);
  }

  /** Food a village makes per year right now. */
  foodProduced(v: Village): number {
    const e = CONFIG.economy;
    // People hiding from a battle nearby don't work the fields.
    const out = 1 - v.alarm;
    // Scholars at their books don't work the fields.
    // Nor do the people working in the town's buildings.
    const workers = this.workersOf(v) * out;
    const chief = this.chiefOf(v);
    const factor = (chief ? CONFIG.traits[chief.trait].foodFactor : 1) + this.heroEffects(v.civId).food + this.governors.effect(v).food + ((v.royalVisit ?? -1) > this.tick ? CONFIG.royals.visitWork : 0);
    const t = CONFIG.tech;
    const b = CONFIG.buildings;
    // Fields (Farming) and a windmill (Milling) get more out of the land.
    // Iron (or bronze) ploughshares and sickles help too, at a fifth of what they do for woodcutters and miners.
    const farming = (1 + t.farmingBonus * this.buildings.gain(v, 'fields') + b.windmillBonus * this.buildings.gain(v, 'windmill') + (this.animals.ploughs(v) ? CONFIG.animals.heavyPloughBonus : 0)) * (1 + (this.resources.toolGain(v) - 1) * 0.2);
    // Fields and gathering, plus what the hunters and fishers bring in.
    // Boats from a shipyard fish further out, and bring in more.
    const yard = this.buildings.gain(v, 'shipyard');
    const fish = this.fishersOf(v) * t.fishPerFisher * (1 + CONFIG.sea.shipyardFishBonus * yard);
    // Enemy warships off the harbour keep the boats in. Under siege the boats still go out, fewer of them,
    // so the catch only slows the hunger.
    let seaOut = out;
    if (fish > 0 && this.blockaded(v)) seaOut = 0;
    else if (fish > 0 && v.alarm > 0.5) seaOut = Math.max(out, CONFIG.sea.besiegedFishShare);
    // Fields give the most (more again with a bakery); the wild land still gives a little to foragers. Only so many hands to work them.
    const B = this.buildings;
    const W = CONFIG.works;
    // A field gives food only while farmers work it; those not needed in the fields forage and gather.
    const F = CONFIG.farms;
    const worked = Math.min(v.fieldAt.length, Math.floor(workers / F.farmersPerField));
    const fields = this.fieldFood(v, worked) * (1 + W.bakery * B.gain(v, 'bakery')) + W.orchard * B.gain(v, 'orchard');
    const foragers = Math.max(0, workers - worked * F.farmersPerField);
    // The brewery's vats and the festival's feasts take their share.
    const spent = v.population * e.foodEatenPerPerson * (W.breweryGrain * B.gain(v, 'brewery') + W.festivalFood * B.gain(v, 'festival') + W.fairFood * B.gain(v, 'fair'));
    // Shut in behind the besiegers' lines: no foraging or hunting outside the walls.
    const shut = this.war.cutOff(v) ? 0 : 1;
    return -spent + (fields + Math.min(v.landFood * this.forageShare(v) * shut, foragers * e.foodPerWorker * (this.tech.age(v.civId) === 0 ? CONFIG.farms.foragerFirstAge : 1))) * factor * farming * out + fish * (1 + CONFIG.works.fishery * this.buildings.gain(v, 'fishery')) * seaOut + this.animals.tameFood(v) * shut - this.animals.fodder(v);
  }

  /** Food a year a village's fields give, before bonuses: a set yield per field, less in drought. */
  fieldFood(v: Village, worked = Infinity): number {
    const F = CONFIG.farms;
    const W = this.world.width;
    let n = 0;
    let k = 0;
    // Shut in by siege lines, only the fields inside the walls can be worked.
    const shut = this.war.cutOff(v) ? this.forts.fortOf(v)?.inside : undefined;
    for (const t of fieldTiles(this, v)) {
      if (shut && !shut.has(t)) continue;
      if (k++ >= worked) break;
      n += this.inDrought(t % W, Math.floor(t / W)) ? F.droughtShare : 1;
    }
    return n * F.fieldYield;
  }

  /** Clear and plough new fields when the old ones will not feed everyone (and the herds) with room to grow. */
  private makeFields(v: Village): void {
    const F = CONFIG.farms;
    const e = CONFIG.economy;
    const need = (v.population * e.foodEatenPerPerson + this.animals.fodder(v)) * F.wantFoodShare - v.landFood * this.forageShare(v);
    // Fields stay where they were made. Only one the houses have spread over (or land lost to a
    // neighbour) is pulled up, and that costs wood and work: moving fields is never cheap.
    v.reach = Math.max(v.reach ?? 0, townSpread(this, v));
    // Fields a house, building or wall now stands on are gone, siege or no siege.
    const kept = v.fieldAt.filter((t) => fieldStillGood(this, v, t));
    const lost = v.fieldAt.length - kept.length;
    if (lost > 0) {
      v.fieldAt = kept;
      v.store.wood = Math.max(0, v.store.wood - lost * F.razeWood);
      v.farmWork -= lost * F.razeWork;
    }
    // Nobody clears new fields with an enemy army camped outside.
    if (this.war.cutOff(v)) {
      if (v.penAt >= 0 && !penStillGood(this, v, v.penAt)) v.penAt = -1;
      v.farms = v.fieldAt.length;
      return;
    }
    // Settlers clear their first fields as they found the village.
    if (!v.firstFields) {
      v.firstFields = true;
      for (let k = 0; k < F.startFarms; k++) {
        const t = newFieldTile(this, v);
        if (t < 0) break;
        v.fieldAt.push(t);
      }
    }
    v.farms = v.fieldAt.length;
    this.keepPen(v);
    const have = v.fieldAt.length;
    // No more fields than there are farmers to work them.
    if (have * F.fieldYield >= need || have >= F.maxFields || have >= Math.floor(this.workersOf(v) / F.farmersPerField)) {
      v.farmWork = Math.min(0, v.farmWork);
      return;
    }
    // Is there fertile land left for another field?
    const next = newFieldTile(this, v);
    if (next < 0) return;
    const wood = v.store.wood >= F.woodPerField;
    v.farmWork += Math.max(1, v.population * F.clearShare) * (1 - v.alarm) * (wood ? 1 : F.noWoodSpeed);
    if (v.farmWork < F.workPerField) return;
    v.farmWork -= F.workPerField;
    if (wood) v.store.wood -= F.woodPerField;
    v.fieldAt.push(next);
    v.farms = v.fieldAt.length;
  }

  /** The livestock pen stays put once fenced; if the town grows over it, it is torn down and rebuilt further out, at a price. */
  private keepPen(v: Village): void {
    if (v.penAt >= 0 && penStillGood(this, v, v.penAt)) return;
    const had = v.penAt >= 0;
    if (!had && !this.buildings.has(v, 'pasture')) return;
    const t = newPenTile(this, v);
    if (t < 0) return;
    if (had) v.store.wood = Math.max(0, v.store.wood - CONFIG.farms.penMoveWood);
    v.penAt = t;
  }

  /** The capital raises a keep for the royal family: in timber first, and in stone once it can. */
  private buildKeep(v: Village): void {
    const K = CONFIG.keep;
    const civ = this.civ(v.civId);
    if (!civ || civ.capitalId !== v.id || v.keepLevel >= 2 || v.alarm > 0.3 || this.forts.locked(v)) return;
    const stone = v.keepLevel === 1;
    if (stone ? v.huts < K.stoneHuts || !this.tech.knows(v.civId, 'castles') : v.huts < K.woodHuts) return;
    // The materials are gathered before work starts.
    if (v.keepWork === 0 && (stone ? this.planner.free(v, 'stone', 'works') < K.stone || this.planner.free(v, 'iron', 'works') < K.iron : this.planner.free(v, 'wood', 'works') < K.wood)) return;
    if (v.keepWork === 0 && !this.buildings.mayStart(v, 'works')) return;
    if (v.keepWork === 0) {
      if (stone) {
        v.store.stone -= K.stone;
        v.store.iron -= K.iron;
      } else v.store.wood -= K.wood;
    }
    v.keepWork += Math.max(1, Math.min(CONFIG.buildings.crewPerJob, v.population * K.builderShare));
    if (v.keepWork < (stone ? K.stoneWork : K.woodWork)) return;
    v.keepWork = 0;
    v.keepLevel++;
    const chief = this.char(civ.chiefId);
    this.emit({
      kind: 'roadNews',
      tick: this.tick,
      text: stone
        ? `The timber keep of ${v.name} was pulled down and rebuilt in stone: a true castle for the house of ${chief.family}.`
        : `${v.name} raised a timber keep on its square, and ${chief.name} ${chief.family} and the royal family moved in.`,
    });
  }

  /** One month of life in a village: eat, store, grow or starve, build, feel. */
  private updateVillage(v: Village): void {
    const e = CONFIG.economy;
    const months = CONFIG.time.ticksPerYear;

    this.resources.monthly(v);
    // Winter: every house burns firewood first; builders get what is left.
    this.seasons.warm(v);
    this.planner.monthly(v);
    this.buildings.monthly(v);
    this.makeFields(v);
    this.buildKeep(v);
    this.plagueMonth(v);

    // Food.
    const produced = this.foodProduced(v);
    // The boats fish the shoals down.
    if (!this.blockaded(v)) this.fish.take(v, (this.fishersOf(v) * CONFIG.tech.fishPerFisher * (1 + CONFIG.sea.shipyardFishBonus * this.buildings.gain(v, 'shipyard'))) / months);
    const eaten = v.population * e.foodEatenPerPerson;
    v.surplus = produced - eaten;
    // Stores are capped, but a gift of food from the gods is never thrown away.
    const cap = Math.min(v.population, this.buildings.foodRoom(v)) * e.foodEatenPerPerson * this.storedYears(v);
    // The land gives by the season: little in winter, most at harvest. Towns live through the winter on what they stored.
    const seasonal = produced * this.seasons.foodFactor() - eaten;
    v.food = seasonal > 0 ? Math.min(v.food + seasonal / months, Math.max(cap, v.food)) : v.food + seasonal / months;

    // Famine: when stores run out, some of the unfed die.
    if (v.food < 0) {
      const unfed = Math.min(v.population, (-v.food / e.foodEatenPerPerson) * months);
      // An almshouse feeds some of the poorest through the worst of it.
      let deaths = Math.min(v.population, Math.max(1, Math.round((unfed * e.famineDeathShare * (1 - CONFIG.works.hospitalFamine * this.buildings.gain(v, 'hospital'))) / months)));
      // A besieged town eats its horses, its dogs and the rats before the last of it starve: it gives itself up
      // to the besiegers (or is relieved) before hunger empties it.
      if (this.war.underAttack(v)) deaths = Math.min(deaths, Math.max(0, Math.floor(v.population) - CONFIG.siege.starveFloor));
      v.population -= deaths;
      v.deathsThisYear += deaths;
      v.food = 0;
      v.famished = true;
      if (deaths > 0) this.emit({ kind: 'famine', tick: this.tick, villageId: v.id, villageName: v.name, deaths });
    }

    // Growth: only with food to spare and room in the huts.
    // Children are born into full huts too, up to a point: crowding makes people unhappy and some leave.
    const roomFor = Math.floor(this.housing(v) * (1 + CONFIG.migration.crowdMax));
    if (v.surplus > eaten * e.growthNeedsSurplusShare && v.food > 0 && v.population < roomFor) {
      // Better fed, more children: births follow the food to spare per person.
      const spare = v.surplus / Math.max(1, eaten);
      const fed = Math.max(e.birthsMinFactor, Math.min(e.birthsMaxFactor, spare / e.birthsFullAtSurplus));
      // Out in the villages, far from the capital's healers, markets and stores, many children
      // die young: fewer where people are warmly clothed and the granaries are full.
      const capital = this.civ(v.civId)?.capitalId === v.id;
      const lost = capital ? 0 : Math.max(e.childDeathMin, e.childDeathShare - e.childDeathClothed * v.clothed - e.childDeathPerGranary * Math.min(CONFIG.storage.bonusLevels, this.buildings.level(v, 'granary')));
      // Fewer children in crowded houses (none once they are packed full), and fewer in a town gone cold.
      const housing = Math.max(1, this.housing(v));
      const crowd = v.population > housing ? Math.max(0, 1 - (v.population / housing - 1) / CONFIG.migration.crowdMax) : 1;
      const cold = this.seasons.cold.has(v.id) ? e.coldBirths : 1;
      // A fairground brings young people together: more marriages, more children.
      const fair = 1 + CONFIG.works.fairBirths * Math.min(1.5, this.buildings.gain(v, 'fair'));
      v.birthProgress += (v.population * e.growthPerYear * fed * (1 - lost) * crowd * cold * fair) / months;
      const births = Math.min(Math.floor(v.birthProgress), roomFor - v.population);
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
    // Fires burn and are fought; the town's own builders mend damaged houses before building new ones.
    const ownHands = Math.min(h.buildersBase + v.population / h.peoplePerExtraBuilder, v.population * h.builderShare);
    const spareHands = this.fire.monthly(v, ownHands);
    const crowded = v.population > this.housing(v);
    const nearlyFull = v.population >= this.housing(v) * h.buildWhenFullAbove;
    // A town can only build on the lots it has: hemmed in by water, rock or neighbours, it fills up.
    const lotsLeft = townLots(this, v).length * CONFIG.town.hutsPerHouse - v.huts;
    const wantsHouse = lotsLeft > 0 && (crowded || (nearlyFull && v.surplus > 0 && v.food > 0));
    this.buildings.of(v).wantsHouse = wantsHouse;
    // A new house waits for room in the builders' yard (one already going up carries on).
    if (wantsHouse && (this.forts.locked(v) || (v.buildProgress <= 0 && !this.buildings.mayStart(v, 'house')))) {
      // Nothing to do on houses this month.
    } else if (wantsHouse) {
      v.stoneWork = 0; // a house to build: a half-done stone rebuild waits
      // Without wood for beams, building goes at half speed.
      // Sawn planks go further than hewn logs.
      const hutWood = h.woodPerHut * (1 - CONFIG.works.sawmillHut * Math.min(1, this.buildings.gain(v, 'sawmill')));
      // The town's goals (walls when threatened, settlers, mending) keep their timber back.
      const wood = this.planner.free(v, 'wood', 'house') >= hutWood;
      // Coins hire extra builders: the village purse, and for the capital the nation's treasury too.
      const civ = this.civ(v.civId);
      const purse = civ?.capitalId === v.id ? v.coins + civ.treasury : v.coins;
      // Only so many hands can work on one house at a time.
      const crew = h.buildersBase + v.population / h.peoplePerExtraBuilder;
      const hired = Math.max(0, Math.min(Math.floor(crew * h.maxHiredShare), Math.floor((purse * h.spendSharePerMonth) / h.wagePerMonth)));
      if (hired > 0) {
        let pay = hired * h.wagePerMonth;
        const fromPurse = Math.min(v.coins, pay);
        v.coins -= fromPurse;
        pay -= fromPurse;
        if (pay > 0 && civ) civ.treasury = Math.max(0, civ.treasury - pay);
      }
      v.buildProgress += (Math.min(crew, spareHands) + hired) * (wood ? 1 : h.noWoodSpeed) * this.notables.buildGain(v);
      if (v.buildProgress >= h.workMonthsPerHut) {
        v.buildProgress -= h.workMonthsPerHut;
        if (wood) v.store.wood -= hutWood;
        v.huts++;
        v.buildProgress = 0;
        this.buildings.houseDone(v);
        this.emit({ kind: 'hutBuilt', tick: this.tick, villageId: v.id, huts: v.huts });
      }
    } else {
      v.buildProgress = 0;
      // No new house needed: with stone to spare, the builders rebuild an old wooden one in stone.
      this.stoneHouse(v, spareHands);
    }
    v.stoneHouses = Math.min(v.stoneHouses ?? 0, v.huts);

    // Mood drifts toward a target set by food, recent deaths and the chief.
    const m = CONFIG.mood;
    const why: [string, number][] = [];
    let target = m.base;
    const add = (reason: string, n: number) => {
      if (Math.abs(n) < 0.05) return;
      target += n;
      why.push([reason, n]);
    };
    const perPerson = v.population > 0 ? v.surplus / (v.population * e.foodEatenPerPerson) : 0;
    add(perPerson >= 0 ? 'food to spare' : 'short of food', perPerson >= 0 ? Math.min(m.surplusBonusMax, perPerson * 100) : -Math.min(m.shortageMax, -perPerson * 100));
    if (v.food <= 0 && v.surplus < 0) add('stores empty', -m.shortageMax / 2);
    add('deaths this year', -(v.deathsThisYear / Math.max(1, v.population)) * m.deathPenaltyPerShare);
    const chief = this.chiefOf(v);
    if (chief) add(`a ${chief.trait} ruler`, CONFIG.traits[chief.trait].moodBonus);
    // The royal keep in the capital is a point of pride.
    add('the royal keep', CONFIG.keep.mood[v.keepLevel] ?? 0);
    // Chapels and churches, gardens and fountains, feasts and ale.
    add('chapels, gardens, feasts', this.buildings.mood(v));
    if (this.plagueIn(v)) add('plague', -CONFIG.works.plagueMood);
    add('notable folk', this.notables.mood(v));
    add('cold', -this.seasons.coldMood(v));
    if (this.trade.crossroads.has(v.id)) add('a busy crossroads', CONFIG.trade.crossroadsMood);
    add('heroes', this.heroEffects(v.civId).mood);
    add('the governor', this.governors.effect(v).mood);
    // Money in hand makes for good times: coins per person (the capital also has the treasury).
    const civOf = this.civ(v.civId);
    const wealth = v.coins + (civOf?.capitalId === v.id ? civOf.treasury : 0);
    add('coin in hand', Math.min(m.wealthMoodMax, (wealth / Math.max(1, v.population)) * m.wealthMoodPerCoin));
    // Sons and husbands taken for the wars.
    add('men away at war', -Math.min(m.levyMax, this.loyalty.leviedShare(v) * m.perLevyShare));
    // An enemy army at the gates; a town looted or sacked lately.
    if (this.war.campedBefore(v)) add('under siege', -m.siege);
    const lootedAt = this.looted.get(v.id);
    if (lootedAt !== undefined && this.tick - lootedAt < m.lootedMonths) add('looted lately', -m.looted * (1 - (this.tick - lootedAt) / m.lootedMonths));
    // Conquered people chafe under foreign rule until they get used to it.
    add('foreign rule', -this.loyalty.foreignness(v) * m.foreign);
    // A varied table: grain, fish, milk and meat, fruit.
    add('a varied table', Math.min(m.varietyMax, Math.max(0, this.foodSources(v) - 1) * m.perFoodSource));
    // Spies and secret police: rumours spread by foreign agents, and the fear of informers.
    add('agitators', -this.unrest.agitatorMood(v));
    add('fear of the secret police', -this.unrest.policeMood(v));
    // Wool from the pastures (or bought from traders) is spun into clothes; people dressed warm are happier.
    // Woven cloth wears longer than homespun.
    const woolNeed = (v.population * CONFIG.animals.woolWornPerPerson * (1 - CONFIG.works.weaverWool * Math.min(1, this.buildings.gain(v, 'weaver')))) / CONFIG.time.ticksPerYear;
    const woolUsed = Math.min(v.store.wool, woolNeed);
    v.store.wool -= woolUsed;
    v.clothed = woolNeed > 0 ? woolUsed / woolNeed : 0;
    add('warm clothes', CONFIG.animals.clothedMood * v.clothed);
    // Too many people for the huts: families crammed together, some sleeping out.
    const over = v.population / Math.max(1, this.housing(v)) - 1;
    if (over > 0) add('crowded houses', -Math.min(CONFIG.migration.crowdMoodMax, over * CONFIG.migration.crowdMoodPerShare));
    // Heavy taxes sour people; light ones please them a little.
    const civ = this.civ(v.civId);
    if (civ) {
      const t = (this.trade.taxRate(civ) - CONFIG.trade.taxRate) * CONFIG.trade.taxMoodPerShare;
      add(t > 0 ? 'heavy taxes' : 'light taxes', -t);
    }
    v.moodWhy = why;
    target = Math.max(0, Math.min(100, target));
    v.mood += (target - v.mood) * m.changePerMonth;
    v.mood = Math.max(0, Math.min(100, v.mood));

    // Nobody left.
    if (v.population <= 0) {
      v.population = 0;
      this.removeVillage(v, v.food <= 0.5 ? 'starved' : 'emptied');
    }
  }

  /** A village has died out. Its civilization may move its capital, or end. */
  removeVillage(v: Village, cause: string): void {
    // What it built is left standing, empty.
    this.ruins.leave(v);
    // Looters still at work take everything left in the empty town.
    this.war.sacks.emptied(v);
    this.villages = this.villages.filter((x) => x !== v);
    this.releaseClaims(v.id);
    this.war.forgetVillage(v.id);
    this.resources.forgetVillage(v.id);
    this.outposts.forgetVillage(v.id);
    this.trade.forgetVillage(v.id);
    this.animals.forgetVillage(v.id);
    this.governors.forgetVillage(v.id);
    this.lords.forgetVillage(v.id);
    this.loyalty.forgetVillage(v.id);
    this.unrest.forgetVillage(v.id);
    this.buildings.forgetVillage(v.id);
    this.fire.forget(v.id);
    const civ = this.civ(v.civId);
    // (A town its people walked away from has already been told of.)
    if (cause !== 'left') this.emit({ kind: 'villageDiedOut', tick: this.tick, villageId: v.id, villageName: v.name, civName: civ?.name ?? v.name, cause });
    if (!civ) return;
    const remaining = this.villages.filter((x) => x.civId === civ.id);
    if (remaining.length === 0) {
      const chief = this.char(civ.chiefId);
      civ.alive = false;
      chief.alive = false;
      for (const id of civ.heirIds) this.char(id).alive = false;
      // Its soldiers in the field have nothing left to fight for.
      this.war.disband(civ.id);
      const multiVillage = true;
      this.emit({ kind: 'civEnded', tick: this.tick, civId: civ.id, civName: civ.name, chief: snap(chief), cause, multiVillage });
    } else if (civ.capitalId === v.id) {
      // The largest remaining village becomes the capital (used from step 8).
      remaining.sort((a, b) => b.population - a.population || a.id - b.id);
      civ.capitalId = remaining[0].id;
      const chief = this.char(civ.chiefId);
      this.emit({ kind: 'capitalMoved', tick: this.tick, civName: civ.name, oldName: v.name, newName: remaining[0].name, chiefName: `${chief.name} ${chief.family}` });
    }
  }

  /** How many villages a civilization has ever founded (step 8 makes this grow). */
  villagesEverFounded(civId: number): number {
    return this.civ(civId)?.villagesFounded ?? 0;
  }

  // ---------------------------------------------------------------- chiefs and heirs

  /** Once a year: everyone named ages, some die, chiefs may gain heirs. */
  private yearlyCharacters(): void {
    const c = CONFIG.chiefs;
    // Bands' chiefs and heirs age too.
    for (const b of this.bands) {
      if (b.civId !== null) continue; // settlers' chief stays at home
      for (const id of [b.chiefId, ...b.heirIds]) this.char(id).age++;
    }
    for (const civ of this.livingCivs()) {
      const chief = this.char(civ.chiefId);
      chief.age++;
      for (const id of civ.heirIds) this.char(id).age++;

      // Heirs can die too (rarely while young).
      for (const id of [...civ.heirIds]) {
        const heir = this.char(id);
        if (this.rng.chance(this.deathChance(heir.age, heir))) {
          heir.alive = false;
          civ.heirIds = civ.heirIds.filter((x) => x !== id);
          this.emit({ kind: 'heirDied', tick: this.tick, civId: civ.id, civName: civ.name, chief: snap(chief), heir: snap(heir) });
        }
      }

      // The consort ages and may die; a widowed ruler marries again in time.
      const consort = civ.consortId !== undefined ? this.char(civ.consortId) : null;
      if (consort) {
        consort.age++;
        if (this.rng.chance(this.deathChance(consort.age, consort))) {
          consort.alive = false;
          civ.consortId = undefined;
          this.emit({ kind: 'consortDied', tick: this.tick, civName: civ.name, chief: snap(chief), consort: snap(consort) });
        }
      } else if (this.rng.chance(c.remarryChancePerYear)) this.marry(civ);

      // The chief may die of old age.
      if (this.rng.chance(this.deathChance(chief.age, chief))) {
        this.killChief(civ, 'old age');
        continue;
      }

      // A chief of the right age may gain a child heir.
      if (civ.heirIds.length < c.maxHeirs && chief.age >= c.parentAgeRange[0] && chief.age <= c.parentAgeRange[1] && this.rng.chance(c.newHeirChancePerYear)) {
        const child = this.newCharacter(chief.family, 0, chief.id);
        civ.heirIds.push(child.id);
        this.emit({ kind: 'heirBorn', tick: this.tick, civId: civ.id, civName: civ.name, chief: snap(chief), heir: snap(child) });
      }
    }
  }

  deathChance(age: number, who?: Character): number {
    const c = CONFIG.chiefs;
    // Someone with a set lifespan dies of old age when they reach it; until then only illness or mishap.
    if (who?.lifespan !== undefined) return age >= who.lifespan ? 1 : c.baseDeathChance;
    if (age < c.oldAgeFrom) return c.baseDeathChance;
    return Math.min(1, c.deathChanceAtOldAge + (age - c.oldAgeFrom) * c.deathChanceGrowthPerYear);
  }

  /** The chief dies; the oldest adult heir takes over, or the crowd picks someone. */
  killChief(civ: Civ, cause: string): void {
    const c = CONFIG.chiefs;
    // No ruler to kill while the throne stands empty.
    if (this.interregnum(civ)) return;
    const old = this.char(civ.chiefId);
    old.alive = false;
    const capital = this.village(civ.capitalId);

    const adults = civ.heirIds.map((id) => this.char(id)).filter((h) => h.alive && !h.captive && h.age >= c.adultAge);
    adults.sort((a, b) => b.age - a.age || a.id - b.id);
    let successor: Character;
    let newDynasty = false;
    let relation: string | null = null;
    let contenders: Character[] = [];
    if (adults.length > 0) {
      successor = adults[0];
      civ.heirIds = civ.heirIds.filter((id) => id !== successor.id);
      if (successor.parentId === old.id) relation = successor.sex === 'f' ? 'daughter' : 'son';
      else if (successor.parentId !== null && successor.parentId === old.parentId) relation = successor.sex === 'f' ? 'sister' : 'brother';
      else relation = successor.sex === 'f' ? 'kinswoman' : 'kinsman';
    } else {
      // No adult heir: the royal line is broken. The nation's heroes contend for the throne, and the
      // most renowned (by fame, deeds and battles won) takes it, founding a new dynasty; the others may
      // not accept it. With no hero living, a new chief rises from the crowd.
      // Child heirs of the old line lose their claim and leave history.
      civ.heirIds = [];
      const heroes = civ.heroIds.map((id) => this.characters.get(id)).filter((h): h is Character => !!h && h.alive && !h.captive && h.id !== old.id);
      const worth = (h: Character) => (h.renown ?? 0) + (h.kills ?? 0) * 2 + (h.xp ?? 0) * 0.05;
      heroes.sort((a, b) => worth(b) - worth(a) || a.id - b.id);
      if (heroes.length > 0) {
        successor = heroes[0];
        // Now the ruler, no longer one of the nation's heroes, nor a governor of some town.
        civ.heroIds = civ.heroIds.filter((id) => id !== successor.id);
        const governed = this.governors.villageOf(successor.id);
        if (governed) this.governors.forgetVillage(governed.id, true);
        successor.renown = Math.max(successor.renown ?? 0, worth(successor));
        for (const h of heroes.slice(1)) h.renown = Math.max(h.renown ?? 0, worth(h));
        this.emit({ kind: 'roadNews', tick: this.tick, text: `With no heir of age left to ${civ.name}, its heroes contended for the throne${heroes.length > 1 ? ` (${heroes.slice(0, 3).map((h) => h.name).join(', ')})` : ''}. ${successor.name} ${successor.family}, the most renowned of them, took it.` });
        if (heroes.length > 1) contenders = heroes.slice(1);
      } else {
        // Nobody left with any claim: the throne stands empty for a year before someone is raised to it.
        const people = this.villagesOf(civ.id).reduce((n, v) => n + v.population, 0);
        const [lo, hi] = c.interregnumMonths;
        const months = people < c.interregnumSmallPeople ? 1 : Math.max(lo, Math.min(hi, Math.ceil(people / c.interregnumPeoplePerMonth)));
        civ.interregnumUntil = this.tick + months;
        civ.consortId = undefined;
        this.emit({ kind: 'roadNews', tick: this.tick, text: `${old.name} ${old.family} of ${civ.name} died ${cause}, and no heir or hero was left alive to take the throne. ${months <= 1 ? 'Its few people would soon choose another.' : `Choosing a new ruler among so many would take ${months} months.`}` });
        return;
      }
      newDynasty = true;
    }
    civ.chiefId = successor.id;
    civ.chiefCount++;
    // The old ruler's widow or widower steps aside; the new ruler takes a husband or wife.
    civ.consortId = undefined;
    this.marry(civ);
    this.emit({
      kind: 'chiefDied',
      tick: this.tick,
      civId: civ.id,
      civName: civ.name,
      villageName: capital?.name ?? civ.name,
      chief: snap(old),
      cause,
      successor: snap(successor),
      relation,
      newDynasty,
    });
    // A rival heir (or a rival hero) may not accept it.
    if (adults.length > 1) this.loyalty.succession(civ, successor, adults.slice(1));
    else if (contenders.length > 0) this.loyalty.succession(civ, successor, contenders);
  }

  /** Is the throne empty (the line and every hero gone), waiting a year for a new ruler? */
  interregnum(civ: Civ): boolean {
    return civ.interregnumUntil !== undefined && this.tick <= civ.interregnumUntil;
  }

  /** A year without a ruler is over: someone is raised up from among the people, founding a new line. */
  private endInterregnum(civ: Civ): void {
    const c = CONFIG.chiefs;
    civ.interregnumUntil = undefined;
    const successor = this.newCharacter(makeFamilyName(this.rng, this.takenFamilies()), this.rng.int(c.crowdChiefAge[0], c.crowdChiefAge[1]), null);
    civ.chiefId = successor.id;
    civ.chiefCount++;
    this.marry(civ);
    this.emit({ kind: 'roadNews', tick: this.tick, text: `After a time with nobody on the throne, the people of ${civ.name} raised up ${successor.name} ${successor.family} to rule them, the first of a new line.` });
  }

  /** A village leaves its people and becomes the capital of a new one, under a leader of its own. */
  breakAway(v: Village, from: Civ, leader: Character): Civ {
    const colors = CONFIG.villages.colors;
    leader.alive = true;
    leader.renown = undefined;
    const civ: Civ = {
      id: this.nextId++,
      name: v.name,
      color: colors[this.colorIndex++ % colors.length],
      capitalId: v.id,
      chiefId: leader.id,
      heirIds: [],
      alive: true,
      foundedTick: this.tick,
      chiefCount: 1,
      villagesFounded: 0,
      heroIds: [],
      treasury: 0,
      // Rebels, for their first years: no crown, no royal house, no friends abroad.
      rebelOf: from.id,
      rebelUntil: this.tick + CONFIG.rebels.years * CONFIG.time.ticksPerYear,
    };
    this.civs.push(civ);
    // They know the old kingdom well, and what it knows they know.
    this.metPairs.add(pairKey(civ.id, from.id));
    // They know every town the old kingdom knew, and its own.
    this.known.set(civ.id, new Set([...(this.known.get(from.id) ?? []), ...this.villagesOf(from.id).map((w) => w.id)]));
    for (const k of [...this.metPairs]) {
      const [a, b] = k.split('-').map(Number);
      if (a === from.id && b !== civ.id) this.metPairs.add(pairKey(civ.id, b));
      if (b === from.id && a !== civ.id) this.metPairs.add(pairKey(civ.id, a));
    }
    this.tech.inherit(civ.id, from.id);
    this.changeHands(v, civ);
    return civ;
  }

  /** A village now belongs to another people (by revolt or following a claimant). */
  changeHands(v: Village, to: Civ): void {
    v.civId = to.id;
    v.color = to.color;
    this.claimVersion++;
    this.forts.refresh();
  }

  // ---------------------------------------------------------------- bands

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
      if (band.civId !== null) {
        if (arrived || band.ticksWalked >= CONFIG.expansion.maxWalkTicks) this.settlersArrive(band, arrived);
      } else if (arrived || band.ticksWalked >= CONFIG.bands.maxWalkTicks) {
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
      else {
        for (const id of [band.chiefId, ...band.heirIds]) this.char(id).alive = false;
        this.emit({ kind: 'bandDiedOut', tick: this.tick, bandId: band.id, chief: snap(this.char(band.chiefId)) });
      }
      return;
    }

    // Settled next to an existing village: join it rather than crowd it.
    const near = this.nearestVillage(tx, ty);
    if (near && dist(near, { x: tx, y: ty }) <= CONFIG.bands.joinVillageRadius) {
      this.joinVillage(band, near);
      return;
    }
    // Stopped on land someone else has claimed: join the village that owns it.
    const ownerId = this.owner[ty * this.world.width + tx];
    const ownerVillage = ownerId ? this.village(ownerId) : undefined;
    if (ownerVillage) {
      this.joinVillage(band, ownerVillage);
      return;
    }
    if (this.villages.length >= CONFIG.expansion.maxVillagesInWorld) {
      if (near) this.joinVillage(band, near);
      else {
        for (const id of [band.chiefId, ...band.heirIds]) this.char(id).alive = false;
        this.emit({ kind: 'bandDiedOut', tick: this.tick, bandId: band.id, chief: snap(this.char(band.chiefId)) });
      }
      return;
    }

    const colors = CONFIG.villages.colors;
    const color = colors[this.colorIndex++ % colors.length];
    const name = makePlaceName(this.rng, this.takenPlaceNames());
    const civ: Civ = {
      id: this.nextId++,
      name,
      color,
      capitalId: -1,
      chiefId: band.chiefId,
      heirIds: [...band.heirIds],
      alive: true,
      foundedTick: this.tick,
      chiefCount: 1,
      villagesFounded: 1,
      heroIds: [],
      treasury: 0,
    };
    const ruin = this.ruins.at(tx, ty);
    const village = this.makeVillage(civ, this.ruinName(ruin) ?? name, tx, ty, band.population);
    civ.capitalId = village.id;
    this.civs.push(civ);
    this.marry(civ);
    this.villages.push(village);
    this.levelSite(village);
    this.claimLand(village);
    if (ruin) this.moveIntoRuin(ruin, village, 'wanderers');
    this.emit({
      kind: 'villageFounded',
      tick: this.tick,
      villageId: village.id,
      villageName: village.name,
      civName: civ.name,
      chief: snap(this.char(civ.chiefId)),
      population: village.population,
      terrain: TILE_NAMES[tileAt(this.world, tx, ty)],
    });
  }

  /** Newcomers keep the old name of the ruin they move into, if nobody else has taken it. */
  private ruinName(r: Ruin | undefined): string | null {
    return r && !this.takenPlaceNames().has(r.name) ? r.name : null;
  }

  private moveIntoRuin(r: Ruin, v: Village, who: string): void {
    const got = this.ruins.resettle(r, v);
    const years = Math.round((this.tick - r.abandonedTick) / CONFIG.time.ticksPerYear);
    this.emit({ kind: 'roadNews', tick: this.tick, text: `Settlers from ${who} moved into the ruins of ${r.name}, empty for ${years} year${years === 1 ? '' : 's'}, and patched up ${got.houses} hut${got.houses === 1 ? '' : 's'}${got.buildings > 0 ? ` and ${got.buildings} of its old workshops` : ''}.` });
  }

  /**
   * A small town that has had hard year after hard year (famine, or deep misery) gives up: its
   * people pack up together and walk to a better town of their own people, leaving it in ruins.
   */
  private mergeHamlet(v: Village): boolean {
    const R = CONFIG.ruins;
    let to: Village | null = null;
    let best = Infinity;
    for (const o of this.villagesOf(v.civId)) {
      if (o === v || o.population < v.population * 2 || o.population < CONFIG.buildings.minPeople) continue;
      const d = dist(o, v);
      if (d <= R.sisterTiles * 1.5 && d < best) {
        best = d;
        to = o;
      }
    }
    if (!to) return false;
    this.emit({ kind: 'roadNews', tick: this.tick, text: `${v.name} had stayed a hamlet of a few families for ${v.smallYears} years. Its last ${v.population} people packed up and moved to ${to.name}.` });
    this.leavers.send(v, to, v.population, 'last', v.population);
    v.population = 0;
    this.removeVillage(v, 'left');
    return true;
  }

  private abandonHardTowns(): void {
    const R = CONFIG.ruins;
    for (const v of [...this.villages]) {
      const hungry = !!v.famished;
      const hard = hungry || v.mood < R.leaveMoodBelow;
      v.famished = false;
      v.hardYears = hard ? (v.hardYears ?? 0) + 1 : 0;
      // A hamlet that has stayed tiny for a generation gives up and joins a town of its own people nearby.
      v.smallYears = v.population < R.hamletBelow ? (v.smallYears ?? 0) + 1 : 0;
      if (v.smallYears >= R.hamletYears && !this.war.besieged(v) && this.tick - (this.captured.get(v.id) ?? -1e9) >= R.takenGraceYears * CONFIG.time.ticksPerYear && this.civ(v.civId)?.capitalId !== v.id && this.mergeHamlet(v)) continue;
      // A town lately taken is given time to find its feet under its new masters before anyone gives up on it.
      if (this.tick - (this.captured.get(v.id) ?? -1e9) < R.takenGraceYears * CONFIG.time.ticksPerYear) v.hardYears = 0;
      if (v.hardYears < R.dwindleAfterYears || this.war.besieged(v)) continue;
      const civ = this.civ(v.civId);
      if (!civ) continue;
      let to: Village | null = null;
      let best = Infinity;
      for (const o of this.villagesOf(v.civId)) {
        if (o === v || o.mood <= v.mood || (o.hardYears ?? 0) > 0) continue;
        const d = dist(o, v);
        if (d <= R.sisterTiles && d < best) {
          best = d;
          to = o;
        }
      }
      // Hard times: some families give up each year and leave, to a sister town or off down the roads.
      // The town dwindles; only once few are left do the last of them go together.
      const last = v.population <= R.abandonBelow && v.hardYears >= R.hardYearsToLeave && civ.capitalId !== v.id && !!to;
      if (!last) {
        const share = Math.min(R.dwindleMax, R.dwindleShare + R.dwindleSharePerYear * (v.hardYears - R.dwindleAfterYears));
        const going = Math.min(Math.floor(v.population) - 1, Math.round(v.population * share));
        if (going <= 0) continue;
        const before = v.population;
        v.population -= going;
        // The sister town takes in only as many as it has room for; the rest take to the roads.
        const taken = to ? Math.max(0, Math.min(going, Math.floor(this.housing(to) * (1 + CONFIG.migration.crowdMax)) - Math.floor(to.population) - this.walkingTo(to))) : 0;
        if (to && taken > 0) this.leavers.send(v, to, taken, 'hardship', before);
        if (going - taken > 0) this.leavers.send(v, null, going - taken, 'hardship', before);
        if (going >= R.tellLeavingFrom) this.emit({ kind: 'roadNews', tick: this.tick, text: `After ${v.hardYears} ${hungry ? 'years of hunger' : 'hard years'}, ${going} people gave up on ${v.name} and left${to ? ` for ${to.name}` : ' to seek their fortune on the roads'}.` });
        continue;
      }
      if (!to) continue;
      const why = hungry ? 'years of hunger' : 'years of misery';
      this.emit({ kind: 'roadNews', tick: this.tick, text: `After ${v.hardYears} ${why}, the last ${v.population === 1 ? 'soul' : `${v.population} people`} of ${v.name} packed what they could carry and walked to ${to.name}, leaving their homes empty.` });
      this.leavers.send(v, to, v.population, 'last', v.population);
      v.population = 0;
      this.removeVillage(v, 'left');
    }
  }

  /**
   * Outlaws who find an empty town near their camp move in: a lawless town, its own people,
   * shunned by other rulers until, over the years, it proves itself.
   */
  outlawsTakeRuin(campName: string, rogues: number, r: Ruin): Village | null {
    if (this.villages.length >= CONFIG.expansion.maxVillagesInWorld) return null;
    const O = CONFIG.outlaws;
    const colors = CONFIG.villages.colors;
    const color = colors[this.colorIndex++ % colors.length];
    const name = this.ruinName(r) ?? makePlaceName(this.rng, this.takenPlaceNames());
    const chief = this.newCharacter(makeFamilyName(this.rng, this.takenFamilies()), this.rng.int(25, 45), null);
    chief.trait = 'cruel';
    const civ: Civ = { id: this.nextId++, name, color, capitalId: -1, chiefId: chief.id, heirIds: [], alive: true, foundedTick: this.tick, chiefCount: 1, villagesFounded: 1, heroIds: [], treasury: 0, stigma: O.stigmaStart };
    const village = this.makeVillage(civ, name, r.x, r.y, rogues);
    civ.capitalId = village.id;
    this.civs.push(civ);
    this.villages.push(village);
    this.levelSite(village);
    this.claimLand(village);
    this.ruins.resettle(r, village);
    this.emit({ kind: 'roadNews', tick: this.tick, text: `The outlaws of ${campName} moved into the empty ruins of ${r.name}. ${chief.name} ${chief.family} rules it now: a lawless town that other rulers want nothing to do with.` });
    return village;
  }

  /** The stain on an outlaw town's name fades with the years. */
  /** Is this nation still a rebel holding, not yet recognised? */
  isRebel(civId: number): boolean {
    const c = this.civ(civId);
    return !!c && c.rebelOf !== undefined && (c.rebelUntil ?? 0) > this.tick;
  }

  /**
   * Once a year: a rebel holding that has lasted its years is recognised by other rulers. Its ruler takes
   * the title of king or queen and founds a royal house. Until then the old kingdom keeps trying to take it back.
   */
  private rebelsYearly(): void {
    for (const civ of this.livingCivs()) {
      if (civ.rebelOf === undefined) continue;
      if ((civ.rebelUntil ?? 0) <= this.tick) {
        civ.rebelOf = undefined;
        civ.rebelUntil = undefined;
        const ruler = this.characters.get(civ.chiefId);
        this.marry(civ);
        if (ruler) this.emit({ kind: 'roadNews', tick: this.tick, text: `${CONFIG.rebels.years} years after it broke away, ${civ.name} was recognised as a true realm by the rulers of the land. ${ruler.name} ${ruler.family} took the title of ${ruler.sex === 'f' ? 'queen' : 'king'} and founded a royal house.` });
        continue;
      }
      // The old kingdom does not let it go: it marches again whenever it is free to.
      const parent = this.civ(civ.rebelOf);
      if (!parent || !parent.alive) continue;
      if (this.war.enemyOf(parent.id) !== null || this.war.enemyOf(civ.id) !== null) continue;
      const seat = this.village(civ.capitalId);
      if (seat && this.rng.chance(CONFIG.rebels.reclaimChancePerYear)) this.war.declareWar(parent, civ, 'rebellion', seat);
    }
  }

  private outlawsYearly(): void {
    const O = CONFIG.outlaws;
    for (const civ of this.livingCivs()) {
      if (!civ.stigma) continue;
      const before = civ.stigma;
      civ.stigma = Math.max(0, civ.stigma - O.stigmaDecayPerYear);
      if (before >= O.lawfulBelow && civ.stigma < O.lawfulBelow) {
        this.emit({ kind: 'roadNews', tick: this.tick, text: `${Math.round((this.tick - civ.foundedTick) / CONFIG.time.ticksPerYear)} years after outlaws founded it, other rulers began to deal with ${civ.name} as a true realm, and its merchants were welcome in their markets.` });
      }
    }
  }

  private takenPlaceNames(): Set<string> {
    return new Set([...this.villages.map((v) => v.name), ...this.civs.map((c) => c.name)]);
  }

  private makeVillage(civ: Civ, name: string, x: number, y: number, population: number): Village {
    return {
      id: this.nextId++,
      civId: civ.id,
      name,
      color: civ.color,
      x,
      y,
      population,
      food: population * CONFIG.economy.startingFoodPerPerson,
      huts: 0,
      mood: CONFIG.mood.start,
      burnUntil: -1,
      burnedHuts: 0,
      foundedTick: this.tick,
      buildProgress: 0,
      birthProgress: 0,
      deathsThisYear: 0,
      surplus: 0,
      landFood: 0,
      keepLevel: 0,
      keepWork: 0,
      farms: 0,
      farmWork: 0,
      fieldAt: [],
      penAt: -1,
      peakPopulation: population,
      surplusYears: 0,
      lastSettlersTick: -Infinity,
      claimRadius: CONFIG.expansion.claimRadiusStart,
      store: emptyStore(),
      clothed: 0,
      alarm: 0,
      coins: 0,
    };
  }

  private joinVillage(band: Band, village: Village): void {
    village.population += band.population;
    village.food += band.population * CONFIG.economy.startingFoodPerPerson;
    this.bands = this.bands.filter((b) => b !== band);
    // The band's chief and heir join the crowd and leave history.
    for (const id of [band.chiefId, ...band.heirIds]) this.characters.delete(id);
    this.emit({ kind: 'bandJoined', tick: this.tick, bandId: band.id, villageId: village.id, villageName: village.name, population: band.population });
  }

  // ---------------------------------------------------------------- land and expansion

  /** How far a village's claim reaches, from its population. */
  /** The land a new town first claims round its square. */
  claimRadiusFor(_v: Village): number {
    return CONFIG.expansion.claimRadiusStart;
  }

  /**
   * Once a year: a town's border is the land within a few tiles of anything
   * it has built (houses, halls and workshops, fields, camps, quarries and
   * mines, walls) and of its square. It grows as the town builds outward,
   * shifts as camps move, and shrinks when buildings burn down or fall into
   * ruin. Land another town already holds stays theirs.
   */
  reclaim(v: Village): void {
    const sim = this;
    const W = this.world.width;
    const B = CONFIG.expansion.borderTiles;
    const anchors: number[] = [v.y * W + v.x];
    // Camps and pits anchor land too, but only the town's own buildings set how far it reaches,
    // or a far mine would stretch the reach, find a farther mine, and so on.
    const outer: number[] = [];
    const unfit = this.fire.unfitSet(v);
    let k = 0;
    for (const t of houseTiles(this, v)) {
      if (!unfit.has(k++)) anchors.push(t);
    }
    const w = this.buildings.peek(v);
    if (w) {
      for (const p of w.spots.values()) anchors.push(Math.floor(p[1]) * W + Math.floor(p[0]));
      for (const t of w.campAt) outer.push(t);
      for (const d of w.pits) {
        const dep = this.resources.deposit(d);
        if (dep) outer.push(dep.y * W + dep.x);
      }
    }
    for (const t of v.fieldAt) anchors.push(t);
    const fort = this.forts.fortOf(v);
    if (fort) for (const t of fort.tiles) if (t.hp > 0) anchors.push(t.y * W + t.x);
    const want = new Set<number>();
    const r0 = CONFIG.expansion.claimRadiusStart;
    const add = (cx: number, cy: number, r: number) => {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r + 1) continue;
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= W || y >= sim.world.height || !walkable(sim.world, x, y)) continue;
        if ((x - v.x) ** 2 + (y - v.y) ** 2 > CONFIG.expansion.claimRadiusMax ** 2) continue;
        const i = y * W + x;
        const o = sim.owner[i];
        // Land already held is kept; open land near another nation's border is not taken.
        if (o === v.id || (o === 0 && !buffer[i])) want.add(i);
      }
    };
    const buffer = this.foreignBuffer(v.civId);
    add(v.x, v.y, r0);
    const maxR = CONFIG.expansion.claimRadiusMax - B;
    const near = (a: number) => (a % W - v.x) ** 2 + (Math.floor(a / W) - v.y) ** 2 <= maxR * maxR;
    let far = r0;
    for (const a of anchors) {
      if (!near(a)) continue;
      add(a % W, Math.floor(a / W), B);
      far = Math.max(far, Math.ceil(Math.hypot(a % W - v.x, Math.floor(a / W) - v.y)) + B);
    }
    for (const a of outer) if (near(a)) add(a % W, Math.floor(a / W), B);
    const mine = this.claims.get(v.id) ?? [];
    let changed = false;
    // Let go of land nothing stands near any more.
    for (const i of mine) {
      if (!want.has(i) && this.owner[i] === v.id) {
        this.owner[i] = 0;
        changed = true;
      }
    }
    const kept: number[] = [];
    for (const i of want) {
      if (this.owner[i] !== v.id) {
        this.owner[i] = v.id;
        changed = true;
      }
      kept.push(i);
    }
    this.claims.set(v.id, kept);
    v.claimRadius = Math.max(r0, far);
    if (changed) {
      this.claimVersion++;
      this.refreshLandFood();
    }
  }

  /**
   * Claim free land around a village, out to its radius. Claims spread
   * outward over walkable land and stop where another village's land begins,
   * so a tile always belongs to whoever claimed it first.
   */
  claimLand(v: Village): void {
    const { width } = this.world;
    const r = Math.max(v.claimRadius, this.claimRadiusFor(v));
    v.claimRadius = r;
    const mine = this.claims.get(v.id) ?? [];
    const start = v.y * width + v.x;
    const seen = new Set<number>([start]);
    const queue = [start];
    let changed = false;
    if (this.owner[start] === 0) {
      this.owner[start] = v.id;
      mine.push(start);
      changed = true;
    }
    for (let qi = 0; qi < queue.length; qi++) {
      const i = queue[qi];
      const x = i % width;
      const y = Math.floor(i / width);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        const ni = ny * width + nx;
        if (seen.has(ni) || !walkable(this.world, nx, ny)) continue;
        if ((nx - v.x) ** 2 + (ny - v.y) ** 2 > r * r) continue;
        seen.add(ni);
        const o = this.owner[ni];
        if (o === 0) {
          this.owner[ni] = v.id;
          mine.push(ni);
          changed = true;
          queue.push(ni);
        } else if (o === v.id) {
          queue.push(ni);
        }
        // Someone else's land: stop here.
      }
    }
    this.claims.set(v.id, mine);
    if (changed) {
      this.claimVersion++;
      this.refreshLandFood();
    }
  }

  private releaseClaims(villageId: number): void {
    for (const i of this.claims.get(villageId) ?? []) if (this.owner[i] === villageId) this.owner[i] = 0;
    this.claims.delete(villageId);
    this.claimVersion++;
  }

  /** Once a year: claims grow, crowded villages send settlers, borders meet. */
  private yearlyExpansion(): void {
    const e = CONFIG.expansion;
    for (const v of [...this.villages]) {
      v.surplusYears = v.surplus > 0 ? v.surplusYears + 1 : 0;
      this.reclaim(v);
    }

    for (const v of [...this.villages]) {
      const civ = this.civ(v.civId);
      if (!civ || !civ.alive) continue;
      // Only the capital sends out settlers: new villages are the crown's doing.
      if (civ.capitalId !== v.id) continue;
      if (v.surplusYears < e.surplusYearsNeeded) continue;
      if (v.population < e.minPopulationToSend) continue;
      if (v.population < this.housing(v) * e.housingFullShare) continue;
      if (this.tick - v.lastSettlersTick < e.cooldownYears * CONFIG.time.ticksPerYear) continue;
      const inFlightCiv = this.bands.filter((b) => b.civId === civ.id).length;
      const civVillages = this.villages.filter((x) => x.civId === civ.id).length;
      if (civVillages + inFlightCiv >= e.maxVillagesPerCiv) continue;
      if (this.villages.length + this.bands.length >= e.maxVillagesInWorld) continue;

      // A new village costs the crown: coin for tools and seed, wood and food for the road.
      const purse = v.coins + civ.treasury;
      if (purse < e.costCoins || v.store.wood < e.costWood || v.food < e.costFood) continue;

      const path = this.planSettlerRoute(v);
      if (!path) continue; // no room: the village stops growing when its land runs out

      const fromTreasury = Math.min(civ.treasury, e.costCoins);
      civ.treasury -= fromTreasury;
      v.coins -= e.costCoins - fromTreasury;
      v.store.wood -= e.costWood;
      v.food -= e.costFood;
      v.population -= e.settlers;
      v.lastSettlersTick = this.tick;
      v.surplusYears = 0;
      const band: Band = { id: this.nextId++, x: v.x + 0.5, y: v.y + 0.5, population: e.settlers, path: this.onFoot(v.x, v.y, path, civ.id), ticksWalked: 0, chiefId: civ.chiefId, heirIds: [], civId: civ.id, fromVillageId: v.id };
      this.bands.push(band);
      const chief = this.char(civ.chiefId);
      this.emit({ kind: 'settlersLeft', tick: this.tick, fromName: v.name, civName: civ.name, chiefName: `${chief.name} ${chief.family}`, population: e.settlers });
    }

    this.checkBordersMet();
  }

  /**
   * Where settlers from a village should go: the best unclaimed land tile
   * 6-15 tiles away that they can reach on foot. Null if there is none.
   */
  planSettlerRoute(v: Village): Point[] | null {
    const e = CONFIG.expansion;
    const { width } = this.world;
    const start = { x: v.x, y: v.y };
    const startKey = start.y * width + start.x;
    const prev = new Map<number, number>([[startKey, -1]]);
    const steps = new Map<number, number>([[startKey, 0]]);
    const queue: Point[] = [start];
    let best: Point | null = null;
    let bestScore = -Infinity;
    // With a shipyard, settlers can sail across the water to new shores.
    const byShip = this.buildings.has(v, 'shipyard');
    // Word of metal in the hills draws settlers: unclaimed iron, silver and gold.
    const reach = CONFIG.expansion.metalReachTiles;
    const metals = this.resources.deposits.filter((m) => m.kind !== 'stone' && m.spentTick < 0 && this.owner[m.y * width + m.x] === 0);
    for (let qi = 0; qi < queue.length; qi++) {
      const p = queue[qi];
      const pk = p.y * width + p.x;
      const d = steps.get(pk)!;
      if (d >= e.maxDistance) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = { x: p.x + dx, y: p.y + dy };
        const key = n.y * width + n.x;
        if (n.x < 0 || n.y < 0 || n.x >= width || n.y >= this.world.height || prev.has(key)) continue;
        const land = walkable(this.world, n.x, n.y);
        if (!land && !(byShip && this.world.tiles[key] === Tile.Water)) continue;
        prev.set(key, pk);
        // Sailing is quicker than walking.
        steps.set(key, d + (land ? 1 : CONFIG.sea.sailStepCost));
        queue.push(n);
        if (!land) continue;
        const straight = dist(n, start);
        // An empty town is worth settling even close to others: its houses, halls, walls and fields are already there.
        const ruin = this.ruins.at(n.x, n.y);
        const minD = ruin ? e.minDistance * CONFIG.ruins.settleNearShare : e.minDistance;
        if (straight < minD || this.owner[key] !== 0 || this.nearForeign(v.civId, key)) continue;
        const near = this.nearestVillage(n.x, n.y);
        if (near && dist(near, n) < minD) continue;
        let ore = 0;
        for (const m of metals) if (Math.abs(m.x - n.x) <= reach && Math.abs(m.y - n.y) <= reach) ore++;
        const food = this.freeFood(n.x, n.y, e.claimRadiusStart);
        let score = food * (1 + e.metalPull * Math.min(ore, 4)) - straight * 0.5;
        // An empty town to move into: houses and fields half ready.
        if (ruin) {
          // The more still standing, the better: houses, workshops and walls.
          const standing = (1 - ruin.decay) * (ruin.huts + CONFIG.ruins.buildingWorth * ruin.buildings.length + CONFIG.ruins.wallWorth * ruin.walls.length);
          score = (Math.max(0, score) + 5 + standing) * (1 + CONFIG.ruins.settlerPull);
        }
        if (score > bestScore) {
          bestScore = score;
          best = n;
        }
      }
    }
    if (!best || bestScore <= 0) return null;
    const path: Point[] = [];
    let key = best.y * width + best.x;
    while (key !== startKey && key !== -1) {
      path.unshift({ x: key % width, y: Math.floor(key / width) });
      key = prev.get(key)!;
    }
    return path;
  }

  /** Food of unclaimed land around a tile. */
  private freeFood(x: number, y: number, r: number): number {
    let sum = 0;
    const w = this.world.width;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const tx = x + dx;
        const ty = y + dy;
        if (tx < 0 || ty < 0 || tx >= w || ty >= this.world.height) continue;
        if (this.owner[ty * w + tx] === 0) sum += this.tileFood(tx, ty);
      }
    }
    return sum;
  }

  /** Settlers reach their spot: found a village, or go home if it was taken. */
  private settlersArrive(band: Band, arrived: boolean): void {
    this.bands = this.bands.filter((b) => b !== band);
    const civ = band.civId !== null ? this.civ(band.civId) : undefined;
    const tx = Math.floor(band.x);
    const ty = Math.floor(band.y);
    const home = (band.fromVillageId !== null ? this.village(band.fromVillageId) : undefined) ?? this.villages.find((v) => v.civId === band.civId);
    // Walking home after finding nowhere: back in their town (or lost on the way, if it is gone).
    if (band.homeward) {
      if (arrived || band.ticksWalked >= CONFIG.expansion.maxWalkTicks) {
        if (home && home.civId === band.civId && arrived) home.population += band.population;
        // Home is gone, or they never got there: they wander and look for somewhere.
        else this.leavers.wander(band.civId ?? 0, band.fromVillageId ?? 0, band.x, band.y, band.population);
      } else this.bands.push(band);
      return;
    }
    const allowed = this.settleAllowed(band.civId, tx, ty);
    if (!civ || !civ.alive || !arrived || !allowed || this.villages.length >= CONFIG.expansion.maxVillagesInWorld) {
      // Turned away (the land taken, or too near a border or a town): they look about for somewhere else they may settle,
      // and walk on to it. Only after looking long and finding nothing do they walk home.
      const E = CONFIG.expansion;
      if (civ && civ.alive && this.villages.length < E.maxVillagesInWorld && (band.retries ?? 0) < E.settleRetries) {
        const way = this.nextSettleSpot(band);
        if (way) {
          band.retries = (band.retries ?? 0) + 1;
          band.path = way;
          band.ticksWalked = 0;
          this.bands.push(band);
          return;
        }
      }
      if (home && home.civId === band.civId) {
        const back = this.nav.path(band.x, band.y, home.x + 0.5, home.y + 0.5, { civId: band.civId });
        if (back && back.length > 0) {
          band.homeward = true;
          band.path = back.map((p) => ({ x: Math.floor(p.x), y: Math.floor(p.y) }));
          band.ticksWalked = 0;
          this.bands.push(band);
          return;
        }
        home.population += band.population;
        return;
      }
      // No home of their own to go back to: they wander and look for somewhere.
      this.leavers.wander(band.civId ?? 0, band.fromVillageId ?? 0, band.x, band.y, band.population);
      return;
    }
    const from = band.fromVillageId !== null ? this.village(band.fromVillageId) : undefined;
    const ruin = this.ruins.at(tx, ty);
    const village = this.makeVillage(civ, this.ruinName(ruin) ?? makePlaceName(this.rng, this.takenPlaceNames()), tx, ty, band.population);
    this.villages.push(village);
    this.levelSite(village);
    civ.villagesFounded++;
    this.claimLand(village);
    if (ruin) this.moveIntoRuin(ruin, village, from?.name ?? civ.name);
    this.emit({
      kind: 'colonyFounded',
      tick: this.tick,
      villageId: village.id,
      villageName: village.name,
      fromName: from?.name ?? civ.name,
      civName: civ.name,
      distance: from ? Math.round(dist(from, village)) : 0,
    });
  }

  /**
   * People out in the wilds with nowhere to go: if there are enough of them and their nation stands, they set out as
   * settlers for the nearest spot they may settle; otherwise the nearest town with room they can walk to takes them in.
   */
  strayed(p: { x: number; y: number; civId: number; fromId: number; people: number }): 'band' | Village | null {
    const civ = this.civ(p.civId);
    const E = CONFIG.expansion;
    if (civ && civ.alive && p.people >= CONFIG.leavers.foundMin && this.villages.length < E.maxVillagesInWorld) {
      // No more than a usual band of settlers: the rest look for a town.
      const n = Math.min(p.people, E.settlers);
      const band: Band = { id: this.nextId++, x: p.x, y: p.y, population: n, path: [], ticksWalked: 0, chiefId: civ.chiefId, heirIds: [], civId: civ.id, fromVillageId: this.village(p.fromId) ? p.fromId : null, retries: 0 };
      const way = this.nextSettleSpot(band);
      if (way) {
        band.path = way;
        this.bands.push(band);
        p.people -= n;
        if (p.people <= 0) return 'band';
      }
    }
    const bx = Math.floor(p.x);
    const by = Math.floor(p.y);
    let best: Village | null = null;
    let bd = Infinity;
    for (const o of this.villages) {
      if (this.housing(o) <= o.population + this.walkingTo(o) + p.people * 0.5) continue;
      if (!sameLand(this.world, bx, by, o.x, o.y)) continue;
      const d = Math.hypot(o.x - p.x, o.y - p.y) * (o.civId === p.civId ? 1 : 1.5);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    return best;
  }

  /** May this people found a town on this tile: unclaimed land, clear of foreign borders and other towns? */
  private settleAllowed(civId: number | null, x: number, y: number): boolean {
    if (!walkable(this.world, x, y)) return false;
    const i = y * this.world.width + x;
    if (this.owner[i] !== 0 || this.nearForeign(civId, i)) return false;
    const near = this.nearestVillage(x, y);
    return !near || dist(near, { x, y }) >= CONFIG.expansion.minDistance / 2;
  }

  /** The nearest spot settlers may settle that they can walk to from where they stand, and the way there. */
  private nextSettleSpot(band: Band): Point[] | null {
    const R = CONFIG.expansion.settleSearchTiles;
    const bx = Math.floor(band.x);
    const by = Math.floor(band.y);
    const spots: [number, number, number][] = [];
    for (let dy = -R; dy <= R; dy += 2) {
      for (let dx = -R; dx <= R; dx += 2) {
        const d = Math.hypot(dx, dy);
        if (d > R || d < 3) continue;
        const x = bx + dx;
        const y = by + dy;
        if (x < 0 || y < 0 || x >= this.world.width || y >= this.world.height) continue;
        if (!sameLand(this.world, bx, by, x, y) || !this.settleAllowed(band.civId, x, y)) continue;
        // Good land to farm, not desert, if there is a choice.
        spots.push([x, y, d + (this.world.tiles[y * this.world.width + x] === Tile.Desert ? 8 : 0)]);
      }
    }
    spots.sort((a, b) => a[2] - b[2]);
    for (const [x, y] of spots.slice(0, 4)) {
      const way = this.nav.path(band.x, band.y, x + 0.5, y + 0.5, { civId: band.civId ?? undefined });
      if (way && way.length > 0) return way.map((p) => ({ x: Math.floor(p.x), y: Math.floor(p.y) }));
    }
    return null;
  }

  /** Write a Chronicle entry the first time two civilizations' lands touch. */
  private checkBordersMet(): void {
    // (Peoples far apart only come to know each other when someone of theirs sees the other's towns: see lookAround.)
    const { width, height } = this.world;
    const civOf = new Map<number, number>();
    for (const v of this.villages) civOf.set(v.id, v.civId);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width - 1; x++) {
        for (const [nx, ny] of [[x + 1, y], [x, y + 1]]) {
          if (ny >= height) continue;
          const a = this.owner[y * width + x];
          const b = this.owner[ny * width + nx];
          if (!a || !b || a === b) continue;
          const ca = civOf.get(a);
          const cb = civOf.get(b);
          if (ca === undefined || cb === undefined || ca === cb) continue;
          const key = ca < cb ? `${ca}-${cb}` : `${cb}-${ca}`;
          // Lands that touch: each side knows the town across the border.
          this.learnOf(ca, this.village(b)!, 'herders');
          this.learnOf(cb, this.village(a)!, 'herders');
          if (this.metPairs.has(key)) continue;
          this.metPairs.add(key);
          const civA = this.civ(ca)!;
          const civB = this.civ(cb)!;
          this.emit({ kind: 'bordersMet', tick: this.tick, civA: civA.name, civB: civB.name, placeName: this.village(a)!.name });
        }
      }
    }
  }

  /** Villages in a civilization. */
  villagesOf(civId: number): Village[] {
    return this.villages.filter((v) => v.civId === civId);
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

  /** Food one tile gives per year right now (halved in a drought). */
  tileFood(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.world.width || y >= this.world.height) return 0;
    const t = tileAt(this.world, x, y);
    let f = CONFIG.tileFood[TILE_NAMES[t] as keyof typeof CONFIG.tileFood];
    if (this.droughtUntil[y * this.world.width + x] > this.tick) f *= CONFIG.powers.droughtFoodFactor;
    return f;
  }

  inDrought(x: number, y: number): boolean {
    return this.droughtUntil[y * this.world.width + x] > this.tick;
  }

  /** Total food value of land within a radius of a tile. */
  siteFood(x: number, y: number, r: number = CONFIG.bands.foodRadius): number {
    let sum = 0;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        sum += this.tileFood(x + dx, y + dy);
      }
    }
    return sum;
  }

  /** Recompute what each village's land can give (after droughts start or end). */
  refreshLandFood(): void {
    const w = this.world.width;
    for (const v of this.villages) {
      let sum = 0;
      for (const i of this.claims.get(v.id) ?? []) sum += this.tileFood(i % w, Math.floor(i / w));
      v.landFood = sum;
    }
  }

  // ---------------------------------------------------------------- god powers

  villagesInBrush(x: number, y: number, r: number): Village[] {
    return this.villages.filter((v) => Math.hypot(v.x + 0.5 - x, v.y + 0.5 - y) <= r);
  }

  /** Nearest village name, for describing where something happened. */
  placeNear(x: number, y: number): string {
    const v = this.nearestVillage(x, y);
    return v && dist(v, { x, y }) < 15 ? `near ${v.name}` : 'on empty land';
  }

  /** Spawn Food: stored food appears in every village in the brush. */
  spawnFood(x: number, y: number, r: number = CONFIG.powers.brushRadius): Village[] {
    const hit = this.villagesInBrush(x, y, r);
    for (const v of hit) v.food += v.population * CONFIG.economy.foodEatenPerPerson * CONFIG.powers.spawnFoodYears;
    const names = hit.map((v) => v.name);
    const text =
      names.length > 0
        ? this.rng.pick([
            `Food fell from the sky over ${listNames(names)}. The people filled their stores and gave thanks.`,
            `The gods sent a great harvest to ${listNames(names)}.`,
            `Baskets of grain and fruit appeared in ${listNames(names)}, a gift from the heavens.`,
          ])
        : `The gods scattered food ${this.placeNear(x, y)}, but no one was there to gather it.`;
    this.emit({ kind: 'godPower', tick: this.tick, text });
    this.flushChronicle();
    return hit;
  }

  /** Drought: land in the brush gives half its food for a few years. */
  private notableIds = 1;
  /** Wood a capital keeps back for the settlers it will soon send out. */
  settlerWood(v: Village): number {
    const e = CONFIG.expansion;
    const civ = this.civ(v.civId);
    if (!civ || civ.capitalId !== v.id) return 0;
    if (v.surplusYears < e.surplusYearsNeeded - 1 || v.population < e.minPopulationToSend * 0.8) return 0;
    if (this.tick - v.lastSettlersTick < (e.cooldownYears - 1) * CONFIG.time.ticksPerYear) return 0;
    if (this.villagesOf(civ.id).length >= e.maxVillagesPerCiv) return 0;
    return e.costWood;
  }

  nextNotableId(): number {
    return this.notableIds++;
  }

  /** A drought that comes by itself, not from the god: the rains fail over a stretch of farmland. */
  naturalDrought(x: number, y: number, r: number, years: number): void {
    const until = this.tick + years * CONFIG.time.ticksPerYear;
    const { width, height } = this.world;
    for (let ty = Math.floor(y - r); ty <= Math.ceil(y + r); ty++) {
      for (let tx = Math.floor(x - r); tx <= Math.ceil(x + r); tx++) {
        if (tx < 0 || ty < 0 || tx >= width || ty >= height || Math.hypot(tx + 0.5 - x, ty + 0.5 - y) > r) continue;
        this.droughtUntil[ty * width + tx] = Math.max(this.droughtUntil[ty * width + tx], until);
      }
    }
    this.refreshLandFood();
    const hit = this.villages.filter((v) => (this.claims.get(v.id) ?? []).some((i) => this.droughtUntil[i] === until));
    if (hit.length === 0) return;
    this.emit({ kind: 'roadNews', tick: this.tick, text: `The rains failed over ${listNames(hit.map((v) => v.name))}. The crops withered in the fields${years > 1 ? `, and the dry years went on for ${years} summers` : ''}.` });
  }

  drought(x: number, y: number, r: number = CONFIG.powers.brushRadius): Village[] {
    const until = this.tick + CONFIG.powers.droughtYears * CONFIG.time.ticksPerYear;
    const { width, height } = this.world;
    for (let ty = Math.floor(y - r); ty <= Math.ceil(y + r); ty++) {
      for (let tx = Math.floor(x - r); tx <= Math.ceil(x + r); tx++) {
        if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
        if (Math.hypot(tx + 0.5 - x, ty + 0.5 - y) > r) continue;
        this.droughtUntil[ty * width + tx] = Math.max(this.droughtUntil[ty * width + tx], until);
      }
    }
    this.refreshLandFood();
    // Villages whose farmland the drought touches.
    const w = this.world.width;
    const hit = this.villages.filter((v) => (this.claims.get(v.id) ?? []).some((i) => this.droughtUntil[i] === until && Math.hypot((i % w) + 0.5 - x, Math.floor(i / w) + 0.5 - y) <= r));
    const names = hit.map((v) => v.name);
    const yrs = CONFIG.powers.droughtYears;
    const text =
      names.length > 0
        ? this.rng.pick([
            `The gods withheld the rain. A ${yrs}-year drought fell on the fields of ${listNames(names)}.`,
            `The sky dried up over ${listNames(names)}, and the crops withered.`,
            `A curse of dry winds came to ${listNames(names)}. The land would give only half its food for ${yrs} years.`,
          ])
        : `A drought scorched the land ${this.placeNear(x, y)}.`;
    this.emit({ kind: 'godPower', tick: this.tick, text });
    this.flushChronicle();
    return hit;
  }

  /** Lightning: burns huts, and may kill a chief standing in the brush. */
  lightning(x: number, y: number, r: number = CONFIG.powers.brushRadius): { village: Village; burned: number }[] {
    const p = CONFIG.powers;
    const hit = this.villagesInBrush(x, y, r);
    const results: { village: Village; burned: number }[] = [];
    const parts: string[] = [];
    for (const v of hit) {
      // The bolt smashes a few roofs and sets them alight; the fire may spread.
      const burned = Math.min(v.huts, this.rng.int(p.lightningHuts[0], p.lightningHuts[1]));
      for (let k = 0; k < burned; k++) this.fire.strike(v, this.rng.int(0, v.huts - 1), 40, 0.8, 'lightning');
      results.push({ village: v, burned });
      parts.push(burned > 0 ? `${burned} hut${burned > 1 ? 's' : ''} burned in ${v.name}` : `${v.name} was spared`);
    }
    if (results.length === 0) {
      this.emit({ kind: 'godPower', tick: this.tick, text: `Lightning struck the ground ${this.placeNear(x, y)}.` });
    } else {
      const text = this.rng.pick([`Lightning struck. ${capitalize(listNames(parts))}.`, `A storm of the gods broke overhead: ${listNames(parts)}.`, `Fire came down from the sky. ${capitalize(listNames(parts))}.`]);
      this.emit({ kind: 'godPower', tick: this.tick, text });
    }
    this.flushChronicle();
    // A chief in a capital inside the brush may be killed.
    for (const v of hit) {
      const civ = this.civ(v.civId);
      if (civ && civ.alive && civ.capitalId === v.id && this.rng.chance(p.lightningChiefDeathChance)) {
        this.killChief(civ, 'lightning');
      }
    }
    this.flushChronicle();
    return results;
  }

  /**
   * Find the best site the band can walk to within its search range,
   * and the tile path to get there (breadth-first search over walkable tiles).
   * Sites next to other villages are skipped so bands spread out.
   */
  /** A route found over open country, walked properly: round houses, halls and walls (if it is all on land). */
  private onFoot(x: number, y: number, path: Point[], civId?: number): Point[] {
    if (path.length === 0) return path;
    if (path.some((p) => !walkable(this.world, p.x, p.y))) return path;
    const end = path[path.length - 1];
    const way = this.nav.path(x + 0.5, y + 0.5, end.x + 0.5, end.y + 0.5, { civId });
    if (!way) return path;
    // Every tile along the way, so the band walks from tile to tile.
    const out: Point[] = [];
    let cx = x + 0.5;
    let cy = y + 0.5;
    for (const p of way) {
      const n = Math.ceil(Math.hypot(p.x - cx, p.y - cy));
      for (let k = 1; k <= n; k++) out.push({ x: Math.floor(cx + ((p.x - cx) * k) / n), y: Math.floor(cy + ((p.y - cy) * k) / n) });
      cx = p.x;
      cy = p.y;
    }
    return out;
  }

  planRoute(start: Point): Point[] {
    const { width } = this.world;
    const range = CONFIG.bands.searchRange;
    const prev = new Map<number, number>();
    const startKey = start.y * width + start.x;
    prev.set(startKey, -1);
    const queue: Point[] = [start];
    let best = start;
    let bestScore = this.siteScore(start, start);

    for (let qi = 0; qi < queue.length; qi++) {
      const p = queue[qi];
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
    if (this.owner[p.y * this.world.width + p.x] !== 0 || this.nearForeign(null, p.y * this.world.width + p.x)) return -Infinity;
    const near = this.nearestVillage(p.x, p.y);
    if (near && dist(near, p) <= CONFIG.bands.joinVillageRadius * 2) return -Infinity;
    // Mostly food, with a small preference for not walking too far.
    // A free animal ground nearby is worth good land too.
    const ground = this.animals.freeGroundsNear(p.x, p.y, CONFIG.bands.foodRadius + 2) * CONFIG.animals.groundWorth;
    // A fishing bank off the shore is worth a good deal of land.
    const bank = this.fish.banksNear(p.x, p.y, CONFIG.bands.foodRadius + CONFIG.sea.fishReach) * CONFIG.fish.bankWorth;
    return this.siteFood(p.x, p.y) + bank + ground - dist(p, start) * 0.3;
  }
}

export function listNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
