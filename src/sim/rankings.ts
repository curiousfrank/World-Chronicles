// Rankings: how the nations measure up against each other.
//
// Each nation gets a raw measure in four categories, in units that mean something on their own:
//   Technology       research points sunk into what it knows (each tech at its age's cost), plus
//                    what it paid to enter its ages, plus progress on the current tech.
//   Military         fighting strength: every soldier in the field, and every one its towns could
//                    still call up and arm, weighed by class, metal and rank; plus warships, plus walls.
//   Wealth           what it owns, in coins: treasury, town purses, every good and all food in store at
//                    base prices, plus ten years of its yearly coin income.
//   Realm            people, towns and land: what all the rest grows from.
// Each raw measure becomes a 0 to 100 score against the world's leader in it (the leader scores 100).
// Wealth and Realm are scored on a square-root scale so one hoarding kingdom does not flatten the rest.
// Overall power is a weighted sum of the four scores (CONFIG.rankings.weights).

import { CONFIG } from '../config';
import type { Civ, Sim, Village } from './sim';
import { TECHS } from './tech';
import { GOODS } from './resources';

export type Category = 'tech' | 'military' | 'wealth' | 'realm';
export const CATEGORIES: Category[] = ['tech', 'military', 'wealth', 'realm'];
export const CATEGORY_NAMES: Record<Category, string> = { tech: 'Technology', military: 'Military', wealth: 'Wealth & resources', realm: 'Realm' };

export interface Standing {
  civ: Civ;
  /** Raw measures, in their own units. */
  raw: Record<Category, number>;
  /** 0 to 100 against the world's leader in each. */
  score: Record<Category, number>;
  power: number;
  /** 1 = first. */
  rank: Record<Category | 'power', number>;
  /** What went into each raw measure, for the hover text. */
  parts: Record<Category, Record<string, number>>;
}

const METAL_DMG = () => [0, CONFIG.tech.bronzeDamage, CONFIG.tech.ironDamage, CONFIG.tech.steelDamage];
const METAL_HP = () => [0, CONFIG.tech.bronzeHp, CONFIG.tech.ironHp, CONFIG.tech.steelHp];

/** A rough worth of one soldier in a fight: staying power times hitting power, more for archers and riders. */
export function soldierWorth(kind: string, weapon = 0, armour = 0, level = 0): number {
  const c = CONFIG.troops.classes[kind];
  if (!c) return 1;
  const hp = c.hp + METAL_HP()[armour] + level * CONFIG.troops.xp.hpPerLevel;
  const dmg = (c.damage[0] + c.damage[1]) / 2 + METAL_DMG()[weapon] + level * CONFIG.troops.xp.damagePerLevel;
  const reach = c.ranged ? 1.3 : 1;
  const speed = c.pace > 1.2 ? 1.15 : 1;
  // A bare spearman (8 hp, 2 damage) is worth 1.
  return (hp * dmg * reach * speed) / 16;
}

function techRaw(sim: Sim, civ: Civ): { total: number; parts: Record<string, number> } {
  const r = sim.tech.of(civ.id);
  let learned = 0;
  for (const id of r.known) learned += sim.tech.cost(id);
  const age = sim.tech.age(civ.id);
  // Entering an age is a great work: it counts as much as its own first tech.
  let ages = 0;
  for (let a = 1; a <= age; a++) ages += CONFIG.tech.costByAge[a];
  const current = r.current ? Math.min(r.progress, sim.tech.cost(r.current)) : 0;
  return { total: learned + ages + current, parts: { 'techs known': r.known.size, 'of': TECHS.length, 'points in techs': Math.round(learned), 'points in ages': ages, 'on current': Math.round(current) } };
}

function militaryRaw(sim: Sim, civ: Civ): { total: number; parts: Record<string, number> } {
  const war = sim.war;
  const W = CONFIG.rankings.military;
  let field = 0;
  let fielded = 0;
  for (const s of war.soldiers) {
    if (s.civId !== civ.id || s.hp <= 0 || s.kind === 'militia') continue;
    field += soldierWorth(s.kind, s.weapon ?? 0, s.armour ?? 0, s.level ?? 0);
    fielded++;
  }
  // What its towns could still call up: as many as the levy allows, armed with what is in store.
  const metal = war.metalAge(civ.id);
  const away = awayFrom(sim, civ.id);
  let levy = 0;
  let reserve = 0;
  for (const v of sim.villagesOf(civ.id)) {
    const t = townLevy(sim, v, metal, away);
    levy += t.men;
    reserve += t.worth;
  }
  let warships = 0;
  for (const sh of war.navy.ships) if (sh.civId === civ.id && sh.kind === 'warship') warships++;
  const navy = warships * W.warshipWorth;
  let walls = 0;
  const seen = new Set<number>();
  for (const v of sim.villagesOf(civ.id)) {
    const f = sim.forts.fortOf(v);
    if (f && !seen.has(f.id)) {
      seen.add(f.id);
      walls += (W.wallWorth[f.level] ?? 0) * (f.towers ? 1.3 : 1);
    }
    if (sim.forts.hasKeep(v)) walls += W.keepWorth;
  }
  // Coin buys swords: a war chest counts for the sellswords it could hire.
  const merc = Math.min(W.mercCap, Math.max(0, civ.treasury - CONFIG.war.mercenaries.keepTreasury) / CONFIG.war.mercenaries.hireCoins) * soldierWorth('sword', metal, metal, CONFIG.war.mercenaries.level) * W.mercShare;
  const total = field + reserve * W.reserveShare + navy + walls + merc;
  return { total, parts: { 'soldiers in the field': fielded, 'levy it could raise': levy, 'field strength': Math.round(field), 'reserve strength': Math.round(reserve * W.reserveShare), warships, 'navy strength': Math.round(navy), 'walls and keeps': Math.round(walls), 'sellswords it could hire': Math.round(merc) } };
}

/** Soldiers already out of each of a nation's towns, by town id. */
export function awayFrom(sim: Sim, civId: number): Map<number, number> {
  const away = new Map<number, number>();
  for (const s of sim.war.soldiers) if (s.civId === civId && !s.leader) away.set(s.homeId, (away.get(s.homeId) ?? 0) + 1);
  return away;
}

/** The men a town could still send to war, and what they would be worth armed with what it has in store. */
export function townLevy(sim: Sim, v: Village, metal = sim.war.metalAge(v.civId), away = awayFrom(sim, v.civId)): { men: number; worth: number; best: string } {
  const war = sim.war;
  if (v.population < CONFIG.war.minVillageToRaise) return { men: 0, worth: 0, best: 'none' };
  // (Those already marching count in the field, not here.)
  const men = Math.floor(v.population * CONFIG.war.soldierShare * sim.loyalty.compliance(v)) - (away.get(v.id) ?? 0);
  if (men <= 0) return { men: 0, worth: 0, best: 'none' };
  const kit = war.kit(v);
  const st = war.stashOf(v);
  const blades = st.weapon[1] + st.weapon[2] + st.weapon[3];
  // Best arms first: blades make swordsmen, then the class kits, then spears for the rest.
  const slots: [string, number][] = [
    ['knight', kit.knight],
    ['horse', kit.horse],
    ['crossbow', Math.min(kit.crossbow, blades)],
    ['sword', blades],
    ['pike', kit.pike],
    ['archer', kit.archer],
    ['spear', Infinity],
  ];
  let left = men;
  let worth = 0;
  let best = 'spear';
  for (const [k, n] of slots) {
    const take = Math.min(left, n);
    if (take <= 0) continue;
    if (best === 'spear' && worth === 0) best = k;
    worth += take * soldierWorth(k, k === 'spear' || k === 'archer' ? 0 : metal, k === 'spear' || k === 'archer' ? 0 : metal);
    left -= take;
    if (left <= 0) break;
  }
  return { men, worth, best };
}

/** What a nation's soldiers in the field are worth (militia left out). */
export function fieldWorth(sim: Sim, civId: number): { men: number; worth: number } {
  let worth = 0;
  let men = 0;
  for (const s of sim.war.soldiers) {
    if (s.civId !== civId || s.hp <= 0 || s.kind === 'militia') continue;
    worth += soldierWorth(s.kind, s.weapon ?? 0, s.armour ?? 0, s.level ?? 0);
    men++;
  }
  return { men, worth };
}

/** Sellswords a treasury could hire, in soldier worth. */
export function mercWorth(sim: Sim, civId: number, treasury: number): number {
  const metal = sim.war.metalAge(civId);
  const M = CONFIG.war.mercenaries;
  if (treasury < M.minTreasury) return 0;
  return Math.min(M.maxPerYear, Math.max(0, treasury - M.keepTreasury) / M.hireCoins) * soldierWorth('sword', metal, metal, M.level);
}

function wealthRaw(sim: Sim, civ: Civ): { total: number; parts: Record<string, number> } {
  const P = CONFIG.trade.basePrice;
  let purses = 0;
  let goods = 0;
  let food = 0;
  let people = 0;
  for (const v of sim.villagesOf(civ.id)) {
    purses += v.coins;
    food += v.food * (P.food ?? 1);
    for (const g of GOODS) goods += v.store[g] * (P[g] ?? 1);
    people += v.population;
  }
  // Yearly coin from crafts and trade, roughly: what its people make.
  const income = people * CONFIG.trade.coinsPerPersonPerYear * (CONFIG.trade.villageCraftShare + 1) / 2;
  const W = CONFIG.rankings.wealth;
  const total = civ.treasury + purses + goods + food + income * W.incomeYears;
  return { total, parts: { treasury: Math.round(civ.treasury), 'town purses': Math.round(purses), 'goods in store': Math.round(goods), 'food in store': Math.round(food), 'yearly income': Math.round(income) } };
}

function realmRaw(sim: Sim, civ: Civ): { total: number; parts: Record<string, number> } {
  const vs = sim.villagesOf(civ.id);
  let people = 0;
  let land = 0;
  for (const v of vs) {
    people += v.population;
    land += sim.claims.get(v.id)?.length ?? 0;
  }
  const W = CONFIG.rankings.realm;
  return { total: people + vs.length * W.perTown + land * W.perTile, parts: { people, towns: vs.length, 'land (tiles)': land } };
}

/** Every living nation's standing, best overall first. */
export function standings(sim: Sim): Standing[] {
  const civs = sim.livingCivs();
  const R = CONFIG.rankings;
  const rows = civs.map((civ) => {
    const t = techRaw(sim, civ);
    const m = militaryRaw(sim, civ);
    const w = wealthRaw(sim, civ);
    const r = realmRaw(sim, civ);
    return { civ, raw: { tech: t.total, military: m.total, wealth: w.total, realm: r.total }, parts: { tech: t.parts, military: m.parts, wealth: w.parts, realm: r.parts } } as Standing;
  });
  for (const cat of CATEGORIES) {
    const shape = (x: number) => (R.sqrtScale.includes(cat) ? Math.sqrt(Math.max(0, x)) : Math.max(0, x));
    const top = Math.max(1e-9, ...rows.map((s) => shape(s.raw[cat])));
    for (const s of rows) {
      s.score ??= {} as Record<Category, number>;
      s.score[cat] = Math.round((shape(s.raw[cat]) / top) * 1000) / 10;
    }
  }
  const wsum = CATEGORIES.reduce((n, c) => n + R.weights[c], 0);
  for (const s of rows) s.power = Math.round((CATEGORIES.reduce((n, c) => n + s.score[c] * R.weights[c], 0) / wsum) * 10) / 10;
  for (const key of [...CATEGORIES, 'power'] as const) {
    const sorted = [...rows].sort((a, b) => (key === 'power' ? b.power - a.power : b.raw[key] - a.raw[key]));
    sorted.forEach((s, i) => {
      s.rank ??= {} as Standing['rank'];
      s.rank[key] = i + 1;
    });
  }
  return rows.sort((a, b) => b.power - a.power);
}
