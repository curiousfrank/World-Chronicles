// Bandits: camps of rogues in the wilds who rob travellers, raid small
// villages, take captives and sell them back, and swell with deserters from the
// wars. Big ones near the sea build ships and turn pirate. Nations send armed
// parties to free their people and burn the camps. Captives taken in war (a
// wounded hero, a prince) are held and ransomed the same way.
// Pure logic: no drawing, no browser code.

import { CONFIG } from '../config';
import type { Point, Sim, Village } from './sim';
import { snap } from './sim';
import { walkable } from './world';
import { Tile } from './tiles';

export interface Captive {
  /** A named person (a hero, a royal, a governor), or null for common folk. */
  charId: number | null;
  /** How many common folk this entry stands for. */
  count: number;
  civId: number;
  homeId: number;
  /** Coins asked to set them free. */
  ransom: number;
  /** Ransom demands refused so far. */
  refused: number;
}

export interface BanditCamp {
  id: number;
  name: string;
  x: number;
  y: number;
  rogues: number;
  food: number;
  loot: number;
  captives: Captive[];
  /** Months until the next raid on a village, or the next demand for ransom. */
  raidIn: number;
  ransomIn: number;
  shipYard: boolean;
  /** How much each nation has suffered from this camp: enough, and it sends soldiers. */
  grudge: Map<number, number>;
}

/** A ship of pirates out of a bandit camp on the coast. */
export interface PirateShip {
  id: number;
  campId: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  path: Point[];
  step: number;
  /** The village it means to raid, then home. */
  goalId: number | null;
  home: boolean;
}

/** A party of soldiers sent to free captives and burn a camp. */
export interface Posse {
  id: number;
  civId: number;
  campId: number;
  soldiers: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  fromId: number;
  /** arming: a month at home taking up arms; out: marching on the camp; home: walking back to disarm. */
  phase?: 'arming' | 'out' | 'home';
}

/** Prisoners held by a nation (taken in war), to be ransomed back. */
interface Held {
  holderCivId: number;
  captive: Captive;
}

const CAMP_NAMES = ['the Wolfshead', 'the Black Hollow', 'Crowsnest', 'the Red Wood', 'Gallows Hill', 'the Outlaws’ Den', 'Ravenscar', 'the Hidden Glen', 'Thornfell', 'the Broken Oak'];

export class BanditSystem {
  camps: BanditCamp[] = [];
  ships: PirateShip[] = [];
  posses: Posse[] = [];
  private held: Held[] = [];
  private nextId = 1;
  private robTold = new Map<number, number>();
  /** Caravans robbed this month: taken off the roads afterwards. */
  private gone = new Set<object>();

  constructor(private sim: Sim) {}

  /** God power: a band of rogues makes camp here. */
  spawnCamp(x: number, y: number): BanditCamp | null {
    const sim = this.sim;
    if (!walkable(sim.world, Math.floor(x), Math.floor(y))) return null;
    const b = CONFIG.bandits;
    const camp: BanditCamp = {
      id: this.nextId++,
      name: CAMP_NAMES[sim.rng.int(0, CAMP_NAMES.length - 1)],
      x: Math.floor(x) + 0.5,
      y: Math.floor(y) + 0.5,
      rogues: b.startRogues,
      food: b.startRogues,
      loot: 0,
      captives: [],
      raidIn: b.raidEveryMonths,
      ransomIn: b.ransomEveryMonths,
      shipYard: false,
      grudge: new Map(),
    };
    this.camps.push(camp);
    sim.emit({ kind: 'godPower', tick: sim.tick, text: `Outlaws made camp at ${camp.name}, ${sim.placeNear(x, y)}.` });
    return camp;
  }

  /** Someone notable is wounded and taken: held by a nation to be ransomed back. */
  takePrisoner(holderCivId: number, charId: number, civId: number, homeId: number): void {
    const ch = this.sim.char(charId);
    this.held.push({ holderCivId, captive: { charId, count: 1, civId, homeId, ransom: this.worth(charId), refused: 0 } });
    ch.captive = true;
  }

  /** Is this person held prisoner somewhere? */
  isCaptive(charId: number): boolean {
    return this.sim.characters.get(charId)?.captive === true;
  }

  private worth(charId: number | null): number {
    const b = CONFIG.bandits;
    if (charId === null) return b.ransomCommon;
    const sim = this.sim;
    const ch = sim.char(charId);
    const civ = sim.civs.find((c) => c.heirIds.includes(charId) || c.consortId === charId);
    if (civ) return b.ransomRoyal;
    if (ch.heroOf !== undefined) return b.ransomHero;
    return b.ransomNotable;
  }

  monthly(): void {
    const sim = this.sim;
    const b = CONFIG.bandits;
    const per = CONFIG.economy.foodEatenPerPerson / CONFIG.time.ticksPerYear;
    for (const camp of this.camps) {
      this.rob(camp);
      this.recruit(camp);
      // Eat; hungry rogues drift away.
      camp.food -= camp.rogues * per;
      if (camp.food < 0) {
        camp.food = 0;
        camp.rogues -= Math.max(1, Math.floor(camp.rogues * b.leaveWhenHungry));
      }
      // Buy food with loot from shady dealers.
      if (camp.food < camp.rogues * per * 3 && camp.loot > b.foodPrice) {
        const buy = Math.min(camp.loot / b.foodPrice, camp.rogues * per * 6);
        camp.food += buy;
        camp.loot -= buy * b.foodPrice;
      }
      if (--camp.raidIn <= 0) {
        camp.raidIn = b.raidEveryMonths;
        if (camp.rogues >= b.raidFrom) this.raid(camp);
      }
      if (--camp.ransomIn <= 0) {
        camp.ransomIn = b.ransomEveryMonths;
        camp.captives = camp.captives.filter((c) => !this.demand(camp, c));
      }
      // A big camp by the sea builds ships and turns pirate.
      if (camp.rogues >= b.pirateFrom && camp.loot >= b.shipCost && this.ships.filter((s) => s.campId === camp.id).length < b.maxShips) {
        const h = this.harbour(camp);
        if (h) {
          camp.loot -= b.shipCost;
          if (!camp.shipYard) sim.emit({ kind: 'banditNews', tick: sim.tick, text: `The outlaws of ${camp.name} had grown so many and so rich that they built a ship, and turned pirate.` });
          camp.shipYard = true;
          this.ships.push({ id: this.nextId++, campId: camp.id, x: h.x + 0.5, y: h.y + 0.5, prevX: h.x + 0.5, prevY: h.y + 0.5, path: [], step: 0, goalId: null, home: false });
        }
      }
    }
    // A big camp near an empty town moves in and makes it its own: a lawless town.
    if (sim.tick % 12 === 6) {
      const O = CONFIG.outlaws;
      for (const camp of this.camps) {
        if (camp.rogues < O.takeRuinRogues || this.posses.some((p) => p.campId === camp.id)) continue;
        const ruin = sim.ruins.near(camp.x, camp.y, O.takeRuinTiles).sort((a, c) => Math.hypot(a.x - camp.x, a.y - camp.y) - Math.hypot(c.x - camp.x, c.y - camp.y))[0];
        if (!ruin || sim.owner[ruin.y * sim.world.width + ruin.x] !== 0) continue;
        if (!sim.outlawsTakeRuin(camp.name, camp.rogues, ruin)) continue;
        // Their captives are let go, and the ships are burned or sold.
        for (const c of camp.captives) this.free(c);
        camp.captives = [];
        camp.rogues = 0;
        this.ships = this.ships.filter((s) => s.campId !== camp.id);
        this.camps = this.camps.filter((c) => c !== camp);
        break;
      }
    }
    // Camps with nobody left are abandoned; their captives walk home.
    for (const camp of this.camps) if (camp.rogues <= 0) this.breakUp(camp, null);
    this.camps = this.camps.filter((c) => c.rogues > 0);
    this.ransomHeld();
    this.sendPosses();
    this.movePosses();
    this.sail();
    if (this.gone.size > 0) {
      sim.trade.caravans = sim.trade.caravans.filter((c) => !this.gone.has(c));
      this.gone.clear();
    }
  }

  // ---------------------------------------------------------------- the camp's doings

  /** Rogues lie in wait by the roads: traders passing close are robbed, and sometimes taken. */
  private rob(camp: BanditCamp): void {
    const sim = this.sim;
    const b = CONFIG.bandits;
    const strength = Math.min(1, camp.rogues / b.robFullAt);
    for (const c of sim.trade.caravans) {
      if (Math.abs(c.x - camp.x) > b.robTiles || Math.abs(c.y - camp.y) > b.robTiles) continue;
      if (!sim.rng.chance(b.robChance * strength)) continue;
      if (sim.trade.fendOff(c, `outlaws from ${camp.name}`)) {
        if (sim.rng.chance(0.5)) camp.rogues = Math.max(0, camp.rogues - 1);
        continue;
      }
      this.plunder(camp, c);
    }
  }

  /** Take a caravan's load and coins, and maybe the trader. */
  private plunder(camp: BanditCamp, c: (typeof this.sim.trade.caravans)[number]): void {
    const sim = this.sim;
    const b = CONFIG.bandits;
    const from = sim.village(c.fromId);
    if (c.ware === 'food') camp.food += c.amount;
    else if (c.ware && from) camp.loot += c.amount * sim.trade.price(from, c.ware) * b.fenceShare;
    camp.loot += c.coins;
    c.amount = 0;
    c.coins = 0;
    const home = sim.village(c.leg === 'out' ? c.fromId : c.toId);
    if (home) camp.grudge.set(home.civId, (camp.grudge.get(home.civId) ?? 0) + 1);
    if (home && sim.rng.chance(b.takeTraderChance)) {
      camp.captives.push({ charId: null, count: 1, civId: home.civId, homeId: home.id, ransom: b.ransomCommon, refused: 0 });
    }
    // The cart is gone, and the trader with it.
    sim.trade.lost(c);
    this.gone.add(c);
    const key = camp.id;
    if ((this.robTold.get(key) ?? -99) < sim.tick - 24) {
      this.robTold.set(key, sim.tick);
      sim.emit({ kind: 'banditNews', tick: sim.tick, text: `Outlaws from ${camp.name} fell on a ${c.kind === 'tax' ? 'tax cart' : 'trader'} of ${home?.name ?? 'a nearby town'} on the road and took everything.` });
    }
  }

  /** Deserters, the routed and the unpaid, wandering near a camp, join it. */
  private recruit(camp: BanditCamp): void {
    const sim = this.sim;
    const b = CONFIG.bandits;
    for (const s of sim.war.soldiers) {
      if (!s.routed || s.leader || s.hp <= 0) continue;
      if (Math.abs(s.x - camp.x) > b.joinTiles || Math.abs(s.y - camp.y) > b.joinTiles) continue;
      if (!sim.rng.chance(b.joinChance)) continue;
      s.hp = -999; // gone to the outlaws, not dead
      camp.rogues++;
      if (camp.rogues % 10 === 0) sim.emit({ kind: 'banditNews', tick: sim.tick, text: `Deserters from the wars kept drifting into ${camp.name}: the outlaws there now numbered ${camp.rogues}.` });
    }
  }

  /** A raid on a nearby village with no walls: food, coins and people carried off. */
  private raid(camp: BanditCamp): void {
    const sim = this.sim;
    const b = CONFIG.bandits;
    let best: Village | null = null;
    let bestD = b.raidTiles;
    for (const v of sim.villages) {
      if (sim.forts.fortOf(v)?.tiles.some((t) => !t.rising && t.hp > 0)) continue;
      const d = Math.hypot(v.x - camp.x, v.y - camp.y);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    if (!best) return;
    // The villagers fight back: a raid on a big village may fail.
    // A watch out on its round sees them coming.
    const watch = sim.patrols.guarding(best) ? CONFIG.patrols.raidGuard : 0;
    if (sim.rng.chance(Math.min(0.9, best.population / (camp.rogues * b.villagersPerRogue) + watch))) {
      const lost = Math.max(1, Math.floor(camp.rogues * 0.15));
      camp.rogues -= lost;
      if ((this.robTold.get(-best.id) ?? -99) < sim.tick - 48) {
        this.robTold.set(-best.id, sim.tick);
        sim.emit({ kind: 'banditNews', tick: sim.tick, text: `Outlaws from ${camp.name} tried to raid ${best.name}, but the villagers drove them off and ${lost} of them were killed.` });
      }
      return;
    }
    this.strike(camp, best, 'raided');
  }

  private strike(camp: BanditCamp, v: Village, how: string): void {
    const sim = this.sim;
    const b = CONFIG.bandits;
    const food = Math.min(v.food * b.raidFoodShare, camp.rogues * 2);
    v.food -= food;
    camp.food += food;
    const coins = Math.min(v.coins * b.raidCoinShare, camp.rogues * 3);
    v.coins -= coins;
    camp.loot += coins;
    const taken = Math.min(v.population - 1, sim.rng.int(1, Math.max(1, Math.floor(camp.rogues / 6))));
    if (taken > 0) {
      v.population -= taken;
      camp.captives.push({ charId: null, count: taken, civId: v.civId, homeId: v.id, ransom: b.ransomCommon * taken, refused: 0 });
    }
    v.mood = Math.max(0, v.mood - 10);
    camp.grudge.set(v.civId, (camp.grudge.get(v.civId) ?? 0) + 3);
    sim.fire.igniteOuter(v, 1, 'war');
    const key = -v.id;
    if ((this.robTold.get(key) ?? -99) < sim.tick - 48) {
      this.robTold.set(key, sim.tick);
      sim.emit({ kind: 'banditNews', tick: sim.tick, text: `${how === 'pirates' ? 'Pirates' : 'Outlaws'} from ${camp.name} ${how === 'pirates' ? 'came ashore at' : 'raided'} ${v.name}, carried off its grain and coin, and took ${taken} of its people.` });
    }
  }

  /** Send word to the captives' people: pay, or else. Returns true if they are gone (freed or lost). */
  private demand(camp: BanditCamp, c: Captive): boolean {
    const sim = this.sim;
    const b = CONFIG.bandits;
    const home = sim.village(c.homeId);
    const civ = sim.civ(c.civId);
    if (!civ || !civ.alive) return this.lose(camp, c);
    // Notable people are ransomed by the crown; common folk by their village (or the crown, if their town is rich).
    const purse = c.charId !== null ? civ.treasury : (home?.coins ?? 0) + civ.treasury * 0.2;
    const chief = sim.characters.get(civ.chiefId);
    const willing = c.charId !== null ? 0.85 : chief?.trait === 'kind' ? 0.8 : chief?.trait === 'cruel' ? 0.2 : 0.55;
    if (purse >= c.ransom && sim.rng.chance(willing)) {
      let due = c.ransom;
      if (c.charId === null && home) {
        const p = Math.min(home.coins, due);
        home.coins -= p;
        due -= p;
      }
      civ.treasury = Math.max(0, civ.treasury - due);
      camp.loot += c.ransom;
      this.free(c);
      const who = c.charId !== null ? snap(sim.char(c.charId)) : null;
      // Common folk bought back go unremarked, unless many came home at once.
      if (who || c.count >= 3) sim.emit({ kind: 'ransomPaid', tick: sim.tick, payer: civ.name, holder: camp.name, who, count: c.count, coins: Math.round(c.ransom) });
      return true;
    }
    c.refused++;
    if (c.refused >= b.refusalsBeforeLost) return this.lose(camp, c);
    return false;
  }

  /** Unransomed: common folk join the outlaws or are sold off; a notable captive is put to death. */
  private lose(camp: BanditCamp, c: Captive): boolean {
    const sim = this.sim;
    if (c.charId !== null) {
      const ch = sim.char(c.charId);
      ch.alive = false;
      ch.captive = false;
      for (const civ of sim.civs) civ.heirIds = civ.heirIds.filter((id) => id !== ch.id);
      sim.emit({ kind: 'banditNews', tick: sim.tick, text: `No ransom came for ${ch.name} ${ch.family}, and the outlaws of ${camp.name} put them to death.` });
    } else camp.rogues += Math.floor(c.count / 2);
    return true;
  }

  private free(c: Captive): void {
    const sim = this.sim;
    if (c.charId !== null) sim.char(c.charId).captive = false;
    else {
      const home = sim.village(c.homeId) ?? sim.villagesOf(c.civId)[0];
      if (home) home.population += c.count;
    }
  }

  private breakUp(camp: BanditCamp, by: string | null): void {
    for (const c of camp.captives) this.free(c);
    camp.captives = [];
    for (const s of this.ships) if (s.campId === camp.id) s.path = [];
    this.ships = this.ships.filter((s) => s.campId !== camp.id);
    if (by) this.sim.emit({ kind: 'banditNews', tick: this.sim.tick, text: `Soldiers of ${by} stormed ${camp.name}, burned the outlaws' camp and freed the captives held there.` });
  }

  /** Prisoners held by nations: their people pay, or they are freed when peace comes. */
  private ransomHeld(): void {
    const sim = this.sim;
    if (sim.tick % CONFIG.bandits.ransomEveryMonths !== 0) return;
    this.held = this.held.filter((h) => {
      const ch = h.captive.charId !== null ? sim.characters.get(h.captive.charId) : undefined;
      if (!ch || !ch.alive) return false;
      const home = sim.civ(h.captive.civId);
      const holder = sim.civ(h.holderCivId);
      const atWar = sim.war.enemyOf(h.holderCivId) === h.captive.civId;
      if (!home || !home.alive || !holder || !holder.alive || !atWar) {
        // Peace: prisoners go home.
        ch.captive = false;
        return false;
      }
      if (home.treasury >= h.captive.ransom && sim.rng.chance(0.7)) {
        home.treasury -= h.captive.ransom;
        holder.treasury += h.captive.ransom;
        ch.captive = false;
        sim.emit({ kind: 'ransomPaid', tick: sim.tick, payer: home.name, holder: holder.name, who: snap(ch), count: 1, coins: Math.round(h.captive.ransom) });
        return false;
      }
      return true;
    });
  }

  // ---------------------------------------------------------------- rescue

  /** A nation (or a governor) with people held at a camp sends soldiers to free them, if it can spare enough. */
  private sendPosses(): void {
    const sim = this.sim;
    const b = CONFIG.bandits;
    if (sim.tick % 6 !== 0) return;
    for (const camp of this.camps) {
      if (this.posses.some((p) => p.campId === camp.id)) continue;
      const wronged = new Map<number, number>(camp.grudge);
      for (const c of camp.captives) wronged.set(c.civId, (wronged.get(c.civId) ?? 0) + (c.charId !== null ? 10 : c.count));
      for (const [civId, grievance] of [...wronged].sort((a, c) => c[1] - a[1])) {
        if (grievance < b.posseGrievance || sim.war.warOf(civId)) continue;
        // The biggest town within reach sends them.
        const from = sim.villagesOf(civId).filter((v) => v.population >= b.posseFromPeople && Math.hypot(v.x - camp.x, v.y - camp.y) <= b.posseTiles).sort((a, c) => c.population - a.population)[0];
        if (!from || Math.hypot(from.x - camp.x, from.y - camp.y) > b.posseTiles) continue;
        const n = Math.min(Math.floor(from.population * b.posseShare), Math.ceil(camp.rogues * b.posseOdds));
        if (n < Math.ceil(camp.rogues * 0.8)) continue; // not enough men to risk it
        from.population -= n;
        this.posses.push({ id: this.nextId++, civId, campId: camp.id, soldiers: n, x: from.x + 0.5, y: from.y + 0.5, prevX: from.x + 0.5, prevY: from.y + 0.5, fromId: from.id, phase: 'arming' });
        const gov = sim.governors.person(from);
        sim.emit({ kind: 'banditNews', tick: sim.tick, text: `${gov ? `${gov.name} ${gov.family}, governor of ${from.name},` : sim.civ(civId)?.name ?? '?'} sent ${n} soldiers to root out the outlaws of ${camp.name}.` });
        break;
      }
    }
  }

  private movePosses(): void {
    const sim = this.sim;
    const b = CONFIG.bandits;
    for (const p of this.posses) {
      p.prevX = p.x;
      p.prevY = p.y;
      const camp = this.camps.find((c) => c.id === p.campId);
      const home = sim.village(p.fromId);
      // First they take up arms at home.
      if (p.phase === 'arming') {
        p.phase = 'out';
        continue;
      }
      // Nothing left to fight, or the fight is over: they walk home, lay down their arms and go back to work.
      if (!camp || p.phase === 'home') {
        p.phase = 'home';
        if (!home) {
          p.soldiers = 0;
          continue;
        }
        const dh = Math.hypot(home.x + 0.5 - p.x, home.y + 0.5 - p.y);
        if (dh > 1) {
          const step = Math.min(dh, b.posseTilesPerMonth);
          p.x += ((home.x + 0.5 - p.x) / dh) * step;
          p.y += ((home.y + 0.5 - p.y) / dh) * step;
          continue;
        }
        home.population += p.soldiers;
        p.soldiers = 0;
        continue;
      }
      const d = Math.hypot(camp.x - p.x, camp.y - p.y);
      if (d > 1) {
        const step = Math.min(d, b.posseTilesPerMonth);
        const nx = p.x + ((camp.x - p.x) / d) * step;
        const ny = p.y + ((camp.y - p.y) / d) * step;
        p.x = nx;
        p.y = ny;
        continue;
      }
      // The fight at the camp.
      const odds = p.soldiers / (p.soldiers + camp.rogues * b.rogueStrength);
      const civName = sim.civ(p.civId)?.name ?? '?';
      if (sim.rng.chance(odds)) {
        const lost = Math.floor(p.soldiers * (1 - odds) * 0.5);
        p.soldiers -= lost;
        camp.rogues = 0;
        // The loot goes to the victors' treasury.
        const civ = sim.civ(p.civId);
        if (civ) civ.treasury += camp.loot;
        camp.loot = 0;
        this.breakUp(camp, civName);
      } else {
        const lost = Math.ceil(p.soldiers * 0.6);
        camp.rogues = Math.max(1, camp.rogues - Math.floor(lost * 0.5));
        p.soldiers -= lost;
        sim.emit({ kind: 'banditNews', tick: sim.tick, text: `The soldiers of ${civName} sent against ${camp.name} were beaten back; ${lost} of them did not come home.` });
      }
      // The survivors march home.
      p.phase = 'home';
    }
    this.camps = this.camps.filter((c) => c.rogues > 0);
    this.posses = this.posses.filter((p) => p.soldiers > 0);
  }

  // ---------------------------------------------------------------- pirates

  private harbour(camp: BanditCamp): Point | null {
    const W = this.sim.world.width;
    let best: Point | null = null;
    let bestD = Infinity;
    for (let dy = -CONFIG.bandits.coastTiles; dy <= CONFIG.bandits.coastTiles; dy++) {
      for (let dx = -CONFIG.bandits.coastTiles; dx <= CONFIG.bandits.coastTiles; dx++) {
        const x = Math.floor(camp.x) + dx;
        const y = Math.floor(camp.y) + dy;
        if (x < 0 || y < 0 || x >= W || y >= this.sim.world.height || this.sim.world.tiles[y * W + x] !== Tile.Water) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = { x, y };
        }
      }
    }
    return best;
  }

  /** Pirate ships pick a coastal village to raid, sail there, strike, and sail home; on the way they take merchant ships. */
  private sail(): void {
    const sim = this.sim;
    const b = CONFIG.bandits;
    const nv = sim.war.navy;
    for (const ship of this.ships) {
      ship.prevX = ship.x;
      ship.prevY = ship.y;
      const camp = this.camps.find((c) => c.id === ship.campId);
      if (!camp) continue;
      if (ship.path.length === 0 || ship.step >= ship.path.length) {
        if (ship.goalId !== null && !ship.home) {
          const v = sim.village(ship.goalId);
          if (v) this.strike(camp, v, 'pirates');
          ship.home = true;
          const h = this.harbour(camp);
          ship.path = h ? nv.sailPath({ x: Math.floor(ship.x), y: Math.floor(ship.y) }, h) ?? [] : [];
          ship.step = 0;
          continue;
        }
        // Home, or idle: pick a coastal village to raid.
        ship.home = false;
        ship.goalId = null;
        if (!sim.rng.chance(b.pirateRaidChancePerMonth)) continue;
        const coastal = sim.villages.filter((v) => Math.hypot(v.x - camp.x, v.y - camp.y) < b.pirateTiles && nv.harbour(v) && !sim.forts.fortOf(v)?.tiles.some((t) => !t.rising && t.hp > 0));
        if (coastal.length === 0) continue;
        const v = coastal[sim.rng.int(0, coastal.length - 1)];
        const to = nv.harbour(v)!;
        const path = nv.sailPath({ x: Math.floor(ship.x), y: Math.floor(ship.y) }, to);
        if (!path) continue;
        ship.path = path;
        ship.step = 0;
        ship.goalId = v.id;
        continue;
      }
      let left = b.shipTilesPerMonth;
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
      // Merchant ships nearby are boarded and stripped.
      const W = sim.world.width;
      for (const c of sim.trade.caravans) {
        if (Math.abs(c.x - ship.x) > 2.5 || Math.abs(c.y - ship.y) > 2.5) continue;
        if (sim.world.tiles[Math.floor(c.y) * W + Math.floor(c.x)] !== Tile.Water) continue;
        if (c.amount <= 0 && c.coins <= 0) continue;
        if (sim.trade.fendOff(c, `pirates from ${camp.name}`)) continue;
        this.plunder(camp, c);
      }
    }
  }
}
