// Patrols: a few of a town's people take up arms and walk a round of its outskirts, fields and
// the roads out to its work camps, keeping outlaws off. They arm at the square (or barracks),
// march out through a gate, walk their round, come back the same way, lay down their arms and
// go back to work. A town with a patrol out is harder for outlaws to raid.

import { CONFIG } from '../config';
import type { Sim, Village } from './sim';
import { walkable } from './world';
import { townSpread } from './town';
import { workSites } from './sites';

export interface Patrol {
  id: number;
  villageId: number;
  civId: number;
  /** How many walk it. */
  men: number;
  /** arming: taking up arms at the square; out: walking the round; home: back to the square; disarming. */
  phase: 'arming' | 'out' | 'home' | 'disarming';
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  /** The round: points to walk, in order (out through a gate, round the town, back to the gate). */
  route: { x: number; y: number }[];
  step: number;
  /** Months left on duty. */
  left: number;
}

export class PatrolSystem {
  patrols: Patrol[] = [];
  private nextId = 1;
  /** No new patrol from a town before this tick. */
  private restUntil = new Map<number, number>();

  constructor(private sim: Sim) {}

  /** Is one of this town's patrols out on its round? */
  guarding(v: Village): boolean {
    return this.patrols.some((p) => p.villageId === v.id && p.phase === 'out');
  }

  /** People of this town away on patrol (not at work). */
  away(v: Village): number {
    let n = 0;
    for (const p of this.patrols) if (p.villageId === v.id) n += p.men;
    return n;
  }

  monthly(): void {
    const sim = this.sim;
    const P = CONFIG.patrols;
    for (const p of this.patrols) {
      p.prevX = p.x;
      p.prevY = p.y;
      const v = sim.village(p.villageId);
      if (!v || v.civId !== p.civId) {
        p.men = 0;
        continue;
      }
      // Enemies near: the patrol hurries back inside.
      if (p.phase === 'out' && v.alarm > 0.3) this.turnHome(p);
      switch (p.phase) {
        case 'arming':
          p.phase = 'out';
          break;
        case 'out':
          p.left--;
          this.walk(p, P.tilesPerMonth);
          // Back at the gate at the end of their beat: in they go.
          if (p.step >= p.route.length) this.turnHome(p);
          break;
        case 'home':
          this.walk(p, P.tilesPerMonth);
          if (p.step >= p.route.length) p.phase = 'disarming';
          break;
        case 'disarming':
          p.men = 0; // back among the townsfolk, at work
          break;
      }
    }
    this.patrols = this.patrols.filter((p) => p.men > 0);
    // Towns that need a watch send one out.
    for (const v of sim.villages) {
      if (this.patrols.some((p) => p.villageId === v.id) || (this.restUntil.get(v.id) ?? -1) > sim.tick) continue;
      if (!this.needs(v)) continue;
      const men = P.men + (sim.buildings.working(v, 'barracks') ? 1 : 0) + (v.population >= P.extraManFrom ? 1 : 0);
      if (v.coins < P.wagePerManMonth * men * P.dutyMonths) continue;
      const route = this.routeFor(v, this.nextId % 2 ? 1 : -1);
      if (route.length < 3) continue;
      v.coins -= P.wagePerManMonth * men * P.dutyMonths;
      const sx = v.x + 0.5;
      const sy = v.y + 0.5;
      this.patrols.push({ id: this.nextId++, villageId: v.id, civId: v.civId, men, phase: 'arming', x: sx, y: sy, prevX: sx, prevY: sy, route, step: 0, left: P.dutyMonths });
      this.restUntil.set(v.id, sim.tick + P.dutyMonths + P.restMonths);
    }
  }

  /** A town keeps a watch once it is big enough and has something outside to guard, or outlaws nearby. */
  private needs(v: Village): boolean {
    const sim = this.sim;
    const P = CONFIG.patrols;
    if (v.population < P.minPeople || v.alarm > 0.3) return false;
    const outside = sim.forts.outskirts(v) > 0 || v.fieldAt.length > 0;
    const outlaws = sim.bandits.camps.some((c) => Math.hypot(c.x - v.x, c.y - v.y) < P.outlawTiles);
    return outside && (outlaws || v.population >= P.alwaysFrom);
  }

  /** Out from the square through the nearest gate, round the edge of the fields, past the work camps, and back. */
  private routeFor(v: Village, dir: number): { x: number; y: number }[] {
    const sim = this.sim;
    const cx = v.x + 0.5;
    const cy = v.y + 0.5;
    const out: { x: number; y: number }[] = [];
    const fort = sim.forts.fortOf(v);
    let gate: { x: number; y: number; inX: number; inY: number } | null = null;
    if (fort) {
      let bd = Infinity;
      for (const t of fort.tiles) {
        if (!t.gate || t.hp <= 0) continue;
        const d = Math.hypot(t.x + 0.5 - cx, t.y + 0.5 - cy);
        if (d < bd) {
          bd = d;
          gate = t;
        }
      }
    }
    if (gate) {
      out.push({ x: gate.x + gate.inX + 0.5, y: gate.y + gate.inY + 0.5 });
      out.push({ x: gate.x + 0.5, y: gate.y + 0.5 });
      out.push({ x: gate.x - gate.inX + 0.5, y: gate.y - gate.inY + 0.5 });
    }
    // The round: a ring past the houses and fields, starting from the side the gate faces.
    let r = townSpread(sim, v) + 1.2;
    if (fort) for (const t of fort.tiles) r = Math.max(r, Math.hypot(t.x + 0.5 - cx, t.y + 0.5 - cy) + 1.5);
    r = Math.min(r, CONFIG.town.maxRadius + 8);
    // Their beat: a stretch of the outskirts round one side from the gate, then back the same way.
    // Watches go one way round and then the other, so between them the whole town is walked.
    const start = gate ? Math.atan2(gate.y + 0.5 - cy, gate.x + 0.5 - cx) : 0;
    const span = CONFIG.patrols.beatTurns * Math.PI * 2;
    const n = Math.max(5, Math.round(r * span * 0.3));
    // Work camps close enough get a visit on the way round.
    const sites = workSites(sim, v).filter((s) => s.kind !== 'hunt' && Math.hypot(s.x - cx, s.y - cy) < r + 6);
    const loop: { x: number; y: number }[] = [];
    for (let k = 0; k <= n; k++) {
      const a = start + dir * (k / n) * span;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (!walkable(sim.world, Math.floor(x), Math.floor(y)) || sim.forts.solid(Math.floor(x), Math.floor(y))) continue;
      loop.push({ x, y });
      for (const s of sites) {
        const sa = Math.atan2(s.y - cy, s.x - cx);
        const da = dir * (((sa - a) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
        if (da >= 0 && da < span / n) loop.push({ x: s.x + 0.5, y: s.y + 0.5 }, { x, y });
      }
    }
    out.push(...loop, ...[...loop].reverse());
    return out;
  }

  /** Back the way they came: to the gate, in, and to the square. */
  private turnHome(p: Patrol): void {
    const v = this.sim.village(p.villageId);
    p.phase = 'home';
    const back: { x: number; y: number }[] = [];
    if (v && this.sim.forts.fortOf(v) && p.route.length >= 3) back.push(p.route[2], p.route[1], p.route[0]);
    if (v) back.push({ x: v.x + 0.5, y: v.y + 0.5 });
    p.route = back;
    p.step = 0;
  }

  private walk(p: Patrol, tiles: number): void {
    let left = tiles;
    while (left > 0 && p.step < p.route.length) {
      const q = p.route[p.step];
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d <= left) {
        p.x = q.x;
        p.y = q.y;
        left -= d;
        p.step++;
      } else {
        p.x += ((q.x - p.x) / d) * left;
        p.y += ((q.y - p.y) / d) * left;
        left = 0;
      }
    }
  }
}
