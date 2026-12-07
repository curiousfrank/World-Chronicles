// Work sites: where a village's woodcutters, quarry workers and miners work,
// and the store in town where they bring what they gather.
//
// Pure layout logic, shared by drawing (and later by traders and roads).
// Work sites sit outside the town: the woodcutters' camp at a forest tile past
// the edge of the houses, quarries and mines on their deposits.

import type { Sim, Village } from './sim';
import type { Good } from './resources';
import { Tile } from './tiles';
import { walkable } from './world';
import { townSpread } from './town';

export interface WorkSite {
  kind: Good | 'hunt';
  /** Tile centre. */
  x: number;
  y: number;
  /** 0 for the woodcutters' camp, minus the herd id for a hunt. */
  depositId: number;
  workers: number;
}

const campCache = new Map<number, { key: string; tile: number }>();

/** The forest tile a village's woodcutters work from: the nearest one past the edge of town. */
function campTile(sim: Sim, v: Village): number {
  const spread = townSpread(sim, v);
  const key = `${sim.claimVersion}|${Math.round(spread)}`;
  const c = campCache.get(v.id);
  if (c && c.key === key) return c.tile;
  const W = sim.world.width;
  let best = -1;
  let bestD = Infinity;
  let near = -1;
  let nearD = Infinity;
  for (const i of sim.claims.get(v.id) ?? []) {
    if (sim.world.tiles[i] !== Tile.Forest) continue;
    const d = Math.hypot((i % W) - v.x, Math.floor(i / W) - v.y);
    if (d >= spread + 1.5 && d < bestD) {
      bestD = d;
      best = i;
    }
    if (d < nearD) {
      nearD = d;
      near = i;
    }
  }
  const tile = best >= 0 ? best : near;
  campCache.set(v.id, { key, tile });
  return tile;
}

/** Where a village's gatherers are working this month. */
export function workSites(sim: Sim, v: Village): WorkSite[] {
  const crew = sim.resources.crew(v);
  const out: WorkSite[] = [];
  const W = sim.world.width;
  if (crew.wood > 0) {
    const t = campTile(sim, v);
    if (t >= 0) out.push({ kind: 'wood', x: (t % W) + 0.5, y: Math.floor(t / W) + 0.5, depositId: 0, workers: crew.wood });
  }
  // Hunters go after the nearest herd in reach.
  const hunt = sim.animals.hunt(v);
  if (hunt.hunters > 0) {
    let best = null;
    let bestD = Infinity;
    for (const id of hunt.herds) {
      const h = sim.animals.herds.find((q) => q.id === id);
      if (!h) continue;
      const d = Math.hypot(h.x - v.x, h.y - v.y);
      if (d < bestD) {
        bestD = d;
        best = h;
      }
    }
    if (best) out.push({ kind: 'hunt', x: best.x, y: best.y, depositId: -best.id, workers: hunt.hunters });
  }
  for (const [id, n] of crew.sites) {
    const d = sim.resources.deposit(id);
    if (d) out.push({ kind: d.kind, x: d.x + 0.5, y: d.y + 0.5, depositId: id, workers: n });
  }
  return out;
}

/** The village store: a yard just off the square, where carriers drop their loads. */
export function storeSpot(sim: Sim, v: Village): [number, number] {
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (walkable(sim.world, v.x + dx, v.y + dy)) return [v.x + dx + 0.5, v.y + dy + 0.5];
  }
  return [v.x + 0.5, v.y + 0.5];
}

export function resetSites(): void {
  campCache.clear();
}
