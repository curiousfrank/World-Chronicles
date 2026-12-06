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

const GIVEN_F = ['Orra', 'Tamsa', 'Ilka', 'Veya', 'Seren', 'Ashi', 'Brin', 'Dela', 'Enna', 'Fara', 'Gisla', 'Hesta', 'Isra', 'Kaya', 'Lune', 'Mira', 'Nessa', 'Oona', 'Perra', 'Runa', 'Sela', 'Tova', 'Ulla', 'Vessa', 'Wren', 'Yara', 'Zila'];
const GIVEN_M = ['Tamsin', 'Orrin', 'Kael', 'Bram', 'Dov', 'Esk', 'Fenn', 'Gorm', 'Halv', 'Ivo', 'Jarl', 'Kesh', 'Lorn', 'Mael', 'Nils', 'Oren', 'Pell', 'Rusk', 'Sten', 'Tor', 'Ulf', 'Varn', 'Wulf', 'Yorn', 'Zev', 'Ashkel', 'Corr'];
const FAMILY_START = ['Ash', 'Bel', 'Cor', 'Dun', 'Eld', 'Fal', 'Gor', 'Hal', 'Isk', 'Kor', 'Lan', 'Mor', 'Nar', 'Osk', 'Rav', 'Sar', 'Tor', 'Ulm', 'Var', 'Wyr'];
const FAMILY_END = ['ani', 'eth', 'ovar', 'ide', 'ung', 'arin', 'essa', 'oth', 'ari', 'en', 'usk', 'avi', 'orn', 'ell'];

export function makeGivenName(rng: Rng, sex: 'f' | 'm'): string {
  return rng.pick(sex === 'f' ? GIVEN_F : GIVEN_M);
}

export function makeFamilyName(rng: Rng, taken: Set<string>): string {
  for (let i = 0; i < 50; i++) {
    const name = rng.pick(FAMILY_START) + rng.pick(FAMILY_END);
    if (!taken.has(name)) return name;
  }
  return rng.pick(FAMILY_START) + rng.pick(FAMILY_END) + rng.pick(FAMILY_END);
}
