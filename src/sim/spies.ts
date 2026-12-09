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
  id: number;
  /** Where the spy is (they walk there and back, and can be seen, and see 6 tiles round them). */
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  route?: { x: number; y: number }[];
  routeTo?: number;
  routeVer?: number;
  trail?: { x: number; y: number }[];
  /** Going out to the town, or home after reporting. */
  leg: 'out' | 'home';
  homeId: number;
  civId: number;
  targetCivId: number;
  villageId: number;
  arrive: number;
  coins: number;
  /** To look and report, or to stay and stir up the people. */
  job: 'look' | 'agitate';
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
  private nextId = 1;
  /** Spying nation -> town id -> last report. */
  readonly towns = new Map<number, Map<number, TownIntel>>();
  /** "spy>target" -> last report on the nation as a whole. */
  readonly realms = new Map<string, CivIntel>();
  /** "a>b": b caught a's spy, and holds a grudge until this tick. */
  readonly grudges = new Map<string, number>();
  /** Coins each nation has spent on spies, and spies sent and caught. */
  readonly spent = new Map<number, { coins: number; sent: number; caught: number }>();
  /** Host nation -> ticks when it caught a foreign spy or agitator. */
  private caughtAt = new Map<number, number[]>();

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

  /** Foreign spies and agitators this nation caught in the last ten years. */
  caughtIn(civId: number): number {
    const ten = this.sim.tick - 10 * CONFIG.time.ticksPerYear;
    return (this.caughtAt.get(civId) ?? []).filter((t) => t > ten).length;
  }

  private noteCaught(host: Civ): void {
    const l = this.caughtAt.get(host.id) ?? [];
    l.push(this.sim.tick);
    this.caughtAt.set(host.id, l.slice(-30));
  }

  /** Spies this nation has out now: on the road, or living in an enemy town. */
  out(civId: number): number {
    return this.missions.filter((m) => m.civId === civId).length + this.sim.unrest.agitators.filter((a) => a.civId === civId).length;
  }

  /** What a mission to this town costs: a fee and the road, dearer for every spy already out. */
  cost(civ: Civ, v: Village, job: 'look' | 'agitate' = 'look'): number {
    const S = CONFIG.spies;
    const from = this.homeFor(civ, v);
    if (!from) return Infinity;
    const sea = this.sim.war.navy.landOf(from) !== this.sim.war.navy.landOf(v);
    const d = Math.hypot(from.x - v.x, from.y - v.y) * (sea ? S.seaFactor : 1);
    const base = Math.min(S.maxCoins, S.baseCoins + d * S.coinsPerTile) + (job === 'agitate' ? S.agitate.coins : 0);
    return Math.round(base * (1 + S.extraSpyCost * this.out(civ.id)));
  }

  /** An agitator was found out. */
  caughtAgitator(from: Civ, v: Village, months: number): void {
    const sim = this.sim;
    const host = sim.civ(v.civId);
    if (!host) return;
    this.grudges.set(dir(from.id, host.id), sim.tick + CONFIG.spies.grudgeYears * CONFIG.time.ticksPerYear);
    const rec = this.spent.get(from.id);
    if (rec) rec.caught++;
    this.noteCaught(host);
    sim.emit({ kind: 'agitatorCaught', tick: sim.tick, spyCiv: from.name, villageName: v.name, months, police: sim.unrest.police(v) > 0 });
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
      const out = new Set(this.missions.filter((m) => m.civId === civ.id && m.job === 'look').map((m) => m.targetCivId));
      // Neighbours first, nearest first; at war, the enemy before all.
      const enemy = sim.war.enemyOf(civ.id);
      const others = sim.war.neighbours(civ).filter((o) => !out.has(o.id) && !this.realmIntel(civ.id, o.id));
      others.sort((a, b) => (a.id === enemy ? -1 : b.id === enemy ? 1 : 0));
      for (const other of others) {
        if (this.out(civ.id) >= S.maxOut) break;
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
        const months = Math.max(1, Math.ceil(bd / S.tilesPerMonth));
        this.send(civ, other, target, coins, months, 'look');
      }
      this.sendAgitator(civ, trait);
    }
  }

  private send(civ: Civ, other: Civ, target: Village, coins: number, months: number, job: 'look' | 'agitate'): void {
    civ.treasury -= coins;
    const home = this.homeFor(civ, target);
    if (!home) return;
    this.missions.push({ id: this.nextId++, x: home.x + 0.5, y: home.y + 0.5, prevX: home.x + 0.5, prevY: home.y + 0.5, leg: 'out', homeId: home.id, civId: civ.id, targetCivId: other.id, villageId: target.id, arrive: this.sim.tick + months, coins, job });
    const rec = this.spent.get(civ.id) ?? { coins: 0, sent: 0, caught: 0 };
    rec.coins += coins;
    rec.sent++;
    this.spent.set(civ.id, rec);
  }

  /**
   * A ruler at war (or nursing a grudge) may send an agent to live in an enemy town ripe for trouble and stir its
   * people up against their rulers: riots weaken it, and a rising may tear it away altogether.
   */
  private sendAgitator(civ: Civ, trait: string): void {
    const sim = this.sim;
    const A = CONFIG.spies.agitate;
    if (trait === 'kind' || this.out(civ.id) >= CONFIG.spies.maxOut) return;
    const enemy = sim.war.enemyOf(civ.id);
    const foes = sim.war.neighbours(civ).filter((o) => o.id === enemy || this.grudge(civ.id, o.id));
    const chance = (foes.length > 0 ? A.atWarChance : A.peaceChance) * (trait === 'cruel' ? 2 : 1);
    if (!sim.rng.chance(chance)) return;
    const pool = foes.length > 0 ? foes : sim.war.neighbours(civ);
    let best: Village | null = null;
    let bestScore = A.unrestFrom;
    for (const o of pool) {
      for (const v of sim.villagesOf(o.id)) {
        if (!sim.knowsOf(civ.id, v) || sim.unrest.agitatorsIn(v).some((a) => a.civId === civ.id)) continue;
        if (this.missions.some((m) => m.civId === civ.id && m.villageId === v.id)) continue;
        const score = sim.unrest.of(v) + Math.max(0, 50 - v.mood) + Math.max(0, 40 - sim.loyalty.of(v));
        if (score > bestScore) {
          bestScore = score;
          best = v;
        }
      }
    }
    if (!best) return;
    const other = sim.civ(best.civId);
    const home = this.homeFor(civ, best);
    if (!other || !home) return;
    const coins = this.cost(civ, best, 'agitate');
    if (civ.treasury - coins < CONFIG.spies.keepTreasury) return;
    const months = Math.max(1, Math.ceil(Math.hypot(home.x - best.x, home.y - best.y) / CONFIG.spies.tilesPerMonth));
    this.send(civ, other, best, coins, months, 'agitate');
  }

  /** Every month: spies who have arrived look about them, or are caught. */
  monthly(): void {
    const sim = this.sim;
    const S = CONFIG.spies;
    for (let i = this.missions.length - 1; i >= 0; i--) {
      const m = this.missions[i];
      m.prevX = m.x;
      m.prevY = m.y;
      const civ = sim.civ(m.civId);
      if (!civ || !civ.alive) {
        this.missions.splice(i, 1);
        continue;
      }
      // Walking home after the job: gone once there.
      if (m.leg === 'home') {
        const home = sim.village(m.homeId) ?? sim.village(civ.capitalId);
        if (!home || this.walk(m, home.x + 0.5, home.y + 0.5)) this.missions.splice(i, 1);
        continue;
      }
      const v = sim.village(m.villageId);
      if (!v || v.civId !== m.targetCivId) {
        m.leg = 'home';
        continue;
      }
      if (!this.walk(m, v.x + 0.5, v.y + 0.5)) continue;
      // There. Caught at the gate, or in, looking about; an agitator stays, a spy goes home.
      if (m.job === 'agitate') this.missions.splice(i, 1);
      else m.leg = 'home';
      const host = sim.civ(v.civId);
      if (!host) continue;
      const fort = sim.forts.fortOf(v);
      const watchful = sim.char(host.chiefId)?.trait === 'wise' ? S.caughtWise : 0;
      // Secret police catch more, but never most: a spy always has a better than even chance.
      const caught = Math.min(CONFIG.unrest.police.spyCaughtMax, S.caughtChance + (fort?.level ?? 0) * S.caughtPerWall + (sim.forts.hasKeep(v) ? S.caughtKeep : 0) + watchful + sim.unrest.catchBonus(v));
      if (sim.rng.chance(caught)) {
        this.noteCaught(host);
        this.grudges.set(dir(civ.id, host.id), sim.tick + S.grudgeYears * CONFIG.time.ticksPerYear);
        const rec = this.spent.get(civ.id);
        if (rec) rec.caught++;
        // Made to talk, the spy gives away where they were sent from.
        const home = this.homeFor(civ, v);
        if (home) sim.learnOf(host.id, home, 'a captured spy');
        if (m.job !== 'agitate') this.missions.splice(i, 1);
        sim.emit({ kind: 'spyCaught', tick: sim.tick, spyCiv: civ.name, hostCiv: host.name, villageName: v.name, hostChief: sim.char(host.chiefId)?.name ?? 'the ruler', hanged: sim.rng.chance(S.hangedChance) });
        continue;
      }
      this.report(civ, v);
      if (m.job === 'agitate') sim.unrest.plant(civ.id, v);
    }
  }

  /**
   * A month's walk toward a spot, along the roads and round water and mountains; where there is no way on foot
   * (over the sea) they take passage, straight across. True once there.
   */
  private walk(m: SpyMission, tx: number, ty: number): boolean {
    const S = CONFIG.spies;
    const r = this.sim.nav.step(m as never, tx, ty, S.tilesPerMonth, { civId: m.civId }, 1);
    if (r === 'there') return true;
    if (r === 'moving') return false;
    const d = Math.hypot(tx - m.x, ty - m.y);
    if (d <= S.tilesPerMonth) {
      m.x = tx;
      m.y = ty;
      return true;
    }
    m.x += ((tx - m.x) / d) * S.tilesPerMonth;
    m.y += ((ty - m.y) / d) * S.tilesPerMonth;
    return false;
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
      if (how === 'land' && !sim.war.suppliable(civ.id, v)) continue;
      let near = Infinity;
      for (const m of mine) if (how === 'sea' || nv.landOf(m) === nv.landOf(v)) near = Math.min(near, Math.hypot(m.x - v.x, m.y - v.y));
      if (how === 'sea') near *= 1.5;
      const ti = this.townIntel(civ.id, v);
      const pop = ti?.pop ?? v.population;
      const loot = ti?.loot ?? 0;
      // Close and big: a town to take and hold. Far, or rich and the ruler short of coin: a town to sack.
      const K = CONFIG.war.sackOrKeep;
      const greedy = civ.treasury < K.brokeTreasury || trait === 'cruel';
      // A young realm of a few towns wants land and people above all: it marches to take, not to plunder.
      const young = sim.villagesOf(civ.id).length < CONFIG.war.sackOrKeep.youngTowns;
      const aim: 'take' | 'sack' = other.rebelOf === civ.id || young ? 'take' : near > R.farTiles || (greedy && loot > K.richLoot * G.sackLootShare) ? 'sack' : 'take';
      // A town that brings more of the enemy within reach of supply is a foothold for the next war.
      let foothold = 0;
      if (aim === 'take') for (const o of sim.villagesOf(other.id)) if (o !== v && sim.knowsOf(civ.id, o) && !sim.war.suppliable(civ.id, o) && Math.hypot(o.x - v.x, o.y - v.y) <= CONFIG.war.supply.plan.maxReachTiles) foothold++;
      const worth = aim === 'take' ? pop + G.townWorth + (other.capitalId === v.id ? G.capitalWorth : 0) + foothold * G.footholdWorth + sim.fish.banksIn(v) * CONFIG.fish.bankWorth + sim.animals.groundsOf(v).length * CONFIG.animals.groundWorth : loot / G.lootPerPoint + pop * 0.3;
      const score = worth * Math.min(odds, G.oddsCap) / (1 + near / G.distanceTiles);
      if (!best || score > best.score) best = { target: v, defender: other, odds, aim, score };
    }
    return best;
  }
}
