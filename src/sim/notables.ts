// Famous people: now and then a town brings forth someone remarkable — a master
// builder, a great scholar, a merchant prince, a healer, an artist, an explorer.
// They are rare, they make a real difference to the town (or the nation) they
// live in while they work, and when they die the Chronicle remembers them.

import { CONFIG } from '../config';
import { makeFamilyName, makeGivenName } from './names';
import type { Sim, Village } from './sim';

export type NotableKind = 'builder' | 'scholar' | 'merchant' | 'healer' | 'artist' | 'explorer';

export interface Notable {
  id: number;
  name: string;
  family: string;
  kind: NotableKind;
  villageId: number;
  civId: number;
  /** When they made their name, and when their working life ends. */
  fromTick: number;
  untilTick: number;
}

const TITLE: Record<NotableKind, string> = {
  builder: 'master builder',
  scholar: 'scholar',
  merchant: 'merchant',
  healer: 'healer',
  artist: 'artist',
  explorer: 'explorer',
};

const RISE: Record<NotableKind, string[]> = {
  builder: ['raised houses faster than anyone had seen', 'taught a whole generation of masons'],
  scholar: ['filled books with new learning', 'gathered students from every town'],
  merchant: ['made the market of {town} famous far and wide', 'sent caravans to every town that would buy'],
  healer: ['knew a cure for nearly every fever', 'nursed the sick through plague and famine'],
  artist: ['painted the walls of {town} with wonders', 'made songs that every child in {town} could sing'],
  explorer: ['went out into the wilds and came back with maps', 'found veins of ore in hills no one had searched'],
};

const REMEMBERED: Record<NotableKind, string> = {
  builder: 'the houses and halls they raised still stand',
  scholar: 'their books were copied for generations',
  merchant: 'the market they built up still thrives',
  healer: 'many owed them their lives',
  artist: 'their songs were sung long after',
  explorer: 'their maps were used for a hundred years',
};

export class NotableSystem {
  list: Notable[] = [];
  private families = new Set<string>();

  constructor(private sim: Sim) {}

  /** The famous people at work in a town now. */
  of(v: Village, kind?: NotableKind): Notable[] {
    return this.list.filter((n) => n.villageId === v.id && (!kind || n.kind === kind));
  }

  /** How many of a kind a nation has now. */
  inNation(civId: number, kind: NotableKind): number {
    return this.list.filter((n) => n.civId === civId && n.kind === kind).length;
  }

  /** How much faster a town builds (houses and works) with a master builder. */
  buildGain(v: Village): number {
    return 1 + CONFIG.notables.builderSpeed * Math.min(1, this.of(v, 'builder').length);
  }

  /** How much more a nation learns with great scholars. */
  studyGain(civId: number): number {
    return 1 + CONFIG.notables.scholarStudy * Math.min(2, this.inNation(civId, 'scholar'));
  }

  /** Share of plague deaths a healer's town still suffers. */
  plagueShare(v: Village): number {
    return this.of(v, 'healer').length > 0 ? CONFIG.notables.healerPlague : 1;
  }

  /** Mood an artist brings to their town. */
  mood(v: Village): number {
    return this.of(v, 'artist').length > 0 ? CONFIG.notables.artistMood : 0;
  }

  /** How much likelier prospectors are to find ore in an explorer's town. */
  prospectGain(v: Village): number {
    return this.of(v, 'explorer').length > 0 ? CONFIG.notables.explorerProspect : 1;
  }

  /** Once a year: the famous grow old and die, and someone new may rise. */
  yearly(): void {
    const sim = this.sim;
    const N = CONFIG.notables;
    // Their time ends: remembered in the Chronicle. A town that is gone takes them with it.
    for (const n of [...this.list]) {
      const v = sim.village(n.villageId);
      if (v && v.civId !== n.civId) n.civId = v.civId;
      if (v && sim.tick < n.untilTick) continue;
      this.list = this.list.filter((o) => o !== n);
      if (!v) continue;
      sim.emit({ kind: 'roadNews', tick: sim.tick, text: `${n.name} ${n.family}, the ${TITLE[n.kind]} of ${v.name}, died. ${cap(REMEMBERED[n.kind])}.` });
    }
    for (const civ of sim.livingCivs()) {
      const towns = sim.villagesOf(civ.id).filter((v) => v.population >= N.minTownPeople);
      if (towns.length === 0) continue;
      const people = towns.reduce((a, v) => a + v.population, 0);
      if (this.list.filter((n) => n.civId === civ.id).length >= N.maxPerNation) continue;
      if (!sim.rng.chance(Math.min(N.maxChance, (people / 1000) * N.chancePer1000People))) continue;
      // Bigger towns bring forth more of them.
      let r = sim.rng.next() * people;
      let v = towns[0];
      for (const t of towns) {
        r -= t.population;
        if (r <= 0) {
          v = t;
          break;
        }
      }
      const kind = this.pickKind(v);
      const sex = sim.rng.chance(0.5) ? 'f' : 'm';
      const n: Notable = {
        id: sim.nextNotableId(),
        name: makeGivenName(sim.rng, sex),
        family: makeFamilyName(sim.rng, this.families),
        kind,
        villageId: v.id,
        civId: civ.id,
        fromTick: sim.tick,
        untilTick: sim.tick + sim.rng.int(N.yearsActive[0], N.yearsActive[1]) * CONFIG.time.ticksPerYear,
      };
      this.list.push(n);
      const deed = sim.rng.pick(RISE[kind]).replace('{town}', v.name);
      sim.emit({ kind: 'roadNews', tick: sim.tick, text: `In ${v.name} lived ${n.name} ${n.family}, a ${TITLE[kind]} who ${deed}.` });
    }
  }

  /** What a town is likeliest to bring forth: what it does most, with a little chance for anything. */
  private pickKind(v: Village): NotableKind {
    const sim = this.sim;
    const w: [NotableKind, number][] = [
      ['builder', 1 + (v.buildProgress > 0 ? 1 : 0)],
      ['scholar', 1 + (sim.buildings.has(v, 'library') ? 2 : 0)],
      ['merchant', 1 + (sim.buildings.has(v, 'market') ? 2 : 0)],
      ['healer', 1 + (sim.plagueIn(v) ? 3 : 0) + (sim.buildings.has(v, 'apothecary') ? 1 : 0)],
      ['artist', 1 + (v.mood > 65 ? 1 : 0)],
      ['explorer', 1 + (sim.resources.depositsOf(v).length === 0 ? 1 : 0)],
    ];
    let r = sim.rng.next() * w.reduce((a, [, x]) => a + x, 0);
    for (const [k, x] of w) {
      r -= x;
      if (r <= 0) return k;
    }
    return 'builder';
  }

  /** Once a year: a merchant's town grows rich. */
  trade(v: Village): number {
    return this.of(v, 'merchant').length > 0 ? CONFIG.notables.merchantCoins + v.population * CONFIG.notables.merchantCoinsPerPerson : 0;
  }
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
