// Diplomacy: what nations think of each other, and what they do about it.
//
// Every nation holds an opinion of every other it has met, from -100 to 100. It
// drifts each year toward what the other has earned: a kind or wise ruler is
// liked, a cruel one feared; old wars are remembered (the side that was attacked
// remembers longest); a shared enemy or a dangerous neighbour draws two nations
// together. Each nation also has a name for keeping its word, its trust.
//
// Nations that think well of each other swear alliances. When an ally is
// attacked, a nation is called to its aid: it sends a body of soldiers to fight
// beside it, or gold if its men cannot get there. Honouring the call wins trust;
// refusing it costs the alliance and the nation's good name. A ruler at peace may
// broker a peace between two warring nations that both respect them. And a
// ruthless ruler may turn on an ally that has been weakened by war: a backstab
// that every other nation remembers.
//
// What a ruler does earns them a name: the Faithful, the Peacemaker, the
// Treacherous, the Oathbreaker. It is theirs for life, and colours how every
// other nation sees them.

import { CONFIG } from '../config';
import type { Character, Civ, Sim } from './sim';
import { pairKey } from './war';

export class DiplomacySystem {
  /** "a>b" -> what a thinks of b. */
  private opinion = new Map<string, number>();
  /** pairKey -> tick the alliance was sworn. */
  private allies = new Map<string, number>();
  /** Civ id -> its good name for keeping its word, 0 to 100. */
  private trust = new Map<number, number>();
  /** "a>b" -> tick b last attacked a (what a remembers). */
  private wronged = new Map<string, number>();
  /** "a>b" -> tick a and b last fought (either way). */
  private fought = new Map<string, number>();
  /** Civ id -> the ruler the trust was last earned under (a new ruler starts with half the old name). */
  private rulerOf = new Map<number, number>();
  /** Ruler id -> deeds, toward a name. */
  private deeds = new Map<number, { honoured: number; refused: number; brokered: number; betrayed: number }>();

  constructor(private sim: Sim) {}

  // ---------------------------------------------------------------- reading

  opinionOf(a: number, b: number): number {
    return this.opinion.get(`${a}>${b}`) ?? 0;
  }

  trustOf(civId: number): number {
    return this.trust.get(civId) ?? CONFIG.diplomacy.trustStart;
  }

  allied(a: number, b: number): boolean {
    return this.allies.has(pairKey(a, b));
  }

  alliesOf(civId: number): Civ[] {
    const out: Civ[] = [];
    for (const k of this.allies.keys()) {
      const [a, b] = k.split('-').map(Number);
      const other = a === civId ? b : b === civId ? a : null;
      if (other === null) continue;
      const c = this.sim.civ(other);
      if (c && c.alive) out.push(c);
    }
    return out.sort((x, y) => x.id - y.id);
  }

  // ---------------------------------------------------------------- the year

  yearly(): void {
    this.newRulers();
    this.drift();
    this.alliances();
    this.brokering();
    this.backstabs();
  }

  /** A new ruler inherits half the nation's name, good or bad. */
  private newRulers(): void {
    const D = CONFIG.diplomacy;
    for (const civ of this.sim.livingCivs()) {
      const was = this.rulerOf.get(civ.id);
      if (was === civ.chiefId) continue;
      this.rulerOf.set(civ.id, civ.chiefId);
      if (was !== undefined) this.trust.set(civ.id, D.trustStart + (this.trustOf(civ.id) - D.trustStart) * D.trustInherited);
    }
  }

  /** What a would come to think of b, given how things stand. */
  private aim(a: Civ, b: Civ, str: Map<number, number>, nb: Map<number, Set<number>>): number {
    const sim = this.sim;
    const D = CONFIG.diplomacy;
    const ruler = sim.characters.get(b.chiefId);
    let t = D.byTrait[ruler?.trait ?? 'brave'] ?? 0;
    t += (this.trustOf(b.id) - D.trustStart) * D.perTrust;
    if (ruler?.epithet) t += D.byEpithet[ruler.epithet] ?? 0;
    const yr = CONFIG.time.ticksPerYear;
    const w = this.wronged.get(`${a.id}>${b.id}`);
    if (w !== undefined) t -= D.wronged * Math.max(0, 1 - (sim.tick - w) / (D.wrongedYears * yr));
    const f = this.fought.get(pairKey(a.id, b.id));
    if (f !== undefined) t -= D.fought * Math.max(0, 1 - (sim.tick - f) / (D.foughtYears * yr));
    if (this.allied(a.id, b.id)) t += D.alliedBonus;
    // Long years of peace and trade breed goodwill.
    if (f === undefined || sim.tick - f > D.peacefulYears * yr) t += D.peaceful;
    // A common enemy: both at war with the same people, or both wronged by it.
    if (sim.war.enemiesOf(a.id).some((e) => sim.war.isFoe(b.id, e))) t += D.sharedEnemy;
    // A dangerous neighbour both share draws them together; a much stronger neighbour is feared.
    const sa = str.get(a.id) ?? 0;
    const sb = str.get(b.id) ?? 0;
    if (sb > sa * D.fearRatio && nb.get(a.id)?.has(b.id)) t -= D.fear;
    for (const c of sim.livingCivs()) {
      if (c.id === a.id || c.id === b.id) continue;
      const sc = str.get(c.id) ?? 0;
      if (sc > Math.max(sa, sb) * D.threatRatio && sim.metPairs.has(pairKey(a.id, c.id)) && sim.metPairs.has(pairKey(b.id, c.id))) {
        t += D.commonThreat;
        break;
      }
    }
    // Kin on two thrones.
    const ra = sim.characters.get(a.chiefId);
    if (ra && ruler && ra.family === ruler.family) t += D.kin;
    return Math.max(-100, Math.min(100, t));
  }

  private drift(): void {
    const sim = this.sim;
    const D = CONFIG.diplomacy;
    const civs = sim.livingCivs();
    const str = new Map(civs.map((c) => [c.id, sim.war.strength(c)]));
    const nb = new Map(civs.map((c) => [c.id, new Set(sim.war.neighbours(c).map((o) => o.id))]));
    for (const a of civs) {
      for (const b of civs) {
        if (a.id === b.id || !sim.metPairs.has(pairKey(a.id, b.id))) continue;
        const k = `${a.id}>${b.id}`;
        const now = this.opinion.get(k) ?? 0;
        this.opinion.set(k, now + (this.aim(a, b, str, nb) - now) * D.driftPerYear);
      }
    }
    // The dead are forgotten.
    for (const k of [...this.opinion.keys()]) {
      const [a, b] = k.split('>').map(Number);
      if (!sim.civ(a)?.alive || !sim.civ(b)?.alive) this.opinion.delete(k);
    }
    for (const k of [...this.allies.keys()]) {
      const [a, b] = k.split('-').map(Number);
      if (!sim.civ(a)?.alive || !sim.civ(b)?.alive) this.allies.delete(k);
    }
  }

  /** Nations that think well of each other swear alliances; alliances gone sour lapse. */
  private alliances(): void {
    const sim = this.sim;
    const D = CONFIG.diplomacy;
    const civs = sim.livingCivs();
    for (const k of [...this.allies.keys()]) {
      const [a, b] = k.split('-').map(Number);
      if (this.opinionOf(a, b) < D.lapseBelow || this.opinionOf(b, a) < D.lapseBelow) {
        this.allies.delete(k);
        sim.emit({ kind: 'roadNews', tick: sim.tick, text: `The alliance between ${sim.civ(a)?.name} and ${sim.civ(b)?.name} lapsed, each having grown cold toward the other.` });
      }
    }
    for (const a of civs) {
      if (this.alliesOf(a.id).length >= D.maxAllies) continue;
      for (const b of civs) {
        if (b.id <= a.id || this.allied(a.id, b.id) || !sim.metPairs.has(pairKey(a.id, b.id))) continue;
        if (this.alliesOf(b.id).length >= D.maxAllies) continue;
        if (sim.war.isFoe(a.id, b.id)) continue;
        if (this.opinionOf(a.id, b.id) < D.allyAt || this.opinionOf(b.id, a.id) < D.allyAt) continue;
        // A nation with a name for treachery finds few who will swear with it.
        if (Math.min(this.trustOf(a.id), this.trustOf(b.id)) < D.allyMinTrust) continue;
        if (!sim.rng.chance(D.allyChance)) continue;
        this.allies.set(pairKey(a.id, b.id), sim.tick);
        sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${this.ruler(a)} of ${a.name} and ${this.ruler(b)} of ${b.name} swore an alliance, each to come to the other's aid in war.` });
        break;
      }
    }
  }

  private ruler(c: Civ): string {
    const r = this.sim.characters.get(c.chiefId);
    return r ? `${r.name}${r.epithet ? ` ${r.epithet}` : ''}` : c.name;
  }

  private deed(c: Character, k: 'honoured' | 'refused' | 'brokered' | 'betrayed'): void {
    const d = this.deeds.get(c.id) ?? { honoured: 0, refused: 0, brokered: 0, betrayed: 0 };
    d[k]++;
    this.deeds.set(c.id, d);
    // A name, once earned, sticks; treachery overrides any good one.
    const D = CONFIG.diplomacy.names;
    const was = c.epithet;
    if (d.betrayed >= 1) c.epithet = 'the Treacherous';
    else if (d.refused >= D.oathbreaker && !c.epithet) c.epithet = 'the Oathbreaker';
    else if (d.brokered >= D.peacemaker && !c.epithet) c.epithet = 'the Peacemaker';
    else if (d.honoured >= D.faithful && !c.epithet) c.epithet = 'the Faithful';
    if (c.epithet && c.epithet !== was) this.sim.emit({ kind: 'roadNews', tick: this.sim.tick, text: `From that day ${c.name} ${c.family} was known as ${c.name} ${c.epithet}.` });
  }

  private earn(civId: number, n: number): void {
    this.trust.set(civId, Math.max(0, Math.min(100, this.trustOf(civId) + n)));
  }

  private shift(a: number, b: number, n: number): void {
    const k = `${a}>${b}`;
    this.opinion.set(k, Math.max(-100, Math.min(100, (this.opinion.get(k) ?? 0) + n)));
  }

  // ---------------------------------------------------------------- war

  /**
   * A war has begun: it is remembered, and each side's allies are called to its aid. An ally that answers sends a
   * body of soldiers to fight beside it (or gold, if its men cannot get there); one that refuses breaks the alliance.
   */
  warBegun(attacker: Civ, defender: Civ, cause: string): void {
    const sim = this.sim;
    const D = CONFIG.diplomacy;
    this.wronged.set(`${defender.id}>${attacker.id}`, sim.tick);
    this.fought.set(pairKey(attacker.id, defender.id), sim.tick);
    // Everyone who knows the defender thinks a little worse of an attacker who struck an unoffending people.
    if (cause !== 'rebellion' && cause !== 'civil war') {
      for (const c of sim.livingCivs()) if (c.id !== attacker.id && c.id !== defender.id && sim.metPairs.has(pairKey(c.id, defender.id))) this.shift(c.id, attacker.id, -D.aggression * Math.max(0, this.opinionOf(c.id, defender.id)) / 50);
    }
    // (An ally that joins a war does not in turn call its own allies: alliances do not drag the whole world in.)
    if (cause === 'alliance') return;
    for (const [side, foe, called] of [[defender, attacker, D.defendChance], [attacker, defender, D.joinAttackChance]] as [Civ, Civ, number][]) {
      for (const ally of this.alliesOf(side.id)) {
        if (ally.id === foe.id) continue;
        // Already fighting that foe: the alliance is honoured as it is.
        if (sim.war.isFoe(ally.id, foe.id)) continue;
        // An ally with its own wars to fight, and no strength to spare, is excused; nobody holds it against them.
        const front = sim.war.canOpenFront(ally, foe);
        if (sim.war.warOf(ally.id) && !front) continue;
        const r = sim.characters.get(ally.chiefId);
        if (!r) continue;
        // Will it answer? Liking for its ally, its own good name, its ruler's temper, and whether it dares the foe.
        let p = called + this.opinionOf(ally.id, side.id) * D.perOpinion + (this.trustOf(ally.id) - D.trustStart) * D.perTrustHonour + (D.honourByTrait[r.trait] ?? 0);
        if (sim.war.strength(foe) > sim.war.strength(ally) * D.dareRatio) p -= D.fearful;
        if (this.opinionOf(ally.id, foe.id) > D.friendOfFoe) p -= D.fearful;
        if (sim.rng.chance(Math.max(0.05, Math.min(0.95, p)))) {
          // Strong enough and close enough: it declares war itself and opens a second front. Otherwise it sends men or gold.
          if (front && sim.rng.chance(D.frontChance)) {
            this.earn(ally.id, D.honourTrust);
            this.shift(side.id, ally.id, D.honourOpinion);
            this.deed(r, 'honoured');
            sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${this.ruler(ally)} of ${ally.name} came to the aid of ${side.name}, declaring war on ${foe.name} and marching on it from the other side.` });
            sim.war.declareWar(ally, foe, 'alliance', null);
            continue;
          }
          const sent = sim.war.sendAid(ally, side, foe);
          this.earn(ally.id, D.honourTrust);
          this.shift(side.id, ally.id, D.honourOpinion);
          this.shift(foe.id, ally.id, -D.honourOpinion);
          this.deed(r, 'honoured');
          sim.emit({ kind: 'roadNews', tick: sim.tick, text: sent.men > 0
            ? `${this.ruler(ally)} of ${ally.name} came to the aid of ${side.name}, sending ${sent.men} soldiers to fight beside them against ${foe.name}.`
            : `${this.ruler(ally)} of ${ally.name} came to the aid of ${side.name} with ${Math.round(sent.gold)} gold for the war against ${foe.name}, its own men being unable to reach them.` });
        } else {
          this.allies.delete(pairKey(ally.id, side.id));
          this.earn(ally.id, -D.refuseTrust);
          this.shift(side.id, ally.id, -D.refuseOpinion);
          this.deed(r, 'refused');
          sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${this.ruler(ally)} of ${ally.name} refused to honour the alliance when ${side.name} called for aid against ${foe.name}. The alliance was broken.` });
        }
      }
    }
  }

  /** A war is over: the memory of it stays. */
  warEnded(a: number, b: number): void {
    this.fought.set(pairKey(a, b), this.sim.tick);
  }

  /**
   * A ruler respected by both sides of a long war may bring them to the table. Kind and wise rulers try hardest;
   * it wins them both sides' gratitude and a good name.
   */
  private brokering(): void {
    const sim = this.sim;
    const D = CONFIG.diplomacy;
    for (const war of sim.war.wars) {
      if (war.over || war.raid) continue;
      if (sim.tick - war.startTick < D.brokerAfterYears * CONFIG.time.ticksPerYear) continue;
      const a = sim.civ(war.attackerId);
      const b = sim.civ(war.defenderId);
      if (!a || !b || sim.isRebel(b.id) || b.rebelOf === a.id) continue;
      let best: Civ | null = null;
      let bestScore = -Infinity;
      for (const c of sim.livingCivs()) {
        if (c.id === a.id || c.id === b.id || sim.war.warOf(c.id)) continue;
        if (!sim.metPairs.has(pairKey(c.id, a.id)) || !sim.metPairs.has(pairKey(c.id, b.id))) continue;
        const respect = Math.min(this.opinionOf(a.id, c.id), this.opinionOf(b.id, c.id));
        if (respect < D.brokerRespect) continue;
        if (respect > bestScore) {
          bestScore = respect;
          best = c;
        }
      }
      if (!best) continue;
      const r = sim.characters.get(best.chiefId);
      if (!r) continue;
      // The attacker must be ready to listen: a war going badly, or long, or a ruler not bent on conquest.
      const weary = (sim.tick - war.startTick) / CONFIG.time.ticksPerYear / CONFIG.war.maxWarYears;
      const p = (D.brokerByTrait[r.trait] ?? 0.1) * (0.5 + weary) * (war.deadAttackers > war.deadDefenders ? 1.5 : 1);
      if (!sim.rng.chance(p)) continue;
      sim.war.callOff(war, 'brokered');
      this.earn(best.id, D.brokerTrust);
      this.shift(a.id, best.id, D.brokerOpinion);
      this.shift(b.id, best.id, D.brokerOpinion);
      this.deed(r, 'brokered');
      sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${this.ruler(best)} of ${best.name} brokered a peace between ${a.name} and ${b.name}, and both laid down their arms.` });
    }
  }

  /**
   * A ruthless ruler may turn on an ally: one much weaker, worn down by a war lately ended, whose towns lie in reach.
   * The alliance is broken without warning and the army marches. Every nation hears of it.
   */
  private backstabs(): void {
    const sim = this.sim;
    const D = CONFIG.diplomacy;
    for (const a of sim.livingCivs()) {
      const r = sim.characters.get(a.chiefId);
      if (!r) continue;
      const temper = (D.stabByTrait[r.trait] ?? 0) * (0.5 + sim.lords.ambition(r));
      if (temper <= 0) continue;
      for (const b of this.alliesOf(a.id)) {
        if (!sim.war.canOpenFront(a, b)) continue;
        const busy = !!sim.war.warOf(b.id);
        if (!sim.war.neighbours(a).some((c) => c.id === b.id)) continue;
        const ratio = sim.war.strength(a) / Math.max(1, sim.war.strength(b));
        if (ratio < D.stabRatio) continue;
        // Worn down by a war lately ended: the moment to strike.
        const lately = sim.war.restingSince(b.id);
        const worn = busy || (lately !== undefined && sim.tick - lately < D.stabWornYears * CONFIG.time.ticksPerYear);
        if (!sim.rng.chance(temper * (worn ? 2 : 1) * Math.max(0, 1 - this.opinionOf(a.id, b.id) / 100))) continue;
        this.allies.delete(pairKey(a.id, b.id));
        this.earn(a.id, -D.stabTrust);
        this.wronged.set(`${b.id}>${a.id}`, sim.tick);
        this.shift(b.id, a.id, -100);
        for (const c of sim.livingCivs()) if (c.id !== a.id && c.id !== b.id && sim.metPairs.has(pairKey(c.id, a.id))) this.shift(c.id, a.id, -D.stabOthers);
        this.deed(r, 'betrayed');
        sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${r.name} ${r.family} of ${a.name} broke their alliance with ${b.name} without warning and marched on their old friends while they were ${busy ? 'busy with another war' : 'still weak from war'}.` });
        sim.war.declareWar(a, b, 'treachery', null);
        break;
      }
    }
  }

  /** For the panel: how a nation is seen. */
  standing(civId: number): string {
    const t = this.trustOf(civId);
    return t >= 75 ? 'trusted by all' : t >= 55 ? 'keeps its word' : t >= 35 ? 'doubted' : 'not to be trusted';
  }

}
