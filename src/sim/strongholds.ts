// Frontier forts: small wooden forts a nation raises out past its towns.
//
// A fort holds a few soldiers and a store of food. It keeps other peoples from settling or building
// near it (it holds the land round it as a town's border would); its lookouts see far, so an army
// marching past is spotted early and the nation can call up its levy and go out to meet it; and its
// food store feeds the nation's own armies nearby, so a war can be carried further from home.
//
// Rulers build two kinds: watch forts on the road toward a neighbour, and supply forts toward an enemy
// town that lies beyond the reach of their wagons, to carry a war there. Forts cost timber, stone and
// coin to raise, and coin every year for the garrison. An enemy army that outnumbers the garrison
// storms and burns it.

import { CONFIG } from '../config';
import type { Civ, Sim, Village } from './sim';
import { elevationAt, walkable } from './world';

/** What forts are called: "Fort" and the name of some captain, saint or founder. */
const FORT_NAMES = [
  'Aldric', 'Ashford', 'Bramwell', 'Carrow', 'Dunmore', 'Edric', 'Falkner', 'Garrick', 'Halden', 'Ingram',
  'Jessop', 'Kestrel', 'Lindell', 'Marlow', 'Norbert', 'Osric', 'Pelham', 'Quarles', 'Redmond', 'Stanwick',
  'Thorne', 'Ulric', 'Varden', 'Wendel', 'Wyck', 'Yarrow', 'Albrecht', 'Bastion', 'Corwin', 'Drayton',
  'Everard', 'Fenwick', 'Godric', 'Harlow', 'Ivo', 'Jorund', 'Kendrick', 'Leofric', 'Merrick', 'Nevin',
  'Oswin', 'Percival', 'Radulf', 'Sigmund', 'Tancred', 'Umber', 'Wulfric', 'Brannock', 'Cuthbert', 'Dunstan',
];

export interface Stronghold {
  id: number;
  /** "Fort Marlow". */
  name: string;
  civId: number;
  /** The town that built it and keeps it supplied. */
  homeId: number;
  x: number;
  y: number;
  /** 0 to 1 while being built. */
  built: number;
  /** Soldiers on its walls. */
  garrison: number;
  /** Food in its store, in food units. */
  food: number;
  kind: 'watch' | 'supply';
  /** Its timber palisade being rebuilt in stone: 0 to 1 while the masons work, undefined if still timber. */
  stone?: number;
  /** The enemy town a supply fort was built toward. */
  aimId?: number;
}

export class StrongholdSystem {
  forts: Stronghold[] = [];
  private nextId = 1;

  constructor(private sim: Sim) {}

  of(civId: number): Stronghold[] {
    return this.forts.filter((f) => f.civId === civId);
  }

  /** Finished forts of a nation. */
  standing(civId: number): Stronghold[] {
    return this.forts.filter((f) => f.civId === civId && f.built >= 1);
  }

  /** Does one of this nation's forts see this spot? */
  sees(civId: number, x: number, y: number): boolean {
    const r = CONFIG.strongholds.sight;
    return this.forts.some((f) => f.civId === civId && f.built >= 1 && Math.hypot(f.x - x, f.y - y) <= r);
  }

  /** A fort of this nation near enough to a spot to feed an army there. */
  depotNear(civId: number, x: number, y: number, r: number): Stronghold | undefined {
    return this.forts.find((f) => f.civId === civId && f.built >= 1 && f.food > 0 && Math.hypot(f.x - x, f.y - y) <= r);
  }

  /** Is the spot within supply reach of one of this nation's forts (on the same land)? */
  supplies(civId: number, target: Village): boolean {
    const max = CONFIG.war.supply.plan.maxReachTiles;
    const land = this.sim.war.navy.landOf(target);
    return this.forts.some((f) => f.civId === civId && f.built >= 1 && Math.hypot(f.x - target.x, f.y - target.y) <= max && this.sim.war.navy.landId(Math.floor(f.x), Math.floor(f.y)) === land);
  }

  /** Every year: rulers raise new forts, pay their garrisons, and stock them with food. */
  yearly(): void {
    const sim = this.sim;
    const C = CONFIG.strongholds;
    // Lost homes: a fort whose town is gone is abandoned.
    for (const f of [...this.forts]) {
      const home = sim.village(f.homeId);
      if (!home || home.civId !== f.civId) {
        const other = sim.villagesOf(f.civId).sort((a, b) => Math.hypot(a.x - f.x, a.y - f.y) - Math.hypot(b.x - f.x, b.y - f.y))[0];
        if (other && Math.hypot(other.x - f.x, other.y - f.y) <= C.maxFromTown * 1.5) f.homeId = other.id;
        else this.remove(f, 'abandoned');
      }
    }
    for (const civ of sim.livingCivs()) {
      // Pay the garrisons; unpaid, they drift home.
      for (const f of this.of(civ.id)) {
        const due = C.upkeepCoins + f.garrison * CONFIG.war.payPerSoldierMonth * 12;
        if (civ.treasury >= due) {
          civ.treasury -= due;
          f.garrison = Math.min(this.garrisonCap(f), f.garrison + 1);
        } else f.garrison = Math.max(0, f.garrison - 2);
        const home = sim.village(f.homeId);
        if (f.garrison === 0 && f.built >= 1) this.remove(f, 'abandoned');
        // Once the nation can build in stone, a rich enough town has the palisade rebuilt as stone walls.
        else if (home && f.built >= 1 && f.stone === undefined && sim.tech.knows(civ.id, 'stoneWalls') && home.store.stone >= C.stoneUpgrade.stone && civ.treasury >= C.keepTreasury + C.stoneUpgrade.coins) {
          home.store.stone -= C.stoneUpgrade.stone;
          civ.treasury -= C.stoneUpgrade.coins;
          f.stone = 0;
        }
      }
      this.plan(civ);
    }
  }

  /** Every month: forts under construction go up; enemies at the gate storm them. */
  monthly(): void {
    const sim = this.sim;
    const C = CONFIG.strongholds;
    for (const f of [...this.forts]) {
      if (f.built >= 1) this.victual(f);
      // No building goes on with enemy soldiers close by.
      const foe = sim.war.enemyOf(f.civId);
      const unsafe = foe !== null && (f.built < 1 || (f.stone !== undefined && f.stone < 1)) && sim.war.soldiers.some((s) => s.civId === foe && s.hp > 0 && Math.hypot(s.x - f.x, s.y - f.y) < CONFIG.forts.buildSafeTiles);
      if (f.stone !== undefined && f.stone < 1 && !unsafe) {
        f.stone = Math.min(1, f.stone + 1 / C.stoneUpgrade.months);
        if (f.stone >= 1) sim.claimVersion++;
      }
      if (f.built < 1) {
        if (unsafe) continue;
        f.built = Math.min(1, f.built + 1 / C.buildMonths);
        if (f.built >= 1) sim.claimVersion++;
        continue;
      }
      // Enemies close by: the garrison shoots, and if outnumbered the fort is stormed.
      const enemy = sim.war.enemyOf(f.civId);
      if (enemy === null) continue;
      // Its archers shoot at any enemy passing within bowshot; those who come right up to it may storm it.
      const inRange = sim.war.soldiers.filter((s) => s.civId === enemy && s.hp > 0 && s.aboard === undefined && !s.disarmed && Math.hypot(s.x - f.x, s.y - f.y) <= C.archerTiles);
      if (inRange.length === 0) continue;
      const near = inRange.filter((s) => Math.hypot(s.x - f.x, s.y - f.y) <= C.stormTiles);
      const stone = (f.stone ?? 0) >= 1;
      let shots = f.garrison * C.shotsPerMan * (stone ? C.stoneUpgrade.shots : 1);
      inRange.sort((a, b) => Math.hypot(a.x - f.x, a.y - f.y) - Math.hypot(b.x - f.x, b.y - f.y));
      let drawn = 0;
      for (let k = 0; shots > 0 && inRange.length > 0; k++) {
        const s = inRange[k % inRange.length];
        shots--;
        const hit = sim.rng.chance(C.hitChance);
        if (drawn++ < 6) sim.war.seaArrow(f.x, f.y, 1.4, s.x, s.y, hit);
        if (!hit || s.hp <= 0) continue;
        s.hp -= C.shotDamage;
        if (s.hp <= 0 && s.killedBy === undefined) {
          s.killedBy = f.civId;
          const civ = sim.civ(f.civId);
          if (civ) civ.kills = (civ.kills ?? 0) + 1;
        }
      }
      if (near.length === 0) continue;
      if (near.filter((s) => s.hp > 0).length > f.garrison * C.stormRatio * (stone ? C.stoneUpgrade.holds : 1)) {
        const civ = sim.civ(f.civId);
        sim.emit({ kind: 'strongholdFell', tick: sim.tick, civName: civ?.name ?? '?', fortName: f.name, enemy: sim.civ(enemy)?.name ?? '?', garrison: f.garrison });
        this.remove(f, 'stormed');
      }
    }
  }

  /** A name no standing fort has: picked from the list by the fort's number, so it never touches the world's dice. */
  private nameFor(id: number): string {
    const used = new Set(this.forts.map((f) => f.name));
    for (let k = 0; k < FORT_NAMES.length; k++) {
      const name = `Fort ${FORT_NAMES[(id * 17 + k) % FORT_NAMES.length]}`;
      if (!used.has(name)) return name;
    }
    return `Fort ${FORT_NAMES[id % FORT_NAMES.length]} ${Math.floor(id / FORT_NAMES.length) + 1}`;
  }

  /**
   * The garrison eats from the fort's store. Its town keeps it stocked by wagon (escorted, and open to capture
   * on the road). With the store empty, the hungry slip away home one by one.
   */
  private victual(f: Stronghold): void {
    const sim = this.sim;
    const C = CONFIG.strongholds;
    const eat = (f.garrison * CONFIG.economy.foodEatenPerPerson) / CONFIG.time.ticksPerYear;
    if (f.food >= eat) f.food -= eat;
    else {
      f.food = 0;
      if (f.garrison > 0 && sim.rng.chance(C.hungryLeaveChance)) {
        f.garrison--;
        const home = sim.village(f.homeId);
        if (home) sim.leavers.walkHome(f.civId, home, f.x, f.y, 1);
        else sim.leavers.wander(f.civId, f.homeId, f.x, f.y, 1);
      }
    }
    // Running low, and nothing on the road: the town sends a wagon, if it can spare the food and an escort.
    if (f.food >= C.foodCap * C.resupplyBelow || sim.war.sacks.toFort(f.id) > 0) return;
    const home = sim.village(f.homeId);
    if (!home || home.civId !== f.civId) return;
    const per = CONFIG.economy.foodEatenPerPerson;
    const spare = Math.max(0, home.food - home.population * per * C.homeKeepsYears);
    const load = Math.min(spare, C.foodCap - f.food, CONFIG.war.supply.wagons.loadFood);
    if (load < C.minWagonFood) return;
    const foe = sim.war.enemyOf(f.civId);
    const W = CONFIG.war.supply.wagons;
    const danger = foe === null ? 0 : sim.war.soldiers.filter((s) => s.civId === foe && s.hp > 0 && Math.hypot(s.x - f.x, s.y - f.y) < W.dangerTiles).length;
    const guards = Math.min(W.maxGuards, Math.floor(home.population * W.guardShare), W.baseGuards + Math.ceil(danger * W.guardsPerFoe) + (sim.bandits.camps.length > 0 ? W.outlawGuards : 0));
    if (guards < 1) return;
    home.food -= load;
    home.population -= guards;
    sim.war.sacks.sendToFort(home, f.id, f.civId, load, guards);
  }

  /** How many soldiers it can be manned with: stone walls hold more. */
  garrisonCap(f: Stronghold): number {
    return (f.stone ?? 0) >= 1 ? CONFIG.strongholds.stoneUpgrade.garrison : CONFIG.strongholds.garrison;
  }

  private remove(f: Stronghold, _why: string): void {
    this.forts = this.forts.filter((o) => o !== f);
    this.sim.claimVersion++;
  }

  /** Where a ruler would raise a fort next: toward a neighbour, or toward an enemy town out of reach. */
  private plan(civ: Civ): void {
    const sim = this.sim;
    const C = CONFIG.strongholds;
    if (!sim.tech.knows(civ.id, 'palisades')) return;
    const towns = sim.villagesOf(civ.id);
    const max = Math.min(C.maxPerCiv, 1 + Math.floor(towns.length / C.townsPerFort));
    if (this.of(civ.id).length >= max) return;
    if (civ.treasury < C.coins + C.keepTreasury) return;
    const trait = sim.char(civ.chiefId)?.trait ?? 'brave';
    if (!sim.rng.chance(C.chancePerYear[trait] ?? C.chancePerYear.default)) return;
    // First choice: a supply fort toward an enemy (or a rival with a grudge) town just beyond the wagons' reach.
    const enemy = sim.war.enemyOf(civ.id);
    const reach = CONFIG.war.supply.plan.maxReachTiles;
    let best: { from: Village; to: Village; d: number; kind: 'watch' | 'supply' } | null = null;
    for (const other of sim.war.neighbours(civ)) {
      for (const v of sim.villagesOf(other.id)) {
        if (!sim.knowsOf(civ.id, v)) continue;
        let from: Village | null = null;
        let d = Infinity;
        for (const m of towns) {
          if (sim.war.navy.landOf(m) !== sim.war.navy.landOf(v)) continue;
          const dd = Math.hypot(m.x - v.x, m.y - v.y);
          if (dd < d) {
            d = dd;
            from = m;
          }
        }
        if (!from) continue;
        const out = !sim.war.suppliable(civ.id, v);
        const kind: 'watch' | 'supply' = out && d <= reach + C.maxFromTown ? 'supply' : 'watch';
        // Supply forts matter most toward an enemy; watch forts toward the nearest neighbour.
        const score = (kind === 'supply' ? (other.id === enemy ? 3 : 1.5) : 1) / (1 + d / 30);
        if (kind === 'watch' && this.of(civ.id).some((f) => Math.hypot(f.x - v.x, f.y - v.y) < d)) continue;
        if (!best || score > (best.kind === 'supply' ? 3 : 1) / (1 + best.d / 30)) best = { from, to: v, d, kind };
      }
    }
    if (!best) return;
    // Out along the way: a watch fort about halfway to the neighbour (not too near either);
    // a supply fort as far out as the town can keep it, toward the target.
    const C2 = C;
    const along = best.kind === 'supply' ? Math.min(C2.maxFromTown, best.d - reach * 0.8) : Math.min(C2.maxFromTown, best.d * 0.45);
    if (along < C2.minFromTown) return;
    const site = this.site(civ, best.from, best.to, along);
    if (!site) return;
    // Paid for: timber and stone from the town, coin from the treasury.
    const home = best.from;
    if (home.store.wood < C.wood || home.store.stone < C.stone) return;
    home.store.wood -= C.wood;
    home.store.stone -= C.stone;
    civ.treasury -= C.coins;
    const id = this.nextId++;
    const f: Stronghold = { id, name: this.nameFor(id), civId: civ.id, homeId: home.id, x: site.x + 0.5, y: site.y + 0.5, built: 0, garrison: Math.ceil(C.garrison / 2), food: 0, kind: best.kind, aimId: best.kind === 'supply' ? best.to.id : undefined };
    this.forts.push(f);
    sim.emit({ kind: 'strongholdBuilt', tick: sim.tick, civName: civ.name, fortName: f.name, from: home.name, toward: best.to.name, supply: best.kind === 'supply' });
  }

  /** A good spot near the point this far along the way: open dry land nobody holds, clear of other peoples. */
  private site(civ: Civ, from: Village, to: Village, along: number): { x: number; y: number } | null {
    const sim = this.sim;
    const C = CONFIG.strongholds;
    const d = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const cx = from.x + ((to.x - from.x) / d) * along;
    const cy = from.y + ((to.y - from.y) / d) * along;
    const W = sim.world.width;
    let best: { x: number; y: number } | null = null;
    let bestScore = -Infinity;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = Math.round(cx + dx);
      const y = Math.round(cy + dy);
      if (x < 2 || y < 2 || x >= W - 2 || y >= sim.world.height - 2) continue;
      if (!walkable(sim.world, x, y)) continue;
      const i = y * W + x;
      if (sim.owner[i] !== 0 || sim.nearForeign(civ.id, i)) continue;
      if (sim.villages.some((v) => Math.hypot(v.x - x, v.y - y) < C.minFromTown)) continue;
      if (this.forts.some((f) => Math.hypot(f.x - x, f.y - y) < C.minApart)) continue;
      // High ground sees further and is easier to hold.
      const h = elevationAt(sim.world, x, y);
      const score = h * 10 - Math.hypot(dx, dy);
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
    return best;
  }

  /** Spots held by other peoples' forts, for keeping settlers and builders away (see Sim.foreignBuffer). */
  heldBy(): { civId: number; x: number; y: number }[] {
    return this.forts.filter((f) => f.built >= 1).map((f) => ({ civId: f.civId, x: Math.floor(f.x), y: Math.floor(f.y) }));
  }
}
