// Everyday people as individual figures going about their work.
//
// Drawing only: the simulation decides how many people a village has and
// what share farm, gather or build. This layer acts that out with one figure
// per person (or per few people when a lot are on screen): farmers walk to
// the fields and back with food, gatherers go to the forest, builders work on
// the next hut, children and elders potter about, and everyone goes home at
// night. It uses Math.random, never the sim's random generator.

import type { Sim, Village } from '../sim/sim';
import { Tile } from '../sim/tiles';
import { householdSize, houseTiles, housesDrawn, housesShown, houseSpot, townSpread, townStreets } from '../sim/town';
import { structures, structuresKey } from '../sim/claims';
import { CONFIG } from '../config';
import type { Ore } from '../sim/resources';
import { storeSpot, workSites, type WorkSite } from '../sim/sites';

const NEIGHBOURS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export type Job = 'farmer' | 'gatherer' | 'builder' | 'idle';
type State = 'toWork' | 'working' | 'toHome' | 'atHome' | 'wander';

export interface Actor {
  x: number;
  y: number;
  job: Job;
  state: State;
  tx: number;
  ty: number;
  timer: number;
  /** Which hut this person lives in. */
  home: number;
  carrying: 'food' | 'wood' | null;
  /** Walk cycle phase, for swinging legs. */
  phase: number;
  speed: number;
  /** Children are drawn smaller. */
  child: boolean;
  moving: boolean;
  /** Facing: -1 left, 1 right. */
  face: number;
  /** Waypoints along the streets to the target, round the houses. */
  path?: [number, number][];
  /** Standing still: who or what they are looking at (a neighbour they are talking with). */
  lookX?: number;
  lookY?: number;
}

/** The town's tiles that nobody walks through: houses and walls (gates excepted), water and rock. */
interface TownGrid {
  key: string;
  x0: number;
  y0: number;
  w: number;
  h: number;
  blocked: Uint8Array;
}

/** Where a house's door is, and the street tile just outside it. Doors face away from the square. */
export function doorOf(sim: Sim, v: Village, i: number): { x: number; y: number; outX: number; outY: number } {
  const [hx, hy] = houseSpot(sim, v, i);
  const ox = hx - (v.x + 0.5);
  const oy = hy - (v.y + 0.5);
  const [dx, dy] = Math.abs(ox) > Math.abs(oy) ? [Math.sign(ox), 0] : [0, oy >= 0 ? 1 : -1];
  return { x: hx + dx * 0.32, y: hy + dy * 0.32, outX: Math.floor(hx) + dx, outY: Math.floor(hy) + dy };
}

/** A woodcutter, quarry worker or miner, going between a work site and the village store with a load. */
export interface Carrier {
  x: number;
  y: number;
  tx: number;
  ty: number;
  /** The work site: 0 for the woodcutters' camp, else the deposit id. */
  site: number;
  kind: 'wood' | Ore | 'hunt';
  state: 'out' | 'work' | 'back' | 'home';
  timer: number;
  carrying: 'wood' | Ore | 'meat' | null;
  phase: number;
  speed: number;
  moving: boolean;
  /** The way round houses, buildings and walls to (tx, ty), and which target it was worked out for. */
  path?: [number, number][];
  pathTo?: string;
}

/** A cart wheeling loads from a work site's camp to the village store and back, pulled by hand or by a horse. */
export interface HaulCart {
  x: number;
  y: number;
  tx: number;
  ty: number;
  site: number;
  kind: 'wood' | Ore;
  state: 'load' | 'toTown' | 'unload' | 'toCamp';
  timer: number;
  /** How full the cart is (0 to 1). */
  full: number;
  horse: boolean;
  phase: number;
  moving: boolean;
  path?: [number, number][];
  pathTo?: string;
}

/** Where gatherers pile their loads at a work site, and where its cart waits. */
export function dropSpot(s: { x: number; y: number }): [number, number] {
  return [s.x + 0.38, s.y + 0.42];
}

/** Hut positions around a village centre (a fixed spiral, so huts don't jump). */
export function hutOffset(i: number): [number, number] {
  const golden = 2.39996;
  const d = (0.9 + Math.sqrt(i + 1) * 0.32) * 1.6;
  return [Math.cos(i * golden) * d, Math.sin(i * golden) * d];
}

interface WorkTiles {
  version: number;
  fields: number[];
  woods: number[];
  any: number[];
}

export class ActorLayer {
  private byVillage = new Map<number, Actor[]>();
  private carriersBy = new Map<number, Carrier[]>();
  private cartsBy = new Map<number, HaulCart[]>();
  private tiles = new Map<number, WorkTiles>();
  /** Seconds until each village's job counts are checked again. */
  private syncTimers = new Map<number, number>();
  /** 0..1 through the day. 0.0-0.72 is daytime work, then evening and night. */
  dayClock = 0.15;

  clear(): void {
    this.byVillage.clear();
    this.carriersBy.clear();
    this.cartsBy.clear();
    this.tiles.clear();
    this.dayClock = 0.15;
  }

  get isNight(): boolean {
    return this.dayClock > CONFIG.people.nightFrom;
  }

  /** How dark the night overlay should be (0-1). */
  get darkness(): number {
    const n = CONFIG.people.nightFrom;
    const d = this.dayClock;
    if (d < n - 0.06) return 0;
    if (d < n) return ((d - (n - 0.06)) / 0.06) * 0.5;
    if (d > 0.97) return ((1 - d) / 0.03) * 1;
    return 1;
  }

  actors(villageId: number): Actor[] {
    return this.byVillage.get(villageId) ?? [];
  }

  carriers(villageId: number): Carrier[] {
    return this.carriersBy.get(villageId) ?? [];
  }

  carts(villageId: number): HaulCart[] {
    return this.cartsBy.get(villageId) ?? [];
  }

  /** One haul cart for each camp, quarry and mine the village works. */
  private syncCarts(sim: Sim, v: Village, sites: WorkSite[]): void {
    const list = this.cartsBy.get(v.id) ?? [];
    this.cartsBy.set(v.id, list);
    const want = sites.filter((s) => s.kind !== 'hunt');
    for (let i = list.length - 1; i >= 0; i--) if (!want.some((s) => s.depositId === list[i].site && s.kind === list[i].kind)) list.splice(i, 1);
    const [hx, hy] = storeSpot(sim, v);
    for (const s of want) {
      const have = list.find((c) => c.site === s.depositId);
      if (have) {
        have.horse = !!v.horseCart;
        continue;
      }
      const [dx, dy] = dropSpot(s);
      const f = Math.random();
      list.push({ x: hx + (dx - hx) * f, y: hy + (dy - hy) * f, tx: dx, ty: dy, site: s.depositId, kind: s.kind as 'wood' | Ore, state: 'toCamp', timer: 0, full: 0, horse: !!v.horseCart, phase: Math.random() * 6, moving: false });
    }
  }

  /** The cart fills at the camp as loads come in, then is wheeled to town, unloaded, and taken back. */
  private stepCart(sim: Sim, v: Village, c: HaulCart, dt: number, home: [number, number], sites: WorkSite[], hiding: boolean): void {
    if (dt <= 0) {
      c.moving = false;
      return;
    }
    const site = sites.find((s) => s.depositId === c.site);
    const [hx, hy] = home;
    // Soldiers near: the cart is hurried back to town and waits there.
    if (hiding && c.state !== 'unload' && c.state !== 'toTown') {
      c.state = 'toTown';
      c.tx = hx;
      c.ty = hy;
    }
    if (c.timer > 0) {
      c.timer -= dt;
      c.moving = false;
      if (c.state === 'load' && !this.isNight) c.full = Math.min(1, c.full + dt / 6);
      if (c.state === 'unload') c.full = Math.max(0, c.full - dt / 2);
      return;
    }
    // A hand cart is slow, laden slower; a horse team goes at a trot; roads help both.
    const base = CONFIG.people.walkTilesPerSecond * (c.horse ? 1.6 : 0.6) * (c.full > 0.5 && !c.horse ? 0.75 : 1);
    const stepLen = base * dt * sim.trade.roadSpeed(c.x, c.y);
    if (this.moveAlong(sim, v, c, stepLen)) {
      c.moving = true;
      c.phase += stepLen * 9;
      return;
    }
    c.moving = false;
    switch (c.state) {
      case 'toCamp':
        c.state = 'load';
        c.timer = 5 + Math.random() * 3;
        break;
      case 'load':
        c.full = 1;
        c.state = 'toTown';
        c.tx = hx + (Math.random() - 0.5) * 0.3;
        c.ty = hy + (Math.random() - 0.5) * 0.3;
        break;
      case 'toTown':
        c.state = 'unload';
        c.timer = 2.2;
        break;
      case 'unload':
        c.full = 0;
        if (hiding || !site) {
          c.timer = 1;
          break;
        }
        c.state = 'toCamp';
        [c.tx, c.ty] = dropSpot(site);
        break;
    }
  }

  /** Match carriers to the village's work sites: one figure per few workers at each. */
  private syncCarriers(sim: Sim, v: Village, perFigure: number): number {
    const list = this.carriersBy.get(v.id) ?? [];
    this.carriersBy.set(v.id, list);
    const sites = workSites(sim, v);
    const want = new Map<number, { n: number; kind: 'wood' | Ore | 'hunt'; x: number; y: number }>();
    for (const s of sites) want.set(s.depositId, { n: Math.max(1, Math.round(s.workers / perFigure)), kind: s.kind, x: s.x, y: s.y });
    const have = new Map<number, number>();
    for (let i = list.length - 1; i >= 0; i--) {
      const c = list[i];
      const w = want.get(c.site);
      const n = have.get(c.site) ?? 0;
      // Site closed, or too many there: they go home for good.
      if (!w || w.kind !== c.kind || n >= w.n) list.splice(i, 1);
      else have.set(c.site, n + 1);
    }
    const [hx, hy] = storeSpot(sim, v);
    for (const [site, w] of want) {
      for (let n = have.get(site) ?? 0; n < w.n; n++) {
        // Spread new carriers along the road so they don't march in lockstep.
        const f = Math.random();
        list.push({
          x: hx + (w.x - hx) * f,
          y: hy + (w.y - hy) * f,
          tx: w.x,
          ty: w.y,
          site,
          kind: w.kind,
          state: 'out',
          timer: 0,
          carrying: null,
          phase: Math.random() * 6,
          speed: CONFIG.people.walkTilesPerSecond * (0.85 + Math.random() * 0.3),
          moving: false,
        });
      }
    }
    return list.length;
  }

  /** Are this village's people hiding from a battle nearby? */
  private hiding(v: Village): boolean {
    return v.alarm >= CONFIG.war.alarm.walledShare * 0.8;
  }

  private stepCarrier(sim: Sim, v: Village, c: Carrier, dt: number, dawn: boolean, home: [number, number], sites: WorkSite[], hiding = false): void {
    if (dt <= 0) {
      c.moving = false;
      return;
    }
    const [hx, hy] = home;
    const site = sites.find((s) => s.depositId === c.site);
    // At night, or when soldiers come near, everyone heads back to town (dropping tools and running if it's soldiers).
    const night = this.isNight || hiding;
    if (night && c.state !== 'home' && c.state !== 'back') {
      c.state = 'back';
      c.tx = hx + (Math.random() - 0.5) * 0.5;
      c.ty = hy + (Math.random() - 0.5) * 0.5;
      if (hiding) c.timer = 0;
    }
    if ((dawn || (!night && !this.isNight)) && c.state === 'home') {
      c.state = 'out';
      c.timer = Math.random() * 3;
    }
    if (c.state === 'out' && site) {
      // Work spots scatter a little around the site.
      if (Math.hypot(c.tx - site.x, c.ty - site.y) > 0.6) {
        c.tx = site.x + (Math.random() - 0.5) * 0.8;
        c.ty = site.y + (Math.random() - 0.5) * 0.8;
      }
    }
    if (c.timer > 0) {
      c.timer -= dt;
      c.moving = false;
      if (c.state === 'work') c.phase += dt * 6;
      return;
    }
    if (c.state === 'home') {
      c.moving = false;
      return;
    }
    // A full load slows you down.
    const stepLen = c.speed * dt * (hiding ? 2.2 : c.carrying ? 0.8 : 1);
    if (this.moveAlong(sim, v, c, stepLen)) {
      c.moving = true;
      c.phase += stepLen * 9;
      return;
    }
    c.moving = false;
    const p = CONFIG.people;
    switch (c.state) {
      case 'out':
        c.state = 'work';
        c.timer = p.workSecondsMin + Math.random() * (p.workSecondsMax - p.workSecondsMin);
        break;
      case 'work':
        c.state = 'back';
        c.carrying = c.kind === 'hunt' ? 'meat' : c.kind;
        // Hunters bring the meat home; woodcutters and miners carry their load to the camp, where the cart takes it.
        if (c.kind !== 'hunt' && site) {
          const [dx, dy] = dropSpot(site);
          c.tx = dx + (Math.random() - 0.5) * 0.2;
          c.ty = dy + (Math.random() - 0.5) * 0.2;
        } else {
          c.tx = hx + (Math.random() - 0.5) * 0.5;
          c.ty = hy + (Math.random() - 0.5) * 0.5;
        }
        break;
      case 'back':
        c.carrying = null;
        if (night) c.state = 'home';
        else {
          c.state = 'out';
          c.timer = 0.4 + Math.random() * 0.8;
        }
        break;
    }
  }

  private workTiles(sim: Sim, v: Village): WorkTiles {
    let wt = this.tiles.get(v.id);
    if (wt && wt.version === sim.claimVersion) return wt;
    const w = sim.world.width;
    const fields: number[] = [];
    const woods: number[] = [];
    const any: number[] = [];
    for (const i of sim.claims.get(v.id) ?? []) {
      const t = sim.world.tiles[i] as Tile;
      // Keep the village's own centre clear: work happens out in the land.
      const dx = (i % w) - v.x;
      const dy = Math.floor(i / w) - v.y;
      if (dx * dx + dy * dy < 2) continue;
      any.push(i);
      if (t === Tile.Grassland) fields.push(i);
      else if (t === Tile.Forest || t === Tile.Desert) woods.push(i);
    }
    wt = { version: sim.claimVersion, fields, woods, any };
    this.tiles.set(v.id, wt);
    return wt;
  }

  /** Pick a spot to work, inside one of the village's tiles. */
  private workSpot(sim: Sim, v: Village, job: Job): [number, number] {
    const wt = this.workTiles(sim, v);
    const w = sim.world.width;
    // Farmers go out to the village's own fields.
    // Only to the fields being worked this year: the fallow ones are left alone.
    const own = job === 'farmer' ? sim.workedFields(v) : [];
    let list = job === 'farmer' ? (own.length ? own : wt.fields) : wt.woods;
    if (list.length === 0) list = wt.any;
    if (list.length === 0) return [v.x + 0.5 + (Math.random() - 0.5) * 3, v.y + 0.5 + (Math.random() - 0.5) * 3];
    const i = list[Math.floor(Math.random() * list.length)];
    return [(i % w) + 0.2 + Math.random() * 0.6, Math.floor(i / w) + 0.2 + Math.random() * 0.6];
  }

  private homeSpot(sim: Sim, v: Village, a: Actor): [number, number] {
    const n = housesDrawn(sim, v);
    if (n === 0) return [v.x + 0.5, v.y + 0.5];
    const d = doorOf(sim, v, a.home % n);
    return [d.x, d.y];
  }

  private grids = new Map<number, TownGrid>();

  /** The town's walkable grid, rebuilt when houses go up or walls change. */
  private gridOf(sim: Sim, v: Village): TownGrid {
    const key = `${housesDrawn(sim, v)}:${sim.forts.version}:${sim.claimVersion}:${structuresKey(sim)}:${sim.villages.map((o) => o.penAt).join(',')}`;
    const old = this.grids.get(v.id);
    if (old && old.key === key) return old;
    const R = CONFIG.town.maxRadius + 4;
    const W = sim.world.width;
    const H = sim.world.height;
    const x0 = Math.max(0, v.x - R);
    const y0 = Math.max(0, v.y - R);
    const w = Math.min(W, v.x + R + 1) - x0;
    const h = Math.min(H, v.y + R + 1) - y0;
    const blocked = new Uint8Array(w * h);
    const houses = houseTiles(sim, v);
    // Buildings, quarries, mines and pens are walked round too (the wall layer handles walls and gates).
    const built = new Set<number>();
    for (const [k, what] of structures(sim)) if (what !== 'wall') built.add(k);
    for (const o of sim.villages) if (o.penAt >= 0) built.add(o.penAt);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const tx = x0 + x;
        const ty = y0 + y;
        const t = sim.world.tiles[ty * W + tx] as Tile;
        if (t === Tile.Water || t === Tile.Mountains || houses.has(ty * W + tx) || built.has(ty * W + tx) || sim.forts.solid(tx, ty)) blocked[y * w + x] = 1;
      }
    }
    const g = { key, x0, y0, w, h, blocked };
    this.grids.set(v.id, g);
    return g;
  }

  /**
   * A way along the streets from here to there, round houses and walls and through the gates:
   * waypoints at tile centres, straightened where the way is clear. A door is reached from the
   * street tile in front of it. Beyond the town's grid they walk straight.
   */
  private route(sim: Sim, v: Village, fx: number, fy: number, tx: number, ty: number, via?: [number, number]): [number, number][] {
    const g = this.gridOf(sim, v);
    const cell = (x: number, y: number) => {
      const cx = Math.floor(x) - g.x0;
      const cy = Math.floor(y) - g.y0;
      return cx < 0 || cy < 0 || cx >= g.w || cy >= g.h ? -1 : cy * g.w + cx;
    };
    const start = cell(fx, fy);
    const goalXY: [number, number] = via ? [via[0] + 0.5, via[1] + 0.5] : [tx, ty];
    const goal = cell(goalXY[0], goalXY[1]);
    // Out beyond the streets: the long way round on dry land (never across the water), or nowhere if there is none.
    const far = (ax: number, ay: number, bx: number, by: number): [number, number][] => {
      const way = sim.nav.path(ax, ay, bx, by, { civId: v.civId });
      if (!way) return [];
      const pts: [number, number][] = way.map((p) => [p.x + 0.5, p.y + 0.5]);
      pts.push([bx, by]);
      return pts;
    };
    if (start < 0) return via ? [...far(fx, fy, goalXY[0], goalXY[1]), [tx, ty]] : far(fx, fy, tx, ty);
    // Breadth-first over the grid; if the goal is off the grid or walled in, get as near as can be.
    const prev = new Int32Array(g.w * g.h).fill(-2);
    prev[start] = -1;
    const q = [start];
    let found = -1;
    let best = start;
    let bestD = Infinity;
    for (let k = 0; k < q.length; k++) {
      const c = q[k];
      if (c === goal) {
        found = c;
        break;
      }
      const cx = c % g.w;
      const cy = (c - cx) / g.w;
      const dd = Math.hypot(g.x0 + cx + 0.5 - goalXY[0], g.y0 + cy + 0.5 - goalXY[1]);
      if (dd < bestD) {
        bestD = dd;
        best = c;
      }
      for (const [dx, dy] of NEIGHBOURS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= g.w || ny >= g.h) continue;
        const n = ny * g.w + nx;
        if (prev[n] !== -2) continue;
        if (g.blocked[n] && n !== goal) continue;
        // No cutting a corner between two houses.
        if (dx !== 0 && dy !== 0 && (g.blocked[cy * g.w + nx] || g.blocked[ny * g.w + cx])) continue;
        prev[n] = c;
        q.push(n);
      }
    }
    const end = found >= 0 ? found : best;
    const cells: number[] = [];
    for (let c = end; c >= 0; c = prev[c]) cells.push(c);
    cells.reverse();
    const pts: [number, number][] = cells.slice(1).map((c) => {
      const cx = c % g.w;
      return [g.x0 + cx + 0.5, g.y0 + (c - cx) / g.w + 0.5];
    });
    // Straighten: skip waypoints while the straight line to a later one crosses nothing blocked.
    const clear = (ax: number, ay: number, bx: number, by: number) => {
      const n = Math.ceil(Math.hypot(bx - ax, by - ay) * 4);
      for (let i = 1; i < n; i++) {
        const c = cell(ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n);
        if (c >= 0 && g.blocked[c] && c !== start) return false;
      }
      return true;
    };
    const out: [number, number][] = [];
    let ax = fx;
    let ay = fy;
    let i = 0;
    while (i < pts.length) {
      let j = pts.length - 1;
      while (j > i && !clear(ax, ay, pts[j][0], pts[j][1])) j--;
      out.push(pts[j]);
      [ax, ay] = pts[j];
      i = j + 1;
    }
    if (via) out.push([tx, ty]);
    // Off the town's grid they go on by the land route; a goal on the grid that can't be reached (across water) is given up at the nearest point.
    else if (found >= 0) out.push([tx, ty]);
    else if (goal < 0) {
      const [lx, ly] = out.length > 0 ? out[out.length - 1] : [fx, fy];
      out.push(...far(lx, ly, tx, ty));
    }
    return out;
  }

  /** Royals out walking their capital: where each is, where they are going, and how long they stop. */
  private strollers = new Map<string, { x: number; y: number; tx: number; ty: number; path?: [number, number][]; pathTo?: string; wait: number; seen: number; lastX: number; lastY: number; last: number }>();

  /**
   * A royal at home out for a walk round the capital: along the streets to somewhere in town,
   * a stop to look about and talk, then on to somewhere else, now and then back by the keep.
   * Each royal keeps their own route, so the family spreads out rather than crowding the square.
   * Returns where they are, and whether they are walking (and which way).
   */
  stroll(sim: Sim, v: Village, key: string, speed: number, home: [number, number]): { x: number; y: number; moving: boolean; dx: number; dy: number } {
    const now = performance.now() / 1000;
    let s = this.strollers.get(key);
    if (!s || now - s.seen > 5) {
      s = { x: home[0], y: home[1], tx: home[0], ty: home[1], wait: Math.random() * 4, seen: now, lastX: home[0], lastY: home[1], last: now };
      this.strollers.set(key, s);
    }
    // Their own clock, so a slow frame doesn't slow their walk.
    const dt = Math.min(0.5, now - s.last) * speed;
    s.last = now;
    s.seen = now;
    s.lastX = s.x;
    s.lastY = s.y;
    if (s.wait > 0) s.wait -= dt;
    else if (!this.moveAlong(sim, v, s, CONFIG.people.walkTilesPerSecond * 0.6 * dt)) {
      // Arrived: stop a while, then pick somewhere new along the streets (one walk in four ends back home).
      s.wait = 3 + Math.random() * 6;
      const roads = townStreets(sim, v, townSpread(sim, v));
      if (Math.random() < 0.25 || roads.length === 0) [s.tx, s.ty] = home;
      else {
        const [rx, ry] = roads[Math.floor(Math.random() * roads.length)];
        s.tx = rx + 0.25 + Math.random() * 0.5;
        s.ty = ry + 0.25 + Math.random() * 0.5;
      }
    }
    for (const [k, o] of this.strollers) if (now - o.seen > 30) this.strollers.delete(k);
    const dx = s.x - s.lastX;
    const dy = s.y - s.lastY;
    return { x: s.x, y: s.y, moving: Math.hypot(dx, dy) > 1e-5, dx, dy };
  }

  /**
   * One step along the way to (tx, ty), round houses, buildings and walls rather than through them.
   * The way is worked out again whenever the target changes. False once there.
   */
  private moveAlong(sim: Sim, v: Village, m: { x: number; y: number; tx: number; ty: number; path?: [number, number][]; pathTo?: string }, stepLen: number): boolean {
    const to = `${m.tx.toFixed(2)},${m.ty.toFixed(2)}`;
    if (!m.path || m.pathTo !== to) {
      m.path = this.route(sim, v, m.x, m.y, m.tx, m.ty);
      this.within(m, m.path);
      m.pathTo = `${m.tx.toFixed(2)},${m.ty.toFixed(2)}`;
    }
    while (m.path.length > 1 && Math.hypot(m.path[0][0] - m.x, m.path[0][1] - m.y) <= stepLen) m.path.shift();
    const [wx, wy] = m.path.length > 0 ? m.path[0] : [m.tx, m.ty];
    const dx = wx - m.x;
    const dy = wy - m.y;
    const dl = Math.hypot(dx, dy);
    if (dl + (m.path.length > 1 ? 1 : 0) > stepLen) {
      const sl = Math.min(stepLen, dl);
      if (dl > 0) {
        m.x += (dx / dl) * sl;
        m.y += (dy / dl) * sl;
      }
      return true;
    }
    m.x = m.tx;
    m.y = m.ty;
    m.path = undefined;
    m.pathTo = undefined;
    return false;
  }

  /** The house being built: the next free lot in town (or the newest house, when it is being enlarged). */
  siteSpot(sim: Sim, v: Village): [number, number] {
    const n = housesShown(v.huts);
    const newHouse = v.huts % CONFIG.town.hutsPerHouse === 0;
    return houseSpot(sim, v, newHouse ? n : Math.max(0, n - 1));
  }

  /**
   * Everything the town's builders are at now: halls and workshops going up, houses being mended
   * after a fire, walls rising or being patched, and the next house. Each builder takes one.
   */
  jobSites(sim: Sim, v: Village): [number, number][] {
    const out: [number, number][] = [];
    const w = sim.buildings.peek(v);
    if (w) {
      for (const p of w.projects) {
        let s: [number, number] | undefined;
        if (p.id === 'quarry' || p.id === 'mine') {
          const d = sim.resources.deposit(p.depositId);
          if (d) s = [d.x + 0.2, d.y + 0.78];
        } else s = w.spots.get(p.id);
        if (s) out.push(p.level > 1 ? [s[0] + 0.3, s[1] + 0.3] : s);
      }
    }
    // Houses being mended (not while still burning).
    const dmg = sim.fire.damaged(v);
    if (dmg) {
      let k = 0;
      for (const [i, st] of dmg) {
        if (st.fire > 0 || st.hp >= 100 || i >= housesDrawn(sim, v)) continue;
        out.push(houseSpot(sim, v, i));
        if (++k >= 4) break;
      }
    }
    // Walls going up, or being patched.
    const fort = sim.forts.fortOf(v);
    if (fort) {
      let k = 0;
      for (const t of fort.tiles) {
        if (t.hp >= (t.maxHp ?? Infinity) || !fort.villageIds.includes(v.id)) continue;
        out.push([t.x + 0.5 + t.inX * 0.6, t.y + 0.5 + t.inY * 0.6]);
        if (++k >= 3) break;
      }
    }
    if (v.buildProgress > 0 || out.length === 0) out.push(this.siteSpot(sim, v));
    return out;
  }

  /** Keep each village's figures in step with the sim, then move them. */
  update(sim: Sim, dt: number, perFigure: number, visible: (v: Village) => boolean): void {
    const p = CONFIG.people;
    const wasNight = this.isNight;
    this.dayClock = (this.dayClock + dt / p.dayLengthSeconds) % 1;
    const dawn = wasNight && !this.isNight;

    const alive = new Set<number>();
    for (const v of sim.villages) {
      alive.add(v.id);
      // Villages off screen keep their figures but don't spend time on them.
      if (!visible(v)) continue;
      const list = this.byVillage.get(v.id) ?? [];
      this.byVillage.set(v.id, list);
      // Checking job counts every frame is wasteful; a few times a second is plenty.
      const t = (this.syncTimers.get(v.id) ?? 0) - Math.max(dt, 0.016);
      if (t <= 0 || list.length === 0) {
        const carriers = this.syncCarriers(sim, v, perFigure);
        this.syncCarts(sim, v, workSites(sim, v));
        this.syncJobs(sim, v, list, perFigure, carriers);
        this.syncTimers.set(v.id, 0.4 + Math.random() * 0.2);
      } else {
        this.syncTimers.set(v.id, t);
      }
      // In small steps, so nobody walks clean through someone else between two frames.
      const n = Math.min(8, Math.ceil(dt / 0.05));
      for (let k = 0; k < n; k++) {
        this.hash(list);
        for (const a of list) this.step(sim, v, a, dt / n, dawn && k === 0);
        this.keepApart(sim, v, list);
      }
      const cs = this.carriers(v.id);
      if (cs.length > 0) {
        const home = storeSpot(sim, v);
        const sites = workSites(sim, v);
        for (const c of cs) this.stepCarrier(sim, v, c, dt, dawn, home, sites, this.hiding(v));
      }
      const carts = this.carts(v.id);
      if (carts.length > 0) {
        const home = storeSpot(sim, v);
        const sites = workSites(sim, v);
        for (const c of carts) this.stepCart(sim, v, c, dt, home, sites, this.hiding(v));
      }
    }
    for (const id of this.byVillage.keys()) if (!alive.has(id)) this.byVillage.delete(id);
    for (const id of this.carriersBy.keys()) if (!alive.has(id)) this.carriersBy.delete(id);
    for (const id of this.cartsBy.keys()) if (!alive.has(id)) this.cartsBy.delete(id);
    for (const id of this.tiles.keys()) if (!alive.has(id)) this.tiles.delete(id);
  }

  /** Who stands where, for looking ahead while walking. */
  private cells = new Map<number, Actor[]>();
  private hash(list: Actor[]): void {
    const R = CONFIG.people.personalSpace * 2;
    this.cells.clear();
    for (const a of list) {
      if (a.state === 'atHome') continue;
      const k = Math.floor(a.y / R) * 4096 + Math.floor(a.x / R);
      const c = this.cells.get(k);
      if (c) c.push(a);
      else this.cells.set(k, [a]);
    }
  }

  /** Someone in the way just ahead: veer to the right of them (and they, coming the other way, to theirs). */
  private veer(a: Actor, dx: number, dy: number): [number, number] {
    const R = CONFIG.people.personalSpace;
    const C = R * 2;
    const kx = Math.floor(a.x / C);
    const ky = Math.floor(a.y / C);
    let sx = 0;
    let sy = 0;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        for (const b of this.cells.get((ky + oy) * 4096 + kx + ox) ?? []) {
          if (b === a) continue;
          const rx = b.x - a.x;
          const ry = b.y - a.y;
          const ahead = rx * dx + ry * dy;
          if (ahead <= 0 || ahead > C * 1.2) continue;
          const side = rx * -dy + ry * dx; // > 0: they are on our left
          if (Math.abs(side) > R * 1.1) continue;
          // Step to whichever side they are not on (to the right if dead ahead).
          const w = (1 - ahead / (C * 1.2)) * 1.4;
          // Away from their side (the left of the way is (-dy, dx)); dead ahead, keep right.
          const s = side < -0.02 ? 1 : -1;
          sx += -dy * s * w;
          sy += dx * s * w;
        }
      }
    }
    if (sx === 0 && sy === 0) return [dx, dy];
    const nx = dx + sx;
    const ny = dy + sy;
    const l = Math.hypot(nx, ny) || 1;
    return [nx / l, ny / l];
  }

  /** Another stroller close by, free to stop for a word. */
  private idleNear(v: Village, a: Actor): Actor | null {
    for (const o of this.byVillage.get(v.id) ?? []) {
      if (o === a || o.state !== 'wander' || o.timer > 0 || o.child !== a.child) continue;
      const d = Math.hypot(o.x - a.x, o.y - a.y);
      if (d > 0.3 && d < 1.3) return o;
    }
    return null;
  }

  /**
   * Everyone keeps a little room round them: people who come too close step aside (the one walking
   * gives way to the one standing), and nobody is pushed into a house or a wall.
   */
  private keepApart(sim: Sim, v: Village, list: Actor[]): void {
    const R = CONFIG.people.personalSpace;
    const g = this.gridOf(sim, v);
    const free = (x: number, y: number) => {
      const cx = Math.floor(x) - g.x0;
      const cy = Math.floor(y) - g.y0;
      return cx < 0 || cy < 0 || cx >= g.w || cy >= g.h || !g.blocked[cy * g.w + cx];
    };
    const cells = new Map<number, Actor[]>();
    const key = (x: number, y: number) => Math.floor(y / R) * 4096 + Math.floor(x / R);
    for (const a of list) {
      if (a.state === 'atHome') continue;
      const k = key(a.x, a.y);
      const c = cells.get(k);
      if (c) c.push(a);
      else cells.set(k, [a]);
    }
    for (const a of list) {
      if (a.state === 'atHome') continue;
      const kx = Math.floor(a.x / R);
      const ky = Math.floor(a.y / R);
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          for (const b of cells.get((ky + oy) * 4096 + kx + ox) ?? []) {
            if (b === a) continue;
            const dx = a.x - b.x;
            const dy = a.y - b.y;
            const d = Math.hypot(dx, dy);
            if (d >= R) continue;
            // Who gives way: a walker before someone standing; between two walkers, both.
            const share = a.moving && !b.moving ? 1 : !a.moving && b.moving ? 0 : 0.5;
            if (share === 0) continue;
            const push = (R - d) * share;
            // Right on top of each other: step aside to the right of the way they face.
            const nx = d > 0.001 ? dx / d : Math.cos(a.phase);
            const ny = d > 0.001 ? dy / d : Math.sin(a.phase);
            const x = a.x + nx * push;
            const y = a.y + ny * push;
            if (free(x, y)) {
              a.x = x;
              a.y = y;
            }
          }
        }
      }
    }
  }

  /** Match the number of figures, and the jobs they do, to the village. */
  private syncJobs(sim: Sim, v: Village, list: Actor[], perFigure: number, carriers: number): void {
    const p = CONFIG.people;
    // Carriers are drawn on their own, so the rest of the village is that many fewer.
    // Not everyone is out: each household keeps at least one grown-up at home, and children are out only now and then.
    const { out, kids } = outdoors(sim, v);
    const count = v.population <= 0 ? 0 : Math.max(CONFIG.view.minCirclesPerVillage, Math.ceil(out / perFigure) - carriers);
    while (list.length > count) list.splice(Math.floor(Math.random() * list.length), 1);

    // How many of each job the village needs right now.
    // Building, mending or walling: anything on the builders' list.
    const jobs = this.jobSites(sim, v).length - (v.buildProgress > 0 ? 0 : 1);
    const building = v.buildProgress > 0 || jobs > 0;
    // Children out of doors only play about; the grown-ups do the work.
    const kidsN = Math.round(count * kids);
    const grown = count - kidsN;
    const builders = building ? Math.min(Math.floor(grown / 3) || 1, Math.max(1, jobs, Math.round(grown * CONFIG.huts.builderShare))) : 0;
    const workers = Math.min(grown - builders, Math.round(grown * CONFIG.economy.workingShare));
    const wt = this.workTiles(sim, v);
    const fieldShare = wt.fields.length + wt.woods.length > 0 ? wt.fields.length / (wt.fields.length + wt.woods.length) : 1;
    const farmers = Math.round(workers * fieldShare);
    const gatherers = workers - farmers;
    const want: Record<Job, number> = { builder: builders, farmer: farmers, gatherer: gatherers, idle: Math.max(0, count - builders - workers) };

    while (list.length < count) {
      const n = housesDrawn(sim, v);
      const [hx, hy] = n > 0 ? houseSpot(sim, v, Math.floor(Math.random() * n)) : [v.x + 0.5, v.y + 0.5];
      list.push({
        x: hx,
        y: hy + 0.35,
        job: 'idle',
        state: 'wander',
        tx: v.x + 0.5,
        ty: v.y + 0.5,
        timer: Math.random() * 2,
        home: Math.floor(Math.random() * 1000),
        carrying: null,
        phase: Math.random() * Math.PI * 2,
        speed: p.walkTilesPerSecond * (0.8 + Math.random() * 0.4),
        child: Math.random() < kids,
        moving: false,
        face: 1,
      });
    }

    // Reassign as few people as possible to meet the needed numbers.
    const have: Record<Job, number> = { builder: 0, farmer: 0, gatherer: 0, idle: 0 };
    for (const a of list) have[a.job]++;
    for (const a of list) {
      if (have[a.job] <= want[a.job]) continue;
      const short = (['builder', 'farmer', 'gatherer', 'idle'] as Job[]).find((j) => have[j] < want[j]);
      if (!short) break;
      have[a.job]--;
      have[short]++;
      a.job = short;
      if (a.child && short !== 'idle') a.child = false;
      if (!this.isNight) a.state = short === 'idle' ? 'wander' : 'toWork';
      a.timer = 0;
      this.pickTarget(sim, v, a);
    }
    // As many of the idle as there should be are children, and no more.
    let haveKids = list.filter((a) => a.child).length;
    for (const a of list) {
      if (haveKids < kidsN && !a.child && a.job === 'idle') {
        a.child = true;
        haveKids++;
      } else if (haveKids > kidsN && a.child) {
        a.child = false;
        haveKids--;
      }
    }
  }

  private pickTarget(sim: Sim, v: Village, a: Actor): void {
    let t: [number, number];
    switch (a.state) {
      case 'toWork':
        if (a.job === 'builder') {
          // Each builder to a job of their own, spread round the site.
          const jobs = this.jobSites(sim, v);
          t = jobs[Math.floor(Math.random() * jobs.length)];
          const ang = Math.random() * Math.PI * 2;
          t = [t[0] + Math.cos(ang) * 0.32, t[1] + Math.sin(ang) * 0.32];
        } else t = this.workSpot(sim, v, a.job);
        break;
      case 'toHome':
        t = this.homeSpot(sim, v, a);
        // Living outside the walls with soldiers coming: run in behind them, to the square.
        if (this.hiding(v)) {
          const walled = sim.forts.walledHouses(v);
          const n = housesDrawn(sim, v);
          if (walled !== null && n > 0 && a.home % n >= walled) t = [v.x + 0.5 + (Math.random() - 0.5) * 2.2, v.y + 0.5 + (Math.random() - 0.5) * 2.2];
        }
        break;
      case 'wander': {
        // Stroll the streets and the square.
        const roads = townStreets(sim, v, townSpread(sim, v));
        const [rx, ry] = roads.length > 0 ? roads[Math.floor(Math.random() * roads.length)] : [v.x, v.y];
        t = [rx + 0.2 + Math.random() * 0.6, ry + 0.2 + Math.random() * 0.6];
        break;
      }
      default:
        t = [a.x, a.y];
    }
    a.tx = t[0];
    a.ty = t[1];
    a.lookX = undefined;
    a.lookY = undefined;
    // Home: in at the door, from the street in front of it.
    const n = housesDrawn(sim, v);
    const door = a.state === 'toHome' && n > 0 && Math.hypot(t[0] - this.homeSpot(sim, v, a)[0], t[1] - this.homeSpot(sim, v, a)[1]) < 0.01 ? doorOf(sim, v, a.home % n) : null;
    a.path = this.route(sim, v, a.x, a.y, a.tx, a.ty, door ? [door.outX, door.outY] : undefined);
    this.within(a, a.path);
  }

  /** No way there over dry land (it lies across the water): go only as far as the way goes, never over the water. */
  private within(m: { x: number; y: number; tx: number; ty: number }, path: [number, number][]): void {
    const end = path.length > 0 ? path[path.length - 1] : [m.x, m.y];
    if (Math.hypot(end[0] - m.tx, end[1] - m.ty) <= 1) return;
    m.tx = end[0];
    m.ty = end[1];
  }

  private step(sim: Sim, v: Village, a: Actor, dt: number, dawn: boolean): void {
    if (dt <= 0) {
      a.moving = false;
      return;
    }
    const p = CONFIG.people;
    const hiding = this.hiding(v);
    const night = this.isNight || hiding;

    // Night: everyone heads home and goes inside. Soldiers near: everyone runs for home.
    if (night && a.state !== 'atHome' && a.state !== 'toHome') {
      a.state = 'toHome';
      if (hiding) a.timer = 0;
      this.pickTarget(sim, v, a);
    }
    if ((dawn || !night) && a.state === 'atHome' && !this.isNight) {
      a.state = a.job === 'idle' ? 'wander' : 'toWork';
      a.timer = Math.random() * 3; // people leave home at different times
      a.carrying = null;
      this.pickTarget(sim, v, a);
    }

    if (a.timer > 0) {
      a.timer -= dt;
      a.moving = false;
      if (a.state === 'working') a.phase += dt * 6; // working swing
      return;
    }

    // Along the streets: on to the next waypoint once at this one.
    const stepLen = a.speed * dt * (a.child ? 0.8 : 1) * (hiding ? 2.2 : 1);
    while (a.path && a.path.length > 1 && Math.hypot(a.path[0][0] - a.x, a.path[0][1] - a.y) <= stepLen) a.path.shift();
    const [wx, wy] = a.path && a.path.length > 0 ? a.path[0] : [a.tx, a.ty];
    const dx = wx - a.x;
    const dy = wy - a.y;
    const d = Math.hypot(dx, dy) + (a.path && a.path.length > 1 ? 1 : 0);
    if (d > stepLen) {
      const dl = Math.hypot(dx, dy) || 1;
      const sl = Math.min(stepLen, dl);
      const [ux, uy] = this.veer(a, dx / dl, dy / dl);
      const g = this.gridOf(sim, v);
      const nx = a.x + ux * sl;
      const ny = a.y + uy * sl;
      const cx = Math.floor(nx) - g.x0;
      const cy = Math.floor(ny) - g.y0;
      // Never veer into a house or a wall: then just keep to the way.
      const ok = cx < 0 || cy < 0 || cx >= g.w || cy >= g.h || !g.blocked[cy * g.w + cx] || Math.floor(nx) === Math.floor(wx) && Math.floor(ny) === Math.floor(wy) || Math.floor(nx) === Math.floor(a.x) && Math.floor(ny) === Math.floor(a.y);
      a.x = ok ? nx : a.x + (dx / dl) * sl;
      a.y = ok ? ny : a.y + (dy / dl) * sl;
      a.moving = true;
      a.phase += sl * 9;
      if (Math.abs(dx) > 0.01) a.face = dx > 0 ? 1 : -1;
      return;
    }

    // Arrived.
    a.x = a.tx;
    a.y = a.ty;
    a.path = undefined;
    a.moving = false;
    switch (a.state) {
      case 'toWork':
        a.state = 'working';
        a.timer = p.workSecondsMin + Math.random() * (p.workSecondsMax - p.workSecondsMin);
        break;
      case 'working':
        a.state = 'toHome';
        a.carrying = a.job === 'farmer' ? 'food' : a.job === 'gatherer' ? 'wood' : null;
        if (a.job === 'gatherer' && Math.random() < 0.5) a.carrying = 'food'; // berries and game
        this.pickTarget(sim, v, a);
        break;
      case 'toHome':
        if (night) {
          a.state = 'atHome';
          a.carrying = null;
        } else {
          a.carrying = null;
          a.state = a.job === 'idle' ? 'wander' : 'toWork';
          a.timer = 0.5 + Math.random();
          this.pickTarget(sim, v, a);
        }
        break;
      case 'wander': {
        this.pickTarget(sim, v, a);
        // Not everyone strolls on: some stop to talk with a neighbour, some just stand a while and watch the street.
        const r = Math.random();
        const mate = r < 0.45 ? this.idleNear(v, a) : null;
        if (mate) {
          const t = 5 + Math.random() * 8;
          for (const [p, q] of [[a, mate], [mate, a]] as [Actor, Actor][]) {
            p.timer = t + Math.random();
            p.lookX = q.x;
            p.lookY = q.y;
            p.moving = false;
          }
        } else if (r < 0.75) {
          a.timer = 4 + Math.random() * 9;
          const ang = Math.random() * Math.PI * 2;
          a.lookX = a.x + Math.cos(ang);
          a.lookY = a.y + Math.sin(ang);
        } else a.timer = 0.5 + Math.random() * 2;
        break;
      }
      case 'atHome':
        break;
    }
  }
}

/**
 * How many of a village's people are out of doors, and what share of those are children.
 * A household is two grown-ups and its children: one grown-up at most goes out, the other
 * keeps the house, and children are out only CONFIG.people.childrenOutShare of the time.
 */
export function outdoors(_sim: Sim, v: Village): { out: number; kids: number } {
  const h = CONFIG.huts;
  const size = householdSize();
  const adults = v.population * (h.adultsPerHouse / size);
  const children = v.population - adults;
  // One grown-up of each household goes out; the other keeps the house.
  const adultsOut = (adults / h.adultsPerHouse) * (h.adultsPerHouse - 1);
  const kidsOut = children * CONFIG.people.childrenOutShare;
  const out = adultsOut + kidsOut;
  return { out, kids: out > 0 ? kidsOut / out : 0 };
}
