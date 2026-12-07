// Finding the way on foot.
//
// Everyone who walks the world (royal progresses, traders, settlers, posses, outlaws and armies) walks
// it as people do: round water, mountains, standing walls and the houses and halls of every town, along
// roads where there are roads, and keeping to their own side of the way so that folk going opposite
// ways pass each other. Armies on the march also keep off the land of towns that are not in the fight,
// and well clear of their walls, so that nobody shoots at them as they go by. Pure logic: no drawing.

import { CONFIG } from '../config';
import type { Point, Sim } from './sim';
import { houseTiles } from './town';
import { walkable } from './world';

export interface NavOpts {
  /** The nation walking: an army keeps off other nations' towns. */
  civId?: number;
  /** An army on the march: keep off the land of towns not in the fight, and clear of their walls. */
  army?: boolean;
  /** The nation the army marches against (its towns are the point of the march). */
  foeCivId?: number;
}

/** Someone who follows a route: their spot, and the route they are on. */
export interface Walker {
  x: number;
  y: number;
  route?: Point[];
  /** The tile the route leads to, and the map it was made for. */
  routeTo?: number;
  routeVer?: number;
  /** The corners turned on the last step, so drawing can follow the way rather than cut across. */
  trail?: Point[];
}

/** A spot part way through the last step, following the corners turned (for drawing). */
export function alongTrail(prevX: number, prevY: number, w: Walker, f: number): [number, number] {
  const pts = [{ x: prevX, y: prevY }, ...(w.trail ?? []), { x: w.x, y: w.y }];
  let total = 0;
  for (let k = 1; k < pts.length; k++) total += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
  let left = total * Math.max(0, Math.min(1, f));
  for (let k = 1; k < pts.length; k++) {
    const seg = Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
    if (left <= seg) {
      const t = seg > 0 ? left / seg : 1;
      return [pts[k - 1].x + (pts[k].x - pts[k - 1].x) * t, pts[k - 1].y + (pts[k].y - pts[k - 1].y) * t];
    }
    left -= seg;
  }
  return [w.x, w.y];
}

const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export class Nav {
  /** Changes whenever the obstacles do: routes made before it are walked again from scratch. */
  version = 0;
  /** What a tile is: 0 open, 1 a house or hall, 2 a wall nobody walks through. */
  private block: Uint8Array;
  /** The nation whose walls a tile lies close under (0 none). */
  private wallCiv: Int32Array;
  private builtAt = -999;
  private builtKey = '';
  /** Which nation each town belongs to. */
  private civOf = new Map<number, number>();
  private cache = new Map<string, Point[] | null>();
  // Scratch for the search, reused.
  private g: Float64Array;
  private seen: Int32Array;
  private from: Int32Array;
  private stamp = 0;

  constructor(private sim: Sim) {
    const n = sim.world.width * sim.world.height;
    this.block = new Uint8Array(n);
    this.wallCiv = new Int32Array(n);
    this.g = new Float64Array(n);
    this.seen = new Int32Array(n);
    this.from = new Int32Array(n);
  }

  /** Map the houses, halls and walls again, if they may have changed (at most once a month). */
  private fresh(): void {
    const sim = this.sim;
    const key = `${sim.claimVersion}/${sim.forts.version}/${sim.villages.length}`;
    if (sim.tick === this.builtAt || (key === this.builtKey && sim.tick - this.builtAt < 3)) return;
    this.builtAt = sim.tick;
    this.builtKey = key;
    const W = sim.world.width;
    const H = sim.world.height;
    const block = new Uint8Array(W * H);
    const wallCiv = new Int32Array(W * H);
    const keep = CONFIG.nav.wallKeepTiles;
    const civOf = new Map<number, number>();
    for (const v of sim.villages) civOf.set(v.id, v.civId);
    if ([...civOf].some(([id, c]) => this.civOf.get(id) !== c) || civOf.size !== this.civOf.size) {
      this.civOf = civOf;
      this.version++;
      this.cache.clear();
    }
    for (const v of sim.villages) {
      for (const t of houseTiles(sim, v)) block[t] = 1;
      const w = sim.buildings.peek(v);
      if (w) for (const p of w.spots.values()) block[Math.floor(p[1]) * W + Math.floor(p[0])] = 1;
      // The square itself is always open: everyone comes and goes from there.
      block[v.y * W + v.x] = 0;
      const fort = sim.forts.fortOf(v);
      if (!fort) continue;
      for (const t of fort.tiles) {
        if (t.hp <= 0) continue;
        if (!t.gate) block[t.y * W + t.x] = 2;
        for (let dy = -keep; dy <= keep; dy++) for (let dx = -keep; dx <= keep; dx++) {
          const x = t.x + dx;
          const y = t.y + dy;
          if (x < 0 || y < 0 || x >= W || y >= H || dx * dx + dy * dy > keep * keep) continue;
          wallCiv[y * W + x] = v.civId;
        }
      }
    }
    let same = true;
    for (let i = 0; i < block.length && same; i++) same = block[i] === this.block[i] && wallCiv[i] === this.wallCiv[i];
    if (same) return;
    this.block = block;
    this.wallCiv = wallCiv;
    this.version++;
    this.cache.clear();
  }

  /** Is this tile one nobody can walk into (water, mountain, a standing wall)? */
  shut(x: number, y: number): boolean {
    this.fresh();
    return !walkable(this.sim.world, x, y) || this.block[y * this.sim.world.width + x] === 2;
  }

  /** Is there a house, hall or wall on this tile? */
  built(i: number): boolean {
    this.fresh();
    return this.block[i] !== 0;
  }

  /** The cost of stepping onto a tile, for this walker. Infinity where nobody can go. */
  cost(i: number, o: NavOpts): number {
    const sim = this.sim;
    const W = sim.world.width;
    const x = i % W;
    const y = (i - x) / W;
    if (!walkable(sim.world, x, y)) return Infinity;
    const b = this.block[i];
    if (b === 2) return Infinity;
    const N = CONFIG.nav;
    let c = sim.trade.isRoad(i) ? (sim.trade.isPaved(i) ? N.pavedCost : N.roadCost) : 1;
    if (b === 1) c += N.buildingCost;
    if (o.army && o.civId !== undefined) {
      const owner = sim.owner[i];
      if (owner !== 0) {
        const civ = this.civOf.get(owner);
        if (civ !== undefined && civ !== o.civId && civ !== o.foeCivId) c += N.foreignLandCost;
      }
      const wc = this.wallCiv[i];
      if (wc !== 0 && wc !== o.civId && wc !== o.foeCivId) c += N.underWallsCost;
    }
    return c;
  }

  /**
   * The way from one spot to another on foot, as a list of points to walk through (the start not
   * included), or null if there is none. Houses and halls are walked round, never through, unless the
   * walker starts or ends at one.
   */
  path(fx: number, fy: number, tx: number, ty: number, o: NavOpts = {}): Point[] | null {
    this.fresh();
    const sim = this.sim;
    const W = sim.world.width;
    const H = sim.world.height;
    const sx = Math.max(0, Math.min(W - 1, Math.floor(fx)));
    const sy = Math.max(0, Math.min(H - 1, Math.floor(fy)));
    const gx = Math.max(0, Math.min(W - 1, Math.floor(tx)));
    const gy = Math.max(0, Math.min(H - 1, Math.floor(ty)));
    const start = sy * W + sx;
    const goal = gy * W + gx;
    const key = `${start}>${goal}|${o.army ? `${o.civId}:${o.foeCivId}` : ''}`;
    const hit = this.cache.get(key);
    if (hit !== undefined) return hit ? hit.map((p) => ({ x: p.x, y: p.y })) : null;
    const tiles = this.search(start, goal, o);
    let out: Point[] | null = null;
    if (tiles) {
      out = [];
      // Keep only the turns: walk straight between them.
      for (let k = 1; k < tiles.length; k++) {
        const prev = tiles[k - 1];
        const cur = tiles[k];
        const next = tiles[k + 1];
        if (next !== undefined && next - cur === cur - prev) continue;
        out.push({ x: (cur % W) + 0.5, y: Math.floor(cur / W) + 0.5 });
      }
    }
    if (this.cache.size > CONFIG.nav.cacheSize) this.cache.clear();
    this.cache.set(key, out);
    return out ? out.map((p) => ({ x: p.x, y: p.y })) : null;
  }

  /** A* over the tiles. */
  private search(start: number, goal: number, o: NavOpts): number[] | null {
    const sim = this.sim;
    const W = sim.world.width;
    const H = sim.world.height;
    if (start === goal) return [start];
    const s = ++this.stamp;
    const { g, seen, from } = this;
    const gx = goal % W;
    const gy = (goal - gx) / W;
    const h = (i: number) => {
      const x = i % W;
      const y = (i - x) / W;
      const dx = Math.abs(x - gx);
      const dy = Math.abs(y - gy);
      return (Math.max(dx, dy) + 0.414 * Math.min(dx, dy)) * CONFIG.nav.pavedCost;
    };
    // A binary heap of [f, tile].
    const heapF: number[] = [];
    const heapI: number[] = [];
    const push = (f: number, i: number) => {
      let k = heapF.length;
      heapF.push(f);
      heapI.push(i);
      while (k > 0) {
        const p = (k - 1) >> 1;
        if (heapF[p] <= f) break;
        heapF[k] = heapF[p];
        heapI[k] = heapI[p];
        k = p;
      }
      heapF[k] = f;
      heapI[k] = i;
    };
    const pop = (): number => {
      const top = heapI[0];
      const lf = heapF.pop()!;
      const li = heapI.pop()!;
      if (heapF.length > 0) {
        let k = 0;
        const n = heapF.length;
        for (;;) {
          let c = 2 * k + 1;
          if (c >= n) break;
          if (c + 1 < n && heapF[c + 1] < heapF[c]) c++;
          if (heapF[c] >= lf) break;
          heapF[k] = heapF[c];
          heapI[k] = heapI[c];
          k = c;
        }
        heapF[k] = lf;
        heapI[k] = li;
      }
      return top;
    };
    seen[start] = s;
    g[start] = 0;
    from[start] = -1;
    push(h(start), start);
    const closed = new Set<number>();
    let found = false;
    let budget = CONFIG.nav.maxNodes;
    while (heapF.length > 0 && budget-- > 0) {
      const i = pop();
      if (i === goal) {
        found = true;
        break;
      }
      if (closed.has(i)) continue;
      closed.add(i);
      const x = i % W;
      const y = (i - x) / W;
      for (const [dx, dy] of DIRS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        let c = this.cost(ni, o);
        // The end of the way may be a house or hall: they may step in there.
        if (ni === goal && c === Infinity && walkable(sim.world, nx, ny)) c = 1;
        if (c === Infinity) continue;
        if (dx && dy) {
          // No cutting corners past water, rock, walls or buildings.
          const a = ny * W + x;
          const b = y * W + nx;
          if (this.cost(a, o) === Infinity || this.cost(b, o) === Infinity || (this.block[a] === 1 && a !== goal) || (this.block[b] === 1 && b !== goal)) continue;
          c *= 1.414;
        }
        const ng = g[i] + c;
        if (seen[ni] === s && ng >= g[ni]) continue;
        seen[ni] = s;
        g[ni] = ng;
        from[ni] = i;
        push(ng + h(ni), ni);
      }
    }
    if (!found) return null;
    const out: number[] = [];
    for (let i = goal; i !== -1; i = from[i]) out.push(i);
    return out.reverse();
  }

  /**
   * Walk a step of the given length toward a spot along a proper way, keeping to the right of it so
   * people going the other way pass by. 'there' once arrived, 'stuck' if there is no way at all.
   */
  step(w: Walker, tx: number, ty: number, len: number, o: NavOpts = {}, near = 0.6): 'moving' | 'there' | 'stuck' {
    this.fresh();
    const W = this.sim.world.width;
    w.trail = [];
    if (Math.hypot(tx - w.x, ty - w.y) <= near) return 'there';
    const to = Math.floor(ty) * W + Math.floor(tx);
    if (!w.route || w.routeTo !== to || w.routeVer !== this.version) {
      const p = this.path(w.x, w.y, tx, ty, o);
      if (!p) {
        w.route = undefined;
        return 'stuck';
      }
      // The last point is the spot itself, not the middle of its tile.
      if (p.length > 0) p[p.length - 1] = { x: tx, y: ty };
      else p.push({ x: tx, y: ty });
      w.route = p;
      w.routeTo = to;
      w.routeVer = this.version;
    }
    const lane = CONFIG.nav.laneTiles;
    let left = len;
    while (left > 1e-6 && w.route.length > 0) {
      const q = w.route[0];
      const last = w.route.length === 1;
      // Keep to the right-hand side of the way (not at the very end of it).
      const dx0 = q.x - w.x;
      const dy0 = q.y - w.y;
      const d0 = Math.hypot(dx0, dy0) || 1;
      const ax = last ? q.x : q.x - (dy0 / d0) * lane;
      const ay = last ? q.y : q.y + (dx0 / d0) * lane;
      const d = Math.hypot(ax - w.x, ay - w.y);
      if (d <= left || d < lane + 0.05) {
        w.x = ax;
        w.y = ay;
        left -= d;
        w.route.shift();
        if (left > 1e-6) w.trail.push({ x: ax, y: ay });
      } else {
        w.x += ((ax - w.x) / d) * left;
        w.y += ((ay - w.y) / d) * left;
        left = 0;
      }
    }
    return Math.hypot(tx - w.x, ty - w.y) <= near || w.route.length === 0 ? 'there' : 'moving';
  }
}
