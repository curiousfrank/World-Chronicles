// Town layout: where a village's houses stand, laid out along streets.
//
// Pure layout logic, used by drawing and by town walls. The sim counts huts; the map shows one house for every few
// huts, on building lots in blocks of 2x2 with a street between blocks and a
// square in the middle for the flag. Lots go to the village nearest them, so
// neighbouring towns don't grow into each other, and never onto water or
// mountains. The nearest free lots fill first, so a town grows outward.

import { CONFIG } from '../config';
import type { Sim, Village } from './sim';
import { walkable } from './world';
import { townReach } from './land';
import { structures, structuresKey } from './claims';

/** Lots for each village, nearest first, as tile-space centres. */
const lots = new Map<number, [number, number][]>();
/** Street and square tiles of each village, with their distance from the square. */
const streets = new Map<number, [number, number, number][]>();
let signature = '';
let checkedTick = -1;
let checkedSim: Sim | null = null;

/** How many houses a village shows for its huts. */
export function housesShown(huts: number): number {
  return huts <= 0 ? 0 : Math.ceil(huts / CONFIG.town.hutsPerHouse);
}

/** Is this offset from the town centre a street (or the square)? */
export function isStreet(gx: number, gy: number): boolean {
  const p = CONFIG.town.blockLots + 1;
  return ((gx % p) + p) % p === 0 || ((gy % p) + p) % p === 0;
}

function rebuild(sim: Sim): void {
  lots.clear();
  streets.clear();
  const R = CONFIG.town.maxRadius;
  const vs = sim.villages;
  for (const v of vs) {
    // Each town grows its own way: faster along some directions than others
    // (an uneven outline, not a square), with the odd garden left between houses.
    const h = (v.id * 2654435761) >>> 0;
    const a1 = ((h & 255) / 255) * Math.PI * 2;
    const a2 = (((h >> 8) & 255) / 255) * Math.PI * 2;
    const a3 = (((h >> 16) & 255) / 255) * Math.PI * 2;
    const lump = (gx: number, gy: number) => {
      const t = Math.atan2(gy, gx);
      return 1 + 0.32 * Math.sin(2 * t + a1) + 0.2 * Math.sin(3 * t + a2) + 0.12 * Math.sin(5 * t + a3);
    };
    const list: [number, number, number][] = [];
    const roads: [number, number, number][] = [];
    for (let gy = -R; gy <= R; gy++) {
      for (let gx = -R; gx <= R; gx++) {
        const street = isStreet(gx, gy);
        const tx = v.x + gx;
        const ty = v.y + gy;
        // Only land the townsfolk can walk to: never across water.
        if (!walkable(sim.world, tx, ty) || !townReach(sim.world, v.x, v.y, tx, ty)) continue;
        const d = Math.hypot(gx, gy);
        if (d > R) continue;
        // Belongs to the nearest village (ties to the lower id).
        let mine = true;
        for (const o of vs) {
          if (o === v) continue;
          const od = Math.hypot(o.x - tx, o.y - ty);
          if (od < d || (od === d && o.id < v.id)) {
            mine = false;
            break;
          }
        }
        if (mine && street) roads.push([tx, ty, d]);
        else if (mine) {
          // About one lot in eight stays a garden or yard.
          if (d > 1.5 && ((((gx * 73856093) ^ (gy * 19349663) ^ h) >>> 0) % 8) === 0) continue;
          const j = (((gx * 31 + gy * 17) ^ h) >>> 0) % 25;
          list.push([tx + 0.5 + ((j % 5) - 2) * 0.05, ty + 0.5 + (Math.floor(j / 5) - 2) * 0.05, d / lump(gx, gy) + ((gx * 7 + gy * 13) & 7) * 0.001]);
        }
      }
    }
    list.sort((a, b) => a[2] - b[2]);
    lots.set(v.id, list.map(([x, y]) => [x, y]));
    streets.set(v.id, roads);
  }
}

function fresh(sim: Sim): void {
  if (checkedSim === sim && checkedTick === sim.tick) return;
  if (checkedSim !== sim) signature = '';
  checkedSim = sim;
  checkedTick = sim.tick;
  let sig = '';
  for (const v of sim.villages) sig += `${v.id},${v.x},${v.y};`;
  if (sig !== signature) {
    signature = sig;
    rebuild(sim);
  }
}

/** Lots taken by a village's other buildings (bakeries, chapels, barracks...), by lot position. */
let reservedAll = new WeakMap<Sim, Map<number, Set<string>>>();
const reservedOf = (sim: Sim) => {
  let m = reservedAll.get(sim);
  if (!m) reservedAll.set(sim, (m = new Map()));
  return m;
};
const freeCache = new Map<number, { key: string; lots: [number, number][] }>();
let freeSim: Sim | null = null;

/** Lots a house has ever stood on, per village: these stay buildable even near a foreign border. */
let builtAll = new WeakMap<Sim, Map<number, Set<string>>>();
const builtOf = (sim: Sim) => {
  let m = builtAll.get(sim);
  if (!m) builtAll.set(sim, (m = new Map()));
  return m;
};

const lotKey = (p: [number, number]) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`;

/** All the lots of a village free for houses, nearest the square first. */
export function townLots(sim: Sim, v: Village): [number, number][] {
  fresh(sim);
  const all = lots.get(v.id) ?? [];
  if (freeSim !== sim) {
    freeSim = sim;
    freeCache.clear();
  }
  const taken = reservedOf(sim).get(v.id);
  // Lots under a wall, a building or a pit are no use for houses either.
  const built = builtOf(sim).get(v.id);
  const key = `${signature.length}|${all.length}|${taken?.size ?? 0}|${structuresKey(sim)}|${sim.claimVersion}|${built?.size ?? 0}`;
  const c = freeCache.get(v.id);
  if (c && c.key === key) return c.lots;
  const st = structures(sim);
  const W = sim.world.width;
  // No new house goes up near another nation's border (where one already stood, it may be rebuilt).
  const free = all.filter((p) => {
    const i = Math.floor(p[1]) * W + Math.floor(p[0]);
    return !taken?.has(lotKey(p)) && !st.has(i) && (!sim.nearForeign(v.civId, i) || !!built?.has(lotKey(p)));
  });
  freeCache.set(v.id, { key, lots: free });
  return free;
}

/**
 * Set a lot aside for a building: the free lot `skip` places past the last house
 * (so it stands at the edge of town and houses grow round it). Returns where.
 */
export function reserveLot(sim: Sim, v: Village, skip: number): [number, number] | null {
  const free = townLots(sim, v);
  if (free.length === 0) return null;
  const p = free[Math.min(free.length - 1, housesDrawn(sim, v) + skip)];
  const reserved = reservedOf(sim);
  let taken = reserved.get(v.id);
  if (!taken) reserved.set(v.id, (taken = new Set()));
  taken.add(lotKey(p));
  freeCache.delete(v.id);
  return p;
}

/** Set aside this very lot (a building already standing there). */
export function reserveExact(sim: Sim, v: Village, p: [number, number]): void {
  const reserved = reservedOf(sim);
  let taken = reserved.get(v.id);
  if (!taken) reserved.set(v.id, (taken = new Set()));
  taken.add(lotKey(p));
  freeCache.delete(v.id);
}

/** Give back a building's lot (the building is gone). */
export function releaseLot(sim: Sim, v: Village, p: [number, number]): void {
  reservedOf(sim).get(v.id)?.delete(lotKey(p));
  freeCache.delete(v.id);
}

/** Where house i of a village stands (falls back to the square if the town is full). */
export function houseSpot(sim: Sim, v: Village, i: number): [number, number] {
  const l = townLots(sim, v);
  if (l.length === 0) return [v.x + 0.5, v.y + 0.5];
  return l[Math.min(i, l.length - 1)];
}

/** How many houses actually fit (towns hemmed in by sea or neighbours stop growing outward). */
export function housesDrawn(sim: Sim, v: Village): number {
  return Math.min(housesShown(v.huts), townLots(sim, v).length);
}

const houseTileCache = new WeakMap<Village, { lots: [number, number][]; n: number; tiles: Set<number> }>();

/** The tiles the village's houses stand on now. */
export function houseTiles(sim: Sim, v: Village): Set<number> {
  const lots = townLots(sim, v);
  const n = housesDrawn(sim, v);
  const c = houseTileCache.get(v);
  if (c && c.lots === lots && c.n === n) return c.tiles;
  const W = sim.world.width;
  const tiles = new Set<number>();
  let built = builtOf(sim).get(v.id);
  if (!built) builtOf(sim).set(v.id, (built = new Set()));
  for (let i = 0; i < n; i++) {
    tiles.add(Math.floor(lots[i][1]) * W + Math.floor(lots[i][0]));
    built.add(lotKey(lots[i]));
  }
  houseTileCache.set(v, { lots, n, tiles });
  return tiles;
}

/** How far the town reaches from its square, in tiles. */
export function townSpread(sim: Sim, v: Village): number {
  const n = housesDrawn(sim, v);
  if (n === 0) return 1.2;
  const [x, y] = houseSpot(sim, v, n - 1);
  return Math.max(1.2, Math.hypot(x - (v.x + 0.5), y - (v.y + 0.5)) + 0.6);
}

/** Street tiles (tile coordinates) within a distance of the square. */
export function townStreets(sim: Sim, v: Village, within: number): [number, number][] {
  fresh(sim);
  const out: [number, number][] = [];
  for (const [x, y, d] of streets.get(v.id) ?? []) if (d <= within) out.push([x, y]);
  return out;
}

/** Forget everything (a new world). */
export function resetTowns(): void {
  reservedAll = new WeakMap();
  builtAll = new WeakMap();
  freeCache.clear();
  lots.clear();
  streets.clear();
  signature = '';
  checkedSim = null;
}

/** People in the average household: two grown-ups and their children. */
export function householdSize(): number {
  const h = CONFIG.huts;
  return h.adultsPerHouse + Math.min(h.childrenPerHouseMax, h.childrenPerHouse);
}
