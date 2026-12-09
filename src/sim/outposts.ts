// Outposts: camps a village sets up away from home to get what its own land lacks.
//
// A village with no forest of its own (or a nation with no iron) sends out a
// few scouts. They search the land around for the nearest unclaimed forest or
// ore, walk there and back, and if they found something the village sets up
// a logging camp or a mine there. A few of its people live at the camp and
// send what they cut or dig home each month, less the further it is. A camp
// is open to attack: enemy soldiers who come upon it burn it, unless the
// village has put a palisade round it, which takes them some months to break.

import { CONFIG } from '../config';
import type { Point, Sim, Village } from './sim';
import type { Ore } from './resources';
import { Tile } from './tiles';
import { walkable } from './world';

export type OutpostKind = 'wood' | Ore;

export interface Outpost {
  id: number;
  civId: number;
  homeId: number;
  kind: OutpostKind;
  x: number;
  y: number;
  /** The deposit being mined (0 for a logging camp). */
  depositId: number;
  /** People working there. */
  workers: number;
  /** A palisade round the camp. */
  walled: boolean;
  /** Months enemy soldiers have spent breaking into a walled camp. */
  siege: number;
  foundedTick: number;
}

export interface Scouts {
  id: number;
  civId: number;
  homeId: number;
  /** What they are looking for, or 'explore': just to see what lies out there. */
  kind: OutpostKind | 'explore';
  x: number;
  y: number;
  path: Point[];
  /** What they found (null while still looking or if nothing). */
  site: { x: number; y: number; depositId: number } | null;
  /** The way out, to walk back along. */
  way: Point[];
  /** Walking out to the site, or home to tell of it. */
  leg: 'out' | 'home';
}

export class OutpostSystem {
  outposts: Outpost[] = [];
  scouts: Scouts[] = [];
  private nextId = 1;
  /** Village id -> tick it may next send scouts. */
  private nextScouting = new Map<number, number>();

  constructor(private sim: Sim) {}

  of(v: Village): Outpost[] {
    return this.outposts.filter((o) => o.homeId === v.id);
  }

  /** What a village most needs from beyond its own land, if anything. */
  private need(v: Village): OutpostKind | null {
    const sim = this.sim;
    const o = CONFIG.outposts;
    // With the near woods gone, a timber camp further out; a big town keeps several.
    const woodCamps = this.of(v).filter((p) => p.kind === 'wood').length;
    if (sim.resources.forestOf(v) < o.nearForestBelow && v.store.wood < o.woodLowBelow + v.population * o.woodLowPerPerson && woodCamps < 1 + Math.floor(v.population / o.peoplePerWoodCamp)) return 'wood';
    // A nation that can work metal but has no iron of its own looks for some.
    const civ = sim.civ(v.civId);
    if (civ && civ.capitalId === v.id && sim.tech.knows(v.civId, 'mining')) {
      const has = sim.villagesOf(v.civId).some((w) => sim.resources.depositsOf(w).some((d) => d.kind === 'iron') || this.of(w).some((p) => p.kind === 'iron'));
      if (!has) return 'iron';
    }
    if (sim.resources.depositsOf(v).every((d) => d.kind !== 'stone') && sim.tech.knows(v.civId, 'masonry') && !this.of(v).some((p) => p.kind === 'stone') && v.population >= o.stoneFromPeople) return 'stone';
    return null;
  }

  /** Once a year: villages short of something send scouts; camps get walls. */
  yearly(): void {
    const sim = this.sim;
    const o = CONFIG.outposts;
    for (const v of sim.villages) {
      if (v.population < o.minPeople) continue;
      if ((this.nextScouting.get(v.id) ?? 0) > sim.tick) continue;
      if (this.scouts.some((s) => s.homeId === v.id)) continue;
      if (this.of(v).length >= o.maxPerVillage) continue;
      const kind = this.need(v);
      if (!kind) continue;
      this.nextScouting.set(v.id, sim.tick + o.scoutEveryYears * CONFIG.time.ticksPerYear);
      const found = this.search(v, kind);
      // Off they go, whether or not there is anything out there to find.
      const path = found ? found.path : this.wander(v);
      if (path.length === 0) continue;
      this.scouts.push({ id: this.nextId++, civId: v.civId, homeId: v.id, kind, x: v.x + 0.5, y: v.y + 0.5, path, way: [...path], site: found ? found.site : null, leg: 'out' });
    }
    // Now and then a capital sends explorers out just to see what lies beyond its lands.
    for (const civ of sim.livingCivs()) {
      const cap = sim.village(civ.capitalId);
      if (!cap || cap.population < o.minPeople || this.scouts.some((s) => s.homeId === cap.id)) continue;
      if (!sim.rng.chance(CONFIG.discovery.exploreChancePerYear)) continue;
      const path = this.wander(cap, 1.6);
      if (path.length > 4) this.scouts.push({ id: this.nextId++, civId: civ.id, homeId: cap.id, kind: 'explore', x: cap.x + 0.5, y: cap.y + 0.5, path, way: [...path], site: null, leg: 'out' });
    }
    // Camps of a village with wood to spare get a palisade.
    for (const p of this.outposts) {
      const home = sim.village(p.homeId);
      if (!home || p.walled || !sim.tech.knows(p.civId, 'palisades') || home.store.wood < o.wallWood + 5) continue;
      if (sim.tick - p.foundedTick < o.wallAfterYears * CONFIG.time.ticksPerYear) continue;
      home.store.wood -= o.wallWood;
      p.walled = true;
    }
  }

  /** Each month: scouts walk, camps send home what they make, and enemies burn camps they find. */
  monthly(): void {
    const sim = this.sim;
    const o = CONFIG.outposts;
    const months = CONFIG.time.ticksPerYear;
    // Scouts.
    for (const s of [...this.scouts]) {
      let budget = o.scoutTilesPerMonth;
      while (budget > 0 && s.path.length > 0) {
        const n = s.path[0];
        const tx = n.x + 0.5;
        const ty = n.y + 0.5;
        const d = Math.hypot(tx - s.x, ty - s.y);
        if (d <= budget) {
          s.x = tx;
          s.y = ty;
          s.path.shift();
          budget -= d;
        } else {
          s.x += ((tx - s.x) / d) * budget;
          s.y += ((ty - s.y) / d) * budget;
          budget = 0;
        }
      }
      if (s.path.length > 0) continue;
      const home = sim.village(s.homeId);
      if (!home) {
        this.scouts = this.scouts.filter((x) => x !== s);
        continue;
      }
      if (s.leg === 'out') {
        s.leg = 'home';
        s.path = [...s.way].reverse().slice(1);
        s.path.push({ x: home.x, y: home.y });
        if (s.site) {
          const d = s.site.depositId ? sim.resources.deposit(s.site.depositId) : undefined;
          if (d) d.found = true;
        }
        continue;
      }
      // Home again with news.
      this.scouts = this.scouts.filter((x) => x !== s);
      if (!s.site || s.kind === 'explore') continue;
      this.found(home, s.kind, s.site);
    }

    for (const p of [...this.outposts]) {
      const home = sim.village(p.homeId);
      // Lost: the village is gone or changed hands, or someone else settled the land.
      const owner = sim.owner[p.y * sim.world.width + p.x];
      if (!home || home.civId !== p.civId || (owner !== 0 && owner !== home.id)) {
        this.outposts = this.outposts.filter((x) => x !== p);
        continue;
      }
      // Enemy soldiers who find a camp burn it (a walled one holds out a while).
      const raiderList = sim.war.soldiers.filter((s) => sim.war.isFoe(p.civId, s.civId) && s.hp > 0 && Math.hypot(s.x - p.x - 0.5, s.y - p.y - 0.5) < o.raidTiles);
      const foe = raiderList[0]?.civId ?? null;
      const raiders = raiderList.filter((s) => s.hp > 0 && Math.hypot(s.x - p.x - 0.5, s.y - p.y - 0.5) < o.raidTiles).length;
      if (raiders > 0) {
        p.siege += raiders;
        if (!p.walled || p.siege >= o.walledHolds) {
          this.outposts = this.outposts.filter((x) => x !== p);
          home.population = Math.max(1, home.population - Math.ceil(p.workers / 2));
          sim.emit({ kind: 'outpostBurned', tick: sim.tick, villageName: home.name, raider: sim.civ(foe!)?.name ?? '?', what: p.kind });
          continue;
        }
      } else p.siege = Math.max(0, p.siege - 1);
      // What the camp makes, less what is lost carting it home over a long way.
      const dist = Math.hypot(p.x - home.x, p.y - home.y);
      const carried = Math.max(0.3, 1 - dist / o.carryFalloffTiles);
      const r = CONFIG.resources;
      if (p.kind === 'wood') {
        // The woods round the camp, nearest first; once they are cut bare the camp is given up.
        const W = sim.world.width;
        const woods: number[] = [];
        for (let dy = -o.campReach; dy <= o.campReach; dy++) {
          for (let dx = -o.campReach; dx <= o.campReach; dx++) {
            const tx = p.x + dx;
            const ty = p.y + dy;
            if (tx < 0 || ty < 0 || tx >= W || ty >= sim.world.height) continue;
            const i = ty * W + tx;
            if (sim.world.tiles[i] === Tile.Forest && (sim.owner[i] === 0 || sim.owner[i] === home.id)) woods.push(i);
          }
        }
        if (woods.length === 0) {
          this.outposts = this.outposts.filter((x) => x !== p);
          sim.emit({ kind: 'outpostSpent', tick: sim.tick, villageName: home.name });
          continue;
        }
        const cut = (p.workers * r.yieldPerWorker.wood * (1 - home.alarm)) / months;
        sim.resources.fell(woods, p.x, p.y, cut);
        home.store.wood = Math.min(sim.resources.cap(home, 'wood'), home.store.wood + cut * carried);
      } else {
        const d = sim.resources.deposit(p.depositId);
        if (!d || d.spentTick >= 0) {
          this.outposts = this.outposts.filter((x) => x !== p);
          continue;
        }
        const dug = Math.min(d.amount, (p.workers * r.yieldPerWorker[p.kind]) / months);
        d.amount -= dug;
        home.store[p.kind] = Math.min(sim.resources.cap(home, p.kind), home.store[p.kind] + dug * carried);
        if (d.amount <= 0.001) {
          d.amount = 0;
          d.spentTick = sim.tick;
          sim.resources.version++;
        }
      }
    }
  }

  private found(home: Village, kind: OutpostKind, site: { x: number; y: number; depositId: number }): void {
    const sim = this.sim;
    const o = CONFIG.outposts;
    if (this.outposts.some((p) => p.x === site.x && p.y === site.y)) return;
    if (home.coins < o.costCoins || home.population < o.minPeople) return;
    home.coins -= o.costCoins;
    // A timber camp for a big town takes more hands.
    const workers = Math.min(kind === 'wood' ? o.workers + Math.floor(home.population * o.woodWorkersPerPerson) : o.workers, Math.floor(home.population * 0.1));
    this.outposts.push({ id: this.nextId++, civId: home.civId, homeId: home.id, kind, x: site.x, y: site.y, depositId: site.depositId, workers, walled: false, siege: 0, foundedTick: sim.tick });
    sim.emit({ kind: 'outpostFounded', tick: sim.tick, villageName: home.name, what: kind, tiles: Math.round(Math.hypot(site.x - home.x, site.y - home.y)) });
  }

  /** The nearest unclaimed forest, or deposit of an ore, within reach on foot. */
  private search(v: Village, kind: OutpostKind): { site: { x: number; y: number; depositId: number }; path: Point[] } | null {
    const sim = this.sim;
    const W = sim.world.width;
    const max = CONFIG.outposts.searchTiles;
    const ore = kind === 'wood' ? null : new Map(sim.resources.deposits.filter((d) => d.kind === kind && d.spentTick < 0).map((d) => [d.y * W + d.x, d.id]));
    const start = v.y * W + v.x;
    const prev = new Map<number, number>([[start, -1]]);
    const steps = new Map<number, number>([[start, 0]]);
    const q = [start];
    for (let k = 0; k < q.length; k++) {
      const i = q[k];
      const x = i % W;
      const y = (i - x) / W;
      const d = steps.get(i)!;
      if (i !== start && sim.owner[i] === 0 && !sim.nearForeign(v.civId, i) && !this.outposts.some((p) => p.y * W + p.x === i)) {
        const hit = kind === 'wood' ? sim.world.tiles[i] === Tile.Forest : ore!.has(i);
        if (hit) {
          const path: Point[] = [];
          for (let j = i; j !== start && j !== -1; j = prev.get(j)!) path.unshift({ x: j % W, y: Math.floor(j / W) });
          return { site: { x, y, depositId: ore ? ore.get(i)! : 0 }, path };
        }
      }
      if (d >= max) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (!walkable(sim.world, nx, ny)) continue;
        const n = ny * W + nx;
        if (prev.has(n)) continue;
        prev.set(n, i);
        steps.set(n, d + 1);
        q.push(n);
      }
    }
    return null;
  }

  /** Nothing within reach: the scouts still go out a way and come back empty-handed. */
  private wander(v: Village, far = 0.6): Point[] {
    const a = this.sim.rng.next() * Math.PI * 2;
    const r = CONFIG.outposts.searchTiles * far;
    const out: Point[] = [];
    for (let k = 1; k <= r; k++) {
      const x = Math.round(v.x + Math.cos(a) * k);
      const y = Math.round(v.y + Math.sin(a) * k);
      if (!walkable(this.sim.world, x, y)) break;
      out.push({ x, y });
    }
    return out;
  }

  forgetVillage(id: number): void {
    this.outposts = this.outposts.filter((p) => p.homeId !== id);
    this.scouts = this.scouts.filter((s) => s.homeId !== id);
    this.nextScouting.delete(id);
  }
}
