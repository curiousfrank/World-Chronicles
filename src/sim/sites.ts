// Work sites: where a village's woodcutters, quarry workers and miners work,
// and the store in town where they bring what they gather.
//
// Pure layout logic, shared by drawing (and later by traders and roads).
// Work sites sit outside the town: the woodcutters' camp at a forest tile past
// the edge of the houses, quarries and mines on their deposits.

import { CONFIG } from '../config';
import type { Sim, Village } from './sim';
import type { Ore } from './resources';
import { Tile } from './tiles';
import { walkable } from './world';
import { townSpread } from './town';

export interface WorkSite {
  kind: 'wood' | Ore | 'hunt';
  /** Tile centre. */
  x: number;
  y: number;
  /** 0 for the woodcutters' camp, minus the herd id for a hunt. */
  depositId: number;
  workers: number;
}

const campCache = new Map<number, { key: string; tile: number }>();
/** The caches belong to one world: a new Sim clears them. */
let cacheSim: Sim | null = null;
function own(sim: Sim): void {
  if (cacheSim === sim) return;
  cacheSim = sim;
  resetSites();
}

/** The forest tile a village's woodcutters work from: the nearest one past the edge of town. */
function campTile(sim: Sim, v: Village): number {
  own(sim);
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

/** Nearest grass tile (or, failing that, dry open ground) a little way out of town; -1 if none. */
function nearGrass(sim: Sim, v: Village, beyond: number, skip: Set<number>, orDesert = false): number {
  const W = sim.world.width;
  let best = -1;
  let bestD = Infinity;
  for (const i of sim.claims.get(v.id) ?? []) {
    const t = sim.world.tiles[i];
    if (skip.has(i) || !(t === Tile.Grassland || (orDesert && t === Tile.Desert))) continue;
    const d = Math.hypot((i % W) - v.x, Math.floor(i / W) - v.y);
    if (d < beyond) continue;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

const fieldCache = new Map<number, { key: string; tiles: number[] }>();

/**
 * Farm field tiles: one for each field the village has made, on fertile grassland
 * just past its houses (never sand, forest or rock). Fewer when it runs out of good land.
 */
export function fieldTiles(sim: Sim, v: Village, want: number = v.farms): number[] {
  own(sim);
  const spread = townSpread(sim, v);
  const n = Math.min(CONFIG.farms.maxFields, Math.max(0, Math.floor(want)));
  const key = `${sim.claimVersion}|${Math.round(spread)}|${n}`;
  const c = fieldCache.get(v.id);
  if (c && c.key === key) return c.tiles;
  // Grassland past the houses, on the village's own land or open land nobody holds,
  // and nearer this village than any other: the nearest first.
  const W = sim.world.width;
  const H = sim.world.height;
  const p = pastureTile(sim, v);
  const R = Math.ceil(spread) + CONFIG.farms.reachTiles;
  const found: [number, number][] = [];
  for (let y = Math.max(0, v.y - R); y <= Math.min(H - 1, v.y + R); y++) {
    for (let x = Math.max(0, v.x - R); x <= Math.min(W - 1, v.x + R); x++) {
      const i = y * W + x;
      if (i === p || sim.world.tiles[i] !== Tile.Grassland) continue;
      const own = sim.owner[i];
      if (own !== 0 && own !== v.id) continue;
      const d = Math.hypot(x - v.x, y - v.y);
      if (d < spread + 0.8 || d > R) continue;
      let mine = true;
      for (const o of sim.villages) {
        if (o !== v && Math.hypot(o.x - x, o.y - y) < d) {
          mine = false;
          break;
        }
      }
      if (mine) found.push([i, d + (own === v.id ? 0 : 0.5)]);
    }
  }
  found.sort((a, b) => a[1] - b[1]);
  const tiles = found.slice(0, n).map(([i]) => i);
  fieldCache.set(v.id, { key, tiles });
  return tiles;
}

const pastureCache = new Map<number, { key: string; tile: number }>();

function pastureTile(sim: Sim, v: Village): number {
  own(sim);
  const spread = townSpread(sim, v);
  const key = `${sim.claimVersion}|${spread.toFixed(1)}|${sim.villages.length}`;
  const c = pastureCache.get(v.id);
  if (c && c.key === key) return c.tile;
  const tile = findPasture(sim, v, spread);
  pastureCache.set(v.id, { key, tile });
  return tile;
}

function findPasture(sim: Sim, v: Village, spread: number): number {
  // A little way past the houses; closer in, or on dry ground, if the land runs out.
  for (const beyond of [Math.max(spread + 2.5, 4), spread + 1.2]) {
    const g = nearGrass(sim, v, beyond, new Set());
    if (g >= 0) return g;
    const d = nearGrass(sim, v, beyond, new Set(), true);
    if (d >= 0) return d;
  }
  // The village's own land is all houses: open grass just past it, nearer this village than any other.
  const W = sim.world.width;
  const H = sim.world.height;
  const R = Math.ceil(spread) + 5;
  let best = -1;
  let bestD = Infinity;
  for (let y = Math.max(0, v.y - R); y <= Math.min(H - 1, v.y + R); y++) {
    for (let x = Math.max(0, v.x - R); x <= Math.min(W - 1, v.x + R); x++) {
      const i = y * W + x;
      if (sim.world.tiles[i] !== Tile.Grassland || (sim.owner[i] !== 0 && sim.owner[i] !== v.id)) continue;
      const d = Math.hypot(x - v.x, y - v.y);
      if (d < spread + 1.2 || d >= bestD) continue;
      if (sim.villages.some((o) => o !== v && Math.hypot(o.x - x, o.y - y) < d)) continue;
      best = i;
      bestD = d;
    }
  }
  return best;
}

/** Where a village pens its tamed herd. */
export function pastureSpot(sim: Sim, v: Village): [number, number] | null {
  const W = sim.world.width;
  const i = pastureTile(sim, v);
  return i >= 0 ? [(i % W) + 0.5, Math.floor(i / W) + 0.5] : null;
}

/**
 * Where a village builds its shipyard: the nearest shore tile (land beside the
 * water) within reach, and which way the water lies from it. Null if inland.
 */
export function shipyardSpot(sim: Sim, v: Village): { x: number; y: number; dx: number; dy: number } | null {
  const W = sim.world.width;
  const H = sim.world.height;
  const R = 5;
  let best: { x: number; y: number; dx: number; dy: number } | null = null;
  let bd = Infinity;
  for (let oy = -R; oy <= R; oy++) {
    for (let ox = -R; ox <= R; ox++) {
      const x = v.x + ox;
      const y = v.y + oy;
      if (!walkable(sim.world, x, y)) continue;
      const d = Math.hypot(ox, oy);
      if (d > R || d < 1.5 || d >= bd) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || sim.world.tiles[ny * W + nx] !== Tile.Water) continue;
        best = { x, y, dx, dy };
        bd = d;
        break;
      }
    }
  }
  return best;
}

export function resetSites(): void {
  fieldCache.clear();
  campCache.clear();
  pastureCache.clear();
}

/** Spots by the square for the granary, the market and the storehouse: the street tiles next to it that the store yard doesn't use. */
export function civicSpots(sim: Sim, v: Village): [number, number][] {
  const [sx, sy] = storeSpot(sim, v);
  const out: [number, number][] = [];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]) {
    const x = v.x + dx + 0.5;
    const y = v.y + dy + 0.5;
    if (x === sx && y === sy) continue;
    if (!walkable(sim.world, v.x + dx, v.y + dy)) continue;
    out.push([x, y]);
    if (out.length === 3) break;
  }
  return out;
}
