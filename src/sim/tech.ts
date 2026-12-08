// Technology: what each nation knows, what it is learning, and how it chooses.
//
// A nation's people earn research points each year (more with a wise chief or
// wise heroes). It works on one technology at a time and picks the next by
// itself, leaning on its chief's trait and what it lacks. Some technologies
// also need something on the nation's land, such as a deposit of iron or a
// herd of wild horses. Nobody picks research for it; the god only watches.

import { CONFIG } from '../config';
import { Rng } from './rng';
import { Tile } from './tiles';
import type { Civ, Sim } from './sim';

export type TechId =
  | 'stoneTools' | 'palisades' | 'watchTowers'
  | 'farming' | 'pottery' | 'milling'
  | 'husbandry' | 'horseback' | 'heavyPlough' | 'parchment' | 'salting'
  | 'archery' | 'crossbows' | 'chivalry' | 'siegeEngines'
  | 'masonry' | 'stoneWalls' | 'castles'
  | 'mining' | 'bronze' | 'iron' | 'steel' | 'currency'
  | 'fishing' | 'shipbuilding' | 'navigation'
  | 'faith' | 'medicine' | 'writing' | 'secretPolice';

export type Age = 0 | 1 | 2 | 3;
export const AGE_NAMES = ['Stone Age', 'Bronze Age', 'Iron Age', 'Medieval Age'];
export type Lane = 'food' | 'animals' | 'war' | 'defense' | 'stone' | 'metal' | 'wealth' | 'sea';

export interface Tech {
  id: TechId;
  name: string;
  age: Age;
  lane: Lane;
  needs: TechId[];
  /** Something the nation must hold, in words for the panel. */
  needsLand?: string;
  /** What it does, in a few words for the panel and the Chronicle. */
  gives: string;
}

export const TECHS: Tech[] = [
  { id: 'stoneTools', name: 'Stone Tools', age: 0, lane: 'stone', needs: [], gives: 'axes and scrapers' },
  { id: 'palisades', name: 'Wooden Palisades', age: 0, lane: 'defense', needs: [], gives: 'palisades round towns' },
  { id: 'watchTowers', name: 'Watch Towers', age: 0, lane: 'defense', needs: ['palisades'], gives: 'towers on the walls' },
  { id: 'farming', name: 'Farming', age: 0, lane: 'food', needs: [], gives: 'more food from the fields' },
  { id: 'archery', name: 'Archery', age: 0, lane: 'war', needs: [], gives: 'archers' },
  { id: 'mining', name: 'Mining', age: 0, lane: 'metal', needs: ['stoneTools'], needsLand: 'a deposit of ore', gives: 'mines for copper, iron, coal, silver and gold' },
  { id: 'fishing', name: 'Fishing', age: 0, lane: 'sea', needs: [], needsLand: 'a coast', gives: 'fish from the shallows' },
  { id: 'pottery', name: 'Pottery', age: 1, lane: 'food', needs: ['farming'], gives: 'food kept longer' },
  { id: 'husbandry', name: 'Animal Husbandry', age: 1, lane: 'animals', needs: [], needsLand: 'an animal ground', gives: 'herds of horses, cattle and sheep penned on their grounds' },
  { id: 'salting', name: 'Salting', age: 1, lane: 'food', needs: ['husbandry', 'pottery'], needsLand: 'a pig ground', gives: 'salt pork: armies carry more food further, and march in better heart' },
  { id: 'parchment', name: 'Parchment', age: 1, lane: 'wealth', needs: ['husbandry', 'writing'], needsLand: 'a cattle or sheep ground', gives: 'scholars study faster in towns with leather to spare' },
  { id: 'masonry', name: 'Masonry', age: 1, lane: 'stone', needs: ['stoneTools'], gives: 'quarries' },
  { id: 'bronze', name: 'Bronze Working', age: 1, lane: 'metal', needs: ['mining'], needsLand: 'copper', gives: 'bronze weapons' },
  { id: 'writing', name: 'Writing', age: 1, lane: 'wealth', needs: ['pottery'], gives: 'libraries and scholars' },
  { id: 'faith', name: 'Faith', age: 1, lane: 'wealth', needs: ['pottery'], gives: 'chapels and churches' },
  { id: 'shipbuilding', name: 'Shipbuilding', age: 1, lane: 'sea', needs: ['fishing'], gives: 'boats' },
  { id: 'milling', name: 'Milling', age: 1, lane: 'food', needs: ['pottery'], gives: 'windmills' },
  { id: 'horseback', name: 'Horseback Riding', age: 2, lane: 'animals', needs: ['husbandry'], needsLand: 'a horse ground, or horses enough to learn on', gives: 'riders' },
  { id: 'heavyPlough', name: 'Heavy Plough', age: 2, lane: 'food', needs: ['husbandry', 'milling'], needsLand: 'a cattle or horse ground', gives: 'ox teams: more from the fields of towns near a cattle or horse ground' },
  { id: 'stoneWalls', name: 'Stone Walls', age: 2, lane: 'defense', needs: ['watchTowers', 'masonry'], needsLand: 'stone', gives: 'stone walls' },
  { id: 'iron', name: 'Iron Working', age: 2, lane: 'metal', needs: ['bronze'], needsLand: 'iron ore', gives: 'iron weapons and armour' },
  { id: 'currency', name: 'Currency', age: 2, lane: 'wealth', needs: ['mining'], needsLand: 'gold or silver', gives: 'more coin from trade' },
  { id: 'medicine', name: 'Medicine', age: 2, lane: 'food', needs: ['pottery', 'faith'], gives: 'apothecaries and hospitals against plague' },
  { id: 'siegeEngines', name: 'Catapults', age: 1, lane: 'war', needs: ['masonry'], gives: 'catapults that batter walls from beyond bowshot' },
  { id: 'steel', name: 'Steelmaking', age: 3, lane: 'metal', needs: ['iron'], needsLand: 'coal, or charcoal burners', gives: 'steel forges: iron and coal made into steel for the best blades and armour' },
  { id: 'castles', name: 'Castles', age: 3, lane: 'defense', needs: ['stoneWalls', 'iron'], needsLand: 'stone and iron', gives: 'a castle keep' },
  { id: 'crossbows', name: 'Crossbows', age: 2, lane: 'war', needs: ['archery', 'iron'], gives: 'crossbowmen' },
  { id: 'chivalry', name: 'Chivalry', age: 2, lane: 'war', needs: ['horseback'], gives: 'knights' },
  { id: 'secretPolice', name: 'Secret Police', age: 2, lane: 'wealth', needs: ['writing'], gives: 'secret police houses that catch spies and agitators and keep order, for coin and fear' },
  { id: 'navigation', name: 'Navigation', age: 3, lane: 'sea', needs: ['shipbuilding'], gives: 'trade ships' },
];

const BY_ID = new Map(TECHS.map((t) => [t.id, t]));
export function tech(id: TechId): Tech {
  return BY_ID.get(id)!;
}

/** Technologies every people knows from the start. */
export const STARTING_TECHS: TechId[] = ['stoneTools', 'palisades', 'watchTowers', 'farming'];

export interface Research {
  known: Set<TechId>;
  current: TechId | null;
  progress: number;
  /** Points earned last year, for the panel. */
  rate: number;
  /** The age the nation has paid its way into: it can only learn technologies of this age or before. */
  age?: Age;
}

/** What each trait leans toward. */
const LEANS: Record<string, Lane[]> = {
  brave: ['war', 'animals', 'metal'],
  cruel: ['metal', 'war'],
  kind: ['food', 'wealth', 'animals'],
  wise: [],
  foolish: [],
};

export class TechSystem {
  private research = new Map<number, Research>();
  private rng: Rng;

  constructor(private sim: Sim, seed: number) {
    this.rng = new Rng((seed ^ 0x165667b1) >>> 0);
  }

  of(civId: number): Research {
    let r = this.research.get(civId);
    if (!r) {
      r = { known: new Set(STARTING_TECHS), current: null, progress: 0, rate: 0, age: 0 };
      this.research.set(civId, r);
    }
    return r;
  }

  /** A people that breaks away keeps all it knew. */
  inherit(civId: number, fromId: number): void {
    const from = this.of(fromId);
    this.research.set(civId, { known: new Set(from.known), current: null, progress: 0, rate: 0, age: this.age(fromId) });
  }

  knows(civId: number, id: TechId): boolean {
    return this.of(civId).known.has(id);
  }

  /** The age a people has reached: the one it last paid its way into. */
  age(civId: number): Age {
    const r = this.of(civId);
    if (r.age === undefined) {
      let a: Age = 0;
      for (const id of r.known) a = Math.max(a, tech(id).age) as Age;
      r.age = a;
    }
    return r.age;
  }

  /** Is the nation ready to enter its next age (knows enough of this one), if it can pay? */
  readyForNextAge(civId: number): boolean {
    const a = this.age(civId);
    if (a >= 3) return false;
    const known = [...this.of(civId).known].filter((id) => tech(id).age === a).length;
    return known >= CONFIG.tech.ageTechsNeeded[a];
  }

  /** What entering the next age costs, or null at the last age. */
  nextAgeCost(civId: number): Record<string, number> | null {
    const a = this.age(civId);
    return a >= 3 ? null : CONFIG.tech.ageCost[a];
  }

  /**
   * Try to enter the next age: gather the price from the nation's towns (the capital's first)
   * and the treasury. Metal short is bought in with coin. True if it paid and advanced.
   */
  private advance(civ: Civ): boolean {
    const sim = this.sim;
    const cost = this.nextAgeCost(civ.id);
    if (!cost || !this.readyForNextAge(civ.id)) return false;
    const T = CONFIG.tech;
    const towns = sim.villagesOf(civ.id).sort((a, b) => (a.id === civ.capitalId ? -1 : b.id === civ.capitalId ? 1 : b.population - a.population));
    const have = (g: string) => towns.reduce((s, v) => s + ((v.store as Record<string, number>)[g] ?? 0), 0);
    const coinsHave = civ.treasury + towns.reduce((s, v) => s + v.coins, 0);
    let coins = cost.coins ?? 0;
    for (const [g, n] of Object.entries(cost)) {
      if (g === 'coins') continue;
      const short = Math.max(0, n - have(g));
      if (short <= 0) continue;
      if (g === 'wood' || g === 'stone') return false;
      coins += short * (CONFIG.trade.basePrice[g] ?? 3) * T.ageMetalInCoins;
    }
    if (coinsHave < coins) return false;
    // Pay: goods from the towns, the coin from the treasury and then the town purses.
    for (const [g, n] of Object.entries(cost)) {
      if (g === 'coins') continue;
      let left = Math.min(n, have(g));
      for (const v of towns) {
        const s = v.store as Record<string, number>;
        const take = Math.min(left, s[g] ?? 0);
        s[g] -= take;
        left -= take;
        if (left <= 0) break;
      }
    }
    const fromTreasury = Math.min(civ.treasury, coins);
    civ.treasury -= fromTreasury;
    let owe = coins - fromTreasury;
    for (const v of towns) {
      const take = Math.min(owe, v.coins);
      v.coins -= take;
      owe -= take;
      if (owe <= 0) break;
    }
    const r = this.of(civ.id);
    r.age = (this.age(civ.id) + 1) as Age;
    const what = Object.entries(cost).map(([g, n]) => `${n} ${g}`).join(', ');
    sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${civ.name} spent ${what} on great works, schools and workshops, and entered the ${AGE_NAMES[r.age]}. New learning lies open to its people.` });
    return true;
  }

  /** While a nation saves for its next age, how much of each good its towns must keep back. */
  reserve(civId: number, g: string): number {
    if (!this.readyForNextAge(civId)) return 0;
    const cost = this.nextAgeCost(civId);
    return cost ? (cost[g] ?? 0) * CONFIG.tech.ageSaveShare : 0;
  }

  cost(id: TechId): number {
    return CONFIG.tech.costByAge[tech(id).age];
  }

  /** Does the nation hold what this technology needs on its land? */
  hasLand(civ: Civ, id: TechId): boolean {
    const sim = this.sim;
    const vs = sim.villagesOf(civ.id);
    const deposits = (kinds: string[]) => vs.some((v) => sim.resources.depositsOf(v).some((d) => kinds.includes(d.kind)) || kinds.some((k) => (v.store as Record<string, number>)[k] >= 1));
    switch (id) {
      case 'mining':
        return deposits(['iron', 'gold', 'silver', 'copper', 'coal']);
      case 'bronze':
        return deposits(['copper']);
      case 'iron':
        return deposits(['iron']);
      case 'currency':
        return deposits(['gold', 'silver']);
      case 'stoneWalls':
        return deposits(['stone']);
      case 'steel':
        return deposits(['coal']) || vs.some((v) => sim.buildings.has(v, 'charcoal'));
      case 'castles':
        return deposits(['stone']) && deposits(['iron']);
      case 'horseback':
        // A horse ground on their land, or enough horses of their own (bought or taken) to learn on.
        return sim.animals.groundsOfCiv(civ.id, 'horse').length > 0 || vs.reduce((n, v) => n + v.store.horses, 0) >= CONFIG.animals.horsesForRiding;
      case 'fishing':
        return vs.some((v) => this.coastal(v.x, v.y, v.claimRadius));
      case 'husbandry':
        return sim.animals.groundsOfCiv(civ.id).some((h) => h.kind !== 'pig');
      case 'salting':
        return sim.animals.groundsOfCiv(civ.id, 'pig').length > 0;
      case 'parchment':
        return sim.animals.groundsOfCiv(civ.id).some((h) => h.kind === 'cattle' || h.kind === 'sheep');
      case 'heavyPlough':
        return sim.animals.groundsOfCiv(civ.id).some((h) => h.kind === 'cattle' || h.kind === 'horse');
      default:
        return true;
    }
  }

  coastal(x: number, y: number, r: number): boolean {
    const { world } = this.sim;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= world.width || ny >= world.height) continue;
      if (world.tiles[ny * world.width + nx] === Tile.Water) return true;
    }
    return false;
  }

  /** What a nation could start on now. */
  available(civ: Civ): TechId[] {
    const r = this.of(civ.id);
    const age = this.age(civ.id);
    return TECHS.filter((t) => t.age <= age && !r.known.has(t.id) && t.needs.every((n) => r.known.has(n)) && this.hasLand(civ, t.id)).map((t) => t.id);
  }

  /** Research points a nation earns in a year. */
  points(civ: Civ): number {
    const t = CONFIG.tech;
    let people = 0;
    for (const v of this.sim.villagesOf(civ.id)) people += v.population;
    const chief = this.sim.characters.get(civ.chiefId);
    let factor = chief ? t.traitFactor[chief.trait] : 1;
    for (const id of civ.heroIds) {
      const h = this.sim.characters.get(id);
      if (h?.alive && h.trait === 'wise') factor += t.wiseHeroBonus;
    }
    // Scholars in the libraries study far faster than ordinary folk pick things up.
    let scholars = 0;
    // With Parchment, scholars in a town with leather to spare get through more (and use up a little leather).
    const parchment = this.knows(civ.id, 'parchment');
    for (const v of this.sim.villagesOf(civ.id)) {
      const n = this.sim.scholarsIn(v);
      if (n > 0 && parchment && v.store.leather >= CONFIG.animals.parchmentLeather * 2) {
        scholars += n * (1 + CONFIG.animals.parchmentStudy);
        v.store.leather -= CONFIG.animals.parchmentLeather;
      } else scholars += n;
    }
    return (people * t.pointsPerPerson + scholars * CONFIG.scholars.pointsEach) * factor * this.sim.notables.studyGain(civ.id);
  }

  /** Once a year: every nation studies, finishes what it was learning, and picks what is next. */
  yearly(): void {
    for (const civ of this.sim.livingCivs()) {
      const r = this.of(civ.id);
      r.rate = this.points(civ);
      // Ready, and able to pay: into the next age.
      this.advance(civ);
      if (!r.current || !this.available(civ).includes(r.current)) {
        r.current = this.choose(civ);
        if (!r.current) {
          // Nothing left to learn in this age: the learning keeps (up to one technology's worth) until the nation moves on.
          r.progress = Math.min(r.progress + r.rate, this.cost(TECHS.find((t) => t.age === Math.min(3, this.age(civ.id) + 1))!.id));
          continue;
        }
      }
      r.progress += r.rate;
      if (r.progress >= this.cost(r.current)) {
        const done = r.current;
        r.progress -= this.cost(done);
        r.known.add(done);
        r.current = null;
        const chief = this.sim.characters.get(civ.chiefId);
        this.sim.emit({ kind: 'techLearned', tick: this.sim.tick, civName: civ.name, tech: done, chiefName: chief ? chief.name : '', newAge: null });
        // Carry on straight away with the next.
        r.current = this.choose(civ);
      }
    }
  }

  /** Pick the next technology, the way this nation's chief would. */
  private choose(civ: Civ): TechId | null {
    const options = this.available(civ);
    if (options.length === 0) return null;
    const chief = this.sim.characters.get(civ.chiefId);
    const trait = chief?.trait ?? 'wise';
    if (trait === 'foolish') return this.rng.pick(options);
    const want = new Set<Lane>(LEANS[trait]);
    if (trait === 'wise') for (const l of this.lacks(civ)) want.add(l);
    // A people on a small island or a narrow shore looks to the sea, whatever its chief.
    if (this.hemmedBySea(civ)) want.add('sea');
    // Any coastal people takes some interest in boats.
    const cap = this.sim.village(civ.capitalId);
    const shore = cap ? this.coastal(cap.x, cap.y, cap.claimRadius) : false;
    // Score: what it leans toward, then cheaper first, a little chance to break ties.
    let best: TechId | null = null;
    let bestScore = -Infinity;
    for (const id of options) {
      const t = tech(id);
      // Each animal ground a people holds draws it toward that animal's learning: horse grounds to riding and
      // knighthood, cattle to the plough and parchment, sheep to the sea (sails), pigs to salting.
      const horses = this.groundPull(civ.id, id);
      // A people with walled neighbours wants engines to break them: catapults draw it, the more so against stone.
      const walls = id === 'siegeEngines' ? this.wallsNear(civ.id) : 0;
      // A people whose towns are full of foreign spies, or restless, wants a secret police.
      const spied = id === 'secretPolice' ? Math.min(CONFIG.tech.policeInterestMax, this.sim.spies.caughtIn(civ.id) * CONFIG.tech.policeInterestPerSpy + this.sim.villagesOf(civ.id).filter((v) => this.sim.unrest.of(v) > 40).length * CONFIG.tech.policeInterestPerSpy) : 0;
      // A coastal people that has seen foreign warships wants ships of its own.
      const fleets = shore && t.lane === 'sea' && this.sim.war.navy.ships.some((s) => s.civId !== civ.id && s.kind === 'warship') ? CONFIG.tech.fleetInterest : 0;
      const score = (want.has(t.lane) ? 100 : shore && t.lane === 'sea' ? CONFIG.tech.coastSeaInterest : 0) + horses + walls + fleets + spied - this.cost(id) / 10 + this.rng.next() * 8;
      if (score > bestScore) {
        bestScore = score;
        best = id;
      }
    }
    return best;
  }

  /** How strongly the animal grounds a nation holds draw it toward a technology. */
  private groundPull(civId: number, id: TechId): number {
    const pulls: Record<string, TechId[]> = {
      horse: ['husbandry', 'horseback', 'chivalry', 'heavyPlough'],
      cattle: ['husbandry', 'heavyPlough', 'parchment'],
      sheep: ['husbandry', 'parchment', 'shipbuilding'],
      pig: ['salting'],
    };
    let n = 0;
    for (const h of this.sim.animals.groundsOfCiv(civId)) if (pulls[h.kind].includes(id)) n += CONFIG.animals.techInterest;
    // Horses of their own (bought or taken) draw a people to ride them, as before.
    if ((id === 'horseback' || id === 'chivalry') && this.sim.villagesOf(civId).some((v) => v.store.horses >= 1)) n += CONFIG.tech.horseInterest / 2;
    return n;
  }

  /** How much a nation wants catapults: walled towns of peoples it knows (stone walls count double). */
  private wallsNear(civId: number): number {
    const sim = this.sim;
    let n = 0;
    for (const v of sim.villages) {
      if (v.civId === civId || !sim.knowsOf(civId, v)) continue;
      const f = sim.forts.fortOf(v);
      if (f) n = Math.max(n, f.level >= 2 ? 2 : 1);
    }
    return n * CONFIG.tech.siegeInterest;
  }

  private landCache = new Map<number, number>();

  /** Is this nation's capital on a coast, on land too small to spread far across? */
  hemmedBySea(civ: Civ): boolean {
    const cap = this.sim.village(civ.capitalId);
    if (!cap || !this.coastal(cap.x, cap.y, cap.claimRadius + 2)) return false;
    const { world } = this.sim;
    const W = world.width;
    const start = cap.y * W + cap.x;
    let size = this.landCache.get(start);
    if (size === undefined) {
      // Count the land reachable on foot (up to a limit).
      const seen = new Set<number>([start]);
      const q = [start];
      for (let k = 0; k < q.length && seen.size < CONFIG.tech.smallLandTiles; k++) {
        const i = q[k];
        const x = i % W;
        const y = (i - x) / W;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= world.height) continue;
          const n = ny * W + nx;
          if (seen.has(n) || world.tiles[n] === Tile.Water) continue;
          seen.add(n);
          q.push(n);
        }
      }
      size = seen.size;
      this.landCache.set(start, size);
    }
    return size < CONFIG.tech.smallLandTiles;
  }

  /** What a nation is short of, for a wise chief. */
  private lacks(civ: Civ): Lane[] {
    const out: Lane[] = [];
    const vs = this.sim.villagesOf(civ.id);
    if (vs.some((v) => v.surplus < 0 || v.food <= 0)) out.push('food', 'animals');
    if (this.sim.war.enemyOf(civ.id) !== null) out.push('war', 'defense');
    if (vs.every((v) => v.coins < 50)) out.push('wealth');
    if (out.length === 0) out.push('stone', 'metal');
    return out;
  }

  /** A captured nation's learning lives on in those who took it: nothing to do. When a nation ends, forget it. */
  forgetCiv(civId: number): void {
    this.research.delete(civId);
  }
}
