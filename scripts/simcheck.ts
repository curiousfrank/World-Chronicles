// Health check: runs the simulation with no graphics and fails loudly on bugs.
// Run with: npm run simcheck

import { generateWorld, tileCounts } from '../src/sim/world';
import { Tile, isWalkable } from '../src/sim/tiles';
import { Sim } from '../src/sim/sim';
import { CONFIG } from '../src/config';

const FIXED_SEED = 12345;
const YEARS = 300;
const failures: string[] = [];
const fail = (msg: string) => {
  if (!failures.includes(msg)) failures.push(msg);
};
const started = Date.now();

// ---------------------------------------------------------------- world generation
{
  const a = generateWorld(FIXED_SEED);
  const b = generateWorld(FIXED_SEED);
  if (a.tiles.some((t, i) => t !== b.tiles[i])) fail('Same seed produced two different worlds.');
  const c = generateWorld(FIXED_SEED + 1);
  if (a.tiles.every((t, i) => t === c.tiles[i])) fail('Different seeds produced identical worlds.');

  for (const seed of [1, 2, 3, FIXED_SEED, 999_999]) {
    const w = generateWorld(seed);
    for (let i = 0; i < w.tiles.length; i++) {
      if (w.tiles[i] > Tile.Mountains) fail(`Seed ${seed}: invalid tile type at index ${i}.`);
    }
    for (let x = 0; x < w.width; x++) {
      for (const y of [0, w.height - 1]) {
        if (w.tiles[y * w.width + x] !== Tile.Water) fail(`Seed ${seed}: edge tile (${x},${y}) is not water.`);
      }
    }
    const counts = tileCounts(w);
    const landShare = 1 - counts[Tile.Water] / w.tiles.length;
    if (landShare < 0.2 || landShare > 0.8) fail(`Seed ${seed}: land share ${(landShare * 100).toFixed(0)}% is outside 20-80%.`);
  }
}

// ---------------------------------------------------------------- a full run
function landSpots(sim: Sim): { x: number; y: number }[] {
  const land: { x: number; y: number }[] = [];
  for (let y = 0; y < sim.world.height; y++)
    for (let x = 0; x < sim.world.width; x++)
      if (isWalkable(sim.world.tiles[y * sim.world.width + x] as Tile)) land.push({ x, y });
  return land;
}

function checkNumber(label: string, val: number): void {
  if (!Number.isFinite(val)) fail(`${label} is ${val} (not a real number).`);
  else if (val < 0) fail(`${label} went negative (${val}).`);
}

/** Every claimed tile has exactly one owner, and the claim lists agree with the map. */
function checkClaims(sim: Sim, seed: number): void {
  const w = sim.world.width;
  const counted = new Map<number, number>();
  for (const [vid, tiles] of sim.claims) {
    const v = sim.village(vid);
    if (!v) fail(`Seed ${seed}: claims kept for a village that no longer exists.`);
    for (const i of tiles) {
      if (counted.has(i)) fail(`Seed ${seed}: tile (${i % w},${Math.floor(i / w)}) is claimed by two villages.`);
      counted.set(i, vid);
      if (sim.owner[i] !== vid) fail(`Seed ${seed}: claim list and land map disagree at (${i % w},${Math.floor(i / w)}).`);
      if (v && (i % w - v.x) ** 2 + (Math.floor(i / w) - v.y) ** 2 > CONFIG.expansion.claimRadiusMax ** 2) fail(`Seed ${seed}: ${v.name} claimed land beyond the maximum radius.`);
      if (!isWalkable(sim.world.tiles[i] as Tile)) fail(`Seed ${seed}: water or mountains were claimed.`);
    }
  }
  for (let i = 0; i < sim.owner.length; i++) {
    if (sim.owner[i] !== 0 && counted.get(i) !== sim.owner[i]) fail(`Seed ${seed}: tile ${i} is owned on the map but not in any claim list.`);
  }
}

let noSecondVillage = 0;

function runWorld(seed: number): Sim {
  const sim = new Sim(seed);
  const land = landSpots(sim);
  for (const i of [0.2, 0.5, 0.8]) {
    const p = land[Math.floor(land.length * i)];
    const problem = sim.dropBand(p.x, p.y);
    if (problem) fail(`Seed ${seed}: could not drop a band on land at (${p.x},${p.y}): ${problem}`);
  }
  if (sim.dropBand(0, 0) === null) fail('A band was allowed on water.');

  const overcrowdedYears = new Map<number, number>();
  let godDrought: { i: number; until: number } | null = null;
  const at200 = { maxPop: 0, chiefDeaths: 0, entries: 0, secondVillage: false };
  for (let t = 0; t < YEARS * CONFIG.time.ticksPerYear; t++) {
    sim.step();
    // God powers, at fixed times so runs stay comparable.
    if (t === 60 * 12 && sim.villages.length > 0) {
      const v = sim.villages[0];
      const before = sim.chronicle.entries.length;
      const food = v.food;
      sim.spawnFood(v.x + 0.5, v.y + 0.5);
      if (!(v.food > food)) fail('Spawn Food did not add food to the village under it.');
      // A natural drought may already lie on the land: clear it so the god's drought shows.
      (sim as unknown as { droughtUntil: Int32Array | number[] }).droughtUntil.fill(0);
      sim.refreshLandFood();
      const land = v.landFood;
      sim.drought(v.x + 0.5, v.y + 0.5);
      if (!(v.landFood < land)) fail('Drought did not lower the land food of the village under it.');
      godDrought = { i: v.y * sim.world.width + v.x, until: (sim as unknown as { droughtUntil: Int32Array }).droughtUntil[v.y * sim.world.width + v.x] };
      const huts = v.huts;
      const chiefsBefore = sim.civ(v.civId)!.chiefCount;
      sim.lightning(v.x + 0.5, v.y + 0.5);
      if (huts > 0 && !(sim.fire.burning(v) > 0 || (sim.fire.damaged(v)?.size ?? 0) > 0)) fail('Lightning did not damage or set fire to any houses.');
      const godEntries = sim.chronicle.entries.slice(before).filter((e) => e.kind === 'godPower');
      if (godEntries.length !== 3) fail(`God powers wrote ${godEntries.length} Chronicle entries, expected 3.`);
      if (sim.civ(v.civId)!.chiefCount > chiefsBefore && !sim.chronicle.entries.slice(before).some((e) => /lightning/.test(e.text) && e.kind === 'chiefDied')) {
        fail('Lightning killed a chief but the Chronicle did not say so: ' + JSON.stringify(sim.chronicle.entries.slice(before)));
      }
      sim.lightning(5, 5); // on water: must not crash
      sim.spawnFood(1, 1);
    }
    // (A natural drought may have come since: only the god's one is checked.)
    if (t === 64 * 12 && godDrought && godDrought.until > 63 * 12 + 1) fail('A drought lasted longer than 3 years.');
    for (const b of sim.bands) {
      checkNumber(`Band ${b.id} x`, b.x);
      checkNumber(`Band ${b.id} y`, b.y);
      checkNumber(`Band ${b.id} population`, b.population);
      const limit = b.civId === null ? CONFIG.bands.maxWalkTicks : CONFIG.expansion.maxWalkTicks;
      if (b.ticksWalked > limit) fail(`Band ${b.id} walked longer than allowed without settling.`);
    }
    for (const v of sim.villages) {
      for (const [k, val] of Object.entries({ population: v.population, food: v.food, huts: v.huts, mood: v.mood, landFood: v.landFood, coins: v.coins, ...v.store })) {
        checkNumber(`Seed ${seed}: village ${v.name} ${k}`, val);
      }
      if (!Number.isInteger(v.population)) fail(`Village ${v.name} has a fractional population (${v.population}).`);
      if (v.mood > 100) fail(`Village ${v.name} mood is above 100.`);
      if (!isWalkable(sim.world.tiles[v.y * sim.world.width + v.x] as Tile)) fail(`Village ${v.name} sits on water or mountains.`);
    }
    for (const c of sim.trade.caravans) {
      checkNumber(`Seed ${seed}: caravan ${c.id} coins`, c.coins);
      checkNumber(`Seed ${seed}: caravan ${c.id} load`, c.amount);
      // Ships sail on water; nobody crosses mountains.
      const under = sim.world.tiles[Math.floor(c.y) * sim.world.width + Math.floor(c.x)] as Tile;
      if (under === Tile.Mountains) fail(`Seed ${seed}: a trader is walking on a mountain.`);
    }
    for (const d of sim.resources.deposits) checkNumber(`Seed ${seed}: deposit ${d.id} amount`, d.amount);
    for (const civ of sim.livingCivs()) {
      checkNumber(`Seed ${seed}: ${civ.name} treasury`, civ.treasury);
      const chief = sim.characters.get(civ.chiefId);
      if ((!chief || !chief.alive) && !sim.interregnum(civ)) fail(`Seed ${seed}: living civilization ${civ.name} has no living chief.`);
      if (civ.heirIds.length > CONFIG.chiefs.maxHeirs) fail(`Civilization ${civ.name} has too many heirs.`);
      for (const id of civ.heirIds) if (!sim.characters.get(id)?.alive) fail(`Civilization ${civ.name} lists a dead heir.`);
      if (!sim.villages.some((v) => v.civId === civ.id)) fail(`Living civilization ${civ.name} has no villages.`);
      if (!sim.village(civ.capitalId)) fail(`Civilization ${civ.name}'s capital does not exist.`);
      if (chief) checkNumber(`Chief ${chief.name} age`, chief.age);
    }
    for (const v of sim.villages) if (!sim.civ(v.civId)?.alive) fail(`Village ${v.name} belongs to a dead civilization.`);
    // Expansion limits and land claims.
    if (sim.villages.length > CONFIG.expansion.maxVillagesInWorld) fail(`More than ${CONFIG.expansion.maxVillagesInWorld} villages in the world.`);
    for (const civ of sim.livingCivs()) {
      // Settlers stop at the per-civilization limit (checked when they leave);
      // conquest can take a people past it.
      const cap = sim.village(civ.capitalId);
      if (cap && cap.civId !== civ.id) fail(`${civ.name}'s capital belongs to another civilization.`);
    }
    if (sim.tick % 12 === 0) checkClaims(sim, seed);
    // War: soldiers are real people and must stay sane.
    const ws = sim.war;
    if (ws.soldiers.length > CONFIG.war.maxSoldiersInWorld) fail(`More than ${CONFIG.war.maxSoldiersInWorld} soldiers alive.`);
    for (const so of ws.soldiers) {
      checkNumber(`Soldier ${so.id} x`, so.x);
      checkNumber(`Soldier ${so.id} y`, so.y);
      if (!Number.isFinite(so.hp)) fail(`Soldier ${so.id} hp is ${so.hp}.`);
      if (so.aboard === undefined && !isWalkable(sim.world.tiles[Math.floor(so.y) * sim.world.width + Math.floor(so.x)] as Tile)) fail(`Seed ${seed}: a soldier is standing in water or on a mountain.`);
      if (!sim.civ(so.civId)?.alive) fail(`Seed ${seed}: a soldier of a dead people is still walking about.`);
    }
    for (const civ of sim.livingCivs()) {
      // Several wars at once are allowed now, but never two between the same pair of peoples.
      const mine = ws.wars.filter((w) => !w.over && (w.attackerId === civ.id || w.defenderId === civ.id));
      const foes = mine.map((w) => (w.attackerId === civ.id ? w.defenderId : w.attackerId));
      if (new Set(foes).size !== foes.length) fail(`${civ.name} is in two wars with the same people at once.`);
    }
    for (const e of sim.events) {
      if (e.kind === 'warDeclared') warsSeen.set(seed, (warsSeen.get(seed) ?? 0) + 1);
      if (e.kind === 'villageCaptured') capturesSeen.set(seed, (capturesSeen.get(seed) ?? 0) + 1);
    }
    for (const e of sim.events) if (e.kind === 'chiefDied') chiefDeaths.set(seed, (chiefDeaths.get(seed) ?? 0) + 1);
    if (sim.tick <= 200 * 12) {
      for (const v of sim.villages) at200.maxPop = Math.max(at200.maxPop, v.population);
      for (const e of sim.events) if (e.kind === 'chiefDied') at200.chiefDeaths++;
      if (sim.civs.some((c) => c.villagesFounded > 1)) at200.secondVillage = true;
      if (sim.tick === 200 * 12) at200.entries = sim.chronicle.entries.filter((e) => e.kind !== 'godPower').length;
    }
    // Once a year: count years a village has more people than its huts hold.
    if (sim.tick % CONFIG.time.ticksPerYear === 0) {
      for (const v of sim.villages) {
        // Crowding is allowed now (it makes people unhappy and some leave), but not far past what births allow.
        const limit = sim.housing(v) * (1 + CONFIG.migration.crowdMax) + 10;
        // (A new village's people camp while they put up their first houses: see migration.settleYears.)
        const settling = sim.tick - v.foundedTick < CONFIG.migration.settleYears * CONFIG.time.ticksPerYear;
        const over = v.population > limit && !settling ? (overcrowdedYears.get(v.id) ?? 0) + 1 : 0;
        overcrowdedYears.set(v.id, over);
        if (over > 5) fail(`Seed ${seed}: village ${v.name} had far more people than its huts hold for over 5 years.`);
      }
    }
  }
  // The doc's "Done when" goals for a 200-year run with 3 bands.
  if (at200.maxPop < 150) fail(`Seed ${seed}: no village reached 150 people in 200 years (best ${at200.maxPop}).`);
  if (at200.chiefDeaths < 1) fail(`Seed ${seed}: no chief died and was succeeded in 200 years.`);
  if (at200.entries < 15) fail(`Seed ${seed}: only ${at200.entries} Chronicle entries in 200 years.`);
  // Settlers need coins, wood and food, so a people stuck in a treeless land may never send any: allow one such world.
  if (!at200.secondVillage) {
    noSecondVillage++;
    if (noSecondVillage > 1) fail(`Seed ${seed}: no civilization founded a second village in 200 years (${noSecondVillage} worlds so far).`);
  }
  doneGoals.set(seed, at200);
  for (const e of sim.chronicle.entries) {
    if (/undefined|NaN|null|\[object/.test(e.text)) fail(`Chronicle entry has a missing value: "${e.text}"`);
  }
  if (sim.chronicle.entries.length < 5) fail(`Seed ${seed}: only ${sim.chronicle.entries.length} Chronicle entries in ${YEARS} years.`);
  return sim;
}

const chiefDeaths = new Map<number, number>();
const warsSeen = new Map<number, number>();
const capturesSeen = new Map<number, number>();
const doneGoals = new Map<number, { maxPop: number; chiefDeaths: number; entries: number; secondVillage: boolean }>();
const sim = runWorld(FIXED_SEED);

// Same seed, same history.
const again = runWorld(FIXED_SEED);
const sig = (s: Sim) =>
  JSON.stringify([s.villages.map((v) => [v.name, v.civId, v.population, v.huts, Math.round(v.food * 1000)]), s.war.soldiers.map((so) => [so.id, Math.round(so.x * 100), so.hp])]);
if (sig(sim) !== sig(again)) fail('Same seed and same drops produced a different history.');

// A few more seeds, to catch bugs that only show up on some maps.
for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) runWorld(seed);
// Count only the first world's chief deaths for the summary (it ran twice).
const firstWorldChiefDeaths = (chiefDeaths.get(FIXED_SEED) ?? 0) / 2;

// ---------------------------------------------------------------- summary
console.log(`World seed ${FIXED_SEED}, 3 bands, ${YEARS} years:`);
console.log(`  ${sim.villages.length} village(s) alive`);
for (const v of sim.villages) {
  const chief = sim.chiefOf(v)!;
  console.log(`  ${v.name.padEnd(14)} chief ${(chief.name + ' ' + chief.family).padEnd(18)} age ${String(chief.age).padStart(2)}  pop ${String(v.population).padStart(4)}  huts ${String(v.huts).padStart(3)}  food ${v.food.toFixed(0).padStart(4)}  mood ${v.mood.toFixed(0)}`);
}
console.log(`  ${sim.civs.length} civilization(s) founded, ${sim.livingCivs().length} alive`);
console.log(`  ${sim.characters.size} named people, ${firstWorldChiefDeaths} chief deaths and successions`);
console.log(`  ${sim.chronicle.entries.length} Chronicle entries`);
for (const civ of sim.civs) {
  const vs = sim.villagesOf(civ.id);
  console.log(`  ${civ.name}: ${civ.alive ? 'alive' : 'ended'}, ${civ.villagesFounded} village(s) founded, ${vs.length} now, ${vs.reduce((n, v) => n + (sim.claims.get(v.id)?.length ?? 0), 0)} tiles`);
}
console.log('\n"Done when" goals after 200 years (3 bands, no god powers before year 60):');
for (const [seed, g] of doneGoals) {
  console.log(`  seed ${String(seed).padEnd(6)} biggest village ${String(g.maxPop).padStart(4)}, chief successions ${String(g.chiefDeaths).padStart(2)}, Chronicle entries ${String(g.entries).padStart(3)}, second village ${g.secondVillage ? 'yes' : 'NO'}`);
}
console.log('\nWars in 300 years (each seed; the first seed ran twice):');
console.log('  ' + [...warsSeen].map(([sd, n]) => `seed ${sd}: ${n} wars, ${capturesSeen.get(sd) ?? 0} villages captured`).join('\n  '));
if ([...warsSeen.values()].reduce((a, b) => a + b, 0) === 0) fail('No wars happened on any map in 300 years.');
console.log(`  (ran 10 worlds x ${YEARS} years in ${((Date.now() - started) / 1000).toFixed(1)}s)`);

console.log('\nFirst Chronicle entries:');
for (const e of sim.chronicle.entries.slice(0, 12)) console.log('  ' + e.text);
console.log('\nWar entries:');
for (const e of sim.chronicle.entries.filter((x) => ['warDeclared', 'battle', 'villageCaptured', 'warEnded', 'civEnded', 'capitalMoved'].includes(x.kind)).slice(0, 16)) console.log('  ' + e.text);

if (failures.length > 0) {
  console.error(`\nSIMCHECK FAILED (${failures.length} problem${failures.length > 1 ? 's' : ''}):`);
  for (const f of failures.slice(0, 25)) console.error('  - ' + f);
  process.exit(1);
}
console.log('\nSIMCHECK PASSED');
