// War: neighbours declare war, raise soldiers, march, fight and take villages.
//
// Soldiers are fully simulated individuals (unlike ordinary people, who are
// numbers). Each soldier is a real person taken from their village: they walk
// over the land, fight enemy soldiers one on one, besiege villages, and either
// die or come home. Pure logic: no drawing, no browser code.

import { COMMAND_TRAITS, LEAN, effectsOf, type CommandEffects } from './command';
import { CONFIG } from '../config';
import type { Character, Civ, Sim, Village } from './sim';
import { listNames, snap } from './sim';
import { elevationAt, walkable } from './world';
import { sameLand } from './land';
import { Tile } from './tiles';
import type { Fort, WallTile } from './forts';
import { NavySystem } from './navy';
import { SackSystem } from './sack';

export type SoldierState = 'march' | 'fight' | 'siege' | 'guard' | 'return' | 'assault';

export type TroopClass = 'spear' | 'archer' | 'sword' | 'pike' | 'horse' | 'crossbow' | 'knight' | 'militia';
export const TROOP_CLASSES: TroopClass[] = ['spear', 'archer', 'sword', 'pike', 'horse', 'crossbow', 'knight'];
/** Best first: the order a village tries to arm its men in. */
/** The good each metal tier is made of: bronze from copper, iron, steel. */
const METALS = ['', 'copper', 'iron', 'steel'] as const;
const METAL_HP = () => [0, CONFIG.tech.bronzeHp, CONFIG.tech.ironHp, CONFIG.tech.steelHp];
const METAL_DAMAGE = () => [0, CONFIG.tech.bronzeDamage, CONFIG.tech.ironDamage, CONFIG.tech.steelDamage];
const ARM_ORDER: TroopClass[] = ['knight', 'crossbow', 'horse', 'sword', 'pike', 'archer'];

export function troop(k: TroopClass) {
  return CONFIG.troops.classes[k];
}

/** A rising being fought out in a town's streets. */
export interface Rising {
  warId: number;
  crownId: number;
  rebelId: number;
  tick: number;
  rebels: number;
  soldiers: number;
  leader: Character;
  wasGovernor: boolean;
  agitated: boolean;
  governor: Character | null;
  oldCiv: string;
}

export interface Soldier {
  id: number;
  /** A sellsword hired with the treasury's coin: comes armed and seasoned, and costs double to keep. */
  mercenary?: boolean;
  /** Called up to relieve a besieged town: the town's id. */
  relieving?: number;
  /** Put ashore from this warship to raid a town: they fight their way in, plunder, and carry it back aboard. */
  raidShipId?: number;
  /** Where their boats wait. */
  beachX?: number;
  beachY?: number;
  /** What a raider carries back to the ship, and by when they must be back aboard. */
  raidLoad?: Record<string, number>;
  raidUntil?: number;
  /** Laid down their arms (their town opened its gates): they walk back into it, and nobody fights them. */
  disarmed?: boolean;
  /** Sent by an ally (its civ id) to fight on this side: they go home to the ally's town after. */
  auxOf?: number;
  /** Called out by their own town to defend it (the town's id): they stand at home and go back to their trades after. */
  townArms?: number;
  /** On patrol in their own restless town (its id), keeping order: outside any war. */
  patrol?: number;
  /** Where on their round they are walking to. */
  patrolTo?: { x: number; y: number };
  /** A royal guard: the character they keep close to and protect. */
  guardOf?: number;
  /** What their weapon and armour are made of: 0 wood and leather, 1 bronze, 2 iron, 3 steel. */
  weapon?: number;
  armour?: number;
  /** Sacking a town: which sack, the house (or -1, a workshop) they are going through, and how long it takes. */
  sackId?: number;
  lootAt?: number;
  lootWait?: number;
  lootRoute?: { x: number; y: number }[];
  lootRouteTo?: number;
  /** Better aim and better steel from the town's ranges, smiths and yards. */
  drill?: number;
  edge?: number;
  civId: number;
  homeId: number;
  warId: number;
  x: number;
  y: number;
  /** Position at the start of this month, so drawing can move smoothly. */
  prevX: number;
  prevY: number;
  hp: number;
  state: SoldierState;
  /** The enemy soldier being fought, if any. */
  foeId: number | null;
  /** Village the soldier is heading for. */
  goalId: number;
  /** When this soldier last struck, and was last hit (in substeps), for drawing. */
  lastStrike: number;
  lastHit: number;
  /** Enemies this soldier has felled. */
  kills: number;
  /** A chief leading the army, or a hero; null for an ordinary soldier. */
  leader: 'chief' | 'hero' | null;
  /** The character this soldier is (chiefs and heroes). */
  charId: number | null;
  /** Fled the field after their chief fell. */
  routed: boolean;
  /** Knocked back by a blow: can't act until this substep has passed. */
  stunUntil: number;
  /** What the soldier was trained and armed as. */
  kind: TroopClass;
  /** Wears a leather jerkin (spearmen and archers whose village had leather). */
  jerkin?: boolean;
  /** Place in the marching formation this substep, if any. */
  slotX?: number;
  slotY?: number;
  /** Leads the column: the others form up behind. */
  anchor?: boolean;
  /** The column is strung out: the one in front waits for it to close up. */
  wait?: boolean;
  /** Standing on the walk atop this wall tile (tile index), shooting down. */
  onWall?: number;
  /** The wall tile an archer is heading for, to climb up. */
  wallGoal?: number;
  /** The wall tile being battered, while assaulting (for drawing). */
  wallX?: number;
  wallY?: number;
  /** On board this ship, crossing the sea. */
  aboard?: number;
  /** Months of rations carried. */
  food?: number;
  /** Battle experience, and the rank it has brought (0 a raw recruit, up to troops.maxLevel). */
  xp?: number;
  level?: number;
  /** Fought this month (for experience). */
  fought?: boolean;
  /** Out with a foraging party, to this village. */
  forageId?: number;
  /** Out foraging in the countryside: to this spot, then (back) home to camp. */
  forageSpot?: { x: number; y: number; back: boolean };
  /** Marching with a second army (a column) rather than the main host. */
  columnId?: number;
  /** The nation whose soldier (or tower) struck the killing blow. */
  killedBy?: number;
  /** The most hit points this soldier has had (what rest heals back to). */
  topHp?: number;
  /** Which way they face (radians, as atan2(dy, dx)): blows from the side and behind hurt more. */
  face?: number;
  /** Locked in a shield wall this substep (front-rank swords and spears under a seasoned general). */
  shieldWall?: boolean;
  /** Charging out in a final stand: never runs, and sells their life dear. */
  lastStand?: boolean;
}

/** A second army split off from the main host, under its own leader, sent against another town. */
export interface Column {
  id: number;
  leaderId: number | null;
  goalId: number;
  done: boolean;
  /** Sent off the road for food: what it takes feeds the whole host. */
  supply?: boolean;
}

/**
 * Can archers stand on this stretch of wall? Not one still going up (a footing, a half-built palisade):
 * it keeps people out, but there is no walkway to shoot from. A palisade being rebuilt in stone stands
 * as a palisade in the meantime, and still serves.
 */
function mountable(t: WallTile): boolean {
  if (t.hp <= 0) return false;
  if (!t.rising) return true;
  return t.hp >= CONFIG.forts.palisadeHp * (t.tower ? CONFIG.forts.towerShare : 1);
}

export interface War {
  id: number;
  attackerId: number;
  defenderId: number;
  /** The enemy village the attackers are trying to take. */
  targetId: number;
  /** The besieged are sallying out: how many went out, and until when. */
  /** A sally under way; `last` marks a final stand: the starving garrison charges out to die fighting, and never turns back. */
  sally?: { from: number; until: number; last?: boolean; slain?: number; started?: number } | null;
  /** No new sally before this tick (after one is beaten back). */
  sallyReady?: number;
  /** A raid: burn and loot the town and go home, rather than take it and hold it. */
  raid?: boolean;
  /** A campaign: how many towns the attacker means to take (or sack) before going home, and how many so far. */
  goals?: number;
  taken?: number;
  /** The most soldiers the attacking host has had in the field, and fresh levies sent so far. */
  hostPeak?: number;
  /** Resting in a town just taken (healing, restocking, waiting for levies) until this tick, before marching on. */
  restAt?: number;
  restUntil?: number;
  restWaiting?: boolean;
  reinforced?: number;
  reinforcedAt?: number;
  /** Months of food the attackers pack for the campaign (see supply.plan). */
  supplyMonths?: number;
  /** Months of food the host still needs from where it stands (updated monthly). */
  needNow?: number;
  /** The host has gathered before the town and goes in together (until then the first to arrive wait). */
  rallied?: boolean;
  /** When the first of the host reached the gathering ground. */
  rallySince?: number;
  /** A frontier fort of the defenders has seen the host coming. */
  spotted?: boolean;
  /** No food raid on the march before this tick. */
  foodRaidReady?: number;
  /** What the war was picked for, when spies' reports picked it: land to hold, or plunder. */
  aim?: 'take' | 'sack';
  /** The town has given up (and why): its gates stand open, and it is spared the sack once taken. */
  yielded?: string;
  /** When it opened its gates. */
  yieldedAt?: number;
  /** Months the besieged town has been out of food. */
  starving?: number;
  /** The besiegers' camp: where it stands, and how far its palisade is built (0 to 1). */
  camp?: { x: number; y: number; built: number; r?: number; up?: number } | null;
  /** Food the besiegers' camp has gathered from foraging and from villages made to pay. */
  campFood?: number;
  /** No new foraging party before this tick. */
  forageReady?: number;
  /** Second armies sent off under their own leaders; formed when the host sets out. */
  columns?: Column[];
  /** When the attackers last had nobody in the field (while they try to raise more). */
  emptySince?: number;
  startTick: number;
  deadAttackers: number;
  deadDefenders: number;
  clashed: boolean;
  over: boolean;
  /** Heroes made in this war, by civ id. */
  heroesMade: Record<number, number>;
  /** Villages this war has set on fire (each is written in the Chronicle once). */
  burned: number[];
  /** Villages whose walls this war has broken (each is written once). */
  breached: number[];
  /** Months the attackers have spent battering walls, for building siege engines. */
  assaultMonths: number;
  /** Siege engines already written in the Chronicle in this war. */
  told: string[];
  /** The attackers gather at their capital until this tick, then march together. */
  marchTick: number;
  /** A walled town: months spent investing it, how far the siege lines round it are dug (0 to 1),
   *  work put into engines not yet built, and whether the storm has begun. */
  investMonths?: number;
  /** People in the besieged town when the siege began. */
  siegeFromPop?: number;
  /** The defending ruler's mind on the besieged town: when they last weighed it, and what they chose. */
  reliefAt?: number;
  relief?: 'sent' | 'abandoned';
  lines?: number;
  engineWork?: number;
  storm?: boolean;
}

/** An arrow loosed this month, for drawing its flight. */
export interface Arrow {
  id: number;
  fromX: number;
  fromY: number;
  /** Height above the ground it leaves from (a tower is higher). */
  fromH: number;
  toX: number;
  toY: number;
  hit: boolean;
  /** The substep it was loosed in. */
  substep: number;
  /** A catapult stone rather than an arrow. */
  rock?: boolean;
}

/** A battering ram or a siege tower, built by besiegers to get past walls. */
export interface Engine {
  id: number;
  warId: number;
  civId: number;
  kind: 'ram' | 'tower' | 'catapult';
  /** Built and waiting at the camp for the storm. */
  parked?: boolean;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  /** The wall tile it is heading for. */
  tx: number;
  ty: number;
  /** Against the wall: ramming, or the tower's bridge is down. */
  docked: boolean;
  /** Substep of the last blow (rams), for drawing. */
  lastStrike: number;
  /** Substeps since the engine reached its goal or its goal fell (it lingers a little). */
  doneFor: number;
}

/** A soldier's fall, kept briefly so the map can show it. */
export interface Fallen {
  x: number;
  y: number;
  civId: number;
  tick: number;
}

export class WarSystem {
  soldiers: Soldier[] = [];
  wars: War[] = [];
  fallen: Fallen[] = [];
  /** Arrows loosed in the last few substeps. */
  arrows: Arrow[] = [];
  /** Rams and siege towers in the field. */
  engines: Engine[] = [];
  private nextArrow = 1;
  /** Counts substeps, for strike and hit animations. */
  substep = 0;
  private nextId = 1;
  /** Pair "a-b" -> tick when peace ends. */
  private peaceUntil = new Map<string, number>();
  /** Distance-to-village maps over walkable land, for marching. */
  private fields = new Map<string, Int32Array>();
  private fieldsNav = -1;
  /** Months of siege work done against each village. */
  private siege = new Map<number, number>();
  /** Civ id -> tick until which its army has lost heart (its chief fell). */
  private moraleUntil = new Map<number, number>();
  /** Leaders in the field this substep, for auras. */
  private leadersNow: Soldier[] = [];
  /** Soldier id -> the command they are under this substep (their best leader in reach). */
  private cmdCache = new Map<number, { fx: CommandEffects; order: number }>();
  /** Soldiers by tile, kept up to date as they move this substep. */
  private grid = new Map<number, Soldier[]>();
  /** The enemy wall the last refused step ran into, if any. */
  private wallHit: { x: number; y: number } | null = null;
  /** Wall layout the march maps were made for. */
  private fieldsForts = -1;

  /** Troop ships and warships, for wars across the sea. */
  readonly navy: NavySystem;
  readonly sacks: SackSystem;

  constructor(private sim: Sim) {
    this.navy = new NavySystem(sim);
    this.sacks = new SackSystem(sim);
  }

  /** Can this people's army get at that town: on foot, by sea, or not at all? */
  reach(civId: number, target: Village): 'land' | 'sea' | null {
    const nv = this.navy;
    const land = nv.landOf(target);
    const mine = this.sim.villagesOf(civId);
    if (mine.some((v) => v.population >= CONFIG.war.minVillageToRaise && nv.landOf(v) === land)) return 'land';
    if (mine.some((v) => nv.sails(v))) return 'sea';
    return null;
  }

  /** End a war from outside (the fleet could not sail, its port fell). */
  callOff(war: War, result: string): void {
    if (!war.over) this.endWar(war, result);
  }

  /** Is an enemy army camped before this town? */
  campedBefore(v: Village): boolean {
    return this.wars.some((w) => !w.over && w.targetId === v.id && !!w.camp);
  }

  warOf(civId: number): War | undefined {
    return this.wars.find((w) => !w.over && (w.attackerId === civId || w.defenderId === civId));
  }

  /** The enemy in a nation's first war (for the few things that want one name); see enemiesOf for all of them. */
  enemyOf(civId: number): number | null {
    const w = this.warOf(civId);
    if (!w) return null;
    return w.attackerId === civId ? w.defenderId : w.attackerId;
  }

  /** Bumped whenever a war starts or ends, so the table of who is at war with whom is rebuilt. */
  /** Set just before a risen town's war is declared: the street fight stands in for its levy. */
  rising = false;
  private warsVer = 0;
  private hostileVer = -1;
  private hostile = new Map<number, Set<number>>();

  private foesMap(): Map<number, Set<number>> {
    if (this.hostileVer !== this.warsVer) {
      this.hostile.clear();
      for (const w of this.wars) {
        if (w.over) continue;
        for (const [a, b] of [[w.attackerId, w.defenderId], [w.defenderId, w.attackerId]]) {
          let s = this.hostile.get(a);
          if (!s) this.hostile.set(a, (s = new Set()));
          s.add(b);
        }
      }
      this.hostileVer = this.warsVer;
    }
    return this.hostile;
  }

  /** Are these two peoples at war with each other (in any war)? */
  isFoe(a: number, b: number): boolean {
    return a !== b && !!this.foesMap().get(a)?.has(b);
  }

  /** Every people a nation is at war with. */
  enemiesOf(civId: number): number[] {
    return [...(this.foesMap().get(civId) ?? [])].sort((x, y) => x - y);
  }

  /** Every war a nation is fighting. */
  warsOf(civId: number): War[] {
    return this.wars.filter((w) => !w.over && (w.attackerId === civId || w.defenderId === civId));
  }

  /** The war between two peoples, if they are fighting one. */
  warBetween(a: number, b: number): War | undefined {
    return this.wars.find((w) => !w.over && ((w.attackerId === a && w.defenderId === b) || (w.attackerId === b && w.defenderId === a)));
  }

  soldiersOf(civId: number): Soldier[] {
    return this.soldiers.filter((s) => s.civId === civId);
  }

  // ---------------------------------------------------------------- yearly decisions

  yearly(): void {
    const sim = this.sim;
    const w = CONFIG.war;
    this.yearlyHeroes();
    this.navy.yearly();
    this.drill();
    // Old wars end in a truce if they drag on.
    for (const war of this.wars) {
      // (Not while a town that has opened its gates waits for the army to march in.)
      const marchingIn = war.yielded !== undefined && sim.tick - (war.yieldedAt ?? 0) < CONFIG.siege.yielding.graceMonths;
      if (!war.over && !marchingIn && sim.tick - war.startTick >= w.maxWarYears * CONFIG.time.ticksPerYear) this.endWar(war, 'truce');
    }
    // Wars still running get fresh soldiers.
    for (const war of this.wars) {
      if (war.over) continue;
      this.raise(war, war.attackerId);
      this.raise(war, war.defenderId);
      this.hireMercenaries(war, war.attackerId);
      this.hireMercenaries(war, war.defenderId);
    }

    // Will anyone start a new war?
    const G = w.strategy;
    // A nation fighting more wars than it can bear sues for peace, or calls off its own attacks, to survive.
    this.seekPeace();
    const M = w.multiWar;
    for (const civ of sim.livingCivs()) {
      // A nation may fight on more than one front, but only with strength to spare: what it already fights is
      // weighed against what it has, and a second (or third) war is opened only against a foe it can still beat.
      const fighting = this.warsOf(civ.id);
      // (Wars it is defending in count against its strength below, but not against how many it will start.)
      if (fighting.filter((x) => x.attackerId === civ.id).length >= this.maxWars(civ)) continue;
      const mine = this.strength(civ);
      const committed = this.enemiesOf(civ.id).reduce((n, e) => n + this.strength(this.sim.civ(e)!), 0);
      if (fighting.length > 0 && mine < committed * M.spareRatio) continue;
      // Every ruler means to rule the whole land in the end, but a nation rests and rebuilds a few years between wars.
      if (sim.tick - (this.restFrom.get(civ.id) ?? -1e9) < w.restYears * CONFIG.time.ticksPerYear) continue;
      // With spies' reports on a people, a ruler weighs its towns one by one and goes for the best
      // prize it can take at good odds, or leaves that people alone. Without, it marches blind on the
      // nearest town, and only against a people about its own size.
      const options = this.neighbours(civ)
        .filter((o) => !this.isFoe(civ.id, o.id) && !sim.diplomacy.allied(civ.id, o.id) && (this.peaceUntil.get(pairKey(civ.id, o.id)) ?? 0) <= sim.tick)
        // Another front only against a foe that, with everything else, it can still outmatch.
        .filter((o) => fighting.length === 0 || mine >= (committed + this.strength(o)) * M.frontRatio)
        .map((o) => ({ other: o, spied: !!sim.spies.realmIntel(civ.id, o.id), plan: sim.spies.plan(civ, o) }))
        .filter((o) => !o.spied || o.plan);
      options.sort((x, y) => (y.plan?.score ?? -1) - (x.plan?.score ?? -1));
      for (const { other, plan } of options) {
        if (!plan) {
          const a = this.strength(civ);
          const b = this.strength(other);
          // A weaker people is a prize to swallow, not one to spare; only a far stronger one is left alone.
          if (a === 0 || b === 0 || a / b > w.maxWeakerRatio || b / a > w.maxStrengthRatio) continue;
        }
        const wc = this.warChance(civ);
        // An outlaw town is fair game: rulers are quicker to march on it.
        const stain = other.stigma ?? 0;
        // Rebels nobody recognises are fair game too. A people that hanged one's spy, likewise.
        let base = wc.chance + stain * CONFIG.outlaws.warPerStigma + (sim.isRebel(other.id) ? CONFIG.rebels.warChanceAgainst : 0) + (sim.spies.grudge(civ.id, other.id) ? G.grudge : 0);
        // Good odds make a ruler bolder; a town that weakly held tempts even a peaceful one.
        if (plan) base = base * Math.max(G.chanceMin, Math.min(G.chanceMax, plan.odds / G.chanceAt)) + (plan.odds >= G.opportunityOdds ? G.opportunity : 0);
        // A people already at war with someone else is distracted: a tempting moment to strike.
        if (this.warOf(other.id)) base *= M.distracted;
        // Opening a second front takes nerve; a third, more.
        if (fighting.length > 0) base *= Math.pow(M.extraFront, fighting.length);
        // War is bought with coin: an empty treasury keeps a ruler at home, a full one makes them bold.
        const chance = base * this.warChest(civ);
        let cause = stain > CONFIG.outlaws.lawfulBelow && sim.rng.chance(0.5) ? 'outlaws' : wc.cause;
        if (plan && cause === 'rivalry') cause = plan.aim === 'sack' ? 'plunder' : 'spied';
        if (sim.rng.chance(chance)) {
          this.declare(civ, other, cause, plan?.target ?? null, plan?.aim);
          break;
        }
      }
    }
  }

  /** Could this nation take on this foe as well as everything it is already fighting? */
  canOpenFront(civ: Civ, foe: Civ): boolean {
    const M = CONFIG.war.multiWar;
    const fighting = this.warsOf(civ.id);
    if (fighting.filter((x) => x.attackerId === civ.id).length >= this.maxWars(civ) || this.isFoe(civ.id, foe.id)) return false;
    if (!this.neighbours(civ).some((o) => o.id === foe.id)) return false;
    const committed = this.enemiesOf(civ.id).reduce((n, e) => n + this.strength(this.sim.civ(e)!), 0);
    return this.strength(civ) >= (committed + this.strength(foe)) * M.frontRatio;
  }

  /** How many wars at once a nation will take on: more for a big realm, and for a bold ruler. */
  private maxWars(civ: Civ): number {
    const M = CONFIG.war.multiWar;
    const towns = this.sim.villagesOf(civ.id).length;
    let n = 1 + (towns >= M.secondAtTowns ? 1 : 0) + (towns >= M.thirdAtTowns ? 1 : 0);
    const t = this.sim.characters.get(civ.chiefId)?.trait;
    if (t === 'wise' || t === 'kind') n = Math.max(1, n - 1);
    return n;
  }

  /**
   * Once a year a nation weighs the wars it is in. If its enemies together are too much for it, it gets out of
   * one: an attack of its own is called off (the army comes home to defend), or it sues one of its attackers for
   * peace, offering gold. An attacker that is itself stretched, or that is offered enough, accepts.
   */
  private seekPeace(): void {
    const sim = this.sim;
    const M = CONFIG.war.multiWar;
    for (const civ of sim.livingCivs()) {
      const wars = this.warsOf(civ.id).filter((x) => !x.raid || x.attackerId === civ.id);
      if (wars.length < 2) continue;
      const mine = this.strength(civ);
      const total = wars.reduce((n, x) => n + this.strength(sim.civ(x.attackerId === civ.id ? x.defenderId : x.attackerId)!), 0);
      if (mine >= total * M.bearRatio) continue;
      // Rebels and claimants to the throne are not bargained with.
      const open = wars.filter((x) => {
        const other = sim.civ(x.attackerId === civ.id ? x.defenderId : x.attackerId)!;
        return !(other.rebelOf === civ.id || civ.rebelOf === other.id) && x.yielded === undefined;
      });
      if (open.length === 0) continue;
      // First, its own attacks: called off, the soldiers marched home to defend what it has.
      const mineAtk = open.filter((x) => x.attackerId === civ.id).sort((a, b) => this.strength(sim.civ(b.defenderId)!) - this.strength(sim.civ(a.defenderId)!));
      if (mineAtk.length > 0) {
        const x = mineAtk[mineAtk.length - 1];
        const foe = sim.civ(x.defenderId)!;
        sim.emit({ kind: 'roadNews', tick: sim.tick, text: `Beset on more than one front, ${sim.char(civ.chiefId).name} of ${civ.name} called off the war on ${foe.name} and brought the army home to defend the realm.` });
        this.endWar(x, 'truce');
        continue;
      }
      // Then, sue an attacker for peace: the one most likely to take it.
      let best: { war: War; p: number; gold: number } | null = null;
      for (const x of open) {
        const foe = sim.civ(x.attackerId)!;
        const gold = Math.min(civ.treasury * M.tributeShare, M.tributeMax);
        const stretched = this.warsOf(foe.id).length > 1 ? M.stretchedAccept : 0;
        const trait = sim.characters.get(foe.chiefId)?.trait ?? 'brave';
        const winning = (x.taken ?? 0) > 0 ? M.winningRefuse : 0;
        const p = M.acceptBase + stretched + (M.acceptByTrait[trait] ?? 0) + gold / Math.max(1, foe.treasury + gold) * M.perTribute - winning + sim.diplomacy.opinionOf(foe.id, civ.id) * 0.003;
        if (!best || p > best.p) best = { war: x, p, gold };
      }
      if (!best) continue;
      const foe = sim.civ(best.war.attackerId)!;
      if (sim.rng.chance(Math.max(0.02, Math.min(0.9, best.p)))) {
        civ.treasury -= best.gold;
        foe.treasury += best.gold;
        sim.emit({ kind: 'roadNews', tick: sim.tick, text: `Fighting on more than one front, ${sim.char(civ.chiefId).name} of ${civ.name} sued ${foe.name} for peace and paid ${Math.round(best.gold)} gold to be left alone.` });
        this.endWar(best.war, 'truce');
      }
    }
  }

  /** How ready the treasury is for a war: 0 with too little to raise and pay an army, up to 1.5 when it overflows. */
  warChest(civ: Civ): number {
    const w = CONFIG.war;
    const people = this.sim.villagesOf(civ.id).reduce((n, v) => n + v.population, 0);
    const army = people * w.soldierShare;
    const need = army * (w.conscriptCoins.spear + 12 * w.payPerSoldierMonth * w.warChestYears);
    const f = civ.treasury / Math.max(1, need);
    return f < w.warChestMin ? 0 : Math.min(1.5, f);
  }

  neighbours(civ: Civ): Civ[] {
    const out: Civ[] = [];
    for (const other of this.sim.livingCivs()) {
      // Only peoples it has met, and of whom it knows at least one town to march on.
      if (other.id === civ.id || !this.sim.metPairs.has(pairKey(civ.id, other.id))) continue;
      // And an army has to be able to get there: on foot, or by ship once it has a fleet.
      if (this.sim.villagesOf(other.id).some((v) => this.sim.knowsOf(civ.id, v) && this.reach(civ.id, v) !== null)) out.push(other);
    }
    return out;
  }

  strength(civ: Civ): number {
    let n = 0;
    for (const v of this.sim.villagesOf(civ.id)) n += v.population;
    return n + this.soldiersOf(civ.id).length;
  }

  private warChance(civ: Civ): { chance: number; cause: string } {
    const w = CONFIG.war;
    const chief = this.sim.char(civ.chiefId);
    let chance = w.baseChancePerYear;
    let cause = 'rivalry';
    if (chief.trait === 'cruel') {
      chance += w.cruelBonus;
      cause = 'cruel';
    }
    if (chief.trait === 'brave') {
      chance += w.braveBonus;
      cause = 'brave';
    }
    if (chief.trait === 'kind') chance -= w.kindPenalty;
    if (chief.trait === 'wise') chance -= w.wisePenalty;
    const villages = this.sim.villagesOf(civ.id);
    const hungry = villages.some((v) => v.surplus <= 0 || v.food <= 0);
    if (hungry) {
      chance += w.hungryBonus;
      if (cause === 'rivalry') cause = 'hungry';
    }
    return { chance: Math.max(0, chance), cause };
  }

  /** War that doesn't wait on the usual reasons: a rebellion to put down, or a civil war. Any war either side is in ends first. */
  declareWar(attacker: Civ, defender: Civ, cause: string, target: Village | null): War | undefined {
    // Any war already between the two ends first; wars with others go on.
    const old = this.warBetween(attacker.id, defender.id);
    if (old) this.endWar(old, 'truce');
    return this.declare(attacker, defender, cause, target);
  }

  private declare(attacker: Civ, defender: Civ, cause: string, aim: Village | null = null, goal?: 'take' | 'sack'): War | undefined {
    const sim = this.sim;
    const target = aim ?? this.pickTarget(attacker, defender);
    if (!target) return;
    // Across the sea: plan the crossing from a port, or there is no war to be had.
    const how = this.reach(attacker.id, target);
    const crossing = how === 'sea' ? this.navy.planCrossing(attacker.id, target) : null;
    if (how === 'sea' && !crossing) return;
    // No ruler marches on a town too far from home to feed the army (a rebellion or a throne is another matter).
    if (how === 'land' && cause !== 'rebellion' && cause !== 'civil war' && !this.suppliable(attacker.id, target)) return;
    const war: War = {
      id: this.nextId++,
      attackerId: attacker.id,
      defenderId: defender.id,
      targetId: target.id,
      startTick: sim.tick,
      deadAttackers: 0,
      deadDefenders: 0,
      clashed: false,
      over: false,
      heroesMade: {},
      burned: [],
      breached: [],
      assaultMonths: 0,
      told: [],
      marchTick: sim.tick + this.musterMonths(attacker, crossing ? sim.village(crossing.portId) : undefined),
      // Picked for plunder: burn and loot and go home. Picked to hold: taken, unless it lies too far to hold.
      // Taking back its own rebels, a nation means to bring the towns home, not to burn them.
      raid: cause !== 'rebellion' && cause !== 'civil war' && defender.rebelOf !== attacker.id && (goal === 'sack' ? true : goal === 'take' ? this.isFar(attacker, target) : this.isRaid(attacker, target)),
      aim: goal,
    };
    war.supplyMonths = this.campaignMonths(war, attacker, target, crossing ? sim.village(crossing.portId) : undefined);
    war.goals = cause === 'rebellion' || cause === 'civil war' ? 1 : this.campaignGoals(attacker, defender);
    war.taken = 0;
    this.wars.push(war);
    this.warsVer++;
    if (crossing) this.navy.begin(war, crossing);
    sim.emit({
      kind: 'warDeclared',
      tick: sim.tick,
      attacker: attacker.name,
      defender: defender.name,
      attackerChief: snap(sim.char(attacker.chiefId)),
      defenderChief: snap(sim.char(defender.chiefId)),
      target: target.name,
      cause,
    });
    const rising = this.rising;
    this.rising = false;
    this.raise(war, attacker.id);
    // A town that has just risen has no army and no royal guard: only the townsfolk who rose (see beginRising).
    if (!rising) {
      this.raise(war, defender.id);
      this.callLeaders(war, defender);
    }
    this.callLeaders(war, attacker);
    // Each side's allies are called to its aid.
    sim.diplomacy.warBegun(attacker, defender, cause);
    // Against a raid, a governor may take up a sword and lead the defence of their own town.
    if (war.raid) {
      const gov = sim.governors.person(target);
      if (gov && gov.alive && gov.age <= CONFIG.leaders.heroMaxAge && sim.rng.chance(CONFIG.war.columns.governorChance) && !this.soldiers.some((s) => s.charId === gov.id)) {
        this.spawn(war, defender.id, target, target.x + 0.5, target.y + 0.5, 'hero', gov.id);
        sim.emit({ kind: 'governorLeads', tick: sim.tick, civName: attacker.name, governor: snap(gov), villageName: target.name });
      }
    }
    return war;
  }

  /**
   * Is a town worth taking and holding, or only worth a raid? Far from the
   * attackers' own towns it would be hard to supply and defend, and a small
   * village is hardly worth the trouble: such places are burned and looted.
   */
  private isFar(attacker: Civ, target: Village): boolean {
    let near = Infinity;
    for (const v of this.sim.villagesOf(attacker.id)) near = Math.min(near, Math.hypot(v.x - target.x, v.y - target.y));
    return near > CONFIG.war.raids.farTiles;
  }

  private isRaid(attacker: Civ, target: Village): boolean {
    const r = CONFIG.war.raids;
    let near = Infinity;
    for (const v of this.sim.villagesOf(attacker.id)) near = Math.min(near, Math.hypot(v.x - target.x, v.y - target.y));
    const far = near > r.farTiles;
    const small = target.population < r.smallPeople && this.sim.civ(target.civId)?.capitalId !== target.id;
    return far || (small && this.sim.rng.chance(r.smallChance));
  }

  /**
   * Months the attackers spend gathering at the capital: long enough for the farthest
   * village's men to walk there, though a brave or cruel chief sets out sooner.
   */
  private musterMonths(civ: Civ, port?: Village): number {
    const w = CONFIG.war;
    const capital = port ?? this.sim.village(civ.capitalId);
    if (!capital) return 0;
    let far = 0;
    for (const v of this.sim.villagesOf(civ.id)) if (v.population >= w.minVillageToRaise && this.navy.landOf(v) === this.navy.landOf(capital)) far = Math.max(far, Math.hypot(v.x - capital.x, v.y - capital.y));
    const perMonth = w.moveTilesPerSubstep * w.marchPace * w.substepsPerTick;
    let months = Math.ceil((far * 1.3) / perMonth);
    // A fleet takes time to build as well.
    if (port) months = Math.max(months, CONFIG.navy.buildMonths);
    const chief = this.sim.characters.get(civ.chiefId);
    if (chief && (chief.trait === 'brave' || chief.trait === 'cruel')) months = Math.ceil(months / 2);
    return Math.min(w.musterMaxMonths, months);
  }

  /** Is this town near enough to one of the nation's own (on the same land) for supply wagons to reach an army there? */
  suppliable(civId: number, target: Village): boolean {
    const max = CONFIG.war.supply.plan.maxReachTiles;
    const land = this.navy.landOf(target);
    // Its own towns, or a frontier fort stocked with grain.
    return this.sim.villagesOf(civId).some((v) => this.navy.landOf(v) === land && Math.hypot(v.x - target.x, v.y - target.y) <= max) || this.sim.strongholds.supplies(civId, target);
  }

  /** The best prize by the spies' reports; without any, the enemy village closest to the attacker's own villages. */
  private pickTarget(attacker: Civ, defender: Civ): Village | null {
    const plan = this.sim.spies.plan(attacker, defender);
    if (plan) return plan.target;
    let best: Village | null = null;
    let bestD = Infinity;
    const nv = this.navy;
    for (const ev of this.sim.villagesOf(defender.id)) {
      // An army can only march on a town its people know is there, and can get to.
      if (!this.sim.knowsOf(attacker.id, ev)) continue;
      const how = this.reach(attacker.id, ev);
      if (!how) continue;
      if (how === 'land' && !this.suppliable(attacker.id, ev)) continue;
      for (const mv of this.sim.villagesOf(attacker.id)) {
        // By land from its own towns on that land; by sea from its ports, and a sea crossing counts as farther.
        if (how === 'land' && nv.landOf(mv) !== nv.landOf(ev)) continue;
        if (how === 'sea' && !nv.sails(mv)) continue;
        const d = Math.hypot(ev.x - mv.x, ev.y - mv.y) * (how === 'sea' ? 1.5 : 1);
        if (d < bestD) {
          bestD = d;
          best = ev;
        }
      }
    }
    return best;
  }

  /** Take soldiers from a civilization's villages and send them out. */
  private raise(war: War, civId: number, share = CONFIG.war.soldierShare, cap = Infinity, skip?: Village): number {
    const sim = this.sim;
    const w = CONFIG.war;
    const target = sim.village(war.targetId);
    if (!target) return 0;
    // An old kingdom out to take back its rebels sends more men than for any other war.
    const foe = war.attackerId === civId ? war.defenderId : war.attackerId;
    if (share === CONFIG.war.soldierShare && sim.civ(foe)?.rebelOf === civId && sim.isRebel(foe)) share *= CONFIG.rebels.reclaimShare;
    // Only towns that can get their men to the fight: on the target's land, or for a war
    // across the sea, on the land of the port the fleet sails from.
    const plan = civId === war.attackerId ? this.navy.planOf(war.id) : undefined;
    const port = plan ? sim.village(plan.portId) : undefined;
    const land = this.navy.landOf(port ?? target);
    let raised = 0;
    for (const v of sim.villagesOf(civId)) {
      if (v === skip) continue;
      if (v.population < w.minVillageToRaise) continue;
      if (this.navy.landOf(v) !== land) continue;
      // Men already out in this war count in full; those away in another war count for half (a town can send
      // men to two wars, but not its whole share to each).
      let already = 0;
      for (const s of this.soldiers) if (s.homeId === v.id) already += s.warId === war.id ? 1 : 0.5;
      already = Math.floor(already);
      // A disloyal village sends fewer men, or none; and every man taken costs the crown some loyalty.
      let want = Math.floor(v.population * share * sim.loyalty.compliance(v)) - already;
      if (want > 0) sim.loyalty.conscripted(v, want);
      // A lord who resents the crown may refuse the call outright.
      else if (sim.lords.willing(v) <= 0 && v.civId === civId && sim.civ(civId)?.capitalId !== v.id) sim.lords.refused(war.id, v);
      const before = raised;
      const levy = new Map<TroopClass, number>();
      let levied = 0;
      for (const s of this.soldiers) if (s.homeId === v.id && !s.leader) {
        levy.set(s.kind, (levy.get(s.kind) ?? 0) + 1);
        levied++;
      }
      want = Math.min(want, cap - raised);
      while (want-- > 0) {
        if (this.soldiersOf(civId).length >= w.maxSoldiersPerCiv) return raised;
        if (this.soldiers.length >= w.maxSoldiersInWorld) return raised;
        // Only those there are arms for.
        const kind = this.armable(v, civId, levy, levied);
        if (!kind) break;
        // The crown pays every man it calls up: no coin in the treasury (or the town's purse), no army.
        // Nor does it call up more than it can pay for some months to come.
        const civNow = sim.civ(civId);
        if (civNow && civNow.treasury < (this.soldiersOf(civId).length + 1) * w.payPerSoldierMonth * w.payReserveMonths) break;
        const bounty = CONFIG.war.conscriptCoins[kind] ?? 0;
        if (!this.payCoins(v, civId, bounty, false)) break;
        raised++;
        v.population--;
        const jx = (sim.rng.next() - 0.5) * 2.5;
        const jy = (sim.rng.next() - 0.5) * 2.5;
        const x = v.x + 0.5 + jx;
        const y = v.y + 0.5 + jy;
        const sx = walkable(sim.world, Math.floor(x), Math.floor(y)) ? x : v.x + 0.5;
        const sy = walkable(sim.world, Math.floor(x), Math.floor(y)) ? y : v.y + 0.5;
        const s = this.spawn(war, civId, v, sx, sy, null, null);
        this.arm(s, v, civId, kind);
        this.provision(s, v, war);
        this.enlistVeteran(s, v);
        this.stillHurt(s, v);
        levy.set(s.kind, (levy.get(s.kind) ?? 0) + 1);
        levied++;
      }
      // A town that sends a good body of men sends its hero (or its governor) to lead them, if they think well of the king.
      if (raised - before >= CONFIG.lords.heroJoinsLevy) this.lordLeads(war, civId, v);
    }
    return raised;
  }

  /** A town's hero or governor rides out at the head of its men, to join the king's host. */
  private lordLeads(war: War, civId: number, v: Village): void {
    const sim = this.sim;
    const civ = sim.civ(civId);
    if (!civ || civ.capitalId === v.id) return;
    const lead = sim.lords.leaderFor(v);
    if (!lead || sim.lords.tie(lead.who.id, civ.chiefId) < CONFIG.lords.heroJoinsTie) return;
    this.spawn(war, civId, v, v.x + 0.5, v.y + 0.5, 'hero', lead.who.id);
    sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${lead.who.name} ${lead.who.family}, ${lead.role === 'hero' ? 'hero' : sim.lords.title(v)} of ${v.name}, rode out at the head of the town's men to join ${sim.char(civ.chiefId).name}'s host.` });
  }

  /**
   * A rich nation at war buys swords: sellswords come armed in the best its smiths could hope for and
   * seasoned in other men's wars, for a heavy price up front and double wages. Coin wins wars.
   */
  private hireMercenaries(war: War, civId: number): number {
    const sim = this.sim;
    const M = CONFIG.war.mercenaries;
    const civ = sim.civ(civId);
    const target = sim.village(war.targetId);
    if (!civ || !target || civ.treasury < M.minTreasury) return 0;
    // They gather where the nation's own men do: on the target's land (or the land of the fleet's port).
    const plan = civId === war.attackerId ? this.navy.planOf(war.id) : undefined;
    const port = plan ? sim.village(plan.portId) : undefined;
    const land = this.navy.landOf(port ?? target);
    const towns = sim.villagesOf(civId).filter((v) => this.navy.landOf(v) === land);
    if (towns.length === 0) return 0;
    const at = towns.find((v) => v.id === civ.capitalId) ?? towns.sort((a, b) => b.population - a.population)[0];
    const kinds: TroopClass[] = (['crossbow', 'sword', 'horse', 'archer', 'spear'] as TroopClass[]).filter((k) => {
      const t = troop(k).tech;
      return !t || sim.tech.knows(civId, t as never);
    });
    const tier = this.metalAge(civId);
    let n = Math.min(M.maxPerYear, Math.floor((civ.treasury - M.keepTreasury) / M.hireCoins));
    let hired = 0;
    while (n-- > 0) {
      if (this.soldiersOf(civId).length >= CONFIG.war.maxSoldiersPerCiv || this.soldiers.length >= CONFIG.war.maxSoldiersInWorld) break;
      civ.treasury -= M.hireCoins;
      const kind = kinds[hired % Math.min(3, kinds.length)];
      const x = at.x + 0.5 + (sim.rng.next() - 0.5) * 2;
      const y = at.y + 0.5 + (sim.rng.next() - 0.5) * 2;
      const ok = walkable(sim.world, Math.floor(x), Math.floor(y));
      const s = this.spawn(war, civId, at, ok ? x : at.x + 0.5, ok ? y : at.y + 0.5, null, null);
      s.kind = kind;
      s.mercenary = true;
      s.weapon = tier;
      s.armour = tier;
      s.xp = CONFIG.troops.xp.levels[M.level - 1] ?? 0;
      s.level = this.levelFor(s.xp);
      s.hp = troop(kind).hp + METAL_HP()[tier] + s.level * CONFIG.troops.xp.hpPerLevel;
      s.food = this.packMonths(war, civId);
      hired++;
    }
    if (hired > 0) sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${civ.name} emptied its treasury into the hands of ${hired} sellswords, who marched out of ${at.name} to fight for coin.` });
    return hired;
  }

  /** Kit a village keeps for its trained soldiers, by class: weapons put away in peace. */
  private kits = new Map<number, Record<TroopClass, number>>();

  kit(v: Village): Record<TroopClass, number> {
    let k = this.kits.get(v.id);
    if (!k) {
      k = { spear: 0, archer: 0, sword: 0, pike: 0, horse: 0, crossbow: 0, knight: 0, militia: 0 };
      this.kits.set(v.id, k);
    }
    return k;
  }

  /** Can the village pay for this kit? (Coins come from its purse, or the treasury at the capital.) */
  /**
   * What a kit costs in coins once any goods the town lacks are bought from
   * traders (only with a market in the town or its capital); null if some good
   * can't be had at all.
   */
  private price(v: Village, civId: number, cost: Record<string, number>): number | null {
    const civ = this.sim.civ(civId);
    const capital = civ ? this.sim.village(civ.capitalId) : undefined;
    const market = this.sim.buildings.has(v, 'market') || (!!capital && this.sim.buildings.has(capital, 'market'));
    let coins = 0;
    for (const [g, n] of Object.entries(cost)) {
      if (g === 'coins') {
        coins += n;
        continue;
      }
      const short = n - (v.store as Record<string, number>)[g];
      if (short <= 0) continue;
      const each = CONFIG.troops.buyPrice[g];
      if (!market || each === undefined) return null;
      coins += short * each;
    }
    return coins;
  }

  private canPay(v: Village, civId: number, cost: Record<string, number>): boolean {
    const civ = this.sim.civ(civId);
    const coins = this.price(v, civId, cost);
    if (coins === null) return false;
    const purse = v.coins + (civ && civ.capitalId === v.id ? civ.treasury : 0);
    return purse >= coins;
  }

  private pay(v: Village, civId: number, cost: Record<string, number>): void {
    const civ = this.sim.civ(civId);
    const coins = this.price(v, civId, cost) ?? 0;
    for (const [g, n] of Object.entries(cost)) {
      if (g !== 'coins') (v.store as Record<string, number>)[g] = Math.max(0, (v.store as Record<string, number>)[g] - n);
    }
    {
      const n = coins;
      const fromPurse = Math.min(v.coins, n);
      v.coins -= fromPurse;
      if (civ && n > fromPurse) civ.treasury = Math.max(0, civ.treasury - (n - fromPurse)); // (never below nothing through rounding)
    }
  }

  /** The share of its levy a nation wants of a class: a big, rich kingdom wants more knights. */
  private wantShare(k: TroopClass, civId: number): number {
    const t = CONFIG.troops;
    // A poor nation fights mostly with cheap spearmen and bowmen; a rich one, with metal in its smithies,
    // fields as many of its best troops as it can afford: swords, crossbows, horse and knights.
    const w = this.wealthOf(civId);
    const poor = t.wantPoor[k] ?? 0;
    const rich = t.wantRich[k] ?? 0;
    return poor + (rich - poor) * w;
  }

  private wealthCache = new Map<number, { tick: number; w: number }>();

  /** How rich a nation is for arming its levy, 0 (poor) to 1: coin per head in the treasury, and the metal it works. */
  wealthOf(civId: number): number {
    const c = this.wealthCache.get(civId);
    if (c && c.tick === this.sim.tick) return c.w;
    const civ = this.sim.civ(civId);
    const people = this.sim.villagesOf(civId).reduce((n, v) => n + v.population, 0);
    const R = CONFIG.troops.richness;
    const coin = civ ? Math.min(1, civ.treasury / Math.max(1, people) / R.coinsPerHead) : 0;
    const w = Math.min(1, coin * R.coinWeight + (this.metalAge(civId) / 3) * (1 - R.coinWeight));
    this.wealthCache.set(civId, { tick: this.sim.tick, w });
    return w;
  }

  /**
   * What a new soldier from this village can go to war as: the best class its levy still wants and the arms
   * made and put by can equip (in this town, or another of the nation's on the same land). Null when the
   * arms have run out: no one is sent to war empty-handed.
   */
  private armable(v: Village, civId: number, levy: Map<TroopClass, number>, levied: number): TroopClass | null {
    for (const k of ARM_ORDER) {
      const tc = troop(k);
      if (tc.tech && !this.sim.tech.knows(civId, tc.tech as never)) continue;
      if ((levy.get(k) ?? 0) >= Math.ceil((levied + 1) * this.wantShare(k, civId))) continue;
      if (this.canArm(v, civId, k)) return k;
    }
    return this.canArm(v, civId, 'spear') ? 'spear' : null;
  }

  /** Arms for a class: its own piece (spear, pike, bow, crossbow, a mount), and a metal blade for those that must have one. */
  private canArm(v: Village, civId: number, k: TroopClass): boolean {
    if (this.mustHaveBlade(k) && !this.armsHolder(v, civId, (o) => this.bestTier(this.stashOf(o).weapon) > 0)) return false;
    if (k === 'sword') return true;
    if (k === 'horse' || k === 'knight') return this.kit(v)[k] > 0 || this.canPay(v, civId, this.mountCost(v, k));
    return !!this.armsHolder(v, civId, (o) => this.kit(o)[k] > 0);
  }

  private mustHaveBlade(k: TroopClass): boolean {
    return CONFIG.troops.needsWeapon.includes(k) || k === 'knight';
  }

  /** A horse (and for a knight, the coin for his harness): animals are bought or taken from the herds, not made. */
  private mountCost(v: Village, k: TroopClass): Record<string, number> {
    const cut = this.kitCut(v);
    return Object.fromEntries(Object.entries(troop(k).kit).map(([g, n]) => [g, g === 'coins' ? (n as number) * (1 - cut) : n]));
  }

  /** The town holding arms that pass the test: this one first, then the nation's others on the same land, nearest first. */
  private armsHolder(v: Village, civId: number, test: (o: Village) => boolean): Village | null {
    if (test(v)) return v;
    const nv = this.navy;
    const land = nv.landOf(v);
    let best: Village | null = null;
    let bestD = Infinity;
    for (const o of this.sim.villagesOf(civId)) {
      if (o === v || nv.landOf(o) !== land || !test(o)) continue;
      const d = Math.hypot(o.x - v.x, o.y - v.y);
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    }
    return best;
  }

  private bestTier(pieces: number[]): number {
    for (let t = 3; t >= 1; t--) if (pieces[t] > 0) return t;
    return 0;
  }

  /** Give a new soldier the arms of their class, from the stores. */
  private arm(s: Soldier, v: Village, civId: number, kind: TroopClass): void {
    const t = CONFIG.troops;
    if (kind === 'horse' || kind === 'knight') {
      const kit = this.kit(v);
      if (kit[kind] > 0) kit[kind]--;
      else this.pay(v, civId, this.mountCost(v, kind));
    } else if (kind !== 'sword') {
      const from = this.armsHolder(v, civId, (o) => this.kit(o)[kind] > 0);
      if (from) this.kit(from)[kind]--;
    }
    s.kind = kind;
    // Their blade and armour: the best metal made and put by, steel, then iron, then bronze.
    s.weapon = this.takeMetal(v, civId, 'weapon', kind);
    s.armour = this.takeMetal(v, civId, 'armour', kind);
    s.hp = troop(kind).hp + METAL_HP()[s.armour];
    // What the town's own buildings give the men it raises.
    const B = this.sim.buildings;
    const E = CONFIG.works;
    s.hp += E.barracksHp * B.gain(v, 'barracks') + E.armourerHp * B.gain(v, 'armourer');
    if (kind === 'horse' || kind === 'knight') s.hp += E.stableHp * B.gain(v, 'stable');
    s.edge = E.weaponsmithDamage * B.gain(v, 'weaponsmith');
    const shoots = kind === 'archer' || kind === 'crossbow';
    s.drill = (shoots ? E.fletcherHit * B.gain(v, 'fletcher') + E.rangeHit * B.gain(v, 'range') : 0) + E.yardHit * B.gain(v, 'yard');
    s.xp = (s.xp ?? 0) + E.barracksXp * B.gain(v, 'barracks') + E.yardXp * B.gain(v, 'yard') + (kind === 'knight' ? E.tourneyXp * B.gain(v, 'tourney') : 0);
    // Light troops get a leather jerkin if one has been made.
    if (kind === 'spear' || kind === 'archer') {
      const from = this.armsHolder(v, civId, (o) => this.stashOf(o).jerkins > 0);
      if (from) {
        this.stashOf(from).jerkins--;
        s.jerkin = true;
        s.hp += t.leatherArmourHp;
      }
    }
  }

  /** Less metal and coin for each piece with a smithy and an armoury. */
  private kitCut(v: Village): number {
    return Math.min(0.6, CONFIG.works.smithyKit * this.sim.buildings.gain(v, 'smithy') + CONFIG.works.armouryKit * this.sim.buildings.gain(v, 'armoury'));
  }

  /** Blades and armour made or put away after a war, by metal (index 1 bronze, 2 iron, 3 steel), and leather jerkins. */
  private stash = new Map<number, { weapon: number[]; armour: number[]; jerkins: number }>();

  stashOf(v: Village): { weapon: number[]; armour: number[]; jerkins: number } {
    let st = this.stash.get(v.id);
    if (!st) this.stash.set(v.id, (st = { weapon: [0, 0, 0, 0], armour: [0, 0, 0, 0], jerkins: 0 }));
    return st;
  }

  /**
   * The best blade or armour piece a soldier of this class gets from the stores (0 for none). Those who
   * must have metal, and swordsmen, pikemen and riders for armour, take the best there is; spearmen and
   * the like get metal only while the stores hold plenty to spare.
   */
  private takeMetal(v: Village, civId: number, what: 'weapon' | 'armour', kind: TroopClass): number {
    const t = CONFIG.troops;
    const units = (what === 'weapon' ? t.weaponMetal : t.armourMetal)[kind] ?? 0;
    if (units <= 0) return 0;
    const first = what === 'weapon' ? this.mustHaveBlade(kind) : ['sword', 'pike', 'horse', 'knight'].includes(kind);
    const from = this.armsHolder(v, civId, (o) => {
      const p = this.stashOf(o)[what];
      return first ? this.bestTier(p) > 0 : p[1] + p[2] + p[3] > t.spareMetal;
    });
    if (!from) return 0;
    const p = this.stashOf(from)[what];
    const tier = this.bestTier(p);
    p[tier]--;
    return tier;
  }

  /** How many arms of each kind a town's workshops turn out a month: more with each level, and every town's add up. */
  armsRate(v: Village): { spear: number; pike: number; bow: number; crossbow: number; blade: number; armour: number; jerkin: number } {
    const A = CONFIG.arms;
    const g = (id: Parameters<Sim['buildings']['gain']>[1]) => this.sim.buildings.gain(v, id);
    return {
      spear: A.homeSpears + (v.population / 100) * A.homeSpearsPer100 + A.smithySpears * g('smithy'),
      pike: A.smithyPikes * g('smithy') + A.weaponsmithPikes * g('weaponsmith'),
      bow: A.fletcherBows * g('fletcher'),
      crossbow: A.fletcherCrossbows * g('fletcher'),
      blade: A.smithyBlades * g('smithy') + A.weaponsmithBlades * g('weaponsmith'),
      armour: A.smithyArmour * g('smithy') + A.armourerArmour * g('armourer'),
      jerkin: A.homeJerkins + A.tanneryJerkins * g('tannery'),
    };
  }

  /** Work done toward the next piece of each kind, by village. */
  private armsWork = new Map<number, Record<string, number>>();

  /**
   * Once a month: each town's workshops make arms, a piece at a time, from wood, metal and leather in the
   * stores, until the town holds enough for its levy. Nothing is made in an instant: a sword takes the
   * weaponsmith its days at the anvil.
   */
  private makeArms(): void {
    const sim = this.sim;
    const A = CONFIG.arms;
    for (const v of sim.villages) {
      if (v.population < A.minPeople) continue;
      const civId = v.civId;
      // The smiths make for the levy the nation wants: mostly spears when poor, the best arms when rich.
      const want: Record<string, number> = {};
      for (const k of TROOP_CLASSES) want[k] = this.wantShare(k, civId);
      const knows = (t: string) => sim.tech.knows(civId, t as never);
      const levy = Math.ceil(v.population * CONFIG.war.soldierShare * A.stockShare);
      const rate = this.armsRate(v);
      const kit = this.kit(v);
      const st = this.stashOf(v);
      let work = this.armsWork.get(v.id);
      if (!work) this.armsWork.set(v.id, (work = {}));
      const cut = this.kitCut(v);
      const metalTier = (need: number): number => {
        const top = knows('steel') ? 3 : knows('iron') ? 2 : knows('bronze') ? 1 : 0;
        for (let t = top; t >= 1; t--) if (v.store[METALS[t] as 'copper' | 'iron' | 'steel'] >= need) return t;
        return 0;
      };
      const make = (item: keyof typeof rate, have: () => number, target: number, cost: () => boolean): void => {
        const r = rate[item];
        if (r <= 0 || have() >= target) return;
        const w = (work![item] ?? 0) + r;
        let left = w;
        // Every piece costs the smiths' and fletchers' wages and their charcoal, in coin: no coin, no arms.
        const coins = (A.coins[item] ?? 0) * (1 - cut * 0.5);
        const paid = () => this.payCoins(v, civId, coins, true);
        while (left >= 1 && have() < target && this.canPayCoins(v, civId, coins, true) && cost() && paid()) left--;
        // No piece half-made is carried over past a month's work.
        work![item] = Math.min(left, 1);
      };
      const wood = (n: number) => () => {
        if (v.store.wood < n) return false;
        v.store.wood -= n;
        return true;
      };
      make('spear', () => kit.spear, levy, () => wood(A.cost.spear)() && ++kit.spear > 0);
      if (knows('bronze')) {
        make('pike', () => kit.pike, Math.ceil(levy * (want.pike ?? 0)), () => {
          const t = metalTier(A.cost.pikeMetal * (1 - cut));
          if (!t || v.store.wood < A.cost.pike) return false;
          v.store.wood -= A.cost.pike;
          v.store[METALS[t] as 'copper' | 'iron' | 'steel'] -= A.cost.pikeMetal * (1 - cut);
          kit.pike++;
          return true;
        });
        const metal = (what: 'weapon' | 'armour') => () => {
          const n = A.cost.metal * (1 - cut);
          const t = metalTier(n);
          if (!t) return false;
          v.store[METALS[t] as 'copper' | 'iron' | 'steel'] -= n;
          st[what][t]++;
          return true;
        };
        const pieces = (p: number[]) => p[1] + p[2] + p[3];
        make('blade', () => pieces(st.weapon), Math.ceil(levy * ((want.sword ?? 0) + (want.crossbow ?? 0) + (want.knight ?? 0) + A.spareShare)), metal('weapon'));
        make('armour', () => pieces(st.armour), Math.ceil(levy * ((want.sword ?? 0) + (want.pike ?? 0) + (want.horse ?? 0) + (want.knight ?? 0) + A.spareShare)), metal('armour'));
      }
      if (knows('archery')) make('bow', () => kit.archer, Math.ceil(levy * ((want.archer ?? 0) + A.spareShare)), () => wood(A.cost.bow)() && ++kit.archer > 0);
      if (knows('crossbows')) make('crossbow', () => kit.crossbow, Math.ceil(levy * (want.crossbow ?? 0)), () => wood(A.cost.crossbow)() && ++kit.crossbow > 0);
      make('jerkin', () => st.jerkins, Math.ceil(levy * A.jerkinShare), () => {
        if (v.store.leather < A.cost.jerkin) return false;
        v.store.leather -= A.cost.jerkin;
        st.jerkins++;
        return true;
      });
    }
  }

  /** Coins a town (and the crown behind it) can find: the town's purse and the nation's treasury. */
  canPayCoins(v: Village, civId: number, n: number, _townFirst = false): boolean {
    if (n <= 0) return true;
    const civ = this.sim.civ(civId);
    return v.coins + (civ ? civ.treasury : 0) >= n;
  }

  /** Pay coins: from the town's purse first (or the treasury first, for the crown's own costs). */
  payCoins(v: Village, civId: number, n: number, townFirst: boolean): boolean {
    if (n <= 0) return true;
    const civ = this.sim.civ(civId);
    if (!this.canPayCoins(v, civId, n)) return false;
    const first = townFirst ? Math.min(v.coins, n) : 0;
    v.coins -= first;
    let left = n - first;
    if (civ) {
      const t = Math.min(civ.treasury, left);
      civ.treasury -= t;
      left -= t;
    }
    v.coins = Math.max(0, v.coins - left);
    return true;
  }

  /** A soldier home from the war puts their arms away for next time. */
  private stowKit(s: Soldier, home: Village): void {
    if (s.leader || s.kind === 'militia') return;
    if (s.kind !== 'sword') this.kit(home)[s.kind]++;
    if (s.weapon) this.stashOf(home).weapon[s.weapon]++;
    if (s.armour) this.stashOf(home).armour[s.armour]++;
    if (s.jerkin) this.stashOf(home).jerkins++;
  }

  private spawn(war: War, civId: number, home: Village, x: number, y: number, leader: 'chief' | 'hero' | null, charId: number | null): Soldier {
    const l = CONFIG.leaders;
    const s: Soldier = {
      id: this.nextId++,
      civId,
      homeId: home.id,
      warId: war.id,
      x,
      y,
      prevX: x,
      prevY: y,
      hp: (leader === 'chief' ? l.chiefHp : leader === 'hero' ? l.heroHp : CONFIG.war.soldierHp) + this.armourBonus(civId) + (leader ? l.armourHp[this.metalAge(civId)] : 0),
      state: civId === war.attackerId ? 'march' : 'guard',
      foeId: null,
      goalId: war.targetId,
      lastStrike: -99,
      lastHit: -99,
      kills: 0,
      leader,
      charId,
      routed: false,
      stunUntil: -99,
      kind: 'spear',
    };
    if (charId !== null) this.giveCommand(charId);
    this.soldiers.push(s);
    return s;
  }

  /** When a war starts, the chief may lead the army, and the people's heroes join. */
  private callLeaders(war: War, civ: Civ): void {
    const sim = this.sim;
    const l = CONFIG.leaders;
    const capital = sim.village(civ.capitalId);
    if (!capital) return;
    const chief = sim.char(civ.chiefId);
    const inField = (id: number) => this.soldiers.some((s) => s.charId === id);
    if (chief.alive && chief.age >= CONFIG.chiefs.adultAge && chief.age <= l.chiefMaxAge && !inField(chief.id) && sim.rng.chance(l.chiefJoinChance[chief.trait])) {
      this.spawn(war, civ.id, capital, capital.x + 0.5, capital.y + 0.5, 'chief', chief.id);
      sim.emit({ kind: 'chiefRidesOut', tick: sim.tick, civName: civ.name, chief: snap(chief) });
      this.guardRoyal(war, civ, capital, chief.id);
    }
    for (const id of civ.heroIds) {
      const h = sim.char(id);
      if (!h.alive || h.captive || h.age > l.heroMaxAge || inField(id)) continue;
      this.spawn(war, civ.id, capital, capital.x + 0.5, capital.y + 0.5, 'hero', id);
      // A prince or princess who rides to war takes guards along too.
      if (civ.heirIds.includes(id) || civ.consortId === id) this.guardRoyal(war, civ, capital, id);
    }
  }

  /** The royal guard rides out at a royal's side: picked men, the best armed and drilled in the land. */
  private guardRoyal(war: War, civ: Civ, capital: Village, charId: number): void {
    const R = CONFIG.royals;
    const n = this.sim.royals.take(civ, R.guardsPerRoyal);
    const tier = this.metalAge(civ.id);
    const mounted = this.sim.tech.knows(civ.id, 'chivalry');
    for (let k = 0; k < n; k++) {
      const s = this.spawn(war, civ.id, capital, capital.x + 0.5 + (k % 2 ? 0.4 : -0.4), capital.y + 0.5 + (k < 2 ? 0.4 : -0.4), null, null);
      s.kind = mounted ? 'knight' : 'sword';
      s.guardOf = charId;
      s.weapon = tier;
      s.armour = tier;
      s.hp = R.guardHp + METAL_HP()[tier];
      s.xp = R.guardXp;
      s.food = CONFIG.war.supply.maxMonths;
    }
  }

  /** Heroes grow old, and die in time. */
  private yearlyHeroes(): void {
    const sim = this.sim;
    for (const civ of sim.civs) {
      for (const id of [...civ.heroIds]) {
        const h = sim.char(id);
        if (!civ.alive) h.alive = false;
        if (!h.alive) {
          civ.heroIds = civ.heroIds.filter((x) => x !== id);
          continue;
        }
        h.age++;
        if (this.soldiers.some((s) => s.charId === id)) continue; // not while at war
        if (sim.rng.chance(sim.deathChance(h.age, h))) {
          h.alive = false;
          civ.heroIds = civ.heroIds.filter((x) => x !== id);
          sim.emit({ kind: 'heroDied', tick: sim.tick, civName: civ.name, hero: snap(h), kills: h.kills ?? 0 });
        }
      }
    }
  }

  /** How much higher one soldier stands than another, in tiles of height. */
  private rise(s: Soldier, foe: Soldier): number {
    return elevationAt(this.sim.world, s.x, s.y) - elevationAt(this.sim.world, foe.x, foe.y);
  }

  /** Blows struck downhill land harder, uphill weaker: the steeper, the more so. */
  private slope(s: Soldier, foe: Soldier): number {
    const h = CONFIG.war.hills;
    return 1 + Math.max(-h.maxDamage, Math.min(h.maxDamage, this.rise(s, foe) * h.damagePerTile));
  }

  /** And are easier to land from above. */
  private slopeHit(s: Soldier, foe: Soldier): number {
    const h = CONFIG.war.hills;
    return Math.max(-h.maxHit, Math.min(h.maxHit, this.rise(s, foe) * h.hitPerTile));
  }

  /** How likely this soldier is to land a blow right now. */
  private hitChance(s: Soldier, foe: Soldier): number {
    const sim = this.sim;
    const l = CONFIG.leaders;
    let p = CONFIG.war.hitChance + sim.heroEffects(s.civId).soldierHit + this.rankHit(s) + this.slopeHit(s, foe) + (s.drill ?? 0);
    if (s.charId !== null) p += l.battle[sim.char(s.charId).trait].hit + this.generalRank(s.charId) * l.hitPerRank;
    // The best leader nearby lifts the soldiers around them.
    let aura = 0;
    for (const ld of this.leadersNow) {
      if (ld.civId !== s.civId || ld === s || ld.hp <= 0) continue;
      // A seasoned general's word carries further, and steadies men more.
      const rank = this.generalRank(ld.charId);
      const range = (ld.leader === 'chief' ? l.chiefAuraTiles : l.heroAuraTiles) + rank * l.auraTilesPerRank;
      if (Math.abs(ld.x - s.x) > range || Math.abs(ld.y - s.y) > range || Math.hypot(ld.x - s.x, ld.y - s.y) > range) continue;
      const base = ld.leader === 'chief' ? l.chiefAuraHit : l.heroAuraHit;
      aura = Math.max(aura, base + l.battle[sim.char(ld.charId!).trait].aura + rank * l.auraHitPerRank);
    }
    p += aura + (this.commandOf(s).fx.hit ?? 0) + CONFIG.animals.porkHit * this.porkShare(s.civId);
    if ((this.moraleUntil.get(s.civId) ?? -1) > sim.tick) p -= l.moraleHitPenalty;
    // A wise leader near the target helps them dodge.
    for (const ld of this.leadersNow) {
      if (ld.civId !== foe.civId || ld.hp <= 0) continue;
      const g = l.battle[sim.char(ld.charId!).trait].guard;
      if (g > 0 && Math.hypot(ld.x - foe.x, ld.y - foe.y) <= (ld.leader === 'chief' ? l.chiefAuraTiles : l.heroAuraTiles)) {
        p *= 1 - g;
        break;
      }
    }
    // Behind the stakes of the besiegers' camp, blows and arrows find their mark less often.
    const war = this.wars.find((x) => x.id === foe.warId);
    if (war?.camp && war.camp.built >= 1 && foe.civId === war.attackerId && Math.hypot(war.camp.x - foe.x, war.camp.y - foe.y) <= this.campRadius(war)) p *= 1 - CONFIG.war.camp.cover;
    return Math.max(0.05, Math.min(0.95, p));
  }

  /** Kind leaders tend the wounded near them. */
  private heal(): void {
    const l = CONFIG.leaders;
    for (const ld of this.soldiers) {
      if (!ld.leader || ld.charId === null) continue;
      const amt = l.battle[this.sim.char(ld.charId).trait].heal;
      if (amt <= 0) continue;
      const range = ld.leader === 'chief' ? l.chiefAuraTiles : l.heroAuraTiles;
      for (const s of this.soldiers) {
        if (s.civId !== ld.civId || s.leader || s.hp <= 0 || s.hp >= CONFIG.war.soldierHp) continue;
        if (Math.hypot(s.x - ld.x, s.y - ld.y) <= range) s.hp = Math.min(CONFIG.war.soldierHp, s.hp + amt);
      }
    }
  }

  // ---------------------------------------------------------------- every month

  /** For each war: where the defenders go out to meet the invaders on the road, if they dare. */
  private intercepts = new Map<number, { x: number; y: number }>();

  private planIntercepts(): void {
    const t = CONFIG.troops;
    this.intercepts.clear();
    for (const war of this.wars) {
      if (war.over || this.sim.tick < war.marchTick) continue;
      const target = this.sim.village(war.targetId);
      if (!target) continue;
      let n = 0, sx = 0, sy = 0, def = 0;
      for (const s of this.soldiers) {
        if (s.warId !== war.id || s.hp <= 0) continue;
        if (s.civId === war.attackerId && s.state === 'march') {
          n++;
          sx += s.x;
          sy += s.y;
        } else if (s.civId === war.defenderId) def++;
      }
      if (n === 0) continue;
      const x = sx / n;
      const y = sy / n;
      const d = Math.hypot(x - target.x - 0.5, y - target.y - 0.5);
      // A frontier fort's lookouts see the army coming far off: the levy is called out at once, and goes to meet it.
      const spotted = this.sim.strongholds.sees(war.defenderId, x, y);
      if (spotted && !war.spotted) {
        war.spotted = true;
        this.raise(war, war.defenderId);
        this.sim.emit({ kind: 'strongholdSpotted', tick: this.sim.tick, civName: this.sim.civ(war.defenderId)?.name ?? '?', enemy: this.sim.civ(war.attackerId)?.name ?? '?', soldiers: n });
      }
      if ((d > t.interceptTiles && !spotted) || d < 5 || def < n * t.interceptRatio) continue;
      this.intercepts.set(war.id, { x, y });
    }
  }

  /** Soldiers in the field are paid from the treasury; when it is empty, they start to go home. */
  private payArmies(): void {
    const sim = this.sim;
    const w = CONFIG.war;
    const byCiv = new Map<number, Soldier[]>();
    for (const s of this.soldiers) {
      if (s.leader || s.hp <= 0 || s.state === 'return' || s.kind === 'militia') continue;
      let l = byCiv.get(s.civId);
      if (!l) byCiv.set(s.civId, (l = []));
      l.push(s);
    }
    for (const [civId, list] of byCiv) {
      const civ = sim.civ(civId);
      if (!civ) continue;
      const due = list.reduce((n, s) => n + (s.mercenary ? CONFIG.war.mercenaries.payFactor : 1), 0) * w.payPerSoldierMonth;
      const capital = sim.village(civ.capitalId);
      const fromTreasury = Math.min(civ.treasury, due);
      civ.treasury -= fromTreasury;
      const fromPurse = capital ? Math.min(capital.coins, due - fromTreasury) : 0;
      if (capital) capital.coins -= fromPurse;
      const short = due - fromTreasury - fromPurse;
      if (short <= 0.001) continue;
      // Unpaid: some lay down their arms and walk home.
      const leave = Math.ceil(list.length * w.desertSharePerMonth * (short / due));
      for (let i = 0; i < leave; i++) {
        const s = list[sim.rng.int(0, list.length - 1)];
        // Under an iron hand (or a craven one) fewer (or more) walk off.
        if (sim.rng.chance(Math.min(1, this.nerve(s)))) s.routed = true;
      }
      if (!this.unpaidTold.has(civId) || sim.tick - this.unpaidTold.get(civId)! > 36) {
        this.unpaidTold.set(civId, sim.tick);
        sim.emit({ kind: 'armyUnpaid', tick: sim.tick, civName: civ.name });
      }
    }
  }

  private unpaidTold = new Map<number, number>();

  // ---------------------------------------------------------------- food on campaign

  /**
   * Months of food an army packs for a campaign: the march there, a siege as long as the town will likely
   * hold out (its people, as far as the attackers know them, and its walls), and the road home until a town
   * of its own can feed it.
   */
  campaignMonths(war: War, attacker: Civ, target: Village, port?: Village): number {
    const sim = this.sim;
    const P = CONFIG.war.supply.plan;
    const w = CONFIG.war;
    const perMonth = w.moveTilesPerSubstep * w.marchPace * w.substepsPerTick;
    let near = Infinity;
    if (port) near = Math.hypot(port.x - target.x, port.y - target.y) * 1.5;
    else for (const v of sim.villagesOf(attacker.id)) if (this.navy.landOf(v) === this.navy.landOf(target)) near = Math.min(near, Math.hypot(v.x - target.x, v.y - target.y));
    if (!Number.isFinite(near)) near = 30;
    const march = (near * P.pathFactor) / perMonth;
    const back = Math.max(0, near - w.supply.homeTiles) * P.pathFactor / perMonth;
    // Sieges run long: a prudent commander packs for one well past what they expect.
    const siege = this.siegeMonths(war, attacker.id, target) * (1 + P.siegeReserve);
    return Math.round(Math.max(P.minMonths, Math.min(P.carryMonths, march + siege + back + P.marginMonths)));
  }

  /** How long the attackers expect the town to hold out: its people (as far as they know them) and its walls. */
  private siegeMonths(war: War, attackerId: number, target: Village): number {
    const sim = this.sim;
    const P = CONFIG.war.supply.plan;
    const people = sim.spies.townIntel(attackerId, target)?.pop ?? target.population;
    const siege = Math.min(P.siegeMax, P.siegeBase + people / P.peoplePerMonth + (sim.forts.fortOf(target)?.level ?? 0) * P.wallMonths + (sim.forts.hasKeep(target) ? P.keepMonths : 0));
    return war.raid ? siege * P.raidSiege : siege;
  }

  /**
   * A host on the march that has eaten through more than it planned turns aside: a party strips the nearest
   * open enemy village near its road of its food, burning and killing as it goes, and the food feeds them all.
   */
  private foodRaids(): void {
    const sim = this.sim;
    const R = CONFIG.war.supply.foodRaid;
    const P = CONFIG.war.supply.plan;
    const w = CONFIG.war;
    const perMonth = w.moveTilesPerSubstep * w.marchPace * w.substepsPerTick;
    for (const war of this.wars) {
      if (war.over || sim.tick < war.marchTick || (war.foodRaidReady ?? 0) > sim.tick) continue;
      if (!war.columns) {
        if (!this.navy.planOf(war.id)) continue; // (the second armies are formed first)
        war.columns = [];
      }
      if (war.columns.some((c) => c.supply && !c.done)) continue;
      const target = sim.village(war.targetId);
      if (!target) continue;
      const host = this.soldiers.filter((s) => s.warId === war.id && s.civId === war.attackerId && s.hp > 0 && !s.leader && s.kind !== 'militia' && s.aboard === undefined && s.columnId === undefined && s.state === 'march' && !s.routed);
      if (host.length < R.minSoldiers * 2) continue;
      let cx = 0;
      let cy = 0;
      let food = 0;
      for (const s of host) {
        cx += s.x;
        cy += s.y;
        food += s.food ?? 0;
      }
      cx /= host.length;
      cy /= host.length;
      const left = (Math.hypot(target.x - cx, target.y - cy) * P.pathFactor) / perMonth + this.siegeMonths(war, war.attackerId, target);
      if (food / host.length >= left * R.belowShare) continue;
      let best: Village | null = null;
      let bd = R.tiles;
      for (const v of sim.villagesOf(war.defenderId)) {
        if (v.id === target.id || v.food < 5 || !sim.knowsOf(war.attackerId, v)) continue;
        if (sim.forts.fortOf(v)?.tiles.some((t) => !t.rising && t.hp > 0)) continue;
        if (this.navy.landOf(v) !== this.navy.landOf(target)) continue;
        const d = Math.hypot(v.x - cx, v.y - cy);
        if (d < bd) {
          bd = d;
          best = v;
        }
      }
      if (!best) continue;
      const col: Column = { id: war.columns.reduce((m, c) => Math.max(m, c.id), 0) + 1, leaderId: null, goalId: best.id, done: false, supply: true };
      war.columns.push(col);
      const n = Math.max(R.minSoldiers, Math.floor(host.length * R.share));
      // The nearest to the village go.
      host.sort((a, b) => Math.hypot(a.x - best!.x, a.y - best!.y) - Math.hypot(b.x - best!.x, b.y - best!.y));
      for (const s of host.slice(0, n)) s.columnId = col.id;
      war.foodRaidReady = sim.tick + R.everyMonths;
    }
  }

  /** How far out from a town the host gathers before going in: past its land, beyond bowshot of its walls. */
  private rallyRadius(v: Village): number {
    return v.claimRadius + CONFIG.war.rally.extraTiles;
  }

  /**
   * Each month: has the host gathered before the town? Once most of it is there (or the first arrivals have
   * waited long enough), it goes in together rather than in a long file to be picked off one by one.
   */
  private rally(): void {
    const sim = this.sim;
    const R = CONFIG.war.rally;
    for (const war of this.wars) {
      if (war.over || war.rallied || sim.tick < war.marchTick) continue;
      const target = sim.village(war.targetId);
      if (!target) continue;
      const r = this.rallyRadius(target) + 1.5;
      let host = 0;
      let near = 0;
      for (const s of this.soldiers) {
        if (s.warId !== war.id || s.civId !== war.attackerId || s.hp <= 0 || s.aboard !== undefined || s.columnId !== undefined || s.routed || s.state === 'return') continue;
        host++;
        if (Math.hypot(target.x + 0.5 - s.x, target.y + 0.5 - s.y) <= r) near++;
      }
      if (near === 0) continue;
      war.rallySince ??= sim.tick;
      // A reckless general won't wait for the host.
      const chief = this.soldiers.find((o) => o.warId === war.id && o.civId === war.attackerId && o.leader !== null && o.hp > 0);
      const reckless = chief ? this.commandOf(chief).fx.noRally === true : false;
      if (reckless || near >= host * R.share || sim.tick - war.rallySince >= R.maxMonths) {
        war.rallied = true;
        if (near >= R.tellFrom) sim.emit({ kind: 'roadNews', tick: sim.tick, text: `The host of ${sim.civ(war.attackerId)?.name ?? '?'}, ${near} strong, formed up before ${target.name} and went in together.` });
      }
    }
  }

  /** The months of food a soldier of this side packs for this war. Defenders fight at home: the usual pack. */
  private packMonths(war: War, civId: number): number {
    return civId === war.attackerId && war.supplyMonths ? war.supplyMonths : CONFIG.war.supply.startMonths;
  }

  /**
   * What a soldier tops up to in this war: what the rest of the campaign still needs (the march left, the
   * siege and the road home), no more than was packed at the start; the usual pack for defenders.
   */
  private carryCap(s: Soldier): number {
    const war = this.wars.find((x) => x.id === s.warId);
    if (!war || s.civId !== war.attackerId || !war.supplyMonths) return CONFIG.war.supply.maxMonths;
    return Math.max(CONFIG.war.supply.maxMonths, Math.min(war.supplyMonths, war.needNow ?? war.supplyMonths));
  }

  /** Each month: what each attacking host still needs, from where it stands. */
  private updateNeeds(): void {
    const sim = this.sim;
    const P = CONFIG.war.supply.plan;
    const w = CONFIG.war;
    const perMonth = w.moveTilesPerSubstep * w.marchPace * w.substepsPerTick;
    for (const war of this.wars) {
      if (war.over || !war.supplyMonths) continue;
      const target = sim.village(war.targetId);
      if (!target) continue;
      let cx = 0;
      let cy = 0;
      let n = 0;
      for (const s of this.soldiers) if (s.warId === war.id && s.civId === war.attackerId && s.hp > 0 && s.aboard === undefined) {
        cx += s.x;
        cy += s.y;
        n++;
      }
      if (n === 0) continue;
      war.hostPeak = Math.max(war.hostPeak ?? 0, n);
      // Resting between towns: the wounded mend; levies awaited and come up, the host marches on early.
      if ((war.restUntil ?? 0) > sim.tick) {
        const R = CONFIG.war.campaign;
        const rest = war.restAt !== undefined ? sim.village(war.restAt) : undefined;
        for (const s of this.soldiers) {
          if (s.warId !== war.id || s.civId !== war.attackerId || s.hp <= 0 || !rest) continue;
          if (Math.hypot(rest.x - s.x, rest.y - s.y) < CONFIG.town.maxRadius + 3) s.hp = Math.min(s.topHp ?? s.hp, s.hp + R.healPerMonth);
        }
        if (war.restWaiting && n >= (war.hostPeak ?? n) * R.reinforceBelow && sim.tick - (war.reinforcedAt ?? 0) >= 2) war.restUntil = sim.tick + 1;
      }
      // A campaign that has gone on to a second town (or a long one) is sent fresh levies as it wears down.
      if ((war.taken ?? 0) > 0 || sim.tick - war.startTick > 12) this.reinforce(war);
      const d = Math.hypot(target.x - cx / n, target.y - cy / n);
      let home = Infinity;
      for (const v of sim.villagesOf(war.attackerId)) home = Math.min(home, Math.hypot(v.x - target.x, v.y - target.y));
      const back = Number.isFinite(home) ? Math.max(0, home - w.supply.homeTiles) : 0;
      war.needNow = Math.round(((d + back) * P.pathFactor) / perMonth + this.siegeMonths(war, war.attackerId, target) * (1 + P.siegeReserve) + P.marginMonths);
    }
  }

  /** A new soldier packs rations for the campaign from the village stores, leaving the town enough to eat. */
  private provision(s: Soldier, v: Village, war: War): void {
    const per = CONFIG.economy.foodEatenPerPerson / CONFIG.time.ticksPerYear;
    // Attackers leave their town some months of food; defenders fight for their own stores, and take what they need.
    const reserve = s.civId === war.attackerId ? CONFIG.war.supply.plan.homeReserveMonths : 0;
    const spare = Math.max(0, v.food - v.population * per * reserve);
    const months = Math.max(0, Math.min(this.packMonths(war, s.civId), spare / per));
    v.food -= months * per;
    s.food = months;
  }

  private hungryTold = new Map<number, number>();
  private pillageTold = new Set<string>();

  /**
   * Armies eat. A soldier carries a few months of rations. Near a town of
   * their own (or the beach camp of a war across the sea) they draw more; in
   * the field they forage from the land, which feeds only so many, or pillage
   * the enemy's stores. Camped (besieging or holding ground), they eat less.
   * With nothing left they weaken, and some slip away home.
   */
  private feedArmies(): void {
    const sim = this.sim;
    const sup = CONFIG.war.supply;
    const per = CONFIG.economy.foodEatenPerPerson / CONFIG.time.ticksPerYear;
    const W = sim.world.width;
    // How crowded each stretch of country is with hungry mouths, for foraging.
    const crowd = new Map<number, number>();
    const cell = (x: number, y: number) => Math.floor(y / sup.forageCellTiles) * 1000 + Math.floor(x / sup.forageCellTiles);
    for (const s of this.soldiers) if (s.hp > 0 && s.aboard === undefined) crowd.set(cell(s.x, s.y), (crowd.get(cell(s.x, s.y)) ?? 0) + 1);
    const ownByCiv = new Map<number, Village[]>();
    const owns = (civId: number) => {
      let l = ownByCiv.get(civId);
      if (!l) ownByCiv.set(civId, (l = sim.villagesOf(civId)));
      return l;
    };
    const hungryCivs = new Set<number>();
    const wanting = new Map<string, number>();
    for (const s of this.soldiers) {
      if (s.hp <= 0 || s.aboard !== undefined || s.leader || s.kind === 'militia') continue;
      // The town watch eats at home.
      if (s.patrol !== undefined && s.warId < 0) continue;
      if (s.food === undefined) s.food = sup.startMonths;
      const camped = s.state === 'siege' || s.state === 'guard';
      // Salt pork goes further than the same food eaten fresh at home.
      const pork = 1 - this.porkShare(s.civId) * (1 - 1 / CONFIG.animals.porkGoesFurther);
      s.food -= (camped ? sup.campEat : 1) * (1 + (this.commandOf(s).fx.food ?? 0)) * pork;
      const cap = this.carryCap(s);
      if (s.food >= cap * 0.75) continue;
      const need = cap - s.food;
      // A town of their own close by feeds them.
      let fed = false;
      for (const v of owns(s.civId)) {
        if (Math.abs(v.x - s.x) > sup.homeTiles || Math.abs(v.y - s.y) > sup.homeTiles) continue;
        if (Math.hypot(v.x - s.x, v.y - s.y) > sup.homeTiles) continue;
        // As much as the town can spare, keeping two months for its own people.
        const give = Math.min(need, Math.max(0, v.food - v.population * per * sup.plan.homeReserveMonths) / per);
        if (give < 1) continue;
        v.food -= give * per;
        s.food += give;
        fed = s.food >= cap * 0.75;
        if (fed) break;
      }
      if (fed) continue;
      // A frontier fort's store close by.
      const depot = s.state !== 'return' ? sim.strongholds.depotNear(s.civId, s.x, s.y, sup.homeTiles) : undefined;
      if (depot) {
        const give = Math.min(need, depot.food / per);
        depot.food -= give * per;
        s.food += give;
        if (s.food >= cap * 0.75) continue;
      }
      // Further off, the army sends word home: a town of their own sends a supply wagon out to it (see sendSupplies).
      if (s.state !== 'return' && !s.routed) {
        const k = `${s.warId}:${s.civId}`;
        wanting.set(k, (wanting.get(k) ?? 0) + need);
      }
      // The besiegers' camp, stocked by its foraging parties.
      const sw = this.wars.find((x) => x.id === s.warId);
      if (sw?.camp && (sw.campFood ?? 0) > 0 && s.civId === sw.attackerId && Math.hypot(sw.camp.x - s.x, sw.camp.y - s.y) <= CONFIG.war.camp.feedTiles) {
        const take = Math.min(sw.campFood!, need * per);
        sw.campFood! -= take;
        s.food += take / per;
        continue;
      }
      // The camp on the beach, for an army over the sea.
      const plan = this.navy.planOf(s.warId);
      if (plan && plan.depot > 0 && Math.hypot(plan.landX - s.x, plan.landY - s.y) <= sup.depotTiles) {
        const take = Math.min(plan.depot, need * per);
        plan.depot -= take;
        s.food += take / per;
        continue;
      }
      // Pillage an enemy town's stores nearby.
      const pw = this.wars.find((x) => x.id === s.warId && !x.over);
      const foe = pw ? (pw.attackerId === s.civId ? pw.defenderId : pw.attackerId) : null;
      if (foe !== null && s.state !== 'return') {
        let robbed = false;
        for (const v of owns(foe)) {
          if (Math.abs(v.x - s.x) > sup.pillageTiles || Math.abs(v.y - s.y) > sup.pillageTiles || v.food <= 0) continue;
          // Not through the walls: only the farms outside a walled town.
          const take = Math.min(v.food, need * per * (sim.forts.fortOf(v) ? 0.3 : 1));
          v.food -= take;
          s.food += take / per;
          robbed = true;
          const key = `${s.warId}:${v.id}`;
          if (!this.pillageTold.has(key)) {
            this.pillageTold.add(key);
            sim.emit({ kind: 'pillaged', tick: sim.tick, civName: sim.civ(s.civId)?.name ?? '?', villageName: v.name });
          }
          break;
        }
        if (robbed) continue;
      }
      // Forage from the land: fields and woods feed a few, a crowd strips it bare.
      const t = sim.world.tiles[Math.floor(s.y) * W + Math.floor(s.x)];
      const rich = t === Tile.Grassland ? 1 : t === Tile.Forest ? 0.7 : 0.25;
      const many = crowd.get(cell(s.x, s.y)) ?? 1;
      s.food += Math.min(1, sup.forage * rich * Math.min(1, sup.forageFeeds / many));
      if (s.food > 0) continue;
      // Starving.
      s.food = 0;
      s.hp -= sup.hungryHp;
      if (s.hp <= 0) s.hp = 0;
      if (!s.routed && sim.rng.chance(sup.hungryDesert * this.nerve(s))) s.routed = true;
      hungryCivs.add(s.civId);
    }
    this.sendSupplies(wanting);
    for (const civId of hungryCivs) {
      if ((this.hungryTold.get(civId) ?? -99) > sim.tick - 24) continue;
      this.hungryTold.set(civId, sim.tick);
      sim.emit({ kind: 'armyHungry', tick: sim.tick, civName: sim.civ(civId)?.name ?? '?' });
    }
  }

  // ---------------------------------------------------------------- the besiegers' camp

  /**
   * An army settling in for a siege pitches camp out of bowshot, on the side
   * it came from, and rings it with a palisade against sallies and attacks on
   * its flank. When food runs short it sends parties out to forage, or to make
   * the villages round about hand over their stores.
   */
  private siegeCamp(war: War, target: Village, ringers: number, garrison: number): void {
    const sim = this.sim;
    const c = CONFIG.war.camp;
    if (ringers < c.minSoldiers) return;
    // Only a walled town is besieged; an open one is simply attacked.
    if (!war.camp && !this.standingFort(target)) return;
    // An army that goes straight over the walls (a raid, a storm already begun, or so many men they can
    // take it with ladders at once) pitches no camp: camps are for armies settling in to a siege.
    if (!war.camp && (war.raid || war.storm || ringers >= Math.max(6, garrison * CONFIG.siege.stormOutnumber))) return;
    if (!war.camp) {
      // Out of bowshot, toward home.
      const home = sim.village(sim.civ(war.attackerId)?.capitalId ?? -1);
      const plan = this.navy.planOf(war.id);
      const from = plan ? { x: plan.landX, y: plan.landY } : home ?? { x: target.x + 10, y: target.y };
      const dx = from.x - target.x;
      const dy = from.y - target.y;
      const walls = this.standingFort(target);
      // A bigger army pitches a bigger camp.
      const R = Math.max(c.radius, Math.min(c.radiusMax, c.radius + Math.sqrt(ringers) * c.radiusPerRootSoldier - 1));
      const r = walls ? this.wallRadius(walls, target) + CONFIG.siege.safeTiles + R + 0.5 : CONFIG.town.maxRadius * 0.6 + c.offsetTiles + R - c.radius;
      // Toward home if the ground allows; otherwise round the town to the nearest dry, open stretch.
      const base = Math.atan2(dy, dx);
      const open = (px: number, py: number) => {
        for (const [ox, oy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const tx = Math.floor(px + ox * R * 0.7);
          const ty = Math.floor(py + oy * R * 0.7);
          if (!walkable(sim.world, tx, ty) || sim.forts.at(tx, ty)) return false;
          // Not on another town's land.
          const own = sim.owner[ty * sim.world.width + tx];
          if (own && own !== target.id) return false;
        }
        return sameLand(sim.world, target.x, target.y, Math.floor(px), Math.floor(py));
      };
      let x = NaN;
      let y = NaN;
      search: for (let out = 0; out <= 6; out += 2) {
        for (let k = 0; k < 16; k++) {
          const a = base + Math.ceil(k / 2) * 0.35 * (k % 2 ? 1 : -1);
          const px = target.x + 0.5 + Math.cos(a) * (r + out);
          const py = target.y + 0.5 + Math.sin(a) * (r + out);
          if (open(px, py)) {
            x = px;
            y = py;
            break search;
          }
        }
      }
      if (Number.isNaN(x)) return;
      war.camp = { x, y, built: 0, r: R, up: 0 };
      war.campFood = 0;
      this.campOutOfRange(war, target);
      sim.emit({ kind: 'siegeCamp', tick: sim.tick, civName: sim.civ(war.attackerId)?.name ?? '?', villageName: target.name });
    }
    // More soldiers come up: the camp spreads to hold their tents.
    war.camp.r = Math.max(war.camp.r ?? c.radius, Math.min(c.radiusMax, c.radius + Math.sqrt(ringers) * c.radiusPerRootSoldier - 1));
    // Never within bowshot of the walls or towers: if it has spread too close, it is moved back.
    this.campOutOfRange(war, target);
    // First the tents go up, a few months' work; then the soldiers cut stakes and raise the palisade, a little each month.
    const up = war.camp.up ?? 1;
    war.camp.up = Math.min(1, up + Math.min(c.tentsUpMaxPerMonth, ringers * c.tentsUpPerSoldierMonth));
    if (up >= 1) war.camp.built = Math.min(1, war.camp.built + Math.min(c.palisadeMaxPerMonth, ringers * c.buildPerSoldierMonth));
    // Hungry: send out a foraging party to the nearest village that can't hold them off.
    if ((war.forageReady ?? 0) > sim.tick) return;
    const mine = this.soldiers.filter((s) => s.warId === war.id && s.civId === war.attackerId && s.hp > 0 && !s.leader && s.aboard === undefined && s.forageId === undefined && s.forageSpot === undefined && !s.routed);
    if (mine.length < c.minSoldiers) return;
    const hungry = mine.reduce((n, s) => n + (s.food ?? 0), 0) / mine.length < CONFIG.war.supply.maxMonths * c.forageBelowShare;
    if (!hungry) {
      // Fed for now: still, small parties go out hunting and gathering to keep the stores up.
      this.forageOut(war, mine);
      return;
    }
    let best: Village | null = null;
    let bestD = c.forageTiles;
    for (const v of sim.villages) {
      if (v.id === target.id || v.civId === war.attackerId || v.food <= 1) continue;
      // Not one that would shut its gates; only their own enemy's villages, or anyone's if the chief is cruel.
      if (sim.forts.fortOf(v) && (sim.forts.fortOf(v)!.tiles.some((t) => !t.rising))) continue;
      const cruel = sim.char(sim.civ(war.attackerId)?.chiefId ?? -1)?.trait === 'cruel';
      if (v.civId !== war.defenderId && !cruel) continue;
      const d = Math.hypot(v.x - war.camp.x, v.y - war.camp.y);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    if (!best) {
      // Nobody near to make pay: a party goes out into the countryside to hunt, gather and cut fodder.
      this.forageOut(war, mine);
      return;
    }
    const n = Math.max(c.partyMin, Math.min(c.partyMax, Math.floor(mine.length * c.partyShare)));
    // The ones nearest the camp go.
    mine.sort((a, b) => Math.hypot(a.x - war.camp!.x, a.y - war.camp!.y) - Math.hypot(b.x - war.camp!.x, b.y - war.camp!.y));
    for (const s of mine.slice(0, n)) s.forageId = best.id;
    war.forageReady = sim.tick + c.forageEveryMonths;
  }

  /** How far the besiegers' camp reaches from its middle. */
  campRadius(war: War): number {
    return war.camp?.r ?? CONFIG.war.camp.radius;
  }

  /** A small party leaves camp for the woods and fields round about, and comes back with what it finds. */
  private forageOut(war: War, mine: Soldier[]): void {
    const sim = this.sim;
    const c = CONFIG.war.camp;
    const camp = war.camp;
    const target = sim.village(war.targetId);
    if (!camp || !target) return;
    // Away from the town, out past the camp.
    const away = Math.atan2(camp.y - target.y - 0.5, camp.x - target.x - 0.5);
    for (let k = 0; k < 8; k++) {
      const a = away + (sim.rng.next() - 0.5) * 2.4;
      const d = sim.rng.int(c.countryTiles[0], c.countryTiles[1]);
      const x = camp.x + Math.cos(a) * d;
      const y = camp.y + Math.sin(a) * d;
      if (!walkable(sim.world, Math.floor(x), Math.floor(y)) || !sameLand(sim.world, Math.floor(camp.x), Math.floor(camp.y), Math.floor(x), Math.floor(y))) continue;
      const n = Math.max(2, Math.min(c.countryPartyMax, Math.floor(mine.length * c.countryPartyShare)));
      const free = mine.filter((s) => s.foeId === null && s.forageSpot === undefined);
      free.sort((p, q) => Math.hypot(p.x - camp.x, p.y - camp.y) - Math.hypot(q.x - camp.x, q.y - camp.y));
      for (const s of free.slice(0, n)) s.forageSpot = { x: x + (sim.rng.next() - 0.5) * 1.5, y: y + (sim.rng.next() - 0.5) * 1.5, back: false };
      war.forageReady = sim.tick + c.countryEveryMonths;
      return;
    }
  }

  /** A foraging party reaches a village: the people hand over food (or it is taken), and the party heads back to camp. */
  private coerce(war: War, v: Village): void {
    const sim = this.sim;
    const c = CONFIG.war.camp;
    const party = this.soldiers.filter((s) => s.warId === war.id && s.forageId === v.id);
    const per = CONFIG.economy.foodEatenPerPerson / CONFIG.time.ticksPerYear;
    const take = Math.min(v.food * c.takeShare, party.length * per * c.monthsPerForager);
    v.food -= take;
    war.campFood = (war.campFood ?? 0) + take;
    for (const s of party) s.forageId = undefined;
    // Their own enemy's people are frightened; anyone else's are angered.
    v.mood = Math.max(0, v.mood - c.moodHit);
    sim.emit({ kind: 'villageCoerced', tick: sim.tick, civName: sim.civ(war.attackerId)?.name ?? '?', villageName: v.name, soldiers: party.length, food: Math.round(take) });
  }

  // ---------------------------------------------------------------- several armies

  /**
   * A big host need not march as one. When it sets out, a nation may split off
   * second armies under heroes or princes and princesses of the royal house,
   * each sent against another town of the enemy to burn and plunder it before
   * joining the main host.
   */
  private formColumns(war: War): void {
    const sim = this.sim;
    const c = CONFIG.war.columns;
    war.columns = [];
    const civ = sim.civ(war.attackerId);
    const target = sim.village(war.targetId);
    if (!civ || !target) return;
    const host = this.soldiers.filter((s) => s.warId === war.id && s.civId === war.attackerId && s.hp > 0 && !s.leader && s.kind !== 'militia');
    if (host.length < c.minHost) return;
    // Leaders: heroes in the field, then grown princes and princesses.
    const leaders: { soldier: Soldier | null; charId: number }[] = [];
    // Not every hero wants a command of their own: the ambitious (brave, cruel, foolish) seek the glory
    // and the standing it brings at court; the kind and the wise mostly stay with the main host.
    for (const s of this.soldiers) if (s.warId === war.id && s.civId === civ.id && s.leader === 'hero' && s.charId !== null && sim.rng.chance(c.royalChance[sim.char(s.charId).trait] ?? 0.5)) leaders.push({ soldier: s, charId: s.charId });
    for (const id of civ.heirIds) {
      const h = sim.char(id);
      if (h.alive && !h.captive && h.age >= CONFIG.chiefs.adultAge && h.age <= c.royalMaxAge && sim.rng.chance(c.royalChance[h.trait] ?? 0.5)) leaders.push({ soldier: null, charId: id });
    }
    // Other towns of the enemy this nation knows of, on the same land, unwalled and smallest first.
    const land = this.navy.landOf(target);
    const goals = sim.villagesOf(war.defenderId)
      .filter((v) => v.id !== target.id && sim.knowsOf(civ.id, v) && this.navy.landOf(v) === land && Math.hypot(v.x - target.x, v.y - target.y) < c.reachTiles)
      .sort((a, b) => Number(!!sim.forts.fortOf(a)) - Number(!!sim.forts.fortOf(b)) || a.population - b.population);
    // No fixed limit: as many as there are willing leaders, towns worth striking, and soldiers to spare
    // (the main host always keeps at least half).
    const count = Math.min(leaders.length, goals.length, Math.floor((host.length * 0.5) / c.minPerColumn));
    const share = Math.min(c.share, 0.5 / Math.max(1, count));
    for (let i = 0; i < count; i++) {
      const col: Column = { id: i + 1, leaderId: leaders[i].charId, goalId: goals[i].id, done: false };
      war.columns.push(col);
      const n = Math.max(c.minPerColumn, Math.floor(host.length * share));
      const picked = host.filter((s) => s.columnId === undefined).slice(0, n);
      if (picked.length === 0) break;
      for (const s of picked) s.columnId = col.id;
      // The leader rides with them: a hero already in the field, or a royal who rides out now.
      let lead = leaders[i].soldier;
      if (!lead) {
        const seat = sim.village(picked[0].homeId) ?? sim.village(civ.capitalId);
        if (seat) lead = this.spawn(war, civ.id, seat, picked[0].x, picked[0].y, 'hero', leaders[i].charId);
      }
      if (lead) lead.columnId = col.id;
      const ch = sim.char(leaders[i].charId);
      sim.emit({ kind: 'armySplit', tick: sim.tick, civName: civ.name, leader: snap(ch), royal: civ.heirIds.includes(ch.id), soldiers: picked.length, villageName: goals[i].name, mainTarget: target.name });
    }
  }

  /** A second army reaches its town: if it lies open, they burn and plunder it; then they march to join the main host. */
  private columnStrikes(war: War, col: Column, v: Village): void {
    const sim = this.sim;
    col.done = true;
    const party = this.soldiers.filter((s) => s.warId === war.id && s.columnId === col.id && s.hp > 0);
    for (const s of party) s.columnId = undefined;
    const walled = sim.forts.fortOf(v)?.tiles.some((t) => !t.rising && t.hp > 0) ?? false;
    if (walled) return; // shut gates: not worth a siege for a column; on to the main host
    const per = CONFIG.economy.foodEatenPerPerson / CONFIG.time.ticksPerYear;
    if (col.supply) {
      // Sent for food: the wagons carry it back to the whole host.
      const host = this.soldiers.filter((s) => s.warId === war.id && s.civId === war.attackerId && s.hp > 0 && s.aboard === undefined && !s.leader);
      const want = host.reduce((n, s) => n + Math.max(0, this.carryCap(s) - (s.food ?? 0)), 0) * per;
      let food = Math.min(v.food * CONFIG.war.supply.foodRaid.takeShare, want);
      v.food -= food;
      const taken = food;
      for (const s of host) {
        const give = Math.min(food / per, Math.max(0, this.carryCap(s) - (s.food ?? 0)));
        s.food = (s.food ?? 0) + give;
        food -= give * per;
        if (food <= 0) break;
      }
      const killed = Math.min(v.population - 1, Math.round(party.length * CONFIG.war.columns.killedPerSoldier * 0.5));
      if (killed > 0) {
        v.population -= killed;
        v.deathsThisYear += killed;
      }
      sim.fire.igniteOuter(v, Math.max(1, Math.round(party.length / 8)), 'war');
      sim.emit({ kind: 'foodRaid', tick: sim.tick, civName: sim.civ(war.attackerId)?.name ?? '?', villageName: v.name, food: Math.round(taken), soldiers: party.length, killed, target: sim.village(war.targetId)?.name ?? '' });
      return;
    }
    const food = Math.min(v.food * 0.6, party.length * per * CONFIG.war.supply.maxMonths);
    v.food -= food;
    for (const s of party) s.food = Math.min(this.carryCap(s), (s.food ?? 0) + food / per / Math.max(1, party.length));
    const killed = Math.min(v.population - 1, Math.round(party.length * CONFIG.war.columns.killedPerSoldier));
    if (killed > 0) {
      v.population -= killed;
      v.deathsThisYear += killed;
    }
    sim.fire.igniteOuter(v, Math.max(1, Math.round(party.length / 6)), 'war');
    const leader = col.leaderId !== null ? sim.char(col.leaderId) : null;
    // The victory wins its leader standing at home.
    if (leader) leader.renown = Math.min(100, (leader.renown ?? 0) + CONFIG.war.columns.renownForStrike);
    sim.emit({ kind: 'columnStruck', tick: sim.tick, civName: sim.civ(war.attackerId)?.name ?? '?', leader: leader ? snap(leader) : null, villageName: v.name, killed });
  }

  // ---------------------------------------------------------------- the last resort

  /** Towns already called to arms, by war: village id -> when. */
  private militiaCalled = new Map<string, number>();

  /**
   * Marines put ashore from a warship to raid a town: real soldiers, who fight whoever stands in their way,
   * go through the town taking what they can carry (and killing those in the way), and carry it back to
   * the boats. Called from the navy when the ship anchors off the beach.
   */
  landRaiders(shipId: number, warId: number, civId: number, homeId: number, targetId: number, men: number, landX: number, landY: number): number {
    const war = this.wars.find((w) => w.id === warId && !w.over);
    const home = this.sim.village(homeId) ?? this.sim.villagesOf(civId)[0];
    if (!war || !home) return 0;
    const R = CONFIG.navy.raid;
    let n = 0;
    for (let i = 0; i < men; i++) {
      const x = landX + 0.5 + (this.sim.rng.next() - 0.5) * 0.8;
      const y = landY + 0.5 + (this.sim.rng.next() - 0.5) * 0.8;
      const sold = this.spawn(war, civId, home, x, y, null, null);
      sold.kind = i % 3 === 2 ? 'archer' : 'spear';
      sold.civId = civId;
      sold.state = 'march';
      sold.goalId = targetId;
      sold.raidShipId = shipId;
      sold.beachX = landX + 0.5;
      sold.beachY = landY + 0.5;
      sold.raidLoad = {};
      sold.raidUntil = this.sim.tick + R.months;
      n++;
    }
    return n;
  }

  /** Raiders still ashore from this ship. */
  raidersOf(shipId: number): number {
    let n = 0;
    for (const s of this.soldiers) if (s.raidShipId === shipId && s.hp > 0) n++;
    return n;
  }

  /** A raider's turn. False when they are to fight like any soldier this substep. */
  private raid(s: Soldier, grid: Map<number, Soldier[]>): boolean {
    const sim = this.sim;
    const R = CONFIG.navy.raid;
    const ship = this.navy.shipOf(s.raidShipId!);
    const v = sim.village(s.goalId);
    const W = CONFIG.war.sack.weight as Record<string, number>;
    const carried = Object.entries(s.raidLoad ?? {}).reduce((n, [g, m]) => n + m * (W[g] ?? 1), 0);
    const goingBack = !ship || ship.hp <= 0 || !v || v.civId === s.civId || carried >= R.carryEach || sim.tick >= (s.raidUntil ?? 0) || s.routed;
    // Anyone who comes at them is fought, as in any battle.
    const foe = this.nearestEnemy(s, grid, goingBack ? 1.2 : R.fightTiles);
    if (foe && !s.routed) return false;
    if (goingBack) {
      if (!ship || ship.hp <= 0) {
        // No ship to go back to: stranded in the enemy's land, they make for home on foot as best they can.
        s.raidShipId = undefined;
        s.state = 'return';
        return false;
      }
      s.state = 'return';
      const bx = s.beachX ?? s.x;
      const by = s.beachY ?? s.y;
      if (Math.hypot(bx - s.x, by - s.y) < 1) {
        // Back to the boats: aboard with what they carry.
        this.navy.reboard(ship, s.raidLoad ?? {});
        s.hp = -999; // back aboard ship, not dead
        return true;
      }
      if (!this.moveToward(s, bx, by)) s.x = s.x; // (keep trying)
      return true;
    }
    // In to the town.
    s.state = 'march';
    const d = Math.hypot(v!.x + 0.5 - s.x, v!.y + 0.5 - s.y);
    if (d > R.lootTiles) {
      this.marchTo(s, v!);
      return true;
    }
    // In among the houses: they take what they can carry, and cut down those in the way.
    s.state = 'siege';
    sim.looted.set(v!.id, sim.tick);
    if (sim.rng.chance(0.3)) this.moveToward(s, v!.x + 0.5 + (sim.rng.next() - 0.5) * 2.5, v!.y + 0.5 + (sim.rng.next() - 0.5) * 2.5);
    if (!sim.rng.chance(R.grabChance)) return true;
    const load = (s.raidLoad ??= {});
    let room = R.carryEach - carried;
    const take = (g: string, have: number, put: (left: number) => void): void => {
      if (room <= 0 || have < 0.5) return;
      const m = Math.min(have * R.grabShare, room / (W[g] ?? 1));
      if (m <= 0) return;
      put(have - m);
      room -= m * (W[g] ?? 1);
      load[g] = (load[g] ?? 0) + m;
    };
    take('coins', v!.coins, (l) => (v!.coins = l));
    for (const g of ['gold', 'silver', 'steel', 'iron', 'copper', 'leather', 'wool', 'horses', 'coal', 'wood', 'stone'] as const) take(g, v!.store[g], (l) => (v!.store[g] = l));
    // Weapons and armour from the town's armoury.
    const kit = this.kit(v!) as Record<string, number>;
    for (const k of Object.keys(kit)) take(`kit:${k}`, kit[k], (l) => (kit[k] = l));
    take('food', v!.food, (l) => (v!.food = l));
    if (v!.population > 1 && sim.rng.chance(R.killChance)) {
      v!.population--;
      v!.deathsThisYear++;
    }
    return true;
  }

  /**
   * When enemies reach a town and too few soldiers stand to defend it, the
   * townsfolk take up pitchforks, axes and cleavers. They are weak, and they
   * run when the fighting turns against them.
   */
  private callMilitia(): void {
    const sim = this.sim;
    const t = CONFIG.troops;
    for (const war of this.wars) {
      if (war.over) continue;
      const v = sim.village(war.targetId);
      if (!v || v.civId !== war.defenderId) continue;
      const key = `${war.id}:${v.id}`;
      if ((this.militiaCalled.get(key) ?? -99) > sim.tick - 12) continue;
      let atk = 0;
      let def = 0;
      for (const s of this.soldiers) {
        if (s.hp <= 0 || s.warId !== war.id || s.aboard !== undefined) continue;
        const d = Math.hypot(s.x - v.x - 0.5, s.y - v.y - 0.5);
        if (s.civId === war.attackerId && d < 8) atk++;
        else if (s.civId === war.defenderId && d < 10) def++;
      }
      if (atk === 0 || def >= atk * t.militiaWhenOutnumbered) continue;
      const n = Math.min(Math.floor(v.population * t.militiaShare), Math.max(0, Math.ceil(atk * 1.5) - def), CONFIG.war.maxSoldiersInWorld - this.soldiers.length);
      if (n < 3) continue;
      this.militiaCalled.set(key, sim.tick);
      for (let i = 0; i < n; i++) {
        v.population--;
        // They gather round the town, on dry land: a town by the shore or under a mountain has less of it.
        const x = v.x + 0.5 + (sim.rng.next() - 0.5) * 1.5;
        const y = v.y + 0.5 + (sim.rng.next() - 0.5) * 1.5;
        const ok = walkable(sim.world, Math.floor(x), Math.floor(y));
        const s = this.spawn(war, war.defenderId, v, ok ? x : v.x + 0.5, ok ? y : v.y + 0.5, null, null);
        s.kind = 'militia';
        s.hp = troop('militia').hp;
        s.goalId = v.id;
      }
      sim.emit({ kind: 'militiaRaised', tick: sim.tick, villageName: v.name, count: n });
    }
    // Raiders off the ships: the townsfolk turn out against them too.
    const raided = new Map<number, { war: War; n: number }>();
    for (const s of this.soldiers) {
      if (s.raidShipId === undefined || s.hp <= 0) continue;
      const v = sim.village(s.goalId);
      const war = this.wars.find((w) => w.id === s.warId && !w.over);
      if (!v || !war || Math.hypot(s.x - v.x - 0.5, s.y - v.y - 0.5) > 8) continue;
      const r = raided.get(v.id) ?? { war, n: 0 };
      r.n++;
      raided.set(v.id, r);
    }
    for (const [vid, r] of raided) {
      const v = sim.village(vid)!;
      const key = `raid:${vid}`;
      if ((this.militiaCalled.get(key) ?? -99) > sim.tick - 6) continue;
      let def = 0;
      for (const s of this.soldiers) if (s.civId === v.civId && s.hp > 0 && s.aboard === undefined && Math.hypot(s.x - v.x - 0.5, s.y - v.y - 0.5) < 10) def++;
      if (def >= r.n * t.militiaWhenOutnumbered) continue;
      const n = Math.min(Math.floor(v.population * t.militiaShare), Math.max(0, Math.ceil(r.n * 1.5) - def), CONFIG.war.maxSoldiersInWorld - this.soldiers.length);
      if (n < 3) continue;
      this.militiaCalled.set(key, sim.tick);
      for (let i = 0; i < n; i++) {
        v.population--;
        const x = v.x + 0.5 + (sim.rng.next() - 0.5) * 1.5;
        const y = v.y + 0.5 + (sim.rng.next() - 0.5) * 1.5;
        const ok = walkable(sim.world, Math.floor(x), Math.floor(y));
        const s = this.spawn(r.war, v.civId, v, ok ? x : v.x + 0.5, ok ? y : v.y + 0.5, null, null);
        s.kind = 'militia';
        s.hp = troop('militia').hp;
        s.state = 'guard';
        s.goalId = v.id;
      }
      sim.emit({ kind: 'militiaRaised', tick: sim.tick, villageName: v.name, count: n });
    }
  }

  /**
   * Monthly: a besieged town whose governor has been plotting against the crown may be sold to the besiegers:
   * the gates are opened in the night, and the governor keeps their post under the new master.
   */
  private betrayals(): void {
    const sim = this.sim;
    for (const war of this.wars) {
      if (war.over || war.raid) continue;
      const v = sim.village(war.targetId);
      if (!v || v.civId !== war.defenderId || !this.besieged(v) || (this.siege.get(v.id) ?? 0) < 1) continue;
      const gov = sim.lords.turncoat(v);
      if (!gov) continue;
      const loser = sim.civ(war.defenderId);
      const winner = sim.civ(war.attackerId);
      if (!loser || !winner) continue;
      sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${gov.name} ${gov.family}, ${sim.lords.title(v)} of ${v.name}, betrayed ${sim.char(loser.chiefId).name} of ${loser.name}: in the night the gates were opened to the army of ${winner.name}.` });
      this.capture(war, v, `betrayed by its ${sim.lords.title(v)}`, gov);
    }
  }

  /** Risings being fought out in a town's streets: town id -> who is fighting, and how it began. */
  private risings = new Map<number, Rising>();

  /** Is a rising being fought out in this town's streets? */
  streetFight(v: Village): boolean {
    return this.risings.has(v.id);
  }

  /**
   * A town has risen and declared itself free: the fighting starts in its streets. The rebels take up pitchforks
   * (and what spears and bows they seize from the armoury); against them stand the crown's soldiers in and near the
   * town, and the loyal part of the town watch, the keep's guards and the secret police. Both sides fight where
   * they stand, in the town, until one side is dead or has run.
   */
  beginRising(war: War, v: Village, rebels: number, loyalists: number, meta: Omit<Rising, 'warId' | 'crownId' | 'rebelId' | 'tick' | 'rebels' | 'soldiers'>): void {
    const sim = this.sim;
    const R = CONFIG.unrest.rising;
    const near = R.garrisonTiles;
    const spot = (): [number, number] => {
      for (let k = 0; k < 6; k++) {
        const x = v.x + 0.5 + (sim.rng.next() - 0.5) * 3;
        const y = v.y + 0.5 + (sim.rng.next() - 0.5) * 3;
        if (walkable(sim.world, Math.floor(x), Math.floor(y))) return [x, y];
      }
      return [v.x + 0.5, v.y + 0.5];
    };
    // The crown's side: soldiers already in or near the town are drawn into the fight...
    let soldiers = 0;
    for (const s of this.soldiers) {
      if (s.civId !== war.attackerId || s.hp <= 0 || s.aboard !== undefined || s.routed) continue;
      // (The town's patrols are in its streets wherever they are on their rounds.)
      if (s.patrol !== v.id && Math.hypot(s.x - v.x - 0.5, s.y - v.y - 0.5) > near) continue;
      s.warId = war.id;
      s.goalId = v.id;
      s.townArms = v.id;
      s.state = 'fight';
      soldiers++;
    }
    // ...with the loyal watch and guards, who were townsfolk a moment ago.
    const kinds: TroopClass[] = ['spear', 'spear', 'sword', 'archer'];
    for (let i = 0; i < loyalists && v.population > 4; i++) {
      v.population--;
      const [x, y] = spot();
      const s = this.spawn(war, war.attackerId, v, x, y, null, null);
      const k = kinds[i % kinds.length];
      s.kind = k === 'archer' && !sim.tech.knows(war.attackerId, 'archery') ? 'spear' : k;
      s.hp = troop(s.kind).hp + this.armourBonus(war.attackerId);
      s.townArms = v.id;
      s.state = 'fight';
      soldiers++;
    }
    // The rebels: the armoury's arms for some, pitchforks for the rest.
    const levy = new Map<TroopClass, number>();
    let levied = 0;
    let armed = 0;
    for (let i = 0; i < rebels && v.population > 2; i++) {
      v.population--;
      const [x, y] = spot();
      const s = this.spawn(war, war.defenderId, v, x, y, null, null);
      const kind = i < rebels * R.armouryShare ? this.armable(v, war.defenderId, levy, levied) : null;
      if (kind) {
        this.arm(s, v, war.defenderId, kind);
        levy.set(kind, (levy.get(kind) ?? 0) + 1);
        levied++;
        armed++;
      } else {
        s.kind = 'militia';
        s.hp = troop('militia').hp;
      }
      s.townArms = v.id;
      s.state = 'guard';
    }
    // Their leader fights among them.
    if (meta.leader.alive && meta.leader.age >= CONFIG.chiefs.adultAge && !this.soldiers.some((s) => s.charId === meta.leader.id)) {
      const [x, y] = spot();
      const s = this.spawn(war, war.defenderId, v, x, y, 'chief', meta.leader.id);
      s.townArms = v.id;
    }
    this.risings.set(v.id, { warId: war.id, crownId: war.attackerId, rebelId: war.defenderId, tick: sim.tick, rebels, soldiers, ...meta });
    sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${v.name} rose up against ${meta.oldCiv}: ${rebels} townsfolk${armed > 0 ? `, ${armed} of them with arms seized from the armoury,` : ' with pitchforks and axes'} fell on ${soldiers} soldiers and loyal guards in the streets.` });
    // Nobody stood for the crown: the town is free at once.
    if (soldiers === 0) this.risingDone(v, true);
  }

  /** Monthly: has the fighting in a risen town's streets been decided? */
  private streetFights(): void {
    const sim = this.sim;
    const R = CONFIG.unrest.rising;
    for (const [vid, r] of [...this.risings]) {
      const v = sim.village(vid);
      const war = this.wars.find((w) => w.id === r.warId);
      if (!v || !war || war.over) {
        this.risings.delete(vid);
        continue;
      }
      const near = (s: Soldier) => s.hp > 0 && !s.routed && s.state !== 'return' && s.aboard === undefined && Math.hypot(s.x - v.x - 0.5, s.y - v.y - 0.5) <= R.garrisonTiles + 2;
      const crown = this.soldiers.filter((s) => s.civId === r.crownId && s.townArms === vid && near(s)).length;
      const rebels = this.soldiers.filter((s) => s.civId === r.rebelId && near(s)).length;
      if (crown > 0 && rebels > 0 && sim.tick - r.tick < R.maxMonths) continue;
      // Still both standing after months of it: whoever holds more of the town holds it.
      this.risingDone(v, rebels >= crown);
    }
  }

  /** The street fighting is over: the town is free, or the crown holds it and the rebels are broken. */
  private risingDone(v: Village, won: boolean): void {
    const sim = this.sim;
    const r = this.risings.get(v.id);
    if (!r) return;
    this.risings.delete(v.id);
    const war = this.wars.find((w) => w.id === r.warId);
    const crown = sim.civ(r.crownId);
    const rebel = sim.civ(r.rebelId);
    const rebelsDead = Math.max(0, r.rebels - this.soldiers.filter((s) => s.civId === r.rebelId && s.townArms === v.id && s.hp > 0).length);
    const soldiersDead = Math.max(0, r.soldiers - this.soldiers.filter((s) => s.civId === r.crownId && s.townArms === v.id && s.hp > 0).length);
    sim.emit({ kind: 'uprising', tick: sim.tick, villageName: v.name, civName: r.oldCiv, rebels: r.rebels, soldiers: r.soldiers, won, rebelsDead, soldiersDead, agitated: r.agitated, governor: r.governor ? snap(r.governor) : null });
    sim.unrest.risingOver(v, won);
    // The crown's men in the town stand down either way (the dead are buried, the living go on as before).
    for (const s of this.soldiers) if (s.townArms === v.id && s.hp > 0) s.townArms = undefined;
    if (won) {
      // The town is free: the crown will have to march on it.
      sim.emit({ kind: 'villageRevolted', tick: sim.tick, villageName: v.name, oldCiv: r.oldCiv, newCiv: rebel?.name ?? v.name, leader: snap(r.leader), wasGovernor: r.wasGovernor });
      for (const s of this.soldiers) if (s.civId === r.crownId && s.warId === r.warId && s.hp > 0 && Math.hypot(s.x - v.x - 0.5, s.y - v.y - 0.5) <= CONFIG.unrest.rising.garrisonTiles + 2) {
        // The beaten garrison flees the town, back to the crown's nearest town.
        s.routed = true;
        s.state = 'return';
        s.homeId = -1;
      }
      return;
    }
    // Crushed: the rebels who live throw down their arms and go back to their houses, and the town is the crown's again.
    for (const s of this.soldiers) if (s.civId === r.rebelId && s.hp > 0 && s.aboard === undefined && Math.hypot(s.x - v.x - 0.5, s.y - v.y - 0.5) <= CONFIG.unrest.rising.garrisonTiles + 4) {
      if (s.leader) {
        // Their leader is taken, to answer to the crown.
        const ch = sim.characters.get(s.charId ?? -1);
        if (ch) ch.alive = false;
        s.hp = 0;
        continue;
      }
      this.stowKit(s, v);
      v.population++;
      s.hp = -999;
    }
    if (crown && crown.alive) sim.changeHands(v, crown);
    if (war && !war.over) this.endWar(war, 'conquest');
    // A rebel people with no town left is no more.
    if (rebel && rebel.alive && sim.villagesOf(rebel.id).length === 0) {
      rebel.alive = false;
      const ch = sim.characters.get(rebel.chiefId);
      if (ch) ch.alive = false;
      this.scatter(rebel.id, rebel.name);
    }
  }

  /** When a nation last ended a war (it rests and rebuilds after), if it has. */
  restingSince(civId: number): number | undefined {
    return this.restFrom.get(civId);
  }

  /**
   * An ally answers the call: it sends a body of its soldiers, armed from its own armouries, to fight on its
   * friend's side (they are paid by the side they fight for, and go home after). If none of its towns can reach
   * the war on foot, it sends gold instead.
   */
  sendAid(ally: Civ, side: Civ, foe: Civ): { men: number; gold: number } {
    const sim = this.sim;
    const D = CONFIG.diplomacy;
    const war = this.warBetween(side.id, foe.id);
    const target = war ? sim.village(war.targetId) : undefined;
    if (!war || !target) return { men: 0, gold: 0 };
    // Toward the fight: the attacker's men gather with the host; the defender's at the threatened town.
    const land = this.navy.landOf(side.id === war.attackerId ? sim.village(side.capitalId) ?? target : target);
    const towns = sim.villagesOf(ally.id).filter((v) => this.navy.landOf(v) === land && v.population >= CONFIG.war.minVillageToRaise);
    const people = sim.villagesOf(ally.id).reduce((n, v) => n + v.population, 0);
    let want = Math.min(D.aidMax, Math.floor(people * D.aidShare));
    let men = 0;
    if (towns.length > 0 && want > 0) {
      towns.sort((a, b) => Math.hypot(a.x - target.x, a.y - target.y) - Math.hypot(b.x - target.x, b.y - target.y));
      for (const v of towns) {
        const levy = new Map<TroopClass, number>();
        let levied = 0;
        while (want > 0 && v.population > CONFIG.war.minVillageToRaise) {
          if (this.soldiers.length >= CONFIG.war.maxSoldiersInWorld) break;
          const kind = this.armable(v, ally.id, levy, levied);
          if (!kind) break;
          v.population--;
          const s = this.spawn(war, side.id, v, v.x + 0.5 + (sim.rng.next() - 0.5) * 2, v.y + 0.5 + (sim.rng.next() - 0.5) * 2, null, null);
          if (!walkable(sim.world, Math.floor(s.x), Math.floor(s.y))) {
            s.x = s.prevX = v.x + 0.5;
            s.y = s.prevY = v.y + 0.5;
          }
          this.arm(s, v, ally.id, kind);
          this.provision(s, v, war);
          s.auxOf = ally.id;
          levy.set(kind, (levy.get(kind) ?? 0) + 1);
          levied++;
          want--;
          men++;
        }
        if (want <= 0) break;
      }
    }
    if (men > 0) return { men, gold: 0 };
    const gold = ally.treasury * D.aidGoldShare;
    ally.treasury -= gold;
    side.treasury += gold;
    return { men: 0, gold };
  }

  /** Towns that have called out their own arms: war:town -> when, and who led them. */
  private townArmed = new Map<string, { tick: number; leaderId: number | null; told: boolean }>();

  /**
   * Any town of a nation at war, not only the one the enemy marches on, has its own arms to call on. When enemy
   * soldiers come near and too few of its own stand to meet them, the town turns out its men with the spears,
   * bows and armour from its own armoury, led by its hero or its governor (or the village elder's sons, if
   * neither can fight). They stand at home to defend it, and go back to their trades once the danger is past.
   */
  private callTownArms(): void {
    const sim = this.sim;
    const L = CONFIG.lords;
    const near = L.townArmsTiles;
    for (const war of this.wars) {
      if (war.over || war.raid && sim.tick < war.marchTick) continue;
      for (const [civId, foeId] of [[war.attackerId, war.defenderId], [war.defenderId, war.attackerId]]) {
        const foes = this.soldiers.filter((s) => s.civId === foeId && s.warId === war.id && s.hp > 0 && !s.routed && !s.disarmed && s.aboard === undefined && s.state !== 'return' && s.kind !== 'militia');
        if (foes.length === 0) continue;
        const own = this.soldiers.filter((s) => s.civId === civId && s.hp > 0 && !s.routed && s.aboard === undefined && s.state !== 'return');
        for (const v of sim.villagesOf(civId)) {
          const key = `${war.id}:${v.id}`;
          let atk = 0;
          for (const f of foes) if (Math.abs(f.x - v.x) < near && Math.abs(f.y - v.y) < near && Math.hypot(f.x - v.x - 0.5, f.y - v.y - 0.5) < near) atk++;
          const was = this.townArmed.get(key);
          // The danger has passed: the town's men go home, and whoever led them is honoured for it.
          if (atk === 0) {
            if (was && !was.told && sim.tick - was.tick >= 2) {
              was.told = true;
              const ld = was.leaderId !== null ? sim.characters.get(was.leaderId) : undefined;
              for (const s of this.soldiers) if (s.townArms === v.id && s.civId === civId && s.hp > 0) s.state = 'return';
              if (ld && ld.alive) {
                sim.lords.honour(ld, L.townArmsRenown);
                sim.emit({ kind: 'roadNews', tick: sim.tick, text: `The enemy turned away from ${v.name}, and ${ld.name} ${ld.family}, who had called its men to arms, was cheered in the square.` });
              }
            }
            continue;
          }
          if (atk < 3 || (was && sim.tick - was.tick < 12)) continue;
          let def = 0;
          for (const s of own) if (Math.abs(s.x - v.x) < near && Math.abs(s.y - v.y) < near && Math.hypot(s.x - v.x - 0.5, s.y - v.y - 0.5) < near) def++;
          if (def >= atk * L.townArmsOutnumbered) continue;
          let n = Math.min(Math.floor(v.population * L.townArmsShare), Math.ceil(atk * 1.5) - def, CONFIG.war.maxSoldiersInWorld - this.soldiers.length);
          if (n < 3) continue;
          const lead = sim.lords.leaderFor(v);
          this.townArmed.set(key, { tick: sim.tick, leaderId: lead?.who.id ?? null, told: false });
          const levy = new Map<TroopClass, number>();
          let levied = 0;
          for (const s of this.soldiers) if (s.homeId === v.id && !s.leader) {
            levy.set(s.kind, (levy.get(s.kind) ?? 0) + 1);
            levied++;
          }
          let armed = 0;
          const spot = () => {
            const x = v.x + 0.5 + (sim.rng.next() - 0.5) * 1.6;
            const y = v.y + 0.5 + (sim.rng.next() - 0.5) * 1.6;
            return walkable(sim.world, Math.floor(x), Math.floor(y)) ? [x, y] : [v.x + 0.5, v.y + 0.5];
          };
          while (n-- > 0 && v.population > 4) {
            const kind = this.armable(v, civId, levy, levied);
            if (!kind) break;
            v.population--;
            const [x, y] = spot();
            const s = this.spawn(war, civId, v, x, y, null, null);
            this.arm(s, v, civId, kind);
            this.provision(s, v, war);
            s.state = 'guard';
            s.goalId = v.id;
            s.townArms = v.id;
            levy.set(s.kind, (levy.get(s.kind) ?? 0) + 1);
            levied++;
            armed++;
          }
          if (armed === 0) continue;
          if (lead) {
            const [x, y] = spot();
            const s = this.spawn(war, civId, v, x, y, 'hero', lead.who.id);
            s.state = 'guard';
            s.goalId = v.id;
            s.townArms = v.id;
          }
          const who = lead ? `${lead.who.name} ${lead.who.family}, ${lead.role === 'hero' ? 'hero' : sim.lords.title(v)} of ${v.name},` : `The elders of ${v.name}`;
          sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${who} called the town to arms: ${armed} men turned out with ${v.name}'s own spears and bows to meet the enemy.` });
        }
      }
    }
  }

  /**
   * A restless town keeps soldiers on its streets: the watch walks its rounds, and is there in numbers when
   * the town rises. The angrier the town, the more of them; when it calms down, they go back to their trades.
   * With an enemy at the gates, they join the town's defence.
   */
  private patrols(): void {
    const sim = this.sim;
    const P = CONFIG.unrest.patrol;
    const have = new Map<number, Soldier[]>();
    for (const s of this.soldiers) {
      if (s.patrol === undefined || s.hp <= 0) continue;
      let l = have.get(s.patrol);
      if (!l) have.set(s.patrol, (l = []));
      l.push(s);
    }
    for (const [vid, list] of have) {
      // Fighting a rising in the streets: they are busy.
      if (this.risings.has(vid)) {
        have.delete(vid);
        continue;
      }
      const v = sim.village(vid);
      // The town lost, or gone over to someone else: they go home (or are simply townsfolk again).
      if (!v || list.some((s) => s.civId !== v.civId)) {
        // The town's watch melts back into the town (they never left its rolls).
        for (const s of list) if (s.warId < 0 || this.wars.find((w) => w.id === s.warId)?.over !== false) s.hp = -999;
        have.delete(vid);
      }
    }
    for (const v of sim.villages) {
      const civ = sim.civ(v.civId);
      if (!civ || !civ.alive || sim.isRebel(civ.id)) continue;
      const mine = have.get(v.id) ?? [];
      const u = sim.unrest.tension(v);
      // An enemy army at the town: the patrol joins its defence.
      const war = this.wars.find((w) => !w.over && w.defenderId === v.civId && w.targetId === v.id);
      if (war) {
        for (const s of mine) if (s.warId !== war.id && (s.warId < 0 || this.wars.find((w) => w.id === s.warId)?.over !== false)) {
          s.warId = war.id;
          s.goalId = v.id;
          s.townArms = v.id;
        }
        continue;
      }
      if (u < P.standDown || v.population < P.minPeople) {
        // Calm again: back to their trades.
        // (They were townsfolk all along, counted among its people: they simply go back to their work.)
        for (const s of mine) if (s.warId < 0 || this.wars.find((w) => w.id === s.warId)?.over !== false) s.hp = -999;
        continue;
      }
      if (u < P.from && mine.length === 0) continue;
      const want = sim.unrest.patrolWanted(v, u);
      let n = Math.min(want - mine.length, CONFIG.war.maxSoldiersInWorld - this.soldiers.length);
      if (n <= 0) continue;
      const first = mine.length === 0;
      const stub = { id: -1, attackerId: -1, defenderId: v.civId, targetId: v.id } as War;
      const kinds: TroopClass[] = ['spear', 'spear', 'sword'];
      let posted = 0;
      // The watch are townsmen on duty: they stay on the town's rolls (and eat at home), and only a death costs it.
      while (n-- > 0) {
        const s = this.spawn(stub, v.civId, v, v.x + 0.5, v.y + 0.5, null, null);
        s.kind = kinds[(mine.length + posted) % kinds.length];
        s.hp = troop(s.kind).hp + this.armourBonus(v.civId);
        s.state = 'guard';
        s.patrol = v.id;
        posted++;
      }
      if (first && posted > 0) {
        const lord = sim.governors.person(v);
        const who = civ.capitalId === v.id ? `The crown` : lord ? `${lord.name} ${lord.family}, ${sim.lords.title(v)} of ${v.name},` : `The elders of ${v.name}`;
        sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${who} put ${posted} soldiers on the streets of ${v.name} to keep the restless town in order.` });
      }
    }
  }

  /** Walking the rounds of the town. */
  private patrolStep(s: Soldier): void {
    const sim = this.sim;
    const v = sim.village(s.patrol!);
    if (!v || v.civId !== s.civId) {
      s.hp = -999; // the watch of a town that is no longer theirs melts back into it
      return;
    }
    // Back from a war (a rising, or the town's defence): on the rounds again.
    if (s.warId >= 0) {
      s.warId = -1;
      s.townArms = undefined;
      s.foeId = null;
    }
    const r = Math.min(CONFIG.town.maxRadius - 1, 1.5 + Math.sqrt(v.huts) * 0.45);
    if (!s.patrolTo || Math.hypot(s.patrolTo.x - s.x, s.patrolTo.y - s.y) < 0.4) {
      s.patrolTo = undefined;
      for (let k = 0; k < 6 && !s.patrolTo; k++) {
        const a = sim.rng.next() * Math.PI * 2;
        const d = r * Math.sqrt(sim.rng.next());
        const x = v.x + 0.5 + Math.cos(a) * d;
        const y = v.y + 0.5 + Math.sin(a) * d;
        if (walkable(sim.world, Math.floor(x), Math.floor(y))) s.patrolTo = { x, y };
      }
      // A pause at a corner now and then.
      if (!s.patrolTo || sim.rng.chance(0.3)) {
        s.state = 'guard';
        return;
      }
    }
    s.state = 'march';
    if (!this.moveToward(s, s.patrolTo.x, s.patrolTo.y)) s.patrolTo = undefined;
  }

  /** Armed villagers struck in a fight may lose their nerve and run for home. */
  private shaken(s: Soldier): void {
    if (s.kind !== 'militia' || s.routed || s.hp <= 0) return;
    if (this.sim.rng.chance(CONFIG.troops.militiaBreakChance * this.nerve(s, true))) {
      s.routed = true;
      s.state = 'return';
      s.foeId = null;
    }
  }

  // ---------------------------------------------------------------- experience

  /** Veterans home from the wars, by village: their experience, for the next levy. */
  private vets = new Map<number, number[]>();

  /** Once a year: veterans at home, and soldiers on guard there, drill in the town's training ground. */
  private drill(): void {
    const E = CONFIG.works;
    const B = this.sim.buildings;
    const gain = (vid: number) => {
      const v = this.sim.village(vid);
      return v ? E.yardDrillXp * Math.min(1.5, B.gain(v, 'yard')) : 0;
    };
    for (const [vid, vets] of this.vets) {
      const n = gain(vid);
      if (n > 0) for (let i = 0; i < vets.length; i++) vets[i] = Math.max(vets[i], Math.min(E.yardDrillMaxXp, vets[i] + n));
    }
    for (const s of this.soldiers) {
      if (s.state !== 'guard' || s.hp <= 0) continue;
      const n = gain(s.homeId);
      if (n <= 0 || (s.xp ?? 0) >= E.yardDrillMaxXp) continue;
      s.xp = Math.min(E.yardDrillMaxXp, (s.xp ?? 0) + n);
      const l = this.levelFor(s.xp);
      if (l > (s.level ?? 0)) {
        s.hp += (l - (s.level ?? 0)) * CONFIG.troops.xp.hpPerLevel;
        s.level = l;
      }
    }
  }

  /** Town id -> soldiers home from the wars still mending: hit points missing, and the month they came home. */
  private mending = new Map<number, { hurt: number; tick: number }[]>();

  /** A soldier called up again soon after coming home hurt is not yet whole. */
  private stillHurt(s: Soldier, v: Village): void {
    const list = this.mending.get(v.id);
    if (!list || list.length === 0) return;
    const heal = CONFIG.war.campaign.homeHealPerMonth;
    // Those healed by now are forgotten; the next called up may be one still mending.
    for (let i = list.length - 1; i >= 0; i--) if (list[i].hurt - (this.sim.tick - list[i].tick) * heal <= 0) list.splice(i, 1);
    const w = list.shift();
    if (!w) return;
    s.hp = Math.max(1, s.hp - Math.ceil(w.hurt - (this.sim.tick - w.tick) * heal));
  }

  /** The most seasoned veteran at home answers the call first. */
  private enlistVeteran(s: Soldier, v: Village): void {
    const vets = this.vets.get(v.id);
    if (!vets || vets.length === 0) return;
    vets.sort((a, b) => b - a);
    s.xp = vets.shift()!;
    s.level = this.levelFor(s.xp);
    s.hp += s.level * CONFIG.troops.xp.hpPerLevel;
  }

  levelFor(xp: number): number {
    const steps = CONFIG.troops.xp.levels;
    let l = 0;
    while (l < steps.length && xp >= steps[l]) l++;
    return l;
  }

  // ------------------------------------------------------------------ command

  /** Give a leader their command traits the first time they lead men (and a second gift once seasoned). */
  giveCommand(charId: number, gift = false): void {
    const sim = this.sim;
    const ch = sim.char(charId);
    if (!ch) return;
    if (ch.command && !gift) return;
    const have = new Set(ch.command ?? []);
    const good = gift || sim.rng.chance(CONFIG.command.goodChance);
    const lean = LEAN[ch.trait] ?? {};
    const pool = COMMAND_TRAITS.filter((t) => t.good === good && !have.has(t.id));
    if (pool.length === 0) return;
    let total = 0;
    for (const t of pool) total += lean[t.id] ?? 1;
    let r = sim.rng.next() * total;
    let pick = pool[pool.length - 1];
    for (const t of pool) {
      r -= lean[t.id] ?? 1;
      if (r <= 0) {
        pick = t;
        break;
      }
    }
    ch.command = [...(ch.command ?? []), pick.id];
  }

  /** The command a soldier fights under: their best leader within reach (a leader commands themselves). */
  commandOf(s: Soldier): { fx: CommandEffects; order: number } {
    const c = this.cmdCache.get(s.id);
    if (c) return c;
    const sim = this.sim;
    const l = CONFIG.leaders;
    let best: Soldier | null = null;
    let bestRank = -1;
    for (const ld of this.leadersNow) {
      if (ld.civId !== s.civId || ld.hp <= 0 || ld.charId === null) continue;
      const rank = this.generalRank(ld.charId);
      if (ld !== s) {
        const range = (ld.leader === 'chief' ? l.chiefAuraTiles : l.heroAuraTiles) + rank * l.auraTilesPerRank;
        if (Math.abs(ld.x - s.x) > range || Math.abs(ld.y - s.y) > range || Math.hypot(ld.x - s.x, ld.y - s.y) > range) continue;
      }
      if (rank > bestRank || (rank === bestRank && ld.leader === 'chief')) {
        best = ld;
        bestRank = rank;
      }
    }
    let out: { fx: CommandEffects; order: number };
    if (!best) out = { fx: {}, order: 0 };
    else {
      const fx = effectsOf(sim.char(best.charId!).command);
      // Rank plus any head start the general's traits give toward battle order and the shield wall.
      out = { fx, order: bestRank + (fx.orderRanks ?? 0) };
    }
    this.cmdCache.set(s.id, out);
    return out;
  }

  private porkCache = new Map<number, { tick: number; share: number }>();

  /**
   * Salt pork: a nation that knows Salting and keeps pigs packs its soldiers' rations as salt pork. It goes
   * further than the same food eaten fresh at home, and men who eat meat march in better heart. Each head
   * of pigs kept salts enough for a couple of soldiers; this is the share of the nation's men in the field it covers.
   */
  porkShare(civId: number): number {
    const c = this.porkCache.get(civId);
    if (c && c.tick === this.sim.tick) return c.share;
    let share = 0;
    if (this.sim.tech.knows(civId, 'salting')) {
      let head = 0;
      for (const v of this.sim.villagesOf(civId)) for (const h of this.sim.animals.tamedOf(v)) if (h.kind === 'pig') head += h.count;
      let men = 0;
      for (const s of this.soldiers) if (s.civId === civId && s.hp > 0 && !s.leader) men++;
      share = head > 0 ? Math.min(1, (head * CONFIG.animals.porkSoldiersPerHead) / Math.max(1, men)) : 0;
    }
    this.porkCache.set(civId, { tick: this.sim.tick, share });
    return share;
  }

  /** Damage dealt, as a factor, from the soldier's general (a horse lord's riders hit harder, and so on). */
  private dealt(s: Soldier): number {
    const d = this.commandOf(s).fx.damage;
    // Men with nothing left to lose fight like it.
    const fury = s.lastStand ? CONFIG.siege.lastStand.fury : 1;
    if (!d) return fury;
    return (1 + (d.all ?? 0) + (s.leader ? 0 : d[s.kind] ?? 0)) * fury;
  }

  /** Aim added to a bowman's shot by their general. */
  private aimOf(s: Soldier): number {
    const fx = this.commandOf(s).fx;
    return (fx.hit ?? 0) + (fx.rangedHit ?? 0);
  }

  /** How readily a soldier runs (deserting hungry or unpaid, or fleeing when the chief falls), as a factor. */
  private nerve(s: Soldier, fear = false): number {
    const fx = this.commandOf(s).fx;
    // Under an unyielding leader, or making a final stand, nobody runs from fear.
    if (s.lastStand || (fear && fx.noSurrender)) return 0;
    // Fed on salt pork, men stand firmer; and veterans far firmer than raw levies.
    const pork = 1 - CONFIG.animals.porkNerve * this.porkShare(s.civId);
    const steady = 1 + CONFIG.troops.xp.moralePerLevel * (s.level ?? 0);
    return Math.max(0.05, ((1 + (fx.desert ?? 0)) * pork) / steady);
  }

  /**
   * A blow or arrow from (x, y) at a soldier: harder from the side, harder still from behind;
   * a locked shield wall turns most of what comes from the front.
   */
  private angle(x: number, y: number, foe: Soldier, arrow: boolean, by: Soldier | null): number {
    if (foe.face === undefined) return 1;
    const C = CONFIG.command;
    let a = Math.abs(Math.atan2(y - foe.y, x - foe.x) - foe.face) % (Math.PI * 2);
    if (a > Math.PI) a = Math.PI * 2 - a;
    if (a <= C.frontCone) return foe.shieldWall ? (arrow ? C.shieldArrow : C.shieldMelee) : 1;
    const flank = 1 + (by ? this.commandOf(by).fx.flank ?? 0 : 0);
    // Arrows from the side or behind still find gaps, but a volley's flanking is worth less than a charge's.
    const k = arrow ? 0.5 : 1;
    return 1 + (a >= C.rearCone ? C.rearBonus : C.sideBonus) * flank * k;
  }

  /** Each substep: swordsmen and spearmen under a seasoned general lock shields while they fight or advance on the enemy. */
  private lockShields(): void {
    const need = CONFIG.command.shieldRank;
    for (const s of this.soldiers) {
      s.shieldWall = false;
      if (s.hp <= 0 || s.routed || s.leader || s.aboard !== undefined || s.onWall !== undefined) continue;
      if (s.kind !== 'sword' && s.kind !== 'spear' && s.kind !== 'pike') continue;
      if (s.state !== 'fight' && s.state !== 'march' && s.state !== 'assault' && s.state !== 'guard') continue;
      if (this.commandOf(s).order >= need) s.shieldWall = true;
    }
  }

  /** A general's rank, from the battles they have led. */
  generalRank(charId: number | null): number {
    if (charId === null) return 0;
    const xp = this.sim.char(charId).xp ?? 0;
    return Math.min(CONFIG.leaders.maxRank, Math.floor(Math.sqrt(xp / CONFIG.leaders.xpPerRank)));
  }

  private rankHit(s: Soldier): number {
    return (s.level ?? 0) * CONFIG.troops.xp.hitPerLevel;
  }

  private rankDamage(s: Soldier): number {
    return (s.level ?? 0) * CONFIG.troops.xp.damagePerLevel;
  }

  /** Once a month: those who fought learn from it, and rise in rank; generals too. */
  private learn(): void {
    const sim = this.sim;
    const x = CONFIG.troops.xp;
    const l = CONFIG.leaders;
    const fightAt: Soldier[] = [];
    for (const s of this.soldiers) {
      if (s.hp <= 0 || !s.fought) continue;
      s.fought = false;
      fightAt.push(s);
      s.xp = (s.xp ?? 0) + x.perBattleMonth * (1 + (this.commandOf(s).fx.xp ?? 0));
    }
    for (const s of this.soldiers) {
      if (s.hp <= 0) continue;
      s.topHp = Math.max(s.topHp ?? 0, s.hp);
      // Soldiers on guard in a town of their own mend, a little each month.
      if (s.state === 'guard' && s.hp < s.topHp && !s.fought) {
        const t = this.sim.village(s.goalId);
        if (t && t.civId === s.civId && Math.hypot(t.x - s.x, t.y - s.y) < CONFIG.town.maxRadius + 3) s.hp = Math.min(s.topHp, s.hp + CONFIG.war.campaign.homeHealPerMonth);
      }
      const lv = this.levelFor(s.xp ?? 0);
      if (lv > (s.level ?? 0)) {
        s.hp += (lv - (s.level ?? 0)) * x.hpPerLevel;
        s.level = lv;
      }
      // A general learns from every month their army fights near them.
      if (s.leader && s.charId !== null) {
        const range = l.chiefAuraTiles * 2;
        if (!fightAt.some((o) => o.civId === s.civId && Math.abs(o.x - s.x) < range && Math.abs(o.y - s.y) < range)) continue;
        const ch = sim.char(s.charId);
        const before = this.generalRank(ch.id);
        ch.xp = (ch.xp ?? 0) + l.xpPerBattleMonth;
        const after = this.generalRank(ch.id);
        if (after > before && after >= 2) sim.emit({ kind: 'generalSeasoned', tick: sim.tick, civName: sim.civ(s.civId)?.name ?? '?', general: snap(ch), rank: after });
        // Seasoned enough, a general learns a second gift.
        if (after >= CONFIG.command.secondTraitRank && (ch.command?.length ?? 0) < 2) this.giveCommand(ch.id, true);
      }
    }
  }

  /** An arrow loosed from or at a ship, for drawing. */
  seaArrow(fromX: number, fromY: number, fromH: number, toX: number, toY: number, hit: boolean): void {
    this.arrows.push({ id: this.nextArrow++, fromX, fromY, fromH, toX, toY, hit, substep: this.substep });
  }

  monthly(): void {
    this.makeArms();
    this.planIntercepts();
    this.payArmies();
    this.updateNeeds();
    this.feedArmies();
    this.learn();
    this.streetFights();
    this.patrols();
    this.callTownArms();
    this.betrayals();
    this.callMilitia();
    this.reliefForTaken();
    this.foodRaids();
    this.rally();
    for (const war of this.wars) if (!war.over && !war.columns && this.sim.tick >= war.marchTick && !this.navy.planOf(war.id)) this.formColumns(war);
    this.navy.monthly();
    this.sacks.monthly();
    for (const s of this.soldiers) {
      s.prevX = s.x;
      s.prevY = s.y;
      // A chief who is no longer chief (died at home, or replaced) or a dead hero fights on as a plain soldier.
      if (s.leader && s.charId !== null) {
        const ch = this.sim.char(s.charId);
        const civ = this.sim.civ(s.civId);
        if (!ch.alive || (s.leader === 'chief' && civ?.chiefId !== ch.id)) {
          s.leader = null;
          s.charId = null;
        }
      }
    }
    this.heal();
    for (const e of this.engines) {
      e.prevX = e.x;
      e.prevY = e.y;
    }
    this.buildEngines();
    this.sim.forts.monthly();
    for (let i = 0; i < CONFIG.war.substepsPerTick; i++) this.substepAll();
    this.sieges();
    this.checkWarsOver();
    this.raiseAlarms();
    this.fallen = this.fallen.filter((f) => this.sim.tick - f.tick < 36);
  }

  /**
   * People working outside flee from a battle nearby: from enemy soldiers on
   * their land, or any fighting close by. Behind walls they shelter in town and
   * only the far work stops; without walls most of them run and hide. They
   * creep back to work over the months after the danger has passed.
   */
  private raiseAlarms(): void {
    const a = CONFIG.war.alarm;
    const r2 = a.tiles * a.tiles;
    for (const v of this.sim.villages) {
      let threat = false;
      for (const s of this.soldiers) {
        if (s.hp <= 0 || s.civId === v.civId) continue;
        if (!this.isFoe(v.civId, s.civId) && s.state !== 'fight') continue;
        const dx = s.x - v.x;
        const dy = s.y - v.y;
        if (dx * dx + dy * dy <= r2) {
          threat = true;
          break;
        }
      }
      // Shut in by siege lines: the people stay in, working only what lies inside the walls.
      const shut = this.cutOff(v);
      if (threat || shut) {
        const walled = (this.sim.forts.fortOf(v)?.level ?? 0) > 0;
        // Under siege nobody gets out to the fields at all, walls or not.
        const share = shut ? a.walledShare : this.besieged(v) ? a.besiegedShare : walled ? a.walledShare : a.openShare;
        if (v.alarm < 0.1 && v.population >= 20) this.sim.emit({ kind: 'villagersFled', tick: this.sim.tick, villageName: v.name, walled });
        v.alarm = shut ? share : Math.max(v.alarm, share);
      } else {
        v.alarm *= 1 - a.returnPerMonth;
        if (v.alarm < 0.02) v.alarm = 0;
      }
    }
  }

  /** Can this people make bows? For now: once its capital is a sizeable town. Later: the Archery technology. */
  /** Extra damage from bronze, then iron, weapons. */
  weaponBonus(civId: number): number {
    const t = this.sim.tech;
    return t.knows(civId, 'steel') ? CONFIG.tech.steelDamage : t.knows(civId, 'iron') ? CONFIG.tech.ironDamage : t.knows(civId, 'bronze') ? CONFIG.tech.bronzeDamage : 0;
  }

  /** 0 before metalworking, 1 with bronze, 2 with iron. */
  metalAge(civId: number): number {
    const t = this.sim.tech;
    return t.knows(civId, 'steel') ? 3 : t.knows(civId, 'iron') ? 2 : t.knows(civId, 'bronze') ? 1 : 0;
  }

  /** A blow or arrow landing on someone: a hero's armour takes some of it. */
  private wound(foe: Soldier, dmg: number): void {
    if (foe.leader) dmg = Math.max(1, dmg - CONFIG.leaders.armourBlock[this.metalAge(foe.civId)]);
    const taken = this.commandOf(foe).fx.taken ?? 0;
    if (taken !== 0) dmg = Math.max(1, Math.round(dmg * (1 + taken)));
    foe.hp -= dmg;
  }

  /** Extra hit points from bronze, then iron, armour. */
  armourBonus(civId: number): number {
    const t = this.sim.tech;
    return t.knows(civId, 'steel') ? CONFIG.tech.steelHp : t.knows(civId, 'iron') ? CONFIG.tech.ironHp : t.knows(civId, 'bronze') ? CONFIG.tech.bronzeHp : 0;
  }

  hasBows(civId: number): boolean {
    return this.sim.tech.knows(civId, 'archery');
  }

  private substepAll(): void {
    this.substep++;
    this.navy.substep(this.sim.tick);
    this.arrows = this.arrows.filter((a) => this.substep - a.substep < 3);
    const grid = this.buildGrid();
    this.grid = grid;
    this.leadersNow = this.soldiers.filter((s) => s.leader !== null && s.hp > 0);
    this.cmdCache.clear();
    this.lockShields();
    this.formUp();
    this.sim.forts.gates([...this.soldiers, ...this.sim.leavers.walkers()]);
    for (const s of this.soldiers) if (s.hp > 0) this.act(s, grid);
    this.towersShoot(grid);
    this.moveEngines();
    // Remove the dead.
    const dead = this.soldiers.filter((s) => s.hp <= 0);
    if (dead.length > 0) {
      this.soldiers = this.soldiers.filter((s) => s.hp > 0);
      for (const d of dead) {
        // A watchman killed is a townsman lost (they were never taken off the town's rolls).
        if (d.patrol !== undefined && d.hp > -999) {
          const pv = this.sim.village(d.patrol);
          if (pv && pv.population > 1) pv.population--;
        }
        this.died(d);
      }
    }
  }

  /** Soldiers bucketed by tile, to find nearby enemies quickly. */
  private buildGrid(): Map<number, Soldier[]> {
    const grid = new Map<number, Soldier[]>();
    const w = this.sim.world.width;
    for (const s of this.soldiers) {
      if (s.hp <= 0 || s.aboard !== undefined) continue;
      const k = Math.floor(s.y) * w + Math.floor(s.x);
      const list = grid.get(k);
      if (list) list.push(s);
      else grid.set(k, [s]);
    }
    return grid;
  }

  private nearestEnemy(s: Soldier, grid: Map<number, Soldier[]>, range: number, only?: (o: Soldier) => boolean): Soldier | null {
    const foes = this.foesMap().get(s.civId);
    if (!foes || foes.size === 0) return null;
    const w = this.sim.world.width;
    const r = Math.ceil(range);
    let best: Soldier | null = null;
    let bestD = range;
    const cx = Math.floor(s.x);
    const cy = Math.floor(s.y);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const list = grid.get((cy + dy) * w + (cx + dx));
        if (!list) continue;
        for (const o of list) {
          if (o.hp <= 0 || o.disarmed || !foes.has(o.civId)) continue;
          if (only && !only(o)) continue;
          const d = Math.hypot(o.x - s.x, o.y - s.y);
          if (d < bestD || (d === bestD && best && o.id < best.id)) {
            bestD = d;
            best = o;
          }
        }
      }
    }
    return best;
  }

  private act(s: Soldier, grid: Map<number, Soldier[]>): void {
    const sim = this.sim;
    const w = CONFIG.war;
    const war = this.wars.find((x) => x.id === s.warId);

    // At sea: the ship carries them.
    if (s.aboard !== undefined) return;

    // Raiders off a warship: in to plunder, back to the boats laden.
    if (s.raidShipId !== undefined && this.raid(s, grid)) return;

    // Disarmed: they walk back into their town and go back to being townsfolk.
    if (s.disarmed) {
      const home = sim.village(s.homeId);
      if (!home) {
        sim.leavers.wander(s.civId, s.homeId, s.x, s.y, 1, s.food ?? 0);
        s.hp = -999; // off into the wilds, not dead
        return;
      }
      if (Math.hypot(home.x + 0.5 - s.x, home.y + 0.5 - s.y) < 1) {
        if (s.patrol === undefined) home.population++;
        this.stowKit(s, home);
        s.hp = -999; // home among the townsfolk, not dead
        return;
      }
      s.state = 'return';
      s.foeId = null;
      this.marchTo(s, home);
      return;
    }

    // Sacking a town: house to house, unless someone comes at them.
    if (s.sackId !== undefined) {
      // Someone comes at them: they turn and fight it out. Otherwise, on with the plundering.
      const foe = this.nearestEnemy(s, grid, 1.2);
      if (foe && foe.foeId === s.id) s.foeId = foe.id;
      else if (this.sacks.act(s, (o, x, y) => this.moveToward(o, x, y))) return;
    }

    // War over (or our people gone, or they fled): walk home.
    if (s.patrol !== undefined && !s.routed && (!war || war.over)) {
      this.patrolStep(s);
      return;
    }
    if (!war || war.over || s.routed) {
      s.state = 'return';
      s.foeId = null;
    }

    // Archers on the walls stay up there while the town is threatened.
    if (s.onWall !== undefined && this.onWallTurn(s, war, grid)) return;

    // Reeling from a blow: no moving or striking this turn.
    if (s.stunUntil >= this.substep && s.state !== 'return') return;

    // Royal guards keep close by the royal in their charge, and fight only what comes near them.
    if (s.guardOf !== undefined && s.state !== 'return') {
      const lord = this.soldiers.find((o) => o.charId === s.guardOf && o.hp > 0);
      if (lord) {
        const R = CONFIG.royals.guardTiles;
        let foe = s.foeId !== null ? this.soldiers.find((o) => o.id === s.foeId && o.hp > 0) ?? null : null;
        if (foe && Math.hypot(foe.x - lord.x, foe.y - lord.y) > R + 1) foe = null;
        if (!foe) foe = this.nearestEnemy(lord, grid, R);
        if (!foe) {
          s.foeId = null;
          const a = (s.id * 2.399) % (Math.PI * 2);
          const tx = lord.x + Math.cos(a) * 0.7;
          const ty = lord.y + Math.sin(a) * 0.7;
          s.state = lord.state === 'fight' ? 'fight' : lord.state === 'siege' ? 'siege' : 'march';
          if (Math.hypot(tx - s.x, ty - s.y) > 0.15) this.moveToward(s, tx, ty);
          return;
        }
        s.foeId = foe.id; // the fight below takes it from here
      }
    }

    // Defending archers near a walled town go up onto the walls rather than fight in the street.
    if (war && !war.over && !s.routed && !s.lastStand && s.state !== 'return' && s.civId === war.defenderId && troop(s.kind).ranged) {
      const home = sim.village(s.goalId);
      if (home && sim.forts.fortOf(home) && Math.hypot(home.x - s.x, home.y - s.y) < CONFIG.town.maxRadius + 4 && this.climbWall(s, war, home)) return;
    }

    if (s.state !== 'return') {
      // Fight anyone close enough.
      const range = troop(s.kind).ranged ?? 0;
      const sight = range ? range + 0.5 : w.sightTiles;
      let foe = s.foeId !== null ? this.soldiers.find((o) => o.id === s.foeId && o.hp > 0) ?? null : null;
      if (foe && Math.hypot(foe.x - s.x, foe.y - s.y) > sight) foe = null;
      if (!foe) foe = this.nearestEnemy(s, grid, sight);
      // Nobody on the ground can reach a defender up on the walls with a blade.
      if (foe && foe.onWall !== undefined && !range) foe = null;
      // Arrows fly over a wooden palisade, but not through stone walls.
      if (foe && range && Math.hypot(foe.x - s.x, foe.y - s.y) >= w.archerMinRange && !this.clearShot(s.x, s.y, foe.x, foe.y)) foe = null;
      // Riders in battle order look for a man already locked in a fight, and take him in the flank or from behind.
      if ((s.kind === 'horse' || s.kind === 'knight') && !s.leader && !s.routed && this.commandOf(s).order >= CONFIG.command.orderRank) {
        const busy = (o: Soldier | null) => o !== null && o.state === 'fight' && o.foeId !== null && o.foeId !== s.id;
        if (!busy(foe)) {
          const alt = this.nearestEnemy(s, grid, CONFIG.command.flankTiles, (o) => busy(o) && o.onWall === undefined);
          if (alt) foe = alt;
        }
        if (foe && busy(foe) && foe.face !== undefined) {
          const d0 = Math.hypot(foe.x - s.x, foe.y - s.y);
          const bx = foe.x - Math.cos(foe.face) * 0.7;
          const by = foe.y - Math.sin(foe.face) * 0.7;
          if (d0 > w.reachTiles && Math.hypot(bx - s.x, by - s.y) > 0.3) {
            s.foeId = foe.id;
            s.state = 'fight';
            this.moveToward(s, bx, by);
            return;
          }
        }
      }
      s.foeId = foe ? foe.id : null;
      if (foe) {
        const d = Math.hypot(foe.x - s.x, foe.y - s.y);
        // Archers stand off and shoot; only an enemy right on top of them makes them fight hand to hand.
        if (range && d <= range && d >= w.archerMinRange) {
          s.state = 'fight';
          s.lastStrike = this.substep;
          s.face = Math.atan2(foe.y - s.y, foe.x - s.x);
          this.shoot(s.x, s.y, 0.6, foe, w.archerHit - (d / range) * w.archerFalloff + sim.heroEffects(s.civId).soldierHit + this.rankHit(s) + this.slopeHit(s, foe) + (s.drill ?? 0) + this.aimOf(s), s);
          return;
        }
        if (d <= w.reachTiles) {
          s.state = 'fight';
          s.lastStrike = this.substep;
          s.fought = true;
          if (sim.rng.chance(this.hitChance(s, foe))) {
            const extra = (s.charId !== null ? CONFIG.leaders.battle[sim.char(s.charId).trait].damage : 0) + (s.leader || s.weapon === undefined ? this.weaponBonus(s.civId) : METAL_DAMAGE()[s.weapon]) + this.rankDamage(s) + (s.edge ?? 0);
            const dmg = s.leader ? w.damage : troop(s.kind).damage;
            const counter = CONFIG.troops.counters[s.kind]?.[foe.kind] ?? 1;
            s.face = Math.atan2(foe.y - s.y, foe.x - s.x);
            this.wound(foe, Math.max(1, Math.round((sim.rng.int(dmg[0], dmg[1]) + extra) * counter * (range ? w.archerMeleeDamage : 1) * this.slope(s, foe) * this.dealt(s) * this.angle(s.x, s.y, foe, false, s))));
            foe.lastHit = this.substep;
            foe.fought = true;
            this.shaken(foe);
            this.knockBack(foe, s);
            if (foe.hp <= 0) this.felled(s, foe);
            if (war && !war.clashed) {
              war.clashed = true;
              const near = sim.nearestVillage(Math.floor(s.x), Math.floor(s.y));
              sim.emit({
                kind: 'battle',
                tick: sim.tick,
                attacker: sim.civ(war.attackerId)?.name ?? '?',
                defender: sim.civ(war.defenderId)?.name ?? '?',
                placeName: near?.name ?? 'the borderlands',
              });
            }
          }
          return;
        }
        s.state = 'fight';
        this.moveToward(s, foe.x, foe.y);
        return;
      }
    }

    // No enemy in sight.
    const goal = sim.village(s.goalId);
    if (s.state === 'return' || !goal) {
      const home = sim.village(s.homeId) ?? sim.villagesOf(s.civId)[0];
      if (!home) {
        // Nowhere left to go home to: the soldier wanders, looking for somewhere to live.
        if (!s.leader) sim.leavers.wander(s.civId, s.homeId, s.x, s.y, 1, s.food ?? 0);
        s.hp = s.leader ? 0 : -999;
        return;
      }
      s.homeId = home.id;
      s.state = 'return';
      // Across the sea from home: make for the beach and wait for a ship.
      if (this.navy.landId(s.x, s.y) !== this.navy.landOf(home)) {
        const plan = this.navy.planOf(s.warId);
        if (plan) {
          const b = this.navy.beach(plan);
          if (Math.hypot(b.x - s.x, b.y - s.y) > 1.5) this.marchTo(s, this.spot(plan.warId, plan.landX, plan.landY));
          return;
        }
        // No ships: join a town of their own people on this land, or go off into the wilds.
        const land = this.navy.landId(s.x, s.y);
        const own = sim.villagesOf(s.civId).find((v) => this.navy.landOf(v) === land);
        if (!own) {
          if (!s.leader) sim.leavers.wander(s.civId, s.homeId, s.x, s.y, 1, s.food ?? 0);
          s.hp = -999;
          return;
        }
        s.homeId = own.id;
        this.marchTo(s, own);
        return;
      }
      if (Math.hypot(home.x + 0.5 - s.x, home.y + 0.5 - s.y) < 1) {
        // The royal guard goes back to its post at the capital; everyone else back to their work.
        if (s.guardOf !== undefined) {
          const civ = sim.civ(s.civId);
          if (civ) sim.royals.give(civ, 1);
          s.hp = -999;
          return;
        }
        // The town watch never left the town's rolls.
        if (s.patrol === undefined) home.population++;
        this.stowKit(s, home);
        // Wounded, they mend at home over the months: called up again too soon, they march out still hurt.
        const hurt = (s.topHp ?? s.hp) - s.hp;
        if (hurt > 0 && !s.leader) {
          let list = this.mending.get(home.id);
          if (!list) this.mending.set(home.id, (list = []));
          list.push({ hurt, tick: this.sim.tick });
          if (list.length > 60) list.splice(0, list.length - 60);
        }
        // A veteran keeps what they learned, for the next war.
        if ((s.xp ?? 0) > 0 && !s.leader) {
          let vets = this.vets.get(home.id);
          if (!vets) this.vets.set(home.id, (vets = []));
          vets.push(s.xp!);
          if (vets.length > CONFIG.troops.xp.vetsKept) vets.sort((a, b) => b - a).length = CONFIG.troops.xp.vetsKept;
        }
        s.hp = -999; // removed quietly: they are home, not dead
        return;
      }
      this.marchTo(s, home);
      return;
    }

    // A town's own men stand at home: they meet the enemy only when it comes to them (or charge out with the rest in a last stand).
    if (s.lastStand && war && war.sally?.last) {
      this.sallyStep(s, war, goal);
      return;
    }
    if (s.townArms !== undefined) {
      const d = Math.hypot(goal.x + 0.5 - s.x, goal.y + 0.5 - s.y);
      if (d < 1.8) {
        s.state = 'guard';
        if (sim.rng.chance(0.15)) this.moveToward(s, goal.x + 0.5 + (sim.rng.next() - 0.5) * 3, goal.y + 0.5 + (sim.rng.next() - 0.5) * 3);
      } else if (!this.march(s, goal) && d < 5) s.state = 'guard';
      return;
    }

    // Mustering: the attackers gather at their capital before setting out together.
    const plan = war && s.civId === war.attackerId ? this.navy.planOf(war.id) : undefined;
    if (war && s.civId === war.attackerId && (sim.tick < war.marchTick || (plan && !this.navy.ashore(s, plan)))) {
      // Over the sea the army gathers at the port, and waits there for the ships.
      const seat = plan ? sim.village(plan.portId) : sim.village(sim.civ(s.civId)?.capitalId ?? -1);
      if (seat) {
        const d = Math.hypot(seat.x + 0.5 - s.x, seat.y + 0.5 - s.y);
        if (d < 2.5) {
          s.state = 'guard';
          if (sim.rng.chance(0.1)) this.moveToward(s, seat.x + 0.5 + (sim.rng.next() - 0.5) * 3.5, seat.y + 0.5 + (sim.rng.next() - 0.5) * 3.5);
        } else {
          s.state = 'march';
          this.marchTo(s, seat);
        }
        return;
      }
    }

    // With a second army: march on its own town, strike it, then join the main host.
    if (war && s.columnId !== undefined && s.civId === war.attackerId) {
      const col = war.columns?.find((c) => c.id === s.columnId);
      const cv = col && !col.done ? sim.village(col.goalId) : undefined;
      if (!col || col.done || !cv || cv.civId !== war.defenderId) s.columnId = undefined;
      else if (Math.hypot(cv.x + 0.5 - s.x, cv.y + 0.5 - s.y) < 2.5) this.columnStrikes(war, col, cv);
      else {
        s.state = 'march';
        this.march(s, cv);
        return;
      }
    }
    // Out with a foraging party: to the village, take what they can, and back to camp.
    // Out in the countryside: hunt and gather at the spot, then carry it home to camp.
    if (war && s.forageSpot && (!war.camp || war.over || s.foeId !== null)) s.forageSpot = undefined;
    if (war && s.forageSpot && war.camp) {
      const f = s.forageSpot;
      const tx = f.back ? war.camp.x : f.x;
      const ty = f.back ? war.camp.y : f.y;
      if (Math.hypot(tx - s.x, ty - s.y) < (f.back ? this.campRadius(war) * 0.7 : 0.8)) {
        if (f.back) s.forageSpot = undefined;
        else {
          f.back = true;
          war.campFood = (war.campFood ?? 0) + CONFIG.war.camp.countryFood * CONFIG.economy.foodEatenPerPerson / CONFIG.time.ticksPerYear;
        }
      } else {
        s.state = 'march';
        if (!this.moveToward(s, tx, ty)) s.forageSpot = undefined;
        return;
      }
    }
    if (war && s.forageId !== undefined) {
      const fv = sim.village(s.forageId);
      if (!fv || fv.civId === s.civId) s.forageId = undefined;
      else if (Math.hypot(fv.x + 0.5 - s.x, fv.y + 0.5 - s.y) < 2.2) this.coerce(war, fv);
      else {
        s.state = 'march';
        this.marchTo(s, fv);
        return;
      }
    }
    const dGoal = Math.hypot(goal.x + 0.5 - s.x, goal.y + 0.5 - s.y);
    if (war && s.civId === war.attackerId && this.campDuty(s, war, goal)) {
      // Resting in the besiegers' camp, or walking a patrol along the lines.
    } else if (war && s.civId === war.attackerId && this.holdRing(s, war, goal)) {
      // Holding a post in the ring round the town, cutting it off.
    } else if (war && s.civId === war.attackerId && (war.restUntil ?? 0) > sim.tick && war.restAt !== undefined && sim.village(war.restAt)?.civId === s.civId) {
      // Resting in the town just taken before marching on: gather in it and stay.
      const rest = sim.village(war.restAt)!;
      s.state = 'march';
      const dr = Math.hypot(rest.x + 0.5 - s.x, rest.y + 0.5 - s.y);
      if (dr > 2.5) this.marchTo(s, rest);
      else if (sim.rng.chance(0.15)) this.moveToward(s, rest.x + 0.5 + (sim.rng.next() - 0.5) * 3, rest.y + 0.5 + (sim.rng.next() - 0.5) * 3);
    } else if (war && s.civId === war.attackerId) {
      if (dGoal < 2.0) {
        s.state = 'siege';
        // Mill around the village edge.
        if (sim.rng.chance(0.3)) this.moveToward(s, goal.x + 0.5 + (sim.rng.next() - 0.5) * 2.5, goal.y + 0.5 + (sim.rng.next() - 0.5) * 2.5);
      } else if (goal.id === war.targetId && !war.rallied && dGoal < this.rallyRadius(goal)) {
        // Out of bowshot, the host waits for the stragglers and forms up, to go in together.
        s.state = 'march';
      } else {
        s.state = 'march';
        this.wallHit = null;
        const moved = this.march(s, goal);
        const hit = this.wallHit as { x: number; y: number } | null;
        if (!moved && hit) this.assault(s, war, hit.x, hit.y);
        else s.wallX = s.wallY = undefined;
      }
    } else if (war && this.intercepts.has(war.id) && !s.leader) {
      // The invaders are on the road and the defenders feel strong enough: march out and meet them.
      const p = this.intercepts.get(war.id)!;
      s.state = 'march';
      if (!this.moveToward(s, p.x, p.y)) this.march(s, goal);
    } else if (war && war.sally && s.civId === war.defenderId && (war.sally.last ? s.lastStand : !troop(s.kind).ranged && !s.leader)) {
      // Sallying out to break the siege.
      this.sallyStep(s, war, goal);
    } else if (war && troop(s.kind).ranged && this.climbWall(s, war, goal)) {
      // Archers make for the walls of the threatened town.
    } else {
      // Defenders gather at the threatened village and wait.
      if (dGoal < 1.8) {
        s.state = 'guard';
        if (sim.rng.chance(0.15)) this.moveToward(s, goal.x + 0.5 + (sim.rng.next() - 0.5) * 3, goal.y + 0.5 + (sim.rng.next() - 0.5) * 3);
      } else {
        s.state = 'march';
        // Pressed in behind friends who already hold the ground: wait there.
        if (!this.march(s, goal) && dGoal < 5) s.state = 'guard';
      }
    }
  }

  /**
   * While a walled town is invested, the army keeps to a rota: about four in
   * ten walk the siege lines on patrol, back and forth along their stretch, and
   * the rest rest in camp among the tents. The rota turns every few months, so
   * there are always soldiers walking between the camp and the lines. False
   * when this soldier is not in camp (it then holds the ring as before).
   */
  /** A soldier at a siege sees people fleeing the town close by, and runs them down. */
  private chase(s: Soldier): boolean {
    if (s.leader || (s.state !== 'siege' && s.state !== 'march')) return false;
    const p = this.sim.leavers.quarry(s);
    if (!p) return false;
    s.state = 'march';
    return this.moveToward(s, p.x, p.y);
  }

  private campDuty(s: Soldier, war: War, goal: Village): boolean {
    if (this.chase(s)) return true;
    const camp = war.camp;
    if (!camp || goal.id !== war.targetId || war.over || war.storm || war.raid) return false;
    // Only while a walled town is invested: against open ground (or walls now down) everyone attacks.
    if (!this.investing(war)) return false;
    const c = CONFIG.war.camp;
    const shift = Math.floor(this.sim.tick / c.shiftMonths);
    const onLines = !s.leader && (s.id * 7 + shift * 3) % 10 < c.linesInTen;
    if (onLines) return false;
    const R = this.campRadius(war);
    // Only once the army has arrived: not while still on the road.
    if (Math.hypot(camp.x - s.x, camp.y - s.y) > R + 14 && Math.hypot(goal.x + 0.5 - s.x, goal.y + 0.5 - s.y) > R * 2 + 14) return false;
    // A spot among the tents, changed every couple of months: they walk about the camp.
    const k = s.id * 1.618 + Math.floor((this.sim.tick + s.id) / 2) * 0.37;
    const a = (k * 2.39996) % (Math.PI * 2);
    const d = (0.25 + 0.6 * (k % 1)) * (R - 0.3);
    const px = camp.x + Math.cos(a) * d;
    const py = camp.y + Math.sin(a) * d;
    if (Math.hypot(px - s.x, py - s.y) < 0.4) {
      s.state = 'siege';
      return true;
    }
    s.state = Math.hypot(camp.x - s.x, camp.y - s.y) < R ? 'siege' : 'march';
    if (!this.moveToward(s, px, py)) {
      if (!this.march(s, goal)) return false;
    }
    return true;
  }

  /**
   * Part of a besieging army (one soldier in three) spreads out in a ring round
   * a walled town, just out of bowshot of the walls, to box it in: no food or
   * traders get through. The rest assault the walls. False for the others.
   */
  private holdRing(s: Soldier, war: War, goal: Village): boolean {
    if (this.chase(s)) return true;
    // While the town is being invested, the whole army holds the lines; once they storm, one in three stays.
    const investing = goal.id === war.targetId && this.investing(war);
    if (!investing && (s.leader || s.id % 3 !== 0)) return false;
    const fort = this.sim.forts.fortOf(goal);
    if (!fort || fort.civId === s.civId) return false;
    const cx = goal.x + 0.5;
    const cy = goal.y + 0.5;
    // Only once the army has arrived: not while still on the road.
    if (Math.hypot(cx - s.x, cy - s.y) > this.wallRadius(fort, goal) + CONFIG.siege.safeTiles + 8) return false;
    // Out of bowshot of the walls and their towers. Those walking the lines patrol back and forth along their stretch.
    const r = this.wallRadius(fort, goal) + CONFIG.siege.safeTiles;
    const patrol = investing && war.camp ? Math.sin(this.sim.tick * 0.8 + s.id) * CONFIG.war.camp.patrolArc : 0;
    const a = ((s.id * 2.39996) % (Math.PI * 2)) + patrol;
    let px = cx + Math.cos(a) * r;
    let py = cy + Math.sin(a) * r;
    // A post on water or rock moves round to the nearest dry ground.
    for (let k = 1; k < 12 && !walkable(this.sim.world, Math.floor(px), Math.floor(py)); k++) {
      const b = a + k * 0.3 * (k % 2 ? 1 : -1);
      px = cx + Math.cos(b) * r;
      py = cy + Math.sin(b) * r;
    }
    if (Math.hypot(px - s.x, py - s.y) < 0.8) {
      s.state = 'siege';
      return true;
    }
    if (patrol !== 0 && Math.hypot(px - s.x, py - s.y) < 4) {
      // Walking the patrol: still on the lines.
      s.state = 'siege';
      if (this.moveToward(s, px, py)) return true;
    }
    s.state = 'march';
    if (!this.moveToward(s, px, py)) {
      this.wallHit = null;
      if (!this.march(s, goal)) return false;
    }
    return true;
  }

  /**
   * An archer defending a walled town picks a free stretch of wall facing the
   * enemy, walks to the foot of it on the town side and climbs up. False when
   * there is no wall to man (the archer then waits with the others).
   */
  private climbWall(s: Soldier, war: War, goal: Village): boolean {
    const sim = this.sim;
    if (s.civId !== war.defenderId) return false;
    const fort = sim.forts.fortOf(goal);
    if (!fort) return false;
    const W = sim.world.width;
    const foes = this.soldiers.filter((o) => o.civId === war.attackerId && o.hp > 0 && Math.hypot(o.x - goal.x, o.y - goal.y) < CONFIG.town.maxRadius + 10);
    if (foes.length === 0) return false;
    const fx = foes.reduce((a, o) => a + o.x, 0) / foes.length;
    const fy = foes.reduce((a, o) => a + o.y, 0) / foes.length;
    let t = s.wallGoal !== undefined ? sim.forts.at(s.wallGoal % W, Math.floor(s.wallGoal / W))?.tile : undefined;
    if (!t || !mountable(t)) {
      const taken = new Set<number>();
      for (const o of this.soldiers) {
        if (o === s) continue;
        if (o.onWall !== undefined) taken.add(o.onWall);
        if (o.wallGoal !== undefined) taken.add(o.wallGoal);
      }
      let best: WallTile | undefined;
      let bd = Infinity;
      for (const c of fort.tiles) {
        if (!mountable(c) || c.gate || taken.has(c.y * W + c.x)) continue;
        if (!walkable(sim.world, c.x + c.inX, c.y + c.inY) || sim.forts.solid(c.x + c.inX, c.y + c.inY)) continue;
        const d = Math.hypot(c.x + 0.5 - fx, c.y + 0.5 - fy) + Math.hypot(c.x - s.x, c.y - s.y) * 0.3;
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
      if (!best) return false;
      t = best;
      s.wallGoal = t.y * W + t.x;
    }
    // The foot of the wall, on the town side.
    const bx = t.x + t.inX + 0.5;
    const by = t.y + t.inY + 0.5;
    if (Math.hypot(bx - s.x, by - s.y) < 0.75) {
      s.x = t.x + 0.5;
      s.y = t.y + 0.5;
      s.onWall = s.wallGoal;
      s.wallGoal = undefined;
      s.state = 'guard';
      return true;
    }
    s.state = 'march';
    if (!this.moveToward(s, bx, by)) this.march(s, goal);
    return true;
  }

  /**
   * A turn up on the walls: shoot down at the nearest enemy, from higher up and
   * so a little further. True while the archer stays up; false once they have
   * climbed down (the wall fell, or the danger is over) and act as usual.
   */
  private onWallTurn(s: Soldier, war: War | undefined, grid: Map<number, Soldier[]>): boolean {
    const sim = this.sim;
    const W = sim.world.width;
    const at = sim.forts.at(s.onWall! % W, Math.floor(s.onWall! / W));
    const down = (hurt: number) => {
      if (at) {
        s.x = at.tile.x + at.tile.inX + 0.5;
        s.y = at.tile.y + at.tile.inY + 0.5;
      }
      s.onWall = undefined;
      s.hp -= hurt;
      return false;
    };
    // The wall under them gave way: they fall.
    if (!at || at.tile.hp <= 0) return down(CONFIG.forts.fallHurt);
    // Battered down below what can be stood on: they climb down while they can.
    if (!mountable(at.tile)) return down(0);
    if (!war || war.over || s.routed || s.state === 'return') return down(0);
    if (s.stunUntil >= this.substep) return true;
    const w = CONFIG.war;
    const range = (troop(s.kind).ranged ?? 0) + CONFIG.forts.wallRangeBonus;
    const foe = this.nearestEnemy(s, grid, range);
    s.state = 'guard';
    if (!foe || foe.onWall !== undefined) {
      // Nothing in range for a while, and no enemy near at all: climb down.
      if (!this.nearestEnemy(s, grid, CONFIG.town.maxRadius + 10)) return down(0);
      return true;
    }
    const d = Math.hypot(foe.x - s.x, foe.y - s.y);
    s.foeId = foe.id;
    s.state = 'fight';
    s.lastStrike = this.substep;
    const h = at.fort.level === 2 ? 1.75 : 1.2;
    this.shoot(s.x, s.y, h, foe, w.archerHit - (d / range) * w.archerFalloff + CONFIG.forts.wallHitBonus + sim.heroEffects(s.civId).soldierHit + (s.drill ?? 0) + this.aimOf(s), s);
    return true;
  }

  /** Loose an arrow at a soldier. The shooter is a soldier, or null for a tower. */
  private shoot(x: number, y: number, h: number, foe: Soldier, chance: number, shooter: Soldier | null): void {
    const sim = this.sim;
    const w = CONFIG.war;
    // Up on the walls the battlements hide most of a defender: many arrows glance off stone.
    if (foe.onWall !== undefined) {
      const wt = sim.forts.at(foe.onWall % sim.world.width, Math.floor(foe.onWall / sim.world.width));
      chance *= 1 - (wt?.fort.level === 2 ? CONFIG.forts.stoneCover : CONFIG.forts.palisadeCover);
    }
    const hit = sim.rng.chance(Math.max(0.03, Math.min(0.9, chance)));
    // A miss lands somewhere near the target.
    const mx = hit ? 0 : (sim.rng.next() - 0.5) * 1.4;
    const my = hit ? 0 : (sim.rng.next() - 0.5) * 1.4;
    this.arrows.push({ id: this.nextArrow++, fromX: x, fromY: y, fromH: h, toX: foe.x + mx, toY: foe.y + my, hit, substep: this.substep });
    if (!hit) return;
    if (shooter) {
      const dmg = troop(shooter.kind).damage;
      this.wound(foe, Math.max(1, Math.round((sim.rng.int(dmg[0], dmg[1]) + this.rankDamage(shooter)) * (CONFIG.troops.counters[shooter.kind]?.[foe.kind] ?? 1) * this.slope(shooter, foe) * this.dealt(shooter) * this.angle(x, y, foe, true, shooter))));
      shooter.fought = true;
    } else this.wound(foe, Math.max(1, Math.round(sim.rng.int(w.arrowDamage[0], w.arrowDamage[1]) * this.angle(x, y, foe, true, null))));
    foe.fought = true;
    foe.lastHit = this.substep;
    this.shaken(foe);
    // An arrow staggers its target backward, away from the shot.
    const dx = foe.x - x;
    const dy = foe.y - y;
    const d = Math.hypot(dx, dy) || 1;
    if (foe.onWall === undefined) this.tryMove(foe, foe.x + (dx / d) * w.knockbackTiles, foe.y + (dy / d) * w.knockbackTiles);
    foe.stunUntil = this.substep + w.stunSubsteps;
    if (foe.hp <= 0 && shooter) this.felled(shooter, foe);
    else if (foe.hp <= 0 && !foe.killedBy) {
      // An arrow from a tower on the walls.
      const fw = this.wars.find((x) => x.id === foe.warId);
      const by = fw ? (fw.attackerId === foe.civId ? fw.defenderId : fw.attackerId) : this.enemyOf(foe.civId);
      if (by !== null) {
        foe.killedBy = by;
        const c = this.sim.civ(by);
        if (c) c.kills = (c.kills ?? 0) + 1;
      }
    }
  }

  /** Move a siege camp back until no part of it is within bowshot of the town's walls and towers. */
  private campOutOfRange(war: War, v: Village): void {
    const camp = war.camp;
    const fort = this.sim.forts.fortOf(v);
    if (!camp || !fort) return;
    const W = CONFIG.war;
    const reach = Math.max(W.archerRange, W.towerRange, CONFIG.troops.classes.crossbow.ranged ?? 0) + 1;
    const need = (camp.r ?? CONFIG.war.camp.radius) + reach;
    let near = Infinity;
    for (const t of fort.tiles) if (t.hp > 0) near = Math.min(near, Math.hypot(t.x + 0.5 - camp.x, t.y + 0.5 - camp.y));
    if (near >= need) return;
    const dx = camp.x - (v.x + 0.5);
    const dy = camp.y - (v.y + 0.5);
    const d = Math.hypot(dx, dy) || 1;
    const push = need - near + 0.5;
    const nx = camp.x + (dx / d) * push;
    const ny = camp.y + (dy / d) * push;
    if (!walkable(this.sim.world, Math.floor(nx), Math.floor(ny))) return;
    camp.x = nx;
    camp.y = ny;
  }

  /** The walls round a town that still stand, if any. */
  private standingFort(v: Village): Fort | undefined {
    const fort = this.sim.forts.fortOf(v);
    return fort && fort.tiles.some((t) => !t.rising && t.hp > 0) ? fort : undefined;
  }

  /** Defenders on the march to a besieged town from outside: a relief army (between the given distances). */
  private reliefCount(war: War, v: Village, from: number, to = Infinity): number {
    let n = 0;
    for (const s of this.soldiers) {
      if (s.civId !== war.defenderId || s.hp <= 0 || s.routed || s.relieving !== v.id || s.state !== 'march' || s.goalId !== v.id) continue;
      const d = Math.hypot(s.x - v.x - 0.5, s.y - v.y - 0.5);
      if (d > from && d <= to) n++;
    }
    return n;
  }

  /** How far out from a town a siege reaches: past its walls, the besiegers' lines and their camp. */
  private siegeReach(v: Village): number {
    const fort = this.standingFort(v);
    return fort ? this.wallRadius(fort, v) + CONFIG.siege.safeTiles + CONFIG.war.camp.radiusMax + 4 : CONFIG.town.maxRadius + 12;
  }

  /** How far a town's walls reach from its square. */
  /** The ring the besiegers hold round a walled town (out of bowshot of its walls), or null if it has none. */
  siegeRing(v: Village): { r: number } | null {
    const fort = this.sim.forts.fortOf(v);
    if (!fort) return null;
    return { r: this.wallRadius(fort, v) + CONFIG.siege.safeTiles };
  }

  private wallRadius(fort: Fort, v: Village): number {
    let r = 0;
    for (const t of fort.tiles) r = Math.max(r, Math.hypot(t.x + 0.5 - (v.x + 0.5), t.y + 0.5 - (v.y + 0.5)));
    return r;
  }

  /** A town shut in by closed siege lines: nothing gets in or out. */
  cutOff(v: Village): boolean {
    return this.wars.some((w) => !w.over && w.targetId === v.id && (w.lines ?? 0) >= 1);
  }

  /** A town that has given up: it opens its gates, and the attackers have only to march in and hold its square. */
  private yieldTown(war: War, v: Village, why: string): void {
    if (war.yielded !== undefined) return;
    const sim = this.sim;
    const Y = CONFIG.siege.yielding;
    war.yielded = why;
    war.yieldedAt = sim.tick;
    // No more waiting outside: the whole host goes in together to take the square.
    war.rallied = true;
    const foe = sim.civ(war.attackerId)?.name ?? 'the enemy';
    // The garrison lays down its arms and goes back among the townsfolk; its captains are kept for ransom.
    const reach = CONFIG.town.maxRadius + 6;
    let laid = 0;
    const taken: string[] = [];
    const civ = sim.civ(war.defenderId);
    for (const s of this.soldiers) {
      if (s.civId !== war.defenderId || s.hp <= 0 || s.relieving !== undefined || s.disarmed) continue;
      if (Math.hypot(v.x + 0.5 - s.x, v.y + 0.5 - s.y) > reach) continue;
      if (s.charId !== undefined && s.charId !== null) {
        if (!civ || civ.chiefId === s.charId) continue; // a ruler does not hand over their sword
        // Led off under guard, to be ransomed.
        sim.bandits.takePrisoner(war.attackerId, s.charId, war.defenderId, s.homeId);
        const ch = sim.char(s.charId);
        taken.push(`${ch.name} ${ch.family}`);
        s.hp = -999; // a prisoner, not dead
        continue;
      }
      laid++;
      s.disarmed = true;
      s.homeId = v.id;
      s.foeId = null;
    }
    // Those who fear the conquerors try to slip away before they march in: to a town of their own people, or into the wilds.
    const before = v.population;
    const fleeing = Math.min(Math.floor(v.population * Y.fleeShare + sim.rng.next()), Math.max(0, v.population - 1));
    if (fleeing > 0) {
      let to: Village | null = null;
      let best = Infinity;
      for (const o of sim.villagesOf(war.defenderId)) {
        if (o === v || this.besieged(o)) continue;
        const d = Math.hypot(o.x - v.x, o.y - v.y);
        if (d < best) {
          best = d;
          to = o;
        }
      }
      v.population -= fleeing;
      sim.leavers.send(v, to, fleeing, 'deserting', before);
    }
    sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${v.name}, ${why}, opened its gates to the soldiers of ${foe}${laid > 0 ? `, and its ${laid} defenders laid down their arms` : ''}.${taken.length > 0 ? ` ${listNames(taken)} ${taken.length === 1 ? 'was' : 'were'} held for ransom.` : ''}${fleeing > 0 ? ` ${fleeing} townsfolk tried to slip away before the soldiers marched in.` : ''}` });
  }

  /** Has this town given up and opened its gates? */
  yielded(v: Village): boolean {
    return this.wars.some((w) => !w.over && w.targetId === v.id && w.yielded !== undefined);
  }

  /**
   * A besieged town gives up before it is starved or worn away to nothing: when it has lost too many
   * of its people, or has gone hungry for months, and no army is on the road to relieve it.
   */
  private surrender(war: War, v: Village, reach: number, ringers: number, garrison: Soldier[]): boolean {
    const S = CONFIG.siege;
    // A town gives itself up only to an army at its gates.
    if (ringers < 3) return false;
    const from = war.siegeFromPop ?? v.population;
    const relief = this.reliefCount(war, v, reach) > 0;
    const worn = v.population < from * (relief ? S.surrenderShareRelief : S.surrenderShare);
    const starving = (war.starving ?? 0) >= (relief ? S.surrenderStarveRelief : S.surrenderStarveMonths);
    if (!worn && !starving) return false;
    // Only when victory is all but impossible: too few defenders left to hope of holding.
    if (garrison.length >= ringers * S.hopelessRatio) return false;
    if (this.unyielding(war, v, garrison)) return false;
    if (!this.sim.rng.chance(this.yieldOdds(garrison))) return false;
    const why = starving ? 'with its granaries empty' : `having lost ${from - v.population} of its ${from} people`;
    this.yieldTown(war, v, `${why}${relief ? '' : ' and no help coming'}`);
    return false;
  }

  /** The monthly chance a hopeless garrison gives in: veterans hold on far longer than raw levies. */
  private yieldOdds(garrison: Soldier[]): number {
    const S = CONFIG.siege;
    const rank = garrison.length ? garrison.reduce((n, s) => n + (s.level ?? 0), 0) / garrison.length : 0;
    return S.yieldChance / (1 + S.levelSteadies * rank);
  }

  /**
   * True when a besieged town will never ask for terms: its lord or hero (or, in the seat, its King or Queen),
   * or a leader among its defenders, is unyielding.
   */
  unyielding(war: War, v: Village, garrison: Soldier[]): boolean {
    const sim = this.sim;
    if (garrison.some((s) => s.hp > 0 && this.commandOf(s).fx.noSurrender)) return true;
    const civ = sim.civ(war.defenderId);
    const keepers = [sim.lords.heroOf(v), sim.governors.person(v), civ && civ.capitalId === v.id ? sim.char(civ.chiefId) : null];
    for (const c of keepers) {
      if (!c || !c.alive || c.captive) continue;
      // A lord who has never led men shows what kind of commander they are the first time it matters.
      if (!c.command) this.giveCommand(c.id);
      if (effectsOf(c.command).noSurrender) return true;
    }
    return false;
  }

  /**
   * A town is besieged, and its ruler must decide whether to try to save it. They weigh what the town
   * is worth to the realm against what they can raise from their other towns and the besiegers' numbers:
   * a big or important town is worth an army, a small one may be left to its fate, and no ruler marches
   * men to certain death. They weigh it again every few months while the siege lasts.
   */
  private relieve(war: War, v: Village, besiegers: number, reach: number): void {
    const sim = this.sim;
    const S = CONFIG.siege;
    const civ = sim.civ(war.defenderId);
    if (!civ) return;
    if (war.reliefAt !== undefined && sim.tick - war.reliefAt < S.reliefReviewMonths) return;
    war.reliefAt = sim.tick;
    const capital = sim.village(civ.capitalId);
    const ruler = sim.char(civ.chiefId);
    const trait = ruler?.alive ? ruler.trait : undefined;
    const who = ruler?.alive ? `${ruler.name} of ${civ.name}` : `The lords of ${civ.name}`;
    const seat = capital && capital !== v ? capital.name : 'the other towns';
    const inField = this.reliefCount(war, v, reach);
    const garrison = this.soldiers.filter((s) => s.civId === civ.id && s.hp > 0 && Math.hypot(s.x - v.x - 0.5, s.y - v.y - 0.5) <= reach).length;
    // An army already on the road, or a garrison strong enough to break out by itself: let them do their work.
    if (inField >= besiegers * S.reliefOdds || garrison >= besiegers * CONFIG.war.sallyStrongRatio) return;
    // What the town is worth: its people's share of the realm, its size, whether it is the seat. A kind ruler values its people more.
    const share = v.population / Math.max(1, this.strength(civ));
    const worthy = capital === v || v.population >= S.reliefWorthPeople || share >= S.reliefWorthShare * (trait === 'kind' ? 0.5 : 1);
    // How many the rest of the realm could send.
    const land = this.navy.landOf(v);
    let avail = 0;
    for (const o of sim.villagesOf(civ.id)) {
      if (o === v || o.population < CONFIG.war.minVillageToRaise || this.navy.landOf(o) !== land) continue;
      avail += Math.max(0, Math.floor(o.population * S.reliefShare * sim.loyalty.compliance(o)) - this.soldiers.filter((s) => s.homeId === o.id).length);
    }
    const room = CONFIG.war.maxSoldiersPerCiv - this.soldiersOf(civ.id).length;
    avail = Math.min(avail, room);
    // With a relief army coming, the garrison will sally out to meet it: they count too. But the army
    // that marches must be worth the name: a handful of levies would only be cut down on the road.
    const fresh = avail + inField;
    avail = fresh >= besiegers * S.reliefOdds * 0.5 ? fresh + garrison : 0;
    // The brave and the cruel will chance worse odds; a fool may not think it through at all.
    const odds = S.reliefOdds * (trait === 'brave' || trait === 'cruel' ? 0.75 : 1);
    const heed = trait !== 'foolish' || war.relief === 'sent' || sim.rng.chance(0.5);
    const hopeful = avail >= besiegers * odds;
    if (worthy && hopeful && heed) {
      const need = Math.ceil(besiegers * S.reliefOutnumber) - inField;
      const before = this.nextId;
      const raised = need > 0 ? this.raise(war, civ.id, S.reliefShare, need, v) : 0;
      for (const s of this.soldiers) if (s.id >= before) s.relieving = v.id;
      if (raised > 0) {
        sim.emit({ kind: 'roadNews', tick: sim.tick, text: war.relief === 'sent'
          ? `${v.name} still held out against ${besiegers} besiegers. ${who} called up ${raised} more men to break the siege.`
          : `Word reached ${seat} that ${v.name} was besieged by ${besiegers} men. ${who} judged it worth saving, and called up ${raised} men from across the realm to march to its relief.` });
        war.relief = 'sent';
        return;
      }
    }
    // Help already sent and spent: the ruler does not take back the word given. Said once is enough.
    if (war.relief) return;
    war.relief = 'abandoned';
    const why = !worthy
      ? `judged it not worth the cost of an army`
      : !heed
        ? `could not be roused to act`
        : room <= 0
          ? `had no more men to send, with the whole army already ${garrison > besiegers / 2 ? `shut up inside its walls` : 'in the field'}`
          : `could not raise enough men against ${besiegers} besiegers`;
    sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${v.name} was besieged, but ${who} ${why}, and left it to hold out alone.` });
  }

  /** Still investing a walled town: not yet storming it. */
  investing(war: War): boolean {
    // Once the town has opened its gates there is nothing to invest: the army marches in.
    if (war.over || war.storm || war.raid || war.yielded !== undefined) return false;
    const v = this.sim.village(war.targetId);
    return !!v && !!this.standingFort(v);
  }

  /** The besiegers' lines round a walled town, for drawing: centre, radius and how far they are dug. */
  siegeLines(war: War): { x: number; y: number; r: number; built: number } | null {
    if (war.over || !war.lines) return null;
    const v = this.sim.village(war.targetId);
    const fort = v ? this.sim.forts.fortOf(v) : undefined;
    if (!v || !fort) return null;
    return { x: v.x + 0.5, y: v.y + 0.5, r: this.wallRadius(fort, v) + CONFIG.siege.safeTiles - 0.8, built: war.lines };
  }

  /**
   * A month of investing a walled town: the soldiers dig lines round it and build engines.
   * They storm once a breach is open, the engines are ready, the garrison is too weak to hold,
   * or they have waited long enough.
   */
  private invest(war: War, v: Village, fort: Fort, ringers: number, garrison: number): void {
    const sim = this.sim;
    const S = CONFIG.siege;
    war.investMonths = (war.investMonths ?? 0) + 1;
    const r = this.wallRadius(fort, v) + S.safeTiles;
    const linesWork = 2 * Math.PI * r * S.linesWorkPerTile;
    const share = (war.lines ?? 0) >= 1 ? 1 : S.engineShare;
    const before = war.lines ?? 0;
    war.lines = Math.min(1, before + (ringers * (1 - share)) / linesWork);
    const atk = sim.civ(war.attackerId)?.name ?? '?';
    if (before < 1 && war.lines >= 1) sim.emit({ kind: 'roadNews', tick: sim.tick, text: `The army of ${atk} closed its siege lines round ${v.name}. Nothing could get in or out.` });
    war.engineWork = (war.engineWork ?? 0) + ringers * share;
    // Engines, in order: a ram for the gate, siege towers for the walls, then catapults if they know how.
    const mine = this.engines.filter((e) => e.warId === war.id);
    const count = (k: Engine['kind']) => mine.filter((e) => e.kind === k).length;
    const hasGate = fort.tiles.some((t) => t.gate && t.hp > 0);
    let next: Engine['kind'] | null = null;
    // Against stone, catapults come first if they know how: rams and towers do little to a stone wall.
    const catapults = sim.tech.knows(war.attackerId, 'siegeEngines') && count('catapult') < S.maxCatapults;
    if (catapults && fort.level >= 2 && count('catapult') < 1) next = 'catapult';
    else if (hasGate && count('ram') < S.maxRams) next = 'ram';
    else if (catapults && fort.level >= 2) next = 'catapult';
    else if (count('tower') < S.maxTowers) next = 'tower';
    else if (catapults) next = 'catapult';
    const cost = next === 'ram' ? S.ramWork : next === 'tower' ? S.towerWork : S.catapultWork;
    if (next && war.engineWork >= cost && war.camp) {
      war.engineWork -= cost;
      const t = this.nearestWallTile(fort, war.camp.x, war.camp.y, next === 'ram' ? (w) => w.gate : (w) => !w.gate && !w.tower && !w.corner);
      if (t) {
        const cx = war.camp.x;
        const cy = war.camp.y;
        this.engines.push({ id: this.nextId++, warId: war.id, civId: war.attackerId, kind: next, parked: next !== 'catapult', x: cx, y: cy, prevX: cx, prevY: cy, tx: t.x, ty: t.y, docked: false, lastStrike: -99, doneFor: 0 });
        const told = `${next}${v.id}`;
        if (!war.told.includes(told)) {
          war.told.push(told);
          sim.emit({ kind: 'siegeEngine', tick: sim.tick, villageName: v.name, attacker: atk, engine: next });
        }
      }
    }
    // Time to storm?
    const breached = fort.tiles.some((t) => !t.rising && t.hp <= 0);
    const ready = (!hasGate || count('ram') >= S.maxRams) && count('tower') >= 1;
    const weak = ringers >= Math.max(6, garrison * S.stormOutnumber);
    // Only with men enough for it: a breach evens the odds, engines help, but nobody storms a stronger garrison
    // just because they are tired of waiting (they keep starving it out instead).
    const why = breached && ringers >= garrison * S.breachStormRatio ? 'through the breach'
      : ready && ringers >= garrison * S.engineStormRatio ? 'with rams and siege towers'
      : weak ? 'with ladders against the few defenders left'
      : war.investMonths >= S.maxInvestMonths && ringers >= garrison * S.tiredStormRatio ? 'tired of waiting' : null;
    if (!why) return;
    war.storm = true;
    for (const e of this.engines) if (e.warId === war.id) e.parked = false;
    sim.emit({ kind: 'roadNews', tick: sim.tick, text: `After ${war.investMonths} months of siege, the army of ${atk} stormed the walls of ${v.name}, ${why}.` });
  }

  private nearestWallTile(fort: Fort, x: number, y: number, pick: (t: WallTile) => boolean): WallTile | null {
    let best: WallTile | null = null;
    let bd = Infinity;
    for (const t of fort.tiles) {
      if (t.hp <= 0 || !pick(t)) continue;
      const d = Math.hypot(t.x + 0.5 - x, t.y + 0.5 - y);
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    return best;
  }

  /** Besiegers who have been stuck at the walls a while build a ram, and for stone walls a siege tower. */
  private buildEngines(): void {
    const sim = this.sim;
    const f = CONFIG.forts;
    for (const war of this.wars) {
      if (war.over) continue;
      const at = this.soldiers.filter((s) => s.warId === war.id && s.civId === war.attackerId && s.state === 'assault');
      if (at.length === 0) continue;
      war.assaultMonths++;
      const v = sim.village(war.targetId);
      const fort = v ? sim.forts.fortOf(v) : undefined;
      if (!v || !fort) continue;
      const tiles = fort.tiles;
      const cx = at.reduce((a, s) => a + s.x, 0) / at.length;
      const cy = at.reduce((a, s) => a + s.y, 0) / at.length;
      const mine = this.engines.filter((e) => e.warId === war.id);
      const nearest = (pick: (t: WallTile) => boolean) => {
        let best: WallTile | null = null;
        let bd = Infinity;
        for (const t of tiles) {
          if (t.hp <= 0 || !pick(t)) continue;
          const d = Math.hypot(t.x + 0.5 - cx, t.y + 0.5 - cy);
          if (d < bd) {
            bd = d;
            best = t;
          }
        }
        return best;
      };
      const add = (kind: 'ram' | 'tower', t: { x: number; y: number }) => {
        this.engines.push({ id: this.nextId++, warId: war.id, civId: war.attackerId, kind, x: cx, y: cy, prevX: cx, prevY: cy, tx: t.x, ty: t.y, docked: false, lastStrike: -99, doneFor: 0 });
        const told = `${kind}${v.id}`;
        if (war.told.includes(told)) return;
        war.told.push(told);
        sim.emit({ kind: 'siegeEngine', tick: sim.tick, villageName: v.name, attacker: sim.civ(war.attackerId)?.name ?? '?', engine: kind });
      };
      if (war.assaultMonths >= f.ramAfterMonths && !mine.some((e) => e.kind === 'ram')) {
        const gate = nearest((t) => t.gate);
        if (gate) add('ram', gate);
      }
      if (fort.level === 2 && war.assaultMonths >= f.siegeTowerAfterMonths && !mine.some((e) => e.kind === 'tower')) {
        const wall = nearest((t) => !t.gate && !t.tower && !t.corner);
        if (wall) add('tower', wall);
      }
    }
  }

  /** Engines roll up to their wall. A ram pounds its gate; a siege tower lowers its bridge and opens the wall. */
  private moveEngines(): void {
    const sim = this.sim;
    const f = CONFIG.forts;
    for (const e of this.engines) {
      const war = this.wars.find((w) => w.id === e.warId);
      if (e.parked && war && !war.over) continue; // waiting at the camp for the storm
      let wt = sim.forts.at(e.tx, e.ty);
      // A catapult whose stretch of wall is down turns on the next.
      if (e.kind === 'catapult' && war && !war.over && (!wt || wt.tile.hp <= 0)) {
        const v = sim.village(war.targetId);
        const fort = v ? sim.forts.fortOf(v) : undefined;
        const t = fort ? this.nearestWallTile(fort, e.x, e.y, (w) => !w.gate) : null;
        if (t) {
          e.tx = t.x;
          e.ty = t.y;
          wt = sim.forts.at(t.x, t.y);
        }
      }
      if (!war || war.over || !wt || wt.tile.hp <= 0) {
        e.doneFor++;
        continue;
      }
      const gx = e.tx + 0.5;
      const gy = e.ty + 0.5;
      const d = Math.hypot(gx - e.x, gy - e.y);
      const stop = e.kind === 'catapult' ? CONFIG.siege.catapultRange : 1.0;
      if (d > stop) {
        e.docked = false;
        const step = Math.min(f.engineTilesPerSubstep, d - stop + 0.05);
        const nx = e.x + ((gx - e.x) / d) * step;
        const ny = e.y + ((gy - e.y) / d) * step;
        if (walkable(sim.world, Math.floor(nx), Math.floor(ny)) && !sim.forts.solid(Math.floor(nx), Math.floor(ny))) {
          e.x = nx;
          e.y = ny;
        } else e.doneFor++; // stuck against something: it is abandoned after a while
        continue;
      }
      e.docked = true;
      if (e.kind === 'catapult') {
        // A stone lobbed at the wall from beyond bowshot.
        const S = CONFIG.siege;
        e.lastStrike = this.substep;
        const hit = sim.rng.chance(S.catapultHit);
        const mx = hit ? 0 : (sim.rng.next() - 0.5) * 2;
        const my = hit ? 0 : (sim.rng.next() - 0.5) * 2;
        this.arrows.push({ id: this.nextArrow++, fromX: e.x, fromY: e.y, fromH: 0.8, toX: gx + mx, toY: gy + my, hit, substep: this.substep, rock: true });
        if (hit && sim.forts.damage(wt.tile, sim.rng.int(S.catapultDamage[0], S.catapultDamage[1]))) this.breach(war, war.targetId, wt.tile.gate, wt.fort.level === 2);
      } else if (e.kind === 'ram') {
        e.lastStrike = this.substep;
        if (sim.forts.damage(wt.tile, f.ramDamage)) this.breach(war, war.targetId, wt.tile.gate, wt.fort.level === 2);
      } else if (++e.doneFor >= f.siegeTowerDockSubsteps) {
        // The bridge is down: the wall here no longer holds anyone back.
        if (sim.forts.damage(wt.tile, wt.tile.hp)) this.breach(war, war.targetId, false, true);
      }
    }
    this.engines = this.engines.filter((e) => e.doneFor < f.engineLingerSubsteps);
  }

  private breach(war: War, villageId: number, gate: boolean, stone: boolean): void {
    const sim = this.sim;
    const v = sim.village(villageId);
    if (!v || war.breached.includes(v.id)) return;
    war.breached.push(v.id);
    sim.emit({ kind: 'wallBreached', tick: sim.tick, villageName: v.name, attacker: sim.civ(war.attackerId)?.name ?? '?', gate, stone });
  }

  /** No standing stone wall (or shut stone gate) between two points? */
  private clearShot(x0: number, y0: number, x1: number, y1: number): boolean {
    const forts = this.sim.forts;
    const d = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.ceil(d / 0.25);
    const sx = Math.floor(x0);
    const sy = Math.floor(y0);
    const ex = Math.floor(x1);
    const ey = Math.floor(y1);
    for (let i = 1; i < n; i++) {
      const tx = Math.floor(x0 + ((x1 - x0) * i) / n);
      const ty = Math.floor(y0 + ((y1 - y0) * i) / n);
      if ((tx === sx && ty === sy) || (tx === ex && ty === ey)) continue;
      const w = forts.at(tx, ty);
      if (w && w.fort.level === 2 && w.tile.hp > 0 && !(w.tile.gate && w.tile.open >= 1)) return false;
    }
    return true;
  }

  /** Towers on a besieged town's walls shoot at enemies in range. */
  private towersShoot(grid: Map<number, Soldier[]>): void {
    const sim = this.sim;
    const w = CONFIG.war;
    for (const war of this.wars) {
      if (war.over) continue;
      const v = sim.village(war.targetId);
      const fort = v ? sim.forts.fortOf(v) : undefined;
      if (!v || !fort || !fort.towers) continue;
      for (const t of fort.tiles) {
        if (!t.tower || !mountable(t)) continue; // an unfinished tower has no one up top
        const probe = { x: t.x + 0.5, y: t.y + 0.5, civId: v.civId } as Soldier;
        const foe = this.nearestEnemy(probe, grid, w.towerRange);
        if (!foe || foe.civId !== war.attackerId) continue;
        this.shoot(probe.x, probe.y, fort.level === 2 ? 1.6 : 1.4, foe, w.towerHit, null);
      }
    }
  }

  /** Batter an enemy gate or wall standing in the way. */
  private assault(s: Soldier, war: War, tx: number, ty: number): void {
    const sim = this.sim;
    const w = sim.forts.at(tx, ty);
    if (!w) return;
    // Our own gate: wait for it to open.
    if (w.fort.civId === s.civId) return;
    s.state = 'assault';
    s.wallX = tx + 0.5;
    s.wallY = ty + 0.5;
    s.lastStrike = this.substep;
    const f = CONFIG.forts;
    const blow = sim.rng.int(CONFIG.war.damage[0], CONFIG.war.damage[1]) * f.soldierWallDamage * (1 + (this.commandOf(s).fx.walls ?? 0));
    if (sim.forts.damage(w.tile, blow)) this.breach(war, war.targetId, w.tile.gate, w.fort.level === 2);
  }

  /** Is an army at war with this village's people trying to take it? */
  besieged(v: Village): boolean {
    return this.wars.some((w) => !w.over && w.targetId === v.id);
  }

  /** Any army of a war is marching on or besieging this town: the main host, or a second army split off against it. */
  underAttack(v: Village): boolean {
    return this.wars.some((w) => !w.over && (w.targetId === v.id || (w.columns ?? []).some((c) => !c.done && c.goalId === v.id)));
  }

  /** A blow pushes the soldier back a little and leaves them reeling. */
  private knockBack(s: Soldier, from: Soldier): void {
    const w = CONFIG.war;
    if (s.onWall !== undefined) {
      s.stunUntil = this.substep + w.stunSubsteps;
      return;
    }
    // A hero in armour often stands the blow.
    if (s.leader && this.sim.rng.chance(CONFIG.leaders.armourKnockback)) return;
    const dx = s.x - from.x;
    const dy = s.y - from.y;
    const d = Math.hypot(dx, dy) || 1;
    // A shield wall pushes: the men it strikes are driven further back.
    const k = w.knockbackTiles * (from.shieldWall ? CONFIG.command.shieldKnock : 1);
    this.tryMove(s, s.x + (dx / d) * k, s.y + (dy / d) * k);
    s.stunUntil = this.substep + w.stunSubsteps;
  }

  /** Step toward a point, if the land there can be walked on. */
  private moveToward(s: Soldier, tx: number, ty: number): boolean {
    // On the road between towns, armies keep a marching pace; in the fight they move at fighting pace.
    // Never more than most of a tile at a step, so nobody slips through a wall.
    const marching = s.state === 'march' || s.state === 'return';
    // A column on the march goes faster on a road: most of all on a paved one.
    const road = marching ? this.sim.trade.roadSpeed(s.x, s.y) : 1;
    const onRoad = road >= CONFIG.roads.pavedSpeed ? CONFIG.roads.marchSpeed : road > 1 ? (1 + CONFIG.roads.marchSpeed) / 2 : 1;
    const cmd = this.commandOf(s).fx.pace;
    const pace = 1 + (cmd ? (cmd.all ?? 0) + (s.leader ? 0 : cmd[s.kind] ?? 0) : 0);
    const step = Math.min(0.9, CONFIG.war.moveTilesPerSubstep * (marching ? CONFIG.war.marchPace * onRoad : 1) * (s.leader ? 1 : troop(s.kind).pace) * pace * (s.shieldWall ? CONFIG.command.shieldPace : 1));
    const dx = tx - s.x;
    const dy = ty - s.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.05) return true;
    const ux = dx / d;
    const uy = dy / d;
    // Facing the way they go (a soldier backing off in a fight keeps facing the foe).
    if (!(s.state === 'fight' && s.foeId !== null)) s.face = Math.atan2(uy, ux);
    // Climbing is slow going; downhill is no faster than the flat.
    const climb = elevationAt(this.sim.world, s.x + ux * 0.6, s.y + uy * 0.6) - elevationAt(this.sim.world, s.x, s.y);
    const len = Math.min(step * (climb > 0 ? Math.max(0.4, 1 - climb * CONFIG.terrain.climbCost) : 1), d);
    if (this.tryMove(s, s.x + ux * len, s.y + uy * len)) return true;
    // Someone is in the way, or the land is blocked: try to slip round it, left or right.
    const side = s.id % 2 === 0 ? 1 : -1;
    for (const turn of [0.6, -0.6, 1.2, -1.2, 1.6, -1.6]) {
      const a = turn * side;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      const rx = ux * c - uy * sn;
      const ry = ux * sn + uy * c;
      if (this.tryMove(s, s.x + rx * len * 0.7, s.y + ry * len * 0.7)) return true;
    }
    return false;
  }

  /**
   * Each soldier has a body: a step that would bring them closer to someone
   * already within arm's width is refused. Stepping away is always allowed,
   * so a crowd that starts bunched up can spread out.
   */
  private bumps(s: Soldier, nx: number, ny: number): boolean {
    const body = CONFIG.war.bodyTiles;
    const w = this.sim.world.width;
    const cx = Math.floor(nx);
    const cy = Math.floor(ny);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const list = this.grid.get((cy + dy) * w + (cx + dx));
        if (!list) continue;
        for (const o of list) {
          if (o === s || o.hp <= 0 || o.state === 'return') continue;
          const dNew = Math.hypot(o.x - nx, o.y - ny);
          if (dNew < body && dNew < Math.hypot(o.x - s.x, o.y - s.y)) return true;
        }
      }
    }
    return false;
  }

  /**
   * Move to a point if the land is walkable and nobody is standing there.
   * Soldiers walking home slip through, so a crowd can always clear the field.
   */
  private tryMove(s: Soldier, nx: number, ny: number): boolean {
    const world = this.sim.world;
    const tx = Math.floor(nx);
    const ty = Math.floor(ny);
    if (!walkable(world, tx, ty)) return false;
    const from = Math.floor(s.y) * world.width + Math.floor(s.x);
    const to = ty * world.width + tx;
    if (from !== to && this.sim.forts.blocks(s.civId, tx, ty)) {
      this.wallHit = { x: tx, y: ty };
      return false;
    }
    if (s.state !== 'return' && this.bumps(s, nx, ny)) return false;
    if (from !== to) {
      const a = this.grid.get(from);
      if (a) {
        const i = a.indexOf(s);
        if (i >= 0) a.splice(i, 1);
      }
      const b = this.grid.get(to);
      if (b) b.push(s);
      else this.grid.set(to, [s]);
    }
    s.x = nx;
    s.y = ny;
    return true;
  }

  /**
   * Armies on the march keep ranks: the soldier furthest along leads, the
   * rest take places in rows behind, spears in front and archers at the back,
   * chiefs and heroes in the middle of the second row. Ranks break as soon as
   * the fighting starts.
   */
  private formUp(): void {
    const f = CONFIG.war;
    const W = this.sim.world.width;
    const groups = new Map<string, Soldier[]>();
    for (const s of this.soldiers) {
      s.slotX = s.slotY = undefined;
      s.anchor = s.wait = false;
      if (s.hp <= 0 || s.state !== 'march' || s.routed || s.aboard !== undefined) continue;
      const k = `${s.warId}:${s.civId}:${s.goalId}`;
      const g = groups.get(k);
      if (g) g.push(s);
      else groups.set(k, [s]);
    }
    for (const g of groups.values()) {
      if (g.length < f.formationMin) continue;
      const goal = this.sim.village(g[0].goalId);
      if (!goal) continue;
      const field = this.fieldFor(goal, g[0].civId);
      const at = (s: Soldier) => field[Math.floor(s.y) * W + Math.floor(s.x)];
      // The one furthest along leads.
      let lead = g[0];
      for (const s of g) {
        const a = at(s);
        const b = at(lead);
        if (a >= 0 && (b < 0 || a < b || (a === b && s.id < lead.id))) lead = s;
      }
      // Which way is forward: down the march map from the leader.
      const lx = Math.floor(lead.x);
      const ly = Math.floor(lead.y);
      let fx = goal.x + 0.5 - lead.x;
      let fy = goal.y + 0.5 - lead.y;
      let best = at(lead);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const v = field[(ly + dy) * W + (lx + dx)];
        if (v >= 0 && v < best) {
          best = v;
          fx = dx;
          fy = dy;
        }
      }
      // Close to the target the ranks break up to surround it.
      if (Math.hypot(goal.x + 0.5 - lead.x, goal.y + 0.5 - lead.y) < f.formationBreakTiles) continue;
      const fl = Math.hypot(fx, fy) || 1;
      fx /= fl;
      fy /= fl;
      // Ranks: spears first, leaders in the middle, archers behind. Only those close behind the leader
      // form up with it: stragglers and fresh levies far back on the road catch up on their own, and the
      // column does not stand waiting for them.
      let rest = g.filter((s) => s !== lead && at(s) >= 0 && at(s) - at(lead) <= f.formationReachTiles);
      const order = (s: Soldier) => (s.leader ? 1 : troop(s.kind).ranged ? 2 : 0);
      rest.sort((a, b) => order(a) - order(b) || a.id - b.id);
      const width = Math.max(3, Math.min(f.formationMaxWidth, Math.ceil(Math.sqrt(g.length) * 1.4)));
      const sp = f.formationSpacing;
      // A seasoned general draws the host up in battle order: foot in the middle, riders out on both wings.
      let orderOf = 0;
      for (const s of g) if (s.leader) orderOf = Math.max(orderOf, this.commandOf(s).order);
      const wings: Soldier[] = orderOf >= CONFIG.command.orderRank ? rest.filter((s) => s.kind === 'horse' || s.kind === 'knight') : [];
      if (wings.length > 0) rest = rest.filter((s) => s.kind !== 'horse' && s.kind !== 'knight');
      const slots: [number, number, Soldier][] = [];
      for (let i = 0; i < rest.length; i++) {
        const slot = i + 1; // the leader holds slot 0, front middle
        slots.push([Math.floor(slot / width), (slot % width) - (width - 1) / 2, rest[i]]);
      }
      wings.forEach((s, k) => {
        const side = k % 2 === 0 ? 1 : -1;
        const j = Math.floor(k / 2);
        slots.push([Math.floor(j / 2), side * ((width - 1) / 2 + 1.5 + (j % 2)), s]);
      });
      let spread = 0;
      for (const [row, col, s] of slots) {
        const x = lead.x - fx * row * sp - fy * col * sp;
        const y = lead.y - fy * row * sp + fx * col * sp;
        if (!walkable(this.sim.world, Math.floor(x), Math.floor(y)) || this.sim.forts.solid(Math.floor(x), Math.floor(y))) continue;
        s.slotX = x;
        s.slotY = y;
        spread += Math.hypot(x - s.x, y - s.y);
      }
      lead.anchor = true;
      lead.wait = rest.length > 0 && spread / rest.length > f.formationWaitTiles;
    }
  }

  /** March toward a village, keeping ranks if the army is formed up. */
  private march(s: Soldier, v: Village): boolean {
    if (s.anchor && s.wait) return true; // holding for the column to close up
    if (s.slotX !== undefined && s.slotY !== undefined) {
      const d = Math.hypot(s.slotX - s.x, s.slotY - s.y);
      if (d < 3) return d < 0.1 ? true : this.moveToward(s, s.slotX, s.slotY);
    }
    return this.marchTo(s, v);
  }

  /** Follow the land toward a village, going round water and mountains. */
  private marchTo(s: Soldier, v: Village): boolean {
    const field = this.fieldFor(v, s.civId);
    const { width, height } = this.sim.world;
    const cx = Math.floor(s.x);
    const cy = Math.floor(s.y);
    const here = field[cy * width + cx];
    let bx = cx;
    let by = cy;
    let best = here < 0 ? 32767 : here;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const f = field[ny * width + nx];
        // Diagonal steps only if both sides are open, so no corner-cutting through mountains.
        if (dx !== 0 && dy !== 0 && (field[cy * width + nx] < 0 || field[ny * width + cx] < 0)) continue;
        if (f >= 0 && f < best) {
          best = f;
          bx = nx;
          by = ny;
        }
      }
    }
    // Each soldier keeps their own place within the tile so the army
    // walks as a crowd, not single file.
    const jx = ((s.id * 0.618) % 1) * 0.8 + 0.1;
    const jy = ((s.id * 0.382 + 0.5) % 1) * 0.8 + 0.1;
    return this.moveToward(s, bx === cx && by === cy ? v.x + 0.5 : bx + jx, bx === cx && by === cy ? v.y + 0.5 : by + jy);
  }

  /** A place to march to that is not a town (a beach), as far as the march maps care. */
  private spot(key: number, x: number, y: number): Village {
    return { id: -1000 - key, x, y } as Village;
  }

  /**
   * How far every tile is from a town, walking as this nation's army walks: round water, rock and
   * standing walls, along streets rather than through houses, off the land of towns not in the fight
   * and well clear of their walls. Soldiers step downhill on it.
   */
  private fieldFor(v: Village, civId: number): Int32Array {
    const nav = this.sim.nav;
    nav.built(0); // make sure the map of buildings is fresh
    if (this.fieldsForts !== this.sim.forts.version || this.fieldsNav !== nav.version) {
      this.fields.clear();
      this.fieldsForts = this.sim.forts.version;
      this.fieldsNav = nav.version;
    }
    const foe = this.isFoe(civId, v.civId) ? v.civId : this.enemyOf(civId) ?? v.civId;
    const key = `${v.id}:${civId}`;
    let f = this.fields.get(key);
    if (f) return f;
    const { width, height } = this.sim.world;
    f = new Int32Array(width * height).fill(-1);
    const dist = new Float64Array(width * height).fill(Infinity);
    const start = v.y * width + v.x;
    dist[start] = 0;
    const opts = { civId, army: true, foeCivId: foe };
    // Dijkstra with a binary heap.
    const hd: number[] = [0];
    const hi: number[] = [start];
    const push = (d: number, i: number) => {
      let k = hd.length;
      hd.push(d);
      hi.push(i);
      while (k > 0) {
        const p = (k - 1) >> 1;
        if (hd[p] <= d) break;
        hd[k] = hd[p];
        hi[k] = hi[p];
        k = p;
      }
      hd[k] = d;
      hi[k] = i;
    };
    const pop = (): [number, number] => {
      const top: [number, number] = [hd[0], hi[0]];
      const ld = hd.pop()!;
      const li = hi.pop()!;
      if (hd.length > 0) {
        let k = 0;
        for (;;) {
          let c = 2 * k + 1;
          if (c >= hd.length) break;
          if (c + 1 < hd.length && hd[c + 1] < hd[c]) c++;
          if (hd[c] >= ld) break;
          hd[k] = hd[c];
          hi[k] = hi[c];
          k = c;
        }
        hd[k] = ld;
        hi[k] = li;
      }
      return top;
    };
    while (hd.length > 0) {
      const [d, i] = pop();
      if (d > dist[i]) continue;
      f[i] = Math.round(d * 4);
      const x = i % width;
      const y = Math.floor(i / width);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const ni = ny * width + nx;
        // The cost of the tile being left (walking toward the town, it is the one stepped from).
        const c = nav.cost(ni, opts);
        if (c === Infinity) continue;
        const nd = d + c;
        if (nd < dist[ni]) {
          dist[ni] = nd;
          push(nd, ni);
        }
      }
    }
    this.fields.set(key, f);
    return f;
  }

  private died(s: Soldier): void {
    if (s.hp === -999) return; // went home
    const sim = this.sim;
    this.fallen.push({ x: s.x, y: s.y, civId: s.civId, tick: sim.tick });
    const civ = sim.civ(s.civId);
    if (civ) {
      if (s.killedBy !== undefined) civ.lostInBattle = (civ.lostInBattle ?? 0) + 1;
      else civ.lostOther = (civ.lostOther ?? 0) + 1;
    }
    const war = this.wars.find((w) => w.id === s.warId);
    if (war) {
      if (s.civId === war.attackerId) war.deadAttackers++;
      else war.deadDefenders++;
    }
    const home = sim.village(s.homeId);
    if (home) home.deathsThisYear++;
    if (s.leader && s.charId !== null) this.leaderDied(s);
  }

  /** A soldier struck down an enemy: count it, and maybe a hero is born. */
  private felled(s: Soldier, foe: Soldier): void {
    const sim = this.sim;
    const l = CONFIG.leaders;
    s.kills++;
    if (s.lastStand) {
      const st = this.wars.find((w) => !w.over && w.sally?.last && w.defenderId === s.civId)?.sally;
      if (st) st.slain = (st.slain ?? 0) + 1;
    }
    if (!foe.killedBy) {
      foe.killedBy = s.civId;
      const c = sim.civ(s.civId);
      if (c) c.kills = (c.kills ?? 0) + 1;
    }
    // A rider struck down: half the time the horse is caught by the other side and led home.
    if ((foe.kind === 'horse' || foe.kind === 'knight') && !foe.leader && sim.rng.chance(CONFIG.animals.horseTakenChance)) {
      const home = sim.village(s.homeId);
      if (home && home.civId === s.civId) home.store.horses += 1;
    }
    s.xp = (s.xp ?? 0) + CONFIG.troops.xp.perKill;
    if (s.charId !== null) {
      const ch = sim.char(s.charId);
      ch.kills = (ch.kills ?? 0) + 1;
      return;
    }
    if (s.kills < l.heroKills) return;
    const civ = sim.civ(s.civId);
    if (!civ || civ.heroIds.length >= l.maxHeroesPerCiv) return;
    const war = this.wars.find((w) => w.id === s.warId);
    if (!war || (war.heroesMade[civ.id] ?? 0) >= l.heroesPerWar) return;
    war.heroesMade[civ.id] = (war.heroesMade[civ.id] ?? 0) + 1;
    const hero = sim.newHero(civ);
    hero.kills = s.kills;
    s.leader = 'hero';
    s.charId = hero.id;
    s.hp = Math.max(s.hp, l.heroHp);
    sim.emit({ kind: 'heroRises', tick: sim.tick, civName: civ.name, hero: snap(hero), kills: s.kills, placeName: sim.nearestVillage(Math.floor(s.x), Math.floor(s.y))?.name ?? 'the borderlands' });
  }

  /** A chief or hero has fallen in battle. */
  private leaderDied(s: Soldier): void {
    const sim = this.sim;
    const l = CONFIG.leaders;
    const civ = sim.civ(s.civId);
    const ch = sim.char(s.charId!);
    const place = sim.nearestVillage(Math.floor(s.x), Math.floor(s.y))?.name ?? 'the borderlands';
    // Wounded and taken prisoner instead, to be ransomed (never the reigning chief).
    // A royal who came to the throne while in the field falls as the chief, below.
    const reigning = !!civ && civ.alive && civ.chiefId === ch.id;
    if (s.leader === 'hero' && civ && !reigning && sim.rng.chance(CONFIG.bandits.heroTakenChance)) {
      const hw = this.wars.find((x) => x.id === s.warId);
      const enemy = hw ? (hw.attackerId === civ.id ? hw.defenderId : hw.attackerId) : this.enemyOf(civ.id);
      if (enemy !== null) {
        sim.bandits.takePrisoner(enemy, ch.id, civ.id, s.homeId);
        sim.emit({ kind: 'heroTaken', tick: sim.tick, civName: civ.name, captor: sim.civ(enemy)?.name ?? '?', who: snap(ch), placeName: place });
        return;
      }
    }
    if (s.leader === 'hero' && civ && !reigning && !civ.heroIds.includes(ch.id)) {
      // A prince, princess or governor who rode to war.
      ch.alive = false;
      civ.heirIds = civ.heirIds.filter((id) => id !== ch.id);
      sim.emit({ kind: 'royalFell', tick: sim.tick, civName: civ.name, who: snap(ch), placeName: place, governor: !!sim.governors.villageOf(ch.id) });
      return;
    }
    if (s.leader === 'hero' && !reigning) {
      ch.alive = false;
      if (civ) {
        civ.heroIds = civ.heroIds.filter((id) => id !== ch.id);
        sim.emit({ kind: 'heroFell', tick: sim.tick, civName: civ.name, hero: snap(ch), kills: ch.kills ?? 0, placeName: place });
      }
      return;
    }
    if (!civ || !civ.alive || civ.chiefId !== ch.id) return;
    sim.killChief(civ, `in battle near ${place}`);
    // The army loses heart: it fights worse for a while, and some flee.
    this.moraleUntil.set(civ.id, sim.tick + l.moraleMonths);
    let fled = 0;
    for (const o of this.soldiers) {
      if (o.civId !== civ.id || o.hp <= 0 || o.routed || o.leader) continue;
      if (sim.rng.chance(l.routChance * this.nerve(o, true))) {
        o.routed = true;
        o.state = 'return';
        o.foeId = null;
        fled++;
      }
    }
    sim.emit({ kind: 'armyBroke', tick: sim.tick, civName: civ.name, fled });
  }

  /** True while a people's army has lost heart. */
  disheartened(civId: number): boolean {
    return (this.moraleUntil.get(civId) ?? -1) > this.sim.tick;
  }

  // ---------------------------------------------------------------- sieges and captures

  private sieges(): void {
    const sim = this.sim;
    const w = CONFIG.war;
    for (const war of this.wars) {
      if (war.over) continue;
      const target = sim.village(war.targetId);
      if (!target) continue;
      // Being sacked: the siege is over, the plundering under way.
      if (this.sacks.of(target)) continue;
      // Cut off with empty granaries, a town holds out a few months, then gives in.
      // Only an army big enough to hold the roads against the garrison really cuts a town off.
      const fort = this.standingFort(target);
      const investing = this.investing(war);
      const reach = fort ? Math.max(CONFIG.town.maxRadius + 6, this.wallRadius(fort, target) + CONFIG.siege.safeTiles + 3) : CONFIG.town.maxRadius + 6;
      const inReach = (s: Soldier) => s.hp > 0 && s.forageId === undefined && s.forageSpot === undefined && (Math.hypot(target.x + 0.5 - s.x, target.y + 0.5 - s.y) < reach || (!!war.camp && Math.hypot(war.camp.x - s.x, war.camp.y - s.y) < this.campRadius(war) + 1));
      const ringers = this.soldiers.filter((s) => s.civId === war.attackerId && inReach(s)).length;
      const garrison = this.soldiers.filter((s) => s.civId === war.defenderId && inReach(s)).length;
      // A walled town is only truly cut off once the siege lines round it are closed.
      const ringed = (war.lines ?? 0) >= 1 ? ringers >= 3 : !investing && ringers >= Math.max(3, garrison * w.blockadeRatio);
      if (ringed && target.food <= 0.5) war.starving = (war.starving ?? 0) + 1;
      else war.starving = Math.max(0, (war.starving ?? 0) - 1);
      this.sallies(war, target);
      this.siegeCamp(war, target, ringers, garrison);
      if (war.yielded !== undefined && ringers < 3 && sim.tick - (war.yieldedAt ?? sim.tick) >= CONFIG.siege.yielding.reopenMonths) {
        // Nobody came to take it: the town shuts its gates again.
        war.yielded = undefined;
        war.yieldedAt = undefined;
        war.starving = 0;
        sim.emit({ kind: 'roadNews', tick: sim.tick, text: `No soldiers of ${sim.civ(war.attackerId)?.name ?? 'the enemy'} came to take ${target.name}, and it barred its gates again.` });
      }
      const inside = this.soldiers.filter((s) => s.civId === war.defenderId && inReach(s));
      if ((war.starving ?? 0) >= w.starveSurrenderMonths && war.yielded === undefined && ringers >= 3 && inside.length < ringers * CONFIG.siege.hopelessRatio && !this.unyielding(war, target, inside) && sim.rng.chance(this.yieldOdds(inside) * 2)) {
        sim.emit({ kind: 'townStarved', tick: sim.tick, villageName: target.name, attacker: sim.civ(war.attackerId)?.name ?? '?' });
        this.yieldTown(war, target, 'starved into submission');
      }
      // How many lived there when the siege began: a town on its knees asks for terms.
      if (ringers >= 3 && war.siegeFromPop === undefined) war.siegeFromPop = target.population;
      if (war.siegeFromPop !== undefined && this.surrender(war, target, reach, ringers, inside)) continue;
      // The ruler hears of it, and weighs sending an army to lift the siege.
      if (ringers >= 3 && !war.raid) this.relieve(war, target, ringers, reach);
      if (investing && fort && war.yielded === undefined) {
        if (ringers < 3) {
          // The besiegers are gone or beaten: their lines are pulled down by the townsfolk.
          if ((war.lines ?? 0) > 0) {
            if ((war.lines ?? 0) >= 1) sim.emit({ kind: 'roadNews', tick: sim.tick, text: `The siege lines round ${target.name} were broken, and food came in through the gates again.` });
            war.lines = Math.max(0, (war.lines ?? 0) - 0.25);
          }
          continue;
        }
        this.invest(war, target, fort, ringers, garrison);
        // Outside the walls nothing is safe: houses beyond them are looted and burned, the fields trampled.
        const outside = sim.forts.outskirts(target);
        if (outside > 0 && sim.rng.chance(w.outskirtBurnChance)) this.burn(target, Math.min(outside, w.outskirtBurnHouses), war);
        if (target.farms > 0 && sim.rng.chance(CONFIG.farms.trampleChance)) {
          target.fieldAt.pop();
          target.farms = target.fieldAt.length;
          if (war.camp) war.campFood = (war.campFood ?? 0) + CONFIG.farms.fieldYield * 0.5;
        }
        continue;
      }
      const near = (s: Soldier) => Math.hypot(target.x + 0.5 - s.x, target.y + 0.5 - s.y) < 2.5;
      const attackers = this.soldiers.filter((s) => s.civId === war.attackerId && (s.state === 'siege' || s.state === 'fight') && near(s)).length;
      const defenders = this.soldiers.filter((s) => s.civId === war.defenderId && near(s)).length;
      // The siege goes on while the attackers clearly outnumber the defenders at the walls.
      if (attackers === 0 || attackers < defenders * w.siegeOutnumber) {
        this.siege.set(target.id, Math.max(0, (this.siege.get(target.id) ?? 0) - 1));
        continue;
      }
      // The village suffers while it is besieged.
      const killed = Math.min(target.population - CONFIG.siege.starveFloor, Math.max(1, Math.round(attackers * w.siegeDeathsPerAttacker)));
      if (killed > 0) {
        target.population -= killed;
        target.deathsThisYear += killed;
      }
      // Besiegers set roofs alight. A cruel chief burns more readily.
      const atkCiv = sim.civ(war.attackerId);
      const cruel = atkCiv && sim.char(atkCiv.chiefId).trait === 'cruel';
      // Houses outside the walls are easy pickings: looted and burned first, and far more often.
      const outskirts = sim.forts.outskirts(target);
      if (target.huts > 0 && sim.rng.chance(w.burnChancePerMonth + (cruel ? w.cruelBurnBonus : 0) + (outskirts > 0 ? w.outskirtBurnChance : 0))) {
        this.burn(target, outskirts > 0 ? Math.min(outskirts, w.outskirtBurnHouses) : 1, war);
      }
      // Fields round the town are trampled, grazed bare by the horses, or fired: the crop feeds the besiegers.
      if (target.farms > 0 && sim.rng.chance(CONFIG.farms.trampleChance)) {
        target.fieldAt.pop();
        target.farms = target.fieldAt.length;
        if (war.camp) war.campFood = (war.campFood ?? 0) + CONFIG.farms.fieldYield * 0.5;
      }
      // The town falls only when the enemy holds its square and keep, with nobody left there to fight
      // them, long enough. (Killing its leaders does not take it: the town fights on without them.)
      const holding = attackers >= w.holdMin && defenders === 0;
      const held = (this.siege.get(target.id) ?? 0) + (holding ? 1 : 0);
      this.siege.set(target.id, held);
      if (held >= this.holdNeed(target)) this.capture(war, target, war.yielded);
    }
  }

  /**
   * A besieged town that is going hungry and still has men may sally out to
   * break the siege. If the sally loses too many, or drags on, it breaks and
   * the men fall back behind the walls to wait for help.
   */
  private sallies(war: War, target: Village): void {
    const sim = this.sim;
    const w = CONFIG.war;
    const fort = sim.forts.fortOf(target);
    const near = (s: Soldier, r: number) => Math.hypot(target.x + 0.5 - s.x, target.y + 0.5 - s.y) < r;
    const R = this.siegeReach(target);
    if (war.sally?.last) {
      this.lastStandGoes(war, target, R);
      return;
    }
    if (this.lastStandBegins(war, target, R)) return;
    if (!fort) return;
    const defenders = this.soldiers.filter((s) => s.civId === war.defenderId && s.hp > 0 && !s.routed && near(s, R)).length;
    const attackers = this.soldiers.filter((s) => s.civId === war.attackerId && s.hp > 0 && near(s, R)).length;
    if (war.sally) {
      // Once at grips with the besiegers, they fight it out rather than turn back on the hour.
      if (this.soldiers.some((s) => s.civId === war.defenderId && s.hp > 0 && s.state === 'fight' && near(s, R))) war.sally.until = Math.max(war.sally.until, sim.tick + 2);
      const beaten = defenders < war.sally.from * w.sallyBreakShare;
      if (beaten || sim.tick >= war.sally.until || attackers === 0) {
        war.sally = null;
        war.sallyReady = sim.tick + w.sallyCooldownMonths;
        sim.forts.sallying.delete(fort.id);
        if (beaten) sim.emit({ kind: 'sallyBroken', tick: sim.tick, villageName: target.name });
      }
      return;
    }
    const hungry = (war.starving ?? 0) >= 1 || target.food < target.population * w.sallyFoodShare;
    // The garrison also sallies when it far outnumbers the besiegers, or when a relief army comes near: to strike them between the two.
    const strong = defenders >= attackers * w.sallyStrongRatio;
    const relief = this.reliefCount(war, target, R, R + 18) > 0;
    if (!(hungry || strong || relief) || attackers === 0 || defenders < Math.max(4, attackers * w.sallyMinRatio) || sim.tick < (war.sallyReady ?? 0)) return;
    war.sally = { from: defenders, until: sim.tick + w.sallyMonths };
    sim.forts.sallying.add(fort.id);
    sim.emit({ kind: 'sallyOut', tick: sim.tick, villageName: target.name, defenders, attackers, why: relief ? 'relief' : hungry ? 'hungry' : 'strong' });
  }

  /**
   * A garrison that is starving, with no help coming, and will not open its gates, does not wait to die of
   * hunger: every man who can hold a weapon charges out at the besiegers, to take as many with them as they can.
   * An unyielding commander leads it out as soon as hunger bites; others when the months of hunger wear on.
   */
  private lastStandBegins(war: War, v: Village, R: number): boolean {
    const sim = this.sim;
    const L = CONFIG.siege.lastStand;
    if (war.yielded !== undefined || war.raid) return false;
    const starving = war.starving ?? 0;
    if (starving < L.starveMonths) return false;
    const near = (s: Soldier) => s.hp > 0 && Math.hypot(v.x + 0.5 - s.x, v.y + 0.5 - s.y) < R;
    const garrison = this.soldiers.filter((s) => s.civId === war.defenderId && !s.routed && !s.aboard && near(s));
    const foes = this.soldiers.filter((s) => s.civId === war.attackerId && near(s));
    // A garrison that outnumbers its besiegers simply sallies; a last stand is the few against the many.
    if (garrison.length < 2 || foes.length < 3 || foes.length <= garrison.length) return false;
    // Help on the road: worth holding on for.
    if (this.reliefCount(war, v, R, R + 18) > 0) return false;
    const proud = this.unyielding(war, v, garrison);
    if (!proud && !sim.rng.chance(Math.min(1, L.chance * (1 + starving - L.starveMonths)))) return false;
    for (const s of garrison) {
      s.lastStand = true;
      s.routed = false;
      s.onWall = undefined;
      s.wallGoal = undefined;
    }
    war.sally = { from: garrison.length, until: Infinity, last: true, slain: 0, started: sim.tick };
    const fort = sim.forts.fortOf(v);
    if (fort) sim.forts.sallying.add(fort.id);
    const lead = sim.lords.leaderFor(v) ?? null;
    const who = lead ? `${lead.who.name} ${lead.who.family}, ${lead.role === 'hero' ? 'hero' : sim.lords.title(v)} of ${v.name}, led` : 'Its captains led';
    sim.emit({ kind: 'roadNews', tick: sim.tick, text: `Starving, with no help coming, ${v.name} would not yield. ${who} all ${garrison.length} of its defenders out of the gates in a last charge against ${foes.length} ${sim.civ(war.attackerId)?.name ?? 'enemy'} besiegers, to sell their lives as dearly as they could.` });
    return true;
  }

  /** A final stand goes on until the defenders or the besiegers are all gone. */
  private lastStandGoes(war: War, v: Village, R: number): void {
    const sim = this.sim;
    const st = war.sally!;
    const left = this.soldiers.filter((s) => s.civId === war.defenderId && s.hp > 0 && s.lastStand);
    const foesLeft = this.soldiers.filter((s) => s.civId === war.attackerId && s.hp > 0 && Math.hypot(v.x + 0.5 - s.x, v.y + 0.5 - s.y) < R + 6).length;
    if (left.length > 0 && foesLeft > 0 && sim.tick - (st.started ?? sim.tick) < CONFIG.siege.lastStand.maxMonths) return;
    const slain = st.slain ?? 0;
    for (const s of left) s.lastStand = undefined;
    war.sally = null;
    war.sallyReady = sim.tick + CONFIG.war.sallyCooldownMonths;
    const fort = sim.forts.fortOf(v);
    if (fort) sim.forts.sallying.delete(fort.id);
    const foe = sim.civ(war.attackerId)?.name ?? 'the enemy';
    sim.emit({
      kind: 'roadNews',
      tick: sim.tick,
      text: left.length === 0
        ? `The last charge of ${v.name} was over: all ${st.from} of its defenders fell, and took ${slain} soldiers of ${foe} with them.`
        : foesLeft === 0
          ? `The last charge of ${v.name} broke the siege: ${left.length} of its ${st.from} defenders lived${slain > 0 ? `, and ${slain} soldiers of ${foe} lay dead` : `, and the besiegers fell back`}.`
          : `The last charge of ${v.name} spent itself: ${left.length} of its ${st.from} defenders lived to fall back inside, and ${slain} soldiers of ${foe} lay dead.`,
    });
  }

  /** Out through the nearest gate and at the besiegers. */
  private sallyStep(s: Soldier, war: War, goal: Village): void {
    const sim = this.sim;
    const fort = sim.forts.fortOf(goal);
    // The besiegers' main body.
    const R = this.siegeReach(goal);
    const foes = this.soldiers.filter((o) => o.civId === war.attackerId && o.hp > 0 && Math.hypot(o.x - goal.x, o.y - goal.y) < R);
    if (foes.length === 0) return;
    let target = foes[0];
    let bd = Infinity;
    for (const o of foes) {
      const d = Math.hypot(o.x - s.x, o.y - s.y);
      if (d < bd) {
        bd = d;
        target = o;
      }
    }
    s.state = 'march';
    if (fort) {
      let gate: WallTile | null = null;
      let gd = Infinity;
      for (const t of fort.tiles) {
        if (!t.gate || t.hp <= 0) continue;
        const d = Math.hypot(t.x + 0.5 - s.x, t.y + 0.5 - s.y);
        if (d < gd) {
          gd = d;
          gate = t;
        }
      }
      if (gate) {
        const gx = gate.x + 0.5;
        const gy = gate.y + 0.5;
        const insideSide = (s.x - gx) * gate.inX + (s.y - gy) * gate.inY;
        if (insideSide > 0.25) {
          // Still inside: to the gate (it opens for them), then through.
          if (gd > 1.2) this.moveToward(s, gx + gate.inX * 0.8, gy + gate.inY * 0.8);
          else this.moveToward(s, gx - gate.inX * 1.2, gy - gate.inY * 1.2);
          return;
        }
      }
    }
    this.moveToward(s, target.x, target.y);
  }

  /** Troops burn some of a village's huts. */
  private burn(v: Village, huts: number, war: War): void {
    if (huts <= 0) return;
    const sim = this.sim;
    // Torches to the thatch: the outer houses go up first, and the fire may spread.
    const n = sim.fire.igniteOuter(v, huts, 'war');
    if (n <= 0) return;
    if (v.burnUntil < sim.tick) v.burnedHuts = 0;
    v.burnedHuts += n;
    v.burnUntil = sim.tick + CONFIG.war.fireMonths;
    if (war.burned.includes(v.id)) return;
    war.burned.push(v.id);
    sim.emit({ kind: 'villageBurned', tick: sim.tick, villageName: v.name, attacker: sim.civ(war.attackerId)?.name ?? '?', defender: sim.civ(war.defenderId)?.name ?? '?', huts: n });
  }

  /** How far along a siege is (0-1), for drawing. */
  siegeProgress(v: Village): number {
    return Math.min(1, (this.siege.get(v.id) ?? 0) / this.holdNeed(v));
  }

  /** Months the enemy must hold the square to take the town: longer with a keep to hold out in. */
  private holdNeed(v: Village): number {
    return Math.max(1, Math.round(CONFIG.war.holdMonths * (CONFIG.keep.hold[v.keepLevel] ?? 1)));
  }


  /**
   * Sack a fallen town, or keep it whole? Far-off towns and rich ones are worth more as plunder, above all to
   * an empty treasury or a cruel ruler; big towns close to home, capitals, and lost towns taken back are
   * worth more kept.
   */
  choosesSack(war: War, v: Village, winner: Civ, terms = false): boolean {
    const sim = this.sim;
    const K = CONFIG.war.sackOrKeep;
    const mine = sim.villagesOf(winner.id).filter((o) => o.id !== v.id);
    const near = mine.reduce((m, o) => Math.min(m, Math.hypot(o.x - v.x, o.y - v.y)), Infinity);
    const far = Math.min(1, (Number.isFinite(near) ? near : CONFIG.war.raids.farTiles) / CONFIG.war.raids.farTiles);
    const P = CONFIG.trade.basePrice;
    let loot = v.coins + v.food * P.food;
    for (const [g, n] of Object.entries(v.store)) loot += n * (P[g] ?? 1);
    const rich = loot / (loot + K.richLoot);
    const broke = winner.treasury < K.brokeTreasury ? 1 : 0;
    const big = v.population / (v.population + K.bigTown);
    const trait = sim.char(winner.chiefId)?.trait ?? 'brave';
    const loser = sim.civ(war.defenderId);
    const reclaim = loser?.rebelOf === winner.id;
    // Its own rebel towns, taken back: brought home whole, never put to the sack.
    if (reclaim) return false;
    const capital = loser?.capitalId === v.id;
    // A town full of workshops, halls and yards is worth far more kept than burned.
    const works = sim.buildings.peek(v)?.built.size ?? 0;
    const infra = works / (works + K.infraHalf);
    // Can they hold it? Their host at hand against what the enemy can still bring to take it back. A town
    // they expect to lose again soon is stripped of all it has instead.
    const host = this.soldiers.filter((s) => s.civId === winner.id && s.hp > 0 && Math.hypot(s.x - v.x, s.y - v.y) < K.holdTiles).length;
    let threat = 0;
    if (loser) {
      threat += this.soldiers.filter((s) => s.civId === loser.id && s.hp > 0 && !s.disarmed && Math.hypot(s.x - v.x, s.y - v.y) < K.threatTiles).length;
      for (const o of sim.villagesOf(loser.id)) if (o.id !== v.id && Math.hypot(o.x - v.x, o.y - v.y) < K.threatTiles) threat += o.population * CONFIG.war.soldierShare;
    }
    const cantHold = host < threat * K.holdRatio ? 1 : 0;
    // A young realm of a few towns wants land and people: it keeps what it takes.
    const young = mine.length + 1 < K.youngTowns ? 1 : 0;
    let score = K.far * far + K.rich * rich + K.broke * broke - K.big * big - K.infra * infra + (K.trait[trait] ?? 0) - (capital ? K.capital : 0) - (reclaim ? 10 : 0) - (terms ? K.terms : 0) + K.cantHold * cantHold - K.young * young;
    if (war.aim) score += war.aim === 'sack' ? K.aim : -K.aim;
    score += (sim.rng.next() - 0.5) * K.whim;
    return score > K.above;
  }

  private capture(war: War, v: Village, terms?: string, turncoat?: Character): void {
    const sim = this.sim;
    const winner = sim.civ(war.attackerId);
    const loser = sim.civ(war.defenderId);
    if (!winner || !loser) return;
    if (war.raid) {
      // The raiders break in and go through the town house by house; the war ends when they are done.
      if (!this.sacks.begin(war.id, v, winner.id, true, CONFIG.war.raids.lootShare, this.soldiers)) this.sack(war, v, winner);
      return;
    }
    // A town that opens its gates on terms is spared the sack and the torch. Otherwise the soldiers
    // go through it house by house, killing, plundering and burning, and haul the plunder home.
    // Taken by storm, the ruler chooses: put it to the sack for the plunder (and lose its houses and
    // workshops to the torch), or hold the soldiers back and keep it whole, to tax and build on.
    // A town that opened its gates on terms is usually spared; a greedy or cruel ruler may break their word.
    const keep = !this.choosesSack(war, v, winner, !!(terms ?? war.yielded));
    const sacking = !keep && !!this.sacks.begin(war.id, v, winner.id, false, CONFIG.war.sack.conquestLootShare, this.soldiers);
    const sacked = keep || sacking ? 0 : Math.floor(v.population * CONFIG.war.sackedShare);
    if (!keep && !sacking) this.burn(v, Math.floor(v.huts * CONFIG.war.burnedOnCapture), war);
    if (keep && !terms) sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${winner.name} took ${v.name} and forbade its soldiers to sack it: the town was kept whole, its stores and workshops now the crown's.` });
    // A timber keep often goes up in flames with the town; the work on a new one is lost.
    // A town that gave itself up hands over its governor too: held for ransom, not cut down.
    if ((terms ?? war.yielded) && !turncoat) {
      const gov = sim.governors.seize(v);
      if (gov && !gov.captive) {
        sim.bandits.takePrisoner(winner.id, gov.id, loser.id, v.id);
        sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${gov.name} ${gov.family}, ${sim.lords.title(v)} of ${v.name}, was led out in chains, to be ransomed back to ${loser.name}.` });
      }
    }
    v.keepWork = 0;
    if (v.keepLevel === 1 && sim.rng.chance(CONFIG.keep.burnChance)) v.keepLevel = 0;
    v.population = Math.max(1, v.population - sacked);
    v.deathsThisYear += sacked;
    this.siege.delete(v.id);
    const wasCapital = loser.capitalId === v.id;
    sim.emit({ kind: 'villageCaptured', tick: sim.tick, villageName: v.name, winner: winner.name, loser: loser.name, winnerChief: snap(sim.char(winner.chiefId)), sacked, wasCapital, terms, broken: !!terms && !keep });

    // The village changes hands, and the walls are redrawn around both peoples' towns.
    v.civId = winner.id;
    v.color = winner.color;
    sim.loyalty.captured(v);
    sim.captured.set(v.id, sim.tick);
    // A governor who sold the town keeps their post under the new master.
    if (turncoat) {
      sim.governors.transfer(v, winner.id);
      sim.lords.turned(turncoat, winner);
      sim.loyalty.bump(v, CONFIG.lords.turncoatStart / 2);
    }
    sim.claimVersion++;
    sim.forts.refresh();
    // A town kept whole is the crown's now, and its people the crown's subjects: the host shares out what it can
    // spare from its packs, so a town starved into surrender does not die of hunger in the weeks after.
    if (keep) this.feedTaken(v, winner.id, true);
    // Soldiers who called it home now belong to nowhere: send them to their nearest village.
    for (const s of this.soldiers) if (s.homeId === v.id && s.civId === loser.id) s.homeId = -1;

    const remaining = sim.villagesOf(loser.id);
    const going = remaining.length > 0 && !sacking && this.pressOn(war, v);
    if (remaining.length === 0) {
      // The whole people is conquered.
      const chief = sim.char(loser.chiefId);
      loser.alive = false;
      chief.alive = false;
      for (const id of loser.heirIds) sim.char(id).alive = false;
      sim.emit({ kind: 'civEnded', tick: sim.tick, civId: loser.id, civName: loser.name, chief: snap(chief), cause: 'conquered', multiVillage: true });
      this.scatter(loser.id, loser.name);
    } else if (wasCapital) {
      // The chief falls with the capital. The heir flees to the largest village.
      remaining.sort((a, b) => b.population - a.population || a.id - b.id);
      loser.capitalId = remaining[0].id;
      sim.killChief(loser, `when ${v.name} fell`);
      const chief = sim.char(loser.chiefId);
      sim.emit({ kind: 'capitalMoved', tick: sim.tick, civName: loser.name, oldName: v.name, newName: remaining[0].name, chiefName: `${chief.name} ${chief.family}` });
    }
    if (!going) this.endWar(war, 'conquest');
  }

  /**
   * A town taken and kept: its new masters see it fed. At once, the host near it hands over what it can spare from
   * its packs; then for some months after, its new people's own towns send food on the roads when it runs short.
   */
  private feedTaken(v: Village, civId: number, atOnce: boolean): void {
    const sim = this.sim;
    const R = CONFIG.war.takenRelief;
    const per = CONFIG.economy.foodEatenPerPerson / CONFIG.time.ticksPerYear;
    const want = v.population * per * R.months - v.food;
    if (want <= 0) return;
    let got = 0;
    if (atOnce) {
      for (const s of this.soldiers) {
        if (got >= want) break;
        if (s.civId !== civId || s.hp <= 0 || s.leader || s.aboard !== undefined || Math.hypot(s.x - v.x - 0.5, s.y - v.y - 0.5) > R.hostTiles) continue;
        const spare = Math.max(0, (s.food ?? 0) - R.keepMonths);
        const give = Math.min(spare, (want - got) / per);
        s.food = (s.food ?? 0) - give;
        got += give * per;
      }
    }
    // The nearest town of the new masters with food to spare sends a cart on the roads (some is eaten on the way).
    if (got < want) {
      let best: Village | undefined;
      let bd = R.fromTiles;
      for (const o of sim.villagesOf(civId)) {
        if (o === v || this.navy.landOf(o) !== this.navy.landOf(v)) continue;
        const d = Math.hypot(o.x - v.x, o.y - v.y);
        if (d < bd && o.food > o.population * per * R.spareMonths) {
          bd = d;
          best = o;
        }
      }
      if (best) {
        const cost = 1 + bd / CONFIG.war.supply.trainCostPerTiles;
        const n = Math.min((want - got), (best.food - best.population * per * R.spareMonths) / cost);
        if (n > 0) {
          best.food -= n * cost;
          got += n;
        }
      }
    }
    if (got <= 0) return;
    v.food += got;
    if (atOnce && got >= v.population * per) sim.emit({ kind: 'roadNews', tick: sim.tick, text: `The new masters of ${v.name} opened their stores to its hungry people.` });
  }

  /** Monthly: towns lately taken and kept are fed by their new people while they find their feet. */
  private reliefForTaken(): void {
    const sim = this.sim;
    const R = CONFIG.war.takenRelief;
    for (const [vid, t] of sim.captured) {
      if (sim.tick - t > R.forMonths) continue;
      const v = sim.village(vid);
      if (!v || this.sacks.of(v)) continue;
      this.feedTaken(v, v.civId, false);
    }
  }

  /** A raid's sack is over: the war ends and the raiders march home. */
  sackDone(warId: number, v: Village | null, killed: number, taken: number): void {
    const war = this.wars.find((w) => w.id === warId);
    if (!war || war.over) return;
    if (v) this.sim.emit({ kind: 'villageRaided', tick: this.sim.tick, villageName: v.name, raider: this.sim.civ(war.attackerId)?.name ?? '?', victim: this.sim.civ(war.defenderId)?.name ?? '?', killed, loot: Math.round(taken) });
    if (v && this.pressOn(war, v)) return;
    this.endWar(war, 'raided');
  }

  /** A raid's end, when no sack can be held: the raiders loot the stores and the purse, burn much of the town, and march home. */
  private sack(war: War, v: Village, raider: Civ): void {
    const sim = this.sim;
    const r = CONFIG.war.raids;
    const killed = Math.floor(v.population * r.killedShare);
    v.population = Math.max(1, v.population - killed);
    v.deathsThisYear += killed;
    this.burn(v, Math.floor(v.huts * r.burnedShare), war);
    this.siege.delete(v.id);
    // The loot goes home with the army, to the raiders' capital.
    const home = sim.village(raider.capitalId);
    let haul = 0;
    const coins = v.coins * r.lootShare;
    v.coins -= coins;
    const bonus = CONFIG.war.sack.lootBonus;
    raider.treasury += coins * bonus;
    haul += coins * bonus;
    for (const g of ['food', 'wood', 'stone', 'iron', 'copper', 'coal', 'steel', 'gold', 'silver', 'wool', 'leather', 'horses'] as const) {
      if (g === 'food') {
        const n = v.food * r.lootShare;
        v.food -= n;
        if (home) home.food += n * bonus;
        continue;
      }
      const n = v.store[g] * r.lootShare;
      v.store[g] -= n;
      if (home) home.store[g] = Math.min(sim.resources.cap(home, g), home.store[g] + n * bonus);
      haul += n * bonus;
    }
    // Weapons and armour from the armoury go too.
    if (home) {
      const from = this.kit(v) as Record<string, number>;
      const to = this.kit(home) as Record<string, number>;
      for (const k of Object.keys(from)) {
        const n = Math.floor(from[k] * r.lootShare);
        from[k] -= n;
        to[k] = (to[k] ?? 0) + n;
        haul += n;
      }
    }
    sim.emit({ kind: 'villageRaided', tick: sim.tick, villageName: v.name, raider: raider.name, victim: sim.civ(war.defenderId)?.name ?? '?', killed, loot: Math.round(haul) });
    if (this.pressOn(war, v)) return;
    this.endWar(war, 'raided');
  }

  // ---------------------------------------------------------------- supply wagons

  /**
   * Armies in the field that are running short send word home, and the nearest well-stocked town of their own
   * sends a wagon of food out to them, with an escort if the roads are dangerous. The drivers eat on the road,
   * so a far army costs more to feed. A wagon caught by the enemy or by outlaws is lost, food, escort and all.
   */
  private sendSupplies(wanting: Map<string, number>): void {
    const sim = this.sim;
    const sup = CONFIG.war.supply;
    const W = sup.wagons;
    const per = CONFIG.economy.foodEatenPerPerson / CONFIG.time.ticksPerYear;
    for (const [k, need] of wanting) {
      const [warId, civId] = k.split(':').map(Number);
      if (need < W.minNeedMonths) continue;
      if (this.sacks.suppliesOut(warId, civId) >= W.maxOut) continue;
      const host = this.soldiers.filter((s) => s.warId === warId && s.civId === civId && s.hp > 0 && !s.routed && s.state !== 'return' && s.aboard === undefined);
      if (host.length === 0) continue;
      let cx = 0;
      let cy = 0;
      for (const s of host) {
        cx += s.x;
        cy += s.y;
      }
      cx /= host.length;
      cy /= host.length;
      // The nearest town of their own that can spare it (and keep its own people fed), on the same land.
      let best: Village | undefined;
      let bd = sup.trainTiles;
      const food = Math.min(need * per, W.loadFood);
      for (const v of sim.villagesOf(civId)) {
        if (this.navy.landOf(v) !== this.navy.landId(cx, cy)) continue;
        const d = Math.hypot(v.x - cx, v.y - cy);
        if (d < bd && v.food >= food * (1 + d / sup.trainCostPerTiles) + v.population * per * 6 && v.population > W.minPeople) {
          bd = d;
          best = v;
        }
      }
      if (!best) continue;
      // An escort: more if enemy soldiers are about the army, or outlaws on the roads; the town can only spare so many.
      const danger = this.soldiers.filter((s) => this.isFoe(civId, s.civId) && s.hp > 0 && !s.routed && Math.hypot(s.x - cx, s.y - cy) < W.dangerTiles).length;
      const rogues = sim.bandits.parties.length > 0 ? W.outlawGuards : 0;
      const guards = Math.min(W.maxGuards, Math.floor(best.population * W.guardShare), W.baseGuards + Math.ceil(danger * W.guardsPerFoe) + rogues);
      best.food -= food * (1 + bd / sup.trainCostPerTiles);
      best.population -= guards;
      this.sacks.sendSupply(best, warId, civId, food, guards);
    }
  }

  /** A supply wagon reaches its army: the food is shared out among the hungriest first. */
  supplyArrived(w: { load: { food?: number } }, host: Soldier[]): void {
    const per = CONFIG.economy.foodEatenPerPerson / CONFIG.time.ticksPerYear;
    let months = (w.load.food ?? 0) / per;
    const list = host.filter((s) => !s.leader && s.kind !== 'militia').sort((a, b) => (a.food ?? 0) - (b.food ?? 0));
    for (const s of list) {
      if (months <= 0) break;
      const give = Math.min(months, Math.max(0, this.carryCap(s) - (s.food ?? 0)));
      s.food = (s.food ?? 0) + give;
      months -= give;
    }
    w.load.food = months * per;
  }

  // ---------------------------------------------------------------- campaigns

  /** How many towns a campaign sets out to take: more for a much bigger nation, and for a bold ruler. */
  private campaignGoals(attacker: Civ, defender: Civ): number {
    const C = CONFIG.war.campaign;
    const sim = this.sim;
    const theirs = sim.villagesOf(defender.id);
    if (theirs.length <= 1) return 1;
    const pop = (id: number) => sim.villagesOf(id).reduce((n, v) => n + v.population, 0);
    const ratio = pop(attacker.id) / Math.max(1, pop(defender.id));
    let goals = 1 + (ratio >= C.secondAt ? 1 : 0) + (ratio >= C.thirdAt ? 1 : 0);
    const trait = sim.characters.get(attacker.chiefId)?.trait;
    if ((trait === 'brave' || trait === 'cruel') && ratio >= 1) goals += C.boldExtra;
    return Math.max(1, Math.min(C.maxGoals, goals, theirs.length));
  }

  /** The attacking host in the field (not fled, not at sea). */
  private hostOf(war: War): Soldier[] {
    return this.soldiers.filter((s) => s.warId === war.id && s.civId === war.attackerId && s.hp > 0 && !s.routed && s.state !== 'return');
  }

  /**
   * A town taken (or sacked): if the campaign meant to take more, the host is strong enough, and another
   * enemy town lies close by and can be fed, the army marches on to it instead of going home. Returns true if it does.
   */
  private pressOn(war: War, taken: Village): boolean {
    const sim = this.sim;
    const C = CONFIG.war.campaign;
    if (war.over) return false;
    war.taken = (war.taken ?? 0) + 1;
    if (war.taken >= (war.goals ?? 1)) return false;
    const a = sim.civ(war.attackerId);
    const d = sim.civ(war.defenderId);
    if (!a?.alive || !d?.alive || this.navy.planOf(war.id)) return false;
    const host = this.hostOf(war).length;
    if (host < C.minHost || host < (war.hostPeak ?? host) * C.keepGoingShare) return false;
    // The next town: the nearest enemy town they know of, near the one just taken, on the same land, that can be fed.
    let next: Village | null = null;
    let best = Infinity;
    for (const ev of sim.villagesOf(d.id)) {
      if (!sim.knowsOf(a.id, ev) || this.navy.landOf(ev) !== this.navy.landOf(taken)) continue;
      const dist = Math.hypot(ev.x - taken.x, ev.y - taken.y);
      if (dist > C.nextTiles || !this.suppliable(a.id, ev)) continue;
      // A raid goes for the richest; a conquest for the nearest.
      const score = war.raid ? dist - (ev.coins + ev.food * 0.2) / 20 : dist;
      if (score < best) {
        best = score;
        next = ev;
      }
    }
    if (!next) return false;
    war.targetId = next.id;
    war.siegeFromPop = undefined;
    war.starving = 0;
    war.investMonths = undefined;
    war.lines = undefined;
    war.engineWork = undefined;
    war.storm = undefined;
    war.yielded = undefined;
    war.yieldedAt = undefined;
    war.camp = null;
    war.rallied = false;
    war.rallySince = undefined;
    war.supplyMonths = this.campaignMonths(war, a, next);
    for (const s of this.soldiers) if (s.warId === war.id && s.civId === war.attackerId && s.relieving === undefined && s.state !== 'return') {
      s.goalId = next.id;
      if (s.state === 'siege' || s.state === 'assault') s.state = 'march';
    }
    // Short of men after the fighting: fresh levies are sent after them.
    this.reinforce(war, true);
    // First the host rests in the town it took: the wounded mend, the stores refill its packs, and if it is
    // short of men it waits there for the levies to come up.
    const host2 = this.hostOf(war);
    let hp = 0;
    let top = 0;
    for (const s of host2) {
      hp += s.hp;
      top += Math.max(s.hp, s.topHp ?? s.hp);
    }
    const hurt = top > 0 && hp / top < 0.8;
    const waiting = host < (war.hostPeak ?? host) * C.reinforceBelow;
    war.restAt = taken.id;
    war.restWaiting = waiting;
    war.restUntil = sim.tick + (waiting ? C.waitMonths : C.restMonths + (hurt ? C.hurtRestMonths : 0));
    sim.emit({ kind: 'roadNews', tick: sim.tick, text: `Not content with ${taken.name}, the army of ${a.name}, ${host} strong, made ready to march on ${next.name}: first it rested in ${taken.name}${hurt ? ' to tend its wounded' : ''}${waiting ? ' and waited for fresh levies' : ''}.` });
    return true;
  }

  /** Fresh levies for a host worn down on a long campaign (topping its towns' levies back up). */
  private reinforce(war: War, now = false): void {
    const sim = this.sim;
    const C = CONFIG.war.campaign;
    if ((war.reinforced ?? 0) >= C.maxReinforcements) return;
    if (!now && sim.tick - (war.reinforcedAt ?? war.startTick) < C.reinforceEveryMonths) return;
    const host = this.hostOf(war).length;
    if (host >= (war.hostPeak ?? 0) * C.reinforceBelow) return;
    const n = this.raise(war, war.attackerId);
    war.reinforcedAt = sim.tick;
    if (n <= 0) return;
    war.reinforced = (war.reinforced ?? 0) + 1;
    const t = sim.village(war.targetId);
    sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${sim.civ(war.attackerId)?.name ?? '?'} sent ${n} fresh levies to join its army${t ? ` before ${t.name}` : ''}.` });
  }

  private checkWarsOver(): void {
    const sim = this.sim;
    for (const war of this.wars) {
      if (war.over) continue;
      const a = sim.civ(war.attackerId);
      const d = sim.civ(war.defenderId);
      if (!a?.alive || !d?.alive) {
        this.endWar(war, a?.alive ? 'conquest' : 'attackerFell');
        continue;
      }
      if (!sim.village(war.targetId) || sim.village(war.targetId)!.civId !== war.defenderId) {
        // The town they marched on is gone (died out or abandoned) or no longer the enemy's: a war of
        // conquest turns on the enemy's next nearest town rather than ending; a raid just goes home.
        const next = !war.raid && !sim.village(war.targetId) ? this.pickTarget(a, d) : null;
        if (!next) {
          this.endWar(war, 'truce');
          continue;
        }
        war.targetId = next.id;
        war.siegeFromPop = undefined;
        war.starving = 0;
        war.investMonths = undefined;
        war.lines = undefined;
        war.engineWork = undefined;
        war.storm = undefined;
        war.yielded = undefined;
        war.yieldedAt = undefined;
        war.camp = null;
        for (const s of this.soldiers) if (s.warId === war.id && s.civId === war.attackerId && s.relieving === undefined) s.goalId = next.id;
      }
      // The attackers' army is gone. They don't give up at once: they try to raise
      // another, and only call the war off if none has taken the field after a while.
      const atk = this.soldiers.filter((s) => s.warId === war.id && s.civId === war.attackerId).length;
      if (atk > 0) war.emptySince = undefined;
      else if (sim.tick - war.startTick > 2) {
        war.emptySince ??= sim.tick;
        const waited = sim.tick - war.emptySince;
        if (waited === CONFIG.war.regroupMonths >> 1) this.raise(war, war.attackerId);
        if (waited >= CONFIG.war.regroupMonths) this.endWar(war, 'repelled');
      }
    }
  }

  /** When each nation's last war ended: it rests a few years before the next. */
  private restFrom = new Map<number, number>();

  private endWar(war: War, result: string): void {
    const sim = this.sim;
    war.over = true;
    this.warsVer++;
    if (war.sally) {
      for (const s of this.soldiers) if (s.lastStand && s.civId === war.defenderId) s.lastStand = undefined;
      const t = sim.village(war.targetId);
      const f = t ? sim.forts.fortOf(t) : undefined;
      if (f) sim.forts.sallying.delete(f.id);
      war.sally = null;
    }
    this.peaceUntil.set(pairKey(war.attackerId, war.defenderId), sim.tick + CONFIG.war.peaceYears * CONFIG.time.ticksPerYear);
    this.restFrom.set(war.attackerId, sim.tick);
    this.restFrom.set(war.defenderId, sim.tick);
    // The winning side's generals learn the most from a war.
    const winner = result === 'conquest' || result === 'raided' ? war.attackerId : result === 'repelled' || result === 'attackerFell' ? war.defenderId : null;
    for (const s of this.soldiers) {
      if (s.warId !== war.id || !s.leader || s.charId === null) continue;
      const ch = sim.char(s.charId);
      ch.xp = (ch.xp ?? 0) + (s.civId === winner ? CONFIG.leaders.xpPerWin : CONFIG.leaders.xpPerBattleMonth * 2);
    }
    for (const s of this.soldiers) if (s.warId === war.id) {
      s.state = 'return';
      s.foeId = null;
      const hv = sim.village(s.homeId);
      if (!hv || (hv.civId !== s.civId && hv.civId !== s.auxOf)) s.homeId = -1;
    }
    sim.diplomacy.warEnded(war.attackerId, war.defenderId);
    sim.emit({
      kind: 'warEnded',
      tick: sim.tick,
      attacker: sim.civ(war.attackerId)?.name ?? '?',
      defender: sim.civ(war.defenderId)?.name ?? '?',
      result,
      deadAttackers: war.deadAttackers,
      deadDefenders: war.deadDefenders,
      years: Math.max(1, Math.round((sim.tick - war.startTick) / CONFIG.time.ticksPerYear)),
    });
  }

  /** A village has gone: forget its march map and siege. */
  /** A people is gone: its soldiers leave the field at once. */
  disband(civId: number): void {
    this.navy.disband(civId);
    this.scatter(civId, this.sim.civ(civId)?.name ?? 'the fallen realm');
  }

  /**
   * A people is gone, and its soldiers in the field have nothing left to fight for. Nobody simply vanishes:
   * those with enemy soldiers on top of them are cut down where they stand; the rest throw away their arms
   * and flee into the wilds in bands, to find somewhere that will take them in.
   */
  private scatter(civId: number, civName: string): void {
    const sim = this.sim;
    const near = CONFIG.war.scatterCatchTiles;
    const foes = this.soldiers.filter((o) => o.civId !== civId && o.hp > 0 && o.aboard === undefined && o.state !== 'return');
    let cut = 0;
    let fled = 0;
    const by = new Map<number, number>();
    const bands = new Map<string, { x: number; y: number; n: number; food: number; home: number }>();
    for (const s of this.soldiers) {
      if (s.civId !== civId || s.hp <= 0) continue;
      if (s.aboard !== undefined) continue; // (gone down with their ships)
      // An ally's soldiers have a home of their own to go back to.
      if (s.auxOf !== undefined && sim.civ(s.auxOf)?.alive && sim.village(s.homeId)?.civId === s.auxOf) {
        s.civId = s.auxOf;
        s.auxOf = undefined;
        s.state = 'return';
        s.foeId = null;
        continue;
      }
      const foe = foes.find((o) => Math.abs(o.x - s.x) < near && Math.abs(o.y - s.y) < near && Math.hypot(o.x - s.x, o.y - s.y) < near);
      if (foe) {
        cut++;
        by.set(foe.civId, (by.get(foe.civId) ?? 0) + 1);
        const civ = sim.civ(foe.civId);
        if (civ) civ.kills = (civ.kills ?? 0) + 1;
        continue;
      }
      if (s.leader) continue; // (a fallen realm's chief and heirs are already gone)
      fled++;
      const key = `${Math.floor(s.x / 6)},${Math.floor(s.y / 6)}`;
      const b = bands.get(key) ?? { x: s.x, y: s.y, n: 0, food: 0, home: s.homeId };
      b.n++;
      b.food += s.food ?? 0;
      bands.set(key, b);
    }
    for (const b of bands.values()) sim.leavers.wander(civId, b.home, b.x, b.y, b.n, b.food);
    const lost = sim.civ(civId);
    if (lost) lost.lostInBattle = (lost.lostInBattle ?? 0) + cut;
    // Ships of the fallen realm still at sea: their soldiers go down with them.
    let drowned = 0;
    for (const s of this.soldiers) if (s.civId === civId && s.hp > 0 && s.aboard !== undefined) drowned++;
    this.soldiers = this.soldiers.filter((s) => s.civId !== civId);
    if (cut + fled + drowned >= CONFIG.war.scatterTellFrom) {
      const parts: string[] = [];
      if (cut > 0) parts.push(`${cut} ${cut === 1 ? 'was' : 'were'} cut down where they stood`);
      if (fled > 0) parts.push(`${fled} threw away their arms and fled into the wilds`);
      if (drowned > 0) parts.push(`${drowned} went down with their ships`);
      sim.emit({ kind: 'roadNews', tick: sim.tick, text: `With ${civName} fallen, its soldiers in the field had nothing left to fight for: ${listNames(parts)}.` });
    }
  }

  forgetVillage(id: number): void {
    this.mending.delete(id);
    for (const k of [...this.fields.keys()]) if (k.startsWith(`${id}:`)) this.fields.delete(k);
    this.siege.delete(id);
    this.kits.delete(id);
    this.sacks.forgetVillage(id);
  }
}

export function pairKey(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}
