// People leaving a town on foot: families moving to a better town of their own
// people, the unhappy and homeless walking off to a foreign town or the wilds,
// the last of a dying village, and deserters slipping out of a besieged town.
// Nobody vanishes and reappears: they pack what they can carry, walk out by
// the roads (through the gate, if the town is walled) and arrive weeks later.
// On the way an enemy army can catch them: most are cut down, and what they
// carried is taken back to the soldiers' town.

import { CONFIG } from '../config';
import type { Sim, Village } from './sim';
import type { Good } from './resources';
import { alongTrail, type Walker } from './nav';
import { walkable } from './world';

export type LeaveWhy = 'moving' | 'crowded' | 'hardship' | 'last' | 'deserting';

export interface Leavers extends Walker {
  id: number;
  civId: number;
  fromId: number;
  /** The town they are making for, or 0: the wilds. */
  toId: number;
  tx: number;
  ty: number;
  people: number;
  why: LeaveWhy;
  prevX: number;
  prevY: number;
  coins: number;
  food: number;
  goods: Partial<Record<Good, number>>;
  months: number;
  /** Times they have gone on looking, after finding nowhere. */
  strays?: number;
  /** Got past the enemy's siege lines round the town they left. */
  pastLines?: boolean;
  /** Done: arrived, caught or given up. */
  gone?: boolean;
}

/** What people carry off: the light and the valuable. */
const CARRIED: Good[] = ['gold', 'silver', 'iron', 'wool', 'leather', 'copper'];

export class LeaverSystem {
  parties: Leavers[] = [];
  private nextId = 1;
  private told = new Map<number, number>();

  constructor(private sim: Sim) {}

  /**
   * People set off from a town. They have already been taken off its numbers by the caller;
   * here they take their share of the town's purse, food and light goods with them.
   */
  send(from: Village, to: Village | null, people: number, why: LeaveWhy, popBefore: number): void {
    if (people <= 0) return;
    const sim = this.sim;
    const L = CONFIG.leavers;
    const share = Math.min(1, people / Math.max(1, popBefore)) * (why === 'last' ? 1 : L.carryShare);
    const coins = from.coins * share;
    from.coins = Math.max(0, from.coins - coins);
    const food = Math.min(from.food * share, people * L.foodEach);
    from.food = Math.max(0, from.food - food);
    const goods: Partial<Record<Good, number>> = {};
    for (const g of CARRIED) {
      const n = from.store[g] * share;
      if (n <= 0) continue;
      from.store[g] = Math.max(0, from.store[g] - n);
      goods[g] = n;
    }
    let tx: number;
    let ty: number;
    if (to) {
      tx = to.x + 0.5;
      ty = to.y + 0.5;
    } else {
      // Off into the wilds: a spot well away from the town, on dry land.
      [tx, ty] = this.wilds(from);
    }
    const x = from.x + 0.5;
    const y = from.y + 0.5;
    this.parties.push({ id: this.nextId++, civId: from.civId, fromId: from.id, toId: to?.id ?? 0, tx, ty, people, why, x, y, prevX: x, prevY: y, coins, food, goods, months: 0 });
    void sim;
  }

  /**
   * People adrift on the land with nowhere to go (sailors put ashore, soldiers left behind, settlers who lost their
   * home): they become wanderers, who look for a place to settle or a town to take them in.
   */
  /** A few people walking from a spot out in the country back to their town (a fort's hungry soldiers going home). */
  walkHome(civId: number, to: Village, x: number, y: number, people: number): void {
    if (people <= 0) return;
    this.parties.push({ id: this.nextId++, civId, fromId: to.id, toId: to.id, tx: to.x + 0.5, ty: to.y + 0.5, people, why: 'moving', x, y, prevX: x, prevY: y, coins: 0, food: 0, goods: {}, months: 0 });
  }

  wander(civId: number, fromId: number, x: number, y: number, people: number, food = 0): void {
    if (people <= 0) return;
    this.parties.push({ id: this.nextId++, civId, fromId, toId: 0, tx: x, ty: y, people, why: 'crowded', x, y, prevX: x, prevY: y, coins: 0, food, goods: {}, months: 0, strays: 0 });
  }

  private wilds(from: Village): [number, number] {
    const sim = this.sim;
    const r = CONFIG.leavers.wildsTiles;
    for (let k = 0; k < 16; k++) {
      const a = sim.rng.next() * Math.PI * 2;
      const x = Math.floor(from.x + Math.cos(a) * r);
      const y = Math.floor(from.y + Math.sin(a) * r);
      if (x >= 0 && y >= 0 && x < sim.world.width && y < sim.world.height && walkable(sim.world, x, y) && sim.owner[y * sim.world.width + x] === 0) return [x + 0.5, y + 0.5];
    }
    return [from.x + 0.5 + r, from.y + 0.5];
  }

  /** Once a month: every party walks on, a few steps at a time, watching for the enemy. */
  monthly(): void {
    const sim = this.sim;
    const L = CONFIG.leavers;
    const steps = 4;
    for (const p of this.parties) {
      p.prevX = p.x;
      p.prevY = p.y;
      p.months++;
      // On the road they live on the food they carry; when it is gone, they starve.
      p.food -= (p.people * CONFIG.economy.foodEatenPerPerson) / 12;
      if (p.food < 0) {
        p.food = 0;
        p.people -= Math.max(1, Math.round(p.people * L.starveShare));
        if (p.people <= 0) {
          p.gone = true;
          continue;
        }
      }
      const trail: { x: number; y: number }[] = [];
      for (let k = 0; k < steps && !p.gone; k++) {
        const to = p.toId ? sim.village(p.toId) : undefined;
        // The town they were going to is gone, or no longer their own people's: on into the wilds.
        if (p.toId && (!to || (p.why !== 'crowded' && to.civId !== p.civId))) {
          p.toId = 0;
          [p.tx, p.ty] = this.wilds(sim.village(p.fromId) ?? ({ x: Math.floor(p.x), y: Math.floor(p.y) } as Village));
        }
        const r = sim.nav.step(p, p.tx, p.ty, (L.tilesPerMonth / steps) * sim.trade.roadSpeed(p.x, p.y), { civId: p.civId });
        for (const q of p.trail ?? []) trail.push(q);
        if (this.caught(p)) break;
        if (r === 'there' || r === 'stuck' || p.months > L.maxMonths) this.arrive(p, r === 'there' ? to : undefined);
      }
      p.trail = trail;
    }
    this.parties = this.parties.filter((p) => !p.gone);
  }

  /** Enemy soldiers close by fall on the party: most are killed, the rest scatter, and their bundles are taken. */
  private caught(p: Leavers): boolean {
    const sim = this.sim;
    const L = CONFIG.leavers;
    if (sim.war.enemiesOf(p.civId).length === 0) return false;
    let s = sim.war.soldiers.find((q) => sim.war.isFoe(p.civId, q.civId) && q.hp > 0 && !q.routed && Math.hypot(q.x - p.x, q.y - p.y) <= L.catchTiles);
    // Slipping out of a besieged town, they must cross the besiegers' lines: the patrols walking them
    // may spot them, the more likely the more men there are along the ring.
    const from = sim.village(p.fromId);
    if (!s && !p.pastLines && from && sim.war.besieged(from)) {
      const ring = sim.war.siegeRing(from);
      const d = Math.hypot(p.x - from.x - 0.5, p.y - from.y - 0.5);
      if (ring && d >= ring.r - L.lineBand) {
        p.pastLines = true;
        const watch = sim.war.soldiers.filter((q) => sim.war.isFoe(p.civId, q.civId) && q.hp > 0 && !q.routed && Math.abs(Math.hypot(q.x - from.x - 0.5, q.y - from.y - 0.5) - ring.r) <= L.lineBand + 2);
        const chance = Math.min(L.lineCatchMax, (watch.length * L.lineWatchTiles) / (2 * Math.PI * ring.r));
        if (watch.length > 0 && sim.rng.chance(chance)) s = watch.reduce((a, b) => (Math.hypot(b.x - p.x, b.y - p.y) < Math.hypot(a.x - p.x, a.y - p.y) ? b : a));
      }
    }
    if (!s) return false;
    const foe = s.civId;
    p.gone = true;
    const killed = Math.max(1, Math.round(p.people * L.killedShare));
    const home = sim.village(s.homeId) ?? sim.villagesOf(foe)[0];
    if (home) {
      home.coins += p.coins;
      home.food += p.food;
      for (const [g, n] of Object.entries(p.goods)) home.store[g as Good] = Math.min(sim.resources.cap(home, g as Good), home.store[g as Good] + (n ?? 0));
    }
    // The few who got away run back home, or are lost in the wilds.
    const back = sim.village(p.fromId);
    if (back && back.civId === p.civId && p.why !== 'last') back.population += p.people - killed;
    const last = this.told.get(p.fromId) ?? -Infinity;
    if (sim.tick - last >= 12) {
      this.told.set(p.fromId, sim.tick);
      const what = p.why === 'deserting' ? `${p.people} people slipping out of besieged ${from?.name ?? 'their town'}` : `${p.people} people on the road from ${from?.name ?? 'their town'}`;
      sim.emit({ kind: 'roadNews', tick: sim.tick, text: `Soldiers of ${sim.civ(foe)?.name ?? 'the enemy'} caught ${what}: ${killed} were cut down, and everything they carried${p.coins >= 1 ? `, ${Math.round(p.coins)} coins among it,` : ''} was taken.` });
    }
    return true;
  }

  private arrive(p: Leavers, to: Village | undefined): void {
    const sim = this.sim;
    p.gone = true;
    if (!to) {
      // Out in the wilds they don't vanish: enough of them found a hamlet where they may, or they make for a town with room,
      // or walk on and look again.
      const next = sim.strayed(p);
      if (next === 'band') return;
      p.strays = (p.strays ?? 0) + 1;
      p.months = 0;
      p.gone = false;
      if (next) {
        p.toId = next.id;
        p.why = next.civId === p.civId ? 'moving' : 'crowded';
        p.tx = next.x + 0.5;
        p.ty = next.y + 0.5;
        return;
      }
      // Nowhere yet: they walk on and look again (living on what they carry, and starving when it runs out).
      [p.tx, p.ty] = this.wilds({ x: Math.floor(p.x), y: Math.floor(p.y) } as Village);
      return;
    }
    to.population += p.people;
    to.coins += p.coins;
    to.food += p.food;
    for (const [g, n] of Object.entries(p.goods)) to.store[g as Good] = Math.min(sim.resources.cap(to, g as Good), to.store[g as Good] + (n ?? 0));
  }

  /** The nearest party fleeing past this enemy soldier, close enough to run after, if any. */
  quarry(s: { x: number; y: number; civId: number }): Leavers | null {
    let best: Leavers | null = null;
    let bd = CONFIG.leavers.chaseTiles;
    for (const p of this.parties) {
      if (!this.sim.war.isFoe(p.civId, s.civId)) continue;
      const d = Math.hypot(p.x - s.x, p.y - s.y);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  /** Where a party is drawn this frame. */
  at(p: Leavers, f: number): [number, number] {
    return alongTrail(p.prevX, p.prevY, p, f);
  }

  /** People in a town that are on the road out of it, as walkers the gatekeepers open for. */
  walkers(): { x: number; y: number; civId: number; hp: number }[] {
    return this.parties.map((p) => ({ x: p.x, y: p.y, civId: p.civId, hp: 1 }));
  }
}
