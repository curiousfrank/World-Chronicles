// Every tuning number for the game lives here.
// Change a number here to change how the game behaves.

export const CONFIG = {
  world: {
    width: 256,
    height: 256,
    // Height noise: bigger scale = bigger, smoother landmasses.
    heightScale: 64,
    heightOctaves: 4,
    // How strongly the map edges are pushed down into ocean (island shape).
    edgeFalloff: 0.7,
    // Height thresholds (height runs roughly 0..1 after falloff).
    waterLevel: 0.33,
    mountainLevel: 0.78,
    // Moisture noise decides desert / grassland / forest on land.
    moistureScale: 50,
    moistureOctaves: 3,
    desertBelow: 0.36,
    forestAbove: 0.6,
  },

  // Food each land tile gives per year (used from step 4).
  tileFood: {
    water: 0,
    grassland: 5,
    forest: 3.5,
    desert: 1,
    mountains: 0,
  },

  // Deposits, gathering and village stores.
  resources: {
    // Deposits per 1000 land tiles when the world is made.
    perThousandLand: { stone: 6, iron: 5, silver: 1, gold: 0.6, copper: 2.5, coal: 1.5 },
    regionsPerThousandLand: { stone: 0, iron: 1, silver: 0.15, gold: 0.1, copper: 0.3, coal: 0.25 } as Record<string, number>, // rich regions where each metal lies
    regionTiles: 18, // how far a rich region reaches from its centre
    stoneOnOpenGround: 0.35, // share of stone deposits out on open ground instead of by the mountains
    ironOnOpenGround: 0.45, // share of iron found as bog iron and ironstone on open ground, anywhere, not just in the rich regions
    knownAtStart: 0.6, // share of deposits people know of from the start; prospectors find the rest
    depositSize: { stone: [120, 200], iron: [100, 180], silver: [30, 60], gold: [20, 40], copper: [60, 120], coal: [100, 160] } as Record<string, [number, number]>,
    gatherShare: 0.12, // share of a village's people who cut wood, quarry and mine
    woodWeight: 2, // woodcutters get this many shares of the gatherers, each worked deposit one share
    woodcuttersPerForest: 2, // at most this many woodcutters per forest tile
    workersPerDeposit: 6, // at most this many people dig one deposit, per level of its quarry or mine
    pitYieldPerLevel: 0.15, // each level of a quarry or mine above the first gets this much more out of every worker
    pitCostStep: 0.5, // each quarry (or mine) past a village's first costs this much more again than the one before
    // Upgrading a quarry or mine: what level 2 and level 3 cost, and the builder-months of work.
    pitUpgrade: { quarry: [{ wood: 30, stone: 25 }, { wood: 50, stone: 60, iron: 5 }], mine: [{ wood: 40, stone: 30 }, { wood: 60, stone: 60, iron: 10 }] } as Record<string, Partial<Record<string, number>>[]>,
    pitUpgradeWork: [30, 50],
    pitUpgradeLeft: 60, // only worth enlarging a pit with at least this much left in it
    woodcuttersByHand: 3, // with no camp, only this many cut wood, by hand near town...
    woodReachTiles: 6, // woodcutters walk this far past the town's land to unclaimed woods
    woodcuttersPerPerson: 0.02, // ...and this many more for each townsperson (camps add more again)
    woodcuttersPerCamp: 6, // each woodcutters' camp works this many, and this many more again per level above the first
    campCost: { wood: 15, stone: 5 } as Record<string, number>, // a second camp; each one after costs this much again (the first is free)
    maxCamps: 4,
    campWoodRadius: 3, // a camp works the woods this far round it; once they are all cut it is taken down...
    campDismantle: { wood: 5 } as Record<string, number>, // ...which costs this
    campSpacing: 3, // camps stand at least this many tiles apart
    // Tools wear out: iron a year for each worker, or copper (bronze tools) where there is no iron, at this much more.
    toolWearPerPerson: 0.006,
    bronzeToolWear: 1.5,
    metalToolsBonus: 0.25, // woodcutters, miners and farmers with metal tools get this much more done
    yieldPerWorker: { wood: 3, stone: 2, iron: 0.6, gold: 0.4, silver: 0.6, copper: 1.2, coal: 1.8 } as Record<string, number>, // per year
    storeBase: { wood: 100, stone: 100, iron: 40, gold: 25, silver: 25, copper: 40, coal: 60, steel: 20, wool: 30, leather: 20, horses: 6 } as Record<string, number>,
    storePerPerson: { wood: 1.5, stone: 1.5, iron: 0.5, gold: 0.25, silver: 0.25, copper: 0.5, coal: 0.6, steel: 0.2, wool: 0.3, leather: 0.15, horses: 0.03 } as Record<string, number>,
    prospectChancePer100People: 0.05, // yearly chance prospectors find something, per 100 people
    prospectMaxChance: 0.15,
    freshVeinShare: 0.3,
    enoughDeposits: 3, // prospectors stop looking for fresh veins while a village works this many // when nothing hidden is left nearby, chance they turn up a fresh vein instead
    spentPitYears: 30, // a worked-out pit stays on the map this long
  },

  // Animal grounds: a few fixed herds, each kind on its own land. No hunting; nothing is hunted out.
  animals: {
    grounds: { horse: 6, cattle: 8, sheep: 8, pig: 10 } as Record<string, number>, // grounds of each kind on a world of typical size
    typicalLand: 30000, // land tiles of a typical world (fewer grounds on a smaller one)
    groundSize: { horse: 30, cattle: 30, sheep: 30, pig: 40 } as Record<string, number>, // head on a wild ground, and in new pens
    groundApart: 12, // grounds lie at least this far apart, so no one town holds three
    headPerPastureLevel: 15, // each pasture level past the first makes room for this many more head
    maxOverGround: 2, // pens hold at most this times a ground's wild size
    growthPerYear: { horse: 0.1, cattle: 0.1, sheep: 0.1, pig: 0.25 } as Record<string, number>,
    foodPerAnimal: { horse: 0, cattle: 9, sheep: 3, pig: 4 } as Record<string, number>, // food from one beast butchered (a sacking army drives off the herds)
    minHerd: 4, // a herd never falls below this: enough to breed back
    wanderTilesPerMonth: 0.4,
    rangeTiles: 1.5, // herds graze this close to their ground
    groundWorth: 25, // settlers looking for land count a free ground of a kind their nation lacks as worth this much food
    techInterest: 40, // each ground held draws a nation this much toward its animal's techs
    porkSoldiersPerHead: 2, // with Salting, each pig kept salts rations for this many soldiers in the field...
    porkGoesFurther: 1.3, // ...and salt pork feeds a soldier this much longer than the same food eaten fresh in town
    porkNerve: 0.25, // soldiers on salt pork desert and flee this much less
    porkHit: 0.02, // and fight a little better (hit chance added)
    heavyPloughBonus: 0.2, // with the Heavy Plough, ox teams give this much more from the fields...
    ploughTownsPerGround: 4, // ...in this many towns of the nation nearest each cattle or horse ground it keeps
    parchmentStudy: 0.1, // with Parchment, scholars in towns with leather to spare study this much faster...
    parchmentLeather: 0.5, // ...using this much leather a year a town
    horseTakenChance: 0.5, // a rider struck down: the horse is caught by the side that felled him this often
    horsesForRiding: 5, // a nation with no horse ground can learn to ride with this many horses in store
    woolPerSheep: 1.2,
    leatherPerCow: 0.25,
    horsesPerHorse: 0.12, // foals broken in to ride or carry packs
    woolWornPerPerson: 0.02, // wool a year that one person turns into clothes
    clothedMood: 4, // mood when everyone has wool for clothes (less when some go without)
    drawnPerHerd: 5, // most animals drawn for one herd (drawing only)
  },

  // Governors of villages (the chief rules the capital in person).
  // Troop classes. Each is trained once: the village pays for the kit, and the soldier keeps it,
  // putting it away to work in peace and taking it up again in war. A village arms the best
  // troops it knows how to make and can pay for, so rich towns field better armies.
  // Arms take time to make: each piece is worked a month at a time in the town's workshops, from the wood,
  // metal and leather in its stores, until the town holds enough for its levy. Pieces a month at level 1:
  // each level above adds half as much again, and every town of the nation that has the workshop adds its own.
  arms: {
    homeSpears: 0.5, // spears the town's own carpenters make a month, with no workshop...
    homeSpearsPer100: 0.5, // ...and more for every hundred people
    smithySpears: 2,
    smithyPikes: 0.8,
    weaponsmithPikes: 1,
    fletcherBows: 2, // bows only come from a fletcher
    fletcherCrossbows: 1,
    smithyBlades: 0.6, // swords and metal blades: a smithy is slow at them...
    weaponsmithBlades: 2, // ...a weaponsmith makes them in earnest
    smithyArmour: 0.4,
    armourerArmour: 1.5,
    homeJerkins: 0.3, // leather jerkins sewn at home...
    tanneryJerkins: 2, // ...and at a tannery
    cost: { spear: 1, pike: 2, pikeMetal: 0.5, bow: 2, crossbow: 2, metal: 1, jerkin: 1 }, // wood, metal or leather in one piece
    // ...and coins for each piece made (wages, charcoal, tools), from the town's purse, then the treasury.
    coins: { spear: 0.5, pike: 1.5, bow: 1, crossbow: 2.5, blade: 3, armour: 4, jerkin: 0.5 } as Record<string, number>,
    stockShare: 1.2, // a town keeps arms for this many times its levy
    spareShare: 0.1, // and this many more blades, armour and bows, for spearmen and the like
    jerkinShare: 0.4,
    minPeople: 10,
  },

  troops: {
    /** Soldiers learn from battle and rise in rank, up to five ranks. */
    xp: {
      perKill: 3,
      perBattleMonth: 1, // each month a soldier strikes or is struck
      levels: [3, 8, 15, 25, 40], // experience needed for each rank
      hitPerLevel: 0.03, // each rank: this much likelier to land a blow
      damagePerLevel: 0.35, // a little more damage
      hpPerLevel: 1.5, // and a little tougher
      moralePerLevel: 0.4, // and steadier: deserting, fleeing and breaking is divided by (1 + this x rank)
      vetsKept: 40, // veterans a village remembers between wars
    },
    // tech: needed to train them; hp; damage per blow; pace: marching speed, times a spearman's;
    // ranged: shoots (range in tiles); kit: what one soldier's gear costs, once.
    classes: {
      spear: { name: 'spearmen', tech: null, hp: 9, damage: [1, 3], pace: 1, kit: { wood: 1 } },
      archer: { name: 'archers', tech: 'archery', hp: 6, damage: [1, 2], pace: 1, ranged: 3, kit: { wood: 2 } },
      sword: { name: 'swordsmen', tech: 'bronze', hp: 10, damage: [2, 3], pace: 1, kit: { wood: 1 } },
      pike: { name: 'pikemen', tech: 'bronze', hp: 9, damage: [1, 3], pace: 0.9, kit: { wood: 3 } },
      horse: { name: 'horsemen', tech: 'horseback', hp: 9, damage: [1, 3], pace: 1.7, kit: { horses: 1, leather: 1 } }, // a horse, and leather for saddle and bridle
      crossbow: { name: 'crossbowmen', tech: 'crossbows', hp: 7, damage: [2, 2], pace: 1, ranged: 3, kit: { wood: 2 } },
      knight: { name: 'knights', tech: 'chivalry', hp: 15, damage: [2, 4], pace: 1.5, kit: { horses: 1, leather: 2, coins: 8 } },
      // Townsfolk with pitchforks and cleavers: only a last resort when their own town is attacked.
      militia: { name: 'armed villagers', tech: null, hp: 5, damage: [0, 2], pace: 1, kit: {} },
    } as Record<string, { name: string; tech: string | null; hp: number; damage: [number, number]; pace: number; ranged?: number; kit: Record<string, number> }>,
    // Metal in each soldier's weapon and armour: bronze (copper), iron, or steel, the best the town can get.
    // Swordsmen, crossbowmen and knights can't take the field without a metal weapon (knights without armour);
    // the rest go with wood and leather if metal is short.
    weaponMetal: { spear: 0.5, archer: 0, sword: 1, pike: 0.5, horse: 0.5, crossbow: 1, knight: 1, militia: 0 } as Record<string, number>,
    armourMetal: { spear: 0.5, archer: 0, sword: 1, pike: 1, horse: 1, crossbow: 0.5, knight: 2, militia: 0 } as Record<string, number>,
    needsWeapon: ['sword', 'crossbow'] as string[], // (knights ride out in the best they can get, leather if no metal)
    needsArmour: [] as string[],
    spareMetal: 8, // a town arms its spearmen and pikemen in metal only with this many soldiers' worth to spare
    // How much of each class a village wants in its levy (it settles for spearmen when it can't do better).
    // How much of each class a nation wants in its levy, poor and rich (it settles for spearmen when it can't do
    // better, so the rest are spearmen). In between, by how rich it is (see richness).
    wantPoor: { knight: 0, horse: 0.04, crossbow: 0.02, archer: 0.15, sword: 0.06, pike: 0.06 } as Record<string, number>,
    wantRich: { knight: 0.18, horse: 0.18, crossbow: 0.17, archer: 0.12, sword: 0.22, pike: 0.08 } as Record<string, number>,
    richness: { coinsPerHead: 4, coinWeight: 0.6 }, // a nation with this many treasury coins a head (and steel) is as rich as it gets
    // Goods a town with a market can buy from traders when its own stores run short, in coins each.
    buyPrice: { iron: 5, copper: 4, steel: 11, horses: 19, leather: 4, wood: 1, wool: 3 } as Record<string, number>,
    militiaShare: 0.25, // share of a town's people who take up arms when it is attacked and its defenders are too few
    militiaWhenOutnumbered: 0.6, // ...when the defenders near the town are fewer than this to every attacker
    militiaBreakChance: 0.25, // an armed villager who is struck may lose heart and run
    // Counters: damage dealt by the first class to the second is multiplied by this.
    counters: {
      spear: { horse: 2, knight: 2 },
      sword: { spear: 1.5, archer: 1.5, crossbow: 1.5 },
      horse: { archer: 2, crossbow: 2, sword: 1.3 },
      knight: { spear: 1.3, sword: 1.6, archer: 2, crossbow: 1.3 },
      archer: { sword: 1.1 },
      crossbow: { knight: 2.2, horse: 1.6, sword: 1.3 },
      pike: { horse: 2.6, knight: 2.4, spear: 1.3, sword: 1.2 },
    } as Record<string, Record<string, number>>,
    leatherArmourHp: 2, // spearmen and archers given a leather jerkin (if the village has leather to spare)
    interceptTiles: 22, // defenders march out to meet an army this close to the town it is marching on...
    interceptRatio: 0.7, // ...if they are at least this many to every attacker
  },
  loyalty: {
    start: 65, // a new village's loyalty to its capital
    base: 62, // what loyalty drifts toward before anything else counts
    changePerYear: 0.15, // share of the gap to its target that loyalty closes each year
    perTaxShare: 120, // loyalty lost for each whole share of taxes above the usual rate (gained below it)
    perMoodPoint: 0.35, // a thriving village (mood above 50) is more loyal, a miserable one less
    perLevyShare: 250, // loyalty lost for each whole share of the village's people taken as soldiers (fades)
    levyMax: 35,
    levyFadePerYear: 0.25,
    governorByTrait: { kind: 6, cruel: -10, wise: 4, foolish: -4, brave: 1 } as Record<string, number>,
    chiefByTrait: { kind: 5, cruel: -6, wise: 4, foolish: -3, brave: 1 } as Record<string, number>,
    farFromTiles: 45, // villages further than this from the capital feel it less...
    perFarTile: 0.3, // ...losing this much loyalty per tile beyond
    farMax: 12,
    afterCapture: 10, // a conquered village starts out this loyal to its new masters
    assimilationYears: 40, // and feels foreign for this long, less each year
    foreignPenalty: 30,
    fullFrom: 45, // at or above this a village pays all its taxes and sends all its soldiers
    refuseBelow: 20, // below this it sends nothing
    revoltBelow: 22, // below this it is on the brink of revolt...
    revoltAfterYears: 3, // ...and after this many years there...
    revoltChancePerYear: 0.35, // ...may rise up each year
    revoltMinPeople: 60,
    // Heirs' renown, gained each year once grown.
    renownByTrait: { kind: 3, cruel: 0.5, wise: 3, foolish: 0.5, brave: 1.5 } as Record<string, number>,
    renownInWar: 0.5,
    renownBraveInWar: 4,
    claimRenownLead: 10, // a rival heir claims the throne with this much more renown than the new chief
    backClaimantBelow: 50, // villages less loyal than this to the crown back the claimant...
    backPerRenown: 0.3, // ...and more for a famous one
  },
  // Lords and heroes: governors and the towns' own heroes, their ambitions, and what they think of the crown.
  lords: {
    elderBelow: 40, // a village this small has an elder, not a governor
    ambitionSpread: 0.8,
    affinitySpread: 20, // a fixed liking or dislike between two people, up to this much either way
    firstMeeting: 0.7, // a first impression is this share of what they will come to think
    driftPerYear: 0.25,
    sameFamily: 20,
    kingBase: 30, // what a lord thinks of the king before anything else counts (0 is indifferent)
    kingByTrait: { kind: 12, cruel: -15, wise: 10, foolish: -10, brave: 4 } as Record<string, number>,
    perFavour: 1.5, // won by royal visits
    perLevyShare: 200, // resentment for each whole share of the town's people taken as soldiers lately
    levyMax: 30,
    perTaxShare: 150,
    ambitionChafe: 30, // an ambitious lord chafes at any master
    foreignChafe: 35, // a conquered town's lord is slow to love the conquerors
    purgeMemoryYears: 8,
    purgeFear: 5, // every arrest or recall of an innocent lord sours the others
    purgeDeserved: 3, // but justice on a real traitor is respected
    perHeirRenown: 0.4,
    heirCourts: 18, // an ambitious heir courts the lords
    heirByTrait: { kind: 8, cruel: -8, wise: 6, foolish: -6, brave: 4 } as Record<string, number>,
    townBase: 10,
    fullFrom: 50, // a lord who thinks this well of the crown (0-100) sends all that is asked...
    refuseBelow: 22, // ...and below this, nothing
    plotBelow: 30, // resentful below this...
    plotAmbition: 0.55, // ...and this ambitious, a governor plots
    betrayBelow: 24, // a plotting governor this resentful may open a besieged town's gates to the enemy
    betrayChancePerMonth: 0.06,
    turncoatStart: 30, // and starts out this well with the new master
    plotRiseLoyalty: 45, // a plotter raises a town only this disloyal...
    plotRiseChance: 0.06, // ...with this chance a year...
    atWarRise: 2, // ...more while the crown is busy with a war
    heroRiseHate: 30, // a hero who thinks this badly of the king may lead a rising
    heroRiseRenown: 35,
    // How a king judges their lords: noise is how far off their reading is, bias how trusting (+) or suspicious (-).
    suspect: {
      kind: { noise: 8, bias: 8, arrest: 0.1 },
      cruel: { noise: 12, bias: -10, arrest: 0.85 },
      wise: { noise: 4, bias: 0, arrest: 0.3 },
      foolish: { noise: 25, bias: -4, arrest: 0.5 },
      brave: { noise: 10, bias: 0, arrest: 0.6 },
    } as Record<string, { noise: number; bias: number; arrest: number }>,
    suspectBelow: 25, // a king acts on a lord they believe this resentful
    whisperBelow: 40, // whispers reach the king about a lord this sour...
    whisperChance: 0.25, // ...this often a year
    purgeGapYears: 5, // a king acts against at most one lord in this many years
    plotLeak: 0.35, // a real plot may reach the king's ears...
    plotLeakPerPolice: 0.1,
    plotLeakWeight: 15, // ...and darkens their reading this much
    escapeChance: 0.35, // a plotter may slip the arrest and raise the town
    escapeLoyalty: 40,
    escapeDisloyal: 0.25,
    popularLoss: 12, // a town's loyalty lost when its well-liked governor is taken away
    cruelExecutes: 0.5,
    heroMinPeople: 20,
    heroChancePerYear: 0.1,
    heroAge: [18, 30] as [number, number],
    heroStartRenown: 10,
    heroRenownPerYear: 1,
    promoteRenown: 30, // a hero this famous and ambitious may be made governor
    promoteAmbition: 0.4,
    promoteTie: 20,
    sideMargin: 8, // in a fight for the throne a lord backs the contender they like this much better
    claimSupport: 0.3, // an ambitious heir with lords behind this share of the kingdom's people claims the throne
    claimAmbition: 0.55,
    perRegard: 0.3, // town loyalty moves this much per point of its governor's regard for the crown above or below 50
    townArmsShare: 0.12, // a town under threat calls up this share of its people with its own arms...
    townArmsTiles: 10, // ...when enemies come this close...
    townArmsOutnumbered: 1, // ...and its defenders are fewer than this many per enemy
    townArmsRenown: 4, // a hero who sees the enemy off wins this much renown
    heroJoinsLevy: 3, // a town sending this many men to the king's army sends its hero to lead them
    heroJoinsTie: 15, // if the hero thinks this well of the king
  },
  // Diplomacy: opinions between nations, alliances, calls to arms, brokered peace and backstabs.
  diplomacy: {
    trustStart: 60,
    trustInherited: 0.5, // a new ruler keeps this share of the nation's name above or below the start
    driftPerYear: 0.3,
    byTrait: { kind: 12, cruel: -12, wise: 8, foolish: -2, brave: 2 } as Record<string, number>,
    byEpithet: { 'the Faithful': 12, 'the Peacemaker': 15, 'the Oathbreaker': -15, 'the Treacherous': -30 } as Record<string, number>,
    perTrust: 0.4, // opinion per point of the other's trust above or below the start
    wronged: 60, // a people attacked remembers it this bitterly...
    wrongedYears: 30, // ...fading over this long
    fought: 20, // any war between two peoples, either way
    foughtYears: 15,
    alliedBonus: 12,
    sharedEnemy: 25,
    fearRatio: 1.8, // a neighbour this much stronger is feared
    fear: 12,
    threatRatio: 1.4, // a third nation this much stronger than both draws them together
    commonThreat: 18,
    kin: 15, // rulers of one family
    peaceful: 10, // neighbours long at peace with each other come to think well of each other
    peacefulYears: 20,
    aggression: 10, // others' opinion of an attacker falls this much (scaled by how much they liked the victim)
    maxAllies: 2,
    allyAt: 15, // both must think at least this well of each other to swear an alliance
    allyMinTrust: 30,
    allyChance: 0.45,
    lapseBelow: 5,
    defendChance: 0.55,
    frontChance: 0.6, // an ally able to, declares war itself rather than only sending men // the base chance an ally answers a call to defend...
    joinAttackChance: 0.2, // ...or to join an attack
    perOpinion: 0.004,
    perTrustHonour: 0.006,
    honourByTrait: { kind: 0.1, cruel: -0.1, wise: 0.05, foolish: 0, brave: 0.15 } as Record<string, number>,
    dareRatio: 2, // an enemy this much stronger than the ally makes it think twice
    fearful: 0.2,
    friendOfFoe: 30, // an ally that likes the enemy this much is less willing
    honourTrust: 6,
    honourOpinion: 20,
    refuseTrust: 15,
    refuseOpinion: 45,
    aidShare: 0.06, // an ally sends this share of its people as soldiers...
    aidMax: 30, // ...up to this many
    aidGoldShare: 0.2, // or this share of its treasury, if its men cannot reach the war
    brokerAfterYears: 2,
    brokerRespect: 10, // both sides must think this well of a broker
    brokerByTrait: { kind: 0.25, cruel: 0.02, wise: 0.3, foolish: 0.08, brave: 0.08 } as Record<string, number>,
    brokerTrust: 8,
    brokerOpinion: 15,
    stabByTrait: { kind: 0, cruel: 0.12, wise: 0.02, foolish: 0.06, brave: 0.04 } as Record<string, number>,
    stabRatio: 1.8, // only on an ally this much weaker
    stabWornYears: 3,
    stabTrust: 40,
    stabOthers: 25,
    names: { faithful: 2, peacemaker: 2, oathbreaker: 2 },
  },
  governors: {
    startAge: [28, 50],
    chiefFamilyShare: 0.3, // chance a new governor is of the chief's own family
    // mood: added to the village's mood; food: added to its food factor; skim: share of taxes kept back.
    byTrait: {
      kind: { mood: 6, food: 0, skim: 0 },
      cruel: { mood: -6, food: 0.06, skim: 0.15 },
      wise: { mood: 2, food: 0.05, skim: 0 },
      foolish: { mood: -2, food: -0.06, skim: 0.05 },
      brave: { mood: 2, food: 0, skim: 0.02 },
    } as Record<string, { mood: number; food: number; skim: number }>,
  },

  // People moving between villages of one nation.
  migration: {
    moodGap: 5, // people leave a village whose mood is this much below a better one nearby
    sharePerYear: 0.05, // at most this share of its people move in a year
    maxTiles: 70, // to a village of their own people at most this far away
    crowdMax: 0.25, // children are still born into full houses, up to every house having its two children
    crowdMoodPerShare: 120, // mood lost per share of people without a proper roof (e.g. 20% over = -24)
    crowdMoodMax: 35,
    settleYears: 10, // people in a village younger than this wait for huts rather than leave
    leaveBelowMood: 50, // in a crowded town this unhappy, people pack up and go...
    leaveSharePerYear: 0.1, // ...up to this share a year, more the unhappier they are
    foreignTiles: 60, // if their own people have no room, they try a town of another people this close
  },

  // People leaving a town walk out on foot, carrying what they can, and an enemy army can catch them.
  leavers: {
    tilesPerMonth: 4,
    carryShare: 0.6, // they take this much of their share of the purse and the light goods
    foodEach: 0.5, // and food for the road, this much each at most
    wildsTiles: 18, // those with nowhere to go walk this far off into the wilds
    maxMonths: 18,
    catchTiles: 1.2, // enemy soldiers this close catch a party...
    killedShare: 0.75, // ...and cut down this share of it (the rest run home)
    chaseTiles: 5, // soldiers on the siege lines run after people fleeing this close by
    lineBand: 2, // people slipping out of a besieged town cross the siege lines this close to the ring...
    lineWatchTiles: 7, // ...where each soldier walking the lines watches this much of it...
    lineCatchMax: 0.85,
    foundMin: 8, // people out in the wilds, this many or more, set out as settlers to found a hamlet where they may
    starveShare: 0.08, // with no food left on the road, this share of a party dies each month // ...and are caught at most this often
    // A besieged town: each month, when the food runs out or the people despair, some try to slip away.
    desertHungry: 0.04, // share a month with no food left
    desertUnhappy: 0.02, // share a month at mood 0 (less the happier they are, none at leaveBelowMood)
  },

  // Everyday buildings.
  buildings: {
    minPeople: 25, // villages smaller than this build nothing but huts...
    hamletMarketFrom: 10, // ...except a market place, from this many people
    busyFrom: 50, // towns this big start their next building as soon as the last is done
    // The builders' yard: every town starts with one (size 1: one work at a time); each size adds one more.
    yardMaxLevel: 4,
    yardPeople: [0, 80, 200, 450], // people a town needs before it wants a yard of the next size (by its current size)
    yardUpgrade: [{ wood: 60, stone: 30 }, { wood: 120, stone: 60, iron: 8 }, { wood: 240, stone: 120, iron: 20 }] as Partial<Record<string, number>>[],
    crowdFirstAbove: 0.1, // a town this much over its housing puts houses before all other works
    yardLotFrom: 15, // the yard gets a lot of its own once the town is this big
    // People who work in each building, per size (they no longer farm or gather). Buildings not listed need nobody.
    staffShare: 0.25, // most of a town's people that can work in its buildings
    staff: {
      granary: 2, storehouse: 2, windmill: 2, market: 3, shipyard: 4, lodge: 3, pasture: 2,
      bakery: 3, fishery: 4, smokehouse: 2, orchard: 3, dairy: 3, brewery: 3,
      sawmill: 3, kiln: 3, charcoal: 2, smelter: 4, smithy: 3, forge: 4, armourer: 3, weaponsmith: 3, fletcher: 2,
      weaver: 3, tannery: 3, warehouse: 2, inn: 3, mint: 3,
      library: 3, chapel: 2, church: 4, bathhouse: 2, apothecary: 2, hospital: 5, garden: 2, festival: 2, fair: 3, arena: 4,
      barracks: 3, stable: 3, range: 2, yard: 2, armoury: 2, tourney: 3,
    } as Partial<Record<string, number>>,
    minPeopleFactor: 1,
    // Buildings that cover more than one tile: width x depth in tiles (odd numbers, centred on the spot).
    footprint: { arena: [7, 5], fair: [3, 3], yard: [5, 3] } as Partial<Record<string, [number, number]>>,
    edgeLots: 4, // workshops and yards that want room go up this many lots out past the last house
    crewPerJob: 8, // builders on each job: each place in the builders' yard has one crew, and a builder works one job at a time
    builderShareOnWorks: 0.8, // while a building goes up, this share of the builders work on it (as well as on huts)
    campBonus: 0.5, // woodcutters' camp: this much more wood
    windmillBonus: 0.15, // windmill: this much more food from the fields
    pastureCapacity: 25, // each pen holds at most this many tamed animals, of every kind together; more animals need more pens
    pastureMaxPens: 8, // a town can fence this many pens (the pasture's level)
    maxLevel: 3, // buildings can be enlarged twice (stores further: see storage)
    peopleForLevel: [0, 0, 250, 600], // a village needs this many people to enlarge a building to level 2, 3
    extraPerLevel: 0.25, // each level above the first gives half as much again of the building's bonus
    storehouseExtraPerLevel: 0.5, // a storehouse holds this much more of every good per level
    // Food a year from each penned animal (milk, cheese, the odd one slaughtered); horses are not eaten.
    tameFood: { cattle: 2.2, sheep: 0.9, horse: 0, pig: 2.5 } as Record<string, number>,
    // ...and the fodder each eats in a year, from the village's food: hay and grain over winter.
    fodder: { cattle: 1.1, sheep: 0.35, horse: 1.3, pig: 0.3 } as Record<string, number>,
    grazeShare: 0.35, // a pasture's grass covers this share of the fodder, more for a bigger pasture (each level adds half again)
    storedHorseFodder: 1.0, // food a year for each horse kept in the stables
    tameGrowthPerYear: 0.1, // herds breed this much a year when fed...
    hungryHerdLossPerYear: 0.2, // ...and when the village cannot feed them, this share is slaughtered or dies
  },

  // Technology.
  tech: {
    fleetInterest: 40, // more again once foreign warships are about
    coastSeaInterest: 60, // how much a coastal people leans toward sea technologies (100 = what its chief leans to)
    horseInterest: 70,
    policeInterestPerSpy: 8, // interest in Secret Police for each foreign spy caught at home (or each restless town)...
    policeInterestMax: 60, // ...up to this
    siegeInterest: 45, // a nation with walled neighbours leans to Catapults (twice this against stone walls) // how much a people that keeps horses leans toward husbandry, riding and chivalry
    smallLandTiles: 4000, // a nation on less land than this (coast to coast) turns to the sea
    pointsPerPerson: 0.045, // research points a person earns a year
    costByAge: [40, 160, 380, 800], // points to learn a technology of each age
    // Entering a new age is a great undertaking for a nation: it must know this many technologies of
    // the age it is in, and then pay for it out of its towns' stores and the treasury...
    ageTechsNeeded: [4, 4, 4],
    ageCost: [
      { wood: 120, stone: 80, copper: 20, coins: 100 }, // the Bronze Age
      { wood: 250, stone: 250, copper: 40, iron: 30, coins: 600 }, // the Iron Age
      { wood: 400, stone: 500, iron: 100, coal: 40, coins: 2000 }, // the Medieval Age
    ] as Record<string, number>[],
    ageMetalInCoins: 3, // ...metal it hasn't got it may buy in, at this many times its price in coin
    ageSaveShare: 0.5, // while saving for the next age, a nation's towns spend at most this share of what is set aside
    traitFactor: { wise: 1.35, foolish: 0.7, kind: 1, cruel: 1, brave: 1 } as Record<string, number>,
    wiseHeroBonus: 0.1,
    farmingBonus: 0.2, // Farming: this much more food from the land
    potteryStoredYears: 1, // Pottery: food keeps this many years longer
    fishersShare: 0.15, // Fishing: up to this share of a coastal town's workers go out in the boats...
    fishPerFisher: 4, // ...and the food each brings in a year (more than a farmer's share of a field)
    currencyBonus: 0.3, // Currency: this much more coin from crafts and trade
    bronzeDamage: 1, // Bronze Working: extra damage per blow
    bronzeHp: 1, // ...and armour
    ironDamage: 2, // Iron Working (replaces bronze)
    ironHp: 3,
    steelDamage: 3, // Steelmaking
    steelHp: 5,
  },

  // Money and trade.
  trade: {
    coinsPerPersonPerYear: 0.4, // crafts and small trades in town
    villageCraftShare: 0.5, // villages have fewer workshops than the capital: this share of its crafts
    mintSharePerYear: 0.3, // share of its gold and silver a village turns into coins each year
    mintValue: { gold: 6, silver: 2.5 } as Record<string, number>, // coins per unit minted
    taxRate: 0.12, // share of each village's purse sent to the capital each year
    taxByTrait: { kind: -0.05, cruel: 0.1, wise: 0, foolish: 0.04, brave: 0 } as Record<string, number>,
    taxMoodPerShare: 40,
    courtUpkeepShare: 0.1, // share of the treasury the chief's court spends each year (until armies and castles cost money) // mood lost for each whole share taxed above the usual rate
    // Price of one unit, before scarcity: a village pays up to maxPriceFactor times this when it has none, and down to minPriceFactor when full.
    basePrice: { food: 1, wood: 1, stone: 1.5, iron: 4, gold: 12, silver: 5, copper: 3, coal: 1.5, steel: 9, wool: 3, leather: 4, horses: 20 } as Record<string, number>,
    minPriceFactor: 0.4,
    maxPriceFactor: 1.8,
    tradeEveryMonths: 2, // each village looks for a deal this often
    sellAboveFill: 0.2, // a village sells a good when its store is at least this full
    fillGap: 0.15, // ...to a village whose store is emptier by at least this much
    keepShare: 0.15, // and always keeps this share of a full store for itself
    keepFoodYears: 0.6, // ...or this many years of food
    siegeKeepYears: 1, // a town that fears war keeps this much more back, against a siege
    minMarkup: 1.1, // only worth it if the buyer pays this much more
    costPerTile: 0.05, // coins of trouble per tile walked
    // Most one cart (with a horse) carries; a ship carries shipLoad times as much. One load never fills a town's needs.
    maxLoad: { food: 25, wood: 20, stone: 15, iron: 8, gold: 3, silver: 5, copper: 10, coal: 18, steel: 6, wool: 12, leather: 8, horses: 3 } as Record<string, number>,
    minLoad: { food: 5, wood: 5, stone: 4, iron: 2, gold: 1, silver: 1, copper: 2, coal: 4, steel: 1, wool: 3, leather: 2, horses: 1 } as Record<string, number>,
    shipLoad: 2,
    maxTradeTiles: 32, // traders walk at most this far (straight line)
    maxTradersPerVillage: 3,
    peoplePerTrader: 120, // one more trader on the road per this many people
    tilesPerMonth: 3, // how fast traders and tax collectors walk
    fleeSightTiles: 6, // traders who see enemy soldiers this close turn back
    innCoinsPerCart: 1.5, // a town earns this from every cart that stops at its inns on the way through
    tollShare: 0.05, // a foreign trader pays this share of its load's worth at each town it passes
    crossroadsTowns: 3, // carts from this many towns passing through in a year make a crossroads
    crossroadsMood: 3,
    roadWear: 12, // a tile walked over this often becomes a road
    roadFadePerYear: 0.15, // ...and grows back over if left unused
    roadKeepShare: 0.4, // ...once its wear falls below this share of what made it a road (so a road doesn't flicker in and out)
    robReachTiles: 1.2, // enemy soldiers this close rob a trader
    blockadeReachTiles: 3, // besiegers this close turn back any trader bound for the town they besiege
    horseSpeed: 1.3, // traders with a horse walk this much faster...
    footSpeed: 0.7, // ...and on foot, this much slower
    // Merchants: a town with a market buys food and goods it lacks for coin, at a markup over the base price.
    merchants: { everyMonths: 3, markup: 2, loads: 2, keepCoins: 5, crownKeeps: 50, foodBelowYears: 0.5, goodsFromPeople: 40, lowStock: 15, lowMetal: 5 },
    footLoadShare: 0.5, // a trader with no horse to ride and pack carries only this share of a full load
  },

  // Farms: food comes from fields, one tile each, on fertile grassland. Each gives a set yield, so a town
  // must make enough fields to feed its people (and more to grow), and its land runs out.
  farms: {
    startFarms: 3, // settlers clear this many fields when they found a village
    fieldYield: 12, // food a year from one field, before farming tech, windmills and the chief
    farmersPerField: 4, // a field gives food only while farmers work it: this many to a field (an unworked field lies fallow)
    forageShare: 0.25, // what people still forage, snare and gather from the wild land (share of its old worth)
    forageShareFirstAge: 0.4,
    foragerFirstAge: 1.25, // ...and each forager brings in this much more then (snares, nuts, roots: what the hunters used to) // ...more in the Stone Age, before the fields take over (there is no hunting)
    woodPerField: 4, // fences and a plough for each new field...
    workPerField: 8, // ...and worker-months to clear and plough it
    clearShare: 0.04, // share of people clearing new fields when more are needed
    noWoodSpeed: 0.5, // without wood, fields are cleared at this speed (and cost nothing)
    wantFoodShare: 1.6, // fields are made until they grow this share of what people and herds eat
    droughtShare: 0.4, // a field in drought gives this share
    maxFields: 90,
    reachTiles: 7, // fields lie at most this far past the houses
    trampleChance: 0.35, // each month of siege, besiegers trample or burn a field outside the walls
    // A field stays on its tile once made. If houses spread over it, it must be pulled up (this wood
    // and work, paid as the fences come down) and a new one made further out at full cost.
    razeWood: 2,
    growRoom: 2, // new fields and pens leave this many tiles past the furthest the houses have reached, for the town to grow into
    razeWork: 4,
    // Moving the livestock pen: its fences are torn down and put up again further out.
    penMoveWood: 15,
  },

  // What the newer buildings do (see buildings.ts for what they cost and need).
  works: {
    bakery: 0.12, // more food from the fields: grain baked into bread wastes less
    fishery: 0.35, // more fish
    smokehouse: 0.4, // years more food can be kept
    orchard: 10, // food a year
    dairy: 0.5, // more food from penned cattle and sheep
    breweryMood: 3,
    breweryGrain: 0.03, // share of what people eat that goes into the vats
    sawmillWood: 0.2, // more timber from the woodcutters, sawn into planks...
    sawmillHut: 0.3, // ...and less wood for each house
    kilnStone: 0.04, // bricks a year for each person, counted as stone...
    kilnFuelWood: 0.5, // ...each burning this much wood, or a quarter as much coal
    charcoalWood: 6, // wood a year burned for charcoal
    smelterIron: 0.4, // more iron and copper from the mines (more again burning coal)
    smelterCoal: 5, // coal a smelter burns in a year, when the town has it
    coalHeat: 0.25, // coal burns hotter: this much more again from the smelter
    smithyGather: 0.1, // better tools: more from woodcutters, quarries and mines
    forgeSteel: 0.03, // steel a forge makes in a year for each of the town's people...
    forgeSteelMax: 12, // ...up to this much, from as much iron and coal
    forgeCharcoalWood: 3, // with no coal, the charcoal burners' wood that does instead, for each steel
    smithyKit: 0.2, // less iron and coin for each soldier's kit
    armouryKit: 0.2,
    armourerHp: 2, // soldiers raised here
    weaponsmithDamage: 1,
    fletcherHit: 0.05, // archers raised here
    rangeHit: 0.05,
    yardHit: 0.03, // everyone raised here
    yardXp: 20,
    yardDrillXp: 4, // each year, veterans at home and soldiers on guard drill in the training ground and gain this much...
    yardDrillMaxXp: 15, // ...up to here (rank 3): the higher ranks are only won in battle
    barracksHp: 1,
    barracksXp: 15,
    stableHp: 2, // riders raised here
    stableBreed: 0.5, // more foals from penned horses
    tourneyXp: 40, // knights raised here
    tourneyMood: 2,
    weaverWool: 0.4, // less wool worn out per person
    weaverCoins: 0.06, // coins a year per person from cloth sold
    tanneryLeather: 0.02, // leather a year per person
    warehouseCap: 0.3, // more room for every good
    innCoins: 0.6, // coins a year for each paved tile on the town's land...
    innMax: 25, // ...up to this
    mintValue: 0.5, // more coin from each unit of gold and silver
    chapelMood: 3,
    churchMood: 4,
    gardenMood: 2,
    fountainMood: 2,
    statueMood: 3,
    festivalMood: 3,
    festivalFood: 0.02, // share of what people eat spent on feasts
    fairMood: 3,
    arenaMood: 4, // jousts and horse races in the arena
    fairBirths: 0.2, // a fairground: this many more children born (at full staff)
    fairFood: 0.01, // share of what people eat spent at the fair
    bathhouseMood: 1,
    // Plague: a big crowded town may catch it, and traders carry it from town to town.
    plagueFrom: 150, // towns smaller than this rarely catch it
    plagueChancePerYear: 0.008, // ...each year, for a town of plagueFrom people (more for bigger ones)
    plagueSpreadChance: 0.25, // a trader arriving from a sick town brings it in
    plagueMonths: 8,
    plagueDeathsPerMonth: 0.02, // share of the people who die each month while it lasts
    plagueMood: 15,
    wellPlague: 0.3, // less chance of catching it (clean water)
    bathhousePlague: 0.4,
    fountainPlague: 0.15,
    apothecaryDeaths: 0.3, // fewer deaths
    hospitalDeaths: 0.5,
    hospitalFamine: 0.3, // fewer famine deaths
    wellFire: 0.5, // fires put out faster
  },

  // Scholars: a nation that needs to catch up (or can spare the hands) sets people to study in its libraries.
  scholars: {
    perLibrary: 10, // scholars one library holds (more for a bigger one)
    maxShare: 0.05, // never more than this share of a town's people
    pointsEach: 0.8, // research points a scholar earns in a year (an ordinary person: tech.pointsPerPerson)
    wage: 2, // coins a year each, from the town purse
    calm: 0.5, // how keen a nation at peace and fed is on study (0 to 1)
    behind: 0.5, // ...and how much keener when a neighbour is an age ahead
  },

  // The royal keep: the capital's seat, where the royal family lives. A timber keep first, rebuilt in stone later.
  keep: {
    woodHuts: 60, // a capital this big raises a timber keep...
    wood: 160, // ...for this much wood
    woodWork: 80, // ...and this many worker-months
    stoneHuts: 140, // a capital this big rebuilds it in stone (needs Castles)
    stone: 200,
    iron: 20,
    stoneWork: 180,
    builderShare: 0.02, // share of the capital's people at work on it
    mood: [0, 3, 6], // mood in the capital with no keep, a timber keep, a stone keep
    hold: [1, 1.25, 1.6], // how much longer a siege must go on to take the capital
    burnChance: 0.6, // a timber keep may burn when its town is taken
  },

  // Paved roads: a village's road crew lays stone on its busiest tracks, a tile at a time.
  roads: {
    trackSpeed: 1.25, // feet and wheels go this much faster on a worn dirt track...
    pavedSpeed: 1.9, // ...and this much faster on a paved road
    marchSpeed: 1.4, // soldiers marching on a paved road (dirt tracks: halfway)
    stonePerTile: 3, // stone and wood laid in one tile of road
    woodPerTile: 1,
    workPerTile: 8, // worker-months to pave one tile
    crewShare: 0.02, // share of a village's people on the road crew
    maxCrew: 4,
    minPopulation: 40, // smaller villages make do with tracks
    reachTiles: 14, // a crew works at most this far from home
  },

  // Escorts: a village can hire guards to walk with its traders and tax carts, paying to hire them and a wage while out.
  escorts: {
    hireCost: 1.5, // coins to take a guard on
    wagePerMonth: 0.18, // coins a month each while on the road
    cartWorth: 12, // what losing the cart, the trader and his beast is worth to a village, on top of the load
    maxGuards: 4,
    stopShare: 0.32, // each guard turns away this share of the attacks that would succeed
    guardFallsChance: 0.35, // a guard falls in each fight they win...
    lostDangerPerRobbery: 0.35, // each robbery of its carts makes a village this much warier (0 to 1)...
    dangerFadePerYear: 0.5, // ...and the fear fades by this share a year
    warDanger: 0.25, // a road in wartime is this much more dangerous
    banditTiles: 5, // a road passing this close to an outlaw camp is dangerous
    banditDangerAt: 15, // ...fully so when the camp has this many rogues
  },

  // Hauling: gatherers carry to their camp; a cart takes the loads to town. Far camps lose time on the road.
  haul: {
    freeTiles: 4, // a camp this close to the store loses nothing
    lossPerTile: 0.03, // ...and each tile past that costs this share of the work
    minShare: 0.55, // never worse than this
    horseLossShare: 0.5, // a horse-drawn cart halves the loss
    horsesForCart: 1, // horses and wood to fit a village's carts with a team
    woodForCart: 6,
  },

  bands: {
    dropSize: 20, // people in a band dropped by the player
    minSettleSize: 6, // smaller bands cannot found a village
    maxWalkTicks: 12, // a band walks at most 1 year before settling
    walkTilesPerTick: 0.6, // walking speed
    searchRange: 8, // how far (in tiles) a band looks for good land
    foodRadius: 4, // land within this radius counts toward a site's food
    joinVillageRadius: 4, // a band dropped this close to a village joins it
  },

  economy: {
    workingShare: 0.6, // share of people who gather or farm
    foodPerWorker: 2.0, // food one worker makes per year, if the land allows
    foodEatenPerPerson: 1, // food one person eats per year
    // A village farms the land it has claimed (see expansion).
    startingFoodPerPerson: 0.5, // food a new village starts with, per settler
    maxStoredYears: 2, // villages can store at most this many years of food
    growthPerYear: 0.022, // population growth with food and room to spare
    coldBirths: 0.5, // births in a town that ran out of firewood this winter, as a share of usual
    birthsFullAtSurplus: 0.3, // births reach that rate when spare food is this share of what is eaten...
    birthsMinFactor: 0.4, // ...are this share of it with just a little to spare...
    birthsMaxFactor: 1.2, // ...and up to this much more when food is plentiful
    childDeathShare: 0.78, // share of children born in a village (not the capital) who die before growing up...
    childDeathClothed: 0.1, // ...less this much when everyone has wool clothes...
    childDeathPerGranary: 0.04, // ...and this much per size of granary (food through the winter)
    childDeathMin: 0.65,
    growthNeedsSurplusShare: 0.05, // grow only when food made beats food eaten by this share
    famineDeathShare: 0.5, // share of the unfed who die each month of famine
  },

  huts: {
    woodPerHut: 8, // wood a new family house uses (beams, posts and planks: about a quarter of a forest tile); without it, only poor mud huts go up, slowly
    wagePerMonth: 0.5, // coins a hired builder is paid a month
    spendSharePerMonth: 0.03, // a village spends at most this share of its purse a month on hired builders
    maxHiredShare: 1, // and with coins hires up to this many builders again for each of its own
    // One house, one family: two grown-ups and up to two children, though many households have fewer.
    adultsPerHouse: 2,
    childrenPerHouseMax: 2,
    childrenPerHouse: 1.2, // children in the average household (some have none, some one, some two)
    builderShare: 0.25, // share of people who build
    workMonthsPerHut: 12, // builder-months to put up one family house
    buildersBase: 5, // at most this many builders work on a house at once...
    peoplePerExtraBuilder: 100, // ...plus one for every this many people in town
    noWoodSpeed: 0.3, // how fast huts go up with no wood for beams
    buildWhenFullAbove: 0.9, // start a new hut when housing is this full
    // Rebuilding a wooden house in stone (needs Masonry): far harder to burn, and it stands up to more.
    stoneHouseStone: 12,
    stoneHouseWood: 2,
    stoneHouseWork: 10, // builder-months for each
    stoneHouseReserve: 40, // a town spends stone on its houses only while it has this much more put by
    stoneHouseMinMood: 40, // and only while its people are this content
  },

  mood: {
    start: 60,
    base: 55, // mood with food just balanced and nobody dying
    surplusBonusMax: 25, // most mood a big food surplus can add
    shortageMax: 40, // most mood hunger can take away
    deathPenaltyPerShare: 200, // mood lost per (deaths / population) this year
    changePerMonth: 0.15, // how quickly mood drifts toward its target (0-1)
    wealthMoodPerCoin: 1.5, // mood gained per coin per person in the village (and the treasury, in the capital)
    wealthMoodMax: 12,
    perLevyShare: 60, // mood lost per whole share of the town's people taken as soldiers lately (fades)...
    levyMax: 10, // ...at most
    siege: 12, // an enemy army camped at the gates
    looted: 10, // looted or sacked lately: this much at first, fading...
    lootedMonths: 36, // ...over this long
    foreign: 12, // newly conquered: this much, fading as the town gets used to its new masters
    perFoodSource: 2, // each kind of food past the first (grain, fish, milk and meat, fruit, smoked meat)...
    varietyMax: 6, // ...up to this
  },

  chiefs: {
    chiefStartAge: [25, 40], // age range of a dropped band's chief
    heirStartAge: [6, 16], // age range of the heir a band starts with
    adultAge: 16, // heirs younger than this can't become chief
    remarryChancePerYear: 0.25, // a widowed ruler marries again with this chance each year
    baseDeathChance: 0.004, // yearly chance to die of illness or mishap before old age
    lifespanMean: 75, // old age takes people at about this age...
    lifespanSpread: 7.5, // ...give or take this much (one standard deviation)...
    lifespanRange: [60, 90] as [number, number], // ...never before or after these
    oldAgeFrom: 50, // after this age the chance of dying grows
    deathChanceAtOldAge: 0.02, // yearly chance at that age
    deathChanceGrowthPerYear: 0.012, // added per year past it
    maxHeirs: 2,
    newHeirChancePerYear: 0.15, // when the chief has fewer than 2 heirs
    parentAgeRange: [18, 48], // chiefs this age can gain a child heir
    crowdChiefAge: [22, 45], // age of a chief picked from the crowd
    // With no heir or hero left, the throne stands empty while a new ruler is chosen: a month for a
    // small nation, longer the more people there are to agree on one.
    interregnumSmallPeople: 100, // a nation smaller than this picks a ruler in a month...
    interregnumPeoplePerMonth: 250, // ...a bigger one takes a month for every this many people...
    interregnumMonths: [3, 18] as [number, number], // ...within these bounds
  },

  traits: {
    // Each trait nudges the village a little.
    kind: { moodBonus: 8, foodFactor: 1.0 },
    cruel: { moodBonus: -8, foodFactor: 1.1 }, // people work harder
    wise: { moodBonus: 0, foodFactor: 1.1 },
    foolish: { moodBonus: 0, foodFactor: 0.9 },
    brave: { moodBonus: 0, foodFactor: 1.0 }, // only shows in the Chronicle
  },

  powers: {
    brushRadius: 4, // tiles
    spawnFoodYears: 1, // Spawn Food gives each village this many years of food
    droughtYears: 3,
    droughtFoodFactor: 0.5, // land in a drought gives this share of its food
    lightningHuts: [2, 6], // houses burned per village hit
    lightningChiefDeathChance: 0.35,
  },

  expansion: {
    claimRadiusStart: 3, // tiles claimed around a new village
    claimRadiusPerPeople: 100, // +1 tile of radius per this many people
    claimRadiusMax: 60, // a safety limit only: borders keep growing with the town (they stop where a neighbour's begin)
    foreignBufferTiles: 12, // nothing new is founded, built or claimed this close to another nation's border
    borderTiles: 3, // a town's border reaches this far from anything it has built (and shrinks when it is lost)
    metalReachTiles: 9, // settlers count unclaimed metal this close to a site
    settlers: 15, // people sent to found a new village
    surplusYearsNeeded: 3, // years in a row with spare food before sending settlers
    housingFullShare: 0.8, // and at least this full
    minPopulationToSend: 100, // never send settlers from a village smaller than this
    costCoins: 120, // what sending settlers costs the treasury (or the capital's purse)...
    costWood: 40, // ...and the capital's store
    costFood: 40,
    metalPull: 0.35, // a site is worth this much more per unclaimed metal deposit nearby (up to 4)
    cooldownYears: 6, // a village waits this long between sending settlers
    minDistance: 30, // settlers look for land at least this far from any village, so towns have room to grow ...
    maxDistance: 50,
    meetTiles: 55, // two peoples know each other once any of their towns are this close // ... up to this far, on foot
    maxWalkTicks: 120, // settlers stop walking toward a site after this many months, and look about where they are
    settleRetries: 6, // times settlers turned away look for another spot before they walk home
    settleSearchTiles: 24, // how far about them they look
    maxVillagesPerCiv: 20,
    maxVillagesInWorld: 120,
  },

  war: {
    // Each year, the chance that a civilization starts a war with a neighbour
    // whose borders touch its own. Traits, hunger and crowding change it.
    // Every nation's aim is to rule the whole land: wars come steadily, and are fought to take and keep towns.
    baseChancePerYear: 0.06,
    // Fighting on more than one front: only with strength to spare, and getting out when overwhelmed.
    multiWar: {
      secondAtTowns: 3, // a realm this many towns strong may fight two wars at once...
      thirdAtTowns: 10, // ...and three at this many (a kind or wise ruler one fewer)
      spareRatio: 1.3, // its strength must be this many times all the enemies it already fights...
      frontRatio: 1.15, // ...and this many times those enemies plus the new one
      distracted: 2, // a people already at war is a tempting target
      extraFront: 0.75, // each war already being fought halves the will to start another
      bearRatio: 0.9, // fighting enemies this much stronger than itself, a nation seeks to get out of a war
      tributeShare: 0.3, // suing for peace, it offers this share of its treasury...
      tributeMax: 3000,
      acceptBase: 0.25, // ...and the attacker accepts with this chance, more if:
      stretchedAccept: 0.3, // it is fighting other wars too
      acceptByTrait: { kind: 0.25, cruel: -0.2, wise: 0.15, foolish: 0.05, brave: -0.1 } as Record<string, number>,
      perTribute: 0.6, // the gold offered against its own treasury
      winningRefuse: 0.25, // less if it has already taken towns in this war
    },
    restYears: 2, // after a war, a nation rests and rebuilds this long before starting another
    cruelBonus: 0.05,
    braveBonus: 0.03,
    kindPenalty: 0.02,
    wisePenalty: 0.015,
    hungryBonus: 0.04, // when its villages are short of food or land
    maxStrengthRatio: 3, // won't fight anyone 3x stronger than itself...
    maxWeakerRatio: 8, // ...but a weaker people is fair game (only one this much weaker is beneath notice)
    /** Fighting from higher ground: blows land harder and more often downhill. */
    hills: {
      damagePerTile: 0.35, // per tile of height above the foe
      maxDamage: 0.35,
      hitPerTile: 0.12,
      maxHit: 0.12,
    },
    /** Second armies: a big host splits, under heroes or royals, to strike other towns. */
    columns: {
      minHost: 20, // a host this big may split
      minPerColumn: 8,
      share: 0.25, // each second army takes this share of the host
      reachTiles: 45, // against towns this close to the main target
      royalMaxAge: 50,
      royalChance: { brave: 0.9, cruel: 0.8, foolish: 0.7, kind: 0.35, wise: 0.5 } as Record<string, number>,
      killedPerSoldier: 0.3,
      renownForStrike: 8, // standing a leader wins at home for a successful strike
      governorChance: 0.5, // a governor leads the defence of their own town against a raid
    },
    // Before going in, a host gathers out of bowshot and forms up, rather than straggling in one by one.
    rally: {
      extraTiles: 5, // it gathers this far beyond the town's land
      share: 0.75, // and goes in once this share of it has come up...
      maxMonths: 3, // ...or the first have waited this long
      tellFrom: 15, // (the Chronicle tells of hosts this big)
    },
    /** The besiegers' camp: a palisade, and foraging parties sent out to the villages round about. */
    camp: {
      minSoldiers: 8, // an army this big digs in for a siege
      offsetTiles: 6, // camp this far beyond the town's edge, out of bowshot
      radius: 2.5, // a small army's camp; a bigger one pitches a bigger camp...
      radiusPerRootSoldier: 0.35, // ...growing with the square root of its soldiers...
      radiusMax: 5, // ...up to this
      shiftMonths: 4, // the rota between camp and lines turns this often
      linesInTen: 4, // of every ten soldiers besieging a walled town, this many walk the siege lines; the rest rest in camp
      patrolArc: 0.18, // how far (radians) a patrol walks back and forth along its stretch of the lines
      countryEveryMonths: 3, // a party goes out to the countryside this often when there is no village to make pay
      countryTiles: [6, 11] as [number, number], // this far from camp
      countryPartyShare: 0.1,
      countryPartyMax: 6,
      countryFood: 2, // months of one soldier's food each forager brings back from the countryside
      tentSoldiers: 3, // soldiers to a tent
      buildPerSoldierMonth: 0.006, // palisade built a month, for each soldier...
      palisadeMaxPerMonth: 0.2, // ...but never faster than this (at least five months to ring the camp)
      tentsUpPerSoldierMonth: 0.012, // tents pitched a month, for each soldier, before the palisade is begun...
      tentsUpMaxPerMonth: 0.35, // ...never faster than this (about three months to pitch the whole camp)
      cover: 0.3, // blows and arrows at soldiers behind the camp palisade miss this much more often
      feedTiles: 6, // soldiers this close draw on the camp's stores
      forageBelowShare: 0.75, // parties go out when the army's rations fall below this share of full
      forageTiles: 40, // to villages this close to the camp
      forageEveryMonths: 6,
      partyShare: 0.2,
      partyMin: 4,
      partyMax: 15,
      takeShare: 0.5, // most of a village's food a party carries off
      monthsPerForager: 8, // months of food each forager brings back, at most
      moodHit: 12,
    },
    /** Armies eat: rations, supply from their own towns, foraging and pillage. */
    supply: {
      startMonths: 12, // rations a soldier sets out with
      maxMonths: 18, // most a soldier can carry
      campEat: 0.5, // camped (besieging, holding ground) a soldier eats this much of a month's ration
      homeTiles: 20, // a town of their own this close feeds them
      trainTiles: 70, // further off, wagons bring food up from a town of their own this close...
      trainCostPerTiles: 30, // ...at the cost of one more ration eaten on the road for every this many tiles
      wagons: {
        minNeedMonths: 20, // an army sends for a wagon once its soldiers are short this many soldier-months in all
        maxOut: 2, // wagons on the road to one army at once
        loadFood: 60, // food one wagon carries
        minPeople: 25, // a town this small sends none
        baseGuards: 1, // escort for a wagon on a quiet road...
        guardsPerFoe: 0.25, // ...and one more for every few enemy soldiers about the army
        outlawGuards: 2, // ...and more while outlaws are abroad
        maxGuards: 6,
        guardShare: 0.05, // a town sends at most this share of its people as escort
        dangerTiles: 15,
      },
      depotTiles: 10, // the beach camp of a war over the sea feeds those this close
      pillageTiles: 7, // enemy towns this close are stripped of food
      forage: 0.9, // months of food a soldier finds in a month on good land...
      forageFeeds: 40, // ...while no more than this many forage the same stretch of country
      forageCellTiles: 10,
      // Before marching, an army packs food for the whole campaign: the march there, a siege as long as the
      // town is likely to hold out (more people and stronger walls hold out longer), and the road home as far
      // as the nearest town of its own. Wagons carry what a soldier can't, up to carryMonths.
      plan: {
        pathFactor: 1.3, // roads wind: the march is this much longer than the straight line
        siegeBase: 3, // months a siege takes against a small open village...
        peoplePerMonth: 40, // ...plus a month for every this many people in the town...
        wallMonths: 4, // ...plus this many per level of wall...
        keepMonths: 3, // ...and this many for a keep
        siegeMax: 18,
        raidSiege: 0.4, // raiders burn and loot and go: this share of a siege's months
        marginMonths: 2,
        siegeReserve: 0.5, // and food for a siege this much longer than expected, in case the town holds out
        minMonths: 6,
        carryMonths: 30, // the most an army takes, soldiers' packs and baggage wagons together
        maxReachTiles: 60, // a town further than this from every town of the nation's own is out of reach of its supply wagons: no war on it
        homeReserveMonths: 3, // a town keeps this many months of food for its own people when its levy packs
      },
      // A hungry army on the march turns aside to strip an enemy village near its road.
      foodRaid: {
        belowShare: 0.5, // the host has less than this share of the food it still needs...
        tiles: 15, // ...and an unwalled enemy village is this close
        share: 0.3, // this share of the host goes
        minSoldiers: 6,
        takeShare: 0.7, // and carries off this share of its food
        everyMonths: 4, // no new raid before this many months pass
      },
      hungryHp: 1, // a starving soldier weakens this much each month
      hungryDesert: 0.08, // and may slip away home
    },
    sack: {
      conquestLootShare: 0.75, // a town taken by storm gives up this share of its goods and coin
      lootBonus: 1.5, // plunder that reaches home is worth this much more than it was in the town
      joinTiles: 14, // the victors' soldiers this close to the town when it falls go to the sacking
      substepsPerHouse: 2, // how long it takes to break in and go through a house (2 a month)
      resistChance: 0.25, // a household fights back this often (with a full house)...
      resistDamage: 6, // ...and hurts a looter this much
      maxMonths: 18, // no sack goes on longer than this
      wagonLoad: 30, // what a wagon carries, by weight (a big haul needs many wagons)...
      wagonWood: 8, // ...and the timber it takes to build one
      wagonGuards: 2, // soldiers who walk beside each wagon
      reliefSightTiles: 18, // the plunderers hear of an enemy army this close...
      reliefFear: 0.8, // ...and leave early if it is this big against them (bigger the sooner they arrived)
      reliefMin: 6, // (a handful of stragglers frightens nobody)
      penTaken: 0.6, // looters drive off this share of each penned herd: horses kept as horses, cattle and sheep slaughtered for meat
      packMen: 4, // with no wagon, this many soldiers carry the plunder home on their backs...
      carryEach: 5, // ...this much each
      wagonTilesPerMonth: 2.5,
      catchTiles: 1.5, // enemies or outlaws this close take a wagon if they outnumber its guards two to one
      weight: { coins: 0.02, food: 0.5, wood: 1, stone: 2, iron: 1.5, steel: 1.5, copper: 1.5, coal: 1, gold: 1, silver: 1, wool: 0.5, leather: 0.5, horses: 3, kit: 2 },
    },
    // A town taken by storm: sacked or kept whole? Each weighs toward a sack (+) or keeping it (-).
    sackOrKeep: {
      far: 1.2, // how far it lies from the victor's own towns (0 next door, 1 at raids.farTiles)
      rich: 1, // what there is to carry off (0 to 1: richLoot is halfway)
      richLoot: 800,
      broke: 0.4, // the victor's treasury is under brokeTreasury
      brokeTreasury: 300,
      big: 1.2, // a big town is worth more kept, for its taxes and hands (bigTown people is halfway)
      bigTown: 150,
      capital: 1.5, // the enemy's capital is a prize to hold
      infra: 1.2, // its workshops, halls and yards (infraHalf of them is halfway)
      infraHalf: 8,
      youngTowns: 5, // a realm with fewer towns than this is young: it takes towns to grow, rather than sacking them
      young: 2,
      cantHold: 2, // a town they expect to lose again soon is stripped instead...
      holdRatio: 0.6, // ...when their host at hand is less than this share of what the enemy can bring against it
      holdTiles: 15,
      threatTiles: 40,
      terms: 1, // a town that surrendered on terms: breaking one's word is shameful
      trait: { cruel: 0.8, foolish: 0.3, brave: 0.1, wise: -0.3, kind: -0.8 } as Record<string, number>,
      whim: 0.6, // the ruler's mood on the day
      above: 1.0, // sacked when the weighing comes out above this (conquerors mostly keep what they take)
      aim: 0.6, // a war fought for plunder leans to the sack, one fought for land to keeping the town
    },
    // How a ruler with spies' reports picks a war: the town with the most to gain for the least risk.
    strategy: {
      // The force it can bring over the defence it expects must be at least this. Bold or foolish rulers take worse odds.
      minOdds: { default: 1.5, cruel: 1.1, brave: 1.2, foolish: 0.8, wise: 1.8, kind: 2.2 } as Record<string, number>,
      oddsCap: 3, // better odds than this add nothing more to a target's appeal
      unspiedWorth: 2, // a soldier from a town seen but not spied on is feared like this (a bare spearman is 1)
      fearUnknown: 1.5, // with no report on the realm at all, every estimate is feared this much bigger
      wallFactor: 0.35, // each level of wall makes the men behind it count this much more
      keepWorth: 20,
      townWorth: 30, // a town to take is worth its people plus this
      footholdWorth: 25, // ...plus this for each further enemy town that taking it brings within reach of supply
      capitalWorth: 60, // and an enemy capital this much more
      lootPerPoint: 5, // a town to sack is worth its plunder at this many coins a point
      sackLootShare: 0.5, // a ruler short of coin sacks a town with plunder worth this share of sackOrKeep.richLoot
      distanceTiles: 30, // a target this far off is worth half as much
      chanceAt: 1.5, // at these odds the yearly chance of war is as usual; better odds raise it, up to...
      chanceMax: 2, // ...this many times, and worse lower it, down to...
      chanceMin: 0.6, // ...this many times
      opportunityOdds: 2.5, // a town this weakly held tempts even a peaceful ruler...
      opportunity: 0.1, // ...adding this to the yearly chance of war
      grudge: 0.08, // added to the yearly chance of war on a people whose spy was caught
    },
    raids: {
      farTiles: 45, // a town this far from all of a people's own towns is raided, not taken
      smallPeople: 60, // a village smaller than this (not a capital)...
      smallChance: 0.5, // ...is raided rather than taken this often
      lootShare: 0.6, // raiders carry off this share of the stores and the purse
      burnedShare: 0.5, // and burn this share of the huts
      killedShare: 0.1,
    },
    // Campaigns: a strong nation may send its army on to take (or sack) more than one town before it goes home.
    campaign: {
      maxGoals: 3, // most towns one campaign sets out to take or sack
      secondAt: 1.3, // a second town if the attacker has this many times the defender's people...
      thirdAt: 2.2, // ...a third at this many times
      boldExtra: 1, // brave and cruel rulers aim one town further (within the most)
      keepGoingShare: 0.45, // the host presses on only while it has this share of its greatest strength
      nextTiles: 35, // and only to a town this close to the one it just took
      minHost: 12, // nor with fewer soldiers than this
      reinforceBelow: 0.65, // a campaign host below this share of its greatest strength is sent fresh levies...
      reinforceEveryMonths: 6, // ...no more often than this...
      maxReinforcements: 3, // ...and this many times a campaign at most
      restMonths: 2, // after taking a town the host rests in it this long before marching on...
      hurtRestMonths: 2, // ...this much longer if badly hurt...
      waitMonths: 6, // ...and up to this long, if it is waiting on fresh levies
      healPerMonth: 2, // hit points a resting soldier gets back each month
      homeHealPerMonth: 1.5, // ...and one home again among the townsfolk, or on guard in a town of their own
    },
    regroupMonths: 14, // an attacker with no army left tries to raise another for this long before giving up
    peaceYears: 12, // after a war, the same two peoples keep the peace this long
    scatterCatchTiles: 4, // when a people falls, its soldiers this close to an enemy soldier are cut down; the rest flee
    scatterTellFrom: 3,
    maxWarYears: 25, // wars that drag on this long end in a truce

    soldierShare: 0.15, // share of a village's people who go to war
    minVillageToRaise: 25, // smaller villages send no soldiers
    maxSoldiersPerCiv: 180,
    maxSoldiersInWorld: 1200,

    soldierHp: 8,
    hitChance: 0.5,
    damage: [1, 3],
    substepsPerTick: 2, // soldiers act this many times per month
    moveTilesPerSubstep: 0.28,
    payPerSoldierMonth: 0.45, // coins a month from the treasury for each soldier in the field
    payReserveMonths: 4, // the crown calls up no more men than it can pay this many months
    warChestYears: 2, // a ruler wants coin enough to raise and pay its levy this long before marching...
    warChestMin: 0.25, // ...and won't start a war with less than this share of it
    // A rich nation at war hires sellswords each year from its treasury.
    mercenaries: { minTreasury: 600, keepTreasury: 300, hireCoins: 25, maxPerYear: 20, payFactor: 2, level: 2 },
    // Coins the crown pays to call up each soldier, by class (on top of any horse or harness).
    conscriptCoins: { spear: 2, archer: 3, sword: 4, pike: 3, horse: 5, crossbow: 5, knight: 12, militia: 0 } as Record<string, number>,
    /** Battles nearby send outside workers running. */
    alarm: {
      tiles: 14, // enemy soldiers or fighting this close to a town
      openShare: 0.85, // share of outside work lost with no wall to hide behind
      walledShare: 0.3, // with walls the people shelter in town and keep working there
      besiegedShare: 0.95, // ringed by a besieging army, nobody gets out to the fields
      returnPerMonth: 0.4, // how fast they creep back once it's quiet
    },
    desertSharePerMonth: 0.04, // unpaid, this share of the army goes home each month
    musterMaxMonths: 8, // longest an army waits at the capital for the villages' men to come in
    marchPace: 2.5, // armies on the march between towns cover this many times the fighting pace (the world is big)
    sightTiles: 3, // soldiers charge enemies this close
    formationReachTiles: 20, // soldiers this far behind the head of the column (along the road) keep ranks with it
    reachTiles: 0.45, // and strike when this close
    knockbackTiles: 0.18, // a soldier who is hit is pushed back this far
    stunSubsteps: 1, // and can't act for this many turns
    bodyTiles: 0.2, // soldiers can't step closer than this to each other: nobody walks through anyone

    // Marching in ranks.
    formationMin: 6, // armies this big march formed up
    formationMaxWidth: 12, // most soldiers side by side in a rank
    formationSpacing: 0.3, // tiles between neighbours in the ranks
    formationWaitTiles: 2.5,
    formationBreakTiles: 9, // ranks break up this close to the town they are marching on // the leader waits when soldiers are this far from their places, on average

    // Archers. For now a people has bows once its capital is this big; later it will take the Archery technology.
    archersFromHuts: 33,
    archerShare: 0.3, // share of soldiers who are archers
    archerRange: 4.5, // tiles an archer can shoot
    archerMinRange: 0.9, // closer than this, an archer has to fight hand to hand
    archerHit: 0.45, // chance an arrow hits at point-blank range...
    archerFalloff: 0.2, // ...minus this much at the longest range
    arrowDamage: [1, 2],
    archerMeleeDamage: 0.5, // archers are poor at hand-to-hand fighting
    towerRange: 4.5, // towers on a besieged town's walls shoot this far
    towerHit: 0.35,

    ringTiles: 3, // besiegers who box a town in stand this far outside its walls
    blockadeRatio: 0.6, // besiegers must number at least this share of the garrison to cut the town off
    starveSurrenderMonths: 14, // a year and more cut off with empty granaries before a town is starved into giving in
    sallyFoodShare: 0.15, // a besieged town with less food than this share of its people (a few weeks) thinks of sallying out
    sallyMinRatio: 0.4, // ...if it has at least this many soldiers for each besieger
    sallyStrongRatio: 1.5, // a garrison this many times the besiegers' numbers sallies out to break the siege, hungry or not
    sallyMonths: 15, // a sally lasts at most this long (it takes months to march out to the siege lines)
    sallyBreakShare: 0.65, // it breaks and falls back once fewer than this share of those who went out are left
    sallyCooldownMonths: 8, // after a sally fails, the town waits this long before trying again // a besieged town out of food this many months gives in
    siegeOutnumber: 2, // attackers must outnumber defenders near a village this many times over to besiege it
    siegeDeathsPerAttacker: 0.04, // villagers killed per attacker per month of siege
    captureShareOfPopulation: 0.5, // (no longer used for capture: see holdMonths)
    holdMonths: 4, // a town falls once the enemy has held its square (and keep) unopposed this many months (longer with a keep)
    holdMin: 3, // soldiers it takes to hold the square
    sackedShare: 0.3, // share of people lost when a village is captured
    // A town taken and kept is fed by its new masters while it finds its feet.
    takenRelief: {
      months: 4, // its stores are topped up to feed its people this many months...
      forMonths: 12, // ...for this long after it is taken
      hostTiles: 15, // the host this close shares out its packs at once...
      keepMonths: 4, // ...keeping this many months' food for each man
      fromTiles: 60, // a town of its new people this close sends food on the roads...
      spareMonths: 8, // ...if it holds more than this many months for its own
    },
    burnChancePerMonth: 0.25, // chance each month of siege that besiegers burn a hut
    cruelBurnBonus: 0.2, // ...more under a cruel chief
    outskirtBurnChance: 0.45, // ...and far more when houses stand outside the walls
    outskirtBurnHouses: 5, // ...burning this many at a time
    burnedOnCapture: 0.2, // share of huts burned when a village is taken
    fireMonths: 4, // how long a fire burns on the map
  },

  // Chiefs who ride to war, heroes, and how traits change a fight.
  leaders: {
    // Chance a chief leads the army when a war starts, by trait.
    chiefJoinChance: { brave: 1, cruel: 0.85, foolish: 0.85, kind: 0.6, wise: 0.5 },
    chiefMaxAge: 65, // older chiefs stay home
    chiefHp: 45, // a chief has bodyguards: much harder to kill
    chiefAuraTiles: 4, // soldiers this close to their chief fight better
    chiefAuraHit: 0.15, // ...this much more likely to land a blow
    // Generals learn: each month leading a battle, and more for a war won. Rank = sqrt(xp / xpPerRank), up to maxRank.
    xpPerBattleMonth: 1,
    xpPerWin: 8,
    xpPerRank: 4,
    maxRank: 5,
    hitPerRank: 0.02, // a general's own blows
    auraHitPerRank: 0.02, // and the men around them
    auraTilesPerRank: 0.5, // over a wider field
    moraleMonths: 18, // after the chief falls, the army fights worse this long
    moraleHitPenalty: 0.15,
    routChance: 0.15, // and each soldier may flee for home

    heroKills: 5, // a soldier who fells this many enemies becomes a hero
    heroesPerWar: 1, // at most this many new heroes per side in one war
    heroHp: 14,
    // Heroes, royals and chiefs always fight in armour, on top of what they are: leather or mail,
    // then bronze, then iron plate as their people learn to work metal.
    armourHp: [5, 8, 12, 15] as number[], // extra hit points: no metal, bronze, iron, steel
    armourBlock: [1, 1, 2, 3] as number[], // taken off every blow or arrow that lands on them
    armourKnockback: 0.5, // they are knocked back and stunned this much less often
    heroAuraTiles: 2.5,
    heroAuraHit: 0.07,
    maxHeroesPerCiv: 3,
    heroMaxAge: 55, // older heroes no longer go to war
    heroAge: [18, 32],

    // How each trait changes a leader in battle (chiefs and heroes):
    // hit = own chance to land a blow, damage = extra damage, aura = extra
    // bonus for soldiers nearby, guard = chance nearby soldiers dodge a blow,
    // heal = HP nearby wounded soldiers recover each month.
    battle: {
      brave: { hit: 0.15, damage: 0, aura: 0.05, guard: 0, heal: 0 },
      cruel: { hit: 0, damage: 1, aura: 0, guard: 0, heal: 0 },
      wise: { hit: 0.05, damage: 0, aura: 0.05, guard: 0.2, heal: 0 },
      kind: { hit: 0, damage: 0, aura: 0, guard: 0, heal: 1 },
      foolish: { hit: -0.05, damage: 0, aura: -0.12, guard: 0, heal: 0 },
    },
    // How each living hero changes their whole nation.
    heroNation: {
      brave: { soldierHit: 0.03, mood: 0, food: 0 },
      cruel: { soldierHit: 0.02, mood: -3, food: 0 },
      wise: { soldierHit: 0, mood: 0, food: 0.03 },
      kind: { soldierHit: 0, mood: 3, food: 0 },
      foolish: { soldierHit: 0, mood: 0, food: -0.03 },
    },
  },

  chronicle: {
    populationMilestones: [100, 250, 500],
    // A famine is written down when a year's hunger deaths reach both of these.
    famineMinDeaths: 4,
    famineMinShare: 0.04,
    famineCooldownYears: 5, // don't repeat a famine entry for a village sooner
    maxEntries: 2000,
  },

  villages: {
    // Distinct colours handed out to new villages, in order.
    colors: ['#e6194b', '#f58231', '#ffe119', '#911eb4', '#46f0f0', '#f032e6', '#ffffff', '#fabebe', '#008080', '#e6beff', '#9a6324', '#800000', '#000075', '#ff8c69'],
  },

  time: {
    ticksPerYear: 12, // 1 tick = 1 in-game month
    normalTicksPerSecond: 0.4, // a year in 30 seconds: 60 years take half an hour
  },

  // How everyday people are acted out on screen (drawing only).
  people: {
    personalSpace: 0.26, // townsfolk keep this far apart (tiles), stepping round each other
    dayLengthSeconds: 30, // one on-screen day at normal speed
    nightFrom: 0.78, // share of the day before night falls
    walkTilesPerSecond: 1.1,
    workSecondsMin: 3,
    workSecondsMax: 7,
    childrenOutShare: 0.25, // children are out of doors this share of the time; the rest they stay home
    minFigurePx: 8, // figurines never get smaller than this many pixels tall
    facesFromFigurePx: 20, // faces are drawn once a grown-up figure is this many pixels tall
    happyAbove: 65, // village mood (0-100) above which its people smile
    sadBelow: 35, // ...and below which they look glum
  },

  view: {
    zoomedInTilePx: 16, // at this zoom or closer, 1 circle = 1 person
    nightDarkness: 0.35, // how dark the map gets at night (0-1)
    allLabelsTilePx: 11, // closer than this, every village shows its name (else only capitals)
    peoplePerCircleZoomedOut: 10, // zoomed out, one figurine stands for this many people
    minCirclesPerVillage: 2,
    maxCircles: 2000,
    minTilePx: 1.6,
    maxTilePx: 140,
    zoomStep: 1.15,
    keyPanPxPerSecond: 550, // how fast arrow keys / WASD move the map
  },

  // Forests: woodcutters fell them; left alone they grow back.
  forests: {
    woodPerTile: 15, // timber standing on a forest tile (2-3 trees drawn, so 5-7 wood a tree)
    regrowPerYear: 2, // (the original rate) a forest tile thickens again this much a year, up to the full amount
    regrowAfterYears: 40, // a felled tile nobody lives on turns back to forest after about this long...
    regrowChancePerYear: 0.03, // ...with this chance each year once it has been that long
    replantYears: 8, // on a town's own land, felled ground nobody builds or farms on is replanted as a woodlot: it grows back after this long...
    replantChancePerYear: 0.2, // ...with this chance each year
  },

  // Who knows of whom: nobody knows of a town until their people have been near it.
  discovery: {
    everyMonths: 3, // how often to check what everyone can see
    townSight: 10, // a town's herders and hunters see this far past its land
    campSight: 8,
    scoutSight: 12,
    travellerSight: 8, // traders and settlers on the road
    soldierSight: 8,
    exploreChancePerYear: 0.12, // a capital sends explorers out with this chance a year (if none are out)
  },

  // Outposts: camps away from home for what a village's own land lacks.
  outposts: {
    minPeople: 30, // a village this big may send scouts
    woodLowBelow: 15, // a village with no forest sends scouts once its wood falls below this...
    woodLowPerPerson: 0.1, // ...plus this much per townsperson
    nearForestBelow: 6, // "no forest": fewer forest tiles than this within its woodcutters' reach
    peoplePerWoodCamp: 300, // a town keeps one timber camp, and one more for each this many people
    stoneFromPeople: 120, // a town this big without stone looks for some
    scoutEveryYears: 6, // at most one search this often
    searchTiles: 45, // scouts walk at most this far looking
    scoutTilesPerMonth: 1.5,
    maxPerVillage: 2,
    costCoins: 25, // setting up a camp
    workers: 6, // people who go to live and work at a camp...
    woodWorkersPerPerson: 0.03, // ...and a timber camp this many more for each person in the home town
    carryFalloffTiles: 70, // what reaches home falls off with distance (at least 30% always does)
    raidTiles: 2.5, // enemy soldiers this close find the camp
    walledHolds: 40, // soldier-months it takes to break into a walled camp
    wallWood: 20, // wood a palisade round a camp costs
    wallAfterYears: 3, // a camp gets its palisade once it has stood this long
    campReach: 3, // a logging camp cuts the woods this many tiles round it
  },

  // The sea: shipyards, boats and ships.
  /** Hills, mounds and valleys: the height of the land, in tiles above the plain. */
  terrain: {
    inlandRise: 0, // land rises this much from the shore toward the mountains
    hillScale: 26,
    hillFrom: 0.6,
    hillHeight: 3.2,
    moundScale: 5,
    moundFrom: 0.78,
    moundHeight: 3,
    valleyScale: 40,
    valleyFrom: 0.93,
    valleyDepth: 0.5,
    maxLand: 1.1,
    flatBelow: 0.25, // gentler rises than this are left flat: most land is plain, with hills here and there
    step: 0.3, // heights come in steps this tall
    climbCost: 0.6, // walking uphill: each tile of rise slows a step by this share
  },
    /** Outlaws: camps of rogues who rob, raid, take captives and turn pirate. */
  bandits: {
    startRogues: 12,
    partyTilesPerMonth: 2.5, // rogues on foot, off the roads
    huntFrom: 8, // a camp with less than this many months of food sends hunters out
    campForage: 0.4, // rogues idling at camp find this share of their own food: snares, nuts, a stolen hen
    hunters: 4,
    huntMonths: 3, // hunters stay out this long...
    huntYield: 8, // ...and each brings back this many people's months of food for each month out
    ambushMonths: 6, // a party lies in wait by a road this long
    ambushShare: 0.4, // share of the rogues at the camp who go
    ambushTiles: 2.5, // travellers passing this close to the ambush are set upon
    raidShare: 0.75, // share of the rogues at the camp who go raiding
    robTiles: 6, // travellers passing this close to a camp may be robbed
    robChance: 0.25, // ...this likely each month, for a camp at full strength
    robFullAt: 12,
    fenceShare: 0.5, // stolen goods fetch this share of their worth
    takeTraderChance: 0.4,
    joinTiles: 12, // deserters wandering this close join the camp
    joinChance: 0.3,
    leaveWhenHungry: 0.1, // share of the rogues who leave each month with no food
    foodPrice: 2, // coins a unit of food costs the outlaws
    raidEveryMonths: 12,
    raidFrom: 8, // a camp this big raids villages
    raidTiles: 25,
    villagersPerRogue: 6, // a village with this many people for each rogue may well drive them off
    raidFoodShare: 0.3,
    raidCoinShare: 0.3,
    ransomEveryMonths: 6,
    ransomCommon: 8, // coins asked for one common captive
    ransomNotable: 40, // a governor or other notable
    ransomHero: 60,
    ransomRoyal: 120, // a prince or princess
    refusalsBeforeLost: 3,
    posseGrievance: 12, // a nation this wronged by a camp sends soldiers against it
    posseFromPeople: 60,
    posseShare: 0.2,
    posseOdds: 1.6, // ...this many soldiers for each rogue, if it can spare them
    posseTiles: 50,
    posseTilesPerMonth: 3,
    rogueStrength: 1.1, // a rogue in their own camp fights like this many soldiers
    pirateFrom: 35, // a camp this big, by the sea, builds ships
    shipCost: 60,
    maxShips: 2,
    coastTiles: 4,
    pirateTiles: 60,
    pirateRaidChancePerMonth: 0.15,
    shipTilesPerMonth: 4,
    heroTakenChance: 0.35, // a hero, prince or governor struck down in battle may be wounded and taken instead of killed
  },
  /** Houses burn, fire spreads, people put it out, builders mend the damage. */
  fire: {
    burnPerMonth: 30, // hit points a house loses each month while fully ablaze (a house has 100)
    growPerMonth: 0.25, // an untended fire grows this much a month
    dousePerPerson: 0.045, // each person carrying water puts this much of a fire out a month
    maxDousePerMonth: 0.9,
    fightShare: 0.3, // share of a town's people who fight fires (fewer when hiding from soldiers)
    spreadChance: 0.12, // chance a month a fully ablaze house sets the one next door alight
    stoneCatch: 0.3, // stone houses catch a spark or flames from next door this much as often
    stoneBurn: 0.4, // ...and lose this share of the hit points a wooden one would
    spreadTiles: 1.2, // houses this close are next door
    neighbourLook: 40, // houses checked for spreading, either side in lot order
    spreadFire: 0.2,
    fighterDeathPerMonth: 0.002, // chance a month each person fighting a fully ablaze house is burned to death (less for a smaller fire)
    torchFire: 0.7, // how hard a house set alight by soldiers burns at first
    sparkFire: 0.25, // ...and one caught by a stray spark from the hearth
    sparkChancePerHouseYear: 0.002,
    liveAbove: 50, // houses this badly damaged can't be lived in
    repairSpeed: 1.6, // mending goes this much faster than building new
    noRepairAlarm: 0.3, // no mending while people are hiding from soldiers
    tellFromHouses: 3, // fires this big make the Chronicle
  },
  /** Fleets for wars over the sea. */
  navy: {
    buildMonths: 6, // the army waits at the port this long while the fleet is built
    buildWaitMonths: 24, // no timber for ships in this long: the war is called off
    transportWood: 30,
    transportWool: 4, // wool woven into a troop ship's sails (a sea power without sheep must buy it)
    transportHolds: 20, // soldiers to a troop ship
    maxTransports: 5,
    warshipWood: 50,
    warshipCoins: 10,
    warshipWool: 8,
    sailclothPrice: 6, // coins for each wool's worth of sailcloth bought from merchants, when a nation has no wool of its own // wool for a warship's sails
    escorts: 2, // warships sent with the troop ships
    defenders: 3, // warships a people put out against an attack from the sea
    blockaders: 2, // at war, a people with a shipyard sends this many warships to blockade the enemy's best fishing port (no fish while they lie off it)
    transportHp: 30,
    warshipHp: 50,
    warshipDamage: [3, 6] as [number, number],
    transportDamage: [0, 2] as [number, number],
    hitChance: 0.55,
    deckLossChance: 0.15, // a soldier aboard a ship under attack falls each blow
    sightTiles: 8, // warships go after enemy ships this close
    reachTiles: 1.2, // and fight them this close
    tilesPerSubstep: 4,
    boardTiles: 4, // soldiers this close to the port (or the beach) go aboard
    portWaitMonths: 3, // a half-full ship sails after this long
    foodPerTrip: 20, // food a ship carries to the beach camp each trip
    portFoodShare: 0.15, // most of the port's food stores a ship takes on
    beachMinTiles: 6, // land at least this far from the town's walls
    voyageChancePerYear: 0.2, // a people with ships sends some out to explore, this often
    voyageTiles: 140, // and they sail this far
    strandedMonths: 18, // an army left ashore with no ships home settles there, or is lost
    // Crews: a ship takes people from its port to sail her (a warship's are mostly marines, archers who shoot from the deck
    // and go ashore to raid), and they come home when she is laid up. A port keeps at least crewLeaves people ashore.
    crew: { transport: 6, warship: 18 } as Record<'transport' | 'warship', number>,
    crewLeaves: 25,
    harbourMinWater: 80, // a harbour must open on at least this much water (not a pond)
    sailorsStay: 6, // sailors who stay aboard when the marines land
    cargo: { transport: 60, warship: 30 } as Record<'transport' | 'warship', number>, // what a ship's hold takes, by weight
    foodMonths: 24, // food aboard for the crew, taken on in a home port
    returnMonths: 2, // with less than this left, a ship makes for home
    // Crews fish at sea: from a shoal this close they haul in up to this many months' food a month (filling the
    // hold again), and on open water lines over the side still feed this share of the crew.
    fishing: { reachTiles: 4, shoalFeeds: 3, openSea: 0.6 },
    starveShare: 0.15, // with none left, this share of the crew is lost each month
    minCrew: 3, // fewer than this and the ship is lost
    shipMonths: { transport: 3, warship: 6 } as Record<'transport' | 'warship', number>, // months on the slipway at a level-1 yard (each level faster)
    upkeepCoins: 0.5, // coins a month to keep each warship
    homeGuard: 1, // a fleet of three or more keeps this many in harbour at war
    fleet: {
      base: 1, // a nation with a shipyard wants a warship or so whatever else...
      perCoastTown: 0.6, // warships a nation wants for each of its towns on the coast...
      matchShare: 0.7, // ...and for each warship of the strongest fleet near its coast...
      warExtra: 3, // ...and more at war with a people on the coast
      tasteMin: 0.5, // some peoples look to the sea more than others
      tasteMax: 1.6,
      max: 8,
      threatTiles: 90,
      slipways: 2, // ships a nation builds at once
    },
    harbourBowTiles: 4, // archers on a town's waterfront shoot at enemy ships this close to its harbour
    harbourArcherShare: 0.08,
    harbourArchersMax: 16,
    archersPerVolley: 3,
    harbourHit: 0.45,
    harbourDamage: [2, 4] as [number, number],
    assaultArchersPerShip: 4, // blockaders go in after ships in harbour only with the numbers, and this few archers per ship to face
    deckBowTiles: 3.5, // marines shoot from the deck this far
    deckHit: 0.4,
    deckDamage: [1, 2] as [number, number],
    bombardKill: 0.12, // a marine's arrow that lands in a town kills someone this often
    maxRaids: 2, // ships a nation has raiding at once
    raidChancePerMonth: 0.35,
    raidReach: 110, // a ship raids towns at most this far from where it lies (and no further than its food allows)
    raidLandTiles: 10, // and lands its marines no further from the town
    raidTiles: 1, // raiders run this far a substep
    raidNear: 2.2,
    raidMaxSubsteps: 40,
    raidShare: 0.3, // of the town's stores they take, at most...
    raidCarryEach: 3, // ...what each can carry, and what the ship's hold takes
    // Marines ashore on a raid, as soldiers: at most this many months ashore, what each carries back, how near
    // a foe must be for them to turn and fight it, how close in they plunder, and how fast they strip the houses.
    raid: { months: 4, carryEach: 3, fightTiles: 1.5, lootTiles: 2.2, grabChance: 0.4, grabShare: 0.1, killChance: 0.03 },
  },
  // A town that breaks away from its nation: rebels for some years, then a kingdom in its own right.
  rebels: {
    years: 5, // years before other rulers recognise it; its ruler then takes a crown and founds a royal house
    reclaimShare: 1.5, // the old kingdom sends this many times its usual levy to take it back
    reclaimChancePerYear: 0.6, // and marches again, if at peace, this often
    warChanceAgainst: 0.06, // added to other neighbours' yearly chance of war on it
  },

  // Command: generals' traits, battle order, flanking and the shield wall.
  command: {
    goodChance: 0.7, // a new general's first trait is a gift this often (else a failing)
    secondTraitRank: 3, // at this many stars a general learns a second gift
    orderRank: 2, // from this many stars (less the traits' head start) a host draws up in battle order: riders on the wings
    shieldRank: 3, // ...and from this many, swordsmen and spearmen lock shields
    frontCone: 1.05, // radians either side of where a soldier faces that count as "in front" (60 degrees)
    rearCone: 2.1, // beyond this from the front (120 degrees) a blow comes from behind
    sideBonus: 0.3, // a blow from the side does this much more harm...
    rearBonus: 0.6, // ...and from behind, this much more
    shieldMelee: 0.5, // a locked shield wall takes this share of a blow from the front...
    shieldArrow: 0.35, // ...and of an arrow from the front
    shieldPace: 0.85, // and moves at this share of its pace, to keep the line
    shieldKnock: 1.6, // a shield wall drives back the men it strikes this much further
    flankTiles: 7, // riders in battle order look this far for an enemy already locked in a fight, to take him in the flank or rear
  },

  // Fish: scarce, and found in few places. Most of the sea is near empty; the fish gather on a handful of
  // fishing banks in the shallows off the coast. A town whose grounds take in a bank eats well, and is worth
  // fighting for; the rest of the coast gets the odd thin shoal.
  fish: {
    waterPerBank: 2200, // one fishing bank to about this many water tiles...
    minBanks: 4, // ...but at least this many in any world,
    maxBanks: 14, // and no more than this
    bankRadius: 2, // a bank covers the water this far round its middle
    bankCoast: 4, // a bank lies within this many tiles of land (the shallows)
    bankApart: 28, // and this far from any other bank
    bankShare: 0.5, // a bank holds shoals on about this share of its tiles at most
    bankRegrowPerMonth: 1, // shoals that come back to the banks each month (fished faster than this, a bank runs thin)
    bankMinFish: 120, // food in a bank shoal
    bankMaxFish: 260,
    openWaterPerShoal: 450, // out on the rest of the sea: one thin shoal to this many water tiles
    openSpawnPerMonth: 1,
    minFish: 20, // food in an open-sea shoal
    maxFish: 60,
    fishersPerShoal: 6, // fishers one shoal keeps busy
    bankWorth: 20, // a town that fishes a bank is worth this much more to a conqueror (and to settlers looking for land)
  },
  sea: {
    shipyardFishBonus: 0.6, // boats from a shipyard bring in this much more fish (and fish further out)
    besiegedFishShare: 0.4, // a besieged port's boats still bring in this share of the usual catch...
    blockadeTiles: 10, // ...unless enemy ships are this close
    fishReach: 3, // fishing grounds: water this far past the town's own land, in small boats...
    fishReachYard: 7, // ...and this far with a shipyard's bigger boats
    fishersPerWaterTile: 0.6, // each tile of water in reach keeps this many fishers busy (no more fish than the grounds hold)
    sailStepCost: 0.5, // a tile sailed counts this much toward how far settlers will go (a walked tile is 1)
  },

  // Town walls. For now towns fortify by size and age; later this will need technology.
  forts: {
    buildSafeTiles: 8, // no wall goes up (or is mended) with enemy soldiers this close to it
    palisadeHuts: 20, // a town this big raises a wooden palisade
    towerHuts: 45, // ...and watch towers at its corners
    stoneHuts: 95, // ...and replaces it with stone walls, once also this old:
    stoneAgeYears: 50,
    keepHuts: 140, // a capital this big builds a stone keep
    palisadeWoodPerTile: 4.8, // wood for each stretch of palisade (a ring of 3 round a town is 24 stretches)
    palisadeDownShare: 0.25, // share of a palisade's timber needed before work starts; the rest is paid as each stretch rises
    stoneWallPerTile: 8, // stone for each stretch when stone walls move out round a growing town
    expandMinOutside: 15, // a town thinks of moving its walls out once this many houses stand outside them...
    expandOutsideShare: 0.4, // ...and they are this share of the houses inside
    expandReserve: 1.5, // ...and only with this much more than the cost in store
    keepInnerChance: [0, 0.3, 0.65], // moving out, a town may keep its old wall as an inner wall (palisade, stone),
    // paying for the whole new outer wall instead of reusing the old one's timber and stone
    towerWood: 24, // watch towers on a palisade cost wood...
    towerStone: 32, // ...and on stone walls, stone
    stoneWallStone: 176, // stone a town uses to build its stone walls (needs Stone Walls)
    keepStone: 200, // ...and a keep (needs Castles)
    keepIron: 20,
    footingShare: 0.25, // a new stretch of wall starts this high (a ditch and footing), and is raised over time
    wallBuilderShare: 0.04, // share of a town's people at work on its walls
    palisadeHpPerBuilder: 8, // hit points of palisade one builder raises a month
    stoneHpPerBuilder: 3, // ...and of stone wall
    maxHpPerTileMonth: 12, // only so many can work on one stretch
    repairAfterMonths: 8, // battle damage is left this long after the last blow before anyone mends it
    palisadeHp: 40, // blows a stretch of palisade can take
    stoneHp: 160, // ...and of stone wall
    gateShare: 0.6, // gates are weaker than walls
    towerShare: 1.5, // towers are stronger
    gateSpacing: 8, // no two gates closer than this many tiles
    gateCallTiles: 1.6, // a gate opens when its own soldiers come this close
    gateEnemyTiles: 2.5, // ...but stays shut (or slams shut) with enemies this close
    gateOpenPerSubstep: 0.34, // gates take a few turns to swing open, and to close
    soldierWallDamage: 0.35, // a soldier's blow against a wall, times their usual damage
    ramAfterMonths: 2, // besiegers stuck at a wall this long build a battering ram
    siegeTowerAfterMonths: 4, // ...and, against stone walls, a siege tower
    ramDamage: 3, // each blow of a ram on a gate: a stone gate takes about a year of pounding
    siegeTowerDockSubsteps: 12, // a siege tower must stand at the wall this long (6 months) before its men are over
    engineTilesPerSubstep: 0.1, // engines are slow
    stoneCover: 0.5, // arrows shot at a defender on stone battlements miss this much more often
    palisadeCover: 0.3, // ...or behind the stakes of a palisade
    wallRangeBonus: 1.5, // archers on a wall shoot this much further
    wallHitBonus: 0.1, // ...and a little truer, from above
    fallHurt: 3, // a defender on a stretch of wall that is broken through falls and is hurt
    engineLingerSubsteps: 12, // a finished or stuck engine is left standing this long
  },

  // Empty towns: what is left standing, who gives up and leaves, and who moves back in.
  ruins: {
    takenGraceYears: 5, // a town lately taken does not give up on itself for this long
    crumbleYears: 60, // an empty town has fallen in completely after this long
    roomShare: 1.3, // newcomers patch up roofs for this many times their number
    staffShare: 1, // ...and run the workshops their numbers would call for
    fieldsBack: 1, // old fields brought back: one for every ten newcomers
    settlerPull: 1.5, // settlers looking for a site favour a ruin this much...
    buildingWorth: 4, // ...and more for what still stands there: each workshop or hall counts as this many houses...
    wallWorth: 0.5, // ...each stretch of wall this many
    settleNearShare: 0.4, // settlers will take over a ruin this much closer to other towns than they would settle fresh land
    hamletBelow: 15, // a town under this many people...
    hamletYears: 30, // ...for this many years in a row moves to a bigger town of its own nation nearby
    dwindleAfterYears: 2, // after this many hard years in a row, families start to leave each year...
    dwindleShare: 0.1, // ...this share of the town at first...
    dwindleSharePerYear: 0.05, // ...more each further hard year...
    dwindleMax: 0.3, // ...up to this
    tellLeavingFrom: 5, // the Chronicle notes it when at least this many leave
    hardYearsToLeave: 4, // the last few leave together once the town is down to...
    abandonBelow: 15, // ...this many people
    leaveMoodBelow: 25, // (a year this miserable counts as hard)
    sisterTiles: 80, // ...and a town of its own people this close to go to
  },

  // Spies: the price of seeing through the fog of war. A mission costs about what one sellsword's
  // hire does (25 coins), a few years' wages of a common soldier: cheap next to the war it can win or
  // spare, dear for a young realm. Only rulers with coin to spare send them.
  spies: {
    baseCoins: 12, // the spy's fee and bribes...
    coinsPerTile: 0.4, // ...and the road, per tile from the nearest town of the realm
    seaFactor: 1.5, // passage over the sea counts the road this much longer
    maxCoins: 40,
    keepTreasury: 80, // no spies sent if it would leave less than this in the treasury
    sendChance: { default: 0.6, wise: 0.9, cruel: 0.7, brave: 0.6, kind: 0.4, foolish: 0.25 } as Record<string, number>,
    tilesPerMonth: 6, // how fast a spy travels
    sight: 6, // a spy on the road sees this far round them (and finds towns the fog hid)
    staleYears: 4, // reports older than this are not trusted, and a new spy is sent
    surveyTiles: 14, // a spy reports on the towns of that people within this distance of where they went
    noise: 0.15, // reports are off by up to this share either way
    caughtChance: 0.15,
    caughtPerWall: 0.08, // per level of wall
    caughtKeep: 0.08,
    caughtWise: 0.1, // a wise ruler keeps a closer watch
    hangedChance: 0.6, // (for the Chronicle: hanged, or sent home in disgrace)
    grudgeYears: 6, // a people that caught a spy is quicker to war on the spy's people for this long
    // Every spy already out (on the road, or at work stirring up a town) makes the next one dearer:
    // good agents are few, and the more a ruler hires the more they ask.
    extraSpyCost: 0.35, // each spy out adds this share to the next one's price
    maxOut: 8, // (a hard ceiling, for safety: costs have long since made more unaffordable)
    // Agitators: spies sent to live in an enemy town and stir up its people against their rulers.
    agitate: {
      coins: 30, // on top of the usual mission price: bribes, drink and pamphlets for months
      months: 36, // how long they stay at most before coming home
      caughtPerMonth: 0.025, // each month, the chance they are found out (more with secret police)
      atWarChance: 0.5, // a ruler at war (or with a grudge) sends one into an enemy town this often a year...
      peaceChance: 0.1, // ...and in peace this often (cruel rulers twice as often, kind ones never)
      unrestFrom: 25, // only into a town this ripe for trouble: unrest, plus mood below 50, plus loyalty below 40
    },
  },

  // Frontier forts (see strongholds.ts): watch forts toward neighbours, supply forts toward far enemy towns.
  strongholds: {
    wood: 40, // to raise one, from the town that builds it...
    stone: 15,
    coins: 40, // ...and from the treasury
    keepTreasury: 120, // not built if it would leave less than this
    buildMonths: 8,
    upkeepCoins: 4, // a year, besides the garrison's pay (soldiers' wages)
    garrison: 6, // soldiers on its walls when fully manned
    maxPerCiv: 4,
    townsPerFort: 3, // one fort, and one more for every this many towns
    chancePerYear: { default: 0.25, wise: 0.35, brave: 0.3, cruel: 0.35, kind: 0.15, foolish: 0.1 } as Record<string, number>,
    minFromTown: 8, // at least this far from any town...
    maxFromTown: 30, // ...and no further than this from the town that builds it
    minApart: 15,
    sight: 16, // its lookouts and patrols see this far: armies marching past are spotted, and the fog lifts for its nation
    archerTiles: 6, // its archers shoot at enemies passing this close...
    foodCap: 60, // food it keeps for its garrison and armies passing
    resupplyBelow: 0.5, // its town sends a supply wagon when the store falls below this share of the cap...
    minWagonFood: 8, // ...if it can spare at least this much
    hungryLeaveChance: 0.35, // with the store empty, each month one of the garrison may slip away home
    homeKeepsYears: 0.75, // its town sends food only above this many years of its own
    stormTiles: 2.5, // enemies this close storm it...
    stormRatio: 2, // ...and take it when they outnumber the garrison this many times over
    shotsPerMan: 2, // each month each defender shoots this many arrows...
    shotDamage: 3, // ...for this much...
    hitChance: 0.6, // ...when it hits
    // Rebuilding the palisade in stone (needs Stone Walls): costs, months of work, and what it buys:
    // room for more soldiers, more shots from the walls, and harder to storm.
    stoneUpgrade: { stone: 40, coins: 30, months: 12, garrison: 10, shots: 1.5, holds: 1.75 },
  },

  // Unrest: what an unhappy or disloyal town does about it (see unrest.ts).
  unrest: {
    moodBelow: 40, // misery stirs unrest: per month, per point of mood below this...
    perMoodPoint: 0.12,
    loyaltyBelow: 35, // ...and disloyalty, per point of loyalty below this...
    perLoyaltyPoint: 0.08,
    perAgitator: 1.2, // ...and each foreign agitator at work in the town
    calm: 0.5, // it settles by this much a month on its own...
    happyAbove: 55, // ...and faster in good times: per point of mood above this...
    perHappyPoint: 0.06,
    perGuard: 0.08, // ...and with soldiers on guard in the town, each...
    guardCalmMax: 1.2, // ...up to this
    holdBackPerPoint: 0.004, // a restless town holds back this share of taxes and men per point of unrest...
    maxHoldBack: 0.4, // ...up to this
    agitatorMood: 3, // mood lost to each agitator's rumours...
    agitatorMoodMax: 8, // ...up to this
    agitatorCaughtMax: 0.15, // the most chance a month an agitator is found out, however many secret police
    minPeople: 30, // smaller places don't riot or rise
    riotFrom: 50, // past this a town may riot, each month...
    riotChance: 0.03,
    riotChanceMore: 0.12, // ...more the angrier it is
    riotKilled: 0.01, // up to about twice this share of the people killed
    riotFoodLost: 0.15,
    riotHousesBurned: 0.05,
    riotRelief: 12, // a riot lets off steam
    riseFrom: 75, // past this a town (not the capital) may rise up, each month...
    riseChance: 0.05,
    agitatedRise: 1.5, // ...more often with foreign agents egging it on
    crushedMood: 8, // a town whose rising was crushed is this much gloomier...
    rising: {
      share: 0.12, // rebels: this share of the people, times 0.5 + unrest/100
      armouryShare: 0.4, // they seize this share of what the town's levy would be armed with
      perAgitator: 0.15, // foreign agents bring money and arms: this much stronger each
      governorBonus: 0.3, // a governor leading them makes them this much stronger
      governorJoinsBelow: 30, // a governor joins a rising (and leads the new nation) in a town this disloyal
      garrisonTiles: 5, // the crown's soldiers this close fight for it
      watchShare: 0.5, // the town watch: this share of a levy, times loyalty/100
      maxMonths: 6, // street fighting still undecided after this long goes to whoever holds more of the town
      keepMen: 6, // the keep's guards turn out against a rising
      policeMen: 2, // and the secret police, per level of their house
      winnerLoss: 0.2, // share of the winning side killed
      loserLoss: 0.6, // share of the losing side killed
      housesBurned: 0.08,
      afterWin: 20, // unrest in the town once it is free
      afterCrushed: 30,
      crushedYears: 5, // ...for this long
      crushedLoyalty: 8,
    },
    patrol: {
      from: 25, // a town this restless puts soldiers on its streets...
      standDown: 12, // ...and sends them home once it has calmed below this
      share: 0.08, // how many: this share of the people, times unrest/50...
      min: 2,
      max: 24, // ...within these
      riotCut: 0.6, // a fully patrolled town riots this much less often
      calmEach: 0.1, // and each soldier on patrol calms it this much a month...
      calmMax: 1.5, // ...up to this
      minPeople: 10, // even a village keeps a watch, if it has the people
      disloyalBelow: 45, // a disloyal town is watched too: it counts as this much unrest per point of loyalty below this...
      disloyalWeight: 2, // ...times this
    },
    police: {
      maxLevel: 3,
      coinsPerLevel: 8, // a year, from the treasury, per level of each town's secret police house
      catchPerLevel: 0.05, // added to the chance a spy is caught in the town, per level...
      spyCaughtMax: 0.45, // ...but no spy is ever caught more often than this: most still get away
      agitatorCatchPerLevel: 0.03, // added to an agitator's monthly chance of being found out
      calmPerLevel: 0.5, // unrest calmed a month, per level
      moodPerLevel: 2, // mood lost to the fear of informers, per level
    },
  },

  // Outlaws who take over an empty town: a lawless town, shunned until it proves itself.
  outlaws: {
    takeRuinRogues: 10, // a camp this big moves into an empty town...
    takeRuinTiles: 25, // ...this close
    stigmaStart: 100,
    stigmaDecayPerYear: 2.5, // about forty years to be thought of as a lawful realm
    noTradeAbove: 40, // other peoples will not trade with it while its name is this black
    lawfulBelow: 40, // below this the Chronicle says others have begun to deal with it
    warPerStigma: 0.0008, // added to a neighbour's yearly chance of war on it, per point
  },

  // Town watches: a few armed townsfolk walking a round of the outskirts, fields and work camps.
  /** The royal guard, and the royal family's travels round their towns. */
  storage: {
    // Stores must keep up with the town. Without them, goods and food can be kept for only so many
    // people; each storehouse level (a warehouse counts as two) and each granary level adds room for more.
    goodsPeopleFree: 120, // the town's sheds and lofts keep goods for this many people...
    goodsPeoplePerLevel: 150, // ...and each storehouse level for this many more
    foodPeopleFree: 120, // cellars and lofts keep food for this many people...
    foodPeoplePerLevel: 150, // ...and each granary level for this many more
    maxLevel: 10, // storehouses and granaries can be enlarged this far
    fullAt: 0.85, // a town this close to what its stores serve builds more
    siegeYears: 1, // a town that fears war (or has walls to hold) fills its granaries this many years deeper against a siege
    bonusLevels: 3, // only the first levels make goods keep longer or hold more each; past them they only add room
  },
  nav: {
    buildingCost: 40, // stepping onto a house or hall: only when there is no way round at all
    roadCost: 0.7, // a worn track is easier going...
    pavedCost: 0.55, // ...and a paved road easiest
    foreignLandCost: 4, // an army on the march keeps off the land of towns not in the fight...
    underWallsCost: 40, // ...and well clear of their walls
    wallKeepTiles: 6, // how far from walls an army keeps, if it can: past bowshot (archers and towers reach 4.5, crossbows 3.5)
    laneTiles: 0.2, // walkers keep this far to the right of the way, so people pass each other
    maxNodes: 40000,
    cacheSize: 3000,
  },
  royals: {
    startGuards: 5, // every nation starts with this many guards
    maxGuards: 30,
    peoplePerGuard: 120, // a nation wants a guard for every this many people, past the first few
    guardCoins: 40, // what training one costs the treasury...
    guardMetal: 3, // ...and the steel (or iron) for their kit, from the capital
    treasuryReserve: 3, // only with this many times the cost in the treasury
    trainPerYear: 2,
    guardHp: 20, // a guard's hit points, before armour
    guardXp: 40, // they fight like seasoned veterans
    guardsPerRoyal: 4, // the most that go to war at each royal's side
    guardTiles: 2.5, // they fight only what comes this close to their charge, and keep within it
    guardNear: 0.4, // (drawing) guards take up posts this far from their royal...
    guardRoam: 0.3, // ...out to this much further
    guardWalk: 0.35, // tiles a second a guard strolls between posts (they jog when left behind)
    playPeriodSeconds: 50, // (drawing) a royal child's day out and in: out of doors a quarter of it
    rulerTourChance: 0.35, // chance a year the ruler sets out to visit a town (in peacetime)
    familyTourChance: 0.15, // ...and the consort, and each grown heir
    tourTiles: 60, // towns further than this from the capital aren't visited
    revisitYears: 4, // a town visited lately waits its turn
    escort: 2, // guards that ride with a royal...
    escortDanger: 5, // ...or this many with outlaws about
    dangerTiles: 25,
    tilesPerMonth: 2,
    sightTiles: 6, // a royal party sees trouble this far off...
    catchTiles: 1.5, // ...and is caught when it comes this close
    guardPower: 3, // a royal guard is worth this many outlaws or common soldiers
    fleeSpeed: 1.4, // a party running for safety goes this much faster
    shelterMonths: 2, // and waits this long behind walls before setting out again
    stayMonths: 3,
    visitYears: 2, // a visit lifts a town this long
    visitLoyalty: 10, // loyalty won by the ruler's visit (less for the family's)
    visitMood: 8,
    visitWork: 0.1, // the town works this much harder while the visit is fresh
    visitFavour: 4, // the governor's favour won (each point is a point of the town's loyalty)
    maxFavour: 10,
    favourFadePerYear: 1,
  },
  patrols: {
    men: 2, // walk each round...
    extraManFrom: 200, // ...one more from a town this big (and one more with barracks)
    minPeople: 40, // towns smaller than this keep no watch
    alwaysFrom: 120, // from this size a town keeps a watch anyway; smaller ones only with outlaws near
    outlawTiles: 30, // outlaw camps this close make a town keep a watch
    dutyMonths: 12, // months of wages paid up front for a watch
    beatTurns: 0.45, // a watch walks this share of the way round the town, then back
    restMonths: 4, // months before the next watch goes out
    wagePerManMonth: 0.15, // coins, paid up front from the town's purse
    tilesPerMonth: 3.5,
    raidGuard: 0.35, // a watch out on its round makes an outlaw raid this much more likely to be driven off
  },

  // A siege of a walled town. The besiegers do not throw themselves at the walls: they camp out of bowshot,
  // ring the town with their own palisade so nothing gets in, build rams and siege towers (and catapults,
  // once they know how), and only then storm, through a breach or over the wall.
  siege: {
    starveFloor: 8, // hunger alone never takes a besieged town below this many people
    // A town that opens its gates: some townsfolk try to slip away first (soldiers outside run them down), the
    // war waits this long for the army to march in, and the gates shut again if no army is there this long.
    yielding: { fleeShare: 0.12, graceMonths: 12, reopenMonths: 6 },
    safeTiles: 6, // besiegers keep this far outside the walls until they storm (wall archers reach 4.5, crossbows 5, towers 4.5)
    linesWorkPerTile: 0.6, // soldier-months to raise one tile of the siege palisade round the town
    engineShare: 0.4, // share of the besiegers' work that goes on engines (the rest digs the lines)
    ramWork: 30, // soldier-months to build a battering ram
    towerWork: 60, // ...a siege tower
    catapultWork: 30, // ...a catapult (needs the Catapults tech)
    maxRams: 1,
    maxTowers: 2,
    maxCatapults: 2,
    catapultRange: 7, // catapults lob stones from this far: beyond the archers on the walls
    catapultHit: 0.55,
    catapultDamage: [10, 16] as [number, number],
    stormOutnumber: 4, // with this many times the defenders, they storm at once with ladders
    maxInvestMonths: 24, // after this long, they storm with whatever they have...
    surrenderShare: 0.3, // a besieged town only thinks of terms when it is down to this share of its people...
    surrenderShareRelief: 0.15, // ...or this, holding on, when a relief army is on the way
    surrenderStarveMonths: 6, // ...or after this many months without food...
    surrenderStarveRelief: 10, // ...or this many with help coming
    hopelessRatio: 0.35, // ...and only when its defenders are fewer than this share of the besiegers (victory all but impossible)
    yieldChance: 0.3, // even then, each month it gives in only with this chance...
    levelSteadies: 0.35, // ...divided by (1 + this x the garrison's average rank): veterans hold on far longer
    lastStand: {
      starveMonths: 3, // a garrison starving this many months, with no help coming, may charge out in a final stand (an unyielding one does)...
      chance: 0.2, // ...each month with this chance, more for each month longer it starves
      fury: 1.3, // men with nothing left to lose hit this much harder (and never run)
      maxMonths: 36, // a stand that has not ended by then is over (it takes months to reach the siege lines)
    },
    reliefShare: 0.14, // most of its towns' people a nation will call up to relieve a besieged town
    reliefOutnumber: 1.3, // the relief army it aims to send, against the besiegers' numbers
    reliefOdds: 0.8, // a ruler won't send men to certain death: needs at least this share of the besiegers' numbers
    reliefWorthShare: 0.06, // a town worth saving holds at least this share of the nation's people...
    reliefWorthPeople: 150, // ...or at least this many people
    reliefReviewMonths: 6, // how often the ruler weighs it again while the siege goes on
    tiredStormRatio: 1.5, // ...if they outnumber the garrison this much
    breachStormRatio: 0.6, // through a breach they storm even somewhat outnumbered
    engineStormRatio: 0.9, // with rams and towers ready, nearly even numbers will do
  },

  // How towns are laid out on the map (drawing only).
  town: {
    hutsPerHouse: 1, // one house is drawn for each of the sim's huts
    blockLots: 2, // houses per side of a block; a street runs between blocks
    maxRadius: 18, // a town never spreads further than this many tiles from its square
    ruinMonths: 36, // burned houses leave ruins on the map this long
  },

  // The camera: steep and far when zoomed out, low and close when zoomed in.
  camera: {
    fovDeg: 38, // field of view, top to bottom
    pitchFarDeg: 58, // how steeply it looks down when zoomed right out
    pitchNearDeg: 24, // ...and when zoomed right in (low, toward the horizon)
    lowFromTilePx: 12, // the camera starts to swoop low past this zoom
    minPitchDeg: 12, // dragging can't tilt it flatter than this
    maxPitchDeg: 80, // ...or steeper than this
    tiltPerPixel: 0.005, // right-drag up and down tilts the view this much per pixel
  },

  // Haze and sky (drawing only).
  atmosphere: {
    snow: false, // whiten the land, trees and roofs in winter (off for now: too distracting)
    dayHaze: '#c9d6e0', // the sky and distant haze by day
    nightSky: '#141c30', // ...and by night
    fogNear: 1.6, // haze starts this many camera-distances away when zoomed in low
    fogFar: 6, // ...and hides everything by this far
  },

  voxel: {
    hutScale: 1.5, // how big houses are drawn (1 = about half a tile wide)
    pixelSize: 1, // 1 = full sharpness; 2 or more draws the 3D view chunkier, like pixel art
    figureTiles: 0.28, // height of a grown-up figure, in tiles, when zoomed in
    landHeight: 1, // height of ordinary land, in tiles
    mountainExtra: 1.1, // mountains rise up to this much higher
    waterHeight: 0.55,
    maxCubes: 200000, // limit on blocks drawn for huts and people each frame
    detailFromTilePx: 9, // closer than this, houses are drawn in full detail
  },

  battles: {
    groupTiles: 8, // fighters closer than this to each other count as one battle
    lingerMonths: 4, // a battle's icon stays this long after the last blow
    badgePx: 17, // radius of the crossed-swords badge on screen
    lootBadgeMonths: 6, // a looted or sacked town shows a fire badge this many months
    riotBadgeMonths: 4, // a town that rioted shows a shaking pitchfork and flames this many months
    risingBadgeMonths: 10, // ...and one whose people rose in revolt, this many
    captureBadgeMonths: 6, // a captured town shows a breaking-shield badge this many months
    watchTilePx: 70, // how close "Watch" zooms in
    flySeconds: 1.1, // how long the camera takes to fly there
  },
  notables: {
    // Famous people: a master builder, a great scholar, merchant, healer, artist or explorer.
    builderSpeed: 0.3, // a master builder's town builds this much faster
    scholarStudy: 0.15, // each great scholar (up to 2) adds this to the nation's learning
    healerPlague: 0.5, // a healer's town suffers this share of plague deaths
    artistMood: 5, // mood an artist brings
    explorerProspect: 1.6, // prospectors find ore this much more often
    merchantCoins: 20, // coins a merchant brings home each year...
    merchantCoinsPerPerson: 0.15, // ...plus this per townsperson
    minTownPeople: 60, // only towns this big bring forth the famous
    maxPerNation: 3,
    chancePer1000People: 0.12, // yearly chance of someone rising, per 1000 people in such towns
    maxChance: 0.35,
    yearsActive: [12, 30] as [number, number],
  },
  seasons: {
    // Share of a year's average food each month gives, January first (averages 1).
    food: [0.25, 0.25, 0.8, 0.8, 0.8, 1.2, 1.2, 1.2, 1.75, 1.75, 1.75, 0.25],
    harshSpring: 0.25, // a harsh winter runs on into March
    harshWinterFood: 0.5, // and winter fields give this share of usual
    harshChancePerYear: 0.07,
    firewood: false, // off for now: houses burn no firewood in winter (to be balanced later)
    heatWoodPerHouse: 0.025, // wood a house burns each winter month
    harshHeat: 1.6, // more in a harsh winter
    coldDeathsPerMonth: 0.0015, // share of a town lost each month with no firewood at all
    coldMood: 5,
  },
  disasters: {
    floodChancePerYear: 0.04, // per town within 3 tiles of water
    floodDamage: [20, 50] as [number, number],
    floodFoodLoss: 0.3,
    floodDeaths: 0.01,
    droughtChancePerYear: 0.06,
    droughtRadius: 6,
    droughtYears: [1, 3] as [number, number],
    quakeChancePerYear: 0.03, // anywhere on the map
    quakeTiles: 4, // a town this near mountains can be shaken
    quakeRadius: 8,
    quakeHouseShare: 0.35,
    quakeDamage: [30, 80] as [number, number],
    quakeFireChance: 0.15,
    quakeWallShare: 0.25,
    quakeDeaths: 0.02,
  },
  // Rankings in the Reports: each category scored 0-100 against the world's leader, then weighed into overall power.
  rankings: {
    weights: { tech: 0.25, military: 0.3, wealth: 0.25, realm: 0.2 } as Record<'tech' | 'military' | 'wealth' | 'realm', number>,
    sqrtScale: ['wealth', 'realm'] as string[], // scored on a square-root scale, so one hoard doesn't flatten the rest
    military: {
      reserveShare: 0.8, // a levy not yet raised counts for this much of its strength (it must be called up, fed and paid)
      warshipWorth: 12, // one warship, in bare spearmen (its marines, archers and the sea it holds)
      wallWorth: [0, 15, 45] as number[], // a ring of walls by level (palisade, stone), in spearmen; towers add 30%
      keepWorth: 20,
      mercShare: 0.5, // sellswords the treasury could hire count for this much (they must be found and paid)
      mercCap: 60,
    },
    wealth: { incomeYears: 10 }, // a nation's yearly coin income counts this many times over
    realm: { perTown: 40, perTile: 0.5 }, // each town counts as this many people, each tile of land as this many
  },

  planner: {
    // What towns save up for, and when they feel unsafe.
    frightYears: 10, // a town that saw soldiers or raiders close by feels unsafe this long
    neighbourTiles: 30, // a foreign town this close is a threat
    banditTiles: 20, // so is an outlaw camp
    wallSoonShare: 0.75, // a town starts saving for walls at this share of the size that raises them
    scaredWallShare: 0.5, // a threatened town walls itself in at this share of the usual size
    capShare: 0.8, // a goal never holds back more than this share of what the store can take
  },
};
