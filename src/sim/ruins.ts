// Ruins: what is left of a town once its people are gone. The houses, walls and workshops stand
// empty and fall in over the decades. Settlers can move back in and patch up as much of it as
// they have hands for; and outlaws who find an empty town near their camp may take it over and
// make it a lawless town of their own, which in time may grow into a nation.

import { CONFIG } from '../config';
import type { Sim, Village } from './sim';
import { BUILDINGS, type BuildingId } from './buildings';
import { houseSpot, householdSize, housesDrawn, reserveExact } from './town';
import { touchClaims } from './claims';

export interface Ruin {
  id: number;
  name: string;
  /** Who built it. */
  formerCiv: string;
  x: number;
  y: number;
  /** Huts it had (each house drawn holds a few). */
  huts: number;
  /** Where its houses stood, nearest the square first. */
  houses: [number, number][];
  /** Its walls: where each stretch stood, and whether it was a gate. */
  walls: { x: number; y: number; gate: boolean; tower: boolean }[];
  wallLevel: number;
  keepLevel: number;
  /** Workshops and halls, and where they stood. */
  buildings: { id: BuildingId; x: number; y: number }[];
  /** The fields, gone back to grass. */
  fields: number[];
  abandonedTick: number;
  /** 0 just left; 1 nothing left standing. */
  decay: number;
  /** Someone has moved back in: the town that holds it now (parts they have no use for stay ruined). */
  takenById?: number;
}

export class RuinSystem {
  ruins: Ruin[] = [];
  private nextId = 1;

  constructor(private sim: Sim) {}

  /** A town has emptied: leave what it built standing. Call before the village is removed. */
  leave(v: Village): void {
    const sim = this.sim;
    if (v.huts <= 0) return;
    const n = housesDrawn(sim, v);
    const houses: [number, number][] = [];
    for (let i = 0; i < n; i++) houses.push(houseSpot(sim, v, i));
    const fort = sim.forts.fortOf(v);
    const own = fort && fort.villageIds.length === 1;
    const works = sim.buildings.of(v);
    const buildings: Ruin['buildings'] = [];
    for (const [id, p] of works.spots) if (works.built.has(id)) buildings.push({ id, x: p[0], y: p[1] });
    this.ruins.push({
      id: this.nextId++,
      name: v.name,
      formerCiv: sim.civ(v.civId)?.name ?? v.name,
      x: v.x,
      y: v.y,
      huts: v.huts,
      houses,
      walls: own ? fort.tiles.filter((t) => t.hp > 0 && !t.rising).map((t) => ({ x: t.x, y: t.y, gate: t.gate, tower: t.tower })) : [],
      wallLevel: own ? fort.level : 0,
      keepLevel: v.keepLevel,
      buildings,
      fields: [...v.fieldAt],
      abandonedTick: sim.tick,
      decay: 0,
    });
  }

  /** Once a year the empty houses fall in a little more; those that have crumbled away are forgotten. */
  yearly(): void {
    const R = CONFIG.ruins;
    for (const r of this.ruins) {
      r.decay = Math.min(1, r.decay + 1 / R.crumbleYears);
      // A town that moved in and has grown over the whole of it: nothing left to call a ruin.
      const v = r.takenById !== undefined ? this.sim.village(r.takenById) : undefined;
      if (r.takenById !== undefined && (!v || housesDrawn(this.sim, v) >= this.standing(r))) r.decay = 1;
    }
    this.ruins = this.ruins.filter((r) => r.decay < 1);
  }

  /** Houses of a ruin still standing. */
  standing(r: Ruin): number {
    return Math.ceil(r.houses.length * (1 - r.decay));
  }

  /** An empty ruin at this tile, if any. */
  at(x: number, y: number): Ruin | undefined {
    return this.ruins.find((r) => r.takenById === undefined && r.x === x && r.y === y);
  }

  /** Empty ruins within reach of a point. */
  near(x: number, y: number, tiles: number): Ruin[] {
    return this.ruins.filter((r) => r.takenById === undefined && Math.hypot(r.x - x, r.y - y) <= tiles);
  }

  /**
   * Newcomers move into a ruin: they patch up as many houses as they need, and the workshops
   * and halls they have the people to run. The rest stays in ruins. Returns what they took over.
   */
  resettle(r: Ruin, v: Village): { houses: number; buildings: number } {
    const sim = this.sim;
    const R = CONFIG.ruins;
    r.takenById = v.id;
    const standingHuts = Math.floor(r.huts * (1 - r.decay));
    // Enough roofs for everyone, with a little room to grow.
    const need = Math.ceil((v.population * R.roomShare) / householdSize());
    v.huts = Math.max(v.huts, Math.min(standingHuts, need));
    v.keepLevel = Math.max(v.keepLevel, r.decay < 0.5 ? Math.min(r.keepLevel, 1) : 0);
    // Workshops only if there are hands to work them, and the people know the craft.
    let took = 0;
    const works = sim.buildings.of(v);
    for (const b of r.buildings) {
      const def = BUILDINGS.find((d) => d.id === b.id);
      if (!def || works.built.has(b.id)) continue;
      if ((def.minPeople ?? 0) * CONFIG.buildings.minPeopleFactor > v.population * R.staffShare) continue;
      if (!sim.tech.knows(v.civId, def.tech)) continue;
      works.built.add(b.id);
      works.levels.set(b.id, 1);
      works.spots.set(b.id, [b.x, b.y]);
      if (def.place !== 'own' && def.place !== 'square') reserveExact(sim, v, [b.x, b.y]);
      touchClaims();
      took++;
    }
    // Old fields are cleared again quickly.
    for (const t of r.fields) {
      if (v.fieldAt.length >= R.fieldsBack * Math.max(1, Math.ceil(v.population / 10))) break;
      if (!v.fieldAt.includes(t) && sim.owner[t] === v.id) v.fieldAt.push(t);
    }
    v.farms = v.fieldAt.length;
    return { houses: v.huts, buildings: took };
  }
}
