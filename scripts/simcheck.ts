// Health check: runs the simulation with no graphics and fails loudly on bugs.
// Run with: npm run simcheck
// Grows with each build step. Right now it checks world generation only.

import { generateWorld, tileCounts } from '../src/sim/world';
import { Tile } from '../src/sim/tiles';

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

const counts = tileCounts(a);
console.log(`World seed ${FIXED_SEED}: ${a.width}x${a.height}`);
for (const t of [Tile.Water, Tile.Grassland, Tile.Forest, Tile.Desert, Tile.Mountains]) {
  console.log(`  ${Tile[t].padEnd(10)} ${counts[t]} tiles`);
}

if (failures.length > 0) {
  console.error(`\nSIMCHECK FAILED (${failures.length} problem${failures.length > 1 ? 's' : ''}):`);
  for (const f of failures.slice(0, 20)) console.error('  - ' + f);
  process.exit(1);
}
console.log('\nSIMCHECK PASSED');
