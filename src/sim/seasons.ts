// The turning year, and what nature does on its own.
//
// Seasons: fields give little in winter and most at harvest, so towns live on
// what they stored; in winter every house burns wood to keep warm, and a town
// out of wood goes cold (unhappy, and the old and weak die). Now and then a
// harsh winter comes: longer, colder, hungrier.
//
// Disasters: spring floods on towns by the water, droughts on farmland in
// summer, and earthquakes near the mountains. None are the god's doing.

import { CONFIG } from '../config';
import type { Sim, Village } from './sim';
import { Tile } from './tiles';
import { householdSize, houseSpot, housesDrawn } from './town';

export const SEASON_NAMES = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];

export class SeasonSystem {
  /** A harsh winter: until this tick. */
  harshUntil = -1;
  /** Towns short of firewood this winter. */
  readonly cold = new Set<number>();

  constructor(private sim: Sim) {}

  /** 0 = January. */
  month(): number {
    return this.sim.tick % CONFIG.time.ticksPerYear;
  }

  season(): string {
    return this.harsh() && this.month() === 2 ? 'winter' : SEASON_NAMES[this.month()];
  }

  isWinter(): boolean {
    return this.season() === 'winter';
  }

  harsh(): boolean {
    return this.sim.tick < this.harshUntil;
  }

  /** How much of a year's average food the land gives this month (over a year they average 1). */
  foodFactor(): number {
    const S = CONFIG.seasons;
    const f = S.food[this.month()];
    if (!this.harsh()) return f;
    return this.month() === 2 ? S.harshSpring : f * S.harshWinterFood;
  }

  /** Each month, before the villages: winter sets in (sometimes hard), and disasters strike. */
  monthly(): void {
    const sim = this.sim;
    const S = CONFIG.seasons;
    const m = this.month();
    if (m === 11) {
      this.cold.clear();
      if (sim.rng.chance(S.harshChancePerYear)) {
        // December to the end of March.
        this.harshUntil = sim.tick + 4;
        sim.emit({ kind: 'roadNews', tick: sim.tick, text: sim.rng.pick([
          'A hard winter came early. Snow lay deep and rivers froze, and the cold would not lift until spring was well along.',
          'The worst winter in memory set in: frost split the trees, and the fields stayed white into the spring.',
        ]) });
      }
    }
    if (m === 2 && !this.harsh()) this.cold.clear();
    this.disasters();
  }

  /** A month of winter for a town: every house burns firewood, and without it people suffer. */
  warm(v: Village): void {
    const S = CONFIG.seasons;
    if (!S.firewood || !this.isWinter() || v.huts <= 0) return;
    // Only lived-in houses burn firewood: a town that has shrunk heats fewer.
    const homes = Math.min(v.huts, Math.ceil(v.population / householdSize()));
    const need = homes * S.heatWoodPerHouse * (this.harsh() ? S.harshHeat : 1);
    const burn = Math.min(need, v.store.wood);
    v.store.wood -= burn;
    const short = need > 0 ? 1 - burn / need : 0;
    if (short <= 0.05) return;
    // Out of firewood: the cold takes the old and the weak.
    if (!this.cold.has(v.id)) {
      this.cold.add(v.id);
      if (v.population >= 30) this.sim.emit({ kind: 'roadNews', tick: this.sim.tick, text: `${v.name} ran out of firewood${this.harsh() ? ' in the bitter cold' : ''}, and families huddled together in their cold houses.` });
    }
    const risk = v.population * S.coldDeathsPerMonth * short * (this.harsh() ? S.harshHeat : 1);
    const dead = Math.min(Math.floor(v.population) - 1, Math.floor(risk) + (this.sim.rng.chance(risk % 1) ? 1 : 0));
    if (dead > 0) {
      v.population -= dead;
      v.deathsThisYear += dead;
    }
  }

  /** Mood lost in a town gone cold this winter. */
  coldMood(v: Village): number {
    return this.cold.has(v.id) ? CONFIG.seasons.coldMood : 0;
  }

  private disasters(): void {
    const sim = this.sim;
    const D = CONFIG.disasters;
    const m = this.month();
    const months = CONFIG.time.ticksPerYear;
    // Spring floods: snowmelt and rain bring the water up over the low ground.
    if (m >= 2 && m <= 4) {
      for (const v of sim.villages) {
        if (!this.byWater(v) || !sim.rng.chance(D.floodChancePerYear / 3)) continue;
        this.flood(v);
      }
    }
    // Droughts come in summer, to a stretch of farmland.
    if (m === 5 && sim.villages.length > 0 && sim.rng.chance(D.droughtChancePerYear)) {
      const v = sim.rng.pick(sim.villages);
      sim.naturalDrought(v.x + 0.5, v.y + 0.5, D.droughtRadius, sim.rng.int(D.droughtYears[0], D.droughtYears[1]));
    }
    // Earthquakes, near the mountains, at any time.
    if (sim.rng.chance(D.quakeChancePerYear / months)) {
      const near = sim.villages.filter((v) => this.nearMountains(v));
      if (near.length > 0) this.quake(sim.rng.pick(near));
    }
  }

  private byWater(v: Village): boolean {
    const w = this.sim.world;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const x = v.x + dx;
      const y = v.y + dy;
      if (x >= 0 && y >= 0 && x < w.width && y < w.height && w.tiles[y * w.width + x] === Tile.Water) return true;
    }
    return false;
  }

  private nearMountains(v: Village): boolean {
    const w = this.sim.world;
    const r = CONFIG.disasters.quakeTiles;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const x = v.x + dx;
      const y = v.y + dy;
      if (x >= 0 && y >= 0 && x < w.width && y < w.height && w.tiles[y * w.width + x] === Tile.Mountains) return true;
    }
    return false;
  }

  /** Is house i of the town on the water's edge? */
  private houseByWater(v: Village, i: number): boolean {
    const w = this.sim.world;
    const [hx, hy] = houseSpot(this.sim, v, i);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = Math.floor(hx) + dx;
      const y = Math.floor(hy) + dy;
      if (x >= 0 && y >= 0 && x < w.width && y < w.height && w.tiles[y * w.width + x] === Tile.Water) return true;
    }
    return false;
  }

  private flood(v: Village): void {
    const sim = this.sim;
    const D = CONFIG.disasters;
    let hit = 0;
    const n = housesDrawn(sim, v);
    for (let i = 0; i < Math.min(n, v.huts); i++) {
      if (!this.houseByWater(v, i)) continue;
      sim.fire.strike(v, i, sim.rng.int(D.floodDamage[0], D.floodDamage[1]), 0, 'flood');
      hit++;
    }
    const spoiled = v.food * D.floodFoodLoss;
    v.food -= spoiled;
    const dead = Math.min(Math.floor(v.population) - 1, Math.round(v.population * D.floodDeaths * sim.rng.next()));
    if (dead > 0) {
      v.population -= dead;
      v.deathsThisYear += dead;
    }
    sim.emit({ kind: 'roadNews', tick: sim.tick, text: `The water rose over the banks at ${v.name}${hit > 0 ? `, flooding ${hit} ${hit === 1 ? 'house' : 'houses'} and spoiling` : ', spoiling'} the stored grain${dead > 0 ? `. ${dead} ${dead === 1 ? 'was' : 'were'} drowned` : ''}.` });
  }

  private quake(at: Village): void {
    const sim = this.sim;
    const D = CONFIG.disasters;
    const hitNames: string[] = [];
    let fallen = 0;
    let deadAll = 0;
    for (const v of sim.villages) {
      const d = Math.hypot(v.x - at.x, v.y - at.y);
      if (d > D.quakeRadius) continue;
      const strength = 1 - d / (D.quakeRadius + 1);
      hitNames.push(v.name);
      for (let i = 0; i < v.huts; i++) {
        if (!sim.rng.chance(D.quakeHouseShare * strength)) continue;
        sim.fire.strike(v, i, sim.rng.int(D.quakeDamage[0], D.quakeDamage[1]) * strength, sim.rng.chance(D.quakeFireChance) ? 0.3 : 0, 'earthquake');
        fallen++;
      }
      sim.forts.shake(v, D.quakeWallShare * strength);
      const dead = Math.min(Math.floor(v.population) - 1, Math.round(v.population * D.quakeDeaths * strength * sim.rng.next()));
      if (dead > 0) {
        v.population -= dead;
        v.deathsThisYear += dead;
        deadAll += dead;
      }
    }
    if (hitNames.length === 0) return;
    sim.emit({ kind: 'roadNews', tick: sim.tick, text: `The earth shook near ${at.name}. ${fallen} houses were damaged${hitNames.length > 1 ? ` across ${hitNames.length} towns` : ''}${deadAll > 0 ? `, and ${deadAll} died in the ruins` : ''}.` });
  }
}
