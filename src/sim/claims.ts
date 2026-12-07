// Who stands on which tile. Every asset owns its own tiles: houses, workshops
// and halls, the granary, market and storehouse, the windmill, lodge, fishery
// and shipyard, quarries and mines, walls, fields and pens. Nothing is put
// down on a tile something else already holds.
//
// Two layers:
//  - structures(sim): what is built and stays put (walls, buildings, pits).
//    Houses never take these tiles; fields and pens make way for them.
//  - claimed(sim): structures plus everything that can move or grow (houses,
//    fields, pens, the woodcutters' camp, the square and store yard). Anything
//    new looks for a tile that is in neither.

import type { Sim } from './sim';
import { CONFIG } from '../config';

/** Every tile a building covers: one for most, a block of them for an arena or a fairground. */
export function footprintTiles(sim: Sim, id: string, p: [number, number]): number[] {
  const W = sim.world.width;
  const f = CONFIG.buildings.footprint[id];
  const cx = Math.floor(p[0]);
  const cy = Math.floor(p[1]);
  if (!f) return [cy * W + cx];
  const out: number[] = [];
  const hx = (f[0] - 1) / 2;
  const hy = (f[1] - 1) / 2;
  for (let y = cy - hy; y <= cy + hy; y++) for (let x = cx - hx; x <= cx + hx; x++) if (x >= 0 && y >= 0 && x < W && y < sim.world.height) out.push(y * W + x);
  return out;
}

export type Claim = 'wall' | 'building' | 'pit' | 'house' | 'field' | 'pen' | 'camp' | 'square' | 'yard';

interface Cache {
  key: string;
  tick: number;
  structures: Map<number, Claim>;
  claimed: Map<number, Claim> | null;
}

const caches = new WeakMap<Sim, Cache>();
let version = 0;

/** Something was built, moved or pulled down this month: look again. */
export function touchClaims(): void {
  version++;
}

/** A building spot's tile. */
export function tileOf(sim: Sim, p: [number, number]): number {
  return Math.floor(p[1]) * sim.world.width + Math.floor(p[0]);
}

/** Changes whenever structures() would. */
export function structuresKey(sim: Sim): string {
  return `${version}|${sim.forts.version}|${sim.villages.length}`;
}

/** Built things that stay put: walls, every building on its spot, quarries and mines. */
export function structures(sim: Sim): Map<number, Claim> {
  const key = structuresKey(sim);
  const c = caches.get(sim);
  if (c && c.key === key) return c.structures;
  const m = new Map<number, Claim>();
  const W = sim.world.width;
  for (const v of sim.villages) {
    const w = sim.buildings.peek(v);
    if (!w) continue;
    for (const [id, p] of w.spots) {
      // Well, fountain and statue stand in the square itself, which is no lot.
      if (id === 'well' || id === 'fountain' || id === 'statue') continue;
      for (const t of footprintTiles(sim, id, p)) m.set(t, 'building');
    }
    for (const d of w.pits) {
      const dep = sim.resources.deposit(d);
      if (dep) m.set(dep.y * W + dep.x, 'pit');
    }
  }
  for (const k of sim.forts.wallTiles()) m.set(k, 'wall');
  caches.set(sim, { key, tick: sim.tick, structures: m, claimed: null });
  return m;
}

/**
 * Every tile something holds. `houses`, `fields`, `pens` and `camps` are
 * passed in by the caller (sites.ts and town.ts own those) to avoid import loops.
 */
export function claimedWith(
  sim: Sim,
  more: { houses: (v: import('./sim').Village) => Iterable<number>; camps: (v: import('./sim').Village) => number[]; yard: (v: import('./sim').Village) => [number, number] },
): Map<number, Claim> {
  structures(sim);
  const c = caches.get(sim)!;
  if (c.claimed && c.tick === sim.tick) return c.claimed;
  c.tick = sim.tick;
  const m = new Map(c.structures);
  const W = sim.world.width;
  for (const v of sim.villages) {
    for (const t of more.houses(v)) if (!m.has(t)) m.set(t, 'house');
    for (const t of v.fieldAt) if (!m.has(t)) m.set(t, 'field');
    if (v.penAt >= 0 && !m.has(v.penAt)) m.set(v.penAt, 'pen');
    m.set(v.y * W + v.x, 'square');
    const y = more.yard(v);
    m.set(tileOf(sim, y), 'yard');
    for (const camp of more.camps(v)) if (!m.has(camp)) m.set(camp, 'camp');
  }
  c.claimed = m;
  return m;
}

export function resetClaims(): void {
  version++;
}
