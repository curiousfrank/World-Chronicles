// Name generator for villages (and later, people). Uses the sim's Rng.

import type { Rng } from './rng';

const START = ['Or', 'Ta', 'Ka', 'Ve', 'Mo', 'Sel', 'Ash', 'Bra', 'Du', 'El', 'Fen', 'Gar', 'Hal', 'Ir', 'Ky', 'Lun', 'Mar', 'Nor', 'Os', 'Pel', 'Rhu', 'Sa', 'Thal', 'Ul', 'Var', 'Wen', 'Yr', 'Zor'];
const MIDDLE = ['', '', 'a', 'e', 'i', 'o', 'ra', 'li', 'ven', 'mo', 'ta', 'ri', 'du'];
const END = ['sk', 'n', 'th', 'ra', 'dor', 'mar', 'wen', 'ka', 'lis', 'tor', 'ford', 'heim', 'ash', 'by', 'ost', 'um', 'ar', 'el'];

export function makePlaceName(rng: Rng, taken: Set<string>): string {
  for (let i = 0; i < 50; i++) {
    const name = rng.pick(START) + rng.pick(MIDDLE) + rng.pick(END);
    if (!taken.has(name)) return name;
  }
  // Fallback: add a number so names never collide.
  return rng.pick(START) + rng.pick(END) + ' ' + (taken.size + 1);
}
