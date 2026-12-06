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
  for (let t = 0; t < YEARS * CONFIG.time.ticksPerYear; t++) {
    sim.step();
    // God powers, at fixed times so runs stay comparable.
    if (t === 60 * 12 && sim.villages.length > 0) {
      const v = sim.villages[0];
      const before = sim.chronicle.entries.length;
      const food = v.food;
      sim.spawnFood(v.x + 0.5, v.y + 0.5);
      if (!(v.food > food)) fail('Spawn Food did not add food to the village under it.');
      const land = v.landFood;
      sim.drought(v.x + 0.5, v.y + 0.5);
      if (!(v.landFood < land)) fail('Drought did not lower the land food of the village under it.');
      const huts = v.huts;
      const chiefsBefore = sim.civ(v.civId)!.chiefCount;
      sim.lightning(v.x + 0.5, v.y + 0.5);
      if (!(v.huts < huts) && huts > 0) fail('Lightning did not burn any huts.');
      const godEntries = sim.chronicle.entries.slice(before).filter((e) => e.kind === 'godPower');
      if (godEntries.length !== 3) fail(`God powers wrote ${godEntries.length} Chronicle entries, expected 3.`);
      if (sim.civ(v.civId)!.chiefCount > chiefsBefore && !sim.chronicle.entries.slice(before).some((e) => /lightning/.test(e.text) && e.kind === 'chiefDied')) {
        fail('Lightning killed a chief but the Chronicle did not say so.');
      }
      sim.lightning(5, 5); // on water: must not crash
      sim.spawnFood(1, 1);
    }
    if (t === 64 * 12 && sim.villages.length > 0) {
      const v = sim.villages[0];
      if (sim.inDrought(v.x, v.y)) fail('A drought lasted longer than 3 years.');
    }
    for (const b of sim.bands) {
      checkNumber(`Band ${b.id} x`, b.x);
      checkNumber(`Band ${b.id} y`, b.y);
      checkNumber(`Band ${b.id} population`, b.population);
      if (b.ticksWalked > CONFIG.bands.maxWalkTicks) fail(`Band ${b.id} walked more than 1 year without settling.`);
    }
    for (const v of sim.villages) {
      for (const [k, val] of Object.entries({ population: v.population, food: v.food, huts: v.huts, mood: v.mood, landFood: v.landFood })) {
        checkNumber(`Seed ${seed}: village ${v.name} ${k}`, val);
      }
      if (!Number.isInteger(v.population)) fail(`Village ${v.name} has a fractional population (${v.population}).`);
      if (v.mood > 100) fail(`Village ${v.name} mood is above 100.`);
      if (!isWalkable(sim.world.tiles[v.y * sim.world.width + v.x] as Tile)) fail(`Village ${v.name} sits on water or mountains.`);
    }
    for (const civ of sim.livingCivs()) {
      const chief = sim.characters.get(civ.chiefId);
      if (!chief || !chief.alive) fail(`Seed ${seed}: living civilization ${civ.name} has no living chief.`);
      if (civ.heirIds.length > CONFIG.chiefs.maxHeirs) fail(`Civilization ${civ.name} has too many heirs.`);
      for (const id of civ.heirIds) if (!sim.characters.get(id)?.alive) fail(`Civilization ${civ.name} lists a dead heir.`);
      if (!sim.villages.some((v) => v.civId === civ.id)) fail(`Living civilization ${civ.name} has no villages.`);
      if (!sim.village(civ.capitalId)) fail(`Civilization ${civ.name}'s capital does not exist.`);
      if (chief) checkNumber(`Chief ${chief.name} age`, chief.age);
    }
    for (const v of sim.villages) if (!sim.civ(v.civId)?.alive) fail(`Village ${v.name} belongs to a dead civilization.`);
    for (const e of sim.events) if (e.kind === 'chiefDied') chiefDeaths.set(seed, (chiefDeaths.get(seed) ?? 0) + 1);
    // Once a year: count years a village has more people than its huts hold.
    if (sim.tick % CONFIG.time.ticksPerYear === 0) {
      for (const v of sim.villages) {
        const over = v.population > sim.housing(v) ? (overcrowdedYears.get(v.id) ?? 0) + 1 : 0;
        overcrowdedYears.set(v.id, over);
        if (over > 5) fail(`Seed ${seed}: village ${v.name} had more people than its huts hold for over 5 years.`);
      }
    }
  }
  if (sim.bands.length > 0) fail(`Seed ${seed}: ${sim.bands.length} band(s) never settled.`);
  for (const e of sim.chronicle.entries) {
    if (/undefined|NaN|null|\[object/.test(e.text)) fail(`Chronicle entry has a missing value: "${e.text}"`);
  }
  if (sim.chronicle.entries.length < 5) fail(`Seed ${seed}: only ${sim.chronicle.entries.length} Chronicle entries in ${YEARS} years.`);
  return sim;
}

const chiefDeaths = new Map<number, number>();
const sim = runWorld(FIXED_SEED);

// Same seed, same history.
const again = runWorld(FIXED_SEED);
const sig = (s: Sim) => JSON.stringify(s.villages.map((v) => [v.name, v.population, v.huts, Math.round(v.food * 1000)]));
if (sig(sim) !== sig(again)) fail('Same seed and same drops produced a different history.');

// A few more seeds, to catch bugs that only show up on some maps.
for (const seed of [1, 2, 3]) runWorld(seed);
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
console.log(`  (ran 5 worlds x ${YEARS} years in ${((Date.now() - started) / 1000).toFixed(1)}s)`);

console.log('\nFirst Chronicle entries:');
for (const e of sim.chronicle.entries.slice(0, 18)) console.log('  ' + e.text);

if (failures.length > 0) {
  console.error(`\nSIMCHECK FAILED (${failures.length} problem${failures.length > 1 ? 's' : ''}):`);
  for (const f of failures.slice(0, 25)) console.error('  - ' + f);
  process.exit(1);
}
console.log('\nSIMCHECK PASSED');
