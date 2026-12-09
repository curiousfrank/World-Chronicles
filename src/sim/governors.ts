// Governors: the king's man (or woman) in every village but the capital.
//
// The chief rules the capital in person. Every other village gets a governor,
// named, aged and with a trait like any chief. A kind governor keeps people
// content; a cruel one drives them to work harder and pockets part of the
// taxes; a wise one runs things well; a foolish one wastes. When a governor
// dies, or the village changes hands, the chief appoints a new one. What a
// governor skims is kept in their own purse, for the day they might want it.

import { CONFIG } from '../config';
import type { Character, Sim, Village } from './sim';
import { snap } from './sim';

export interface Governor {
  charId: number;
  villageId: number;
  /** The people the governor serves (changes hands mean a new governor). */
  civId: number;
  /** Coins the governor has quietly kept from the taxes. */
  purse: number;
}

export class GovernorSystem {
  private byVillage = new Map<number, Governor>();

  constructor(private sim: Sim) {}

  of(v: Village): Governor | null {
    return this.byVillage.get(v.id) ?? null;
  }

  /** The town has fallen and its governor is taken: they govern it no longer. Returns who it was. */
  seize(v: Village): Character | null {
    const p = this.person(v);
    this.byVillage.delete(v.id);
    return p && p.alive ? p : null;
  }

  person(v: Village): Character | null {
    const g = this.of(v);
    return g ? this.sim.characters.get(g.charId) ?? null : null;
  }

  /** The governor's effect on their village, by trait. */
  effect(v: Village): { mood: number; food: number; skim: number } {
    const p = this.person(v);
    return p ? CONFIG.governors.byTrait[p.trait] : { mood: 0, food: 0, skim: 0 };
  }

  /** Which village a person governs, if any. */
  villageOf(charId: number): Village | null {
    for (const g of this.byVillage.values()) if (g.charId === charId) return this.sim.village(g.villageId) ?? null;
    return null;
  }

  /** Once a year: governors age and may die; villages without one get one. */
  yearly(): void {
    const sim = this.sim;
    for (const [vid, g] of [...this.byVillage]) {
      const v = sim.village(vid);
      const p = sim.characters.get(g.charId);
      // The village is gone, became the capital, or changed hands: the governor's time is over.
      const civ = v ? sim.civ(v.civId) : undefined;
      if (!v || !p || !civ || civ.capitalId === v.id || v.civId !== g.civId) {
        this.byVillage.delete(vid);
        if (p && p.alive && v && v.civId !== g.civId) {
          p.alive = false;
          sim.emit({ kind: 'governorFell', tick: sim.tick, villageName: v.name, governor: snap(p), how: 'driven out' });
        }
        continue;
      }
      // Fell in battle, or now sits on the throne: a new governor will be chosen.
      if (!p.alive || sim.civs.some((c) => c.chiefId === p.id)) {
        this.byVillage.delete(vid);
        continue;
      }
      p.age++;
      if (sim.rng.chance(sim.deathChance(p.age, p))) {
        p.alive = false;
        this.byVillage.delete(vid);
      }
    }
    for (const v of sim.villages) {
      const civ = sim.civ(v.civId);
      if (!civ || civ.capitalId === v.id || this.byVillage.has(v.id)) continue;
      const g = CONFIG.governors;
      // The town's own hero, famous and ambitious and in good standing with the crown, may be raised to the post.
      const hero = sim.lords.promote(v, civ);
      if (hero) {
        this.byVillage.set(v.id, { charId: hero.id, villageId: v.id, civId: v.civId, purse: 0 });
        sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${hero.name} ${hero.family}, hero of ${v.name}, was made its ${sim.lords.title(v)} by ${sim.char(civ.chiefId).name} of ${civ.name}.` });
        continue;
      }
      const p = sim.newCharacter(sim.char(civ.chiefId).family, sim.rng.int(g.startAge[0], g.startAge[1]), null);
      // Most governors come from other families, not the chief's own.
      if (!sim.rng.chance(g.chiefFamilyShare)) p.family = sim.newFamily();
      this.byVillage.set(v.id, { charId: p.id, villageId: v.id, civId: v.civId, purse: 0 });
    }
  }

  /** The crown takes the governorship away (a recall or an arrest): a new governor will be chosen. */
  dismiss(v: Village): void {
    this.byVillage.delete(v.id);
  }

  /** The village has gone over to another people, and its governor with it. */
  transfer(v: Village, civId: number): void {
    const g = this.byVillage.get(v.id);
    if (!g) return;
    const civ = this.sim.civ(civId);
    if (civ && civ.capitalId === v.id) {
      this.byVillage.delete(v.id);
      return;
    }
    g.civId = civId;
  }

  /** Take the governor's cut of a village's taxes; returns what is left for the capital. */
  skim(v: Village, due: number): number {
    const g = this.of(v);
    if (!g) return due;
    const cut = due * this.effect(v).skim;
    g.purse += cut;
    return due - cut;
  }

  /** The village is gone or lost; its governor with it, unless they live on (as a rebel leader, say). */
  forgetVillage(id: number, keepAlive = false): void {
    const g = this.byVillage.get(id);
    if (g && !keepAlive) {
      const p = this.sim.characters.get(g.charId);
      if (p) p.alive = false;
    }
    this.byVillage.delete(id);
  }
}
