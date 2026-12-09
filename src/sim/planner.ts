// What a town is saving up for.
//
// Towns used to spend every log and stone the moment it came in, mostly on
// houses, so nothing big ever got built. Now each town keeps a short list of
// goals: mending burned houses, a palisade (first of all when it feels
// threatened), stone walls, a bigger builders' yard, settlers for a new town,
// and in the capital the nation's next age. Each goal holds back what it
// needs from the store, so smaller spending waits until it is paid for.

import { CONFIG } from '../config';
import type { Sim, Village } from './sim';
import type { Good } from './resources';

/** What a goal is for. */
export type Purpose = 'repairs' | 'walls' | 'stoneWalls' | 'yard' | 'settlers' | 'age';

/** Who has to leave a goal's share alone. */
export type Spender = 'house' | 'works' | 'walls';

export interface Goal {
  purpose: Purpose;
  need: Partial<Record<Good, number>>;
  /** The kinds of spending that must leave it alone. */
  blocks: Spender[];
}

export class Planner {
  /** When each town last saw soldiers or raiders close by. */
  private lastAlarm = new Map<number, number>();
  private cache = new Map<number, { tick: number; goals: Goal[] }>();

  constructor(private sim: Sim) {}

  /** Each month: remember a fright. */
  monthly(v: Village): void {
    if (v.alarm > 0.2) this.lastAlarm.set(v.id, this.sim.tick);
  }

  /**
   * Does the town feel unsafe? At war, frightened in recent years, a foreign
   * town close by, or outlaws camped near.
   */
  threatened(v: Village): boolean {
    const sim = this.sim;
    const P = CONFIG.planner;
    if (sim.war.enemyOf(v.civId) !== null) return true;
    const last = this.lastAlarm.get(v.id);
    if (last !== undefined && sim.tick - last < P.frightYears * CONFIG.time.ticksPerYear) return true;
    if (sim.villages.some((o) => o.civId !== v.civId && Math.hypot(o.x - v.x, o.y - v.y) < P.neighbourTiles)) return true;
    return sim.bandits.camps.some((c) => Math.hypot(c.x - v.x, c.y - v.y) < P.banditTiles);
  }

  /** The town's goals this month, most pressing first. */
  goals(v: Village): Goal[] {
    const hit = this.cache.get(v.id);
    if (hit && hit.tick === this.sim.tick) return hit.goals;
    const sim = this.sim;
    const goals: Goal[] = [];
    // Burned and broken houses come first: timber for them before anything new.
    const mend = sim.fire.repairWood(v);
    if (mend > 0) goals.push({ purpose: 'repairs', need: { wood: mend }, blocks: ['house', 'works', 'walls'] });
    // A palisade before new houses; a threatened town saves for the whole of it, and before anything else.
    const scared = this.threatened(v);
    const wall = sim.forts.wallGoal(v, scared);
    const wallGoal: Goal | null = wall ? { purpose: wall.stone ? 'stoneWalls' : 'walls', need: wall.need, blocks: wall.stone ? ['works'] : ['house', 'works'] } : null;
    if (wallGoal && scared) goals.push(wallGoal);
    const settlers = sim.settlerWood(v);
    if (settlers > 0) goals.push({ purpose: 'settlers', need: { wood: settlers }, blocks: ['house', 'works'] });
    if (wallGoal && !scared) goals.push(wallGoal);
    const yard = sim.buildings.yardGoal(v);
    if (yard) goals.push({ purpose: 'yard', need: yard, blocks: ['works'] });
    const civ = sim.civ(v.civId);
    if (civ && civ.capitalId === v.id) {
      const need: Partial<Record<Good, number>> = {};
      for (const g of ['wood', 'stone', 'iron', 'copper', 'gold', 'silver', 'coal', 'steel'] as Good[]) {
        const n = sim.tech.reserve(v.civId, g);
        if (n > 0) need[g] = n;
      }
      if (Object.keys(need).length > 0) goals.push({ purpose: 'age', need, blocks: ['works'] });
    }
    // Never more than the store can hold.
    // (Each need is copied first: some are shared tables in the config, which must never be changed.)
    for (const g of goals) {
      g.need = { ...g.need };
      for (const k of Object.keys(g.need) as Good[]) g.need[k] = Math.min(g.need[k]!, sim.resources.cap(v, k) * CONFIG.planner.capShare);
    }
    this.cache.set(v.id, { tick: sim.tick, goals });
    return goals;
  }

  /**
   * How much of a good this spender must leave in the store. The town saves
   * for one thing at a time, the most pressing first (mending burned houses
   * always comes on top); a spender never has to leave its own goal's share.
   */
  held(v: Village, g: Good, spender: Spender, own?: Purpose): number {
    let n = 0;
    // Saved for in order: once the store covers one goal (it may be waiting on something else),
    // the town starts putting by for the next as well.
    const put: Partial<Record<Good, number>> = {};
    for (const goal of this.goals(v)) {
      if (goal.purpose === own) break; // nothing after its own goal outranks it
      if (goal.blocks.includes(spender)) n += goal.need[g] ?? 0;
      let covered = true;
      for (const [k, need] of Object.entries(goal.need) as [Good, number][]) {
        put[k] = (put[k] ?? 0) + need;
        if (v.store[k] < put[k]!) covered = false;
      }
      if (!covered && goal.purpose !== 'repairs') break;
    }
    return n;
  }

  /** What is left to spend after the goals' shares. */
  free(v: Village, g: Good, spender: Spender, own?: Purpose): number {
    return Math.max(0, v.store[g] - this.held(v, g, spender, own));
  }

  forget(id: number): void {
    this.lastAlarm.delete(id);
    this.cache.delete(id);
  }
}
