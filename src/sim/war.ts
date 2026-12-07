// War: neighbours declare war, raise soldiers, march, fight and take villages.
//
// Soldiers are fully simulated individuals (unlike ordinary people, who are
// numbers). Each soldier is a real person taken from their village: they walk
// over the land, fight enemy soldiers one on one, besiege villages, and either
// die or come home. Pure logic: no drawing, no browser code.

import { CONFIG } from '../config';
import type { Civ, Sim, Village } from './sim';
import { snap } from './sim';
import { walkable } from './world';

export type SoldierState = 'march' | 'fight' | 'siege' | 'guard' | 'return';

export interface Soldier {
  id: number;
  civId: number;
  homeId: number;
  warId: number;
  x: number;
  y: number;
  /** Position at the start of this month, so drawing can move smoothly. */
  prevX: number;
  prevY: number;
  hp: number;
  state: SoldierState;
  /** The enemy soldier being fought, if any. */
  foeId: number | null;
  /** Village the soldier is heading for. */
  goalId: number;
  /** When this soldier last struck, and was last hit (in substeps), for drawing. */
  lastStrike: number;
  lastHit: number;
}

export interface War {
  id: number;
  attackerId: number;
  defenderId: number;
  /** The enemy village the attackers are trying to take. */
  targetId: number;
  startTick: number;
  deadAttackers: number;
  deadDefenders: number;
  clashed: boolean;
  over: boolean;
}

/** A soldier's fall, kept briefly so the map can show it. */
export interface Fallen {
  x: number;
  y: number;
  civId: number;
  tick: number;
}

export class WarSystem {
  soldiers: Soldier[] = [];
  wars: War[] = [];
  fallen: Fallen[] = [];
  /** Counts substeps, for strike and hit animations. */
  substep = 0;
  private nextId = 1;
  /** Pair "a-b" -> tick when peace ends. */
  private peaceUntil = new Map<string, number>();
  /** Distance-to-village maps over walkable land, for marching. */
  private fields = new Map<number, Int16Array>();
  /** Months of siege work done against each village. */
  private siege = new Map<number, number>();

  constructor(private sim: Sim) {}

  warOf(civId: number): War | undefined {
    return this.wars.find((w) => !w.over && (w.attackerId === civId || w.defenderId === civId));
  }

  enemyOf(civId: number): number | null {
    const w = this.warOf(civId);
    if (!w) return null;
    return w.attackerId === civId ? w.defenderId : w.attackerId;
  }

  soldiersOf(civId: number): Soldier[] {
    return this.soldiers.filter((s) => s.civId === civId);
  }

  // ---------------------------------------------------------------- yearly decisions

  yearly(): void {
    const sim = this.sim;
    const w = CONFIG.war;
    // Old wars end in a truce if they drag on.
    for (const war of this.wars) {
      if (!war.over && sim.tick - war.startTick >= w.maxWarYears * CONFIG.time.ticksPerYear) this.endWar(war, 'truce');
    }
    // Wars still running get fresh soldiers.
    for (const war of this.wars) {
      if (war.over) continue;
      this.raise(war, war.attackerId);
      this.raise(war, war.defenderId);
    }

    // Will anyone start a new war?
    for (const civ of sim.livingCivs()) {
      if (this.warOf(civ.id)) continue;
      const neighbours = this.neighbours(civ);
      for (const other of neighbours) {
        if (this.warOf(other.id)) continue;
        if ((this.peaceUntil.get(pairKey(civ.id, other.id)) ?? 0) > sim.tick) continue;
        const a = this.strength(civ);
        const b = this.strength(other);
        if (a === 0 || b === 0 || a / b > w.maxStrengthRatio || b / a > w.maxStrengthRatio) continue;
        const { chance, cause } = this.warChance(civ);
        if (sim.rng.chance(chance)) {
          this.declare(civ, other, cause);
          break;
        }
      }
    }
  }

  private neighbours(civ: Civ): Civ[] {
    const out: Civ[] = [];
    for (const other of this.sim.livingCivs()) {
      if (other.id !== civ.id && this.sim.metPairs.has(pairKey(civ.id, other.id))) out.push(other);
    }
    return out;
  }

  strength(civ: Civ): number {
    let n = 0;
    for (const v of this.sim.villagesOf(civ.id)) n += v.population;
    return n + this.soldiersOf(civ.id).length;
  }

  private warChance(civ: Civ): { chance: number; cause: string } {
    const w = CONFIG.war;
    const chief = this.sim.char(civ.chiefId);
    let chance = w.baseChancePerYear;
    let cause = 'rivalry';
    if (chief.trait === 'cruel') {
      chance += w.cruelBonus;
      cause = 'cruel';
    }
    if (chief.trait === 'brave') {
      chance += w.braveBonus;
      cause = 'brave';
    }
    if (chief.trait === 'kind') chance -= w.kindPenalty;
    if (chief.trait === 'wise') chance -= w.wisePenalty;
    const villages = this.sim.villagesOf(civ.id);
    const hungry = villages.some((v) => v.surplus <= 0 || v.food <= 0);
    if (hungry) {
      chance += w.hungryBonus;
      if (cause === 'rivalry') cause = 'hungry';
    }
    return { chance: Math.max(0, chance), cause };
  }

  private declare(attacker: Civ, defender: Civ, cause: string): void {
    const sim = this.sim;
    const target = this.pickTarget(attacker, defender);
    if (!target) return;
    const war: War = {
      id: this.nextId++,
      attackerId: attacker.id,
      defenderId: defender.id,
      targetId: target.id,
      startTick: sim.tick,
      deadAttackers: 0,
      deadDefenders: 0,
      clashed: false,
      over: false,
    };
    this.wars.push(war);
    sim.emit({
      kind: 'warDeclared',
      tick: sim.tick,
      attacker: attacker.name,
      defender: defender.name,
      attackerChief: snap(sim.char(attacker.chiefId)),
      defenderChief: snap(sim.char(defender.chiefId)),
      target: target.name,
      cause,
    });
    this.raise(war, attacker.id);
    this.raise(war, defender.id);
  }

  /** The enemy village closest to the attacker's own villages. */
  private pickTarget(attacker: Civ, defender: Civ): Village | null {
    let best: Village | null = null;
    let bestD = Infinity;
    for (const ev of this.sim.villagesOf(defender.id)) {
      for (const mv of this.sim.villagesOf(attacker.id)) {
        const d = Math.hypot(ev.x - mv.x, ev.y - mv.y);
        if (d < bestD) {
          bestD = d;
          best = ev;
        }
      }
    }
    return best;
  }

  /** Take soldiers from a civilization's villages and send them out. */
  private raise(war: War, civId: number): void {
    const sim = this.sim;
    const w = CONFIG.war;
    const target = sim.village(war.targetId);
    if (!target) return;
    for (const v of sim.villagesOf(civId)) {
      if (v.population < w.minVillageToRaise) continue;
      const already = this.soldiers.filter((s) => s.homeId === v.id).length;
      let want = Math.floor(v.population * w.soldierShare) - already;
      while (want-- > 0) {
        if (this.soldiersOf(civId).length >= w.maxSoldiersPerCiv) return;
        if (this.soldiers.length >= w.maxSoldiersInWorld) return;
        v.population--;
        const jx = (sim.rng.next() - 0.5) * 1.5;
        const jy = (sim.rng.next() - 0.5) * 1.5;
        const x = v.x + 0.5 + jx;
        const y = v.y + 0.5 + jy;
        const sx = walkable(sim.world, Math.floor(x), Math.floor(y)) ? x : v.x + 0.5;
        const sy = walkable(sim.world, Math.floor(x), Math.floor(y)) ? y : v.y + 0.5;
        this.soldiers.push({
          id: this.nextId++,
          civId,
          homeId: v.id,
          warId: war.id,
          x: sx,
          y: sy,
          prevX: sx,
          prevY: sy,
          hp: w.soldierHp,
          state: civId === war.attackerId ? 'march' : 'guard',
          foeId: null,
          goalId: target.id,
          lastStrike: -99,
          lastHit: -99,
        });
      }
    }
  }

  // ---------------------------------------------------------------- every month

  monthly(): void {
    for (const s of this.soldiers) {
      s.prevX = s.x;
      s.prevY = s.y;
    }
    for (let i = 0; i < CONFIG.war.substepsPerTick; i++) this.substepAll();
    this.sieges();
    this.checkWarsOver();
    this.fallen = this.fallen.filter((f) => this.sim.tick - f.tick < 36);
  }

  private substepAll(): void {
    this.substep++;
    const grid = this.buildGrid();
    for (const s of this.soldiers) if (s.hp > 0) this.act(s, grid);
    // Remove the dead.
    const dead = this.soldiers.filter((s) => s.hp <= 0);
    if (dead.length > 0) {
      this.soldiers = this.soldiers.filter((s) => s.hp > 0);
      for (const d of dead) this.died(d);
    }
  }

  /** Soldiers bucketed by tile, to find nearby enemies quickly. */
  private buildGrid(): Map<number, Soldier[]> {
    const grid = new Map<number, Soldier[]>();
    const w = this.sim.world.width;
    for (const s of this.soldiers) {
      if (s.hp <= 0) continue;
      const k = Math.floor(s.y) * w + Math.floor(s.x);
      const list = grid.get(k);
      if (list) list.push(s);
      else grid.set(k, [s]);
    }
    return grid;
  }

  private nearestEnemy(s: Soldier, grid: Map<number, Soldier[]>, range: number): Soldier | null {
    const enemy = this.enemyOf(s.civId);
    if (enemy === null) return null;
    const w = this.sim.world.width;
    const r = Math.ceil(range);
    let best: Soldier | null = null;
    let bestD = range;
    const cx = Math.floor(s.x);
    const cy = Math.floor(s.y);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const list = grid.get((cy + dy) * w + (cx + dx));
        if (!list) continue;
        for (const o of list) {
          if (o.civId !== enemy || o.hp <= 0) continue;
          const d = Math.hypot(o.x - s.x, o.y - s.y);
          if (d < bestD || (d === bestD && best && o.id < best.id)) {
            bestD = d;
            best = o;
          }
        }
      }
    }
    return best;
  }

  private act(s: Soldier, grid: Map<number, Soldier[]>): void {
    const sim = this.sim;
    const w = CONFIG.war;
    const war = this.wars.find((x) => x.id === s.warId);

    // War over (or our people gone): walk home.
    if (!war || war.over) {
      s.state = 'return';
      s.foeId = null;
    }

    if (s.state !== 'return') {
      // Fight anyone close enough.
      let foe = s.foeId !== null ? this.soldiers.find((o) => o.id === s.foeId && o.hp > 0) ?? null : null;
      if (foe && Math.hypot(foe.x - s.x, foe.y - s.y) > w.sightTiles) foe = null;
      if (!foe) foe = this.nearestEnemy(s, grid, w.sightTiles);
      s.foeId = foe ? foe.id : null;
      if (foe) {
        const d = Math.hypot(foe.x - s.x, foe.y - s.y);
        if (d <= w.reachTiles) {
          s.state = 'fight';
          s.lastStrike = this.substep;
          if (sim.rng.chance(w.hitChance)) {
            foe.hp -= sim.rng.int(w.damage[0], w.damage[1]);
            foe.lastHit = this.substep;
            if (war && !war.clashed) {
              war.clashed = true;
              const near = sim.nearestVillage(Math.floor(s.x), Math.floor(s.y));
              sim.emit({
                kind: 'battle',
                tick: sim.tick,
                attacker: sim.civ(war.attackerId)?.name ?? '?',
                defender: sim.civ(war.defenderId)?.name ?? '?',
                placeName: near?.name ?? 'the borderlands',
              });
            }
          }
          return;
        }
        s.state = 'fight';
        this.moveToward(s, foe.x, foe.y);
        return;
      }
    }

    // No enemy in sight.
    const goal = sim.village(s.goalId);
    if (s.state === 'return' || !goal) {
      const home = sim.village(s.homeId) ?? sim.villagesOf(s.civId)[0];
      if (!home) {
        // Nowhere left to go home to: the soldier is lost.
        s.hp = 0;
        return;
      }
      s.homeId = home.id;
      s.state = 'return';
      if (Math.hypot(home.x + 0.5 - s.x, home.y + 0.5 - s.y) < 1) {
        home.population++;
        s.hp = -999; // removed quietly: they are home, not dead
        return;
      }
      this.marchTo(s, home);
      return;
    }

    const dGoal = Math.hypot(goal.x + 0.5 - s.x, goal.y + 0.5 - s.y);
    if (war && s.civId === war.attackerId) {
      if (dGoal < 1.6) {
        s.state = 'siege';
        // Mill around the village edge.
        if (sim.rng.chance(0.3)) this.moveToward(s, goal.x + 0.5 + (sim.rng.next() - 0.5) * 2.5, goal.y + 0.5 + (sim.rng.next() - 0.5) * 2.5);
      } else {
        s.state = 'march';
        this.marchTo(s, goal);
      }
    } else {
      // Defenders gather at the threatened village and wait.
      if (dGoal < 1.8) {
        s.state = 'guard';
        if (sim.rng.chance(0.15)) this.moveToward(s, goal.x + 0.5 + (sim.rng.next() - 0.5) * 3, goal.y + 0.5 + (sim.rng.next() - 0.5) * 3);
      } else {
        s.state = 'march';
        this.marchTo(s, goal);
      }
    }
  }

  /** Step toward a point, if the land there can be walked on. */
  private moveToward(s: Soldier, tx: number, ty: number): void {
    const step = CONFIG.war.moveTilesPerSubstep;
    const dx = tx - s.x;
    const dy = ty - s.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.05) return;
    const len = Math.min(step, d);
    const nx = s.x + (dx / d) * len;
    const ny = s.y + (dy / d) * len;
    if (walkable(this.sim.world, Math.floor(nx), Math.floor(ny))) {
      s.x = nx;
      s.y = ny;
    }
  }

  /** Follow the land toward a village, going round water and mountains. */
  private marchTo(s: Soldier, v: Village): void {
    const field = this.fieldFor(v);
    const { width, height } = this.sim.world;
    const cx = Math.floor(s.x);
    const cy = Math.floor(s.y);
    const here = field[cy * width + cx];
    let bx = cx;
    let by = cy;
    let best = here < 0 ? 32767 : here;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const f = field[ny * width + nx];
        // Diagonal steps only if both sides are open, so no corner-cutting through mountains.
        if (dx !== 0 && dy !== 0 && (field[cy * width + nx] < 0 || field[ny * width + cx] < 0)) continue;
        if (f >= 0 && f < best) {
          best = f;
          bx = nx;
          by = ny;
        }
      }
    }
    // Each soldier keeps their own place within the tile so the army
    // walks as a crowd, not single file.
    const jx = ((s.id * 0.618) % 1) * 0.8 + 0.1;
    const jy = ((s.id * 0.382 + 0.5) % 1) * 0.8 + 0.1;
    this.moveToward(s, bx === cx && by === cy ? v.x + 0.5 : bx + jx, bx === cx && by === cy ? v.y + 0.5 : by + jy);
  }

  private fieldFor(v: Village): Int16Array {
    let f = this.fields.get(v.id);
    if (f) return f;
    const { width, height } = this.sim.world;
    f = new Int16Array(width * height).fill(-1);
    const start = v.y * width + v.x;
    f[start] = 0;
    const queue = [start];
    for (let qi = 0; qi < queue.length; qi++) {
      const i = queue[qi];
      const x = i % width;
      const y = Math.floor(i / width);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const ni = ny * width + nx;
        if (f[ni] >= 0 || !walkable(this.sim.world, nx, ny)) continue;
        f[ni] = f[i] + 1;
        queue.push(ni);
      }
    }
    this.fields.set(v.id, f);
    return f;
  }

  private died(s: Soldier): void {
    if (s.hp === -999) return; // went home
    const sim = this.sim;
    this.fallen.push({ x: s.x, y: s.y, civId: s.civId, tick: sim.tick });
    const war = this.wars.find((w) => w.id === s.warId);
    if (war) {
      if (s.civId === war.attackerId) war.deadAttackers++;
      else war.deadDefenders++;
    }
    const home = sim.village(s.homeId);
    if (home) home.deathsThisYear++;
  }

  // ---------------------------------------------------------------- sieges and captures

  private sieges(): void {
    const sim = this.sim;
    const w = CONFIG.war;
    for (const war of this.wars) {
      if (war.over) continue;
      const target = sim.village(war.targetId);
      if (!target) continue;
      const near = (s: Soldier) => Math.hypot(target.x + 0.5 - s.x, target.y + 0.5 - s.y) < 2.2;
      const attackers = this.soldiers.filter((s) => s.civId === war.attackerId && s.state === 'siege' && near(s)).length;
      const defenders = this.soldiers.filter((s) => s.civId === war.defenderId && near(s)).length;
      if (attackers === 0 || defenders > 0) {
        this.siege.set(target.id, Math.max(0, (this.siege.get(target.id) ?? 0) - 1));
        continue;
      }
      // The village suffers while it is besieged.
      const killed = Math.min(target.population - 1, Math.max(1, Math.round(attackers * w.siegeDeathsPerAttacker)));
      if (killed > 0) {
        target.population -= killed;
        target.deathsThisYear += killed;
      }
      const work = (this.siege.get(target.id) ?? 0) + attackers;
      this.siege.set(target.id, work);
      if (work >= target.population * w.captureShareOfPopulation || target.population <= 2) {
        this.capture(war, target);
      }
    }
  }

  /** How far along a siege is (0-1), for drawing. */
  siegeProgress(v: Village): number {
    const work = this.siege.get(v.id) ?? 0;
    return Math.min(1, work / Math.max(1, v.population * CONFIG.war.captureShareOfPopulation));
  }

  private capture(war: War, v: Village): void {
    const sim = this.sim;
    const winner = sim.civ(war.attackerId);
    const loser = sim.civ(war.defenderId);
    if (!winner || !loser) return;
    const sacked = Math.floor(v.population * CONFIG.war.sackedShare);
    v.population = Math.max(1, v.population - sacked);
    v.deathsThisYear += sacked;
    this.siege.delete(v.id);
    const wasCapital = loser.capitalId === v.id;
    sim.emit({ kind: 'villageCaptured', tick: sim.tick, villageName: v.name, winner: winner.name, loser: loser.name, winnerChief: snap(sim.char(winner.chiefId)), sacked, wasCapital });

    // The village changes hands.
    v.civId = winner.id;
    v.color = winner.color;
    sim.claimVersion++;
    // Soldiers who called it home now belong to nowhere: send them to their nearest village.
    for (const s of this.soldiers) if (s.homeId === v.id && s.civId === loser.id) s.homeId = -1;

    const remaining = sim.villagesOf(loser.id);
    if (remaining.length === 0) {
      // The whole people is conquered.
      const chief = sim.char(loser.chiefId);
      loser.alive = false;
      chief.alive = false;
      for (const id of loser.heirIds) sim.char(id).alive = false;
      sim.emit({ kind: 'civEnded', tick: sim.tick, civId: loser.id, civName: loser.name, chief: snap(chief), cause: 'conquered', multiVillage: true });
      for (const s of this.soldiers) if (s.civId === loser.id) s.hp = 0;
    } else if (wasCapital) {
      // The chief falls with the capital. The heir flees to the largest village.
      remaining.sort((a, b) => b.population - a.population || a.id - b.id);
      loser.capitalId = remaining[0].id;
      sim.killChief(loser, `when ${v.name} fell`);
      const chief = sim.char(loser.chiefId);
      sim.emit({ kind: 'capitalMoved', tick: sim.tick, civName: loser.name, oldName: v.name, newName: remaining[0].name, chiefName: `${chief.name} ${chief.family}` });
    }
    this.endWar(war, 'conquest');
  }

  private checkWarsOver(): void {
    const sim = this.sim;
    for (const war of this.wars) {
      if (war.over) continue;
      const a = sim.civ(war.attackerId);
      const d = sim.civ(war.defenderId);
      if (!a?.alive || !d?.alive) {
        this.endWar(war, a?.alive ? 'conquest' : 'attackerFell');
        continue;
      }
      if (!sim.village(war.targetId) || sim.village(war.targetId)!.civId !== war.defenderId) {
        this.endWar(war, 'truce');
        continue;
      }
      // The attackers' army is gone and no more can be raised this year.
      const atk = this.soldiers.filter((s) => s.warId === war.id && s.civId === war.attackerId).length;
      if (atk === 0 && sim.tick - war.startTick > 2) this.endWar(war, 'repelled');
    }
  }

  private endWar(war: War, result: string): void {
    const sim = this.sim;
    war.over = true;
    this.peaceUntil.set(pairKey(war.attackerId, war.defenderId), sim.tick + CONFIG.war.peaceYears * CONFIG.time.ticksPerYear);
    for (const s of this.soldiers) if (s.warId === war.id) {
      s.state = 'return';
      s.foeId = null;
      if (!sim.village(s.homeId) || sim.village(s.homeId)!.civId !== s.civId) s.homeId = -1;
    }
    sim.emit({
      kind: 'warEnded',
      tick: sim.tick,
      attacker: sim.civ(war.attackerId)?.name ?? '?',
      defender: sim.civ(war.defenderId)?.name ?? '?',
      result,
      deadAttackers: war.deadAttackers,
      deadDefenders: war.deadDefenders,
      years: Math.max(1, Math.round((sim.tick - war.startTick) / CONFIG.time.ticksPerYear)),
    });
  }

  /** A village has gone: forget its march map and siege. */
  forgetVillage(id: number): void {
    this.fields.delete(id);
    this.siege.delete(id);
  }
}

export function pairKey(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}
