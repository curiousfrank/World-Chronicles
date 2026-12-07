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
import { houseTiles, townSpread } from './town';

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

const fieldCache = new Map<number, { key: string; tile: number }>();

/** The village's farm field tiles: fixed once made (the sim adds and removes them, see makeFields). */
export function fieldTiles(_sim: Sim, v: Village): number[] {
  return v.fieldAt;
}

/** Is this field tile still fit to farm: fertile, still the village's or nobody's, and clear of the houses? */
export function fieldStillGood(sim: Sim, v: Village, i: number): boolean {
  if (i === v.penAt || sim.world.tiles[i] !== Tile.Grassland) return false;
  const own = sim.owner[i];
  if (own !== 0 && own !== v.id) return false;
  // Only houses actually built over it force it out.
  return !houseTiles(sim, v).has(i);
}

/** How far out new fields and pens start: past the furthest the houses have reached, with room to grow. */
function farmEdge(sim: Sim, v: Village): number {
  return Math.max(v.reach ?? 0, townSpread(sim, v)) + CONFIG.farms.growRoom;
}

/**
 * Where the next field would go: fertile grassland just past the houses (never sand, forest or rock),
 * on the village's own land or open land nobody holds, nearer this village than any other. -1 if none.
 */
export function newFieldTile(sim: Sim, v: Village): number {
  own(sim);
  const spread = farmEdge(sim, v) - 0.8;
  const key = `${sim.claimVersion}|${Math.round(spread * 4)}|${v.fieldAt.length}|${v.penAt}|${sim.villages.length}`;
  const c = fieldCache.get(v.id);
  if (c && c.key === key) return c.tile;
  const W = sim.world.width;
  const H = sim.world.height;
  const taken = new Set(v.fieldAt);
  const p = v.penAt >= 0 ? v.penAt : pastureTile(sim, v);
  const R = Math.ceil(spread) + CONFIG.farms.reachTiles;
  let best = -1;
  let bestD = Infinity;
  for (let y = Math.max(0, v.y - R); y <= Math.min(H - 1, v.y + R); y++) {
    for (let x = Math.max(0, v.x - R); x <= Math.min(W - 1, v.x + R); x++) {
      const i = y * W + x;
      if (i === p || taken.has(i) || sim.world.tiles[i] !== Tile.Grassland) continue;
      const own = sim.owner[i];
      if (own !== 0 && own !== v.id) continue;
      const d = Math.hypot(x - v.x, y - v.y);
      if (d < spread + 0.8 || d > R) continue;
      const score = d + (own === v.id ? 0 : 0.5);
      if (score >= bestD) continue;
      if (sim.villages.some((o) => o !== v && Math.hypot(o.x - x, o.y - y) < d)) continue;
      best = i;
      bestD = score;
    }
  }
  fieldCache.set(v.id, { key, tile: best });
  return best;
}

const pastureCache = new Map<number, { key: string; tile: number }>();

/** The pen's tile: where it was fenced, or (before it has one) where it would go. */
function pastureTile(sim: Sim, v: Village): number {
  if (v.penAt >= 0) return v.penAt;
  return newPenTile(sim, v);
}

/** Is the pen's tile still open ground of the village's, clear of the houses and the fields? */
export function penStillGood(sim: Sim, v: Village, i: number): boolean {
  const t = sim.world.tiles[i];
  if (!(t === Tile.Grassland || t === Tile.Desert) || v.fieldAt.includes(i)) return false;
  const own = sim.owner[i];
  if (own !== 0 && own !== v.id) return false;
  return !houseTiles(sim, v).has(i);
}

/** Where a new pen would be fenced, away from the fields. */
export function newPenTile(sim: Sim, v: Village): number {
  own(sim);
  const spread = farmEdge(sim, v) - 1.2;
  const key = `${sim.claimVersion}|${spread.toFixed(1)}|${sim.villages.length}|${v.fieldAt.length}`;
  const c = pastureCache.get(v.id);
  if (c && c.key === key) return c.tile;
  const tile = findPasture(sim, v, spread, new Set(v.fieldAt));
  pastureCache.set(v.id, { key, tile });
  return tile;
}

function findPasture(sim: Sim, v: Village, spread: number, skip: Set<number>): number {
  // A little way past the houses; closer in, or on dry ground, if the land runs out.
  for (const beyond of [Math.max(spread + 2.5, 4), spread + 1.2]) {
    const g = nearGrass(sim, v, beyond, skip);
    if (g >= 0) return g;
    const d = nearGrass(sim, v, beyond, skip, true);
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
      if (skip.has(i) || sim.world.tiles[i] !== Tile.Grassland || (sim.owner[i] !== 0 && sim.owner[i] !== v.id)) continue;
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
