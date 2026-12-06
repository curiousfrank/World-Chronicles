// Health check: runs the simulation with no graphics and fails loudly on bugs.
// Run with: npm run simcheck
// Grows with each build step. Right now it checks world generation only.

import { generateWorld, tileCounts } from '../src/sim/world';
import { Tile, isWalkable } from '../src/sim/tiles';
import { Sim } from '../src/sim/sim';

const FIXED_SEED = 12345;
const failures: string[] = [];
const fail = (msg: string) => failures.push(msg);

// 1. Same seed gives the same world.
const a = generateWorld(FIXED_SEED);
const b = generateWorld(FIXED_SEED);
if (a.tiles.length !== b.tiles.length || a.tiles.some((t, i) => t !== b.tiles[i])) {
  fail('Same seed produced two different worlds.');
}

// 2. A different seed gives a different world.
const c = generateWorld(FIXED_SEED + 1);
if (a.tiles.every((t, i) => t === c.tiles[i])) fail('Different seeds produced identical worlds.');

// 3. The map edge is all water (island shape), every tile is a valid type,
//    and there is a sensible amount of land.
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
  for (const t of [Tile.Grassland, Tile.Forest, Tile.Desert, Tile.Mountains]) {
    if (counts[t] === 0) fail(`Seed ${seed}: no ${Tile[t]} tiles at all.`);
  }
}

// 4. Bands: drop 3 bands on land, let them walk and settle.
const sim = new Sim(FIXED_SEED);
const land: { x: number; y: number }[] = [];
for (let y = 0; y < sim.world.height; y++)
  for (let x = 0; x < sim.world.width; x++)
    if (isWalkable(sim.world.tiles[y * sim.world.width + x] as Tile)) land.push({ x, y });
// Three spots spread across the land list, so bands start far apart.
for (const i of [0.2, 0.5, 0.8]) {
  const p = land[Math.floor(land.length * i)];
  const problem = sim.dropBand(p.x, p.y);
  if (problem) fail(`Could not drop a band on land at (${p.x},${p.y}): ${problem}`);
}
if (sim.dropBand(0, 0) === null) fail('A band was allowed on water.');
const YEARS = 3;
for (let t = 0; t < YEARS * 12; t++) {
  sim.step();
  for (const b of sim.bands) {
    if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) fail(`Band ${b.id} position became ${b.x},${b.y}.`);
    if (b.ticksWalked > 12) fail(`Band ${b.id} walked more than 1 year without settling.`);
  }
}
if (sim.bands.length > 0) fail(`${sim.bands.length} band(s) never settled.`);
for (const v of sim.villages) {
  for (const [k, val] of Object.entries({ population: v.population, food: v.food, huts: v.huts, mood: v.mood })) {
    if (!Number.isFinite(val) || val < 0) fail(`Village ${v.name}: ${k} is ${val}.`);
  }
  if (!isWalkable(sim.world.tiles[v.y * sim.world.width + v.x] as Tile)) fail(`Village ${v.name} sits on water or mountains.`);
}
const totalPeople = sim.villages.reduce((n, v) => n + v.population, 0);
if (totalPeople !== 60) fail(`Expected 60 people after settling, found ${totalPeople}.`);
if (sim.villages.length < 1) fail('No village was founded.');

const counts = tileCounts(a);
console.log(`World seed ${FIXED_SEED}: ${a.width}x${a.height}`);
for (const t of [Tile.Water, Tile.Grassland, Tile.Forest, Tile.Desert, Tile.Mountains]) {
  console.log(`  ${Tile[t].padEnd(10)} ${counts[t]} tiles`);
}

console.log(`\nAfter ${YEARS} years: ${sim.villages.length} village(s)`);
for (const v of sim.villages) console.log(`  ${v.name.padEnd(14)} pop ${v.population} at (${v.x},${v.y})`);

if (failures.length > 0) {
  console.error(`\nSIMCHECK FAILED (${failures.length} problem${failures.length > 1 ? 's' : ''}):`);
  for (const f of failures.slice(0, 20)) console.error('  - ' + f);
  process.exit(1);
}
console.log('\nSIMCHECK PASSED');
