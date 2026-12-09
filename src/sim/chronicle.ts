// The Chronicle: turns simulation events into short history entries.
// Pure logic, no browser code. Uses its own random stream (for picking
// templates) so writing history never changes what happens in the world.

import { tech } from './tech';
import { CONFIG } from '../config';
import { Rng } from './rng';
import type { CharSnap, SimEvent, Trait } from './sim';

export interface ChronicleEntry {
  year: number;
  text: string;
  kind: string;
}

const EPITHET: Record<Trait, string> = {
  kind: 'the Kind',
  cruel: 'the Cruel',
  wise: 'the Wise',
  foolish: 'the Foolish',
  brave: 'the Brave',
};

const TERRAIN_PLACE: Record<string, string> = {
  grassland: 'the grasslands',
  forest: 'the edge of the forest',
  desert: 'the dry sands',
  mountains: 'the foot of the mountains',
  water: 'the shore',
};

/** "Orra the Wise" */
function titled(c: CharSnap): string {
  return `${c.name} ${EPITHET[c.trait]}`;
}

/** King or Queen: the only crowned ruler of a nation. */
function crown(c: CharSnap): string {
  return c.sex === 'f' ? 'Queen' : 'King';
}

function full(c: CharSnap): string {
  return `${c.name} ${c.family}`;
}

function their(c: CharSnap): string {
  return c.sex === 'f' ? 'Her' : 'His';
}

type Template<E> = (e: E) => string;

/** Kinds of event the Chronicle always keeps: the turns of history. */
const MAJOR = new Set([
  'bandDropped', 'bandJoined', 'bandDiedOut', 'villageFounded', 'colonyFounded', 'bordersMet', 'discovered',
  'chiefDied', 'famine', 'milestone', 'villageDiedOut', 'civEnded', 'godPower', 'capitalMoved',
  'warDeclared', 'battle', 'villageCaptured', 'villageBurned', 'villageRaided', 'townStarved', 'warEnded',
  'heroRises', 'heroFell', 'heroDied', 'heroTaken', 'royalFell',
  'uprising', 'villageRevolted', 'civilWar', 'fleetSailed', 'seaBattle',
]);
/** Road and outlaw news worth keeping: thrones, disasters, ages, conquests. */
const MAJOR_NEWS = /entered the .* Age|Not content with|slain|taken prisoner|carried off to be ransomed|put them to death|contended for the throne|no heir or hero|first of a new line|true realm|empty ruins of|turned pirate|burned the outlaws' camp|rains failed|were drowned|launched the first warship|the last (soul|\d+ people) of|gates were opened to the army|thrown in chains on suspicion|put to death for treason|refused .*'s call to arms|declared for .* and contended|recalled them from|warned in time and called|swore an alliance|broke (their|his|her) alliance|brokered a peace|came to the aid of|refused to honour/;

function isMajor(kind: string, text: string): boolean {
  if (MAJOR.has(kind)) return true;
  if (kind === 'techLearned') return / entered the /.test(text);
  if (kind === 'roadNews' || kind === 'banditNews') return MAJOR_NEWS.test(text);
  if (kind === 'roadNews' && /earth shook/.test(text)) return /died in the ruins/.test(text) || Number(/(\d+) houses/.exec(text)?.[1] ?? 0) >= 15;
  if (kind === 'townFire') return /to the ground/.test(text) && /(\d+) houses burned/.test(text) && Number(/(\d+) houses burned/.exec(text)![1]) >= 10;
  return false;
}

export class Chronicle {
  entries: ChronicleEntry[] = [];
  private rng: Rng;
  /** Hunger deaths this year, per village (for famine entries). */
  private famineDeaths = new Map<number, { name: string; deaths: number }>();
  private lastFamineYear = new Map<number, number>();
  private milestonesHit = new Map<number, Set<number>>();

  constructor(seed: number) {
    this.rng = new Rng((seed ^ 0x5bd1e995) >>> 0);
  }

  private add(year: number, kind: string, text: string): void {
    if (!isMajor(kind, text)) return;
    this.entries.push({ year, kind, text: `Year ${year}. ${text}` });
    if (this.entries.length > CONFIG.chronicle.maxEntries) this.entries.shift();
  }

  private pick<E>(templates: Template<E>[], e: E): string {
    return this.rng.pick(templates)(e);
  }

  /** Write down whatever is worth remembering from one tick's events. */
  record(events: SimEvent[], year: number, villages: { id: number; name: string; population: number }[]): void {
    for (const e of events) {
      switch (e.kind) {
        case 'bandDropped':
          this.add(year, e.kind, this.pick(BAND_DROPPED, e));
          break;
        case 'bandJoined':
          this.add(year, e.kind, this.pick(BAND_JOINED, e));
          break;
        case 'bandDiedOut':
          this.add(year, e.kind, `The band of ${full(e.chief)} wandered, found nowhere to settle, and was lost.`);
          break;
        case 'villageFounded':
          this.add(year, e.kind, this.pick(VILLAGE_FOUNDED, e));
          break;
        case 'chiefDied':
          this.add(year, e.kind, this.pick(e.newDynasty ? CHIEF_DIED_NEW_DYNASTY : CHIEF_DIED_HEIR, e));
          break;
        case 'famine': {
          const f = this.famineDeaths.get(e.villageId) ?? { name: e.villageName, deaths: 0 };
          f.deaths += e.deaths;
          this.famineDeaths.set(e.villageId, f);
          break;
        }
        case 'villageDiedOut':
          this.add(year, e.kind, this.pick(VILLAGE_DIED_OUT, e));
          break;
        case 'civEnded':
          // A one-village people ending is already told by the village dying out.
          break;
        case 'godPower':
          this.add(year, e.kind, e.text);
          break;
        case 'settlersLeft':
          this.add(year, e.kind, this.pick(SETTLERS_LEFT, e));
          break;
        case 'colonyFounded':
          this.add(year, e.kind, this.pick(COLONY_FOUNDED, e));
          break;
        case 'bordersMet':
          this.add(year, e.kind, this.pick(BORDERS_MET, e));
          break;
        case 'warDeclared':
          if (e.cause === 'rebellion') this.add(year, e.kind, `${full(e.attackerChief)} of ${e.attacker} sent warriors to bring ${e.target} back under the crown.`);
          else if (e.cause === 'civil war') this.add(year, e.kind, `${full(e.attackerChief)} marched on ${e.target} to take the throne of ${e.defender}.`);
          else this.add(year, e.kind, this.pick(WAR_DECLARED, e));
          break;
        case 'battle':
          this.add(year, e.kind, this.pick(BATTLE, e));
          break;
        case 'chiefRidesOut':
          this.add(year, e.kind, this.pick(CHIEF_RIDES_OUT, e));
          break;
        case 'armyBroke':
          this.add(year, e.kind, this.pick(ARMY_BROKE, e));
          break;
        case 'heroRises':
          this.add(year, e.kind, this.pick(HERO_RISES, e));
          break;
        case 'heroFell':
          this.add(year, e.kind, this.pick(HERO_FELL, e));
          break;
        case 'heroDied':
          this.add(year, e.kind, this.pick(HERO_DIED, e));
          break;
        case 'fortBuilt':
          this.add(year, e.kind, this.pick(FORT_BUILT[e.what], e));
          break;
        case 'siegeEngine':
          this.add(year, e.kind, e.engine === 'ram' ? `Outside ${e.villageName}, the army of ${e.attacker} built a battering ram.` : e.engine === 'catapult' ? `The army of ${e.attacker} set up a catapult before ${e.villageName} and began to hurl stones at its walls.` : `The army of ${e.attacker} raised a siege tower outside the walls of ${e.villageName}.`);
          break;
        case 'wallBreached':
          this.add(year, e.kind, this.pick(WALL_BREACHED, e));
          break;
        case 'villageBurned':
          this.add(year, e.kind, this.pick(VILLAGE_BURNED, e));
          break;
        case 'villageCaptured':
          this.add(year, e.kind, e.terms ? `${e.villageName}${e.wasCapital ? `, the seat of ${e.loser}` : ''}, ${e.terms}, opened its gates to ${e.winner} on terms. ${e.broken ? 'The terms were broken: the town was put to the sack.' : `The town was spared the sack, and its people bowed to ${titled(e.winnerChief)}.`}` : this.pick(e.wasCapital ? CAPITAL_CAPTURED : VILLAGE_CAPTURED, e));
          break;
        case 'warEnded':
          this.add(year, e.kind, warEndedText(e, this.rng));
          break;
        case 'depositFound':
          // Stone is common; only metals, and fresh veins, are worth a line.
          if (e.ore !== 'stone' || e.fresh) this.add(year, e.kind, this.pick(DEPOSIT_FOUND, e));
          break;
        case 'depositSpent':
          if (e.ore !== 'stone') this.add(year, e.kind, this.pick(DEPOSIT_SPENT, e));
          break;
        case 'buildingBuilt':
          this.add(year, e.kind, this.pick(BUILDING_BUILT, e));
          break;
        case 'herdTamed':
          this.add(year, e.kind, e.animal === 'pig' ? `The people of ${e.villageName} began keeping the ${HERD_WORD[e.animal]} of the woods nearby.` : `The people of ${e.villageName} fenced a pasture and tamed the ${HERD_WORD[e.animal]} of the ground nearby.`);
          break;
        case 'traderTurnedBack':
          this.add(year, e.kind, `The soldiers of ${e.besieger} ringed ${e.villageName} and turned back the carts bringing food and goods to its gates.`);
          break;
        case 'outpostFounded':
          this.add(year, e.kind, e.what === 'wood'
            ? `With no forest of their own, the people of ${e.villageName} sent scouts out. They found woods ${e.tiles} days' walk away, and a logging camp went up there.`
            : `Scouts from ${e.villageName} found ${e.what === 'stone' ? 'good stone' : e.what} ${e.tiles} days' walk away, and a mining camp went up there.`);
          break;
        case 'siegeCamp':
          this.add(year, e.kind, `The army of ${e.civName} dug in before ${e.villageName}, pitched its tents and drove stakes round its camp for a long siege.`);
          break;
        case 'villageCoerced':
          this.add(year, e.kind, `${e.soldiers} soldiers of ${e.civName} rode into ${e.villageName} and took its grain for the siege camp.`);
          break;
        case 'armySplit':
          this.add(year, e.kind, `While the main host of ${e.civName} marched on ${e.mainTarget}, ${e.royal ? (e.leader.sex === 'f' ? 'Princess' : 'Prince') + ' ' : ''}${full(e.leader)} led a second army of ${e.soldiers} against ${e.villageName}.`);
          break;
        case 'columnStruck':
          this.add(year, e.kind, `${e.leader ? `The army of ${full(e.leader)}` : `A column of ${e.civName}`} fell on ${e.villageName}, killed ${e.killed}, carried off its grain and set it burning.`);
          break;
        case 'royalFell':
          this.add(year, e.kind, e.governor
            ? `${full(e.who)}, lord of the town, fell leading the defence near ${e.placeName}.`
            : `${e.who.sex === 'f' ? 'Princess' : 'Prince'} ${full(e.who)} of ${e.civName} fell in battle near ${e.placeName}.`);
          break;
        case 'governorLeads':
          this.add(year, e.kind, `${full(e.governor)}, lord of ${e.villageName}, took up a sword and led its people against the raiders of ${e.civName}.`);
          break;
        case 'strongholdBuilt':
          this.add(year, e.kind, e.supply
            ? `${e.civName} raised ${e.fortName} out from ${e.from} on the road toward ${e.toward}, and stocked it with grain for the armies to come.`
            : `${e.civName} raised ${e.fortName}, a watch fort out from ${e.from}, looking toward ${e.toward}.`);
          break;
        case 'strongholdFell':
          this.add(year, e.kind, `Soldiers of ${e.enemy} stormed ${e.fortName}, a frontier fort of ${e.civName}${e.garrison ? `, cut down its ${e.garrison} defenders` : ''} and burned it.`);
          break;
        case 'strongholdSpotted':
          this.add(year, e.kind, `Lookouts on a fort of ${e.civName} saw ${e.soldiers} soldiers of ${e.enemy} on the march, and riders carried the warning home. The levy was called out.`);
          break;
        case 'riot':
          this.add(year, e.kind, `${e.agitated ? 'Stirred up by foreign agents, the' : 'The'} people of ${e.villageName} rioted against ${e.civName}: they broke open the granary${e.food ? `, carried off ${e.food} loads of grain` : ''} and set houses alight. ${e.killed === 1 ? 'One person was' : `${e.killed} people were`} killed.`);
          break;
        case 'uprising':
          if (e.won)
            this.add(year, e.kind, `${e.governor ? `${full(e.governor)}, lord of ${e.villageName}, led the town in revolt` : `${e.villageName} rose up against ${e.civName}`}${e.agitated ? ', egged on by foreign agents' : ''}. ${e.rebels} townsfolk with pitchforks and seized spears fought ${e.soldiers ? `the ${e.soldiers} soldiers in the town` : 'the town watch'} and won${e.soldiersDead ? `: ${e.soldiersDead} soldiers lay dead` : ''}. The town threw off the crown.`);
          else
            this.add(year, e.kind, `${e.villageName} rose up against ${e.civName}${e.agitated ? ', egged on by foreign agents' : ''}, but ${e.soldiers ? `the ${e.soldiers} soldiers in the town` : 'the town watch'} put the rising down. ${e.rebelsDead} townsfolk were killed${e.soldiersDead ? `, and ${e.soldiersDead} soldiers` : ''}. The town will not soon forget it.`);
          break;
        case 'agitatorCaught':
          this.add(year, e.kind, `After ${e.months} months stirring up the people of ${e.villageName}, an agent of ${e.spyCiv} was unmasked${e.police ? ' by the secret police' : ''} and hanged.`);
          break;
        case 'spyCaught':
          this.add(year, e.kind, e.hanged
            ? `A spy of ${e.spyCiv} was caught counting the soldiers of ${e.villageName}. ${e.hostChief} of ${e.hostCiv} had them hanged at the gate, and will not soon forget it.`
            : `A spy of ${e.spyCiv} was caught in ${e.villageName}, made to talk, and sent home in disgrace. ${e.hostCiv} will not soon forget it.`);
          break;
        case 'banditNews':
        case 'roadNews':
          this.add(year, e.kind, e.text);
          break;
        case 'ransomPaid':
          this.add(year, e.kind, e.who
            ? `${e.payer} paid ${e.coins} coins to ${e.holder} and ${full(e.who)} came home.`
            : `${e.payer} paid ${e.coins} coins to the outlaws of ${e.holder} for ${e.count === 1 ? 'a captive' : `${e.count} captives`}, who came home.`);
          break;
        case 'heroTaken':
          this.add(year, e.kind, `${full(e.who)} of ${e.civName} was wounded near ${e.placeName} and dragged off a prisoner by ${e.captor}, to be ransomed.`);
          break;
        case 'militiaRaised':
          this.add(year, e.kind, `With too few soldiers to hold it, ${e.count} townsfolk of ${e.villageName} took up pitchforks and axes to defend their homes.`);
          break;
        case 'townFire': {
          const how = e.cause === 'war' ? 'Soldiers set the roofs alight, and the fire' : e.cause === 'riot' ? 'Rioters set the roofs alight, and the fire' : e.cause === 'lightning' ? 'Lightning set a roof alight, and the fire' : 'A spark from a hearth caught the thatch, and the fire';
          this.add(year, e.kind, `${how} spread through ${e.villageName}: ${e.houses} houses burned${e.lost ? `, ${e.lost} of them to the ground` : ''}, before the people beat it out${e.months > 1 ? ` after ${e.months} months` : ''}.${e.firefightersDied ? ` ${e.firefightersDied === 1 ? 'One of those carrying water was' : `${e.firefightersDied} of those carrying water were`} killed fighting it.` : ''}`);
          break;
        }
        case 'fleetSailed':
          this.add(year, e.kind, `${e.civName} built ${e.transports === 1 ? 'a troop ship' : `${e.transports} troop ships`}${e.warships ? ` and ${e.warships === 1 ? 'a warship' : `${e.warships} warships`}` : ''} at ${e.port}, and the army went aboard to sail against ${e.target}.`);
          break;
        case 'warshipsOut':
          this.add(year, e.kind, `Seeing sails on the horizon, ${e.civName} put ${e.count === 1 ? 'a warship' : `${e.count} warships`} out from ${e.port} to meet them.`);
          break;
        case 'armyLanded':
          this.add(year, e.kind, `The ships of ${e.civName} ran up on the beach and ${e.soldiers} soldiers waded ashore to march on ${e.target}.`);
          break;
        case 'shipSunk':
          this.add(year, e.kind, e.kind2 === 'transport'
            ? `A troop ship of ${e.civName} was rammed and boarded, and went down${e.drowned ? ` with ${e.drowned} soldiers aboard` : ''}.`
            : `A warship of ${e.civName} was sunk in the fighting at sea.`);
          break;
        case 'seaBattle':
          this.add(year, e.kind, `The ships of ${e.attacker} and ${e.defender} met off ${e.placeName}, and fought at sea with arrows and boarding hooks.`);
          break;
        case 'foodRaid':
          this.add(year, e.kind, `Short of food on the road to ${e.target}, ${e.soldiers} soldiers of ${e.civName} turned aside and sacked ${e.villageName}, carrying off ${e.food} loads of grain${e.killed ? ` and leaving ${e.killed} dead` : ''}.`);
          break;
        case 'pillaged':
          this.add(year, e.kind, `Hungry soldiers of ${e.civName} stripped the farms and stores of ${e.villageName}.`);
          break;
        case 'armyHungry':
          this.add(year, e.kind, `The army of ${e.civName} had eaten its last rations. Starving, its soldiers weakened and began to slip away.`);
          break;
        case 'generalSeasoned':
          this.add(year, e.kind, `${full(e.general)} of ${e.civName} had led men through so many battles that soldiers fought harder with them near.`);
          break;
        case 'villageRaided':
          this.add(year, e.kind, `Raiders of ${e.raider} broke into ${e.villageName}, killed ${e.killed}, carried off ${e.loot} loads of goods and coin, set the roofs alight, and marched home.`);
          break;
        case 'discovered':
          this.add(year, e.kind, e.how === 'prisoners'
            ? `Soldiers of ${e.civB} taken in the fighting told ${e.civA} where their town of ${e.placeName} lay.`
            : `The ${e.how} of ${e.civA} came upon ${e.placeName}, a town of ${e.civB}. Until then neither people had known the other was there.`);
          break;
        case 'peopleLeft': {
          const where = e.abroad > e.toOwn && e.abroad >= e.wilds ? 'to live among another people' : e.wilds > e.toOwn ? 'into the wilds' : 'for other towns of their own people';
          this.add(year, e.kind, `Crammed into too few houses and unhappy, ${e.count} people left ${e.villageName} ${where}.`);
          break;
        }
        case 'consortDied':
          this.add(year, e.kind, `${e.consort.sex === 'f' ? 'Queen' : 'King'} ${e.consort.name} of ${e.civName} died at ${e.consort.age}, and ${e.chief.name} mourned alone.`);
          break;
        case 'outpostSpent':
          this.add(year, e.kind, `The woodcutters of ${e.villageName} had felled every tree round their camp, and came home.`);
          break;
        case 'outpostBurned':
          this.add(year, e.kind, `Soldiers of ${e.raider} came upon the ${e.what === 'wood' ? 'logging' : 'mining'} camp of ${e.villageName} and burned it.`);
          break;
        case 'sallyOut':
          this.add(year, e.kind, e.why === 'relief'
            ? `Seeing the relief army on the road, ${e.defenders} defenders of ${e.villageName} threw open the gates and sallied out to catch ${e.attackers} besiegers between them.`
            : e.why === 'strong'
              ? `${e.defenders} defenders of ${e.villageName} sallied out to break the siege and drive off ${e.attackers} besiegers.`
              : `Hungry and desperate, ${e.defenders} defenders of ${e.villageName} threw open the gates and sallied out against ${e.attackers} besiegers.`);
          break;
        case 'sallyBroken':
          this.add(year, e.kind, `The sally from ${e.villageName} was beaten back. The defenders fled behind the walls to wait for help.`);
          break;
        case 'townStarved':
          this.add(year, e.kind, `Starving and cut off, ${e.villageName} opened its gates to ${e.attacker}.`);
          break;
        case 'villagersFled':
          this.add(year, e.kind, e.walled
            ? `With soldiers near, the people of ${e.villageName} left their fields and sheltered behind the walls.`
            : `With soldiers near, the people of ${e.villageName} dropped their tools and fled to the woods. Fields and mines stood empty.`);
          break;
        case 'armyUnpaid':
          this.add(year, e.kind, `The treasury of ${e.civName} ran dry. Unpaid, its soldiers began to leave the army and go home.`);
          break;
        case 'villageRevolted':
          this.add(year, e.kind, e.wasGovernor
            ? `${e.villageName} would bear ${e.oldCiv} no longer. Its lord ${full(e.leader)} threw off the crown and ruled it as a people of its own.`
            : `${e.villageName} rose up against ${e.oldCiv}, and ${full(e.leader)} was chosen to lead it as a people of its own.`);
          break;
        case 'civilWar':
          this.add(year, e.kind, `${full(e.claimant)} would not bow to ${full(e.king)}. ${e.villages === 1 ? `${e.seat} took the claimant's side` : `${e.villages} villages took the claimant's side, with ${e.seat} at their head`}, and civil war tore ${e.oldCiv} apart.`);
          break;
        case 'governorFell':
          this.add(year, e.kind, `When ${e.villageName} fell, its lord ${full(e.governor)} was ${e.how}.`);
          break;
        case 'techLearned':
          this.add(year, e.kind, this.pick(TECH_LEARNED, e) + (e.newAge ? ` With it, ${e.civName} entered the ${e.newAge}.` : ''));
          break;
        case 'herdHuntedOut':
          this.add(year, e.kind, this.pick(HUNTED_OUT, e));
          break;
        case 'tradeBegan':
          this.add(year, e.kind, this.pick(TRADE_BEGAN, e));
          break;
        case 'caravanRobbed':
          this.add(year, e.kind, this.pick(e.tax ? TAX_ROBBED : TRADER_ROBBED, e));
          break;
        case 'capitalMoved':
          this.add(year, e.kind, `With ${e.oldName} gone, the people of ${e.civName} made ${e.newName} their capital, and ${e.chiefName} moved the court there.`);
          break;
        default:
          break;
      }
      if (e.kind === 'civEnded') {
        this.add(year, e.kind, this.pick(CIV_ENDED, e));
      }
    }

    // Population milestones.
    for (const v of villages) {
      const hit = this.milestonesHit.get(v.id) ?? new Set<number>();
      for (const m of CONFIG.chronicle.populationMilestones) {
        if (v.population >= m && !hit.has(m)) {
          hit.add(m);
          this.add(year, 'milestone', this.pick(MILESTONE, { name: v.name, count: m }));
        }
      }
      this.milestonesHit.set(v.id, hit);
    }
  }

  /** Once a year: famines that killed enough people get an entry. */
  endOfYear(year: number, villagePop: (id: number) => number | null): void {
    const c = CONFIG.chronicle;
    for (const [id, f] of this.famineDeaths) {
      const pop = villagePop(id) ?? 0;
      const share = f.deaths / Math.max(1, pop + f.deaths);
      const last = this.lastFamineYear.get(id) ?? -Infinity;
      if (f.deaths >= c.famineMinDeaths && share >= c.famineMinShare && year - last >= c.famineCooldownYears) {
        this.lastFamineYear.set(id, year);
        this.add(year, 'famine', this.pick(FAMINE, { name: f.name, deaths: f.deaths }));
      }
    }
    this.famineDeaths.clear();
  }

  asText(title: string): string {
    return `${title}\n\n` + this.entries.map((e) => e.text).join('\n');
  }
}

// ---------------------------------------------------------------- templates
// At least 3 per event type, so the history doesn't feel repetitive.

type Ev<K extends SimEvent['kind']> = Extract<SimEvent, { kind: K }>;

const BAND_DROPPED: Template<Ev<'bandDropped'>>[] = [
  (e) => `The gods set down a band of ${e.population} on ${TERRAIN_PLACE[e.terrain]}, led by ${titled(e.chief)} of the ${e.chief.family} family.`,
  (e) => `A band of ${e.population} wanderers appeared on ${TERRAIN_PLACE[e.terrain]}. Their leader was ${full(e.chief)}, called ${EPITHET[e.chief.trait]}.`,
  (e) => `${titled(e.chief)} led ${e.population} people out onto ${TERRAIN_PLACE[e.terrain]}, looking for a home.`,
];

const BAND_JOINED: Template<Ev<'bandJoined'>>[] = [
  (e) => `A band of ${e.population} wanderers came to ${e.villageName} and were taken in.`,
  (e) => `${e.population} newcomers joined the people of ${e.villageName}.`,
  (e) => `The people of ${e.villageName} welcomed ${e.population} strangers into their huts.`,
];

const VILLAGE_FOUNDED: Template<Ev<'villageFounded'>>[] = [
  (e) => `${e.chief.name}'s band settled on ${TERRAIN_PLACE[e.terrain]} and named their home ${e.villageName}. ${e.chief.name} became its first chief.`,
  (e) => `${e.villageName} was founded by ${e.population} settlers under ${titled(e.chief)}.`,
  (e) => `After a long walk, ${full(e.chief)} chose a place on ${TERRAIN_PLACE[e.terrain]}. The village of ${e.villageName} was born.`,
];

const CHIEF_DIED_HEIR: Template<Ev<'chiefDied'>>[] = [
  (e) => `${crown(e.chief)} ${titled(e.chief)} ${deathPhrase(e)}. ${their(e.chief)} ${e.relation} ${e.successor!.name} took the throne of ${e.civName}.`,
  (e) => `${full(e.chief)}, ${crown(e.chief).toLowerCase()} of ${e.civName}, ${deathPhrase(e)}. ${e.successor!.name} ${EPITHET[e.successor!.trait]}, ${their(e.chief).toLowerCase()} ${e.relation}, took ${their(e.chief).toLowerCase()} place.`,
  (e) => `${e.civName} mourned ${titled(e.chief)}, who ${deathPhrase(e)}. The ${e.chief.family} line went on with ${e.successor!.name}, aged ${e.successor!.age}.`,
];

const CHIEF_DIED_NEW_DYNASTY: Template<Ev<'chiefDied'>>[] = [
  (e) => `${crown(e.chief)} ${titled(e.chief)} ${deathPhrase(e)}, leaving no grown heir. The people of ${e.civName} chose ${full(e.successor!)}, and the ${e.successor!.family} dynasty began.`,
  (e) => `${full(e.chief)} ${deathPhrase(e)}, and the ${e.chief.family} line ended in ${e.civName}. ${titled(e.successor!)} of the ${e.successor!.family} family was raised up as chief.`,
  (e) => `${titled(e.chief)} ${deathPhrase(e)} with no heir old enough to rule. ${e.civName} turned to ${full(e.successor!)}, founder of a new dynasty.`,
];

function deathPhrase(e: Ev<'chiefDied'>): string {
  switch (e.cause) {
    case 'lightning':
      return `was struck down by lightning at ${e.chief.age}`;
    case 'old age':
      return `died at ${e.chief.age}`;
    case 'conquered':
      return `was killed by the conquerors at ${e.chief.age}`;
    default:
      if (e.cause.startsWith('when ')) return `was killed ${e.cause}, aged ${e.chief.age}`;
      if (e.cause.startsWith('in battle')) return `fell ${e.cause}, aged ${e.chief.age}`;
      return `died at ${e.chief.age} (${e.cause})`;
  }
}

const CHIEF_RIDES_OUT: Template<Ev<'chiefRidesOut'>>[] = [
  (e) => `${crown(e.chief)} ${titled(e.chief)} took up a spear and rode out at the head of the army of ${e.civName}.`,
  (e) => `${full(e.chief)} would not stay behind. The ${crown(e.chief).toLowerCase()} of ${e.civName} marched with the warriors.`,
  (e) => `The warriors of ${e.civName} cheered as ${crown(e.chief)} ${titled(e.chief)} came to lead them in person.`,
];

const ARMY_BROKE: Template<Ev<'armyBroke'>>[] = [
  (e) => (e.fled > 0 ? `With their ruler dead, the warriors of ${e.civName} lost heart. ${e.fled} of them threw down their spears and fled.` : `With their ruler dead, the warriors of ${e.civName} lost heart, but none fled.`),
  (e) => (e.fled > 0 ? `Word of the ruler's death ran through the army of ${e.civName}. ${e.fled} warriors broke and ran for home.` : `Word of the ruler's death ran through the army of ${e.civName}, and their spirits sank.`),
  (e) => `Grief and fear took the army of ${e.civName}${e.fled > 0 ? `, and ${e.fled} fled the field` : ''}.`,
];

const HERO_RISES: Template<Ev<'heroRises'>>[] = [
  (e) => `Near ${e.placeName}, ${full(e.hero)} felled ${e.kills} foes and was hailed a hero of ${e.civName}.`,
  (e) => `A common warrior, ${e.hero.name} ${e.hero.family}, struck down ${e.kills} enemies near ${e.placeName}. ${e.civName} would sing of ${e.hero.sex === 'f' ? 'her' : 'him'} as ${e.hero.name} ${EPITHET[e.hero.trait]}.`,
  (e) => `The battle near ${e.placeName} made a hero: ${titled(e.hero)} of ${e.civName}, who felled ${e.kills} foes.`,
];

const HERO_FELL: Template<Ev<'heroFell'>>[] = [
  (e) => `${titled(e.hero)}, hero of ${e.civName}, fell in battle near ${e.placeName} after felling ${e.kills} foes.`,
  (e) => `${e.civName} lost a hero: ${full(e.hero)} was cut down near ${e.placeName}.`,
  (e) => `Near ${e.placeName}, the hero ${titled(e.hero)} fought ${e.hero.sex === 'f' ? 'her' : 'his'} last fight.`,
];

const HERO_DIED: Template<Ev<'heroDied'>>[] = [
  (e) => `${titled(e.hero)}, the old hero of ${e.civName}, died at ${e.hero.age}, remembered for ${e.kills} foes felled.`,
  (e) => `${e.civName} mourned the hero ${full(e.hero)}, who died in peace at ${e.hero.age}.`,
  (e) => `The hero ${titled(e.hero)} of ${e.civName} died at ${e.hero.age}. The songs of ${e.hero.sex === 'f' ? 'her' : 'his'} battles lived on.`,
];

const MILESTONE: Template<{ name: string; count: number }>[] = [
  (e) => `${e.name} grew to ${e.count} people.`,
  (e) => `The huts of ${e.name} now sheltered ${e.count} souls.`,
  (e) => `${e.name} reached ${e.count} people, the talk of the land.`,
];

const FAMINE: Template<{ name: string; deaths: number }>[] = [
  (e) => `Famine struck ${e.name}. ${e.deaths} people starved.`,
  (e) => `The stores of ${e.name} ran empty, and ${e.deaths} died of hunger.`,
  (e) => `A hungry year in ${e.name}: ${e.deaths} were buried.`,
];

const VILLAGE_DIED_OUT: Template<Ev<'villageDiedOut'>>[] = [
  (e) => `${e.villageName} was abandoned. The last of its people ${e.cause === 'starved' ? 'starved' : 'were gone'}, and its huts fell silent.`,
  (e) => `No one lives in ${e.villageName} any more.`,
  (e) => `${e.villageName} died out${e.cause === 'starved' ? ' after its food ran out' : ''}.`,
];

const SETTLERS_LEFT: Template<Ev<'settlersLeft'>>[] = [
  (e) => `${e.population} settlers left crowded ${e.fromName} to look for new land.`,
  (e) => `${e.fromName} had grown too full. ${e.population} of its people set out with their tools.`,
  (e) => `A party of ${e.population} walked out of ${e.fromName}, sent by ${e.chiefName} to find fresh fields.`,
];

const COLONY_FOUNDED: Template<Ev<'colonyFounded'>>[] = [
  (e) => `Settlers from ${e.fromName} founded ${e.villageName}, a new village of ${e.civName}.`,
  (e) => `${e.villageName} was built by people of ${e.civName}, ${e.distance} days' walk from ${e.fromName}.`,
  (e) => `${e.civName} grew: its settlers raised the first huts of ${e.villageName}.`,
];

const BORDERS_MET: Template<Ev<'bordersMet'>>[] = [
  (e) => `The lands of ${e.civA} and ${e.civB} now touch.`,
  (e) => `Hunters of ${e.civA} met hunters of ${e.civB} at the edge of their lands.`,
  (e) => `${e.civA} and ${e.civB} became neighbours. Their borders met near ${e.placeName}.`,
];

const WAR_CAUSE: Record<string, (e: Ev<'warDeclared'>) => string> = {
  cruel: (e) => `${titled(e.attackerChief)}, hungry for more land, `,
  brave: (e) => `${titled(e.attackerChief)}, eager for glory, `,
  hungry: (e) => `With empty stores and no land to spare, ${full(e.attackerChief)} of ${e.attacker} `,
  rivalry: (e) => `Old quarrels at the border boiled over, and ${full(e.attackerChief)} of ${e.attacker} `,
  spied: (e) => `Told by spies that ${e.target} was weakly held, ${full(e.attackerChief)} of ${e.attacker} `,
  plunder: (e) => `Told by spies of the riches of ${e.target} and how few guarded them, ${full(e.attackerChief)} of ${e.attacker} `,
  outlaws: (e) => `Sick of the cutthroats of ${e.defender} on the roads, ${full(e.attackerChief)} of ${e.attacker} `,
  treachery: (e) => `Breaking faith with an old ally, ${full(e.attackerChief)} of ${e.attacker} `,
  alliance: (e) => `Bound by an alliance, ${full(e.attackerChief)} of ${e.attacker} `,
};

const WAR_DECLARED: Template<Ev<'warDeclared'>>[] = [
  (e) => `${(WAR_CAUSE[e.cause] ?? WAR_CAUSE.rivalry)(e)}${e.cause === 'cruel' || e.cause === 'brave' ? `led ${e.attacker}` : 'took'} to war against ${e.defender}. The spears were turned on ${e.target}.`,
  (e) => `War! ${e.attacker} marched on ${e.defender}${e.cause === 'hungry' ? ', driven by hunger' : e.cause === 'cruel' ? `, on the orders of ${titled(e.attackerChief)}` : ''}. ${full(e.defenderChief)} called the people of ${e.defender} to arms.`,
  (e) => `${titled(e.attackerChief)} of ${e.attacker} declared war on ${e.defender}${e.cause === 'hungry' ? ', for their land was not enough to feed them' : ''}, and sent warriors toward ${e.target}.`,
];

const BATTLE: Template<Ev<'battle'>>[] = [
  (e) => `The warriors of ${e.attacker} and ${e.defender} met in battle near ${e.placeName}.`,
  (e) => `Blood was spilled near ${e.placeName} as ${e.attacker} and ${e.defender} clashed.`,
  (e) => `Near ${e.placeName}, the first spears of the war between ${e.attacker} and ${e.defender} found their mark.`,
];

const ORE_WORD: Record<string, string> = { stone: 'good stone', iron: 'iron', gold: 'gold', silver: 'silver', copper: 'copper', coal: 'coal' };
const DEPOSIT_FOUND: Template<Ev<'depositFound'>>[] = [
  (e) => `Prospectors from ${e.villageName} found ${ORE_WORD[e.ore]} in the hills.`,
  (e) => `${e.fresh ? 'A fresh vein' : 'A seam'} of ${ORE_WORD[e.ore]} was found near ${e.villageName}.`,
];
const DEPOSIT_SPENT: Template<Ev<'depositSpent'>>[] = [
  (e) => `The ${e.ore} mine of ${e.villageName} ran dry.`,
  (e) => `The miners of ${e.villageName} dug out the last of their ${e.ore}.`,
];

const BUILDING_BUILT: Template<Ev<'buildingBuilt'>>[] = [
  (e) => `${e.villageName} built its first ${e.building}.`,
  (e) => `The builders of ${e.villageName} finished a ${e.building}.`,
];
const TECH_LEARNED: Template<Ev<'techLearned'>>[] = [
  (e) => `The people of ${e.civName} learned ${tech(e.tech).name}: ${tech(e.tech).gives}.`,
  (e) => `Under ${e.chiefName}, ${e.civName} mastered ${tech(e.tech).name}.`,
  (e) => `${e.civName} discovered ${tech(e.tech).name}, and soon had ${tech(e.tech).gives}.`,
];
const HERD_WORD: Record<string, string> = { pig: 'forest pigs', cattle: 'wild cattle', horse: 'wild horses', sheep: 'wild sheep' };
const HUNTED_OUT: Template<Ev<'herdHuntedOut'>>[] = [
  (e) => `The hunters of ${e.villageName} killed the last of the ${HERD_WORD[e.animal]} nearby, and none came back.`,
  (e) => `No more ${HERD_WORD[e.animal]} were seen near ${e.villageName}: they had been hunted out.`,
];
const WARE_WORD: Record<string, string> = { food: 'grain', wood: 'timber', stone: 'stone', iron: 'iron', gold: 'gold', silver: 'silver', copper: 'copper', coal: 'coal', wool: 'wool', leather: 'hides', horses: 'horses' };
const TRADE_BEGAN: Template<Ev<'tradeBegan'>>[] = [
  (e) => `Traders from ${e.fromName} began carrying ${WARE_WORD[e.ware]} to ${e.toName}.`,
  (e) => `${e.toName} bought ${WARE_WORD[e.ware]} from the traders of ${e.fromName}.`,
];
const TRADER_ROBBED: Template<Ev<'caravanRobbed'>>[] = [
  (e) => `Soldiers of ${e.robber} fell on a trader of ${e.victim} and took ${e.ware && e.amount > 0 ? `the ${WARE_WORD[e.ware]}` : `${e.coins} coins`}.`,
  (e) => `A trader of ${e.victim} was robbed on the road by the army of ${e.robber}.`,
];
const TAX_ROBBED: Template<Ev<'caravanRobbed'>>[] = [
  (e) => `The army of ${e.robber} seized ${e.coins} coins of ${e.victim}'s taxes on the road to the capital.`,
];

const FORT_BUILT: Record<Ev<'fortBuilt'>['what'], Template<Ev<'fortBuilt'>>[]> = {
  palisade: [
    (e) => `The people of ${e.villageName} drove a ring of sharpened logs into the earth around their homes.`,
    (e) => `${e.villageName} of ${e.civName} raised a wooden palisade.`,
  ],
  towers: [
    (e) => `Watch towers rose at the corners of ${e.villageName}'s walls.`,
    (e) => `${e.villageName} built towers to watch the roads.`,
  ],
  stoneWalls: [
    (e) => `${e.villageName} replaced its palisade with walls of stone.`,
    (e) => `Masons of ${e.civName} ringed ${e.villageName} with stone walls.`,
  ],
  keep: [
    (e) => `A great stone keep was raised in ${e.villageName}, seat of ${e.civName}.`,
    (e) => `${e.civName} crowned its capital, ${e.villageName}, with a castle keep.`,
  ],
};

const WALL_BREACHED: Template<Ev<'wallBreached'>>[] = [
  (e) => (e.gate ? `The warriors of ${e.attacker} battered down the gate of ${e.villageName}.` : `The warriors of ${e.attacker} broke through the walls of ${e.villageName}.`),
  (e) => `${e.villageName}'s ${e.stone ? 'stone' : 'wooden'} ${e.gate ? 'gate' : 'wall'} gave way before the army of ${e.attacker}.`,
];

const VILLAGE_BURNED: Template<Ev<'villageBurned'>>[] = [
  (e) => `The warriors of ${e.attacker} put the houses of ${e.villageName} to the torch.`,
  (e) => `Smoke rose over ${e.villageName} as the army of ${e.attacker} set its homes alight.`,
  (e) => `${e.villageName} burned. The soldiers of ${e.attacker} fired its roofs while ${e.defender} looked on.`,
];

const VILLAGE_CAPTURED: Template<Ev<'villageCaptured'>>[] = [
  (e) => `${e.villageName} fell to ${e.winner}. ${e.sacked ? `${e.sacked} of its people died in the sack, and the rest` : 'The soldiers set to sacking it house by house; the survivors'} bowed to ${titled(e.winnerChief)}.`,
  (e) => `The warriors of ${e.winner} broke into ${e.villageName} and took it from ${e.loser}.`,
  (e) => `${e.loser} lost ${e.villageName}. It now belongs to ${e.winner}.`,
];

const CAPITAL_CAPTURED: Template<Ev<'villageCaptured'>>[] = [
  (e) => `${e.villageName}, the seat of ${e.loser}, fell to ${e.winner}. ${e.sacked ? `${e.sacked} died as it was sacked.` : 'Its conquerors went through it house by house.'}`,
  (e) => `The capital of ${e.loser} was taken! ${titled(e.winnerChief)} of ${e.winner} entered ${e.villageName} in triumph.`,
  (e) => `${e.winner} stormed ${e.villageName}, heart of ${e.loser}, and put it to the torch.`,
];

function warEndedText(e: Ev<'warEnded'>, rng: Rng): string {
  const dead = e.deadAttackers + e.deadDefenders;
  const toll = dead > 0 ? ` ${dead} warriors had died: ${e.deadAttackers} of ${e.attacker} and ${e.deadDefenders} of ${e.defender}.` : '';
  const yrs = `${e.years} year${e.years > 1 ? 's' : ''}`;
  switch (e.result) {
    case 'conquest':
      return rng.pick([`The war between ${e.attacker} and ${e.defender} ended in victory for ${e.attacker} after ${yrs}.${toll}`, `${e.attacker} won its war against ${e.defender}.${toll}`]);
    case 'repelled':
      return rng.pick([`${e.defender} drove off the warriors of ${e.attacker}. The war was over after ${yrs}.${toll}`, `The attack of ${e.attacker} was broken, and ${e.defender} stood firm.${toll}`]);
    case 'raided':
      return `The raid of ${e.attacker} on ${e.defender} was over after ${yrs}: the raiders were home with their plunder.${toll}`;
    case 'attackerFell':
      return `The war ended when ${e.attacker} was no more.${toll}`;
    default:
      return rng.pick([`After ${yrs} of fighting, ${e.attacker} and ${e.defender} made peace, though neither had won.${toll}`, `Weary of war, ${e.attacker} and ${e.defender} laid down their spears.${toll}`]);
  }
}

const CIV_ENDED: Template<Ev<'civEnded'>>[] = [
  (e) => (e.cause === 'conquered' ? `${e.civName} was conquered and its people scattered among the victors.${e.chief ? ` ${full(e.chief)} was its last ruler.` : ''}` : `The people of ${e.civName} were no more.${e.chief ? ` ${full(e.chief)} was their last ruler.` : ''}`),
  (e) => `${e.civName} came to an end. Its last village was gone.`,
  (e) => `So ended ${e.civName}${e.chief ? `, last ruled by ${titled(e.chief)}` : ''}.`,
];
