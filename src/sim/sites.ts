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
import { sameLand } from './land';
import { houseTiles, townSpread } from './town';
import { claimedWith, structures, structuresKey, type Claim } from './claims';

/** Work-site ids of a village's second, third... woodcutters' camps (the first is 0). */
export const CAMP_ID_BASE = -1000000;

/** Every tile something already stands on: houses, buildings, walls, pits, fields, pens, camps, squares and store yards. */
export function claimed(sim: Sim): Map<number, Claim> {
  return claimedWith(sim, { houses: (v) => houseTiles(sim, v), camps: (v) => campTiles(sim, v), yard: (v) => storeSpot(sim, v) });
}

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

/**
 * Where a new woodcutters' camp goes: in the woods the town can reach, with
 * plenty of forest round it, not too far out, and apart from its other camps.
 * -1 if there is nowhere.
 */
export function newCampSpot(sim: Sim, v: Village, taken: number[]): number {
  const W = sim.world.width;
  const st = structures(sim);
  const houses = houseTiles(sim, v);
  const spread = townSpread(sim, v);
  const woods = sim.resources.forestTilesOf(v);
  const isWood = new Set(woods);
  const R = CONFIG.resources.campWoodRadius;
  let best = -1;
  let bestScore = -Infinity;
  for (const i of woods) {
    if (st.has(i) || houses.has(i) || sim.nearForeign(v.civId, i)) continue;
    const x = i % W;
    const y = Math.floor(i / W);
    const d = Math.hypot(x - v.x, y - v.y);
    if (d < spread + 1.5) continue;
    if (taken.some((o) => Math.hypot((o % W) - x, Math.floor(o / W) - y) < CONFIG.resources.campSpacing)) continue;
    let round = 0;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (isWood.has((y + dy) * W + x + dx)) round++;
    const score = round - d * 0.4;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

/** Is there still forest round a camp for its woodcutters to fell? */
export function campHasWoods(sim: Sim, v: Village, tile: number): boolean {
  const W = sim.world.width;
  const R = CONFIG.resources.campWoodRadius;
  const x = tile % W;
  const y = Math.floor(tile / W);
  return sim.resources.forestTilesOf(v).some((i) => Math.abs((i % W) - x) <= R && Math.abs(Math.floor(i / W) - y) <= R);
}

/** The town's woodcutters' camps: they stay where they were built until the woods round them are gone. */
export function campTiles(sim: Sim, v: Village): number[] {
  own(sim);
  return sim.buildings.peek(v)?.campAt ?? [];
}

/** Where the woodcutters work from: their camps, or (with none) the nearest woods they can reach. */
function campTile(sim: Sim, v: Village): number {
  const camps = campTiles(sim, v);
  if (camps.length > 0) return camps[0];
  const c = campCache.get(v.id);
  const key = `${sim.claimVersion}|${sim.world.version ?? 0}`;
  if (c && c.key === key) return c.tile;
  const W = sim.world.width;
  let best = -1;
  let bestD = Infinity;
  for (const i of sim.resources.forestTilesOf(v)) {
    const d = Math.hypot((i % W) - v.x, Math.floor(i / W) - v.y);
    if (d >= 1.5 && d < bestD) {
      bestD = d;
      best = i;
    }
  }
  campCache.set(v.id, { key, tile: best });
  return best;
}

/** Where a village's gatherers are working this month. */
export function workSites(sim: Sim, v: Village): WorkSite[] {
  const crew = sim.resources.crew(v);
  const out: WorkSite[] = [];
  const W = sim.world.width;
  if (crew.wood > 0) {
    // The woodcutters share out among the village's camps (or work by hand in the nearest woods).
    const own = campTiles(sim, v);
    const first = campTile(sim, v);
    const camps = own.length > 0 ? own : first >= 0 ? [first] : [];
    camps.forEach((t, k) => {
      const n = Math.floor(crew.wood / camps.length) + (k < crew.wood % camps.length ? 1 : 0);
      if (n > 0) out.push({ kind: 'wood', x: (t % W) + 0.5, y: Math.floor(t / W) + 0.5, depositId: k === 0 ? 0 : CAMP_ID_BASE - k, workers: n });
    });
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
  const taken = claimed(sim);
  let best = -1;
  let bestD = Infinity;
  for (const i of sim.claims.get(v.id) ?? []) {
    const t = sim.world.tiles[i];
    if (skip.has(i) || (taken.has(i) && i !== v.penAt) || !(t === Tile.Grassland || (orDesert && t === Tile.Desert)) || sim.nearForeign(v.civId, i)) continue;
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
  const W = sim.world.width;
  if (i === v.penAt || sim.world.tiles[i] !== Tile.Grassland || structures(sim).has(i) || !sameLand(sim.world, v.x, v.y, i % W, Math.floor(i / W))) return false;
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
  const key = `${sim.claimVersion}|${Math.round(spread * 4)}|${v.fieldAt.length}|${v.penAt}|${sim.villages.length}|${structuresKey(sim)}|${housesKey(sim, v)}`;
  const c = fieldCache.get(v.id);
  if (c && c.key === key) return c.tile;
  const W = sim.world.width;
  const H = sim.world.height;
  const taken = new Set(v.fieldAt);
  const others = claimed(sim);
  const p = v.penAt >= 0 ? v.penAt : pastureTile(sim, v);
  const R = Math.ceil(spread) + CONFIG.farms.reachTiles;
  let best = -1;
  let bestD = Infinity;
  for (let y = Math.max(0, v.y - R); y <= Math.min(H - 1, v.y + R); y++) {
    for (let x = Math.max(0, v.x - R); x <= Math.min(W - 1, v.x + R); x++) {
      const i = y * W + x;
      if (i === p || taken.has(i) || others.has(i) || sim.world.tiles[i] !== Tile.Grassland || !sameLand(sim.world, v.x, v.y, x, y) || sim.nearForeign(v.civId, i)) continue;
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
  const W = sim.world.width;
  if (!(t === Tile.Grassland || t === Tile.Desert) || v.fieldAt.includes(i) || structures(sim).has(i) || !sameLand(sim.world, v.x, v.y, i % W, Math.floor(i / W))) return false;
  const own = sim.owner[i];
  if (own !== 0 && own !== v.id) return false;
  return !houseTiles(sim, v).has(i);
}

/** Where a new pen would be fenced, away from the fields. */
export function newPenTile(sim: Sim, v: Village): number {
  own(sim);
  const spread = farmEdge(sim, v) - 1.2;
  const key = `${sim.claimVersion}|${spread.toFixed(1)}|${sim.villages.length}|${v.fieldAt.length}|${structuresKey(sim)}|${housesKey(sim, v)}`;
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
  const taken = claimed(sim);
  let best = -1;
  let bestD = Infinity;
  for (let y = Math.max(0, v.y - R); y <= Math.min(H - 1, v.y + R); y++) {
    for (let x = Math.max(0, v.x - R); x <= Math.min(W - 1, v.x + R); x++) {
      const i = y * W + x;
      if (skip.has(i) || (taken.has(i) && i !== v.penAt) || sim.world.tiles[i] !== Tile.Grassland || (sim.owner[i] !== 0 && sim.owner[i] !== v.id) || !sameLand(sim.world, v.x, v.y, x, y) || sim.nearForeign(v.civId, i)) continue;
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

/** Which way the water lies from a shore tile, if it is one. */
function waterSide(sim: Sim, x: number, y: number): [number, number] | null {
  const W = sim.world.width;
  const H = sim.world.height;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < W && ny < H && sim.world.tiles[ny * W + nx] === Tile.Water) return [dx, dy];
  }
  return null;
}

/**
 * Where a village has its shipyard, or would build one: the nearest free shore tile
 * (land beside the water) within reach, and which way the water lies from it. Null if inland.
 */
export function shipyardSpot(sim: Sim, v: Village): { x: number; y: number; dx: number; dy: number } | null {
  const at = sim.buildings.peek(v)?.spots.get('shipyard');
  if (at) {
    const x = Math.floor(at[0]);
    const y = Math.floor(at[1]);
    const s = waterSide(sim, x, y);
    if (s) return { x, y, dx: s[0], dy: s[1] };
  }
  const taken = claimed(sim);
  const W = sim.world.width;
  // The nearest stretch of the town's own shore (or open shore just past it).
  const R = Math.max(5, Math.min(v.claimRadius + 2, 20));
  let best: { x: number; y: number; dx: number; dy: number } | null = null;
  let bd = Infinity;
  for (let oy = -R; oy <= R; oy++) {
    for (let ox = -R; ox <= R; ox++) {
      const x = v.x + ox;
      const y = v.y + oy;
      const d = Math.hypot(ox, oy);
      if (d > R || d < 1.5 || d >= bd) continue;
      if (x < 0 || y < 0 || x >= W || y >= sim.world.height) continue;
      const own = sim.owner[y * W + x];
      if ((own !== 0 && own !== v.id) || !walkable(sim.world, x, y) || taken.has(y * W + x) || !sameLand(sim.world, v.x, v.y, x, y) || sim.nearForeign(v.civId, y * W + x)) continue;
      const s = waterSide(sim, x, y);
      if (!s) continue;
      best = { x, y, dx: s[0], dy: s[1] };
      bd = d;
    }
  }
  return best;
}

/** The nearest free tile to (x, y) that passes `ok`, searching out to `R` tiles; null if none. */
function freeNear(sim: Sim, x: number, y: number, R: number, ok: (tx: number, ty: number) => boolean): [number, number] | null {
  const W = sim.world.width;
  const H = sim.world.height;
  const taken = claimed(sim);
  let best: [number, number] | null = null;
  let bd = Infinity;
  for (let ty = Math.max(0, Math.floor(y) - R); ty <= Math.min(H - 1, Math.floor(y) + R); ty++) {
    for (let tx = Math.max(0, Math.floor(x) - R); tx <= Math.min(W - 1, Math.floor(x) + R); tx++) {
      if (taken.has(ty * W + tx) || !walkable(sim.world, tx, ty) || !ok(tx, ty)) continue;
      const d = Math.hypot(tx + 0.5 - x, ty + 0.5 - y);
      if (d < bd) {
        bd = d;
        best = [tx + 0.5, ty + 0.5];
      }
    }
  }
  return best;
}

/** The village's own land, or open land nobody holds, nearer this village than any other. */
function mineToUse(sim: Sim, v: Village, tx: number, ty: number): boolean {
  const own = sim.owner[ty * sim.world.width + tx];
  if ((own !== 0 && own !== v.id) || !sameLand(sim.world, v.x, v.y, tx, ty) || sim.nearForeign(v.civId, ty * sim.world.width + tx)) return false;
  const d = Math.hypot(tx - v.x, ty - v.y);
  return !sim.villages.some((o) => o !== v && Math.hypot(o.x - tx, o.y - ty) < d);
}

/**
 * A tile of its own for one of the older buildings, beside what it serves: the windmill
 * by the fields, the hunting lodge by the woodcutters' camp at the forest edge, the
 * fishery along the shore by the shipyard. Null when it has nothing to stand by yet
 * (then it takes a lot at the edge of town).
 */
export function ownSpot(sim: Sim, v: Village, id: 'windmill' | 'lodge' | 'fishery'): [number, number] | null {
  const W = sim.world.width;
  const edge = townSpread(sim, v) + 0.8;
  const out = (tx: number, ty: number) => Math.hypot(tx - v.x, ty - v.y) >= edge && mineToUse(sim, v, tx, ty);
  if (id === 'windmill') {
    if (v.fieldAt.length === 0) return null;
    const t = v.fieldAt[0];
    return freeNear(sim, (t % W) + 0.5, Math.floor(t / W) + 0.5, 3, (tx, ty) => out(tx, ty) && sim.world.tiles[ty * W + tx] !== Tile.Forest);
  }
  if (id === 'lodge') {
    const c = campTile(sim, v);
    if (c < 0) return null;
    return freeNear(sim, (c % W) + 0.5, Math.floor(c / W) + 0.5, 3, out);
  }
  // The fishery: on the shore by the boats, beside the shipyard if there is one.
  const yard = shipyardSpot(sim, v);
  if (!yard) return null;
  return freeNear(sim, yard.x + 0.5, yard.y + 0.5, 4, (tx, ty) => !!waterSide(sim, tx, ty) && !(tx === yard.x && ty === yard.y) && mineToUse(sim, v, tx, ty));
}

const housesKey = (sim: Sim, v: Village) => houseTiles(sim, v).size;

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
