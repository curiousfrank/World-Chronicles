// Town defences: wooden palisades and watch towers, then stone walls, towers
// and a keep, raised as a town grows. Pure logic: no drawing.
//
// A town's wall is a square ring of tiles just outside its houses, with a gate
// where each of the main streets leaves town. Nobody walks through a wall.
// The owners pass their gates; enemies must batter a gate down first. Gaps
// where the ring meets water, mountains or a neighbouring town stay open.
//
// For now a town fortifies itself by size and age. Once nations research
// technologies, these steps will need the right technology too.

import { CONFIG } from '../config';
import type { Sim, Village } from './sim';
import { housesDrawn, houseSpot, townLots } from './town';
import { walkable } from './world';

/** 0 none, 1 wooden palisade, 2 stone walls. */
export type WallLevel = 0 | 1 | 2;

export interface WallTile {
  x: number;
  y: number;
  /** Offset from the town square, for drawing the right way round. */
  gx: number;
  gy: number;
  gate: boolean;
  /** A tower at a corner of the ring. */
  tower: boolean;
  hp: number;
  maxHp: number;
  /** Gates: 0 shut, 1 wide open. Nobody passes a gate until it is fully open. */
  open: number;
  /** How open it was at the start of the month, for smooth drawing. */
  openPrev: number;
}

export interface Fort {
  villageId: number;
  level: WallLevel;
  towers: boolean;
  keep: boolean;
  /** How far the ring stands from the square (in tiles, square distance). */
  ring: number;
  tiles: WallTile[];
}

export class FortSystem {
  readonly forts = new Map<number, Fort>();
  /** Tile index -> wall tile, for blocking movement. */
  private byTile = new Map<number, { fort: Fort; tile: WallTile }>();
  /** Goes up whenever any wall is built or moved, so march maps are redrawn. */
  version = 0;

  constructor(private sim: Sim) {}

  fortOf(v: Village): Fort | undefined {
    return this.forts.get(v.id);
  }

  /** The wall tile at a map tile, if any. */
  at(tx: number, ty: number): { fort: Fort; tile: WallTile } | undefined {
    return this.byTile.get(ty * this.sim.world.width + tx);
  }

  /** Can nobody ever walk here (a wall that is not a gate, still standing)? */
  solid(tx: number, ty: number): boolean {
    const w = this.at(tx, ty);
    return !!w && !w.tile.gate && w.tile.hp > 0;
  }

  /** Is this tile shut (a standing wall, or a gate that is not fully open)? */
  blocks(_civId: number, tx: number, ty: number): boolean {
    const w = this.at(tx, ty);
    if (!w || w.tile.hp <= 0) return false;
    return !w.tile.gate || w.tile.open < 1;
  }

  /** Remember how open each gate is at the start of a month (for drawing). */
  monthly(): void {
    for (const f of this.forts.values()) for (const t of f.tiles) if (t.gate) t.openPrev = t.open;
  }

  /**
   * Gatekeepers open a gate, slowly, when their own soldiers come up to it,
   * and swing it shut once nobody needs it, or at once if enemies come near.
   */
  gates(soldiers: readonly { x: number; y: number; civId: number; hp: number }[]): void {
    const g = CONFIG.forts;
    for (const f of this.forts.values()) {
      const v = this.sim.village(f.villageId);
      if (!v) continue;
      for (const t of f.tiles) {
        if (!t.gate || t.hp <= 0) continue;
        const cx = t.x + 0.5;
        const cy = t.y + 0.5;
        let friend = false;
        let foe = false;
        for (const s of soldiers) {
          if (s.hp <= 0) continue;
          const dx = s.x - cx;
          const dy = s.y - cy;
          if (Math.abs(dx) > g.gateEnemyTiles || Math.abs(dy) > g.gateEnemyTiles) continue;
          const d = Math.hypot(dx, dy);
          if (s.civId === v.civId) {
            if (d <= g.gateCallTiles) friend = true;
          } else if (d <= g.gateEnemyTiles) foe = true;
        }
        if (friend && !foe) t.open = Math.min(1, t.open + g.gateOpenPerSubstep);
        else t.open = Math.max(0, t.open - (foe ? 1 : g.gateOpenPerSubstep));
      }
    }
  }

  /** Batter a wall tile. Returns true if it just gave way. */
  damage(tile: WallTile, amount: number): boolean {
    if (tile.hp <= 0) return false;
    tile.hp -= amount;
    if (tile.hp > 0) return false;
    tile.hp = 0;
    this.version++;
    return true;
  }

  /** Once a year: towns grow their defences, mend damage, and walls move out as towns grow. */
  yearly(): void {
    const sim = this.sim;
    const f = CONFIG.forts;
    for (const id of [...this.forts.keys()]) if (!sim.village(id)) this.remove(id);
    for (const v of sim.villages) {
      const civ = sim.civ(v.civId);
      const age = (sim.tick - v.foundedTick) / CONFIG.time.ticksPerYear;
      const level: WallLevel = v.huts >= f.stoneHuts && age >= f.stoneAgeYears ? 2 : v.huts >= f.palisadeHuts ? 1 : 0;
      const towers = level > 0 && v.huts >= f.towerHuts;
      const keep = level === 2 && civ?.capitalId === v.id && v.huts >= f.keepHuts;
      const old = this.forts.get(v.id);
      const besieged = sim.war.besieged(v);
      if (level === 0) {
        if (old) this.remove(v.id);
        continue;
      }
      const ring = this.ringFor(v);
      if (old && old.level >= level && old.ring === ring && old.towers === towers && old.keep === keep) {
        // Mend the walls in peacetime.
        if (!besieged) for (const t of old.tiles) if (t.hp < t.maxHp) {
          if (t.hp <= 0) this.version++;
          t.hp = t.maxHp;
        }
        continue;
      }
      if (besieged && old) continue; // no building works under siege
      const lvl: WallLevel = old ? (Math.max(old.level, level) as WallLevel) : level;
      this.build(v, lvl, ring, towers || !!old?.towers, keep || !!old?.keep);
      const what = !old ? 'palisade' : lvl > old.level ? 'stoneWalls' : keep && !old.keep ? 'keep' : towers && !old.towers ? 'towers' : null;
      // Only the bigger works make the Chronicle: a capital's first palisade, stone walls, a keep.
      const worthTelling = what === 'stoneWalls' || what === 'keep' || (what === 'palisade' && civ?.capitalId === v.id);
      if (what && worthTelling && civ) sim.emit({ kind: 'fortBuilt', tick: sim.tick, villageName: v.name, civName: civ.name, what });
    }
  }

  /** The ring just outside the town's houses. */
  private ringFor(v: Village): number {
    const n = housesDrawn(this.sim, v);
    let r = 1;
    for (let i = 0; i < n; i++) {
      const [x, y] = houseSpot(this.sim, v, i);
      r = Math.max(r, Math.abs(Math.floor(x) - v.x), Math.abs(Math.floor(y) - v.y));
    }
    return Math.min(CONFIG.town.maxRadius + 1, r + 1);
  }

  private build(v: Village, level: WallLevel, ring: number, towers: boolean, keep: boolean): void {
    const sim = this.sim;
    const f = CONFIG.forts;
    this.remove(v.id);
    const fort: Fort = { villageId: v.id, level, towers, keep, ring, tiles: [] };
    const hp = level === 2 ? f.stoneHp : f.palisadeHp;
    const W = sim.world.width;
    // Lots of this town, to check a ring tile is ours and not a neighbour's.
    townLots(sim, v);
    for (let gy = -ring; gy <= ring; gy++) {
      for (let gx = -ring; gx <= ring; gx++) {
        if (Math.max(Math.abs(gx), Math.abs(gy)) !== ring) continue;
        const x = v.x + gx;
        const y = v.y + gy;
        if (!walkable(sim.world, x, y)) continue;
        if (this.byTile.has(y * W + x)) continue; // another town's wall is already here
        const d = Math.hypot(gx, gy);
        let mine = true;
        for (const o of sim.villages) {
          if (o === v) continue;
          if (Math.hypot(o.x - x, o.y - y) < d) {
            mine = false;
            break;
          }
        }
        if (!mine) continue;
        // Gates are three tiles wide, where the main streets leave town.
        const gate = (Math.abs(gx) <= 1 || Math.abs(gy) <= 1) && Math.abs(gx) !== Math.abs(gy);
        const tower = towers && Math.abs(gx) === ring && Math.abs(gy) === ring;
        const max = gate ? hp * f.gateShare : tower ? hp * f.towerShare : hp;
        const t: WallTile = { x, y, gx, gy, gate, tower, hp: max, maxHp: max, open: 0, openPrev: 0 };
        fort.tiles.push(t);
        this.byTile.set(y * W + x, { fort, tile: t });
      }
    }
    this.forts.set(v.id, fort);
    this.version++;
  }

  private remove(id: number): void {
    const old = this.forts.get(id);
    if (!old) return;
    const W = this.sim.world.width;
    for (const t of old.tiles) {
      const k = t.y * W + t.x;
      if (this.byTile.get(k)?.fort === old) this.byTile.delete(k);
    }
    this.forts.delete(id);
    this.version++;
  }
}
