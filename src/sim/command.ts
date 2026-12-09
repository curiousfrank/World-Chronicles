// Command: what kind of general a hero, royal or chief is in the field.
//
// Besides their nature (brave, wise, cruel...) everyone who leads soldiers has a command trait or two:
// a gift for horse or bow, a head for supply, iron discipline; or a failing, like recklessness or a
// big appetite. A trait works on the soldiers within the leader's reach (their aura). A general also
// rises in rank, from one star to five, by leading battles: with rank, their men fight better over a
// wider field, and from two stars they draw their host up in battle order (spears in front, bows
// behind, riders on the wings); from three, their swordsmen and spearmen can lock shields.

import type { TroopClass } from './war';

export type CommandTraitId =
  | 'horseLord' | 'bowMaster' | 'quartermaster' | 'ironDiscipline' | 'shieldMaster' | 'tactician' | 'siegeMaster' | 'drillmaster' | 'swiftMarcher' | 'unyielding'
  | 'reckless' | 'glutton' | 'craven' | 'drunkard' | 'plodder' | 'harsh';

export interface CommandEffects {
  /** Damage dealt, by troop class ('all' for everyone), as a share added. */
  damage?: Partial<Record<TroopClass | 'all', number>>;
  /** Hit chance added (melee and bows). */
  hit?: number;
  /** Bow and crossbow hit chance added. */
  rangedHit?: number;
  /** Speed, by troop class ('all'), as a share added. */
  pace?: Partial<Record<TroopClass | 'all', number>>;
  /** Food eaten, as a share added (negative eats less). */
  food?: number;
  /** Desertion when hungry or unpaid, and flight when the chief falls, as a share added. */
  desert?: number;
  /** Damage taken, as a share added. */
  taken?: number;
  /** Ranks earlier this leader draws the host up in battle order (and locks shields). */
  orderRanks?: number;
  /** Added to the flank and rear bonus of their men's blows. */
  flank?: number;
  /** Damage to walls and gates, as a share added; and the host goes in sooner. */
  walls?: number;
  /** Experience their men gain, as a share added. */
  xp?: number;
  /** Will not wait for the host to gather before a town. */
  noRally?: boolean;
  /** Their men never surrender, break or flee in fear, and a town they hold never asks for terms. */
  noSurrender?: boolean;
}

export interface CommandTrait {
  id: CommandTraitId;
  name: string;
  good: boolean;
  /** What it does, for the panel. */
  says: string;
  fx: CommandEffects;
}

export const COMMAND_TRAITS: CommandTrait[] = [
  { id: 'horseLord', name: 'Horse lord', good: true, says: 'horsemen and knights hit 25% harder and ride 15% faster', fx: { damage: { horse: 0.25, knight: 0.25 }, pace: { horse: 0.15, knight: 0.15 } } },
  { id: 'bowMaster', name: 'Master of the bow', good: true, says: 'archers and crossbowmen hit 10% more often and 15% harder', fx: { rangedHit: 0.1, damage: { archer: 0.15, crossbow: 0.15 } } },
  { id: 'quartermaster', name: 'Quartermaster', good: true, says: 'the army eats 25% less and deserts less when hungry', fx: { food: -0.25, desert: -0.3 } },
  { id: 'ironDiscipline', name: 'Iron discipline', good: true, says: 'soldiers rarely desert or flee (60% less)', fx: { desert: -0.6 } },
  { id: 'shieldMaster', name: 'Shield master', good: true, says: 'locks shields from the first star; shield walls take 15% less', fx: { orderRanks: 2, taken: -0.05 } },
  { id: 'tactician', name: 'Tactician', good: true, says: 'battle order from the first star; blows from the side and behind hit 20% harder', fx: { orderRanks: 1, flank: 0.2 } },
  { id: 'siegeMaster', name: 'Siege master', good: true, says: 'walls and gates take 50% more damage; the host goes in sooner', fx: { walls: 0.5 } },
  { id: 'drillmaster', name: 'Drillmaster', good: true, says: 'soldiers learn 50% faster and hit a little more often', fx: { xp: 0.5, hit: 0.03 } },
  { id: 'swiftMarcher', name: 'Swift marcher', good: true, says: 'the whole army moves 12% faster', fx: { pace: { all: 0.12 } } },
  { id: 'unyielding', name: 'Unyielding', good: true, says: 'their men never surrender or flee, and desert 80% less; a town they hold fights to the last', fx: { desert: -0.8, noSurrender: true } },
  { id: 'reckless', name: 'Reckless', good: false, says: 'hits 10% harder but takes 15% more, and goes in without waiting for the host', fx: { damage: { all: 0.1 }, taken: 0.15, noRally: true } },
  { id: 'glutton', name: 'Glutton', good: false, says: 'the army eats 20% more', fx: { food: 0.2 } },
  { id: 'craven', name: 'Craven', good: false, says: 'soldiers desert and flee 50% more easily', fx: { desert: 0.5 } },
  { id: 'drunkard', name: 'Drunkard', good: false, says: 'soldiers hit 5% less often', fx: { hit: -0.05 } },
  { id: 'plodder', name: 'Plodder', good: false, says: 'the whole army moves 10% slower', fx: { pace: { all: -0.1 } } },
  { id: 'harsh', name: 'Harsh', good: false, says: 'soldiers hit 5% harder but desert 30% more', fx: { damage: { all: 0.05 }, desert: 0.3 } },
];

const BY_ID = new Map(COMMAND_TRAITS.map((t) => [t.id, t]));
export function commandTrait(id: CommandTraitId): CommandTrait {
  return BY_ID.get(id)!;
}

/** Nature leans command: the brave to horse and recklessness, the wise to supply and tactics, and so on. */
export const LEAN: Record<string, Partial<Record<CommandTraitId, number>>> = {
  brave: { horseLord: 2, reckless: 2, swiftMarcher: 1.5, unyielding: 2 },
  wise: { quartermaster: 2, tactician: 2, siegeMaster: 1.5 },
  cruel: { harsh: 2.5, ironDiscipline: 1.5, siegeMaster: 1.5, unyielding: 1.5 },
  kind: { quartermaster: 1.5, drillmaster: 2, craven: 1.5 },
  foolish: { drunkard: 2, glutton: 2, plodder: 1.5, reckless: 1.5 },
};

/** All the effects of a leader's traits together. */
export function effectsOf(traits: CommandTraitId[] | undefined): CommandEffects {
  const out: CommandEffects = {};
  if (!traits) return out;
  for (const id of traits) {
    const fx = commandTrait(id).fx;
    for (const k of ['hit', 'rangedHit', 'food', 'desert', 'taken', 'orderRanks', 'flank', 'walls', 'xp'] as const) if (fx[k] !== undefined) out[k] = (out[k] ?? 0) + fx[k]!;
    if (fx.noRally) out.noRally = true;
    if (fx.noSurrender) out.noSurrender = true;
    for (const k of ['damage', 'pace'] as const) {
      if (!fx[k]) continue;
      out[k] ??= {};
      for (const [c, n] of Object.entries(fx[k]!)) out[k]![c as TroopClass] = (out[k]![c as TroopClass] ?? 0) + n!;
    }
  }
  return out;
}
