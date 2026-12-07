// Houses that can be damaged, burn, and be mended.
//
// Every house has hit points. Damage leaves it scorched, then half wrecked,
// then a bare frame, then a heap of ash; the builders mend it back up through
// the same stages. A house on fire burns down slowly, and fire spreads to the
// houses next door unless the townspeople put it out: the more hands carry
// water, the faster it dies. Pure logic: no drawing, no browser code.

import { CONFIG } from '../config';
import type { Sim, Village } from './sim';
import { houseSpot } from './town';

export interface HouseState {
  /** 0 (ash) to 100 (sound). */
  hp: number;
  /** How hard it is burning, 0 (out) to 1 (ablaze). */
  fire: number;
}

/** How a house looks: 0 sound, 1 scorched, 2 half wrecked, 3 a bare frame, 4 ash. */
export type DamageStage = 0 | 1 | 2 | 3 | 4;

export function stageOf(hp: number): DamageStage {
  return hp >= 90 ? 0 : hp >= 60 ? 1 : hp >= 30 ? 2 : hp > 0 ? 3 : 4;
}

interface Blaze {
  /** When this fire started, and how many houses it has reached. */
  since: number;
  reached: Set<number>;
  lost: number;
  cause: string;
  /** People who died fighting it. */
  died: number;
}

export class FireSystem {
  /** Village id -> house index -> its state (houses not listed are sound). */
  private houses = new Map<number, Map<number, HouseState>>();
  private blazes = new Map<number, Blaze>();

  constructor(private sim: Sim) {}

  stateOf(v: Village, i: number): HouseState | undefined {
    return this.houses.get(v.id)?.get(i);
  }

  /** Damaged or burning houses of a village, by index. */
  damaged(v: Village): Map<number, HouseState> | undefined {
    return this.houses.get(v.id);
  }

  /** Houses standing too badly damaged to live in. */
  /** Timber still needed to mend every burned or broken house in the town. */
  repairWood(v: Village): number {
    const m = this.houses.get(v.id);
    if (!m) return 0;
    let n = 0;
    for (const [i, s] of m) if (i < v.huts && s.fire <= 0 && s.hp < 100) n += ((100 - s.hp) / 100) * CONFIG.huts.woodPerHut;
    return n;
  }

  /** Which of the town's houses are burned out or broken past living in. */
  unfitSet(v: Village): Set<number> {
    const out = new Set<number>();
    const m = this.houses.get(v.id);
    if (m) for (const [i, s] of m) if (i < v.huts && s.hp < CONFIG.fire.liveAbove) out.add(i);
    return out;
  }

  unfit(v: Village): number {
    const m = this.houses.get(v.id);
    if (!m) return 0;
    let n = 0;
    for (const [i, s] of m) if (i < v.huts && s.hp < CONFIG.fire.liveAbove) n++;
    return n;
  }

  burning(v: Village): number {
    const m = this.houses.get(v.id);
    if (!m) return 0;
    let n = 0;
    for (const s of m.values()) if (s.fire > 0) n++;
    return n;
  }

  private get(v: Village, i: number): HouseState {
    let m = this.houses.get(v.id);
    if (!m) this.houses.set(v.id, (m = new Map()));
    let s = m.get(i);
    if (!s) m.set(i, (s = { hp: 100, fire: 0 }));
    return s;
  }

  /** Is house i of the village built of stone? (The oldest houses, by the square, are rebuilt first.) */
  stone(v: Village, i: number): boolean {
    return i < (v.stoneHouses ?? 0);
  }

  /** Set a house alight (troops with torches, lightning, a stray spark). A stone house often doesn't catch. */
  ignite(v: Village, i: number, fire: number, cause: string): void {
    if (i < 0 || i >= v.huts) return;
    const s = this.get(v, i);
    if (s.hp <= 0) return;
    if (this.stone(v, i)) {
      if (!this.sim.rng.chance(CONFIG.fire.stoneCatch)) return;
      fire *= CONFIG.fire.stoneCatch;
    }
    s.fire = Math.max(s.fire, fire);
    let b = this.blazes.get(v.id);
    if (!b) this.blazes.set(v.id, (b = { since: this.sim.tick, reached: new Set(), lost: 0, cause, died: 0 }));
    b.reached.add(i);
  }

  /** Set fire to the outermost houses first: those are what troops reach. */
  igniteOuter(v: Village, n: number, cause: string): number {
    let lit = 0;
    for (let i = v.huts - 1; i >= 0 && lit < n; i--) {
      const s = this.stateOf(v, i);
      if (s && (s.fire > 0 || s.hp <= 0)) continue;
      this.ignite(v, i, CONFIG.fire.torchFire, cause);
      lit++;
    }
    return lit;
  }

  /** Strike a house hard (lightning, a stone from a catapult): damage, and maybe fire. */
  strike(v: Village, i: number, damage: number, fire: number, cause: string): void {
    if (i < 0 || i >= v.huts) return;
    const s = this.get(v, i);
    s.hp = Math.max(0, s.hp - damage * (this.stone(v, i) ? CONFIG.fire.stoneBurn : 1));
    if (fire > 0) this.ignite(v, i, fire, cause);
  }

  /**
   * Once a month: fires grow, burn and spread, and the people fight them.
   * Then the builders mend what the fires and the soldiers left.
   * Returns the builder-months left over for new houses.
   */
  monthly(v: Village, builders: number): number {
    const f = CONFIG.fire;
    const sim = this.sim;
    const m = this.houses.get(v.id);
    // A stray spark from a hearth, now and then.
    if (v.huts > 0 && sim.rng.chance(v.huts * f.sparkChancePerHouseYear / CONFIG.time.ticksPerYear)) this.ignite(v, sim.rng.int(0, v.huts - 1), f.sparkFire, 'hearth');
    if (!m) return builders;
    const burning = [...m].filter(([, s]) => s.fire > 0);
    if (burning.length > 0) {
      // Everyone who can carries water: fewer when soldiers are about and people are hiding.
      // A well on the square means water close at hand.
      const hands = v.population * f.fightShare * (1 - Math.min(0.8, v.alarm * 0.8)) * (1 + CONFIG.works.wellFire * this.sim.buildings.gain(v, 'well'));
      const each = hands / burning.length;
      const blaze = this.blazes.get(v.id);
      for (const [i, s] of burning) {
        // Fighting a fire is dangerous: now and then someone carrying water is caught by falling beams or flames.
        const risk = Math.min(1, each * f.fighterDeathPerMonth * s.fire);
        const dead = Math.min(Math.floor(v.population) - 1, Math.floor(risk) + (sim.rng.chance(risk % 1) ? 1 : 0));
        if (dead > 0) {
          v.population -= dead;
          v.deathsThisYear += dead;
          if (blaze) blaze.died += dead;
        }
        s.hp = Math.max(0, s.hp - f.burnPerMonth * s.fire * (this.stone(v, i) ? f.stoneBurn : 1));
        const douse = Math.min(f.maxDousePerMonth, each * f.dousePerPerson);
        s.fire = Math.min(1, s.fire + f.growPerMonth - douse);
        if (s.hp <= 0) {
          s.fire = 0; // burned out: nothing left to burn
          if (blaze && !blaze.reached.has(-1 - i)) {
            blaze.reached.add(-1 - i);
            blaze.lost++;
          }
        }
        if (s.fire < 0.05) s.fire = 0;
        // Sparks and flames leap to the houses next door.
        const [x, y] = houseSpot(sim, v, i);
        for (let j = Math.max(0, i - f.neighbourLook); j < Math.min(v.huts, i + f.neighbourLook); j++) {
          if (j === i) continue;
          const [nx, ny] = houseSpot(sim, v, j);
          if (Math.abs(nx - x) > f.spreadTiles || Math.abs(ny - y) > f.spreadTiles) continue;
          if (sim.rng.chance(f.spreadChance * s.fire)) {
            const o = this.get(v, j);
            if (o.fire <= 0 && o.hp > 0) this.ignite(v, j, f.spreadFire, blaze?.cause ?? 'fire');
          }
        }
      }
    }
    // The fire is out: say what it cost.
    const blaze = this.blazes.get(v.id);
    if (blaze && ![...m.values()].some((s) => s.fire > 0)) {
      this.blazes.delete(v.id);
      const houses = [...blaze.reached].filter((k) => k >= 0).length;
      if (houses >= f.tellFromHouses || blaze.died > 0) sim.emit({ kind: 'townFire', tick: sim.tick, villageName: v.name, houses, lost: blaze.lost, months: Math.max(1, sim.tick - blaze.since), cause: blaze.cause, firefightersDied: blaze.died });
    }
    // Mend: the builders work on damaged houses (not burning ones), burned-out shells first, before any new house.
    // Not while soldiers are about.
    if (v.alarm > f.noRepairAlarm) return 0;
    let work = builders;
    const hurt = [...m].filter(([i, s]) => s.fire <= 0 && s.hp < 100 && i < v.huts).sort((a, b) => a[1].hp - b[1].hp);
    for (const [i, s] of hurt) {
      if (work <= 0) break;
      const per = 100 / CONFIG.huts.workMonthsPerHut;
      const want = 100 - s.hp;
      const can = Math.min(want, work * per * f.repairSpeed);
      // Timber for the mending, as for a new house.
      const wood = (can / 100) * CONFIG.huts.woodPerHut;
      // No timber, no mending: the house waits until wood comes in.
      if (v.store.wood < wood) break;
      v.store.wood -= wood;
      s.hp += can;
      work -= can / (per * f.repairSpeed);
      if (s.hp >= 99.5) m.delete(i);
    }
    // Forget states of houses that are gone (the town shrank).
    for (const i of [...m.keys()]) if (i >= v.huts) m.delete(i);
    if (m.size === 0) this.houses.delete(v.id);
    // While any house still stands burned or broken, nobody starts a new one: the hands wait for timber.
    if ([...m].some(([i, s]) => i < v.huts && s.fire <= 0 && s.hp < 100)) return 0;
    return Math.max(0, work);
  }

  forget(id: number): void {
    this.houses.delete(id);
    this.blazes.delete(id);
  }
}
