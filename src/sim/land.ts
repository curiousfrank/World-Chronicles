// Which landmass each tile is on. People walk; they cannot cross water without
// boats, so a town's houses, fields, pens, workshops and claims all lie on the
// land its square stands on. Land across the water is reached by ship (settlers
// sailing from a town with a shipyard), never on foot.

import type { World } from './world';
import { walkable } from './world';

const cache = new WeakMap<World, { version: number; ids: Int32Array }>();

/** Landmass id of every tile: -1 for water and anything else no one can walk on. */
export function landIds(world: World): Int32Array {
  // Forest felled or replanted is still land: only a change of land and water calls for a new count.
  const v = world.landVersion ?? 0;
  const c = cache.get(world);
  if (c && c.version === v) return c.ids;
  const W = world.width;
  const H = world.height;
  const ids = new Int32Array(W * H).fill(-1);
  let next = 0;
  const q: number[] = [];
  for (let s = 0; s < W * H; s++) {
    if (ids[s] !== -1 || !walkable(world, s % W, Math.floor(s / W))) continue;
    ids[s] = next;
    q.length = 0;
    q.push(s);
    for (let k = 0; k < q.length; k++) {
      const i = q[k];
      const x = i % W;
      const y = (i - x) / W;
      if (x > 0 && ids[i - 1] === -1 && walkable(world, x - 1, y)) (ids[i - 1] = next), q.push(i - 1);
      if (x < W - 1 && ids[i + 1] === -1 && walkable(world, x + 1, y)) (ids[i + 1] = next), q.push(i + 1);
      if (y > 0 && ids[i - W] === -1 && walkable(world, x, y - 1)) (ids[i - W] = next), q.push(i - W);
      if (y < H - 1 && ids[i + W] === -1 && walkable(world, x, y + 1)) (ids[i + W] = next), q.push(i + W);
    }
    next++;
  }
  cache.set(world, { version: v, ids });
  return ids;
}

/** Can you walk from (ax, ay) to (bx, by) without crossing water? */
export function sameLand(world: World, ax: number, ay: number, bx: number, by: number): boolean {
  const ids = landIds(world);
  const a = ids[ay * world.width + ax];
  return a >= 0 && a === ids[by * world.width + bx];
}

/** How far out from a town's square the walking distances are counted. */
const FOOT_R = 26;
const footCache = new WeakMap<World, { version: number; byCentre: Map<number, Int16Array> }>();

/**
 * Walking distance (in steps, 8 ways) from a town's square to every tile within FOOT_R of it, -1 where it can't
 * be walked to at all from there. Cached per square.
 */
function footFrom(world: World, cx: number, cy: number): Int16Array {
  const v = world.landVersion ?? 0;
  let c = footCache.get(world);
  if (!c || c.version !== v) footCache.set(world, (c = { version: v, byCentre: new Map() }));
  const key = cy * world.width + cx;
  const had = c.byCentre.get(key);
  if (had) return had;
  const S = FOOT_R * 2 + 1;
  const d = new Int16Array(S * S).fill(-1);
  const q: number[] = [];
  const at = (x: number, y: number) => (y - cy + FOOT_R) * S + (x - cx + FOOT_R);
  if (walkable(world, cx, cy)) {
    d[at(cx, cy)] = 0;
    q.push(cx, cy);
  }
  for (let k = 0; k < q.length; k += 2) {
    const x = q[k];
    const y = q[k + 1];
    const dd = d[at(x, y)];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (Math.abs(nx - cx) > FOOT_R || Math.abs(ny - cy) > FOOT_R) continue;
      if (nx < 0 || ny < 0 || nx >= world.width || ny >= world.height) continue;
      const j = at(nx, ny);
      if (d[j] !== -1 || !walkable(world, nx, ny)) continue;
      // No cutting a corner past rock or water.
      if (dx && dy && (!walkable(world, x + dx, y) || !walkable(world, x, y + dy))) continue;
      d[j] = dd + 1;
      q.push(nx, ny);
    }
  }
  c.byCentre.set(key, d);
  return d;
}

/**
 * Is this tile part of the town round this square, on foot: on its own land, and reached by walking out from the
 * square without a long way round (over or round a mountain ridge, or along a lake shore)? Houses, fields, pens and
 * workshops only go where this holds, so a town never spills over a ridge, cut off from itself.
 */
export function townReach(world: World, cx: number, cy: number, x: number, y: number): boolean {
  if (!sameLand(world, cx, cy, x, y)) return false;
  const dx = Math.abs(x - cx);
  const dy = Math.abs(y - cy);
  if (dx > FOOT_R || dy > FOOT_R) return true; // (beyond the count: left to the other rules)
  const d = footFrom(world, cx, cy)[(y - cy + FOOT_R) * (FOOT_R * 2 + 1) + (x - cx + FOOT_R)];
  if (d < 0) return false;
  return d <= Math.max(dx, dy) * 1.4 + 3;
}
