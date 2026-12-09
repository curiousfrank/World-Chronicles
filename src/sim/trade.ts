// Money and trade: village purses, the nation's treasury, prices, traders and tax collectors.
//
// Every village keeps its own coins. Coins come from the work of its people
// (crafts, small trades), from gold and silver it mints, and from selling
// goods to other villages. Traders load up what their village has too much
// of and walk it to the village that will pay the most, at peace only. Once a
// year each village sends a tax collector with part of its purse to the
// capital, where it goes into the nation's treasury. Soldiers of an enemy at
// war rob any trader or tax collector they catch.

import { CONFIG } from '../config';
import type { Civ, Point, Sim, Village } from './sim';
import type { Good } from './resources';
import { walkable } from './world';
import { Tile } from './tiles';
import { pairKey } from './war';
import { civicSpots } from './sites';

export type Ware = 'food' | Good;
export const WARES: Ware[] = ['food', 'wood', 'stone', 'iron', 'gold', 'silver', 'copper', 'coal', 'steel', 'wool', 'leather', 'horses'];

export interface Caravan {
  id: number;
  kind: 'trade' | 'tax';
  civId: number;
  fromId: number;
  toId: number;
  ware: Ware | null;
  amount: number;
  /** Coins being carried (taxes, or a trader's takings on the way home). */
  coins: number;
  path: Point[];
  /** How far along the path, in tiles. */
  along: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  /** Going out with the load, or home with the takings. */
  leg: 'out' | 'home';
  /** Riding and packing a horse from the village's stable (traders only). */
  horse: boolean;
  /** Hired guards walking with it, paid by the village that sent it. */
  guards: number;
  /** Towns it has passed through on this leg (each takes its toll and inn money once). */
  passed?: number[];
}

export class TradeSystem {
  caravans: Caravan[] = [];
  private nextId = 1;
  /** Village pairs that have traded, so the Chronicle tells only the first time. */
  private told = new Set<string>();
  private routes = new Map<string, Point[] | null>();
  private routesNav = -1;
  private lastRobTold = new Map<string, number>();
  /** How worn each tile is by feet and hooves: well-used routes become roads. */
  readonly wear = new Map<number, number>();
  /** Tiles worn into a dirt road (kept until the wear falls well below what made them one). */
  readonly worn = new Set<number>();
  /** Goes up when the set of road tiles changes, so drawing knows. */
  roadVersion = 0;
  /** Tiles a road crew has paved with stone: they never grow over. */
  readonly paved = new Set<number>();
  /** Each village's road crew: the tile it is paving and the work done on it so far. */
  private paving = new Map<number, { tile: number; work: number }>();
  /** Tiles each village has paved, for the Chronicle's first-road news. */
  private pavedBy = new Map<number, number>();
  /** How wary each village is of the roads, from carts it has lost lately (0 to 1). */
  private wary = new Map<number, number>();
  private escortTold = -99;
  /** This year: each town -> the towns whose carts passed through it. */
  private passing = new Map<number, Map<number, number>>();
  /** Towns the Chronicle has named as crossroads. */
  private crossroadsTold = new Set<number>();
  /** Towns that were crossroads last year: their inns and markets prosper. */
  readonly crossroads = new Set<number>();

  constructor(private sim: Sim) {}

  // ---------------------------------------------------------------- prices

  /** How full a village's store of a ware is (0 = empty, 1 = full). */
  fill(v: Village, w: Ware): number {
    if (w === 'food') {
      const cap = Math.min(v.population, this.sim.buildings.foodRoom(v)) * CONFIG.economy.foodEatenPerPerson * this.sim.storedYears(v);
      return cap > 0 ? Math.min(1.5, v.food / cap) : 1;
    }
    return Math.min(1.5, v.store[w] / Math.max(1, this.sim.resources.cap(v, w)));
  }

  /** What a village pays for (or asks for) one unit: dear when it has little, cheap when it has plenty. */
  price(v: Village, w: Ware): number {
    const t = CONFIG.trade;
    const f = this.fill(v, w);
    // Hungry villages pay far more for food.
    const want = w === 'food' && v.surplus < 0 ? 0.6 : 0;
    return t.basePrice[w] * Math.max(t.minPriceFactor, Math.min(t.maxPriceFactor, t.maxPriceFactor - (t.maxPriceFactor - t.minPriceFactor) * f + want));
  }

  stock(v: Village, w: Ware): number {
    return w === 'food' ? v.food : v.store[w];
  }

  private take(v: Village, w: Ware, n: number): void {
    if (w === 'food') v.food -= n;
    else v.store[w] -= n;
  }

  private give(v: Village, w: Ware, n: number): void {
    if (w === 'food') v.food += n;
    else v.store[w] += n;
  }

  // ---------------------------------------------------------------- the year and the month

  /**
   * Coin buys what the land can't give: a town with a market place, short of food or of what its builders
   * and smiths need, buys from passing merchants at a dear price, out of its own purse and then the crown's
   * treasury (which pays for grain in a famine). Not while besieged or blockaded: no merchant gets through.
   */
  private merchants(): void {
    const sim = this.sim;
    const M = CONFIG.trade.merchants;
    if (sim.tick % M.everyMonths !== 0) return;
    for (const v of sim.villages) {
      if (!sim.buildings.has(v, 'market') || sim.war.besieged(v) || sim.blockaded(v)) continue;
      const civ = sim.civ(v.civId);
      const crown = civ ? civ.treasury : 0;
      const buy = (w: Ware, want: number, crownHelps: boolean): void => {
        if (want <= 0) return;
        const each = CONFIG.trade.basePrice[w] * M.markup;
        const purse = v.coins - M.keepCoins;
        const can = Math.max(0, purse) + (crownHelps ? Math.max(0, crown - M.crownKeeps) : 0);
        const n = Math.min(want, can / each, CONFIG.trade.maxLoad[w] * M.loads);
        if (n < (CONFIG.trade.minLoad[w] ?? 1)) return;
        let cost = n * each;
        const fromPurse = Math.min(Math.max(0, purse), cost);
        v.coins -= fromPurse;
        cost -= fromPurse;
        if (civ && cost > 0) civ.treasury = Math.max(0, civ.treasury - cost); // (never below nothing through rounding)
        this.give(v, w, n);
        this.bought.set(w, (this.bought.get(w) ?? 0) + n);
      };
      // Food: up to half a year's eating, when the town has less than that and is not making enough.
      const eat = v.population * CONFIG.economy.foodEatenPerPerson;
      if (v.food < eat * M.foodBelowYears && v.surplus <= eat * 0.05) buy('food', eat * M.foodBelowYears - v.food, true);
      if (v.population < M.goodsFromPeople) continue;
      // Timber and stone for the builders, when the store is all but bare.
      for (const w of ['wood', 'stone'] as Ware[]) if (v.store[w as Good] < M.lowStock) buy(w, M.lowStock * 2 - v.store[w as Good], false);
      // Metal for a town with a smithy and nothing on the anvil.
      if (sim.buildings.has(v, 'smithy')) {
        const metal = sim.tech.knows(v.civId, 'iron') ? 'iron' : 'copper';
        if (v.store[metal] < M.lowMetal) buy(metal, M.lowMetal * 2 - v.store[metal], sim.war.enemyOf(v.civId) !== null);
      }
    }
  }

  /** Goods bought from merchants since the world began (for the reports and testing). */
  readonly bought = new Map<string, number>();

  /** Each month: villages earn, traders set out, caravans walk, robbers strike. */
  monthly(): void {
    const t = CONFIG.trade;
    const months = CONFIG.time.ticksPerYear;
    for (const v of this.sim.villages) {
      // Crafts and small trades in town.
      const coined = 1 + (this.sim.tech.knows(v.civId, 'currency') ? CONFIG.tech.currencyBonus * this.sim.buildings.gain(v, 'market') : 0);
      // Crafts slow when people are hiding from a battle (less so behind walls, where work goes on).
      const rural = this.sim.civ(v.civId)?.capitalId === v.id ? 1 : t.villageCraftShare;
      v.coins += (v.population * t.coinsPerPersonPerYear * rural * coined * (1 - v.alarm * 0.5)) / months;
      // Gold and silver go to the mint a little at a time.
      for (const m of ['gold', 'silver'] as const) {
        const n = v.store[m] * (t.mintSharePerYear / months);
        v.store[m] -= n;
        v.coins += n * t.mintValue[m] * (1 + CONFIG.works.mintValue * this.sim.buildings.gain(v, 'mint'));
      }
      if (this.sim.tick % t.tradeEveryMonths === v.id % t.tradeEveryMonths) this.sendTrader(v);
    }
    this.merchants();
    this.buildRoads();
    this.payGuards();
    this.walk();
    this.robbers();
  }

  /** Road crews pave the busiest worn tracks near home, one tile at a time, with stone, timber and time. */
  private buildRoads(): void {
    const R = CONFIG.roads;
    const sim = this.sim;
    const W = sim.world.width;
    // Worn tracks not yet paved, by the village whose land they cross.
    const worn = new Map<number, number[]>();
    for (const [i, n] of this.wear) {
      if (n < CONFIG.trade.roadWear || this.paved.has(i)) continue;
      const o = sim.owner[i];
      if (!o) continue;
      const list = worn.get(o);
      if (list) list.push(i);
      else worn.set(o, [i]);
    }
    for (const v of sim.villages) {
      if (v.population < R.minPopulation || v.alarm > 0.3 || v.food <= 0) continue;
      let job = this.paving.get(v.id);
      if (job && (this.paved.has(job.tile) || sim.owner[job.tile] !== v.id)) job = undefined;
      if (!job) {
        let best = -1;
        let bestScore = -Infinity;
        for (const i of worn.get(v.id) ?? []) {
          const d = Math.hypot((i % W) - v.x, Math.floor(i / W) - v.y);
          if (d > R.reachTiles) continue;
          // The busiest stretch nearest home first.
          const score = (this.wear.get(i) ?? 0) - d * 1.5;
          if (score > bestScore) {
            bestScore = score;
            best = i;
          }
        }
        if (best < 0) continue;
        job = { tile: best, work: 0 };
        this.paving.set(v.id, job);
      }
      // No stone or timber, no road: the crew waits.
      if (v.store.stone < R.stonePerTile || v.store.wood < R.woodPerTile) continue;
      job.work += Math.min(R.maxCrew, Math.max(1, v.population * R.crewShare));
      if (job.work < R.workPerTile) continue;
      v.store.stone -= R.stonePerTile;
      v.store.wood -= R.woodPerTile;
      this.paved.add(job.tile);
      this.paving.delete(v.id);
      this.roadVersion++;
      const n = (this.pavedBy.get(v.id) ?? 0) + 1;
      this.pavedBy.set(v.id, n);
      if (n === 1) sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${v.name} paved its first stretch of road with stone, so carts and travellers could go faster.` });
    }
  }

  // ---------------------------------------------------------------- escorts

  /** How dangerous the road from a village along this path looks to it (0 to 1). */
  danger(v: Village, path: Point[]): number {
    const e = CONFIG.escorts;
    let d = this.wary.get(v.id) ?? 0;
    if (this.sim.war.enemyOf(v.civId) !== null) d += e.warDanger;
    for (const camp of this.sim.bandits.camps) {
      if (camp.rogues <= 0) continue;
      let near = false;
      for (let k = 0; k < path.length && !near; k += 2) near = Math.abs(path[k].x - camp.x) < e.banditTiles && Math.abs(path[k].y - camp.y) < e.banditTiles;
      if (near) d += Math.min(1, camp.rogues / e.banditDangerAt) * 0.6;
    }
    return Math.min(1, d);
  }

  /**
   * Hire guards for a cart about to set out, when it is worth it: the village weighs what the load
   * is worth and how dangerous the road looks against the cost of hiring and paying the guards.
   */
  private hireGuards(v: Village, c: Caravan): void {
    const e = CONFIG.escorts;
    const danger = this.danger(v, c.path);
    if (danger <= 0.05) return;
    // At risk: the cart and trader, the load going out and the takings coming back, or the tax coin.
    const worth = e.cartWorth + c.coins + (c.ware ? c.amount * this.price(v, c.ware) * 2 : 0) + (c.horse ? CONFIG.trade.basePrice.horses : 0);
    let len = 0;
    for (let k = 1; k < c.path.length; k++) len += Math.hypot(c.path[k].x - c.path[k - 1].x, c.path[k].y - c.path[k - 1].y);
    // Out and (for traders) back again.
    const months = (len / CONFIG.trade.tilesPerMonth) * (c.kind === 'trade' ? 2 : 1);
    const perGuard = e.hireCost + e.wagePerMonth * months;
    let best = 0;
    let bestNet = -danger * worth;
    for (let n = 1; n <= e.maxGuards; n++) {
      const net = -danger * worth * Math.pow(1 - e.stopShare, n) - perGuard * n;
      if (net > bestNet) {
        bestNet = net;
        best = n;
      }
    }
    best = Math.min(best, Math.floor(v.coins / e.hireCost));
    if (best <= 0) return;
    v.coins -= best * e.hireCost;
    c.guards = best;
  }

  /** Each month the guards on the road are paid; a village that cannot pay sees them walk off. */
  private payGuards(): void {
    const wage = CONFIG.escorts.wagePerMonth;
    for (const c of this.caravans) {
      if (c.guards <= 0) continue;
      const v = this.sim.village(c.fromId);
      if (!v) {
        c.guards = 0;
        continue;
      }
      const due = c.guards * wage;
      if (v.coins >= due) v.coins -= due;
      else {
        c.guards = Math.floor(v.coins / wage);
        v.coins -= c.guards * wage;
      }
    }
  }

  /** Attacked on the road: do the guards drive the robbers off? Some guards may fall even so. */
  fendOff(c: Caravan, by: string): boolean {
    const e = CONFIG.escorts;
    if (c.guards <= 0) return false;
    const rng = this.sim.rng;
    if (!rng.chance(1 - Math.pow(1 - e.stopShare, c.guards))) {
      c.guards = 0; // overwhelmed: the guards are killed or run
      return false;
    }
    if (rng.chance(e.guardFallsChance)) c.guards--;
    if (this.sim.tick - this.escortTold >= 24) {
      this.escortTold = this.sim.tick;
      const from = this.sim.village(c.fromId);
      this.sim.emit({ kind: 'roadNews', tick: this.sim.tick, text: `Hired guards walking with a ${c.kind === 'tax' ? 'tax cart' : 'trader'} of ${from?.name ?? 'a town'} drove off ${by} on the road and saved the load.` });
    }
    return true;
  }

  /** A cart was lost: its village grows warier of the roads. */
  lost(c: Caravan): void {
    const id = c.fromId;
    this.wary.set(id, Math.min(1, (this.wary.get(id) ?? 0) + CONFIG.escorts.lostDangerPerRobbery));
  }

  /** How much faster feet, hooves and wheels go on this spot: a paved road, a worn track, or open ground. */
  roadSpeed(x: number, y: number): number {
    const W = this.sim.world.width;
    const i = Math.floor(y) * W + Math.floor(x);
    if (this.paved.has(i)) return CONFIG.roads.pavedSpeed;
    if (this.worn.has(i)) return CONFIG.roads.trackSpeed;
    return 1;
  }

  /** Once a year: the court spends part of the treasury, and tax collectors set out for the capital. */
  yearly(): void {
    for (const civ of this.sim.livingCivs()) {
      civ.treasury *= 1 - CONFIG.trade.courtUpkeepShare;
    }
    for (const [id, w] of this.wary) {
      const left = w * (1 - CONFIG.escorts.dangerFadePerYear);
      if (left < 0.02) this.wary.delete(id);
      else this.wary.set(id, left);
    }
    // Crossroads: towns many others' carts pass through grow rich on inns and markets.
    this.crossroads.clear();
    for (const [id, seen] of this.passing) {
      const v = this.sim.village(id);
      if (!v || seen.size < CONFIG.trade.crossroadsTowns) continue;
      this.crossroads.add(id);
      if (this.crossroadsTold.has(id)) continue;
      this.crossroadsTold.add(id);
      this.sim.emit({ kind: 'roadNews', tick: this.sim.tick, text: `${v.name} became a crossroads: carts from ${seen.size} towns passed through it in a year, and its inns and markets grew busy.` });
    }
    this.passing.clear();
    // Famous merchants bring their towns rich.
    for (const v of this.sim.villages) v.coins += this.sim.notables.trade(v);
    // Unused roads grow over.
    for (const [i, n] of this.wear) {
      const left = n * (1 - CONFIG.trade.roadFadePerYear);
      if (this.paved.has(i)) continue; // paved roads stay
      // A road, once worn, stays a road until it has grown well over (not the moment traffic dips).
      if (this.worn.has(i) && left < CONFIG.trade.roadWear * CONFIG.trade.roadKeepShare) {
        this.worn.delete(i);
        this.roadVersion++;
      }
      if (left < 0.5) this.wear.delete(i);
      else this.wear.set(i, left);
    }
    for (const civ of this.sim.livingCivs()) {
      const capital = this.sim.village(civ.capitalId);
      if (!capital) continue;
      const rate = this.taxRate(civ);
      for (const v of this.sim.villagesOf(civ.id)) {
        // A disloyal village holds back some or all of what it owes.
        const raised = v.coins * rate * (v === capital ? 1 : this.sim.loyalty.compliance(v));
        if (raised < 1) continue;
        v.coins -= raised;
        // The governor takes a cut on the way.
        const due = this.sim.governors.skim(v, raised);
        if (v === capital) {
          civ.treasury += due;
          continue;
        }
        const path = this.route(v, capital);
        if (!path) {
          civ.treasury += due; // no road: sent by other means
          continue;
        }
        const cart = this.newCaravan('tax', civ.id, v, capital, null, 0, due, path);
        this.hireGuards(v, cart);
        this.caravans.push(cart);
      }
    }
  }

  /** Share of each village's purse its chief takes each year. */
  taxRate(civ: Civ): number {
    const t = CONFIG.trade;
    const chief = this.sim.characters.get(civ.chiefId);
    return t.taxRate + (chief ? t.taxByTrait[chief.trait] : 0);
  }

  // ---------------------------------------------------------------- traders

  private sendTrader(v: Village): void {
    const t = CONFIG.trade;
    const out = this.caravans.filter((c) => c.kind === 'trade' && c.fromId === v.id).length;
    if (out >= Math.min(t.maxTradersPerVillage, 1 + Math.floor(v.population / t.peoplePerTrader))) return;
    let best: { to: Village; ware: Ware; load: number; gain: number } | null = null;
    // A trader with a horse carries a full load; on foot, much less. Horses for sale walk themselves.
    const horse = v.store.horses >= 1;
    for (const w of WARES) {
      if (this.fill(v, w) < t.sellAboveFill) continue;
      const spare = this.stock(v, w) - this.keep(v, w);
      const carry = horse || w === 'horses' ? 1 : t.footLoadShare;
      const load = Math.min(t.maxLoad[w] * carry, spare);
      if (load < t.minLoad[w]) continue;
      const here = this.price(v, w);
      for (const o of this.sim.villages) {
        if (o === v || this.fill(o, w) > this.fill(v, w) - t.fillGap) continue;
        if (!this.canTrade(v, o)) continue;
        const d = Math.hypot(o.x - v.x, o.y - v.y);
        if (d > t.maxTradeTiles * (this.sails(v) ? 2 : 1)) continue;
        const there = this.price(o, w);
        if (there < here * t.minMarkup) continue;
        // Worth the walk: profit per unit, less for long roads.
        const affordable = Math.min(load, o.coins / there);
        if (affordable < t.minLoad[w]) continue;
        const gain = (there - here) * affordable - d * t.costPerTile;
        if (gain > 0 && (!best || gain > best.gain)) best = { to: o, ware: w, load: affordable, gain };
      }
    }
    if (!best) return;
    const path = this.route(v, best.to);
    if (!path) return;
    // A ship's hold takes more than a cart, but still only so much.
    const W = this.sim.world.width;
    if (path.some((p) => this.sim.world.tiles[Math.floor(p.y) * W + Math.floor(p.x)] === Tile.Water)) {
      best.load = Math.min(best.load * t.shipLoad, this.stock(v, best.ware) - this.keep(v, best.ware), best.to.coins / this.price(best.to, best.ware), t.maxLoad[best.ware] * t.shipLoad);
    }
    this.take(v, best.ware, best.load);
    const c = this.newCaravan('trade', v.civId, v, best.to, best.ware, best.load, 0, path);
    if (best.ware !== 'horses' && v.store.horses >= 1) {
      v.store.horses -= 1;
      c.horse = true;
    }
    this.hireGuards(v, c);
    this.caravans.push(c);
  }

  /** What a village never sells: enough for itself. */
  private keep(v: Village, w: Ware): number {
    if (w === 'food') return v.population * CONFIG.economy.foodEatenPerPerson * (CONFIG.trade.keepFoodYears + (this.sim.planner.threatened(v) ? CONFIG.trade.siegeKeepYears : 0));
    // Never what the town is saving for.
    return Math.max(this.sim.resources.cap(v, w) * CONFIG.trade.keepShare, this.sim.planner.held(v, w, 'works'));
  }

  /** Same people, or two peoples at peace whose borders have met. */
  canTrade(a: Village, b: Village): boolean {
    if (a.civId === b.civId) return true;
    if (this.sim.war.isFoe(a.civId, b.civId)) return false;
    // Nobody deals with a town of outlaws until it has made something of its name.
    const O = CONFIG.outlaws;
    // Nor with rebels, until other rulers recognise them.
    if (this.sim.isRebel(a.civId) || this.sim.isRebel(b.civId)) return false;
    if ((this.sim.civ(a.civId)?.stigma ?? 0) > O.noTradeAbove || (this.sim.civ(b.civId)?.stigma ?? 0) > O.noTradeAbove) return false;
    return this.sim.metPairs.has(pairKey(a.civId, b.civId)) && this.sim.knowsOf(a.civId, b);
  }

  private newCaravan(kind: Caravan['kind'], civId: number, from: Village, to: Village, ware: Ware | null, amount: number, coins: number, path: Point[]): Caravan {
    const p = path[0];
    return { id: this.nextId++, kind, civId, fromId: from.id, toId: to.id, ware, amount, coins, path, along: 0, x: p.x, y: p.y, prevX: p.x, prevY: p.y, leg: 'out', horse: false, guards: 0 };
  }

  // ---------------------------------------------------------------- walking

  private walk(): void {
    const speed = CONFIG.trade.tilesPerMonth;
    const done: Caravan[] = [];
    for (const c of this.caravans) {
      c.prevX = c.x;
      c.prevY = c.y;
      // A trader with a horse goes faster; one on foot, slower.
      // Roads speed everyone up: a paved road most of all.
      c.along += speed * this.roadSpeed(c.x, c.y) * (c.kind === 'trade' ? (c.horse || c.ware === 'horses' ? CONFIG.trade.horseSpeed : CONFIG.trade.footSpeed) : 1);
      const [x, y, end] = pointAlong(c.path, c.along);
      c.x = x;
      c.y = y;
      // Wear the ground along the stretch walked this month.
      const W = this.sim.world.width;
      for (let k = 0; k <= 3; k++) {
        const f = k / 3;
        const i = Math.floor(c.prevY + (y - c.prevY) * f) * W + Math.floor(c.prevX + (x - c.prevX) * f);
        if (this.sim.world.tiles[i] === Tile.Water) continue; // ships leave no road
        const was = this.wear.get(i) ?? 0;
        const now = was + 1;
        this.wear.set(i, now);
        if (now >= CONFIG.trade.roadWear && !this.worn.has(i)) {
          this.worn.add(i);
          this.roadVersion++;
        }
      }
      this.passThrough(c);
      if (end) {
        c.passed = undefined;
        if (this.arrive(c)) done.push(c);
      }
    }
    if (done.length) this.caravans = this.caravans.filter((c) => !done.includes(c));
  }

  /**
   * A cart passing through a town on its way somewhere else: its inns earn a
   * little, and a foreign trader pays a toll at the town's border.
   */
  private passThrough(c: Caravan): void {
    const sim = this.sim;
    const W = sim.world.width;
    const id = sim.owner[Math.floor(c.y) * W + Math.floor(c.x)];
    if (!id || id === c.fromId || id === c.toId || c.passed?.includes(id)) return;
    const v = sim.village(id);
    if (!v) return;
    (c.passed ??= []).push(id);
    const seen = this.passing.get(id) ?? new Map<number, number>();
    this.passing.set(id, seen);
    const home = c.leg === 'out' ? c.fromId : c.toId;
    seen.set(home, (seen.get(home) ?? 0) + 1);
    v.coins += CONFIG.trade.innCoinsPerCart;
    if (c.kind !== 'trade' || v.civId === c.civId) return;
    const T = CONFIG.trade;
    const load = c.ware ? c.amount * (T.basePrice[c.ware] ?? 1) : 0;
    let toll = T.tollShare * (load + c.coins);
    // Paid from the takings, or by the town that sent it.
    const fromPurse = Math.min(c.coins, toll);
    c.coins -= fromPurse;
    toll -= fromPurse;
    const sender = sim.village(home);
    const rest = sender ? Math.min(sender.coins, toll) : 0;
    if (sender) sender.coins -= rest;
    v.coins += fromPurse + rest;
  }

  /** Reached the end of the road. Returns true when the caravan is finished. */
  private arrive(c: Caravan): boolean {
    const to = this.sim.village(c.toId);
    const from = this.sim.village(c.fromId);
    if (c.kind === 'tax') {
      const civ = this.sim.civ(c.civId);
      // The capital may have fallen on the way: the coins go wherever the chief now sits.
      if (civ && civ.alive) civ.treasury += c.coins;
      return true;
    }
    // Traders and tax men carry sickness with them.
    if (to && from) this.sim.catchPlague(to, from);
    if (c.leg === 'out') {
      if (!to || !c.ware) return true;
      const price = this.price(to, c.ware);
      const pay = Math.min(to.coins, c.amount * price);
      to.coins -= pay;
      this.give(to, c.ware, c.amount);
      c.coins = pay;
      c.amount = 0;
      // Told once for each pair of peoples, and once for each people's first trade at home.
      const key = from ? (from.civId === to.civId ? `home-${from.civId}` : pairKey(from.civId, to.civId)) : '';
      if (from && !this.told.has(key)) {
        this.told.add(key);
        this.sim.emit({ kind: 'tradeBegan', tick: this.sim.tick, fromName: from.name, toName: to.name, ware: c.ware, sameCiv: from.civId === to.civId });
      }
      // Turn round and walk home with the takings.
      c.path = [...c.path].reverse();
      c.along = 0;
      c.leg = 'home';
      [c.fromId, c.toId] = [c.toId, c.fromId];
      return false;
    }
    // Home again, and the horse back in its stall.
    if (to) {
      to.coins += c.coins;
      if (c.horse) to.store.horses += 1;
      // Turned back by a blockade: the load comes home unsold.
      if (c.ware && c.amount > 0) this.give(to, c.ware, c.amount);
    }
    return true;
  }

  /** Turn round where they stand and walk back the way they came, load and all. */
  turnBack(c: Caravan): void {
    if (c.leg === 'home' && c.kind !== 'tax') return;
    const along = Math.max(0, c.along);
    let walked = 0;
    let cut = c.path.length - 1;
    for (let i = 1; i < c.path.length; i++) {
      walked += Math.hypot(c.path[i].x - c.path[i - 1].x, c.path[i].y - c.path[i - 1].y);
      if (walked >= along) {
        cut = i;
        break;
      }
    }
    // From where they stand, back along the road.
    c.path = [{ x: c.x, y: c.y }, ...c.path.slice(0, cut).reverse()];
    c.along = 0;
    if (c.kind === 'tax') {
      // A tax cart that turns back carries the coins home to its town, to try again another year.
      c.kind = 'trade';
      c.ware = null;
      c.amount = 0;
    }
    c.leg = 'home';
    [c.fromId, c.toId] = [c.toId, c.fromId];
  }

  /** Traders who see enemy soldiers on the road ahead turn back before they are caught. */
  private spotEnemies(): void {
    const sight = CONFIG.trade.fleeSightTiles;
    for (const c of this.caravans) {
      if (c.leg === 'home') continue;
      if (this.sim.war.enemiesOf(c.civId).length === 0) continue;
      const seen = this.sim.war.soldiers.some((s) => this.sim.war.isFoe(c.civId, s.civId) && s.hp > 0 && !s.routed && Math.abs(s.x - c.x) < sight && Math.abs(s.y - c.y) < sight);
      if (seen) this.turnBack(c);
    }
  }

  /** Enemy soldiers rob traders and tax collectors they catch. */
  private robbers(): void {
    this.spotEnemies();
    const reach = CONFIG.trade.robReachTiles;
    const robbed: Caravan[] = [];
    for (const c of this.caravans) {
      if (this.sim.war.enemiesOf(c.civId).length === 0) continue;
      const thief = this.sim.war.soldiers.find((s) => this.sim.war.isFoe(c.civId, s.civId) && Math.abs(s.x - c.x) < reach && Math.abs(s.y - c.y) < reach);
      if (!thief) continue;
      if (this.fendOff(c, this.sim.civ(thief.civId)?.name ?? 'the enemy')) continue;
      this.lost(c);
      robbed.push(c);
      const home = this.sim.village(thief.homeId);
      if (home) {
        home.coins += c.coins;
        if (c.ware && c.amount > 0) this.give(home, c.ware, c.amount);
        if (c.horse) home.store.horses += 1;
      }
      const victim = this.sim.civ(c.civId);
      const enemy = thief.civId;
      const robber = this.sim.civ(enemy);
      // The Chronicle hears of it now and then, not every time.
      const key = pairKey(c.civId, enemy);
      const last = this.lastRobTold.get(key) ?? -Infinity;
      if (victim && robber && this.sim.tick - last >= 24) {
        this.lastRobTold.set(key, this.sim.tick);
        this.sim.emit({ kind: 'caravanRobbed', tick: this.sim.tick, victim: victim.name, robber: robber.name, tax: c.kind === 'tax', coins: Math.round(c.coins), ware: c.ware, amount: Math.round(c.amount) });
      }
    }
    if (robbed.length) this.caravans = this.caravans.filter((c) => !robbed.includes(c));
    this.blockade();
  }

  /**
   * Besiegers ring a town and stop supplies getting in: any trader making for it
   * (even one from a people not at war) who comes near their soldiers is turned
   * back with the load still on the cart.
   */
  private blockade(): void {
    const sim = this.sim;
    const reach = CONFIG.trade.blockadeReachTiles;
    for (const c of this.caravans) {
      if (c.kind !== 'trade' || c.leg !== 'out') continue;
      const to = sim.village(c.toId);
      if (!to || !sim.war.besieged(to)) continue;
      if (sim.war.enemiesOf(to.civId).length === 0) continue;
      const guard = sim.war.soldiers.find((s) => sim.war.isFoe(to.civId, s.civId) && s.hp > 0 && Math.abs(s.x - c.x) < reach && Math.abs(s.y - c.y) < reach);
      if (!guard) continue;
      // Turn round where they stand and go home.
      this.turnBack(c);
      const key = `blockade-${to.id}`;
      const last = this.lastRobTold.get(key) ?? -Infinity;
      if (sim.tick - last >= 24) {
        this.lastRobTold.set(key, sim.tick);
        sim.emit({ kind: 'traderTurnedBack', tick: sim.tick, villageName: to.name, besieger: sim.civ(guard.civId)?.name ?? '?' });
      }
    }
  }

  // ---------------------------------------------------------------- roads

  /** A walking route between two villages over land, or null if there is none. */
  route(a: Village, b: Village): Point[] | null {
    // With a shipyard and Navigation, a village's ships sail to any shore.
    const sea = this.sails(a);
    // Houses and walls go up and come down: roads are found again round them.
    if (this.routesNav !== this.sim.nav.version) {
      this.routes.clear();
      this.routesNav = this.sim.nav.version;
    }
    const key = `${a.id}-${b.id}${sea ? 's' : ''}`;
    if (this.routes.has(key)) return this.routes.get(key)!;
    const rev = this.routes.get(`${b.id}-${a.id}${sea ? 's' : ''}`);
    if (rev !== undefined && this.sails(b) === sea) return rev ? [...rev].reverse() : null;
    const path = this.search(a, b, sea);
    this.routes.set(key, path);
    return path;
  }

  /** Breadth-first search over walkable tiles, then thinned to the corners. */
  /** Where a town's market place is: its stalls, or the middle of town until it has some. */
  marketAt(v: Village): [number, number] {
    if (this.sim.buildings.has(v, 'market')) {
      const s = this.sim.buildings.peek(v)?.spots.get('market') ?? civicSpots(this.sim, v)[1];
      if (s) return s;
    }
    return [v.x + 0.5, v.y + 0.5];
  }

  /** Does this village send its goods by ship? */
  sails(v: Village): boolean {
    return this.sim.buildings.has(v, 'shipyard') && this.sim.tech.knows(v.civId, 'navigation');
  }

  private search(a: Village, b: Village, sea = false): Point[] | null {
    const { width: W, height: H } = this.sim.world;
    // On land, the way round houses, halls and walls, along the roads.
    // From one town's market place to the other's: that is where traders load up and sell.
    const [ax, ay] = this.marketAt(a);
    const [bx, by] = this.marketAt(b);
    const land = this.sim.nav.path(ax, ay, bx, by, { civId: a.civId });
    if (land && (!sea || land.length > 0)) {
      if (Math.hypot(a.x - b.x, a.y - b.y) <= CONFIG.trade.maxTradeTiles * 2) return [{ x: ax, y: ay }, ...land, { x: bx, y: by }];
    }
    const limit = CONFIG.trade.maxTradeTiles * (sea ? 4 : 2);
    const start = a.y * W + a.x;
    const goal = b.y * W + b.x;
    const prev = new Map<number, number>([[start, -1]]);
    const queue = [start];
    for (let qi = 0; qi < queue.length; qi++) {
      const i = queue[qi];
      if (i === goal) break;
      const x = i % W;
      const y = Math.floor(i / W);
      if (Math.abs(x - a.x) + Math.abs(y - a.y) > limit) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        if (prev.has(ni)) continue;
        const ok = (tx: number, ty: number) => walkable(this.sim.world, tx, ty) || (sea && this.sim.world.tiles[ty * W + tx] === Tile.Water);
        if (!ok(nx, ny)) continue;
        // No cutting corners past mountains or water.
        if (dx && dy && (!ok(x + dx, y) || !ok(x, y + dy))) continue;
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

  /** Forget cached roads when villages appear or go (their squares may change hands). */
  forgetVillage(id: number): void {
    this.paving.delete(id);
    this.wary.delete(id);
    for (const k of [...this.routes.keys()]) {
      const [a, b] = k.split('-').map((n) => parseInt(n, 10));
      if (a === id || b === id) this.routes.delete(k);
    }
    // Caravans heading to a village that is gone turn round and carry their load home.
    for (const c of this.caravans) if (c.toId === id && c.kind !== 'tax' && c.leg === 'out') this.turnBack(c);
  }

  /** Is this tile a road: a worn dirt track or a paved one? */
  isRoad(i: number): boolean {
    return this.paved.has(i) || this.worn.has(i);
  }

  /** Paved road tiles on a village's land. */
  pavedNear(v: Village): number {
    let n = 0;
    for (const i of this.paved) if (this.sim.owner[i] === v.id) n++;
    return n;
  }

  /** Is this tile paved with stone? */
  isPaved(i: number): boolean {
    return this.paved.has(i);
  }

  /** Coins a nation holds: its treasury plus every village purse. */
  wealth(civId: number): number {
    let n = this.sim.civ(civId)?.treasury ?? 0;
    for (const v of this.sim.villagesOf(civId)) n += v.coins;
    return n;
  }
}

/** The point a given distance along a path, and whether that is the end. */
export function pointAlong(path: Point[], d: number): [number, number, boolean] {
  let left = d;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    if (left <= seg) {
      const f = seg > 0 ? left / seg : 1;
      return [a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, false];
    }
    left -= seg;
  }
  const last = path[path.length - 1];
  return [last.x, last.y, true];
}
