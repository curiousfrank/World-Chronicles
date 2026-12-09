// The sack of a town, house by house.
//
// When a town falls (or a raiding army breaks in), it is not stripped in a moment. The soldiers go from
// house to house, the outermost first: they break in, take what is there, cut down whoever stands in
// their way, and often put the torch to it on the way out. Workshops are stripped too: kit from the
// smithies and armouries, metal from the forges, grain from the mill and granary, coin from the mint.
//
// Everything taken is heaped in the square. Soldiers cannot carry much, so the army knocks wagons
// together from the timber it takes (or the town's own), each of which carries only so much, and
// sends them home under a small guard. A wagon on the road is fair game: the town's own soldiers, or
// outlaws, can fall on it and take the load. Pure logic: no drawing.

import { CONFIG } from '../config';
import type { Point, Sim, Village } from './sim';
import type { Walker } from './nav';
import { houseSpot, townSpread } from './town';
import { GOODS, type Good } from './resources';
import type { Soldier, TroopClass } from './war';

export type Loot = Partial<Record<Good | 'food' | 'coins', number>> & { kits?: Partial<Record<TroopClass, number>> };

export interface Sack {
  id: number;
  warId: number;
  villageId: number;
  /** Workshops and halls burned to the ground. */
  razed?: number;
  /** The nation sacking it, and where the wagons go. */
  civId: number;
  homeId: number;
  /** A raid ends the war when the sack is done; a conquest has already ended it. */
  raid: boolean;
  /** Houses still to be gone through (outermost first), and workshops. */
  houses: number[];
  works: string[];
  /** What the town had when the sack began, shared out among its houses. */
  share: Loot;
  /** Heaped in the square, waiting for a wagon. */
  pile: Loot;
  /** Everything taken, and everyone killed, for the Chronicle. */
  taken: number;
  killed: number;
  burned: number;
  months: number;
  done: boolean;
}

export interface Wagon extends Walker {
  id: number;
  civId: number;
  homeId: number;
  fromId: number;
  load: Loot;
  /** How heavy the load is, of what a wagon can carry. */
  weight: number;
  guards: number;
  /** No wagon: a few soldiers carrying the plunder on their backs. */
  onFoot?: boolean;
  /** A supply wagon taking food out to an army in the field (this war), not plunder home; back: going home empty. */
  supplyWar?: number;
  /** A supply wagon taking food out to a frontier fort (by its id). */
  fortId?: number;
  back?: boolean;
  prevX: number;
  prevY: number;
}

/** The goods that come out of each kind of workshop. */
const WORKS_GOODS: Record<string, (Good | 'food' | 'coins' | 'kits')[]> = {
  smithy: ['iron', 'kits'],
  forge: ['steel', 'iron', 'coal'],
  armourer: ['kits', 'steel'],
  weaponsmith: ['kits', 'steel'],
  armoury: ['kits'],
  mill: ['food'],
  windmill: ['food'],
  granary: ['food'],
  warehouse: ['wood', 'stone', 'wool', 'leather'],
  market: ['coins', 'wool', 'leather'],
  mint: ['coins', 'gold', 'silver'],
  stable: ['horses'],
  pasture: [],
  tannery: ['leather'],
  weaver: ['wool'],
};

const S = () => CONFIG.war.sack;

export class SackSystem {
  sacks: Sack[] = [];
  wagons: Wagon[] = [];
  private nextId = 1;

  constructor(private sim: Sim) {}

  /** Is this town being sacked now? */
  of(v: Village): Sack | undefined {
    return this.sacks.find((s) => s.villageId === v.id && !s.done);
  }

  /**
   * The sack begins: the soldiers of the victor who are in and round the town turn to plunder.
   * `share` of the stores, purse and kit is there to be found, spread through the houses and workshops.
   */
  begin(warId: number, v: Village, civId: number, raid: boolean, share: number, soldiers: Soldier[]): Sack | null {
    const sim = this.sim;
    if (this.of(v)) return null;
    const home = sim.village(sim.civ(civId)?.capitalId ?? -1);
    if (!home) return null;
    const unfit = sim.fire.unfitSet(v);
    const houses: number[] = [];
    for (let i = v.huts - 1; i >= 0; i--) if (!unfit.has(i)) houses.push(i);
    const w = sim.buildings.peek(v);
    const works = w ? [...w.spots.keys()].filter((b) => WORKS_GOODS[b]) : [];
    const loot: Loot = { coins: v.coins * share, food: v.food * share };
    for (const g of GOODS) loot[g] = v.store[g] * share;
    const kit = sim.war.kit(v);
    loot.kits = {};
    for (const k of Object.keys(kit) as TroopClass[]) loot.kits[k] = Math.floor(kit[k] * share);
    const sack: Sack = { id: this.nextId++, warId, villageId: v.id, civId, homeId: home.id, raid, houses, works, share: loot, pile: {}, taken: 0, killed: 0, burned: 0, months: 0, done: false };
    this.sacks.push(sack);
    let joined = 0;
    for (const s of soldiers) {
      if (s.civId !== civId || s.hp <= 0 || s.routed || s.leader || s.aboard !== undefined) continue;
      // Those at the town, and the besiegers in their lines; not those still fighting in the field.
      const d = Math.hypot(s.x - v.x - 0.5, s.y - v.y - 0.5);
      if (d > S().joinTiles && !(s.warId === warId && s.state === 'siege' && d < S().joinTiles * 3)) continue;
      if (s.state === 'fight' && d > townSpread(sim, v) + 2) continue;
      if (s.forageId !== undefined || s.forageSpot !== undefined) continue;
      s.sackId = sack.id;
      s.lootAt = undefined;
      joined++;
    }
    if (joined === 0) {
      // Nobody free to do it: the town is stripped the quick way.
      this.sacks.pop();
      return null;
    }
    return sack;
  }

  /**
   * A looter's turn: off to the next house, through the door, and out with what they find.
   * Returns false when they have nothing to loot (the sack is over), so they go back to soldiering.
   */
  act(s: Soldier, move: (s: Soldier, x: number, y: number) => boolean): boolean {
    const sim = this.sim;
    const sack = this.sacks.find((k) => k.id === s.sackId);
    const v = sack ? sim.village(sack.villageId) : undefined;
    if (!sack || sack.done || !v) {
      s.sackId = undefined;
      s.lootAt = undefined;
      return false;
    }
    // Far from the town: march in first, then pick a door.
    const far = s.lootAt === undefined && Math.hypot(v.x + 0.5 - s.x, v.y + 0.5 - s.y) > townSpread(sim, v) + 2;
    // They go at a march between houses: there is nobody to fight but the odd householder.
    s.state = 'march';
    if (far) {
      this.walkTo(s, v.x + 0.5, v.y + 0.5, move);
      return true;
    }
    // Pick a door: a house no one has gone into yet, or a workshop.
    if (s.lootAt === undefined) {
      if (sack.works.length > 0 && sim.rng.chance(0.3)) s.lootAt = -1;
      else if (sack.houses.length > 0) s.lootAt = sack.houses.shift()!;
      else if (sack.works.length > 0) s.lootAt = -1;
      else {
        // Nothing left: they gather in the square.
        move(s, v.x + 0.5 + ((s.id * 0.37) % 1) - 0.5, v.y + 0.5 + ((s.id * 0.61) % 1) - 0.5);
        return true;
      }
      s.lootWait = S().substepsPerHouse;
    }
    let at: Point;
    let work: string | undefined;
    if (s.lootAt < 0) {
      work = sack.works[0];
      const w = sim.buildings.peek(v);
      const p = work ? w?.spots.get(work as never) : undefined;
      if (!work || !p) {
        sack.works.shift();
        s.lootAt = undefined;
        return true;
      }
      at = { x: p[0], y: p[1] };
    } else {
      if (s.lootAt >= v.huts) {
        s.lootAt = undefined;
        return true;
      }
      const [hx, hy] = houseSpot(sim, v, s.lootAt);
      at = { x: hx, y: hy };
    }
    if (Math.hypot(at.x - s.x, at.y - s.y) > 0.45) {
      if (!this.walkTo(s, at.x, at.y, move)) {
        // Can't get there: try another door.
        s.lootWait = (s.lootWait ?? 0) - 1;
        if ((s.lootWait ?? 0) < -6) s.lootAt = undefined;
      }
      return true;
    }
    // Inside: it takes a while to break in and go through a house.
    if ((s.lootWait = (s.lootWait ?? 0) - 1) > 0) return true;
    if (work !== undefined) {
      if (sack.works[0] === work) sack.works.shift();
      this.stripWorks(sack, v, work);
      // Stripped, then put to the torch: the workshop is gone and must be built again from nothing.
      this.sim.buildings.raze(v, work as never);
      sack.razed = (sack.razed ?? 0) + 1;
    } else this.stripHouse(sack, v, s, s.lootAt);
    s.lootAt = undefined;
    return true;
  }

  /** A step along the way to a spot: through the gate and along the streets. */
  private walkTo(s: Soldier, x: number, y: number, move: (s: Soldier, x: number, y: number) => boolean): boolean {
    const sim = this.sim;
    const key = Math.floor(y) * sim.world.width + Math.floor(x);
    if (s.lootRouteTo !== key || !s.lootRoute) {
      s.lootRoute = sim.nav.path(s.x, s.y, x, y, {}) ?? [];
      s.lootRouteTo = key;
    }
    while (s.lootRoute.length > 1 && Math.hypot(s.lootRoute[0].x - s.x, s.lootRoute[0].y - s.y) < 0.4) s.lootRoute.shift();
    const next = s.lootRoute.length > 1 ? s.lootRoute[0] : { x, y };
    return move(s, next.x, next.y);
  }

  /** A house gone through: its share of the town's goods taken, whoever resists cut down, and the torch. */
  private stripHouse(sack: Sack, v: Village, s: Soldier, i: number): void {
    const sim = this.sim;
    const K = S();
    const left = sack.houses.length + 1;
    // Each house holds its share of what is left of the town's goods.
    const take = (g: Good | 'food' | 'coins', amount: number) => {
      const have = g === 'food' ? v.food : g === 'coins' ? v.coins : v.store[g];
      const n = Math.max(0, Math.min(have, amount));
      if (n <= 0) return;
      if (g === 'food') v.food -= n;
      else if (g === 'coins') v.coins -= n;
      else v.store[g] -= n;
      sack.pile[g] = (sack.pile[g] ?? 0) + n;
      sack.taken += g === 'coins' ? n : n;
    };
    for (const g of ['coins', 'food', ...GOODS] as const) {
      const want = (sack.share[g] ?? 0) / left;
      sack.share[g] = Math.max(0, (sack.share[g] ?? 0) - want);
      take(g, want);
    }
    // The household: some resist, and some are killed whether they do or not.
    const perHouse = v.population / Math.max(1, v.huts);
    const dead = Math.min(v.population - 1, Math.round(perHouse * (sack.raid ? CONFIG.war.raids.killedShare : CONFIG.war.sackedShare) + (sim.rng.chance(0.5) ? 0.5 : 0)));
    if (dead > 0) {
      v.population -= dead;
      v.deathsThisYear += dead;
      sack.killed += dead;
    }
    if (sim.rng.chance(K.resistChance * Math.min(1, perHouse / 4))) {
      // A father with an axe, a son with a bow: the looter may be hurt, or worse.
      s.hp -= K.resistDamage * (0.5 + sim.rng.next());
    }
    // On the way out, the torch: every house the looters go through is fired.
    {
      sim.fire.ignite(v, i, CONFIG.fire.torchFire, 'war');
      sack.burned++;
      if (v.burnUntil < sim.tick) v.burnedHuts = 0;
      v.burnedHuts++;
      v.burnUntil = sim.tick + CONFIG.war.fireMonths;
    }
  }

  /** A workshop stripped of what it makes and keeps: kit from the smithies, grain from the mill, and so on. */
  private stripWorks(sack: Sack, v: Village, work: string): void {
    if (work === 'pasture') {
      // The pens are broken open and the herds driven off: horses to ride home, the rest butchered for the march.
      const A = this.sim.animals;
      for (const h of A.tamedOf(v)) {
        const n = Math.floor(h.count * S().penTaken);
        if (n <= 0) continue;
        h.count -= n;
        if (h.kind === 'horse') sack.pile.horses = (sack.pile.horses ?? 0) + n;
        else sack.pile.food = (sack.pile.food ?? 0) + n * (CONFIG.animals.foodPerAnimal[h.kind] ?? 0);
        sack.taken += n;
      }
      A.herds = A.herds.filter((h) => h.tamedBy !== v.id || h.count > 0);
      return;
    }
    for (const g of WORKS_GOODS[work] ?? []) {
      if (g === 'kits') {
        const kit = this.sim.war.kit(v);
        for (const k of Object.keys(kit) as TroopClass[]) {
          const n = Math.min(kit[k], sack.share.kits?.[k] ?? 0);
          if (n <= 0) continue;
          kit[k] -= n;
          sack.share.kits![k] = 0;
          sack.pile.kits ??= {};
          sack.pile.kits[k] = (sack.pile.kits[k] ?? 0) + n;
          sack.taken += n * 5;
        }
        continue;
      }
      // A workshop holds a good part of what is left of its goods.
      const n = (sack.share[g] ?? 0) * 0.5;
      const have = g === 'food' ? v.food : g === 'coins' ? v.coins : v.store[g];
      const got = Math.max(0, Math.min(have, n));
      if (got <= 0) continue;
      sack.share[g] = Math.max(0, (sack.share[g] ?? 0) - got);
      if (g === 'food') v.food -= got;
      else if (g === 'coins') v.coins -= got;
      else v.store[g] -= got;
      sack.pile[g] = (sack.pile[g] ?? 0) + got;
      sack.taken += got;
    }
  }

  /** How heavy a load is, in wagon loads' units. */
  private weight(l: Loot): number {
    const W = S().weight;
    let n = 0;
    for (const [g, a] of Object.entries(l)) {
      if (g === 'kits') {
        for (const k of Object.values(a as Record<string, number>)) n += k * W.kit;
        continue;
      }
      n += (a as number) * ((W as Record<string, number>)[g] ?? 1);
    }
    return n;
  }

  /** Once a month: wagons are built and loaded, wagons travel, and finished sacks are wound up. */
  monthly(): void {
    const sim = this.sim;
    const K = S();
    for (const sack of this.sacks) {
      if (sack.done) continue;
      sack.months++;
      const v = sim.village(sack.villageId);
      const looters = sim.war.soldiers.filter((s) => s.sackId === sack.id && s.hp > 0);
      let finished = !v || looters.length === 0 || sack.months > K.maxMonths || (sack.houses.length === 0 && sack.works.length === 0 && looters.every((s) => s.lootAt === undefined));
      // Word of a relief army on its way: better to leave with what they have than lose it all, and their lives.
      if (!finished && v) {
        // Only a real army on its way counts: not townsfolk, disarmed men walking home, or the beaten and fleeing.
        const coming = sim.war.soldiers.filter((s) => (v.civId === sack.civId ? sim.war.isFoe(sack.civId, s.civId) : s.civId === v.civId) && s.hp > 0 && !s.routed && !s.disarmed && s.state !== 'return' && s.kind !== 'militia' && Math.hypot(s.x - v.x, s.y - v.y) < K.reliefSightTiles).length;
        // Weighed against the whole host at hand, not only the men busy plundering.
        const host = sim.war.soldiers.filter((s) => s.civId === sack.civId && s.hp > 0 && !s.routed && Math.hypot(s.x - v.x, s.y - v.y) < K.reliefSightTiles).length;
        // The longer they stay, and the more they have already, the readier they are to go.
        const greed = Math.max(0, 1 - sack.months / K.maxMonths);
        if (coming >= K.reliefMin && coming >= host * K.reliefFear * (0.5 + greed)) {
          finished = true;
          sim.emit({ kind: 'roadNews', tick: sim.tick, text: `Hearing that ${coming} soldiers of ${v.civId === sack.civId ? 'the enemy' : sim.civ(v.civId)?.name ?? 'the enemy'} were coming to relieve ${v.name}, its plunderers loaded what they had taken and made off before they could be caught.` });
        }
      }
      if (v) sim.looted.set(v.id, sim.tick);
      // Load wagons from the heap in the square: a full one leaves now; at the end, every last scrap.
      if (v) this.loadWagons(sack, v, finished, looters);
      if (!finished) continue;
      sack.done = true;
      for (const s of looters) {
        s.sackId = undefined;
        s.lootAt = undefined;
      }
      if (v && sack.taken + sack.killed + sack.burned === 0) {
        sim.emit({ kind: 'roadNews', tick: sim.tick, text: `The soldiers of ${sim.civ(sack.civId)?.name ?? '?'} who were to sack ${v.name} were too few or too slow to get far: the town was spared the worst.` });
      } else if (v) {
        sim.emit({
          kind: 'roadNews',
          tick: sim.tick,
          text: `The soldiers of ${sim.civ(sack.civId)?.name ?? '?'} went through ${v.name} house by house for ${sack.months} month${sack.months === 1 ? '' : 's'}: ${sack.killed} townsfolk were killed, ${sack.burned} houses fired${sack.razed ? ` and ${sack.razed} workshops burned to the ground` : ''}, and the plunder went home in ${this.wagonsOf(sack)} wagon${this.wagonsOf(sack) === 1 ? '' : 's'}.`,
        });
      }
      if (sack.raid) sim.war.sackDone(sack.warId, v ?? null, sack.killed, sack.taken);
    }
    this.sacks = this.sacks.filter((s) => !s.done || this.wagons.some((w) => w.fromId === s.villageId));
    this.moveWagons();
  }

  private built = new Map<number, number>();
  private wagonsOf(sack: Sack): number {
    return this.built.get(sack.id) ?? 0;
  }

  /** Build wagons from timber (the plunder's or the town's) and load them, as many as the heap needs. */
  private loadWagons(sack: Sack, v: Village, all: boolean, looters: Soldier[]): void {
    const K = S();
    for (;;) {
      const heavy = this.weight(sack.pile);
      if (heavy <= 0.01 || (!all && heavy < K.wagonLoad)) return;
      // A wagon costs timber: from the heap first, then whatever the town still has.
      const fromPile = Math.min(sack.pile.wood ?? 0, K.wagonWood);
      const fromTown = Math.min(v.store.wood, K.wagonWood - fromPile);
      // No timber for a wagon (or too little plunder to need one): the soldiers carry what they can on their backs.
      const onFoot = fromPile + fromTown < K.wagonWood || (all && heavy < K.wagonLoad * 0.25);
      if (onFoot && !all) return;
      const carriers = Math.min(looters.length, K.packMen);
      if (onFoot && carriers === 0) {
        sack.pile = {};
        return;
      }
      if (!onFoot) {
        sack.pile.wood = (sack.pile.wood ?? 0) - fromPile;
        v.store.wood -= fromTown;
      }
      // Fill it up to what it can carry, the dearest goods first.
      const load: Loot = {};
      const cap = onFoot ? carriers * K.carryEach : K.wagonLoad;
      let room = cap;
      const order = ['coins', 'kits', 'steel', 'gold', 'silver', 'iron', 'copper', 'horses', 'leather', 'wool', 'food', 'coal', 'wood', 'stone'] as const;
      for (const g of order) {
        if (room <= 0) break;
        if (g === 'kits') {
          for (const [k, n] of Object.entries(sack.pile.kits ?? {})) {
            const fit = Math.min(n, Math.floor(room / K.weight.kit));
            if (fit <= 0) continue;
            (load.kits ??= {})[k as TroopClass] = fit;
            sack.pile.kits![k as TroopClass] = n - fit;
            room -= fit * K.weight.kit;
          }
          continue;
        }
        const have = sack.pile[g] ?? 0;
        const per = (K.weight as Record<string, number>)[g] ?? 1;
        const fit = Math.min(have, room / per);
        if (fit <= 0) continue;
        load[g] = fit;
        sack.pile[g] = have - fit;
        room -= fit * per;
      }
      const guards = onFoot ? carriers : Math.min(K.wagonGuards, Math.floor(looters.length / 4));
      this.wagons.push({ id: this.nextId++, civId: sack.civId, homeId: sack.homeId, fromId: v.id, load, weight: cap - room, guards, onFoot, x: v.x + 0.5, y: v.y + 0.5, prevX: v.x + 0.5, prevY: v.y + 0.5 });
      if (!onFoot) this.built.set(sack.id, (this.built.get(sack.id) ?? 0) + 1);
      if (onFoot) {
        // What they could not carry is left behind.
        sack.pile = {};
        return;
      }
      if (!all && this.weight(sack.pile) < K.wagonLoad) return;
    }
  }

  /** Wagons roll home along the roads; enemies or outlaws who catch one take the load. */
  private moveWagons(): void {
    const sim = this.sim;
    const K = S();
    const done = new Set<Wagon>();
    for (const w of this.wagons) {
      w.prevX = w.x;
      w.prevY = w.y;
      const home = sim.village(w.homeId);
      const civ = sim.civ(w.civId);
      // The capital moved, or fell: on to the nation's new seat.
      const dest = home && home.civId === w.civId ? home : civ?.alive ? sim.village(civ.capitalId) : undefined;
      if (!dest) {
        done.add(w);
        continue;
      }
      w.homeId = dest.id;
      if (w.fortId !== undefined && !w.back) {
        // A supply wagon for a frontier fort: out along the road to it, unload into its store, and home.
        const fort = sim.strongholds.forts.find((f) => f.id === w.fortId && f.civId === w.civId);
        if (!fort) w.back = true;
        else {
          if (this.caught(w, done)) continue;
          if (Math.hypot(fort.x - w.x, fort.y - w.y) < 1.5) {
            fort.food += w.load.food ?? 0;
            w.load = {};
            w.back = true;
            continue;
          }
          const r = sim.nav.step(w, fort.x, fort.y, K.wagonTilesPerMonth * sim.trade.roadSpeed(w.x, w.y), { civId: w.civId });
          if (r === 'stuck') w.back = true;
          continue;
        }
      }
      if (w.supplyWar !== undefined && !w.back) {
        // A supply wagon makes for the army it feeds, wherever it has got to.
        const host = sim.war.soldiers.filter((s) => s.warId === w.supplyWar && s.civId === w.civId && s.hp > 0 && !s.routed && s.state !== 'return');
        if (host.length === 0) {
          w.back = true;
        } else {
          let cx = 0;
          let cy = 0;
          for (const s of host) {
            cx += s.x;
            cy += s.y;
          }
          cx /= host.length;
          cy /= host.length;
          if (this.caught(w, done)) continue;
          if (Math.hypot(cx - w.x, cy - w.y) < 3) {
            sim.war.supplyArrived(w, host);
            w.back = true;
            continue;
          }
          const r = sim.nav.step(w, cx, cy, K.wagonTilesPerMonth * sim.trade.roadSpeed(w.x, w.y), { civId: w.civId });
          if (r === 'stuck') w.back = true;
          continue;
        }
      }
      // Caught on the road.
      const hunterList = sim.war.soldiers.filter((s) => sim.war.isFoe(w.civId, s.civId) && s.hp > 0 && !s.routed && Math.hypot(s.x - w.x, s.y - w.y) < K.catchTiles);
      const foe = hunterList[0]?.civId ?? null;
      const hunters = hunterList.length;
      const rogues = sim.bandits.parties.filter((p) => Math.hypot(p.x - w.x, p.y - w.y) < K.catchTiles).reduce((n, p) => n + p.n, 0);
      if (hunters + rogues > w.guards * 2) {
        this.seized(w, foe, hunters >= rogues);
        done.add(w);
        continue;
      }
      const r = sim.nav.step(w, dest.x + 0.5, dest.y + 0.5, K.wagonTilesPerMonth * sim.trade.roadSpeed(w.x, w.y), { civId: w.civId });
      if (r === 'there' || r === 'stuck') {
        if (r === 'there') {
          const supply = w.supplyWar !== undefined || w.fortId !== undefined;
          this.unload(w, dest, !supply);
          // The escort is home again.
          if (supply) dest.population += w.guards;
        }
        done.add(w);
      }
    }
    if (done.size) this.wagons = this.wagons.filter((w) => !done.has(w));
  }

  /** Enemies or outlaws who outnumber a supply wagon's escort two to one take it. */
  private caught(w: Wagon, done: Set<Wagon>): boolean {
    const sim = this.sim;
    const K = S();
    const hunterList = sim.war.soldiers.filter((s) => sim.war.isFoe(w.civId, s.civId) && s.hp > 0 && !s.routed && Math.hypot(s.x - w.x, s.y - w.y) < K.catchTiles);
    const foe = hunterList[0]?.civId ?? null;
    const hunters = hunterList.length;
    const rogues = sim.bandits.parties.filter((p) => Math.hypot(p.x - w.x, p.y - w.y) < K.catchTiles).reduce((n, p) => n + p.n, 0);
    if (hunters + rogues <= w.guards * 2) return false;
    this.seized(w, foe, hunters >= rogues);
    done.add(w);
    return true;
  }

  /** A town sends a wagon of food out to its army in the field, with an escort. */
  sendSupply(from: Village, warId: number, civId: number, food: number, guards: number): void {
    this.wagons.push({ id: this.nextId++, civId, homeId: from.id, fromId: from.id, load: { food }, weight: Math.min(S().wagonLoad, food / 4), guards, supplyWar: warId, x: from.x + 0.5, y: from.y + 0.5, prevX: from.x + 0.5, prevY: from.y + 0.5 });
  }

  /** A town sends a wagon of food out to one of its nation's frontier forts, with an escort. */
  sendToFort(from: Village, fortId: number, civId: number, food: number, guards: number): void {
    this.wagons.push({ id: this.nextId++, civId, homeId: from.id, fromId: from.id, load: { food }, weight: Math.min(S().wagonLoad, food / 4), guards, fortId, x: from.x + 0.5, y: from.y + 0.5, prevX: from.x + 0.5, prevY: from.y + 0.5 });
  }

  /** Supply wagons on the road to this fort. */
  toFort(fortId: number): number {
    return this.wagons.filter((w) => w.fortId === fortId && !w.back).length;
  }

  /** Supply wagons on the road to this war's army, from this side. */
  suppliesOut(warId: number, civId: number): number {
    return this.wagons.filter((w) => w.supplyWar === warId && w.civId === civId && !w.back).length;
  }

  /**
   * The town emptied (its last people killed or fled) while the looters were still at it: they take everything
   * left in the empty houses and load it up, rather than leave it to rot.
   */
  emptied(v: Village): void {
    const sim = this.sim;
    for (const sack of this.sacks) {
      if (sack.done || sack.villageId !== v.id) continue;
      const pile = sack.pile as Record<string, number>;
      pile.coins = (pile.coins ?? 0) + v.coins;
      pile.food = (pile.food ?? 0) + v.food;
      for (const g of GOODS) pile[g] = (pile[g] ?? 0) + v.store[g];
      sack.taken += v.coins + v.food;
      v.coins = 0;
      v.food = 0;
      for (const g of GOODS) v.store[g] = 0;
      const looters = sim.war.soldiers.filter((s) => s.sackId === sack.id && s.hp > 0);
      this.loadWagons(sack, v, true, looters);
      sack.done = true;
      for (const s of looters) {
        s.sackId = undefined;
        s.lootAt = undefined;
      }
      if (sack.raid) sim.war.sackDone(sack.warId, null, sack.killed, sack.taken);
    }
  }

  /** The wagon reaches home: the plunder goes into the stores, the coin to the treasury, the kit to the armoury. */
  private unload(w: Wagon, v: Village, plunder = true): void {
    const sim = this.sim;
    const civ = sim.civ(w.civId);
    // Plunder brought home is worth more than what it was in the town: hidden hoards, ransoms, and goods
    // sold off on the way. Goods taken back from a captured wagon are just goods.
    const bonus = plunder ? CONFIG.war.sack.lootBonus : 1;
    for (const [g0, n0] of Object.entries(w.load)) {
      const g = g0;
      const n = g === 'kits' ? n0 : (n0 as number) * bonus;
      if (g === 'kits') {
        const kit = sim.war.kit(v);
        for (const [k, m] of Object.entries(n as Record<string, number>)) kit[k as TroopClass] += m;
      } else if (g === 'coins') {
        if (civ) civ.treasury += n as number;
        else v.coins += n as number;
      } else if (g === 'food') v.food += n as number;
      else v.store[g as Good] = Math.min(sim.resources.cap(v, g as Good), v.store[g as Good] + (n as number));
    }
  }

  /** A wagon taken on the road: by the enemy's soldiers (back to their nearest town), or by outlaws. */
  private seized(w: Wagon, foe: number | null, bySoldiers: boolean): void {
    const sim = this.sim;
    if (bySoldiers && foe !== null) {
      let best: Village | undefined;
      let bd = Infinity;
      for (const v of sim.villagesOf(foe)) {
        const d = Math.hypot(v.x - w.x, v.y - w.y);
        if (d < bd) [bd, best] = [d, v];
      }
      if (best) this.unload({ ...w, civId: foe }, best, false);
      if (w.supplyWar !== undefined || w.fortId !== undefined) {
        sim.emit({ kind: 'roadNews', tick: sim.tick, text: `Soldiers of ${sim.civ(foe ?? -1)?.name ?? 'the enemy'} fell on a supply wagon bound for ${w.fortId !== undefined ? sim.strongholds.forts.find((f) => f.id === w.fortId)?.name ?? 'a fort' : `the army of ${sim.civ(w.civId)?.name ?? '?'}`}, cut down its ${w.guards} guard${w.guards === 1 ? '' : 's'} and took the food${best ? ` to ${best.name}` : ''}.` });
        return;
      }
      sim.emit({ kind: 'roadNews', tick: sim.tick, text: `Soldiers of ${sim.civ(foe ?? -1)?.name ?? 'the enemy'} fell on a wagon of plunder bound for ${sim.village(w.homeId)?.name ?? 'home'} and took it back${best ? ` to ${best.name}` : ''}.` });
      return;
    }
    const camp = sim.bandits.camps.find((c) => sim.bandits.parties.some((p) => p.campId === c.id && Math.hypot(p.x - w.x, p.y - w.y) < S().catchTiles));
    if (camp) {
      camp.loot += (w.load.coins ?? 0) + w.weight;
      camp.food += w.load.food ?? 0;
    }
    sim.emit({ kind: 'roadNews', tick: sim.tick, text: `Outlaws${camp ? ` of ${camp.name}` : ''} fell on a ${w.supplyWar !== undefined || w.fortId !== undefined ? 'supply wagon' : 'wagon of plunder'} bound for ${sim.village(w.homeId)?.name ?? 'home'} and took the lot.` });
  }

  forgetVillage(id: number): void {
    for (const s of this.sacks) if (s.villageId === id) s.done = true;
  }
}
