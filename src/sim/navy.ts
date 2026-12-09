// Fleets: troop ships that carry an army over the sea, and warships that fight
// for control of it.
//
// A people can only make war on a town across the water once it has a
// shipyard and knows Navigation. Its army gathers at the port, where troop
// ships are built from the yard's wood. The ships sail to a beach near the
// enemy town, put the soldiers ashore, and shuttle back and forth: more
// soldiers out, and food to a camp on the beach, and the wounded and the
// beaten home. Warships sail with them. A people with a shipyard of its own
// builds warships to meet them, and ships that meet at sea fight: a sunk troop
// ship drowns everyone aboard. Pure logic: no drawing, no browser code.

import { CONFIG } from '../config';
import type { Point, Sim, Village } from './sim';
import type { Soldier, War } from './war';
import { walkable } from './world';
import { Tile } from './tiles';
import type { Walker } from './nav';
import { alongTrail } from './nav';

/** Sailors and marines put ashore from a warship to plunder a town on the coast, and run back with what they carry. */
export interface Raiders extends Walker {
  id: number;
  shipId: number;
  civId: number;
  targetId: number;
  prevX: number;
  prevY: number;
  men: number;
  loot: Record<string, number>;
  phase: 'in' | 'out';
  landX: number;
  landY: number;
  substeps: number;
}

/** A ship on the slipway: paid for, and built a month's work at a time. */
export interface ShipOrder {
  civId: number;
  yardId: number;
  kind: 'transport' | 'warship';
  left: number;
}

export interface Ship {
  id: number;
  civId: number;
  warId: number;
  kind: 'transport' | 'warship';
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  hp: number;
  /** Water tiles to sail along, and how far along it the ship is. */
  path: Point[];
  step: number;
  /**
   * load: in port taking men aboard; out: to the beach; back: home to port; patrol: a defender's warship;
   * blockade: lying off an enemy port; raid: off an enemy shore with men ashore; home: making for a home
   * port to take on food; moored: in a home harbour, under the archers' cover.
   */
  task: 'load' | 'out' | 'back' | 'patrol' | 'blockade' | 'raid' | 'home' | 'moored';
  /** A blockading or raiding warship: the enemy town it lies off. */
  targetId?: number;
  /** The port it belongs to and ties up at. */
  homeId: number;
  /** Sailors and marines aboard (taken from the town's people, and given back when it is laid up). */
  crew: number;
  /** Food for the crew. */
  stores: number;
  /** What it carries home, by good (no more than its hold takes). */
  cargo: Record<string, number>;
  /** A raid: the water it anchors in, the beach the raiders land on, and whether they are ashore. */
  raid?: { seaX: number; seaY: number; landX: number; landY: number; landed: boolean };
  /** Where a blockader keeps station: out of bowshot of the harbour. */
  station?: Point;
  /** Sent in against the ships in an enemy harbour, under its archers. */
  assault?: boolean;
  /** Soldiers aboard, by id. */
  aboard: number[];
  /** Food aboard for the camp on the beach. */
  food: number;
  /** Months spent in port waiting for a full load. */
  waited: number;
  /** Ship it is fighting this substep, for drawing. */
  foeId: number | null;
  lastStrike: number;
  lastHit: number;
}

/** How a war over the water is fought: from which port, and to which beach. */
export interface SeaPlan {
  warId: number;
  portId: number;
  /** The land tile where the army comes ashore, and the water tile off it. */
  landX: number;
  landY: number;
  seaX: number;
  seaY: number;
  /** Food landed at the beach camp, for the army ashore. */
  depot: number;
  /** The fleet has been built. */
  built: boolean;
  /** Months spent waiting for wood to build it. */
  waited: number;
  /** Months the army ashore has waited for ships to take it home, after the war. */
  stranded: number;
}

const DIRS8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

export class NavySystem {
  ships: Ship[] = [];
  raiders: Raiders[] = [];
  orders: ShipOrder[] = [];
  plans = new Map<number, SeaPlan>();
  private nextId = 1;
  /** Land tiles labelled by the stretch of land they are on (-1 for water and mountains). */
  private land: Int32Array | null = null;
  private landFor: unknown = null;
  /** Sea battles already written in the Chronicle, by war. */
  private battleTold = new Set<number>();
  /** Defenders who have put warships to sea, by war. */
  private defended = new Set<number>();

  constructor(private sim: Sim) {}

  // ---------------------------------------------------------------- the lie of the land

  /** Which stretch of land a tile is on, so an army knows what it can walk to. -1 off land. */
  landId(x: number, y: number): number {
    const world = this.sim.world;
    if (!this.land || this.landFor !== world.tiles) this.labelLand();
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= world.width || ty >= world.height) return -1;
    return this.land![ty * world.width + tx];
  }

  /** The land a village stands on. */
  landOf(v: Village): number {
    return this.landId(v.x, v.y);
  }

  private labelLand(): void {
    const { width: W, height: H } = this.sim.world;
    const land = new Int32Array(W * H).fill(-1);
    let next = 0;
    for (let i = 0; i < W * H; i++) {
      if (land[i] >= 0 || !walkable(this.sim.world, i % W, Math.floor(i / W))) continue;
      const id = next++;
      land[i] = id;
      const queue = [i];
      for (let qi = 0; qi < queue.length; qi++) {
        const j = queue[qi];
        const x = j % W;
        const y = Math.floor(j / W);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const k = ny * W + nx;
          if (land[k] >= 0 || !walkable(this.sim.world, nx, ny)) continue;
          land[k] = id;
          queue.push(k);
        }
      }
    }
    this.land = land;
    this.landFor = this.sim.world.tiles;
  }

  private water(x: number, y: number): boolean {
    const { width: W, height: H } = this.sim.world;
    if (x < 0 || y < 0 || x >= W || y >= H) return false;
    return this.sim.world.tiles[y * W + x] === Tile.Water;
  }

  /** Does this village put ships to sea? */
  sails(v: Village): boolean {
    return this.sim.trade.sails(v);
  }

  /** Size of the stretch of water each water tile belongs to (0 for land). */
  private seaSize: Int32Array | null = null;
  private seaFor: unknown = null;
  private harbours = new Map<number, { x: number; y: number; at: Point | null }>();

  private seaSizeAt(x: number, y: number): number {
    const { width: W, height: H } = this.sim.world;
    if (!this.seaSize || this.seaFor !== this.sim.world.tiles) {
      const size = new Int32Array(W * H);
      const id = new Int32Array(W * H).fill(-1);
      const sizes: number[] = [];
      for (let i = 0; i < W * H; i++) {
        if (id[i] >= 0 || this.sim.world.tiles[i] !== Tile.Water) continue;
        const k = sizes.length;
        const q = [i];
        id[i] = k;
        for (let qi = 0; qi < q.length; qi++) {
          const j = q[qi];
          const jx = j % W;
          const jy = (j - jx) / W;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = jx + dx;
            const ny = jy + dy;
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            const n = ny * W + nx;
            if (id[n] >= 0 || this.sim.world.tiles[n] !== Tile.Water) continue;
            id[n] = k;
            q.push(n);
          }
        }
        sizes.push(q.length);
      }
      for (let i = 0; i < W * H; i++) if (id[i] >= 0) size[i] = sizes[id[i]];
      this.seaSize = size;
      this.seaFor = this.sim.world.tiles;
    }
    if (x < 0 || y < 0 || x >= W || y >= H) return 0;
    return this.seaSize[y * W + x];
  }

  /** The water nearest a coastal village, where its ships tie up: open water, not a pond in the town. */
  harbour(v: Village): Point | null {
    const c = this.harbours.get(v.id);
    if (c && c.x === v.x && c.y === v.y && this.seaFor === this.sim.world.tiles) return c.at;
    let best: Point | null = null;
    let bestD = Infinity;
    const r = 5;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = v.x + dx;
        const y = v.y + dy;
        if (!this.water(x, y) || this.seaSizeAt(x, y) < CONFIG.navy.harbourMinWater) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = { x, y };
        }
      }
    }
    this.harbours.set(v.id, { x: v.x, y: v.y, at: best });
    return best;
  }

  /**
   * Plan a crossing: from this people's nearest port, a sea route to a beach
   * on the target's land, a few days' march from the town. Null if no port of
   * theirs can reach it by water.
   */
  planCrossing(civId: number, target: Village): Omit<SeaPlan, 'warId'> | null {
    const sim = this.sim;
    const ports = sim.villagesOf(civId).filter((v) => this.sails(v)).sort((a, b) => Math.hypot(a.x - target.x, a.y - target.y) - Math.hypot(b.x - target.x, b.y - target.y));
    const goalLand = this.landOf(target);
    for (const port of ports.slice(0, 3)) {
      const h = this.harbour(port);
      if (!h) continue;
      const found = this.searchWater(h, (x, y) => {
        for (const [dx, dy] of DIRS8) {
          if (this.landId(x + dx, y + dy) === goalLand) return true;
        }
        return false;
      }, (x, y) => {
        let best = Infinity;
        for (const [dx, dy] of DIRS8) if (this.landId(x + dx, y + dy) === goalLand) best = Math.min(best, Math.hypot(x + dx - target.x, y + dy - target.y));
        // Not right under the walls: a beach a little way off, out of bowshot.
        return best < CONFIG.navy.beachMinTiles ? CONFIG.navy.beachMinTiles * 2 - best : best;
      });
      if (!found) continue;
      // The land tile off this water tile nearest the town.
      let lx = -1;
      let ly = -1;
      let bd = Infinity;
      for (const [dx, dy] of DIRS8) {
        const x = found.x + dx;
        const y = found.y + dy;
        if (this.landId(x, y) !== goalLand) continue;
        const d = Math.hypot(x - target.x, y - target.y);
        if (d < bd) {
          bd = d;
          lx = x;
          ly = y;
        }
      }
      return { portId: port.id, landX: lx, landY: ly, seaX: found.x, seaY: found.y, depot: 0, built: false, waited: 0, stranded: 0 };
    }
    return null;
  }

  /**
   * Search the water from a start tile. With `score`, returns the best tile
   * (lowest score) among those `goal` accepts; the sea distance adds a little.
   */
  private searchWater(start: Point, goal: (x: number, y: number) => boolean, score: (x: number, y: number) => number): Point | null {
    const { width: W } = this.sim.world;
    const seen = new Map<number, number>([[start.y * W + start.x, 0]]);
    const queue = [start.y * W + start.x];
    let best: Point | null = null;
    let bestS = Infinity;
    for (let qi = 0; qi < queue.length; qi++) {
      const i = queue[qi];
      const x = i % W;
      const y = Math.floor(i / W);
      const steps = seen.get(i)!;
      if (goal(x, y)) {
        const s = score(x, y) + steps * 0.05;
        if (s < bestS) {
          bestS = s;
          best = { x, y };
        }
      }
      for (const [dx, dy] of DIRS8) {
        const nx = x + dx;
        const ny = y + dy;
        if (!this.water(nx, ny)) continue;
        if (dx && dy && (!this.water(x + dx, y) || !this.water(x, y + dy))) continue;
        const ni = ny * W + nx;
        if (seen.has(ni)) continue;
        seen.set(ni, steps + 1);
        queue.push(ni);
      }
    }
    return best;
  }

  /** A sea route between two water tiles, or null. */
  sailPath(from: Point, to: Point): Point[] | null {
    const { width: W } = this.sim.world;
    const start = from.y * W + from.x;
    const goal = to.y * W + to.x;
    const prev = new Map<number, number>([[start, -1]]);
    const queue = [start];
    for (let qi = 0; qi < queue.length; qi++) {
      const i = queue[qi];
      if (i === goal) break;
      const x = i % W;
      const y = Math.floor(i / W);
      for (const [dx, dy] of DIRS8) {
        const nx = x + dx;
        const ny = y + dy;
        if (!this.water(nx, ny)) continue;
        if (dx && dy && (!this.water(x + dx, y) || !this.water(x, y + dy))) continue;
        const ni = ny * W + nx;
        if (prev.has(ni)) continue;
        prev.set(ni, i);
        queue.push(ni);
      }
    }
    if (!prev.has(goal)) return null;
    const tiles: number[] = [];
    for (let i = goal; i !== -1; i = prev.get(i)!) tiles.push(i);
    tiles.reverse();
    return tiles.map((i) => ({ x: (i % W) + 0.5, y: Math.floor(i / W) + 0.5 }));
  }

  // ---------------------------------------------------------------- wars over the water

  /** A war across the sea has been declared: remember its plan. */
  begin(war: War, plan: Omit<SeaPlan, 'warId'>): void {
    this.plans.set(war.id, { ...plan, warId: war.id });
  }

  planOf(warId: number): SeaPlan | undefined {
    return this.plans.get(warId);
  }

  /** The beach camp as a point to march to. */
  beach(plan: SeaPlan): Point {
    return { x: plan.landX + 0.5, y: plan.landY + 0.5 };
  }

  shipOf(id: number): Ship | undefined {
    return this.ships.find((s) => s.id === id);
  }

  /** Is this soldier on the far shore from the war's port, or still at home? */
  ashore(s: Soldier, plan: SeaPlan): boolean {
    const port = this.sim.village(plan.portId);
    return !port || this.landId(s.x, s.y) !== this.landOf(port);
  }

  private pay(v: Village, wood: number, coins: number, wool = 0): boolean {
    const sim = this.sim;
    const civ = sim.civ(v.civId);
    const capital = civ ? sim.village(civ.capitalId) : undefined;
    const woodHave = v.store.wood + (capital && capital !== v ? capital.store.wood : 0);
    const coinsHave = v.coins + (civ?.treasury ?? 0);
    // Sails are woven from wool: from the yard's own stores first, then any town of the nation sends it.
    const towns = [v, ...sim.villagesOf(v.civId).filter((o) => o !== v)];
    const woolHave = towns.reduce((n, o) => n + o.store.wool, 0);
    // Short of wool, a nation with a market buys sailcloth from the merchants, dearly.
    const market = towns.some((o) => sim.buildings.has(o, 'market'));
    const woolShort = Math.max(0, wool - woolHave);
    if (woolShort > 0 && !market) return false;
    coins += woolShort * CONFIG.navy.sailclothPrice;
    if (woodHave < wood || coinsHave < coins) return false;
    let need = wool - woolShort;
    for (const o of towns) {
      if (need <= 0) break;
      const take = Math.min(o.store.wool, need);
      o.store.wool -= take;
      need -= take;
    }
    const fromHere = Math.min(v.store.wood, wood);
    v.store.wood -= fromHere;
    if (capital && capital !== v) capital.store.wood -= wood - fromHere;
    const c1 = Math.min(civ?.treasury ?? 0, coins);
    if (civ) civ.treasury = Math.max(0, civ.treasury - c1);
    v.coins = Math.max(0, v.coins - (coins - c1));
    return true;
  }

  /** Food one sailor eats in a month. */
  private eats(): number {
    return CONFIG.economy.foodEatenPerPerson / 12;
  }

  private launch(civId: number, warId: number, kind: Ship['kind'], port: Village, task: Ship['task']): Ship | null {
    const h = this.harbour(port);
    if (!h) return null;
    const n = CONFIG.navy;
    // A ship needs its crew, from the port's people, and food for them.
    const crew = n.crew[kind];
    if (port.population < crew + n.crewLeaves) return null;
    port.population -= crew;
    const stores = Math.min(port.food, crew * this.eats() * n.foodMonths);
    port.food -= stores;
    const ship: Ship = {
      id: this.nextId++,
      civId,
      warId,
      kind,
      x: h.x + 0.5,
      y: h.y + 0.5,
      prevX: h.x + 0.5,
      prevY: h.y + 0.5,
      hp: kind === 'warship' ? n.warshipHp : n.transportHp,
      path: [],
      step: 0,
      task,
      homeId: port.id,
      crew,
      stores,
      cargo: {},
      aboard: [],
      food: 0,
      waited: 0,
      foeId: null,
      lastStrike: -99,
      lastHit: -99,
    };
    this.ships.push(ship);
    return ship;
  }

  /** Once a month: build fleets, load, sail, land, and bring the army home after the war. */
  monthly(): void {
    const sim = this.sim;
    const n = CONFIG.navy;
    for (const ship of this.ships) {
      ship.prevX = ship.x;
      ship.prevY = ship.y;
    }
    for (const plan of this.plans.values()) {
      const war = sim.war.wars.find((w) => w.id === plan.warId);
      const port = sim.village(plan.portId);
      if (!war || !port || port.civId !== war.attackerId) {
        // The port fell or the war is forgotten: the ships have nowhere to go.
        if (war && !war.over && sim.tick >= war.marchTick) sim.war.callOff(war, 'truce');
        this.endPlan(plan, true);
        continue;
      }
      if (!war.over && !plan.built && sim.tick >= war.marchTick) this.buildFleet(war, plan, port);
      if (!war.over) this.defend(war, plan);
      this.loadAndSail(war, plan, port);
      // After the war, wait for the army ashore to come home, then lay the ships up.
      if (war.over) {
        const abroad = sim.war.soldiers.filter((s) => s.warId === war.id && s.civId === war.attackerId && s.aboard === undefined && this.ashore(s, plan));
        const atSea = this.ships.some((s) => s.warId === war.id && s.civId === war.attackerId && s.aboard.length > 0);
        if (abroad.length === 0 && !atSea) this.endPlan(plan, false);
        else if (!this.ships.some((s) => s.warId === war.id && s.civId === war.attackerId && s.kind === 'transport')) {
          // No ships left to take them home: they settle where they are, or are lost.
          plan.stranded++;
          if (plan.stranded >= n.strandedMonths) {
            for (const s of abroad) this.strand(s);
            this.endPlan(plan, false);
          }
        }
      }
    }
    this.supply();
    this.shipyards();
    this.fleets();
    this.warDuty();
    // Ships whose war is over make for home and tie up (a raider waits for its men ashore first).
    for (const ship of this.ships) {
      if (ship.task !== 'patrol' && ship.task !== 'blockade' && ship.task !== 'raid') continue;
      const war = sim.war.wars.find((w) => w.id === ship.warId);
      if (war && !war.over) continue;
      if (ship.task === 'raid' && ship.raid?.landed) continue;
      this.sendHome(ship);
    }
    this.ships = this.ships.filter((s) => s.hp > 0);
  }

  /** A soldier left on a far shore with no ship home joins a town of their own people there, or is lost to the wilds. */
  private strand(s: Soldier): void {
    const sim = this.sim;
    const land = this.landId(s.x, s.y);
    const own = sim.villagesOf(s.civId).find((v) => this.landOf(v) === land);
    if (own) own.population++;
    // No town of theirs there: they wander, looking for somewhere to live.
    else sim.leavers.wander(s.civId, s.homeId, s.x, s.y, 1);
    s.hp = -999;
  }

  private endPlan(plan: SeaPlan, sinkAll: boolean): void {
    for (const ship of this.ships) {
      if (ship.warId !== plan.warId || (ship.task !== 'load' && ship.task !== 'out' && ship.task !== 'back')) continue;
      const port = this.sim.village(plan.portId);
      for (const id of ship.aboard) {
        const so = this.sim.war.soldiers.find((s) => s.id === id);
        if (!so) continue;
        so.aboard = undefined;
        // Laid up with men still aboard: they go ashore at the home port, or are lost if it is gone.
        if (sinkAll || !port) so.hp = 0;
        else {
          so.x = so.prevX = port.x + 0.5;
          so.y = so.prevY = port.y + 0.5;
        }
      }
      ship.aboard = [];
      if (sinkAll) {
        ship.hp = 0;
        continue;
      }
      // Troop ships are laid up: crews home, half their timber back to the yard. Warships rejoin the fleet.
      if (ship.kind === 'warship') this.sendHome(ship);
      else this.layUp(ship, true);
    }
    this.plans.delete(plan.warId);
  }

  /** A ship is laid up in port: its crew go ashore to live in the town again, with the food and goods aboard. */
  private layUp(ship: Ship, refund: boolean): void {
    const home = this.sim.village(ship.homeId);
    if (home && home.civId === ship.civId) {
      home.population += ship.crew;
      home.food += ship.stores;
      this.unload(ship, home);
      if (refund) home.store.wood += (ship.kind === 'warship' ? CONFIG.navy.warshipWood : CONFIG.navy.transportWood) * 0.5;
    } else this.crewAshore(ship);
    ship.crew = 0;
    ship.stores = 0;
    ship.hp = 0;
  }

  /** What a ship carries home goes into the port's stores, and coin to the treasury. */
  private unload(ship: Ship, v: Village): void {
    const sim = this.sim;
    const civ = sim.civ(ship.civId);
    for (const [g, n] of Object.entries(ship.cargo)) {
      if (n <= 0) continue;
      if (g === 'coins') {
        if (civ) civ.treasury += n;
        else v.coins += n;
      } else if (g === 'food') v.food += n;
      else if (g.startsWith('kit:')) {
        // Weapons and armour carried off: into the port's armoury.
        const kit = sim.war.kit(v) as Record<string, number>;
        const k = g.slice(4);
        kit[k] = (kit[k] ?? 0) + n;
      } else (v.store as Record<string, number>)[g] = Math.min(sim.resources.cap(v, g as never), ((v.store as Record<string, number>)[g] ?? 0) + n);
    }
    ship.cargo = {};
  }

  /** Weight of what a ship has in its hold. */
  private held(ship: Ship): number {
    const W = CONFIG.war.sack.weight as Record<string, number>;
    let n = 0;
    for (const [g, m] of Object.entries(ship.cargo)) n += m * (W[g] ?? 1);
    return n;
  }

  /** The nation's port a ship is lying in, if it is in one. */
  private portAt(ship: Ship): Village | null {
    for (const v of this.sim.villagesOf(ship.civId)) {
      if (Math.abs(v.x - ship.x) > 7 || Math.abs(v.y - ship.y) > 7) continue;
      const h = this.harbour(v);
      if (h && Math.hypot(h.x + 0.5 - ship.x, h.y + 0.5 - ship.y) < 1.8) return v;
    }
    return null;
  }

  /** Send a ship home to tie up: to its own port, or the nearest of its nation's it can sail to. Laid up where it is if there is none. */
  private sendHome(ship: Ship): void {
    const sim = this.sim;
    ship.assault = false;
    ship.station = undefined;
    ship.raid = undefined;
    ship.targetId = undefined;
    const ports = sim.villagesOf(ship.civId).filter((v) => this.harbour(v) && (sim.buildings.has(v, 'shipyard') || v.id === ship.homeId));
    ports.sort((a, b) => (a.id === ship.homeId ? -1 : 0) - (b.id === ship.homeId ? -1 : 0) || Math.hypot(a.x - ship.x, a.y - ship.y) - Math.hypot(b.x - ship.x, b.y - ship.y));
    for (const v of ports.slice(0, 3)) {
      const h = this.harbour(v)!;
      const path = this.sailPath({ x: Math.floor(ship.x), y: Math.floor(ship.y) }, h);
      if (!path) continue;
      ship.homeId = v.id;
      ship.path = path;
      ship.step = 0;
      ship.task = 'home';
      return;
    }
    // Nowhere to go: the crew bring her into the nearest shore and go ashore to find a new home.
    this.crewAshore(ship);
    ship.crew = 0;
    ship.hp = 0;
  }

  /** The crew of a ship with no home port take what food is aboard and go ashore on the nearest land as wanderers. */
  private crewAshore(ship: Ship): void {
    if (ship.crew <= 0) return;
    let best: Point | null = null;
    let bd = Infinity;
    for (let dy = -8; dy <= 8; dy++) for (let dx = -8; dx <= 8; dx++) {
      const x = Math.floor(ship.x) + dx;
      const y = Math.floor(ship.y) + dy;
      if (this.landId(x, y) < 0) continue;
      const d = dx * dx + dy * dy;
      if (d < bd) {
        bd = d;
        best = { x, y };
      }
    }
    // (Far out at sea with no land in sight, she goes down with them.)
    if (best) this.sim.leavers.wander(ship.civId, ship.homeId, best.x + 0.5, best.y + 0.5, ship.crew, ship.stores);
    ship.crew = 0;
    ship.stores = 0;
  }

  /**
   * Once a month: crews eat. In a home port a ship takes on food; at sea it lives on what is aboard, and makes
   * for home when that runs low. With none left the crew starve and desert, and an empty ship is lost.
   */
  private supply(): void {
    const sim = this.sim;
    const n = CONFIG.navy;
    for (const ship of this.ships) {
      if (ship.hp <= 0) continue;
      const eat = ship.crew * this.eats();
      const port = this.portAt(ship);
      if (port) {
        // In port the crew eat ashore with everyone else, and the ship takes on what the town can spare.
        const want = ship.crew * this.eats() * n.foodMonths - ship.stores;
        const got = Math.max(0, Math.min(port.food * 0.5, want));
        port.food -= got;
        ship.stores += got;
        if (ship.task === 'moored' || ship.task === 'load') this.unload(ship, port);
        continue;
      }
      // At sea the crew fish as they go: from a shoal nearby they can live off the sea and fill the hold
      // again; out on empty water a few lines over the side still bring something in.
      const room = ship.crew * this.eats() * n.foodMonths - ship.stores;
      const F = n.fishing;
      let caught = sim.fish.fishAt(ship.x, ship.y, F.reachTiles, Math.min(room + eat, eat * F.shoalFeeds));
      if (caught < eat * F.openSea) caught = Math.max(caught, eat * F.openSea);
      ship.stores += caught;
      ship.stores -= eat;
      if (ship.stores < 0) {
        ship.stores = 0;
        ship.crew -= Math.max(1, Math.ceil(ship.crew * n.starveShare));
        if (ship.crew < n.minCrew) {
          ship.hp = 0;
          ship.crew = 0;
          sim.emit({ kind: 'roadNews', tick: sim.tick, text: `A ${ship.kind === 'warship' ? 'warship' : 'ship'} of ${sim.civ(ship.civId)?.name ?? '?'} was found drifting with no one left aboard: its crew had starved or gone over the side.` });
          continue;
        }
      }
      // Enough left to get home, and a little over?
      const home = sim.village(ship.homeId);
      const months = home ? Math.hypot(home.x - ship.x, home.y - ship.y) * 1.3 / (n.tilesPerSubstep * CONFIG.war.substepsPerTick) : 0;
      const low = ship.stores < eat * (n.returnMonths + months);
      if (low && (ship.task === 'patrol' || ship.task === 'blockade' || (ship.task === 'raid' && !ship.raid?.landed))) this.sendHome(ship);
    }
  }

  /** Once a month: each shipyard works on the ship on its slipway, faster the bigger the yard. Done, it takes on a crew and ties up. */
  private shipyards(): void {
    const sim = this.sim;
    const busy = new Set<number>();
    for (const o of this.orders) {
      const yard = sim.village(o.yardId);
      if (!yard || yard.civId !== o.civId || !sim.buildings.has(yard, 'shipyard')) {
        o.left = -999;
        continue;
      }
      if (busy.has(o.yardId)) continue;
      busy.add(o.yardId);
      if (o.left > 0) o.left -= Math.max(0.3, sim.buildings.gain(yard, 'shipyard'));
      if (o.left > 0) continue;
      const ship = this.launch(o.civId, 0, o.kind, yard, 'moored');
      if (ship) {
        o.left = -999;
        if (!this.launchTold.has(o.civId)) {
          this.launchTold.add(o.civId);
          sim.emit({ kind: 'roadNews', tick: sim.tick, text: `The shipwrights of ${yard.name} launched the first warship of ${sim.civ(o.civId)?.name ?? '?'}, and ${CONFIG.navy.crew.warship} of the town's people went aboard to sail her.` });
        }
      }
      // (Not enough people to man her yet: she waits on the slipway.)
    }
    this.orders = this.orders.filter((o) => o.left > -999);
  }

  private launchTold = new Set<number>();

  /** How many warships a nation thinks it needs: more for a long coast, for neighbours with fleets, and at war over the water. */
  fleetWant(civId: number): number {
    const sim = this.sim;
    const F = CONFIG.navy.fleet;
    const civ = sim.civ(civId);
    if (!civ) return 0;
    const coast = sim.villagesOf(civId).filter((v) => this.harbour(v));
    if (coast.length === 0) return 0;
    if (!coast.some((v) => sim.buildings.has(v, 'shipyard'))) return 0;
    // The fleets of peoples it knows, with towns near its coast.
    let threat = 0;
    for (const other of sim.livingCivs()) {
      if (other.id === civId) continue;
      const theirs = this.ships.filter((s) => s.civId === other.id && s.kind === 'warship').length + this.orders.filter((o) => o.civId === other.id).length;
      if (theirs === 0) continue;
      const near = sim.villagesOf(other.id).some((o) => sim.knowsOf(civId, o) && coast.some((c) => Math.hypot(c.x - o.x, c.y - o.y) < F.threatTiles));
      if (near) threat = Math.max(threat, theirs);
    }
    const foe = sim.war.enemyOf(civId);
    const war = foe !== null && sim.villagesOf(foe).some((v) => this.harbour(v)) ? F.warExtra : 0;
    // Some peoples look to the sea more than others.
    const taste = F.tasteMin + (((civId * 2654435761) >>> 0) % 1000) / 1000 * (F.tasteMax - F.tasteMin);
    return Math.min(F.max, Math.round((F.base + coast.length * F.perCoastTown + threat * F.matchShare + war) * taste));
  }

  /**
   * Once a month: a nation with a shipyard lays down warships until it has the fleet it wants, paying
   * timber and coin up front; in peace it lays up ships it no longer needs. Each warship costs its upkeep.
   */
  private fleets(): void {
    const sim = this.sim;
    const n = CONFIG.navy;
    for (const civ of sim.livingCivs()) {
      const mine = this.ships.filter((s) => s.civId === civ.id && s.kind === 'warship');
      const building = this.orders.filter((o) => o.civId === civ.id);
      if (mine.length + building.length === 0 && !sim.villagesOf(civ.id).some((v) => sim.buildings.has(v, 'shipyard'))) continue;
      // Upkeep, from the treasury: if it can't be paid, a ship is laid up.
      const upkeep = mine.length * n.upkeepCoins;
      const broke = civ.treasury < upkeep;
      civ.treasury = Math.max(0, civ.treasury - upkeep);
      const want = this.fleetWant(civ.id);
      const have = mine.length + building.length;
      if (have < want && building.length < n.fleet.slipways) {
        const yards = sim.villagesOf(civ.id).filter((v) => sim.buildings.has(v, 'shipyard') && this.harbour(v) && !building.some((o) => o.yardId === v.id));
        yards.sort((a, b) => sim.buildings.level(b, 'shipyard') - sim.buildings.level(a, 'shipyard') || b.store.wood - a.store.wood);
        for (const yard of yards) {
          if (!this.pay(yard, n.warshipWood, n.warshipCoins, n.warshipWool)) continue;
          this.orders.push({ civId: civ.id, yardId: yard.id, kind: 'warship', left: n.shipMonths.warship });
          if (!this.orderTold.has(civ.id)) {
            this.orderTold.add(civ.id);
            sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${civ.name} laid down warships at ${yard.name}, to guard its coast and carry the fight to its enemies by sea.` });
          }
          break;
        }
      } else if ((have > want + 1 || broke) && sim.war.enemyOf(civ.id) === null) {
        // Too many for peace, or no coin to keep them: lay one up.
        const idle = mine.find((s) => s.task === 'moored' && this.portAt(s));
        if (idle) this.layUp(idle, true);
      }
    }
  }

  private orderTold = new Set<number>();

  /** Warships in a home harbour, fed and free to be sent out. */
  private idle(civId: number): Ship[] {
    const n = CONFIG.navy;
    return this.ships.filter((s) => s.civId === civId && s.kind === 'warship' && s.task === 'moored' && s.hp > n.warshipHp * 0.5 && s.stores >= s.crew * this.eats() * n.returnMonths * 2 && !this.pinned(s));
  }

  /** A ship in a harbour that enemy warships hold closed: it stays in unless its side has the numbers. */
  private pinned(ship: Ship): boolean {
    const home = this.sim.village(ship.homeId);
    return !!home && this.sim.blockaded(home);
  }

  /**
   * Once a month at war: warships lie off the enemy's best port to keep its ships and fishing boats in,
   * go in after the ships in its harbour when they have the numbers and the archers there are few,
   * and the rest go raiding along the enemy's coast. One stays home to guard a big fleet's harbour.
   */
  private warDuty(): void {
    const sim = this.sim;
    const n = CONFIG.navy;
    for (const war of sim.war.wars) {
      if (war.over) continue;
      for (const [us, them] of [[war.attackerId, war.defenderId], [war.defenderId, war.attackerId]]) {
        const fleet = this.ships.filter((s) => s.civId === us && s.kind === 'warship');
        if (fleet.length === 0) continue;
        let idle = this.idle(us);
        if (fleet.length >= 3) idle = idle.slice(0, Math.max(0, idle.length - n.homeGuard));
        // The blockade: their port with the most ships, else their richest fishing town.
        const target = this.blockadeTarget(them);
        if (target) {
          const on = fleet.filter((s) => s.task === 'blockade' && s.targetId === target.id);
          const station = this.standOff(target);
          // Only ships on the same water as the enemy harbour can get there.
          const canReach = (s: Ship) => !!station && !!this.sailPath({ x: Math.floor(s.x), y: Math.floor(s.y) }, station);
          while (on.length < n.blockaders && idle.length > 0) {
            idle.sort((a, b) => Math.hypot(a.x - target.x, a.y - target.y) - Math.hypot(b.x - target.x, b.y - target.y));
            const ship = idle.shift()!;
            if (!canReach(ship)) continue;
            ship.task = 'blockade';
            ship.warId = war.id;
            ship.targetId = target.id;
            ship.station = station ?? undefined;
            on.push(ship);
            if (!this.blockadeTold.has(`${war.id}:${us}`)) {
              this.blockadeTold.add(`${war.id}:${us}`);
              sim.emit({ kind: 'roadNews', tick: sim.tick, text: `Warships of ${sim.civ(us)?.name ?? '?'} sailed to lie off ${target.name}, out of bowshot of its harbour, to keep its ships and fishing boats in.` });
            }
          }
          // Go in after the ships in harbour, if the blockaders have the numbers and there are few archers to face.
          const inPort = this.ships.filter((s) => s.civId === them && s.task === 'moored' && s.homeId === target.id).length;
          const archers = this.harbourArchers(target);
          const go = on.length >= Math.max(1, inPort * 2) && inPort > 0 && archers <= n.assaultArchersPerShip * on.length;
          for (const s of on) s.assault = go;
        }
        // The rest raid along the enemy's coast.
        const raiding = fleet.filter((s) => s.task === 'raid').length;
        for (const ship of idle.slice(0, Math.max(0, n.maxRaids - raiding))) {
          if (!sim.rng.chance(n.raidChancePerMonth)) continue;
          if (this.planRaid(ship, them)) ship.warId = war.id;
        }
      }
    }
  }

  private blockadeTold = new Set<string>();

  /** The enemy port most worth shutting: where its warships lie, else where its fishing boats go out. */
  private blockadeTarget(them: number): Village | null {
    const sim = this.sim;
    let target: Village | null = null;
    let best = 0;
    for (const v of sim.villagesOf(them)) {
      if (!this.harbour(v)) continue;
      const ships = this.ships.filter((s) => s.civId === them && s.task === 'moored' && s.homeId === v.id).length;
      const score = ships * 10 + sim.fishersOf(v) + (sim.buildings.has(v, 'shipyard') ? 5 : 0);
      if (score > best) {
        best = score;
        target = v;
      }
    }
    return best >= 2 ? target : null;
  }

  /** Water off an enemy harbour just out of its archers' bowshot, where blockaders keep station. */
  private standOff(v: Village): Point | null {
    const h = this.harbour(v);
    if (!h) return null;
    const want = CONFIG.navy.harbourBowTiles + 2;
    return this.searchWater(h, (x, y) => Math.hypot(x - h.x, y - h.y) >= want - 0.5, (x, y) => Math.abs(Math.hypot(x - h.x, y - h.y) - want));
  }

  /** How many archers a town puts on its waterfront against ships: more in a big town, more again with archery and walls. */
  harbourArchers(v: Village): number {
    const n = CONFIG.navy;
    if (v.population < 15) return 0;
    let a = Math.min(n.harbourArchersMax, Math.floor(v.population * n.harbourArcherShare));
    if (!this.sim.tech.knows(v.civId, 'archery')) a = Math.floor(a / 2);
    if (this.sim.forts.fortOf(v)) a = Math.floor(a * 1.5);
    return a;
  }

  /**
   * Plan a raid on the enemy coast: their nearest worthwhile town within reach, a beach a short walk from it
   * where the ship can anchor out of its harbour's bowshot. The ship sails there and puts its marines ashore.
   */
  private planRaid(ship: Ship, them: number): boolean {
    const sim = this.sim;
    const n = CONFIG.navy;
    // As far as the food aboard will take her there and back.
    const months = ship.stores / Math.max(0.01, ship.crew * this.eats()) - n.returnMonths;
    const reach = Math.min(n.raidReach, (months / 2) * n.tilesPerSubstep * CONFIG.war.substepsPerTick / 1.3);
    const towns = sim.villagesOf(them)
      .filter((v) => this.harbour(v) && Math.hypot(v.x - ship.x, v.y - ship.y) <= reach)
      .map((v) => ({ v, score: (v.coins + v.food * 0.5 + v.store.iron + v.store.gold * 3 + v.store.silver * 2) / (1 + this.harbourArchers(v) + this.guards(v) * 2) }))
      .sort((a, b) => b.score - a.score);
    const pick = towns[0];
    if (!pick) return false;
    const v = pick.v;
    const land = this.landOf(v);
    const vh = this.harbour(v)!;
    const from = { x: Math.floor(ship.x), y: Math.floor(ship.y) };
    const shoreNear = (x: number, y: number): number => {
      let best = Infinity;
      for (const [dx, dy] of DIRS8) if (this.landId(x + dx, y + dy) === land) best = Math.min(best, Math.hypot(x + dx - v.x, y + dy - v.y));
      return best;
    };
    // Out of the harbour archers' bowshot if it can be, but a short run from the town.
    const sea = this.searchWater(from, (x, y) => {
      const d = shoreNear(x, y);
      return d >= 2 && d <= n.raidLandTiles;
    }, (x, y) => shoreNear(x, y) + (Math.hypot(x - vh.x, y - vh.y) <= n.harbourBowTiles ? 8 : 0));
    if (!sea) return false;
    let lx = -1;
    let ly = -1;
    let bd = Infinity;
    for (const [dx, dy] of DIRS8) {
      const x = sea.x + dx;
      const y = sea.y + dy;
      if (this.landId(x, y) !== land) continue;
      const d = Math.hypot(x - v.x, y - v.y);
      if (d < bd) {
        bd = d;
        lx = x;
        ly = y;
      }
    }
    const path = this.sailPath(from, sea);
    if (!path || lx < 0) return false;
    ship.task = 'raid';
    ship.targetId = v.id;
    ship.raid = { seaX: sea.x, seaY: sea.y, landX: lx, landY: ly, landed: false };
    ship.path = path;
    ship.step = 0;
    return true;
  }

  /** Soldiers of a town's own people standing near it. */
  private guards(v: Village): number {
    let n = 0;
    for (const s of this.sim.war.soldiers) if (s.civId === v.civId && s.hp > 0 && s.aboard === undefined && Math.abs(s.x - v.x) < 6 && Math.abs(s.y - v.y) < 6) n++;
    return n;
  }

  /** Build the troop ships and their escort at the port, once the army has gathered. */
  private buildFleet(war: War, plan: SeaPlan, port: Village): void {
    const sim = this.sim;
    const n = CONFIG.navy;
    const army = sim.war.soldiers.filter((s) => s.warId === war.id && s.civId === war.attackerId).length;
    const want = Math.max(1, Math.min(n.maxTransports, Math.ceil(army / n.transportHolds)));
    let built = 0;
    for (let i = 0; i < want; i++) {
      if (!this.pay(port, n.transportWood, 0, n.transportWool)) break;
      if (this.launch(war.attackerId, war.id, 'transport', port, 'load')) built++;
    }
    let warships = 0;
    // Warships of the standing fleet go with them first; more are built only if it is short.
    for (const e of this.idle(war.attackerId).slice(0, built > 0 ? n.escorts : 0)) {
      e.task = 'load';
      e.warId = war.id;
      warships++;
    }
    for (let i = warships; i < n.escorts && built > 0; i++) {
      if (!this.pay(port, n.warshipWood, n.warshipCoins, n.warshipWool)) break;
      if (this.launch(war.attackerId, war.id, 'warship', port, 'load')) warships++;
    }
    if (built > 0) {
      plan.built = true;
      sim.emit({ kind: 'fleetSailed', tick: sim.tick, civName: sim.civ(war.attackerId)?.name ?? '?', port: port.name, target: sim.village(war.targetId)?.name ?? '?', transports: built, warships });
      return;
    }
    // Not enough timber yet: wait, and give up if it never comes.
    plan.waited++;
    if (plan.waited >= n.buildWaitMonths) sim.war.callOff(war, 'truce');
  }

  /** A blockading warship keeps station out of bowshot off its target's harbour, circling slowly; sent in, it goes after the ships inside. */
  private blockade(ship: Ship): void {
    const v = ship.targetId !== undefined ? this.sim.village(ship.targetId) : undefined;
    if (!v) return;
    const h = this.harbour(v);
    if (!h) return;
    if (ship.assault) {
      const prey = this.ships.find((s) => s.civId === v.civId && s.task === 'moored' && s.homeId === v.id && s.hp > 0);
      if (prey) {
        this.steer(ship, prey.x, prey.y);
        return;
      }
    }
    const st = ship.station ?? { x: h.x, y: h.y };
    const a = (this.sim.tick * 0.7 + ship.id) % (Math.PI * 2);
    const tx = st.x + 0.5 + Math.cos(a) * 0.8;
    const ty = st.y + 0.5 + Math.sin(a) * 0.8;
    if (Math.hypot(tx - ship.x, ty - ship.y) < 0.6) return;
    const ok = this.water(Math.floor(tx), Math.floor(ty));
    this.steer(ship, ok ? tx : st.x + 0.5, ok ? ty : st.y + 0.5);
  }

  /** A people attacked from the sea sends out the warships it has in harbour on that coast. */
  private defend(war: War, plan: SeaPlan): void {
    const sim = this.sim;
    const n = CONFIG.navy;
    if (this.defended.has(war.id) || !plan.built) return;
    this.defended.add(war.id);
    const target = sim.village(war.targetId);
    if (!target) return;
    const ready = this.idle(war.defenderId).filter((s) => this.landId(Math.floor(s.x), Math.floor(s.y)) < 0);
    ready.sort((a, b) => Math.hypot(a.x - target.x, a.y - target.y) - Math.hypot(b.x - target.x, b.y - target.y));
    let put = 0;
    for (const ship of ready.slice(0, n.defenders)) {
      ship.task = 'patrol';
      ship.warId = war.id;
      put++;
    }
    const port = sim.village(ready[0]?.homeId ?? -1);
    if (put > 0) sim.emit({ kind: 'warshipsOut', tick: sim.tick, civName: sim.civ(war.defenderId)?.name ?? '?', port: port?.name ?? target.name, count: put });
  }

  /** Troop ships in port take men and food aboard, and set out when full or tired of waiting. Ships at the beach put them ashore. */
  private loadAndSail(war: War, plan: SeaPlan, port: Village): void {
    const sim = this.sim;
    const n = CONFIG.navy;
    const fleet = this.ships.filter((s) => s.warId === war.id && s.civId === war.attackerId);
    const harbour = this.harbour(port);
    if (!harbour) return;
    const sea = { x: plan.seaX, y: plan.seaY };
    const escorts = fleet.filter((s) => s.kind === 'warship');
    for (const ship of fleet) {
      if (ship.kind !== 'transport' || ship.task !== 'load') continue;
      if (Math.hypot(ship.x - harbour.x - 0.5, ship.y - harbour.y - 0.5) > 1.5) continue;
      ship.waited++;
      if (!war.over) {
        // Soldiers gathered at the port climb aboard.
        for (const s of sim.war.soldiers) {
          if (ship.aboard.length >= n.transportHolds) break;
          if (s.warId !== war.id || s.civId !== war.attackerId || s.aboard !== undefined || s.hp <= 0 || s.state === 'return') continue;
          if (Math.hypot(s.x - port.x - 0.5, s.y - port.y - 0.5) > n.boardTiles) continue;
          s.aboard = ship.id;
          s.state = 'guard';
          s.foeId = null;
          ship.aboard.push(s.id);
        }
        // And food for the camp on the beach, from the port's stores.
        const food = Math.min(port.food * n.portFoodShare, n.foodPerTrip - ship.food);
        if (food > 0) {
          port.food -= food;
          ship.food += food;
        }
      }
      const waiting = sim.war.soldiers.some((s) => s.warId === war.id && s.civId === war.attackerId && s.aboard === undefined && !this.ashore(s, plan) && s.state !== 'return' && Math.hypot(s.x - port.x, s.y - port.y) < 30);
      const full = ship.aboard.length >= n.transportHolds;
      const go = !war.over && !this.sim.blockaded(port) && (full || (!waiting && (ship.aboard.length > 0 || ship.food >= n.foodPerTrip * 0.5)) || ship.waited >= n.portWaitMonths && (ship.aboard.length > 0 || ship.food > 0));
      if (!go) continue;
      const path = this.sailPath(harbour, sea);
      if (!path) {
        sim.war.callOff(war, 'truce');
        return;
      }
      ship.path = path;
      ship.step = 0;
      ship.task = 'out';
      ship.waited = 0;
      // Warships in port sail with the first ship out.
      for (const e of escorts) if (e.task === 'load') {
        e.path = path;
        e.step = 0;
        e.task = 'out';
      }
    }
    // After the war, ships in port go to fetch the army home.
    if (war.over) {
      for (const ship of fleet) {
        if (ship.kind !== 'transport' || ship.task !== 'load') continue;
        if (ship.aboard.length > 0) continue;
        const abroad = sim.war.soldiers.some((s) => s.warId === war.id && s.civId === war.attackerId && s.aboard === undefined && this.ashore(s, plan));
        if (!abroad) continue;
        const path = this.sailPath(harbour, sea);
        if (!path) continue;
        ship.path = path;
        ship.step = 0;
        ship.task = 'out';
      }
    }
  }

  /** A ship has reached the beach: put soldiers and food ashore, take the beaten and the wounded aboard, and turn for home. */
  private arrive(ship: Ship, plan: SeaPlan): void {
    const sim = this.sim;
    const n = CONFIG.navy;
    for (const id of ship.aboard) {
      const s = sim.war.soldiers.find((o) => o.id === id);
      if (!s) continue;
      s.aboard = undefined;
      const jx = (sim.rng.next() - 0.5) * 1.6;
      const jy = (sim.rng.next() - 0.5) * 1.6;
      const x = plan.landX + 0.5 + jx;
      const y = plan.landY + 0.5 + jy;
      const ok = walkable(sim.world, Math.floor(x), Math.floor(y));
      s.x = s.prevX = ok ? x : plan.landX + 0.5;
      s.y = s.prevY = ok ? y : plan.landY + 0.5;
      s.state = 'march';
    }
    if (ship.aboard.length > 0 && !this.landedTold.has(plan.warId)) {
      this.landedTold.add(plan.warId);
      const war = sim.war.wars.find((w) => w.id === plan.warId);
      if (war) sim.emit({ kind: 'armyLanded', tick: sim.tick, civName: sim.civ(war.attackerId)?.name ?? '?', target: sim.village(war.targetId)?.name ?? '?', soldiers: ship.aboard.length });
    }
    ship.aboard = [];
    plan.depot += ship.food;
    ship.food = 0;
    // Those heading home wait at the beach for a ship.
    if (ship.kind === 'transport') {
      for (const s of sim.war.soldiers) {
        if (ship.aboard.length >= n.transportHolds) break;
        if (s.warId !== plan.warId || s.aboard !== undefined || s.hp <= 0 || s.state !== 'return') continue;
        if (Math.hypot(s.x - plan.landX - 0.5, s.y - plan.landY - 0.5) > n.boardTiles) continue;
        s.aboard = ship.id;
        s.foeId = null;
        ship.aboard.push(s.id);
      }
    }
    ship.path = [...ship.path].reverse();
    ship.step = 0;
    ship.task = 'back';
  }

  private landedTold = new Set<number>();

  /** Back in port: those aboard go ashore and walk home. */
  private home(ship: Ship, port: Village): void {
    const sim = this.sim;
    for (const id of ship.aboard) {
      const s = sim.war.soldiers.find((o) => o.id === id);
      if (!s) continue;
      s.aboard = undefined;
      s.x = s.prevX = port.x + 0.5;
      s.y = s.prevY = port.y + 0.5;
    }
    ship.aboard = [];
    ship.task = 'load';
    ship.waited = 0;
  }

  // ---------------------------------------------------------------- each substep: sailing and fighting

  substep(tick: number): void {
    const sim = this.sim;
    const n = CONFIG.navy;
    for (const ship of this.ships) {
      ship.prevX = ship.x;
      ship.prevY = ship.y;
    }
    for (const ship of this.ships) {
      if (ship.hp <= 0) continue;
      ship.foeId = null;
      // Warships close with enemy ships nearby; troop ships keep their course.
      const foe = this.nearestFoe(ship, ship.kind === 'warship' ? n.sightTiles : n.reachTiles);
      if (foe) {
        ship.foeId = foe.id;
        const d = Math.hypot(foe.x - ship.x, foe.y - ship.y);
        if (d <= n.reachTiles) {
          this.strike(ship, foe, tick);
          continue;
        }
        // Marines on deck shoot at ships in bowshot.
        if (ship.kind === 'warship' && d <= n.deckBowTiles) this.volley(ship, foe.x, foe.y, (hit) => {
          if (!hit) return;
          foe.hp -= sim.rng.int(n.deckDamage[0], n.deckDamage[1]);
          foe.lastHit = sim.war.substep;
        });
        if (ship.kind === 'warship' && this.mayChase(ship) && this.steer(ship, foe.x, foe.y)) continue;
      }
      switch (ship.task) {
        case 'patrol':
          this.patrol(ship);
          break;
        case 'blockade':
          this.blockade(ship);
          this.bombard(ship);
          break;
        case 'moored':
          this.moor(ship);
          break;
        case 'home':
          if (this.sail(ship)) {
            ship.task = 'moored';
            ship.warId = 0;
          }
          break;
        case 'raid':
          if (!ship.raid) {
            this.sendHome(ship);
            break;
          }
          if (!ship.raid.landed) {
            if (this.sail(ship)) this.goAshore(ship);
          } else if (sim.war.raidersOf(ship.id) === 0) {
            // Everyone who lived is back aboard: home with the plunder.
            this.sendHome(ship);
          } else this.bombard(ship);
          break;
        case 'out':
        case 'back': {
          const plan = this.plans.get(ship.warId);
          if (!plan) break;
          if (this.sail(ship)) {
            if (ship.task === 'out') this.arrive(ship, plan);
            else {
              const port = sim.village(plan.portId);
              if (port) this.home(ship, port);
            }
          }
          // Soldiers aboard go where the ship goes.
          for (const id of ship.aboard) {
            const s = sim.war.soldiers.find((o) => o.id === id);
            if (s) {
              s.x = ship.x;
              s.y = ship.y;
            }
          }
          break;
        }
      }
    }
    this.harbourDefence();
    this.moveRaiders();
    // The sunk go down with everyone aboard.
    for (const ship of this.ships) {
      if (ship.hp > 0) continue;
      for (const id of ship.aboard) {
        const s = sim.war.soldiers.find((o) => o.id === id);
        if (s) s.hp = 0;
      }
      if (ship.aboard.length > 0 || ship.kind === 'warship') {
        sim.emit({ kind: 'shipSunk', tick: sim.tick, civName: sim.civ(ship.civId)?.name ?? '?', kind2: ship.kind, drowned: ship.aboard.length + ship.crew });
      }
      ship.aboard = [];
      ship.crew = 0;
    }
    this.ships = this.ships.filter((s) => s.hp > 0);
  }

  /** Follow the ship's course; true once at its end. Off course after a fight, it plots a new one. */
  private sail(ship: Ship): boolean {
    const n = CONFIG.navy;
    const p = ship.path[ship.step];
    if (!p) return true;
    if (Math.hypot(p.x - ship.x, p.y - ship.y) > 2.5) {
      const to = ship.path[ship.path.length - 1];
      const np = this.sailPath({ x: Math.floor(ship.x), y: Math.floor(ship.y) }, { x: Math.floor(to.x), y: Math.floor(to.y) });
      if (np) {
        ship.path = np;
        ship.step = 0;
      }
    }
    let left = n.tilesPerSubstep;
    while (left > 0 && ship.step < ship.path.length) {
      const q = ship.path[ship.step];
      const d = Math.hypot(q.x - ship.x, q.y - ship.y);
      if (d <= left) {
        ship.x = q.x;
        ship.y = q.y;
        left -= d;
        ship.step++;
      } else {
        ship.x += ((q.x - ship.x) / d) * left;
        ship.y += ((q.y - ship.y) / d) * left;
        left = 0;
      }
    }
    return ship.step >= ship.path.length;
  }

  /** May this warship leave its place to go after an enemy? Ships in harbour only sortie with the numbers; raiders wait for their men. */
  private mayChase(ship: Ship): boolean {
    if (ship.task === 'raid' && ship.raid?.landed) return false;
    if (ship.task !== 'moored') return true;
    const n = CONFIG.navy;
    const enemy = this.sim.war.enemyOf(ship.civId);
    let ours = 0;
    let theirs = 0;
    for (const o of this.ships) {
      if (o.kind !== 'warship' || o.hp <= 0) continue;
      const d = Math.hypot(o.x - ship.x, o.y - ship.y);
      if (o.civId === ship.civId && d < 6) ours++;
      else if (o.civId === enemy && d < n.sightTiles + 4) theirs++;
    }
    return ours > theirs;
  }

  /** A ship in harbour lies at its moorings, side by side with the others. */
  private moor(ship: Ship): void {
    const v = this.sim.village(ship.homeId);
    if (!v || v.civId !== ship.civId) {
      this.sendHome(ship);
      return;
    }
    const h = this.harbour(v);
    if (!h) return;
    const k = this.ships.filter((s) => s.task === 'moored' && s.homeId === ship.homeId && s.id < ship.id).length;
    const a = k * 2.4;
    const r = k === 0 ? 0 : 1.4 + 0.6 * Math.floor(k / 3);
    let tx = h.x + 0.5 + Math.cos(a) * r;
    let ty = h.y + 0.5 + Math.sin(a) * r;
    if (!this.water(Math.floor(tx), Math.floor(ty))) {
      tx = h.x + 0.5;
      ty = h.y + 0.5;
    }
    if (Math.hypot(tx - ship.x, ty - ship.y) > 0.1) this.steer(ship, tx, ty);
  }

  /** Arrows loosed from a deck (or a shore): each volley may hit. */
  private volley(ship: Ship, tx: number, ty: number, onHit: (hit: boolean) => void): void {
    const n = CONFIG.navy;
    const marines = Math.max(0, ship.crew - n.sailorsStay);
    const volleys = Math.min(3, Math.ceil(marines / n.archersPerVolley));
    for (let i = 0; i < volleys; i++) {
      const hit = this.sim.rng.chance(n.deckHit);
      onHit(hit);
      if (i < 2) this.sim.war.seaArrow(ship.x, ship.y, 0.4, tx + (this.sim.rng.next() - 0.5) * 0.6, ty + (this.sim.rng.next() - 0.5) * 0.6, hit);
    }
  }

  /** A warship off an enemy town shoots at the people on the shore. */
  private bombard(ship: Ship): void {
    const sim = this.sim;
    const n = CONFIG.navy;
    const v = ship.targetId !== undefined ? sim.village(ship.targetId) : undefined;
    if (!v || v.civId === ship.civId) return;
    // At the nearest land within bowshot: the town itself, or its shore.
    let best: Point | null = null;
    let bd = n.deckBowTiles;
    const R = Math.ceil(n.deckBowTiles);
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const x = Math.floor(ship.x) + dx;
      const y = Math.floor(ship.y) + dy;
      if (this.landOf(v) !== this.landId(x, y)) continue;
      if (Math.hypot(x - v.x, y - v.y) > v.claimRadius + 1) continue;
      const d = Math.hypot(x + 0.5 - ship.x, y + 0.5 - ship.y);
      if (d < bd) {
        bd = d;
        best = { x: x + 0.5, y: y + 0.5 };
      }
    }
    if (!best) return;
    const near = Math.hypot(best.x - v.x - 0.5, best.y - v.y - 0.5) < 3;
    this.volley(ship, best.x, best.y, (hit) => {
      if (hit && sim.rng.chance(near ? n.bombardKill : n.bombardKill * 0.4) && v.population > 5) {
        v.population--;
        this.bombarded.set(v.id, (this.bombarded.get(v.id) ?? 0) + 1);
      }
    });
  }

  /** Townsfolk shot from the ships this year, by town (for the chronicle). */
  private bombarded = new Map<number, number>();

  /** Archers on a town's waterfront shoot at enemy ships in bowshot of its harbour. */
  private harbourDefence(): void {
    const sim = this.sim;
    const n = CONFIG.navy;
    if (this.ships.length === 0) return;
    this.shore = [];
    for (const v of sim.villages) {
      const foe = sim.war.enemyOf(v.civId);
      if (foe === null) continue;
      const h = this.harbour(v);
      if (!h) continue;
      const targets = this.ships.filter((s) => s.civId === foe && s.hp > 0 && Math.hypot(s.x - h.x - 0.5, s.y - h.y - 0.5) <= n.harbourBowTiles);
      if (targets.length === 0) continue;
      const archers = this.harbourArchers(v);
      if (archers === 0) continue;
      // They stand on the land by the harbour.
      let fx = v.x + 0.5;
      let fy = v.y + 0.5;
      let bd = Infinity;
      for (const [dx, dy] of DIRS8) {
        const x = h.x + dx;
        const y = h.y + dy;
        if (this.landId(x, y) < 0) continue;
        const d = Math.hypot(x - v.x, y - v.y);
        if (d < bd) {
          bd = d;
          fx = x + 0.5;
          fy = y + 0.5;
        }
      }
      this.shore.push({ x: fx, y: fy, civId: v.civId, archers });
      const volleys = Math.ceil(archers / n.archersPerVolley);
      for (let i = 0; i < volleys; i++) {
        const t = targets[i % targets.length];
        const hit = sim.rng.chance(n.harbourHit);
        if (hit) {
          t.hp -= sim.rng.int(n.harbourDamage[0], n.harbourDamage[1]);
          t.lastHit = sim.war.substep;
          // Some of the crew fall.
          if (sim.rng.chance(0.3) && t.crew > n.minCrew) t.crew--;
        }
        if (i < 4) sim.war.seaArrow(fx, fy, 0.5, t.x, t.y, hit);
      }
    }
  }

  /** Archers on the waterfront, this substep, for drawing. */
  shore: { x: number; y: number; civId: number; archers: number }[] = [];

  /** The ship has anchored off the beach: its marines go ashore. */
  private goAshore(ship: Ship): void {
    const sim = this.sim;
    const n = CONFIG.navy;
    const r = ship.raid!;
    const men = ship.crew - n.sailorsStay;
    if (men < 3) {
      this.sendHome(ship);
      return;
    }
    // The marines go ashore as soldiers: they fight, plunder and come back aboard (see WarSystem.raid).
    const landed = sim.war.landRaiders(ship.id, ship.warId, ship.civId, ship.homeId, ship.targetId ?? -1, men, r.landX, r.landY);
    if (landed <= 0) {
      this.sendHome(ship);
      return;
    }
    ship.crew -= landed;
    r.landed = true;
    const v = sim.village(ship.targetId ?? -1);
    const key = `${ship.civId}:${ship.targetId}`;
    if (v && (this.raidTold.get(key) ?? -999) <= sim.tick - 36) {
      this.raidTold.set(key, sim.tick);
      sim.emit({ kind: 'roadNews', tick: sim.tick, text: `A warship of ${sim.civ(ship.civId)?.name ?? '?'} anchored off ${v.name} and put ${landed} men ashore to raid it.` });
    }
  }

  /** A raider back at the boats: aboard, with what they carry. */
  reboard(ship: Ship, load: Record<string, number>): void {
    ship.crew++;
    for (const [g, m] of Object.entries(load)) ship.cargo[g] = (ship.cargo[g] ?? 0) + m;
  }

  /** Raiders ashore run to the town, plunder it, and run back to their ship; soldiers who catch them cut them down. */
  private moveRaiders(): void {
    const sim = this.sim;
    const n = CONFIG.navy;
    for (const r of this.raiders) {
      r.prevX = r.x;
      r.prevY = r.y;
      r.substeps++;
      const ship = this.shipOf(r.shipId);
      const v = sim.village(r.targetId);
      if (r.phase === 'in') {
        if (!v || v.civId === r.civId || !ship) r.phase = 'out';
        else {
          const res = sim.nav.step(r, v.x + 0.5, v.y + 0.5, n.raidTiles, { civId: r.civId }, n.raidNear);
          if (res !== 'moving' || r.substeps > n.raidMaxSubsteps / 2) {
            this.plunder(r, v, ship, res === 'there');
            r.phase = 'out';
          }
        }
      } else {
        const res = sim.nav.step(r, r.landX + 0.5, r.landY + 0.5, n.raidTiles, { civId: r.civId }, 0.9);
        if (res !== 'moving' || r.substeps > n.raidMaxSubsteps) {
          if (ship && ship.hp > 0 && Math.hypot(ship.x - r.landX - 0.5, ship.y - r.landY - 0.5) < 4) {
            ship.crew += r.men;
            for (const [g, m] of Object.entries(r.loot)) ship.cargo[g] = (ship.cargo[g] ?? 0) + m;
            this.sendHome(ship);
          }
          // (No ship to go back to: they are left to wander the enemy's land, with what they carry.)
          else sim.leavers.wander(r.civId, ship?.homeId ?? 0, r.x, r.y, r.men, r.loot.food ?? 0);
          r.men = 0;
          continue;
        }
      }
      // The enemy's soldiers who catch them fight them.
      for (const s of sim.war.soldiers) {
        if (r.men <= 0) break;
        if (s.civId === r.civId || s.hp <= 0 || s.aboard !== undefined || sim.war.enemyOf(s.civId) !== r.civId) continue;
        if (Math.abs(s.x - r.x) > 1.4 || Math.abs(s.y - r.y) > 1.4) continue;
        if (sim.rng.chance(0.35)) r.men--;
        if (sim.rng.chance(0.25)) s.hp -= 3;
      }
      if (r.men <= 0 && ship) {
        if (ship.raid) ship.raid.landed = false;
        this.sendHome(ship);
      }
    }
    this.raiders = this.raiders.filter((r) => r.men > 0);
  }

  /** Raiders reach a town: its archers and guards cut some down, and they carry off what they can, killing those in the way. */
  private plunder(r: Raiders, v: Village, ship: Ship | undefined, inside: boolean): void {
    const sim = this.sim;
    const n = CONFIG.navy;
    sim.looted.set(v.id, sim.tick);
    const defence = this.harbourArchers(v) + this.guards(v) * 2;
    const lost = Math.min(r.men - 1, Math.round(r.men * Math.min(0.7, defence / (defence + r.men * 2))));
    r.men -= lost;
    // Shut out by walls, they take only what lies outside them.
    const share = n.raidShare * (inside ? 1 : 0.35);
    const W = CONFIG.war.sack.weight as Record<string, number>;
    let room = Math.min(r.men * n.raidCarryEach, ship ? n.cargo[ship.kind] - this.held(ship) : 0);
    const took: string[] = [];
    const take = (g: string, have: number, put: (left: number) => void): void => {
      if (room <= 0 || have <= 0) return;
      const m = Math.min(have * share, room / (W[g] ?? 1));
      if (m < 0.5) return;
      put(have - m);
      room -= m * (W[g] ?? 1);
      r.loot[g] = (r.loot[g] ?? 0) + m;
      took.push(g === 'coins' ? `${Math.round(m)} coins` : g);
    };
    take('coins', v.coins, (l) => (v.coins = l));
    for (const g of ['gold', 'silver', 'steel', 'iron', 'copper', 'leather', 'wool'] as const) take(g, v.store[g], (l) => (v.store[g] = l));
    take('food', v.food, (l) => (v.food = l));
    const killed = inside ? Math.min(Math.floor(v.population * 0.04), Math.ceil(r.men / 3)) : 0;
    v.population -= killed;
    // The Chronicle tells of a town's first raid, and again only now and then.
    const key = `${r.civId}:${v.id}`;
    if ((this.raidTold.get(key) ?? -999) > sim.tick - 36) return;
    this.raidTold.set(key, sim.tick);
    sim.emit({ kind: 'roadNews', tick: sim.tick, text: took.length > 0
      ? `Raiders from the warships of ${sim.civ(r.civId)?.name ?? '?'} came ashore by ${v.name}${killed ? `, killed ${killed}` : ''} and ran back to their ship with ${took.slice(0, 4).join(', ')}${lost ? `; ${lost} of them fell to the town's ${defence > 0 ? 'archers and guards' : 'people'}` : ''}.`
      : `Raiders from the warships of ${sim.civ(r.civId)?.name ?? '?'} came ashore by ${v.name} but were driven back to their ship with nothing${lost ? `, leaving ${lost} dead` : ''}.` });
  }

  private raidTold = new Map<string, number>();

  /** Raiders' spot part way through a step, for drawing. */
  raiderAt(r: Raiders, f: number): [number, number] {
    return alongTrail(r.prevX, r.prevY, r, f);
  }

  /** A defender's warship keeps to the water off the threatened coast, between the beach and the town. */
  private patrol(ship: Ship): void {
    const plan = this.plans.get(ship.warId);
    if (!plan) return;
    if (Math.hypot(plan.seaX + 0.5 - ship.x, plan.seaY + 0.5 - ship.y) < 3) return;
    this.steer(ship, plan.seaX + 0.5, plan.seaY + 0.5);
  }

  /** Sail toward a point, round any land in the way. */
  private steer(ship: Ship, tx: number, ty: number): boolean {
    const n = CONFIG.navy;
    const d = Math.hypot(tx - ship.x, ty - ship.y);
    if (d < 0.05) return false;
    const step = Math.min(d, n.tilesPerSubstep);
    const nx = ship.x + ((tx - ship.x) / d) * step;
    const ny = ship.y + ((ty - ship.y) / d) * step;
    if (this.water(Math.floor(nx), Math.floor(ny))) {
      ship.x = nx;
      ship.y = ny;
      return true;
    }
    // Land in the way: follow the water round it.
    const np = this.sailPath({ x: Math.floor(ship.x), y: Math.floor(ship.y) }, { x: Math.floor(tx), y: Math.floor(ty) });
    if (!np || np.length < 2) return false;
    const q = np[1];
    const qd = Math.hypot(q.x - ship.x, q.y - ship.y) || 1;
    ship.x += ((q.x - ship.x) / qd) * Math.min(qd, n.tilesPerSubstep);
    ship.y += ((q.y - ship.y) / qd) * Math.min(qd, n.tilesPerSubstep);
    return true;
  }

  private nearestFoe(ship: Ship, range: number): Ship | null {
    const enemy = this.sim.war.enemyOf(ship.civId);
    if (enemy === null) return null;
    let best: Ship | null = null;
    let bestD = range;
    for (const o of this.ships) {
      if (o.hp <= 0 || o.civId !== enemy) continue;
      // Ships lying in a defended harbour are left alone, unless sent in after them.
      if (o.task === 'moored' && !ship.assault && ship.task !== 'moored' && this.sheltered(o)) continue;
      const d = Math.hypot(o.x - ship.x, o.y - ship.y);
      if (d <= bestD) {
        bestD = d;
        best = o;
      }
    }
    return best;
  }

  private sheltered(o: Ship): boolean {
    const v = this.sim.village(o.homeId);
    return !!v && v.civId === o.civId && this.harbourArchers(v) > 0;
  }

  /** Arrows and boarding parties: a warship hits hard, a troop ship's soldiers fight back a little. */
  private strike(ship: Ship, foe: Ship, tick: number): void {
    const sim = this.sim;
    const n = CONFIG.navy;
    ship.lastStrike = sim.war.substep;
    const [lo, hi] = ship.kind === 'warship' ? n.warshipDamage : n.transportDamage;
    const extra = ship.kind === 'transport' ? Math.min(3, Math.floor(ship.aboard.length / 8)) : 0;
    if (sim.rng.chance(n.hitChance)) {
      foe.hp -= sim.rng.int(lo, hi) + extra;
      foe.lastHit = sim.war.substep;
    }
    // Men on deck fall overboard in the fighting.
    if (foe.aboard.length > 0 && sim.rng.chance(n.deckLossChance)) {
      const id = foe.aboard.pop()!;
      const s = sim.war.soldiers.find((o) => o.id === id);
      if (s) s.hp = 0;
    }
    if (!this.battleTold.has(ship.warId)) {
      this.battleTold.add(ship.warId);
      const war = sim.war.wars.find((w) => w.id === ship.warId);
      const near = sim.nearestVillage(Math.floor(ship.x), Math.floor(ship.y));
      if (war) sim.emit({ kind: 'seaBattle', tick, attacker: sim.civ(war.attackerId)?.name ?? '?', defender: sim.civ(war.defenderId)?.name ?? '?', placeName: near?.name ?? 'the open sea' });
    }
  }

  /**
   * Once a year: a people with ships sends some out to see what lies over the
   * water, and may come upon the towns of a people on another shore.
   */
  yearly(): void {
    const sim = this.sim;
    for (const civ of sim.livingCivs()) {
      const ports = sim.villagesOf(civ.id).filter((v) => this.sails(v));
      if (ports.length === 0 || !sim.rng.chance(CONFIG.navy.voyageChancePerYear)) continue;
      const port = ports[sim.rng.int(0, ports.length - 1)];
      const from = this.harbour(port);
      if (!from) continue;
      const far = sim.villages.filter((v) => v.civId !== civ.id && !sim.knowsOf(civ.id, v) && this.landOf(v) !== this.landOf(port) && Math.hypot(v.x - port.x, v.y - port.y) <= CONFIG.navy.voyageTiles);
      if (far.length === 0) continue;
      const v = far[sim.rng.int(0, far.length - 1)];
      const to = this.harbour(v);
      if (!to || !this.sailPath(from, to)) continue;
      sim.learnOf(civ.id, v, 'sailors');
    }
  }

  /** A people is gone: its ships go down. */
  disband(civId: number): void {
    for (const s of this.ships) if (s.civId === civId) s.hp = 0;
    this.ships = this.ships.filter((s) => s.hp > 0);
    this.raiders = this.raiders.filter((r) => r.civId !== civId);
    this.orders = this.orders.filter((o) => o.civId !== civId);
  }
}
