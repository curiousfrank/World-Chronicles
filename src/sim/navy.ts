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
  /** load: in port taking men aboard; out: to the beach; back: home to port; patrol: a defender's warship. */
  task: 'load' | 'out' | 'back' | 'patrol' | 'blockade';
  /** A blockading warship: the enemy port it lies off. */
  targetId?: number;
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

  /** The water nearest a coastal village, where its ships tie up. */
  harbour(v: Village): Point | null {
    let best: Point | null = null;
    let bestD = Infinity;
    const r = 5;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = v.x + dx;
        const y = v.y + dy;
        if (!this.water(x, y)) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = { x, y };
        }
      }
    }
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

  private pay(v: Village, wood: number, coins: number): boolean {
    const sim = this.sim;
    const civ = sim.civ(v.civId);
    const capital = civ ? sim.village(civ.capitalId) : undefined;
    const woodHave = v.store.wood + (capital && capital !== v ? capital.store.wood : 0);
    const coinsHave = v.coins + (civ?.treasury ?? 0);
    if (woodHave < wood || coinsHave < coins) return false;
    const fromHere = Math.min(v.store.wood, wood);
    v.store.wood -= fromHere;
    if (capital && capital !== v) capital.store.wood -= wood - fromHere;
    const c1 = Math.min(civ?.treasury ?? 0, coins);
    if (civ) civ.treasury -= c1;
    v.coins -= coins - c1;
    return true;
  }

  private launch(civId: number, warId: number, kind: Ship['kind'], port: Village, task: Ship['task']): Ship | null {
    const h = this.harbour(port);
    if (!h) return null;
    const n = CONFIG.navy;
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
    this.blockades();
    // Defenders' warships and blockaders go home once their war is over (laid up, half their timber saved).
    for (const ship of this.ships) {
      const war = sim.war.wars.find((w) => w.id === ship.warId);
      if ((ship.task === 'patrol' || ship.task === 'blockade') && (!war || war.over)) ship.hp = 0;
    }
    this.ships = this.ships.filter((s) => s.hp > 0);
  }

  /** A soldier left on a far shore with no ship home joins a town of their own people there, or is lost to the wilds. */
  private strand(s: Soldier): void {
    const sim = this.sim;
    const land = this.landId(s.x, s.y);
    const own = sim.villagesOf(s.civId).find((v) => this.landOf(v) === land);
    if (own) own.population++;
    s.hp = -999;
  }

  private endPlan(plan: SeaPlan, sinkAll: boolean): void {
    for (const ship of this.ships) {
      if (ship.warId !== plan.warId) continue;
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
      // Ships home and empty are laid up: their timber goes back to the yard.
      if (!sinkAll && ship.task !== 'patrol') {
        const port = this.sim.village(plan.portId);
        if (port) port.store.wood += (ship.kind === 'warship' ? CONFIG.navy.warshipWood : CONFIG.navy.transportWood) * 0.5;
      }
      ship.hp = 0;
      ship.aboard = [];
    }
    this.plans.delete(plan.warId);
  }

  /** Build the troop ships and their escort at the port, once the army has gathered. */
  private buildFleet(war: War, plan: SeaPlan, port: Village): void {
    const sim = this.sim;
    const n = CONFIG.navy;
    const army = sim.war.soldiers.filter((s) => s.warId === war.id && s.civId === war.attackerId).length;
    const want = Math.max(1, Math.min(n.maxTransports, Math.ceil(army / n.transportHolds)));
    let built = 0;
    for (let i = 0; i < want; i++) {
      if (!this.pay(port, n.transportWood, 0)) break;
      if (this.launch(war.attackerId, war.id, 'transport', port, 'load')) built++;
    }
    let warships = 0;
    for (let i = 0; i < n.escorts && built > 0; i++) {
      if (!this.pay(port, n.warshipWood, n.warshipCoins)) break;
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

  /**
   * At war, a people with a shipyard sends warships to lie off the enemy's best fishing port: while they are there
   * its boats stay in (unless its own warships come out to meet them). The other side may do the same.
   */
  private blockades(): void {
    const sim = this.sim;
    const n = CONFIG.navy;
    for (const war of sim.war.wars) {
      if (war.over) continue;
      for (const [us, them] of [[war.attackerId, war.defenderId], [war.defenderId, war.attackerId]]) {
        if (this.ships.filter((s) => s.warId === war.id && s.civId === us && s.task === 'blockade').length >= n.blockaders) continue;
        const yards = sim.villagesOf(us).filter((v) => sim.buildings.has(v, 'shipyard') && this.harbour(v));
        if (yards.length === 0) continue;
        // Their richest fishing town.
        let target: Village | null = null;
        let best = 0;
        for (const v of sim.villagesOf(them)) {
          const f = sim.fishersOf(v);
          if (f > best) {
            best = f;
            target = v;
          }
        }
        if (!target || best < 2) continue;
        const t = target;
        const yard = yards.sort((a, b) => Math.hypot(a.x - t.x, a.y - t.y) - Math.hypot(b.x - t.x, b.y - t.y))[0];
        if (!this.pay(yard, n.warshipWood, n.warshipCoins)) continue;
        const ship = this.launch(us, war.id, 'warship', yard, 'blockade');
        if (!ship) continue;
        ship.targetId = target.id;
        if (!this.blockadeTold.has(`${war.id}:${us}`)) {
          this.blockadeTold.add(`${war.id}:${us}`);
          sim.emit({ kind: 'roadNews', tick: sim.tick, text: `Warships of ${sim.civ(us)?.name ?? '?'} sailed from ${yard.name} to lie off ${target.name} and keep its fishing boats in harbour.` });
        }
      }
    }
  }

  private blockadeTold = new Set<string>();

  /** A blockading warship makes for the water off its target's harbour, and keeps station there. */
  private blockade(ship: Ship): void {
    const v = ship.targetId !== undefined ? this.sim.village(ship.targetId) : undefined;
    if (!v) return;
    const h = this.harbour(v);
    if (!h) return;
    // Station a little out from the harbour, circling slowly.
    const a = (this.sim.tick * 0.7 + ship.id) % (Math.PI * 2);
    const tx = h.x + 0.5 + Math.cos(a) * 2.5;
    const ty = h.y + 0.5 + Math.sin(a) * 2.5;
    if (Math.hypot(tx - ship.x, ty - ship.y) < 0.6) return;
    this.steer(ship, this.water(Math.floor(tx), Math.floor(ty)) ? tx : h.x + 0.5, this.water(Math.floor(tx), Math.floor(ty)) ? ty : h.y + 0.5);
  }

  /** A people attacked from the sea puts its own warships out, if it has a shipyard. */
  private defend(war: War, plan: SeaPlan): void {
    const sim = this.sim;
    const n = CONFIG.navy;
    if (this.defended.has(war.id) || !plan.built) return;
    this.defended.add(war.id);
    const target = sim.village(war.targetId);
    if (!target) return;
    const yards = sim.villagesOf(war.defenderId).filter((v) => sim.buildings.has(v, 'shipyard') && this.landOf(v) === this.landOf(target));
    yards.sort((a, b) => Math.hypot(a.x - target.x, a.y - target.y) - Math.hypot(b.x - target.x, b.y - target.y));
    const yard = yards[0];
    if (!yard) return;
    let put = 0;
    for (let i = 0; i < n.defenders; i++) {
      if (!this.pay(yard, n.warshipWood, n.warshipCoins)) break;
      if (this.launch(war.defenderId, war.id, 'warship', yard, 'patrol')) put++;
    }
    if (put > 0) sim.emit({ kind: 'warshipsOut', tick: sim.tick, civName: sim.civ(war.defenderId)?.name ?? '?', port: yard.name, count: put });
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
      const go = !war.over && (full || (!waiting && (ship.aboard.length > 0 || ship.food >= n.foodPerTrip * 0.5)) || ship.waited >= n.portWaitMonths && (ship.aboard.length > 0 || ship.food > 0));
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
        if (ship.kind === 'warship' && this.steer(ship, foe.x, foe.y)) continue;
      }
      if (ship.task === 'patrol') {
        this.patrol(ship);
        continue;
      }
      if (ship.task === 'blockade') {
        this.blockade(ship);
        continue;
      }
      if (ship.task !== 'out' && ship.task !== 'back') continue;
      const plan = this.plans.get(ship.warId);
      if (!plan) continue;
      // Off course after a fight: make for the next point, or plot a new course.
      const p = ship.path[ship.step];
      if (!p) {
        if (ship.task === 'out') this.arrive(ship, plan);
        else {
          const port = sim.village(plan.portId);
          if (port) this.home(ship, port);
        }
        continue;
      }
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
      // Soldiers aboard go where the ship goes.
      for (const id of ship.aboard) {
        const s = sim.war.soldiers.find((o) => o.id === id);
        if (s) {
          s.x = ship.x;
          s.y = ship.y;
        }
      }
    }
    // The sunk go down with everyone aboard.
    for (const ship of this.ships) {
      if (ship.hp > 0) continue;
      for (const id of ship.aboard) {
        const s = sim.war.soldiers.find((o) => o.id === id);
        if (s) s.hp = 0;
      }
      if (ship.aboard.length > 0 || ship.kind === 'warship') {
        sim.emit({ kind: 'shipSunk', tick: sim.tick, civName: sim.civ(ship.civId)?.name ?? '?', kind2: ship.kind, drowned: ship.aboard.length });
      }
      ship.aboard = [];
    }
    this.ships = this.ships.filter((s) => s.hp > 0);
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
      const d = Math.hypot(o.x - ship.x, o.y - ship.y);
      if (d <= bestD) {
        bestD = d;
        best = o;
      }
    }
    return best;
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
  }
}
