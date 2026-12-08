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
