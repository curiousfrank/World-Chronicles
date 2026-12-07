// The royal family abroad, and the guard that keeps them.
//
// Every nation keeps a royal guard: a handful of picked soldiers, better drilled and better armed than
// any levy, who guard the king and the royal family. A nation starts with a few; more are costly to
// train, so only a rich crown adds to them. The guard rides out with a royal who goes to war and stays
// close by them in battle.
//
// The ruler, the consort and the grown heirs also travel: to the nation's towns and villages, with some
// of the guard as escort (more where the roads are dangerous). A visit lifts the town's spirits and work
// for a time, and wins over its governor and people. Pure logic: no drawing.

import { CONFIG } from '../config';
import type { Civ, Sim, Village } from './sim';
import type { Walker } from './nav';

export interface Tour extends Walker {
  id: number;
  civId: number;
  /** The royal who travels. */
  charId: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  homeId: number;
  targetId: number;
  /** out to the town, staying, back home, or running for the nearest safe town (and waiting there). */
  phase: 'out' | 'stay' | 'back' | 'flee' | 'shelter';
  /** Where they ran to, and the months left before they set out again. */
  shelterId?: number;
  wait?: number;
  /** The royal is dead or taken: the escort walks home alone. */
  bereft?: boolean;
  /** Months left at the town. */
  stay: number;
  /** Guards in the escort. */
  guards: number;
}

export class RoyalSystem {
  tours: Tour[] = [];
  private nextId = 1;

  constructor(private sim: Sim) {}

  /** The royal guards at home in the capital (a new nation starts with a few). */
  guards(civ: Civ): number {
    if (civ.guards === undefined) civ.guards = CONFIG.royals.startGuards;
    return civ.guards;
  }

  /** Take guards from the capital for an escort or a war: as many as there are, up to n. */
  take(civ: Civ, n: number): number {
    const got = Math.max(0, Math.min(this.guards(civ), n));
    civ.guards = this.guards(civ) - got;
    return got;
  }

  /** Guards come home. */
  give(civ: Civ, n: number): void {
    civ.guards = this.guards(civ) + n;
  }

  tourOf(charId: number): Tour | undefined {
    return this.tours.find((t) => t.charId === charId);
  }

  /** Once a year: the crown trains guards if it can afford them, and the royals set out on their travels. */
  yearly(): void {
    const sim = this.sim;
    const R = CONFIG.royals;
    for (const civ of sim.livingCivs()) {
      const capital = sim.village(civ.capitalId);
      if (!capital) continue;
      this.train(civ, capital);
      // Favour fades if not renewed.
      for (const v of sim.villagesOf(civ.id)) {
        const gov = sim.governors.person(v);
        if (gov?.favour) gov.favour = Math.max(0, gov.favour - R.favourFadePerYear);
      }
      if (sim.war.warOf(civ.id)) continue; // no progresses in wartime
      const royals = [civ.chiefId, civ.consortId, ...civ.heirIds].filter((id): id is number => id !== undefined);
      for (const id of royals) {
        const ch = sim.characters.get(id);
        if (!ch?.alive || ch.captive || ch.age < CONFIG.chiefs.adultAge || this.tourOf(id) || sim.war.soldiers.some((s) => s.charId === id)) continue;
        const chance = id === civ.chiefId ? R.rulerTourChance : R.familyTourChance;
        if (!sim.rng.chance(chance)) continue;
        this.setOut(civ, capital, id);
      }
    }
  }

  /** A rich crown adds to its guard, one or two picked men a year: costly in coin, and in steel or iron. */
  private train(civ: Civ, capital: Village): void {
    const sim = this.sim;
    const R = CONFIG.royals;
    const have = this.guards(civ) + this.away(civ);
    const want = Math.min(R.maxGuards, R.startGuards + Math.floor(sim.villagesOf(civ.id).reduce((n, v) => n + v.population, 0) / R.peoplePerGuard));
    let trained = 0;
    while (have + trained < want && trained < R.trainPerYear && civ.treasury >= R.guardCoins * R.treasuryReserve && capital.population > 40) {
      const metal = capital.store.steel >= R.guardMetal ? 'steel' : capital.store.iron >= R.guardMetal ? 'iron' : null;
      if (sim.tech.knows(civ.id, 'iron') && !metal) break;
      civ.treasury -= R.guardCoins;
      if (metal) capital.store[metal] -= R.guardMetal;
      capital.population--;
      trained++;
    }
    if (trained > 0) {
      civ.guards = this.guards(civ) + trained;
      if (civ.guards % 5 < trained) sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${civ.name} trained more men for the royal guard at great cost: it now numbered ${have + trained}.` });
    }
  }

  /** Guards out with a tour or at war. */
  private away(civ: Civ): number {
    let n = 0;
    for (const t of this.tours) if (t.civId === civ.id) n += t.guards;
    for (const s of this.sim.war.soldiers) if (s.civId === civ.id && s.guardOf !== undefined && s.hp > 0) n++;
    return n;
  }

  /** Off to a town: the least loyal first, not too far, and with more of the guard where outlaws lurk. */
  private setOut(civ: Civ, capital: Village, charId: number): void {
    const sim = this.sim;
    const R = CONFIG.royals;
    let best: Village | null = null;
    let bestScore = -Infinity;
    for (const v of sim.villagesOf(civ.id)) {
      if (v === capital) continue;
      const d = Math.hypot(v.x - capital.x, v.y - capital.y);
      if (d > R.tourTiles) continue;
      const recent = (v.royalVisit ?? -1e9) > sim.tick - R.revisitYears * CONFIG.time.ticksPerYear;
      if (recent) continue;
      const score = (100 - sim.loyalty.of(v)) + v.population * 0.05 - d * 0.3 + sim.rng.next() * 10;
      if (score > bestScore) {
        bestScore = score;
        best = v;
      }
    }
    if (!best) return;
    const danger = sim.bandits.camps.some((c) => Math.hypot(c.x - best!.x, c.y - best!.y) < R.dangerTiles || Math.hypot(c.x - capital.x, c.y - capital.y) < R.dangerTiles);
    const guards = this.take(civ, danger ? R.escortDanger : R.escort);
    this.tours.push({ id: this.nextId++, civId: civ.id, charId, x: capital.x + 0.5, y: capital.y + 0.5, prevX: capital.x + 0.5, prevY: capital.y + 0.5, homeId: capital.id, targetId: best.id, phase: 'out', stay: R.stayMonths, guards });
  }

  /** Once a month: the royal party travels, stays, and comes home. */
  monthly(): void {
    const sim = this.sim;
    const R = CONFIG.royals;
    for (const t of this.tours) {
      t.prevX = t.x;
      t.prevY = t.y;
      const civ = sim.civ(t.civId);
      const ch = sim.characters.get(t.charId);
      const target = sim.village(t.targetId);
      // The nation fell: the escort scatters where it stands (they go home to their own towns).
      if (!civ?.alive) {
        t.stay = -1;
        continue;
      }
      // The royal died: the escort carries the news home.
      if (!ch?.alive || ch.captive) {
        t.bereft = true;
        if (t.phase !== 'back') t.phase = 'back';
      }
      if ((t.phase === 'out' || t.phase === 'stay') && (!target || target.civId !== t.civId || sim.war.warOf(civ.id))) t.phase = 'back';
      // Out on the road they keep watch: outlaws or enemy soldiers close by are fought, or fled from.
      if (t.phase !== 'stay' && t.phase !== 'shelter' && this.trouble(civ, t)) continue;
      if (t.phase === 'out' && target) {
        const r = this.walk(t, target.x + 0.5, target.y + 0.5, R.tilesPerMonth);
        if (r === 'there') {
          t.phase = 'stay';
          this.arrive(civ, t, target);
        } else if (r === 'stuck') t.phase = 'back';
        continue;
      }
      if (t.phase === 'stay') {
        if (--t.stay <= 0) t.phase = 'back';
        continue;
      }
      if (t.phase === 'flee') {
        const safe = t.shelterId !== undefined ? sim.village(t.shelterId) : undefined;
        if (!safe || safe.civId !== t.civId) {
          t.phase = 'back';
        } else {
          const r = this.walk(t, safe.x + 0.5, safe.y + 0.5, R.tilesPerMonth * R.fleeSpeed);
          if (r === 'there') {
            t.phase = 'shelter';
            t.wait = R.shelterMonths;
          } else if (r === 'stuck') t.phase = 'back';
        }
        continue;
      }
      if (t.phase === 'shelter') {
        if ((t.wait = (t.wait ?? 0) - 1) > 0) continue;
        // Safe again: on to the town they meant to visit, or home if the visit is off.
        t.phase = target && target.civId === t.civId && !sim.war.warOf(civ.id) && !t.bereft && t.stay > 0 && (target.royalVisit ?? -1) < sim.tick ? 'out' : 'back';
        continue;
      }
      const home = sim.village(civ.capitalId);
      if (!home) {
        t.stay = -1;
        continue;
      }
      const r = this.walk(t, home.x + 0.5, home.y + 0.5, R.tilesPerMonth);
      if (r === 'there') t.stay = -1;
      else if (r === 'stuck') {
        // No way home from here (the land has changed under them): they stay in the nearest town of theirs.
        t.stay = -1;
      }
    }
    for (const t of this.tours) {
      if (t.stay !== -1) continue;
      const civ = sim.civ(t.civId);
      if (civ?.alive) this.give(civ, t.guards);
    }
    this.tours = this.tours.filter((t) => t.stay !== -1);
    void R;
  }

  /** The royal arrives: feasts and audiences, the governor received, the people's grievances heard. */
  private arrive(civ: Civ, t: Tour, v: Village): void {
    const sim = this.sim;
    const R = CONFIG.royals;
    const ch = sim.char(t.charId);
    v.royalVisit = sim.tick + R.visitYears * CONFIG.time.ticksPerYear;
    sim.loyalty.bump(v, R.visitLoyalty * (t.charId === civ.chiefId ? 1 : 0.6));
    v.mood = Math.min(100, v.mood + R.visitMood);
    const gov = sim.governors.person(v);
    if (gov) gov.favour = Math.min(R.maxFavour, (gov.favour ?? 0) + R.visitFavour);
    const who = t.charId === civ.chiefId ? `${ch.sex === 'f' ? 'Queen' : 'King'} ${ch.name} of ${civ.name}` : `${civ.consortId === ch.id ? (ch.sex === 'f' ? 'Queen' : 'King') : ch.sex === 'f' ? 'Princess' : 'Prince'} ${ch.name}`;
    // The ruler's progresses make the Chronicle; the family's lesser visits only now and then.
    if (t.charId !== civ.chiefId && !sim.rng.chance(0.25)) return;
    sim.emit({
      kind: 'roadNews',
      tick: sim.tick,
      text: `${who} came to ${v.name}${t.guards > 0 ? ` with ${t.guards} of the royal guard` : ''}, held court${gov ? ` with its governor ${gov.name} ${gov.family}` : ''} and heard the people's grievances. The town worked the harder for it.`,
    });
  }

  /** A step along the road, round whatever stands in the way. Faster on roads. */
  private walk(t: Tour, tx: number, ty: number, len: number): 'moving' | 'there' | 'stuck' {
    return this.sim.nav.step(t, tx, ty, len * this.sim.trade.roadSpeed(t.x, t.y), { civId: t.civId });
  }

  /**
   * Trouble on the road: outlaws or an enemy's soldiers close by. A party strong enough stands and
   * fights when they come on; a weaker one runs for the nearest town of its own. Caught, they fight
   * whatever the odds. True if the party did nothing else this month.
   */
  private trouble(civ: Civ, t: Tour): boolean {
    const sim = this.sim;
    const R = CONFIG.royals;
    const foe = sim.war.enemyOf(civ.id);
    let near = Infinity;
    let nx = t.x;
    let ny = t.y;
    let n = 0;
    const foes: { kind: 'soldier' | 'party'; ref: unknown; d: number }[] = [];
    for (const s of sim.war.soldiers) {
      if (foe === null || s.civId !== foe || s.hp <= 0 || s.routed) continue;
      const d = Math.hypot(s.x - t.x, s.y - t.y);
      if (d > R.sightTiles) continue;
      n++;
      foes.push({ kind: 'soldier', ref: s, d });
      if (d < near) [near, nx, ny] = [d, s.x, s.y];
    }
    for (const p of sim.bandits.parties) {
      if (p.n <= 0) continue;
      const d = Math.hypot(p.x - t.x, p.y - t.y);
      if (d > R.sightTiles) continue;
      n += p.n;
      foes.push({ kind: 'party', ref: p, d });
      if (d < near) [near, nx, ny] = [d, p.x, p.y];
    }
    if (n === 0) return false;
    const mine = t.guards * R.guardPower + 1;
    if (near <= R.catchTiles) {
      this.fight(civ, t, foes.filter((f) => f.d <= R.catchTiles * 2), mine);
      return true;
    }
    if (mine >= n || t.phase === 'flee') return false;
    // Run: to the nearest town of their own that does not lie past the trouble.
    let best: Village | null = null;
    let bestD = Infinity;
    for (const v of sim.villagesOf(civ.id)) {
      const d = Math.hypot(v.x + 0.5 - t.x, v.y + 0.5 - t.y);
      if (Math.hypot(v.x + 0.5 - nx, v.y + 0.5 - ny) < d) continue;
      if (d < bestD) [bestD, best] = [d, v];
    }
    if (!best) return false;
    t.phase = 'flee';
    t.shelterId = best.id;
    const ch = sim.char(t.charId);
    if (!t.bereft && t.charId === civ.chiefId) sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${ch.name} of ${civ.name}, on the road with ${t.guards} guards, saw ${n} armed men ahead and turned back for the safety of ${best.name}.` });
    return false;
  }

  /** Caught on the road: the guard against their attackers. The royal may be taken, or slain. */
  private fight(civ: Civ, t: Tour, foes: { kind: 'soldier' | 'party'; ref: unknown }[], mine: number): void {
    const sim = this.sim;
    let theirs = 0;
    for (const f of foes) theirs += f.kind === 'soldier' ? 1 : (f.ref as { n: number }).n;
    if (theirs <= 0) return;
    const ch = sim.char(t.charId);
    const who = `${ch.name} of ${civ.name}`;
    const odds = mine / (mine + theirs);
    if (sim.rng.chance(odds)) {
      // Beaten off: some of the attackers fall, and a guard or two.
      let toKill = Math.max(1, Math.round(theirs * odds * 0.6));
      for (const f of foes) {
        if (toKill <= 0) break;
        if (f.kind === 'soldier') {
          (f.ref as { hp: number }).hp = 0;
          toKill--;
        } else {
          const p = f.ref as { n: number; phase: string };
          const k = Math.min(p.n, toKill);
          p.n -= k;
          toKill -= k;
          p.phase = 'back';
        }
      }
      const lost = Math.min(t.guards, sim.rng.chance(1 - odds) ? 1 : 0);
      t.guards -= lost;
      if (!t.bereft) sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${who} was set upon on the road; the royal guard drove the attackers off${lost ? `, losing one of their number` : ''}.` });
      return;
    }
    // Overwhelmed: the guard falls, and the royal is taken (or cut down).
    t.guards = Math.floor(t.guards * 0.3);
    if (t.bereft || !ch.alive) {
      t.stay = t.guards > 0 ? t.stay : -1;
      return;
    }
    const soldier = foes.find((f) => f.kind === 'soldier')?.ref as { civId: number } | undefined;
    const home = sim.village(civ.capitalId);
    // A reigning ruler is never held for ransom: they fight to the last.
    if (t.charId === civ.chiefId || sim.rng.chance(0.25)) {
      sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${who} was ambushed on the road and slain with the royal guard about them.` });
      if (t.charId === civ.chiefId) sim.killChief(civ, 'ambushed on the road');
      else {
        ch.alive = false;
        civ.heirIds = civ.heirIds.filter((id) => id !== ch.id);
        if (civ.consortId === ch.id) civ.consortId = undefined;
      }
    } else if (soldier) {
      sim.bandits.takePrisoner(soldier.civId, ch.id, civ.id, home?.id ?? t.homeId);
      sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${who} was caught on the road by the soldiers of ${sim.civ(soldier.civId)?.name ?? 'the enemy'} and taken prisoner.` });
    } else {
      const p = foes.find((f) => f.kind === 'party')?.ref as { campId: number } | undefined;
      const camp = p ? sim.bandits.camps.find((c) => c.id === p.campId) : undefined;
      if (camp) camp.captives.push({ charId: ch.id, count: 1, civId: civ.id, homeId: home?.id ?? t.homeId, ransom: CONFIG.bandits.ransomCommon * 20, refused: 0 });
      ch.captive = true;
      sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${who} was waylaid by outlaws${camp ? ` of ${camp.name}` : ''} and carried off to be ransomed.` });
    }
    t.bereft = true;
    t.phase = 'back';
    if (t.guards <= 0) t.stay = -1;
  }
}
