// Lords and heroes: the people who hold a kingdom together, or pull it apart.
//
// Every town but the capital has a governor (an elder, in a small village), and a
// town of any size may bring forth a hero of its own: a local champion who leads
// its men when enemies come. Each of them has an ambition and a standing with the
// people who matter to them: the king, the king's heirs, and each other.
//
// A lord who thinks well of the crown sends men and taxes when asked. One who
// resents it holds them back, and an ambitious one who resents it plots: they may
// lead their town out of the kingdom, or open its gates to an enemy army. A king
// who hears of a plot (or only fears one) may recall the governor or have them
// arrested, and how that is done is remembered by every other lord. When the
// throne falls vacant, the lords take sides by their ties to the contenders.

import { CONFIG } from '../config';
import type { Character, Civ, Sim, Village } from './sim';

/** What a lord thinks of someone, -100 (hates them) to 100 (would die for them). */
type Ties = Map<number, number>;

export class LordSystem {
  /** Town id -> its own hero (a local champion, not one of the nation's great heroes). */
  private heroes = new Map<number, number>();
  /** Lord's character id -> what they think of others. */
  private ties = new Map<number, Ties>();
  /** A fixed liking or dislike between two people, drawn when they first meet. */
  private affinity = new Map<string, number>();
  /** Civ id -> ticks of arrests and recalls its rulers have made (the other lords remember). */
  private purges = new Map<number, { tick: number; deserved: boolean }[]>();
  /** War:town pairs whose lord has already refused a call to arms (told once). */
  private refusedTold = new Set<string>();
  /** Civ id -> when its ruler last acted against a lord. */
  private lastPurge = new Map<number, number>();

  constructor(private sim: Sim) {}

  // ---------------------------------------------------------------- who is who

  /** The town's own hero, if it has one living. */
  heroOf(v: Village): Character | null {
    const id = this.heroes.get(v.id);
    const h = id !== undefined ? this.sim.characters.get(id) : undefined;
    return h && h.alive ? h : null;
  }

  /** The town a hero of a town belongs to. */
  townOfHero(charId: number): Village | null {
    for (const [vid, id] of this.heroes) if (id === charId) return this.sim.village(vid) ?? null;
    return null;
  }

  /** "Village elder" for a village, "lord" for a town: the king and queen alone rule the capital. */
  title(v: Village): string {
    return v.population < CONFIG.lords.elderBelow ? 'village elder' : 'lord';
  }

  /** How ambitious a person is, 0 to 1, drawn once. */
  ambition(c: Character): number {
    if (c.ambition === undefined) {
      const L = CONFIG.lords;
      // Brave and cruel people reach for more; kind ones less.
      const bias = c.trait === 'brave' || c.trait === 'cruel' ? 0.15 : c.trait === 'kind' ? -0.12 : 0;
      c.ambition = Math.max(0, Math.min(1, this.sim.rng.next() * L.ambitionSpread + bias + (1 - L.ambitionSpread) / 2));
    }
    return c.ambition;
  }

  /** What a thinks of b (0 if they have never had dealings). */
  tie(a: number, b: number): number {
    return this.ties.get(a)?.get(b) ?? 0;
  }

  /** What the town's lord (its governor) thinks of the crown, 0 to 100; 50 when there is no governor. */
  regard(v: Village): number {
    const civ = this.sim.civ(v.civId);
    const gov = this.sim.governors.person(v);
    if (!civ || !gov || !gov.alive || civ.capitalId === v.id) return 50;
    return 50 + this.tie(gov.id, civ.chiefId) / 2;
  }

  /** Share of what the crown asks (men, taxes) that the town's lord is willing to send, 0 to 1. */
  willing(v: Village): number {
    const L = CONFIG.lords;
    const r = this.regard(v);
    if (r >= L.fullFrom) return 1;
    if (r <= L.refuseBelow) return 0;
    return (r - L.refuseBelow) / (L.fullFrom - L.refuseBelow);
  }

  /** The governor is plotting against the crown: resentful and ambitious enough to act. */
  plotting(v: Village): boolean {
    const gov = this.sim.governors.person(v);
    if (!gov || !gov.alive) return false;
    return this.regard(v) < CONFIG.lords.plotBelow && this.ambition(gov) >= CONFIG.lords.plotAmbition;
  }

  /** A lord refused the king's call to arms in this war: news, told once a war. */
  refused(warId: number, v: Village): void {
    const key = `${warId}:${v.id}`;
    if (this.refusedTold.has(key)) return;
    this.refusedTold.add(key);
    const gov = this.sim.governors.person(v);
    const civ = this.sim.civ(v.civId);
    if (!gov || !civ) return;
    const king = this.sim.char(civ.chiefId);
    this.sim.emit({ kind: 'roadNews', tick: this.sim.tick, text: `${gov.name} ${gov.family}, ${this.title(v)} of ${v.name}, refused ${king.name}'s call to arms: not one man of ${v.name} marched for the crown.` });
  }

  // ---------------------------------------------------------------- the year

  yearly(): void {
    this.heroesYear();
    this.drift();
    this.suspicion();
    this.plots();
  }

  /** Towns bring forth heroes of their own; heroes age, win renown, and may die. */
  private heroesYear(): void {
    const sim = this.sim;
    const L = CONFIG.lords;
    for (const [vid, id] of [...this.heroes]) {
      const v = sim.village(vid);
      const h = sim.characters.get(id);
      if (!v || !h || !h.alive) {
        this.heroes.delete(vid);
        continue;
      }
      h.age++;
      h.renown = Math.min(100, (h.renown ?? 0) + L.heroRenownPerYear);
      if (sim.rng.chance(sim.deathChance(h.age, h))) {
        h.alive = false;
        this.heroes.delete(vid);
      }
    }
    for (const v of sim.villages) {
      const civ = sim.civ(v.civId);
      if (!civ || civ.capitalId === v.id || this.heroOf(v) || v.population < L.heroMinPeople) continue;
      if (!sim.rng.chance(L.heroChancePerYear)) continue;
      const h = sim.newCharacter(sim.newFamily(), sim.rng.int(L.heroAge[0], L.heroAge[1]), null);
      h.heroOf = civ.id;
      h.renown = L.heroStartRenown;
      this.ambition(h);
      this.heroes.set(v.id, h.id);
      sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${h.name} ${h.family} became a hero of ${v.name}, ${HERO_FAME[h.trait]}.` });
    }
  }

  /** The people a lord has dealings with: their king, the grown heirs, and the other great figure of their town. */
  private contacts(civ: Civ, v: Village, self: Character): Character[] {
    const sim = this.sim;
    const out: Character[] = [];
    const king = sim.characters.get(civ.chiefId);
    if (king && king.alive) out.push(king);
    for (const id of civ.heirIds) {
      const h = sim.characters.get(id);
      if (h && h.alive && h.age >= CONFIG.chiefs.adultAge) out.push(h);
    }
    const gov = sim.governors.person(v);
    const hero = this.heroOf(v);
    for (const o of [gov, hero]) if (o && o.alive && o.id !== self.id) out.push(o);
    return out;
  }

  private affinityOf(a: number, b: number): number {
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    let n = this.affinity.get(key);
    if (n === undefined) {
      n = (this.sim.rng.next() * 2 - 1) * CONFIG.lords.affinitySpread;
      this.affinity.set(key, n);
    }
    return n;
  }

  /** What a lord would come to think of someone, given how things stand. */
  private aim(lord: Character, v: Village, civ: Civ, other: Character): number {
    const sim = this.sim;
    const L = CONFIG.lords;
    let t = this.affinityOf(lord.id, other.id);
    if (lord.family === other.family) t += L.sameFamily;
    const amb = this.ambition(lord);
    if (other.id === civ.chiefId) {
      t += L.kingBase + L.kingByTrait[other.trait] + (lord.favour ?? 0) * L.perFavour;
      // Men dragged off to war, heavy taxes, and the crown's purges sour a lord; ambition makes them chafe at any master.
      t -= Math.min(L.levyMax, sim.loyalty.leviedShare(v) * L.perLevyShare);
      t -= Math.max(0, sim.trade.taxRate(civ) - CONFIG.trade.taxRate) * L.perTaxShare;
      t -= amb * L.ambitionChafe;
      for (const p of this.purges.get(civ.id) ?? []) {
        const years = (sim.tick - p.tick) / CONFIG.time.ticksPerYear;
        if (years < L.purgeMemoryYears) t += (p.deserved ? L.purgeDeserved : -L.purgeFear) * (1 - years / L.purgeMemoryYears);
      }
      // A conquered town's lord is slow to love the conquerors.
      t -= sim.loyalty.foreignness(v) * L.foreignChafe;
    } else if (civ.heirIds.includes(other.id)) {
      // Heirs court the lords: a famous, ambitious heir wins friends; kind and wise ones are liked.
      t += (other.renown ?? 0) * L.perHeirRenown + this.ambition(other) * L.heirCourts + L.heirByTrait[other.trait];
    } else {
      // The other great figure of the town: governor and hero get on, or don't.
      t += L.townBase + L.heirByTrait[other.trait] + (other.renown ?? 0) * 0.1;
    }
    return Math.max(-100, Math.min(100, t));
  }

  /** Each year, what every lord thinks of the people around them drifts toward how things stand. */
  private drift(): void {
    const sim = this.sim;
    const L = CONFIG.lords;
    const alive = new Set<number>();
    for (const v of sim.villages) {
      const civ = sim.civ(v.civId);
      if (!civ || civ.capitalId === v.id) continue;
      for (const lord of [sim.governors.person(v), this.heroOf(v)]) {
        if (!lord || !lord.alive) continue;
        alive.add(lord.id);
        let ties = this.ties.get(lord.id);
        if (!ties) {
          ties = new Map();
          this.ties.set(lord.id, ties);
        }
        const seen = new Set<number>();
        for (const o of this.contacts(civ, v, lord)) {
          seen.add(o.id);
          const target = this.aim(lord, v, civ, o);
          const now = ties.get(o.id);
          ties.set(o.id, now === undefined ? target * L.firstMeeting : now + (target - now) * L.driftPerYear);
        }
        for (const id of [...ties.keys()]) if (!seen.has(id)) ties.delete(id);
      }
    }
    for (const id of [...this.ties.keys()]) if (!alive.has(id)) this.ties.delete(id);
  }

  /** A suspicious ruler acts against governors they believe are plotting: a recall, or an arrest. */
  private suspicion(): void {
    const sim = this.sim;
    const L = CONFIG.lords;
    for (const civ of sim.livingCivs()) {
      const king = sim.characters.get(civ.chiefId);
      if (!king || !king.alive) continue;
      const S = L.suspect[king.trait];
      // A king acts against a lord only now and then: a purge every year would empty the court.
      if (sim.tick - (this.lastPurge.get(civ.id) ?? -1e9) < L.purgeGapYears * CONFIG.time.ticksPerYear) continue;
      let acted = false;
      for (const v of sim.villagesOf(civ.id)) {
        if (acted) break;
        const gov = sim.governors.person(v);
        if (!gov || !gov.alive || civ.capitalId === v.id) continue;
        // Something must reach the king first: word of a real plot (secret police hear more), or whispers about a
        // lord known to be sour. Then they judge it: the truth, clouded by their judgement and coloured by their temper.
        const plot = this.plotting(v);
        const leak = plot && sim.rng.chance(L.plotLeak + sim.unrest.police(v) * L.plotLeakPerPolice);
        const whisper = this.regard(v) < L.whisperBelow && sim.rng.chance(L.whisperChance);
        if (!leak && !whisper) continue;
        const seen = this.regard(v) + (sim.rng.next() * 2 - 1) * S.noise + S.bias - (leak ? L.plotLeakWeight : 0);
        if (seen >= L.suspectBelow) continue;
        this.lastPurge.set(civ.id, sim.tick);
        acted = true;
        if (sim.rng.chance(S.arrest)) this.arrest(civ, king, v, gov, plot);
        else this.recall(civ, king, v, gov, plot);
      }
    }
  }

  private recall(civ: Civ, king: Character, v: Village, gov: Character, plot: boolean): void {
    const sim = this.sim;
    sim.governors.dismiss(v);
    this.remember(civ.id, plot);
    // A town that liked its governor is put out by the recall.
    if (gov.trait === 'kind' || gov.trait === 'wise') sim.loyalty.bump(v, -CONFIG.lords.popularLoss / 2);
    sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${king.name} ${king.family} of ${civ.name}, doubting ${gov.name} ${gov.family}, recalled them from ${v.name} and sent a new ${this.title(v)} in their place.` });
  }

  private arrest(civ: Civ, king: Character, v: Village, gov: Character, plot: boolean): void {
    const sim = this.sim;
    const L = CONFIG.lords;
    // A plotter with a town behind them may slip the guards and raise it in revolt.
    const escape = plot ? this.ambition(gov) * L.escapeChance + (sim.loyalty.of(v) < L.escapeLoyalty ? L.escapeDisloyal : 0) : 0;
    if (sim.rng.chance(escape)) {
      sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${king.name} ${king.family} sent soldiers to arrest ${gov.name} ${gov.family}, ${this.title(v)} of ${v.name}, but they were warned in time and called the town to arms against the crown.` });
      this.remember(civ.id, true);
      sim.unrest.rise(v, civ, gov);
      return;
    }
    sim.governors.dismiss(v);
    this.remember(civ.id, plot);
    if (gov.trait === 'kind' || gov.trait === 'wise') sim.loyalty.bump(v, -L.popularLoss);
    // A cruel ruler puts the traitor (or the merely suspected) to death; the rest are kept in chains.
    if (king.trait === 'cruel' && sim.rng.chance(L.cruelExecutes)) {
      gov.alive = false;
      sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${king.name} ${king.family} of ${civ.name} had ${gov.name} ${gov.family}, ${this.title(v)} of ${v.name}, seized and put to death for treason${plot ? '' : ', though there was little proof'}.` });
    } else {
      gov.captive = true;
      sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${king.name} ${king.family} of ${civ.name} had ${gov.name} ${gov.family}, ${this.title(v)} of ${v.name}, arrested and thrown in chains on suspicion of treason${plot ? '' : ', though there was little proof'}.` });
    }
  }

  private remember(civId: number, deserved: boolean): void {
    const list = (this.purges.get(civId) ?? []).filter((p) => this.sim.tick - p.tick < CONFIG.lords.purgeMemoryYears * CONFIG.time.ticksPerYear);
    list.push({ tick: this.sim.tick, deserved });
    this.purges.set(civId, list);
  }

  /** Plotters with a town that would follow them rise against the crown; more readily when it is busy with a war. */
  private plots(): void {
    const sim = this.sim;
    const L = CONFIG.lords;
    for (const v of [...sim.villages]) {
      const civ = sim.civ(v.civId);
      if (!civ || civ.capitalId === v.id || !sim.villages.includes(v)) continue;
      if (sim.war.besieged(v) || sim.war.yielded(v) || v.population < CONFIG.loyalty.revoltMinPeople) continue;
      if (sim.loyalty.of(v) >= L.plotRiseLoyalty) continue;
      // The leader: a plotting governor, or a famous hero who has come to hate the crown.
      const gov = sim.governors.person(v);
      const hero = this.heroOf(v);
      let leader: Character | null = null;
      if (gov && this.plotting(v)) leader = gov;
      else if (hero && this.tie(hero.id, civ.chiefId) < -L.heroRiseHate && this.ambition(hero) >= L.plotAmbition && (hero.renown ?? 0) >= L.heroRiseRenown) leader = hero;
      if (!leader) continue;
      const chance = L.plotRiseChance * (sim.war.warOf(civ.id) ? L.atWarRise : 1);
      if (sim.rng.chance(chance)) sim.unrest.rise(v, civ, leader);
    }
  }

  // ---------------------------------------------------------------- war and the throne

  /**
   * A besieged town whose governor is plotting against the crown: each month they may open the gates to the
   * enemy and keep their post under a new master. Returns the turncoat if they do.
   */
  turncoat(v: Village): Character | null {
    const gov = this.sim.governors.person(v);
    if (!gov || !this.plotting(v)) return null;
    if (this.regard(v) >= CONFIG.lords.betrayBelow) return null;
    return this.sim.rng.chance(CONFIG.lords.betrayChancePerMonth) ? gov : null;
  }

  /** A lord who betrayed their old master starts out well with the new one. */
  turned(gov: Character, civ: Civ): void {
    const ties = new Map<number, number>();
    ties.set(civ.chiefId, CONFIG.lords.turncoatStart);
    this.ties.set(gov.id, ties);
  }

  /** The town's hero, ready to lead its men (grown, free, not too old, not already in the field). */
  leaderFor(v: Village): { who: Character; role: 'hero' | 'governor' } | null {
    const sim = this.sim;
    const free = (c: Character | null) => !!c && c.alive && !c.captive && c.age >= CONFIG.chiefs.adultAge && c.age <= CONFIG.leaders.heroMaxAge && !sim.war.soldiers.some((s) => s.charId === c.id);
    const hero = this.heroOf(v);
    if (free(hero)) return { who: hero!, role: 'hero' };
    const gov = sim.governors.person(v);
    if (free(gov)) return { who: gov!, role: 'governor' };
    return null;
  }

  /** A hero who led well wins renown. */
  honour(c: Character, n: number): void {
    c.renown = Math.min(100, (c.renown ?? 0) + n);
  }

  /**
   * A famous, ambitious hero who thinks well enough of the crown may be raised to the governorship when it falls
   * vacant (and the town will need a new hero). Returns them if so.
   */
  promote(v: Village, civ: Civ): Character | null {
    const L = CONFIG.lords;
    const hero = this.heroOf(v);
    if (!hero || hero.captive || (hero.renown ?? 0) < L.promoteRenown || this.ambition(hero) < L.promoteAmbition) return null;
    if (this.tie(hero.id, civ.chiefId) < L.promoteTie) return null;
    this.heroes.delete(v.id);
    return hero;
  }

  /**
   * The throne is contested. Each town's lord sides with the contender they think better of, by a clear
   * margin; a town with no governor follows its hero, or failing that, goes with the claimant only if it has
   * no love for the crown. Returns the towns that back the rival.
   */
  backers(successor: Character, rival: Character, towns: Village[]): Village[] {
    const L = CONFIG.lords;
    const C = CONFIG.loyalty;
    const out: Village[] = [];
    for (const v of towns) {
      const lord = this.sim.governors.person(v) ?? this.heroOf(v);
      if (lord && lord.alive) {
        if (this.tie(lord.id, rival.id) - this.tie(lord.id, successor.id) >= L.sideMargin) out.push(v);
      } else if (this.sim.loyalty.of(v) < C.backClaimantBelow + (rival.renown ?? 0) * C.backPerRenown) out.push(v);
    }
    return out;
  }

  /** How many people live in the towns whose lords back a contender: a claimant counts them before rising. */
  support(towns: Village[]): number {
    return towns.reduce((n, v) => n + v.population, 0);
  }

  forgetVillage(id: number): void {
    this.heroes.delete(id);
  }
}

const HERO_FAME: Record<string, string> = {
  kind: 'loved for their kindness to the poor',
  cruel: 'feared for their temper and their sword',
  wise: 'whose counsel the whole town sought',
  foolish: 'famous more for daring than for sense',
  brave: 'who had faced down a bear with a spear',
};
