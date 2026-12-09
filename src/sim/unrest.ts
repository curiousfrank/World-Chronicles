// Unrest: what an unhappy or disloyal town does about it.
//
// Every town has an unrest from 0 to 100. Misery (low mood), disloyalty to the crown and foreign
// agitators stir it up; good times, soldiers on guard in the town and the secret police calm it.
// A restless town holds back some of its taxes and men. Past a point it riots: houses burned,
// granaries broken open, people killed. Past a further point it rises up: the townsfolk seize what
// arms they can and fight the soldiers in the town. If they win, the town breaks away as a rebel
// nation and the old crown marches to take it back; if they lose, the rising is crushed, and the
// town remembers.
//
// Secret police (a technology, and a house in each town that pays for one) catch foreign spies and
// agitators and calm unrest, at a price in coin and in the people's fear. They catch more spies, never
// all: a spy who gets into a town always has a better than even chance of getting out with a report.

import { CONFIG } from '../config';
import type { Character, Civ, Sim, Village } from './sim';

export interface Agitator {
  /** The nation that sent them. */
  civId: number;
  villageId: number;
  since: number;
  /** They go home by this tick if not caught first. */
  until: number;
}

export class UnrestSystem {
  private byVillage = new Map<number, number>();
  /** Town id -> tick until which it remembers a rising crushed in blood. */
  private crushed = new Map<number, number>();
  readonly agitators: Agitator[] = [];
  /** Town id -> months the secret police went unpaid (they stop working). */
  private unpaid = new Set<number>();
  /** Town id -> the last riot or rising there, for the badge over the town. */
  readonly risings = new Map<number, { tick: number; kind: 'riot' | 'rising'; won: boolean }>();

  constructor(private sim: Sim) {}

  of(v: Village): number {
    return this.byVillage.get(v.id) ?? 0;
  }

  /** Share of what the crown asks (taxes, soldiers) that unrest leaves it: 1 when calm. */
  calmShare(v: Village): number {
    return 1 - Math.min(CONFIG.unrest.maxHoldBack, this.of(v) * CONFIG.unrest.holdBackPerPoint);
  }

  agitatorsIn(v: Village): Agitator[] {
    return this.agitators.filter((a) => a.villageId === v.id);
  }

  /** Mood lost to rumours the agitators spread. */
  agitatorMood(v: Village): number {
    return Math.min(CONFIG.unrest.agitatorMoodMax, this.agitatorsIn(v).length * CONFIG.unrest.agitatorMood);
  }

  /** The secret police at work in this town: their house's level, or 0 if none or unpaid. */
  police(v: Village): number {
    if (this.unpaid.has(v.id)) return 0;
    return Math.min(CONFIG.unrest.police.maxLevel, this.sim.buildings.level(v, 'watchhouse'));
  }

  /** Mood lost to fear of informers, and to the memory of a rising crushed. */
  policeMood(v: Village): number {
    const P = CONFIG.unrest.police;
    const crushed = (this.crushed.get(v.id) ?? 0) > this.sim.tick ? CONFIG.unrest.crushedMood : 0;
    return this.police(v) * P.moodPerLevel + crushed;
  }

  /** Added to the chance a foreign spy is caught here. */
  catchBonus(v: Village): number {
    return this.police(v) * CONFIG.unrest.police.catchPerLevel;
  }

  /** A foreign agitator gets in and goes to work. */
  plant(civId: number, v: Village): void {
    this.agitators.push({ civId, villageId: v.id, since: this.sim.tick, until: this.sim.tick + CONFIG.spies.agitate.months });
  }

  /** Every year: the crown pays its secret police; unpaid, they stop working. */
  yearly(): void {
    const P = CONFIG.unrest.police;
    this.unpaid.clear();
    for (const civ of this.sim.livingCivs()) {
      for (const v of this.sim.villagesOf(civ.id)) {
        const l = Math.min(P.maxLevel, this.sim.buildings.level(v, 'watchhouse'));
        if (l === 0) continue;
        const due = l * P.coinsPerLevel;
        if (civ.treasury >= due) civ.treasury -= due;
        else this.unpaid.add(v.id);
      }
    }
  }

  /** Every month: unrest rises and falls; agitators work and are caught; towns riot and rise. */
  monthly(): void {
    const sim = this.sim;
    const U = CONFIG.unrest;
    // Agitators: caught, gone home, or at work.
    for (let i = this.agitators.length - 1; i >= 0; i--) {
      const a = this.agitators[i];
      const v = sim.village(a.villageId);
      const from = sim.civ(a.civId);
      if (!v || !from || !from.alive || v.civId === a.civId || sim.tick >= a.until) {
        this.agitators.splice(i, 1);
        continue;
      }
      const caught = Math.min(U.agitatorCaughtMax, CONFIG.spies.agitate.caughtPerMonth + this.police(v) * U.police.agitatorCatchPerLevel);
      if (sim.rng.chance(caught)) {
        this.agitators.splice(i, 1);
        sim.spies.caughtAgitator(from, v, sim.tick - a.since);
      }
    }
    const guards = new Map<number, number>();
    const patrol = new Map<number, number>();
    for (const s of sim.war.soldiers) {
      if (s.hp <= 0) continue;
      if (s.patrol !== undefined) patrol.set(s.patrol, (patrol.get(s.patrol) ?? 0) + 1);
      else if (s.state === 'guard') guards.set(s.homeId, (guards.get(s.homeId) ?? 0) + 1);
    }
    for (const v of [...sim.villages]) {
      const civ = sim.civ(v.civId);
      if (!civ) continue;
      const loyal = sim.loyalty.of(v);
      let u = this.of(v);
      const stir = Math.max(0, U.moodBelow - v.mood) * U.perMoodPoint + Math.max(0, U.loyaltyBelow - loyal) * U.perLoyaltyPoint + this.agitatorsIn(v).length * U.perAgitator;
      const calm = U.calm + Math.max(0, v.mood - U.happyAbove) * U.perHappyPoint + this.police(v) * U.police.calmPerLevel + Math.min(U.guardCalmMax, (guards.get(v.id) ?? 0) * U.perGuard) + Math.min(U.patrol.calmMax, (patrol.get(v.id) ?? 0) * U.patrol.calmEach);
      u = Math.max(0, Math.min(100, u + stir - calm));
      this.byVillage.set(v.id, u);
      if (v.population < U.minPeople) continue;
      if (u >= U.riseFrom && civ.capitalId !== v.id && !sim.isRebel(civ.id) && !sim.war.besieged(v) && !sim.war.yielded(v) && sim.rng.chance(U.riseChance * (this.agitatorsIn(v).length > 0 ? U.agitatedRise : 1))) {
        this.rise(v, civ, null);
        continue;
      }
      const watched = Math.min(1, (patrol.get(v.id) ?? 0) / Math.max(1, this.patrolWanted(v)));
      if (u >= U.riotFrom && sim.rng.chance((U.riotChance + ((u - U.riotFrom) / (100 - U.riotFrom)) * U.riotChanceMore) * (1 - U.patrol.riotCut * watched))) this.riot(v);
    }
  }

  /** How many soldiers a town this restless keeps on its streets. */
  /** How troubled the town is, for keeping order: its unrest, or its disloyalty if that is worse. */
  tension(v: Village): number {
    const P = CONFIG.unrest.patrol;
    return Math.max(this.of(v), (P.disloyalBelow - this.sim.loyalty.of(v)) * P.disloyalWeight);
  }

  patrolWanted(v: Village, u = this.tension(v)): number {
    const P = CONFIG.unrest.patrol;
    return Math.min(P.max, Math.max(P.min, Math.round(v.population * P.share * (u / 50))));
  }

  private riot(v: Village): void {
    const sim = this.sim;
    const U = CONFIG.unrest;
    const killed = Math.min(v.population - 1, Math.max(1, Math.round(v.population * U.riotKilled * sim.rng.next() * 2)));
    v.population -= killed;
    v.deathsThisYear += killed;
    const food = v.food * U.riotFoodLost;
    v.food -= food;
    sim.fire.igniteOuter(v, Math.max(1, Math.round(v.huts * U.riotHousesBurned)), 'riot');
    this.byVillage.set(v.id, Math.max(0, this.of(v) - U.riotRelief));
    this.risings.set(v.id, { tick: sim.tick, kind: 'riot', won: false });
    sim.emit({ kind: 'riot', tick: sim.tick, villageName: v.name, civName: sim.civ(v.civId)?.name ?? '?', killed, food: Math.round(food), agitated: this.agitatorsIn(v).length > 0 });
  }

  /**
   * The town rises: the townsfolk take what arms they can find and fight the soldiers in the town.
   * A disloyal governor may lead them (and makes them bolder).
   */
  rise(v: Village, civ: Civ, governor: Character | null): boolean {
    const sim = this.sim;
    const U = CONFIG.unrest;
    const R = U.rising;
    const u = this.of(v);
    const agit = this.agitatorsIn(v).length;
    // The rebels: a share of the people, more the angrier they are; some seize spears and bows from the armoury,
    // the rest take pitchforks. Foreign agents' money and a governor at their head bring more to the cause.
    const bold = 1 + agit * R.perAgitator + (governor ? R.governorBonus : 0);
    const rebels = Math.min(v.population - 2, Math.max(3, Math.round(v.population * R.share * (0.5 + Math.max(u, U.riseFrom) / 100) * bold)));
    // The crown's men in the town: soldiers stationed there or close by, and the loyal part of the town watch,
    // the keep's guards and the secret police, who turn out against the rebels.
    const loyalists = Math.round(v.population * CONFIG.war.soldierShare * (sim.loyalty.of(v) / 100) * R.watchShare + (sim.forts.hasKeep(v) ? R.keepMen : 0) + this.police(v) * R.policeMen);
    if (rebels < 3) return false;
    const leader = governor ?? sim.governors.person(v);
    const lead = leader && leader.alive && (governor || sim.loyalty.of(v) < R.governorJoinsBelow) ? leader : null;
    this.risings.set(v.id, { tick: sim.tick, kind: 'rising', won: true });
    // The town declares itself free, and the fighting begins in its streets.
    const started = sim.loyalty.rebel(v, civ, lead, rebels, loyalists, agit > 0, governor);
    if (!started) {
      this.risings.delete(v.id);
      return false;
    }
    for (let i = this.agitators.length - 1; i >= 0; i--) if (this.agitators[i].villageId === v.id) this.agitators.splice(i, 1);
    sim.fire.igniteOuter(v, Math.max(1, Math.round(v.huts * R.housesBurned)), 'riot');
    return true;
  }

  /** The street fighting is over. Won: the town is free (for now). Lost: the crown holds it, and it is punished. */
  risingOver(v: Village, won: boolean): void {
    const R = CONFIG.unrest.rising;
    this.risings.set(v.id, { tick: this.sim.tick, kind: 'rising', won });
    if (won) this.byVillage.set(v.id, R.afterWin);
    else {
      this.byVillage.set(v.id, R.afterCrushed);
      this.crushed.set(v.id, this.sim.tick + R.crushedYears * CONFIG.time.ticksPerYear);
      this.sim.loyalty.bump(v, -R.crushedLoyalty);
    }
  }

  forgetVillage(id: number): void {
    this.byVillage.delete(id);
    this.crushed.delete(id);
    this.risings.delete(id);
    for (let i = this.agitators.length - 1; i >= 0; i--) if (this.agitators[i].villageId === id) this.agitators.splice(i, 1);
  }
}
