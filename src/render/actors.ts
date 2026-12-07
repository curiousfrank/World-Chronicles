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
import { housesDrawn, housesShown, houseSpot, townSpread, townStreets } from '../sim/town';
import { CONFIG } from '../config';
import type { Ore } from '../sim/resources';
import { fieldTiles, storeSpot, workSites, type WorkSite } from '../sim/sites';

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
  private stepCart(sim: Sim, c: HaulCart, dt: number, home: [number, number], sites: WorkSite[], hiding: boolean): void {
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
    const dx = c.tx - c.x;
    const dy = c.ty - c.y;
    const d = Math.hypot(dx, dy);
    // A hand cart is slow, laden slower; a horse team goes at a trot; roads help both.
    const base = CONFIG.people.walkTilesPerSecond * (c.horse ? 1.6 : 0.6) * (c.full > 0.5 && !c.horse ? 0.75 : 1);
    const stepLen = base * dt * sim.trade.roadSpeed(c.x, c.y);
    if (d > stepLen) {
      c.x += (dx / d) * stepLen;
      c.y += (dy / d) * stepLen;
      c.moving = true;
      c.phase += stepLen * 9;
      return;
    }
    c.x = c.tx;
    c.y = c.ty;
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

  private stepCarrier(c: Carrier, dt: number, dawn: boolean, home: [number, number], sites: WorkSite[], hiding = false): void {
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
    const dx = c.tx - c.x;
    const dy = c.ty - c.y;
    const d = Math.hypot(dx, dy);
    // A full load slows you down.
    const stepLen = c.speed * dt * (hiding ? 2.2 : c.carrying ? 0.8 : 1);
    if (d > stepLen) {
      c.x += (dx / d) * stepLen;
      c.y += (dy / d) * stepLen;
      c.moving = true;
      c.phase += stepLen * 9;
      return;
    }
    c.x = c.tx;
    c.y = c.ty;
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
    const own = job === 'farmer' ? fieldTiles(sim, v) : [];
    let list = job === 'farmer' ? (own.length ? own : wt.fields) : wt.woods;
    if (list.length === 0) list = wt.any;
    if (list.length === 0) return [v.x + 0.5 + (Math.random() - 0.5) * 3, v.y + 0.5 + (Math.random() - 0.5) * 3];
    const i = list[Math.floor(Math.random() * list.length)];
    return [(i % w) + 0.2 + Math.random() * 0.6, Math.floor(i / w) + 0.2 + Math.random() * 0.6];
  }

  private homeSpot(sim: Sim, v: Village, a: Actor): [number, number] {
    const n = housesDrawn(sim, v);
    if (n === 0) return [v.x + 0.5, v.y + 0.5];
    const [x, y] = houseSpot(sim, v, a.home % n);
    return [x, y + 0.35];
  }

  /** The house being built: the next free lot in town (or the newest house, when it is being enlarged). */
  siteSpot(sim: Sim, v: Village): [number, number] {
    const n = housesShown(v.huts);
    const newHouse = v.huts % CONFIG.town.hutsPerHouse === 0;
    return houseSpot(sim, v, newHouse ? n : Math.max(0, n - 1));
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
      for (const a of list) this.step(sim, v, a, dt, dawn);
      const cs = this.carriers(v.id);
      if (cs.length > 0) {
        const home = storeSpot(sim, v);
        const sites = workSites(sim, v);
        for (const c of cs) this.stepCarrier(c, dt, dawn, home, sites, this.hiding(v));
      }
      const carts = this.carts(v.id);
      if (carts.length > 0) {
        const home = storeSpot(sim, v);
        const sites = workSites(sim, v);
        for (const c of carts) this.stepCart(sim, c, dt, home, sites, this.hiding(v));
      }
    }
    for (const id of this.byVillage.keys()) if (!alive.has(id)) this.byVillage.delete(id);
    for (const id of this.carriersBy.keys()) if (!alive.has(id)) this.carriersBy.delete(id);
    for (const id of this.cartsBy.keys()) if (!alive.has(id)) this.cartsBy.delete(id);
    for (const id of this.tiles.keys()) if (!alive.has(id)) this.tiles.delete(id);
  }

  /** Match the number of figures, and the jobs they do, to the village. */
  private syncJobs(sim: Sim, v: Village, list: Actor[], perFigure: number, carriers: number): void {
    const p = CONFIG.people;
    // Carriers are drawn on their own, so the rest of the village is that many fewer.
    const count = v.population <= 0 ? 0 : Math.max(CONFIG.view.minCirclesPerVillage, Math.ceil(v.population / perFigure) - carriers);
    while (list.length > count) list.splice(Math.floor(Math.random() * list.length), 1);

    // How many of each job the village needs right now.
    const building = v.buildProgress > 0;
    const builders = building ? Math.max(1, Math.round(count * CONFIG.huts.builderShare)) : 0;
    const workers = Math.round(count * CONFIG.economy.workingShare);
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
        child: Math.random() < p.childShare,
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
  }

  private pickTarget(sim: Sim, v: Village, a: Actor): void {
    let t: [number, number];
    switch (a.state) {
      case 'toWork':
        t = a.job === 'builder' ? this.siteSpot(sim, v) : this.workSpot(sim, v, a.job);
        if (a.job === 'builder') t = [t[0] + (Math.random() - 0.5) * 0.7, t[1] + 0.35 + Math.random() * 0.2];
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

    const dx = a.tx - a.x;
    const dy = a.ty - a.y;
    const d = Math.hypot(dx, dy);
    const stepLen = a.speed * dt * (a.child ? 0.8 : 1) * (hiding ? 2.2 : 1);
    if (d > stepLen) {
      a.x += (dx / d) * stepLen;
      a.y += (dy / d) * stepLen;
      a.moving = true;
      a.phase += stepLen * 9;
      if (Math.abs(dx) > 0.01) a.face = dx > 0 ? 1 : -1;
      return;
    }

    // Arrived.
    a.x = a.tx;
    a.y = a.ty;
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
      case 'wander':
        a.timer = 1 + Math.random() * 3;
        this.pickTarget(sim, v, a);
        break;
      case 'atHome':
        break;
    }
  }
}
