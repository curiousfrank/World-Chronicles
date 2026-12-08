// Loyalty: how much each village holds to its capital, and what happens when it doesn't.
//
// Every village but the capital has a loyalty to the crown, from 0 to 100. It
// rises when taxes are light, the village does well, its governor is kind or
// wise and its chief is a just one; it falls when taxes are heavy, when the
// capital drags its young men off to war, and while a conquered town is still
// foreign. A disloyal village sends less in taxes and fewer soldiers, then
// none at all, and if it stays that way its governor leads it out of the
// kingdom as a nation of its own, and the old king marches to take it back.
//
// The chief's heirs have renown, won by kindness and good sense with the
// villages, or by daring in war. When a chief dies, a rival heir with more
// renown than the new chief may claim the throne: the villages least loyal to
// the crown follow the rival, and the kingdom falls into civil war.

import { CONFIG } from '../config';
import type { Character, Civ, Sim, Village } from './sim';
import { snap } from './sim';

export class LoyaltySystem {
  private byVillage = new Map<number, number>();
  /** Years in a row each village has been on the edge of revolt. */
  private brink = new Map<number, number>();
  /** Recent conscription, as a share of each village's people (fades year by year). */
  private levied = new Map<number, number>();
  /** Tick each village was taken by its present people (for assimilation). */
  private takenTick = new Map<number, number>();

  constructor(private sim: Sim) {}

  /** A village's loyalty to its capital, 0 to 100 (the capital is always 100). */
  of(v: Village): number {
    const civ = this.sim.civ(v.civId);
    if (civ && civ.capitalId === v.id) return 100;
    return this.byVillage.get(v.id) ?? CONFIG.loyalty.start;
  }

  /** Share of what the crown asks for (taxes, soldiers) that a village actually gives. */
  compliance(v: Village): number {
    const l = this.of(v);
    const c = CONFIG.loyalty;
    // A restless town holds back some of what it would give.
    const calm = this.sim.unrest.calmShare(v);
    if (l >= c.fullFrom) return calm;
    if (l <= c.refuseBelow) return 0;
    return ((l - c.refuseBelow) / (c.fullFrom - c.refuseBelow)) * calm;
  }

  /** Share of the village's people taken as soldiers lately (fading). */
  leviedShare(v: Village): number {
    return this.levied.get(v.id) ?? 0;
  }

  /** Loyalty won (or lost) at once: a royal visit. */
  bump(v: Village, n: number): void {
    const civ = this.sim.civ(v.civId);
    if (civ && civ.capitalId === v.id) return;
    this.byVillage.set(v.id, Math.max(0, Math.min(100, this.of(v) + n)));
  }

  /** The capital took this many of the village's people as soldiers. */
  conscripted(v: Village, n: number): void {
    if (n <= 0 || v.population <= 0) return;
    const civ = this.sim.civ(v.civId);
    if (civ && civ.capitalId === v.id) return;
    this.levied.set(v.id, (this.levied.get(v.id) ?? 0) + n / (v.population + n));
  }

  /** A village changed hands by conquest: it starts out resentful and foreign. */
  captured(v: Village): void {
    this.byVillage.set(v.id, CONFIG.loyalty.afterCapture);
    this.takenTick.set(v.id, this.sim.tick);
    this.brink.delete(v.id);
  }

  /** How foreign a conquered village still feels, 1 just taken down to 0 once assimilated. */
  foreignness(v: Village): number {
    const t = this.takenTick.get(v.id);
    if (t === undefined) return 0;
    const years = (this.sim.tick - t) / CONFIG.time.ticksPerYear;
    return Math.max(0, 1 - years / CONFIG.loyalty.assimilationYears);
  }

  /** What loyalty a village is drifting toward, with the reasons, for the panel. */
  target(v: Village): { value: number; reasons: string[] } {
    const sim = this.sim;
    const c = CONFIG.loyalty;
    const civ = sim.civ(v.civId);
    const reasons: string[] = [];
    if (!civ) return { value: 50, reasons };
    let t = c.base;
    const tax = sim.trade.taxRate(civ) - CONFIG.trade.taxRate;
    if (Math.abs(tax) > 0.001) {
      t -= tax * c.perTaxShare;
      reasons.push(tax > 0 ? 'heavy taxes' : 'light taxes');
    }
    const thriving = (v.mood - 50) * c.perMoodPoint;
    t += thriving;
    if (thriving > 3) reasons.push('thriving');
    else if (thriving < -3) reasons.push('hard times');
    const levy = this.levied.get(v.id) ?? 0;
    if (levy > 0.01) {
      t -= Math.min(c.levyMax, levy * c.perLevyShare);
      reasons.push('men taken for war');
    }
    const gov = sim.governors.person(v);
    if (gov) {
      const g = c.governorByTrait[gov.trait];
      t += g;
      if (g >= 3) reasons.push(`a ${gov.trait} governor`);
      if (g <= -3) reasons.push(`a ${gov.trait} governor`);
    }
    if ((v.royalVisit ?? -1) > sim.tick) {
      t += CONFIG.royals.visitLoyalty * 0.5;
      reasons.push('a royal visit');
    }
    if (gov?.favour) {
      t += gov.favour;
      if (gov.favour >= 3) reasons.push('a governor in favour at court');
    }
    const chief = sim.characters.get(civ.chiefId);
    if (chief) {
      const k = c.chiefByTrait[chief.trait];
      t += k;
      if (Math.abs(k) >= 3) reasons.push(`a ${chief.trait} king`);
    }
    const capital = sim.village(civ.capitalId);
    if (capital) {
      const far = Math.max(0, Math.hypot(capital.x - v.x, capital.y - v.y) - c.farFromTiles) * c.perFarTile;
      t -= Math.min(c.farMax, far);
      if (far > 3) reasons.push('far from the capital');
    }
    const foreign = this.foreignness(v);
    if (foreign > 0.05) {
      t -= foreign * c.foreignPenalty;
      reasons.push('newly conquered');
    }
    return { value: Math.max(0, Math.min(100, t)), reasons };
  }

  /** Once a year: loyalty drifts, conscription is forgotten a little, the worst-treated villages rise up. */
  yearly(): void {
    const sim = this.sim;
    const c = CONFIG.loyalty;
    for (const id of [...this.byVillage.keys()]) if (!sim.village(id)) this.forgetVillage(id);
    for (const [id, n] of this.levied) this.levied.set(id, n * (1 - c.levyFadePerYear));
    for (const civ of sim.livingCivs()) this.growRenown(civ);
    for (const v of [...sim.villages]) {
      const civ = sim.civ(v.civId);
      if (!civ || civ.capitalId === v.id) continue;
      const now = this.of(v);
      const next = now + (this.target(v).value - now) * c.changePerYear;
      this.byVillage.set(v.id, next);
      // A town under siege, or one that has opened its gates to the enemy, has other things on its mind.
      if (next < c.revoltBelow && v.population >= c.revoltMinPeople && !sim.war.besieged(v) && !sim.war.yielded(v)) {
        const years = (this.brink.get(v.id) ?? 0) + 1;
        this.brink.set(v.id, years);
        // The governor leads the town in a rising: it has to beat the soldiers in the town to break away.
        if (years >= c.revoltAfterYears && sim.rng.chance(c.revoltChancePerYear)) {
          const gov = sim.governors.person(v);
          if (!sim.unrest.rise(v, civ, gov && gov.alive ? gov : null)) this.brink.delete(v.id);
        }
      } else this.brink.delete(v.id);
    }
  }

  /** A rising won: the town leaves the kingdom under its leader (its governor, or one of its own), and the crown marches on it. */
  revolt(v: Village, civ: Civ, by: Character | null): void {
    const sim = this.sim;
    const gov = by && sim.governors.person(v)?.id === by.id ? by : null;
    const leader = by ?? sim.newCharacter(sim.newFamily(), sim.rng.int(30, 45), null);
    sim.governors.forgetVillage(v.id, true);
    const rebel = sim.breakAway(v, civ, leader);
    this.byVillage.delete(v.id);
    this.brink.delete(v.id);
    this.takenTick.delete(v.id);
    sim.emit({ kind: 'villageRevolted', tick: sim.tick, villageName: v.name, oldCiv: civ.name, newCiv: rebel.name, leader: snap(leader), wasGovernor: gov !== null });
    sim.war.declareWar(civ, rebel, 'rebellion', v);
  }

  /** Heirs win renown: kind and wise ones by dealing well with the villages, brave ones in war. */
  private growRenown(civ: Civ): void {
    const sim = this.sim;
    const c = CONFIG.loyalty;
    const atWar = sim.war.enemyOf(civ.id) !== null;
    for (const id of civ.heirIds) {
      const h = sim.char(id);
      if (h.age < CONFIG.chiefs.adultAge) continue;
      let gain = c.renownByTrait[h.trait];
      if (atWar) gain += h.trait === 'brave' ? c.renownBraveInWar : c.renownInWar;
      h.renown = Math.max(0, Math.min(100, (h.renown ?? 0) + gain));
    }
  }

  /**
   * A chief has died and an heir taken the throne. A rival heir with more renown may
   * claim it too: if villages will follow, the kingdom splits and goes to war with itself.
   */
  succession(civ: Civ, successor: Character, rivals: Character[]): void {
    const sim = this.sim;
    const c = CONFIG.loyalty;
    const rival = rivals.filter((r) => r.alive).sort((a, b) => (b.renown ?? 0) - (a.renown ?? 0))[0];
    if (!rival || (rival.renown ?? 0) < (successor.renown ?? 0) + c.claimRenownLead) return;
    // The villages least loyal to the crown back the claimant, up to half the kingdom.
    const villages = sim.villagesOf(civ.id).filter((v) => v.id !== civ.capitalId && !sim.war.yielded(v));
    const backers = villages.filter((v) => this.of(v) < c.backClaimantBelow + (rival.renown ?? 0) * c.backPerRenown).sort((a, b) => this.of(a) - this.of(b));
    const take = backers.slice(0, Math.floor((villages.length + 1) / 2));
    if (take.length === 0) return;
    civ.heirIds = civ.heirIds.filter((id) => id !== rival.id);
    // The biggest backer becomes the claimant's seat; the rest go with it.
    take.sort((a, b) => b.population - a.population || a.id - b.id);
    const rebel = sim.breakAway(take[0], civ, rival);
    for (const v of take.slice(1)) sim.changeHands(v, rebel);
    // Their governors go over to the claimant and keep their posts; the new seat is ruled in person.
    for (const v of take) sim.governors.transfer(v, rebel.id);
    for (const v of take) {
      this.byVillage.set(v.id, c.start);
      this.brink.delete(v.id);
    }
    sim.emit({ kind: 'civilWar', tick: sim.tick, oldCiv: civ.name, newCiv: rebel.name, king: snap(successor), claimant: snap(rival), seat: take[0].name, villages: take.length });
    sim.war.declareWar(rebel, civ, 'civil war', null);
  }

  forgetVillage(id: number): void {
    this.byVillage.delete(id);
    this.brink.delete(id);
    this.levied.delete(id);
    this.takenTick.delete(id);
  }
}
