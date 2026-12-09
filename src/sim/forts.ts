// Town defences: wooden palisades and watch towers, then stone walls, towers
// and a keep, raised as a town grows. Pure logic: no drawing.
//
// Each fortified town encloses a square around its houses. Where towns of the
// same nation meet or overlap, their squares join into one walled area and
// the walls between them come down, so they share a single outer wall. Walls
// stand on the outer edge of that area, with a gate where a town's main
// streets leave it and towers at the corners. Nobody walks through a wall,
// and a gate must swing fully open before anyone can pass. Gaps where the
// wall meets water, mountains or another nation's land stay open.
//
// For now a town fortifies itself by size and age. Once nations research
// technologies, these steps will need the right technology too.

import { CONFIG } from '../config';
import type { Sim, Village } from './sim';
import { housesDrawn, houseSpot } from './town';
import { structures } from './claims';
import { sameLand } from './land';
import { walkable } from './world';

/** 0 none, 1 wooden palisade, 2 stone walls. */
export type WallLevel = 0 | 1 | 2;

export interface WallTile {
  x: number;
  y: number;
  /** An outer or inner corner of the walled area. */
  corner: boolean;
  /** The wall runs north-south (along the map's y axis) rather than east-west. */
  alongZ: boolean;
  /** Which way is into town from this tile (-1, 0 or 1 on each axis). */
  inX: number;
  inY: number;
  gate: boolean;
  /** A tower at a corner. */
  tower: boolean;
  hp: number;
  maxHp: number;
  /** Gates: 0 shut, 1 wide open. Nobody passes a gate until it is fully open. */
  open: number;
  /** How open it was at the start of the month, for smooth drawing. */
  openPrev: number;
  /** Part of an inner wall: the old line kept standing when the town built a new outer wall round it. */
  inner?: boolean;
  /** Still going up: its builders raise it a little each month (the timber or stone is paid for). */
  rising?: boolean;
  /** When it was last struck, so nobody mends it while the fighting may come back. */
  hitTick?: number;
}

/** One walled area: a town, or several towns of a nation behind shared walls. */
export interface Fort {
  id: number;
  civId: number;
  villageIds: number[];
  level: WallLevel;
  towers: boolean;
  tiles: WallTile[];
  /** The tiles inside the walls. */
  inside?: Set<number>;
}

/** What a single town has built. */
interface TownWorks {
  level: WallLevel;
  towers: boolean;
  keep: boolean;
  ring: number;
  /** Houses standing when the walls were last laid out; the wall hugs them. */
  houses: number;
  /** The old wall line kept standing inside the new one: the houses it closes round. */
  inner?: number;
}

export class FortSystem {
  readonly forts = new Map<number, Fort>();
  /** Village id -> the walled area it lies in. */
  private byVillage = new Map<number, Fort>();
  private works = new Map<number, TownWorks>();
  /** Tile index -> wall tile, for blocking movement. */
  private byTile = new Map<number, { fort: Fort; tile: WallTile }>();
  private nextFortId = 1;
  /** Walled areas whose gates the plunderers of a sacked town hold, until this month. */
  private heldUntil = new Map<number, number>();

  /** Walled areas whose people are sallying out: their gates open for them even with enemies near. */
  readonly sallying = new Set<number>();
  /** Goes up whenever any wall is built, moved or broken, so march maps are redrawn. */
  version = 0;

  constructor(private sim: Sim) {}

  fortOf(v: Village): Fort | undefined {
    return this.byVillage.get(v.id);
  }

  /** Does this town have a stone keep? */
  hasKeep(v: Village): boolean {
    return v.keepLevel >= 2;
  }

  /** Every tile a wall (or gate) stands on. */
  wallTiles(): Iterable<number> {
    return this.byTile.keys();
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
    this.build();
  }

  /**
   * Builders raise new walls a stretch at a time, over months or years, and
   * mend damaged ones, but not under siege nor soon after a fight: they wait
   * until it is safe. Mending takes fresh timber or stone.
   */
  /** Enemy soldiers (of a people at war with this one) within this many tiles of the walls of these towns. */
  private foesNear(civId: number, towns: Village[], tiles: number): { x: number; y: number }[] {
    const sim = this.sim;
    // Any foreign soldiers count, at war or not: a war that has just ended may still have its soldiers inside.
    const reach = CONFIG.town.maxRadius + tiles + 4;
    return sim.war.soldiers.filter((s) => s.hp > 0 && s.civId !== civId && !s.disarmed && s.aboard === undefined && towns.some((v) => Math.hypot(s.x - v.x - 0.5, s.y - v.y - 0.5) < reach));
  }

  private build(): void {
    const sim = this.sim;
    const f = CONFIG.forts;
    for (const fort of this.forts.values()) {
      const towns = fort.villageIds.map((id) => sim.village(id)).filter((v): v is Village => !!v);
      if (towns.length === 0) continue;
      // No wall work at all while a town is besieged, being sacked, alarmed, or has any enemy soldier in or near it
      // (a second army's siege counts as much as the main one's; so do looters in the streets).
      if (towns.some((v) => this.locked(v) || v.alarm > 0.3)) continue;
      if (this.foesNear(fort.civId, towns, f.buildSafeTiles).length > 0) continue;
      const lastHit = Math.max(-1e9, ...fort.tiles.map((t) => t.hitTick ?? -1e9));
      const people = towns.reduce((n, v) => n + v.population, 0);
      const stone = fort.level === 2;
      // The walls take one place in the builders' yard: one crew, however big the town.
      const crew = Math.min(people * f.wallBuilderShare, CONFIG.buildings.crewPerJob);
      let work = crew * (stone ? f.stoneHpPerBuilder : f.palisadeHpPerBuilder);
      const store = [...towns].sort((a, b) => b.population - a.population)[0].store;
      const good = stone ? 'stone' : 'wood';
      const perHp = (stone ? f.stoneWallPerTile : f.palisadeWoodPerTile) / (stone ? f.stoneHp : f.palisadeHp);
      // Gates and the lowest stretches first.
      const todo = fort.tiles.filter((t) => t.hp < t.maxHp).sort((a, b) => Number(b.gate) - Number(a.gate) || a.hp / a.maxHp - b.hp / b.maxHp);
      // No builder works a stretch with enemy soldiers close by it.
      const foes = this.foesNear(fort.civId, towns, f.buildSafeTiles);
      for (const t of todo) {
        if (work <= 0) break;
        if (foes.length > 0 && foes.some((s) => Math.hypot(s.x - t.x - 0.5, s.y - t.y - 0.5) < f.buildSafeTiles)) continue;
        // Battle damage waits until the fighting is well over.
        if (!t.rising && sim.tick - lastHit < f.repairAfterMonths) continue;
        let add = Math.min(work, t.maxHp - t.hp, f.maxHpPerTileMonth);
        // Mending takes fresh timber or stone; a palisade still going up takes the rest of its timber as it rises.
        const pay = !t.rising ? perHp : stone ? 0 : perHp * (1 - f.palisadeDownShare);
        if (pay > 0) {
          add = Math.min(add, store[good] / pay);
          if (add <= 0) continue;
          store[good] = Math.max(0, store[good] - add * pay);
        }
        const was = t.hp;
        t.hp += add;
        work -= add;
        if (t.hp >= t.maxHp - 0.01) {
          t.hp = t.maxHp;
          t.rising = false;
        }
        if (was <= 0 && t.hp > 0) this.version++;
      }
    }
  }

  /**
   * Gatekeepers open a gate, slowly, when their own soldiers come up to it,
   * and swing it shut once nobody needs it, or at once if enemies come near.
   */
  gates(soldiers: readonly { x: number; y: number; civId: number; hp: number }[]): void {
    const g = CONFIG.forts;
    for (const f of this.forts.values()) {
      // A town that has yielded: its gates stand open.
      const fallen = f.villageIds.some((id) => {
        const v = this.sim.village(id);
        return !!v && this.sim.war.yielded(v);
      });
      // A town being sacked: the plunderers hold its gates, and open and shut them for their own,
      // until the last of them has marched out. Then the gates are the town's again.
      let keeper = f.civId;
      for (const id of f.villageIds) {
        const v = this.sim.village(id);
        if (!v) continue;
        const reach = f.tiles.reduce((m, t) => Math.max(m, Math.hypot(t.x - v.x, t.y - v.y)), 0);
        const sack = this.sim.war.sacks.sacks.find((s) => s.villageId === id);
        if (!sack) continue;
        // Plunderers still within the walls; the last of them have a month to march out through the gate.
        const inside = soldiers.some((s) => s.civId === sack.civId && s.hp > 0 && Math.hypot(s.x - v.x - 0.5, s.y - v.y - 0.5) < Math.max(3, reach - 0.8));
        if (!sack.done || inside) this.heldUntil.set(f.id, this.sim.tick + 1);
        if (!sack.done || inside || this.sim.tick <= (this.heldUntil.get(f.id) ?? -1)) keeper = sack.civId;
      }
      // Foreign soldiers inside the walls who are on their way out (the sack over, the war done, or beaten):
      // the gate is opened to let them go, rather than shut them in.
      const ring = f.tiles.reduce((m, t) => Math.max(m, ...f.villageIds.map((id) => {
        const v = this.sim.village(id);
        return v ? Math.hypot(t.x - v.x, t.y - v.y) : 0;
      })), 0);
      const leaving = soldiers.some((s) => {
        if (s.hp <= 0 || s.civId === f.civId) return false;
        const st = (s as { state?: string; routed?: boolean }).state;
        if (st !== 'return' && !(s as { routed?: boolean }).routed) return false;
        return f.villageIds.some((id) => {
          const v = this.sim.village(id);
          return !!v && Math.hypot(s.x - v.x - 0.5, s.y - v.y - 0.5) < ring - 0.5;
        });
      });
      for (const t of f.tiles) {
        if (!t.gate || t.hp <= 0) continue;
        if (fallen || leaving) {
          t.open = 1;
          continue;
        }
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
          if (s.civId === keeper) {
            if (d <= g.gateCallTiles) friend = true;
          } else if (d <= g.gateEnemyTiles) foe = true;
        }
        if (friend && (!foe || (keeper === f.civId && this.sallying.has(f.id)))) t.open = Math.min(1, t.open + g.gateOpenPerSubstep);
        else t.open = Math.max(0, t.open - (foe ? 1 : g.gateOpenPerSubstep));
      }
    }
  }

  /** Batter a wall tile. Returns true if it just gave way. */
  damage(tile: WallTile, amount: number): boolean {
    if (tile.hp <= 0) return false;
    tile.hp -= amount;
    tile.hitTick = this.sim.tick;
    if (tile.hp > 0) return false;
    tile.hp = 0;
    this.version++;
    return true;
  }

  /** An earthquake shakes a town's walls: each stretch may crack, losing up to this share of its strength. */
  shake(v: Village, share: number): void {
    const fort = this.byVillage.get(v.id);
    if (!fort || share <= 0) return;
    for (const t of fort.tiles) {
      if (t.hp <= 0 || !this.sim.rng.chance(0.5)) continue;
      this.damage(t, t.maxHp * share * this.sim.rng.next());
    }
  }

  /** Once a year: towns grow their defences, mend damage, and walls move out as towns grow. */
  yearly(): void {
    const sim = this.sim;
    const f = CONFIG.forts;
    let changed = false;
    for (const id of [...this.works.keys()]) {
      if (!sim.village(id)) {
        this.works.delete(id);
        changed = true;
      }
    }
    for (const v of sim.villages) {
      const civ = sim.civ(v.civId);
      const age = (sim.tick - v.foundedTick) / CONFIG.time.ticksPerYear;
      const old = this.works.get(v.id);
      const tech = sim.tech;
      // Stone walls need the Stone Walls technology and stone in the store; a keep needs Castles, stone and iron.
      const hadStone = (old?.level ?? 0) >= 2;
      const canStone = hadStone || (tech.knows(v.civId, 'stoneWalls') && v.store.stone >= f.stoneWallStone && sim.buildings.mayStart(v, 'works'));
      // Every wall must be paid for: a palisade in wood (by its length), towers in wood or stone.
      // Walls once built stay where they are: houses that go up beyond them are the outskirts, until the
      // town decides it is worth the great cost of moving its walls out round them.
      const drawn = housesDrawn(sim, v);
      const walled = old ? Math.min(old.houses, drawn) : drawn;
      const outside = drawn - walled;
      const wantOut = !!old && outside >= Math.max(f.expandMinOutside, walled * f.expandOutsideShare);
      let ring = old ? (wantOut ? this.ringFor(v, drawn) : old.ring) : this.ringFor(v, drawn);
      let houses = old ? (wantOut ? drawn : walled) : drawn;
      const length = 8 * ring;
      const hadWall = (old?.level ?? 0) >= 1;
      // A palisade starts once the first timber is in; the rest is paid stretch by stretch as it goes up.
      const canPalisade = hadWall || (tech.knows(v.civId, 'palisades') && sim.planner.free(v, 'wood', 'walls', 'walls') >= length * f.palisadeWoodPerTile * f.palisadeDownShare && sim.buildings.mayStart(v, 'works'));
      // A town that feels threatened walls itself in sooner.
      const palisadeHuts = sim.planner.threatened(v) ? f.palisadeHuts * CONFIG.planner.scaredWallShare : f.palisadeHuts;
      let level: WallLevel = v.huts >= f.stoneHuts && age >= f.stoneAgeYears && canStone ? 2 : v.huts >= palisadeHuts && canPalisade ? 1 : 0;
      if (old && level < old.level) level = old.level; // walls once built stay up
      const towerCost = level === 2 ? { stone: f.towerStone } : { wood: f.towerWood };
      const canTowers = !!old?.towers || (tech.knows(v.civId, 'watchTowers') && Object.entries(towerCost).every(([g, n]) => (v.store as Record<string, number>)[g] >= n));
      const towers = level > 0 && v.huts >= f.towerHuts && canTowers;
      // A longer wall round a bigger town costs more: wood for a palisade, stone for stone walls.
      let grow = old && old.level === level ? Math.max(0, ring - old.ring) * 8 : 0;
      const growGood = level === 2 ? 'stone' : 'wood';
      const growCost = grow * (level === 2 ? f.stoneWallPerTile : f.palisadeWoodPerTile * f.palisadeDownShare);
      // Raising stone walls is done on the old line: moving out is a separate decision.
      if (old && old.level !== level) {
        ring = old.ring;
        houses = walled;
      }
      // Only with plenty to spare: the outskirts wait outside until then.
      if (old && grow > 0 && v.store[growGood] < growCost * f.expandReserve) {
        grow = 0;
        ring = old.ring;
        houses = walled;
      }
      // (Paying for stone walls and a keep in the same year needs stone for both.)
      // The keep is the crown's own work now (Sim.buildKeep); walls no longer build one.
      const keep = !!old?.keep;
      const besieged = this.locked(v);
      // Moving out, the town may keep its old wall standing as an inner wall: a second line to fall back on.
      // Then the new outer wall is built whole, not from the old one's timber and stone.
      let inner = old?.inner;
      let extra = 0;
      if (old && grow > 0 && inner === undefined && !besieged) {
        const full = 8 * ring * (level === 2 ? f.stoneWallPerTile : f.palisadeWoodPerTile);
        if (v.store[growGood] >= full * f.expandReserve && sim.rng.chance(f.keepInnerChance[level] ?? 0)) {
          inner = old.houses;
          extra = full - growCost;
        }
      }
      if (level === 0) {
        if (old) {
          this.works.delete(v.id);
          changed = true;
        }
        continue;
      }
      if (old && old.level >= level && old.ring === ring && old.houses === houses && old.towers === towers && old.keep === keep && old.inner === inner) continue;
      if (besieged) continue; // no building works under siege, or with enemies about
      const now: TownWorks = {
        level: old ? (Math.max(old.level, level) as WallLevel) : level,
        towers: towers || !!old?.towers,
        keep: keep || !!old?.keep,
        ring,
        houses,
        inner,
      };
      this.works.set(v.id, now);
      changed = true;
      // Pay for the new works out of the store.
      if (now.level === 1 && !hadWall) v.store.wood -= length * f.palisadeWoodPerTile * f.palisadeDownShare;
      else if (old && grow > 0) v.store[growGood] -= growCost + extra;
      if (now.towers && !old?.towers) for (const [g, n] of Object.entries(towerCost)) (v.store as Record<string, number>)[g] -= n;
      if (now.level === 2 && !hadStone) v.store.stone -= f.stoneWallStone;
      // (Walls and towers bought in the same year can't take the store below empty.)
      v.store.wood = Math.max(0, v.store.wood);
      v.store.stone = Math.max(0, v.store.stone);
      if (now.keep && !old?.keep) {
        v.store.stone -= f.keepStone;
        v.store.iron -= f.keepIron;
      }
      const what = !old ? 'palisade' : now.level > old.level ? 'stoneWalls' : now.keep && !old.keep ? 'keep' : null;
      // Only the bigger works make the Chronicle: a capital's first palisade, stone walls, a keep.
      const worthTelling = what === 'stoneWalls' || what === 'keep' || (what === 'palisade' && civ?.capitalId === v.id);
      if (what && worthTelling && civ) sim.emit({ kind: 'fortBuilt', tick: sim.tick, villageName: v.name, civName: civ.name, what });
      if (old && grow > 0 && civ && (civ.capitalId === v.id || extra > 0)) {
        sim.emit({ kind: 'roadNews', tick: sim.tick, text: extra > 0
          ? `${v.name} spent ${Math.round(growCost + extra)} ${growGood} on a new outer wall round ${outside} houses that had stood outside, and kept its old wall standing within as an inner line of defence.`
          : `${v.name} spent ${Math.round(growCost)} ${growGood} moving its walls out round ${outside} houses that had stood outside them.` });
      }
    }
    if (changed) this.rebuild();
  }

  /** A town with an enemy army at its walls or in its streets: no building of any kind goes on. */
  locked(v: Village): boolean {
    const sim = this.sim;
    if (sim.war.besieged(v) || sim.war.underAttack(v) || sim.war.sacks.of(v)) return true;
    return this.foesNear(v.civId, [v], CONFIG.forts.buildSafeTiles).length > 0;
  }

  /** A town changed hands: walls are redrawn for both nations. */
  refresh(): void {
    this.rebuild();
  }

  /** How many of a town's houses stand inside its walls (the nearest ones), or null with no walls. */
  walledHouses(v: Village): number | null {
    const w = this.works.get(v.id);
    return w ? w.houses : null;
  }

  /** Houses standing outside the walls: the outskirts. */
  outskirts(v: Village): number {
    const w = this.walledHouses(v);
    return w === null ? 0 : Math.max(0, housesDrawn(this.sim, v) - w);
  }

  /**
   * What the town is saving toward for its walls: a palisade once it is nearly
   * big enough (sooner, and the whole cost, when it feels threatened), or
   * stone walls once it nearly qualifies for them. Null when nothing is due.
   */
  wallGoal(v: Village, scared: boolean): { stone: boolean; need: { wood?: number; stone?: number } } | null {
    const sim = this.sim;
    const f = CONFIG.forts;
    const P = CONFIG.planner;
    const old = this.works.get(v.id);
    const level = old?.level ?? 0;
    if (level === 0) {
      if (!sim.tech.knows(v.civId, 'palisades')) return null;
      if (v.huts < f.palisadeHuts * (scared ? P.scaredWallShare : P.wallSoonShare)) return null;
      const full = 8 * this.ringFor(v, housesDrawn(sim, v)) * f.palisadeWoodPerTile;
      const want = scared ? Math.min(full, sim.resources.cap(v, 'wood') * P.capShare) : full * f.palisadeDownShare;
      return { stone: false, need: { wood: want } };
    }
    if (level === 1 && sim.tech.knows(v.civId, 'stoneWalls') && v.huts >= f.stoneHuts * P.wallSoonShare) {
      const age = (sim.tick - v.foundedTick) / CONFIG.time.ticksPerYear;
      if (age < f.stoneAgeYears * P.wallSoonShare) return null;
      return { stone: true, need: { stone: Math.min(f.stoneWallStone, sim.resources.cap(v, 'stone') * P.capShare) } };
    }
    return null;
  }

  /** Is a stretch of this town's walls still going up (its builders busy on it)? */
  rising(v: Village): boolean {
    const fort = this.byVillage.get(v.id);
    return !!fort && fort.tiles.some((t) => t.rising);
  }

  /** The ring just outside the town's first n houses. */
  private ringFor(v: Village, n: number): number {
    let r = 1;
    for (let i = 0; i < n; i++) {
      const [x, y] = houseSpot(this.sim, v, i);
      r = Math.max(r, Math.abs(Math.floor(x) - v.x), Math.abs(Math.floor(y) - v.y));
    }
    return Math.min(CONFIG.town.maxRadius + 1, r + 1);
  }

  /** Work out every nation's walled areas from what its towns have built. */
  private rebuild(): void {
    const sim = this.sim;
    const W = sim.world.width;
    const H = sim.world.height;
    const f = CONFIG.forts;
    // Keep damage and how open the gates are, where a wall stands in the same place.
    const before = new Map<number, WallTile>();
    for (const [k, w] of this.byTile) before.set(k, w.tile);
    this.forts.clear();
    this.byVillage.clear();
    this.byTile.clear();

    const civIds = [...new Set(sim.villages.filter((v) => this.works.has(v.id)).map((v) => v.civId))].sort((a, b) => a - b);
    // A nation with a town under attack lays no new footings while it lasts (a redrawn line shows the gap).
    const lockedTowns = new Set(sim.villages.filter((v) => this.works.has(v.id) && this.locked(v)).map((v) => v.civId));
    for (const civId of civIds) {
      const members = sim.villages.filter((v) => v.civId === civId && this.works.has(v.id));
      // Inside the walls: the square and every house, with a little room round them,
      // so the wall follows the town's own uneven shape...
      const inside = new Uint8Array(W * H);
      const mark = (tx: number, ty: number) => {
        for (let y = Math.max(0, ty - 1); y <= Math.min(H - 1, ty + 1); y++) {
          for (let x = Math.max(0, tx - 1); x <= Math.min(W - 1, tx + 1); x++) if (walkable(sim.world, x, y)) inside[y * W + x] = 1;
        }
      };
      for (const v of members) {
        mark(v.x, v.y);
        const n = this.works.get(v.id)!.houses;
        for (let i = 0; i < n; i++) {
          const [hx, hy] = houseSpot(sim, v, i);
          mark(Math.floor(hx), Math.floor(hy));
        }
      }
      // ...and never across a building or a pit: a wall that would run over one goes round it instead.
      {
        const built: number[] = [];
        for (const [k, what] of structures(sim)) if (what !== 'wall') built.push(k);
        for (let pass = 0; pass < 4; pass++) {
          let grew = false;
          for (const k of built) {
            if (inside[k]) continue;
            const kx = k % W;
            const ky = (k - kx) / W;
            if (!members.some((v) => Math.hypot(v.x - kx, v.y - ky) <= CONFIG.town.maxRadius + 2)) continue;
            let near = false;
            for (let dy = -1; dy <= 1 && !near; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                const x = kx + dx;
                const y = ky + dy;
                if (x >= 0 && y >= 0 && x < W && y < H && inside[y * W + x]) {
                  near = true;
                  break;
                }
              }
            }
            if (near) {
              inside[k] = 1;
              grew = true;
            }
          }
          if (!grew) break;
        }
      }
      // ...with no holes left inside...
      {
        let x0 = W, y0 = H, x1 = -1, y1 = -1;
        for (const v of members) {
          const r = CONFIG.town.maxRadius + 2;
          x0 = Math.max(0, Math.min(x0, v.x - r));
          y0 = Math.max(0, Math.min(y0, v.y - r));
          x1 = Math.min(W - 1, Math.max(x1, v.x + r));
          y1 = Math.min(H - 1, Math.max(y1, v.y + r));
        }
        const out = new Uint8Array(W * H);
        const q: number[] = [];
        for (let x = x0; x <= x1; x++) q.push(y0 * W + x, y1 * W + x);
        for (let y = y0; y <= y1; y++) q.push(y * W + x0, y * W + x1);
        for (let k = 0; k < q.length; k++) {
          const c = q[k];
          if (out[c] || inside[c]) continue;
          out[c] = 1;
          const cx = c % W;
          const cy = (c - cx) / W;
          if (cx > x0) q.push(c - 1);
          if (cx < x1) q.push(c + 1);
          if (cy > y0) q.push(c - W);
          if (cy < y1) q.push(c + W);
        }
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (!out[y * W + x]) inside[y * W + x] = 1;
      }
      // ...and the narrow strips where two of them nearly touch, so they share one wall.
      const filled = inside.slice();
      const span = (x: number, y: number, dx: number, dy: number): boolean => {
        for (let a = 1; a <= 2; a++) {
          const ax = x - dx * a;
          const ay = y - dy * a;
          if (ax < 0 || ay < 0 || ax >= W || ay >= H || !inside[ay * W + ax]) continue;
          for (let b = 1; a + b <= 3; b++) {
            const bx = x + dx * b;
            const by = y + dy * b;
            if (bx >= 0 && by >= 0 && bx < W && by < H && inside[by * W + bx]) return true;
          }
        }
        return false;
      };
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          if (!inside[i] && (span(x, y, 1, 0) || span(x, y, 0, 1))) filled[i] = 1;
        }
      }
      // Separate walled areas: towns whose insides join share one.
      const area = new Int32Array(W * H).fill(-1);
      const areas: number[][] = [];
      for (let i = 0; i < W * H; i++) {
        if (!filled[i] || area[i] >= 0) continue;
        const id = areas.length;
        const cells = [i];
        area[i] = id;
        for (let q = 0; q < cells.length; q++) {
          const c = cells[q];
          const cx = c % W;
          const cy = (c - cx) / W;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            const n = ny * W + nx;
            if (filled[n] && area[n] < 0) {
              area[n] = id;
              cells.push(n);
            }
          }
        }
        areas.push(cells);
      }
      for (let a = 0; a < areas.length; a++) {
        const towns = members.filter((v) => area[v.y * W + v.x] === a);
        if (towns.length === 0) continue;
        const fort: Fort = {
          id: this.nextFortId++,
          civId,
          villageIds: towns.map((v) => v.id),
          level: Math.max(...towns.map((v) => this.works.get(v.id)!.level)) as WallLevel,
          towers: towns.some((v) => this.works.get(v.id)!.towers),
          tiles: [],
          inside: new Set(areas[a]),
        };
        const hp = fort.level === 2 ? f.stoneHp : f.palisadeHp;
        const isIn = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && area[y * W + x] === a;
        // The wall stands on every tile just outside the area.
        const seen = new Set<number>();
        for (const c of areas[a]) {
          const cx = c % W;
          const cy = (c - cx) / W;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const x = cx + dx;
              const y = cy + dy;
              if (x < 0 || y < 0 || x >= W || y >= H) continue;
              const k = y * W + x;
              if (seen.has(k) || filled[k] || this.byTile.has(k)) continue;
              seen.add(k);
              if (!walkable(sim.world, x, y)) continue;
              // Not on land nearer another nation's town.
              let nearest: Village | null = null;
              let nd = Infinity;
              for (const o of sim.villages) {
                const d = Math.hypot(o.x - x, o.y - y);
                if (d < nd || (d === nd && nearest && o.id < nearest.id)) {
                  nd = d;
                  nearest = o;
                }
              }
              if (nearest && nearest.civId !== civId) continue;
              // No wall on land across the water.
              if (nearest && !sameLand(sim.world, nearest.x, nearest.y, x, y)) continue;
              const inN = isIn(x, y - 1);
              const inS = isIn(x, y + 1);
              const inW = isIn(x - 1, y);
              const inE = isIn(x + 1, y);
              const ns = inN || inS;
              const ew = inW || inE;
              const corner = ns === ew; // both (inner corner) or neither (outer corner)
              const alongZ = ew && !ns;
              const inX = inE ? 1 : inW ? -1 : 0;
              const inY = inS ? 1 : inN ? -1 : 0;
              const gate = false; // gates are placed below
              const tower = corner && fort.towers;
              const max = gate ? hp * f.gateShare : tower ? hp * f.towerShare : hp;
              const old = before.get(k);
              const t: WallTile = {
                x, y, corner, alongZ, inX, inY, gate, tower,
                // A new stretch starts as a footing and is raised over the months; stone replacing
                // a palisade keeps what stands until the masons build it up.
                hp: old ? Math.min(old.hp, max) : lockedTowns.has(civId) ? 0 : max * f.footingShare,
                maxHp: max,
                rising: old ? old.rising || old.maxHp < max : true,
                hitTick: old?.hitTick,
                open: old?.gate && gate ? old.open : 0,
                openPrev: old?.gate && gate ? old.openPrev : 0,
              };
              fort.tiles.push(t);
              this.byTile.set(k, { fort, tile: t });
            }
          }
        }
        // Inner walls: the old line a town kept when it built its new outer wall, inside the area.
        const innerOf = new Map<number, Set<number>>();
        for (const v of towns) {
          const n = this.works.get(v.id)!.inner;
          if (n === undefined) continue;
          const core = new Set<number>();
          const add = (tx: number, ty: number) => {
            for (let y = ty - 1; y <= ty + 1; y++) for (let x = tx - 1; x <= tx + 1; x++) if (isIn(x, y)) core.add(y * W + x);
          };
          add(v.x, v.y);
          for (let i = 0; i < n; i++) {
            const [hx, hy] = houseSpot(sim, v, i);
            add(Math.floor(hx), Math.floor(hy));
          }
          // No holes: anything the old line enclosed, by its bounding box and a flood from outside it.
          let x0 = W, y0 = H, x1 = -1, y1 = -1;
          for (const c of core) {
            const cx = c % W;
            const cy = (c - cx) / W;
            x0 = Math.min(x0, cx); y0 = Math.min(y0, cy); x1 = Math.max(x1, cx); y1 = Math.max(y1, cy);
          }
          x0--; y0--; x1++; y1++;
          const outside = new Set<number>();
          const q: number[] = [];
          for (let x = x0; x <= x1; x++) q.push(y0 * W + x, y1 * W + x);
          for (let y = y0; y <= y1; y++) q.push(y * W + x0, y * W + x1);
          for (let k = 0; k < q.length; k++) {
            const c = q[k];
            const cx = c % W;
            const cy = (c - cx) / W;
            if (cx < x0 || cx > x1 || cy < y0 || cy > y1 || outside.has(c) || core.has(c)) continue;
            outside.add(c);
            q.push(c - 1, c + 1, c - W, c + W);
          }
          for (let y = y0 + 1; y < y1; y++) for (let x = x0 + 1; x < x1; x++) if (!outside.has(y * W + x) && isIn(x, y)) core.add(y * W + x);
          // The inner wall goes round buildings too, never over them.
          {
            const built: number[] = [];
            for (const [k, what] of structures(sim)) if (what !== 'wall' && isIn(k % W, Math.floor(k / W))) built.push(k);
            for (let pass = 0; pass < 4; pass++) {
              let grew = false;
              for (const k of built) {
                if (core.has(k)) continue;
                const kx = k % W;
                const ky = (k - kx) / W;
                let near = false;
                for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) if (core.has((ky + dy) * W + kx + dx)) near = true;
                if (near) {
                  core.add(k);
                  grew = true;
                }
              }
              if (!grew) break;
            }
          }
          innerOf.set(v.id, core);
          const inCore = (x: number, y: number) => core.has(y * W + x);
          for (const c of core) {
            const cx = c % W;
            const cy = (c - cx) / W;
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                const x = cx + dx;
                const y = cy + dy;
                const k = y * W + x;
                // Only within the outer wall, and not where the outer wall already stands.
                if (core.has(k) || !isIn(x, y) || this.byTile.has(k) || !walkable(sim.world, x, y)) continue;
                const inN = inCore(x, y - 1);
                const inS = inCore(x, y + 1);
                const inW = inCore(x - 1, y);
                const inE = inCore(x + 1, y);
                const ns = inN || inS;
                const ew = inW || inE;
                const corner = ns === ew;
                const tower = corner && fort.towers;
                const max = tower ? hp * f.towerShare : hp;
                const old = before.get(k);
                const t: WallTile = {
                  x, y, corner, alongZ: ew && !ns, inX: inE ? 1 : inW ? -1 : 0, inY: inS ? 1 : inN ? -1 : 0, gate: false, tower, inner: true,
                  hp: old ? Math.min(old.hp, max) : max * f.footingShare,
                  maxHp: max,
                  rising: old ? old.rising || old.maxHp < max : true,
                  hitTick: old?.hitTick,
                  open: 0,
                  openPrev: 0,
                };
                fort.tiles.push(t);
                this.byTile.set(k, { fort, tile: t });
              }
            }
          }
        }
        // Gates where the towns' main streets leave the walls, biggest towns first,
        // and never two gates close together.
        const centres: [number, number, boolean][] = [];
        const byPos = new Map<number, WallTile>();
        for (const t of fort.tiles) byPos.set(t.y * W + t.x, t);
        for (const [v, innerLine] of [...towns].sort((p, q) => q.huts - p.huts || p.id - q.id).flatMap((v) => [[v, false], [v, true]] as [Village, boolean][])) {
          if (innerLine && !innerOf.has(v.id)) continue;
          const ring = this.works.get(v.id)!.ring;
          for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
            // Walk out along the street to the first wall of the line (inner or outer) being gated.
            let hit: WallTile | undefined;
            for (let d = 1; d <= ring + 3 && !hit; d++) {
              const t = byPos.get((v.y + dy * d) * W + (v.x + dx * d));
              if (t && !t.corner && !!t.inner === innerLine) hit = t;
            }
            if (!hit || centres.some(([cx, cy, il]) => il === innerLine && Math.abs(cx - hit!.x) + Math.abs(cy - hit!.y) < f.gateSpacing)) continue;
            centres.push([hit.x, hit.y, innerLine]);
            for (const off of [-1, 0, 1]) {
              const t = byPos.get((hit.y + (dx === 0 ? 0 : off)) * W + (hit.x + (dx === 0 ? off : 0)));
              if (!t || t.corner) continue;
              const old = before.get(t.y * W + t.x);
              t.gate = true;
              t.maxHp = hp * f.gateShare;
              t.hp = Math.min(t.hp, t.maxHp);
              t.open = old?.gate ? old.open : 0;
              t.openPrev = old?.gate ? old.openPrev : 0;
            }
          }
        }
        this.forts.set(fort.id, fort);
        for (const v of towns) this.byVillage.set(v.id, fort);
      }
    }
    // A new wall takes its tiles at once: fields and pens under it are given up.
    for (const v of sim.villages) {
      if (v.fieldAt.some((t) => this.byTile.has(t))) {
        v.fieldAt = v.fieldAt.filter((t) => !this.byTile.has(t));
        v.farms = v.fieldAt.length;
      }
      if (v.penAt >= 0 && this.byTile.has(v.penAt)) v.penAt = -1;
    }
    this.version++;
  }
}
