// Spies: what a nation knows of its neighbours' strength, and what it does with it.
//
// Nobody sees past the fog of war for free. A ruler who wants to know how many men a
// neighbour could put in the field, how well they are armed, how high its walls stand and
// what lies in its storehouses pays a spy to go and look. The spy walks (or takes ship) to
// a town of that people, and if not caught, reports on it and on the towns round it, and
// on the king's army and treasury. Reports go stale: after some years nobody trusts them.
//
// A ruler with fresh reports picks wars it can win: the weakest town for what it is worth,
// taken to hold if it lies close, sacked if it is far or rich and the ruler needs coin.
// A ruler without reports marches blind, as before, on the nearest town.

import { CONFIG } from '../config';
import type { Civ, Sim, Village } from './sim';
import { awayFrom, fieldWorth, mercWorth, townLevy } from './rankings';

export interface TownIntel {
  tick: number;
  pop: number;
  /** Men the town could still send to war, and their worth. */
  men: number;
  levy: number;
  /** The best arms most of its men would carry. */
  arms: string;
  wall: number;
  keep: boolean;
  /** Plunder, in coins at base prices. */
  loot: number;
}

export interface CivIntel {
  tick: number;
  /** Soldiers already in the field, and their worth. */
  soldiers: number;
  field: number;
  treasury: number;
  metal: number;
}

export interface SpyMission {
  civId: number;
  targetCivId: number;
  villageId: number;
  arrive: number;
  coins: number;
}

export interface WarPlan {
  target: Village;
  defender: Civ;
  /** Attacker's force over the defence it expects at that town. */
  odds: number;
  aim: 'take' | 'sack';
  score: number;
}

/** Directional key: what a knows of b. */
const dir = (a: number, b: number) => `${a}>${b}`;

export class SpySystem {
  readonly missions: SpyMission[] = [];
  /** Spying nation -> town id -> last report. */
  readonly towns = new Map<number, Map<number, TownIntel>>();
  /** "spy>target" -> last report on the nation as a whole. */
  readonly realms = new Map<string, CivIntel>();
  /** "a>b": b caught a's spy, and holds a grudge until this tick. */
  readonly grudges = new Map<string, number>();
  /** Coins each nation has spent on spies, and spies sent and caught. */
  readonly spent = new Map<number, { coins: number; sent: number; caught: number }>();

  constructor(private sim: Sim) {}

  private fresh(tick: number): boolean {
    return this.sim.tick - tick <= CONFIG.spies.staleYears * CONFIG.time.ticksPerYear;
  }

  /** A trusted report on a town, if there is one. */
  townIntel(civId: number, v: Village): TownIntel | undefined {
    const t = this.towns.get(civId)?.get(v.id);
    return t && this.fresh(t.tick) ? t : undefined;
  }

  /** A trusted report on a nation, if there is one. */
  realmIntel(civId: number, other: number): CivIntel | undefined {
    const r = this.realms.get(dir(civId, other));
    return r && this.fresh(r.tick) ? r : undefined;
  }

  /** Does the other people hold a grudge against this one for a spy it caught? */
  grudge(holder: number, against: number): boolean {
    return (this.grudges.get(dir(against, holder)) ?? 0) > this.sim.tick;
  }

  /** What a mission to this town costs: a fee and the road. */
  cost(civ: Civ, v: Village): number {
    const S = CONFIG.spies;
    const from = this.homeFor(civ, v);
    if (!from) return Infinity;
    const sea = this.sim.war.navy.landOf(from) !== this.sim.war.navy.landOf(v);
    const d = Math.hypot(from.x - v.x, from.y - v.y) * (sea ? S.seaFactor : 1);
    return Math.min(S.maxCoins, Math.round(S.baseCoins + d * S.coinsPerTile));
  }

  private homeFor(civ: Civ, v: Village): Village | undefined {
    let best: Village | undefined;
    let bd = Infinity;
    for (const o of this.sim.villagesOf(civ.id)) {
      const d = Math.hypot(o.x - v.x, o.y - v.y);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    return best;
  }

  /** Every year: rulers who can spare the coin send spies to neighbours they know too little about. */
  yearly(): void {
    const sim = this.sim;
    const S = CONFIG.spies;
    for (const civ of sim.livingCivs()) {
      const trait = sim.char(civ.chiefId)?.trait ?? 'brave';
      const keen = S.sendChance[trait] ?? S.sendChance.default;
      let sent = 0;
      const out = new Set(this.missions.filter((m) => m.civId === civ.id).map((m) => m.targetCivId));
      // Neighbours first, nearest first; at war, the enemy before all.
      const enemy = sim.war.enemyOf(civ.id);
      const others = sim.war.neighbours(civ).filter((o) => !out.has(o.id) && !this.realmIntel(civ.id, o.id));
      others.sort((a, b) => (a.id === enemy ? -1 : b.id === enemy ? 1 : 0));
      for (const other of others) {
        if (sent >= S.perYear) break;
        if (!sim.rng.chance(keen)) continue;
        // To the nearest of its towns this people knows of.
        const mine = sim.villagesOf(civ.id);
        let target: Village | undefined;
        let bd = Infinity;
        for (const v of sim.villagesOf(other.id)) {
          if (!sim.knowsOf(civ.id, v)) continue;
          for (const m of mine) {
            const d = Math.hypot(m.x - v.x, m.y - v.y);
            if (d < bd) {
              bd = d;
              target = v;
            }
          }
        }
        if (!target) continue;
        const coins = this.cost(civ, target);
        if (civ.treasury - coins < S.keepTreasury) break;
        civ.treasury -= coins;
        const months = Math.max(1, Math.ceil(bd / S.tilesPerMonth));
        this.missions.push({ civId: civ.id, targetCivId: other.id, villageId: target.id, arrive: sim.tick + months, coins });
        const rec = this.spent.get(civ.id) ?? { coins: 0, sent: 0, caught: 0 };
        rec.coins += coins;
        rec.sent++;
        this.spent.set(civ.id, rec);
        sent++;
      }
    }
  }

  /** Every month: spies who have arrived look about them, or are caught. */
  monthly(): void {
    const sim = this.sim;
    const S = CONFIG.spies;
    for (let i = this.missions.length - 1; i >= 0; i--) {
      const m = this.missions[i];
      if (m.arrive > sim.tick) continue;
      this.missions.splice(i, 1);
      const civ = sim.civ(m.civId);
      const v = sim.village(m.villageId);
      if (!civ || !civ.alive || !v || v.civId !== m.targetCivId) continue;
      const host = sim.civ(v.civId);
      if (!host) continue;
      const fort = sim.forts.fortOf(v);
      const watchful = sim.char(host.chiefId)?.trait === 'wise' ? S.caughtWise : 0;
      const caught = S.caughtChance + (fort?.level ?? 0) * S.caughtPerWall + (sim.forts.hasKeep(v) ? S.caughtKeep : 0) + watchful;
      if (sim.rng.chance(caught)) {
        this.grudges.set(dir(civ.id, host.id), sim.tick + S.grudgeYears * CONFIG.time.ticksPerYear);
        const rec = this.spent.get(civ.id);
        if (rec) rec.caught++;
        // Made to talk, the spy gives away where they were sent from.
        const home = this.homeFor(civ, v);
        if (home) sim.learnOf(host.id, home, 'a captured spy');
        sim.emit({ kind: 'spyCaught', tick: sim.tick, spyCiv: civ.name, hostCiv: host.name, villageName: v.name, hostChief: sim.char(host.chiefId)?.name ?? 'the ruler', hanged: sim.rng.chance(S.hangedChance) });
        continue;
      }
      this.report(civ, v);
    }
  }

  /** What a spy who got in comes back with: the town, the towns round it, and the king's army. */
  private report(civ: Civ, v: Village): void {
    const sim = this.sim;
    const S = CONFIG.spies;
    const hostId = v.civId;
    const noise = () => 1 + (sim.rng.next() - 0.5) * 2 * S.noise;
    let book = this.towns.get(civ.id);
    if (!book) this.towns.set(civ.id, (book = new Map()));
    const metal = sim.war.metalAge(hostId);
    const away = awayFrom(sim, hostId);
    const P = CONFIG.trade.basePrice;
    for (const o of sim.villagesOf(hostId)) {
      if (o !== v && Math.hypot(o.x - v.x, o.y - v.y) > S.surveyTiles) continue;
      sim.learnOf(civ.id, o, 'spies');
      const lv = townLevy(sim, o, metal, away);
      let loot = o.coins + o.food * (P.food ?? 1);
      for (const [g, n] of Object.entries(o.store)) loot += n * (P[g] ?? 1);
      book.set(o.id, {
        tick: sim.tick,
        pop: Math.round(o.population * noise()),
        men: Math.round(lv.men * noise()),
        levy: lv.worth * noise(),
        arms: lv.best,
        wall: sim.forts.fortOf(o)?.level ?? 0,
        keep: sim.forts.hasKeep(o),
        loot: loot * noise(),
      });
    }
    const host = sim.civ(hostId);
    const f = fieldWorth(sim, hostId);
    this.realms.set(dir(civ.id, hostId), { tick: sim.tick, soldiers: Math.round(f.men * noise()), field: f.worth * noise(), treasury: (host?.treasury ?? 0) * noise(), metal });
  }

  // ------------------------------------------------------------------ picking a war

  /** What a nation could put in the field on a land: its levy there, its soldiers out, sellswords, all as far as coin allows. */
  force(civ: Civ, land: number): number {
    const sim = this.sim;
    const nv = sim.war.navy;
    const metal = sim.war.metalAge(civ.id);
    const away = awayFrom(sim, civ.id);
    let levy = 0;
    let men = 0;
    for (const v of sim.villagesOf(civ.id)) {
      if (nv.landOf(v) !== land) continue;
      const t = townLevy(sim, v, metal, away);
      levy += t.worth;
      men += t.men;
    }
    const field = fieldWorth(sim, civ.id);
    // Only as many as the treasury can pay for some months.
    const W = CONFIG.war;
    const pay = Math.max(0, civ.treasury / (W.payPerSoldierMonth * W.payReserveMonths) - field.men);
    if (men > 0 && pay < men) levy *= pay / men;
    return levy + field.worth + mercWorth(sim, civ.id, civ.treasury);
  }

  /** The defence the attacker expects at a town, from what its spies told it (and fear of what they did not). */
  defence(civ: Civ, target: Village): { defence: number; spied: boolean } {
    const sim = this.sim;
    const G = CONFIG.war.strategy;
    const nv = sim.war.navy;
    const land = nv.landOf(target);
    const realm = this.realmIntel(civ.id, target.civId);
    let men = 0;
    for (const o of sim.villagesOf(target.civId)) {
      if (nv.landOf(o) !== land) continue;
      const t = this.townIntel(civ.id, o);
      if (t) men += t.levy;
      // A town it has seen but not spied on: guessed from its size, armed as well as the best town it did spy on.
      else if (sim.knowsOf(civ.id, o) && o.population >= CONFIG.war.minVillageToRaise) men += o.population * CONFIG.war.soldierShare * G.unspiedWorth;
    }
    if (realm) men += realm.field + mercWorth(sim, target.civId, realm.treasury);
    const ti = this.townIntel(civ.id, target);
    // Walls are seen from outside; how many men stand on them is what spies are for.
    const wall = ti ? ti.wall : sim.forts.fortOf(target)?.level ?? 0;
    const keep = ti ? ti.keep : sim.forts.hasKeep(target);
    let d = men * (1 + wall * G.wallFactor) + (keep ? G.keepWorth : 0);
    // Without a report on the realm: towns it has never seen, and an army it cannot count.
    if (!realm) d *= G.fearUnknown;
    return { defence: Math.max(1, d), spied: !!realm };
  }

  /** The best war a nation could pick, by its spies' reports, against one people. Null when it has no reports, or no town worth the risk. */
  plan(civ: Civ, other: Civ): WarPlan | null {
    const sim = this.sim;
    if (!this.realmIntel(civ.id, other.id)) return null;
    const G = CONFIG.war.strategy;
    const R = CONFIG.war.raids;
    const trait = sim.char(civ.chiefId)?.trait ?? 'brave';
    const minOdds = G.minOdds[trait] ?? G.minOdds.default;
    const nv = sim.war.navy;
    const mine = sim.villagesOf(civ.id);
    let best: WarPlan | null = null;
    const forces = new Map<number, number>();
    for (const v of sim.villagesOf(other.id)) {
      if (!sim.knowsOf(civ.id, v)) continue;
      const how = sim.war.reach(civ.id, v);
      if (!how) continue;
      // By land, the towns on its land march; by sea, those on the land of its ports.
      let land = nv.landOf(v);
      if (how === 'sea') {
        const port = mine.find((m) => nv.sails(m));
        if (!port) continue;
        land = nv.landOf(port);
      }
      let force = forces.get(land);
      if (force === undefined) forces.set(land, (force = this.force(civ, land)));
      const { defence } = this.defence(civ, v);
      const odds = force / defence;
      if (odds < minOdds) continue;
      let near = Infinity;
      for (const m of mine) if (how === 'sea' || nv.landOf(m) === nv.landOf(v)) near = Math.min(near, Math.hypot(m.x - v.x, m.y - v.y));
      if (how === 'sea') near *= 1.5;
      const ti = this.townIntel(civ.id, v);
      const pop = ti?.pop ?? v.population;
      const loot = ti?.loot ?? 0;
      // Close and big: a town to take and hold. Far, or rich and the ruler short of coin: a town to sack.
      const K = CONFIG.war.sackOrKeep;
      const greedy = civ.treasury < K.brokeTreasury || trait === 'cruel';
      const aim: 'take' | 'sack' = near > R.farTiles || (greedy && loot > K.richLoot * G.sackLootShare) ? 'sack' : 'take';
      const worth = aim === 'take' ? pop + G.townWorth + (other.capitalId === v.id ? G.capitalWorth : 0) : loot / G.lootPerPoint + pop * 0.3;
      const score = worth * Math.min(odds, G.oddsCap) / (1 + near / G.distanceTiles);
      if (!best || score > best.score) best = { target: v, defender: other, odds, aim, score };
    }
    return best;
  }
}
