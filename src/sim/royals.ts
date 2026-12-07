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
import { walkable } from './world';

export interface Tour {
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
  phase: 'out' | 'stay' | 'back';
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
      // The royal died, the nation fell, or the town is no longer theirs: home they go.
      if (!civ?.alive || !ch?.alive) {
        t.stay = -1;
        continue;
      }
      if (t.phase !== 'back' && (!target || target.civId !== t.civId || sim.war.warOf(civ.id))) t.phase = 'back';
      if (t.phase === 'out' && target) {
        if (this.walk(t, target.x + 0.5, target.y + 0.5)) {
          t.phase = 'stay';
          this.arrive(civ, t, target);
        }
        continue;
      }
      if (t.phase === 'stay') {
        if (--t.stay <= 0) t.phase = 'back';
        continue;
      }
      const home = sim.village(civ.capitalId);
      if (!home) {
        t.stay = -1;
        continue;
      }
      if (this.walk(t, home.x + 0.5, home.y + 0.5)) t.stay = -1;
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

  /** A step on the road. True once there. */
  private walk(t: Tour, tx: number, ty: number): boolean {
    const d = Math.hypot(tx - t.x, ty - t.y);
    if (d <= 0.6) return true;
    const step = Math.min(d, CONFIG.royals.tilesPerMonth);
    const a0 = Math.atan2(ty - t.y, tx - t.x);
    for (const da of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) {
      const nx = t.x + Math.cos(a0 + da) * step;
      const ny = t.y + Math.sin(a0 + da) * step;
      if (!walkable(this.sim.world, Math.floor(nx), Math.floor(ny))) continue;
      t.x = nx;
      t.y = ny;
      return Math.hypot(tx - t.x, ty - t.y) <= 0.6;
    }
    t.x = tx;
    t.y = ty;
    return true;
  }
}
