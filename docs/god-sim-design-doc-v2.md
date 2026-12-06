# God Sim — Design Doc for Claude Code (v2)

> **For Claude Code:** Build only v0.1 below, in the milestone order given. Do not add features from the Out of scope list. Keep the simulation separate from rendering, keep all tuning numbers in one config file, and stop when the acceptance criteria pass. **Before writing any `render/` code, check the Art direction section. If it still says PENDING, stop and ask Jason which direction he chose.** Do not pick one yourself.

## What changed from v1

- **Population model.** v1 simulated every person as an agent, capped at 800. v2 is a hybrid. Ordinary people are numbers per settlement. Notable people (rulers, heirs, governors, generals, scholars, rebel leaders) are full characters who drive the crowd. Civilizations now reach thousands of people. The world can hold a few hundred thousand.
- **Visibility.** People are drawn as little walking figures at every zoom. Zoomed out, each figure stands for many people (a representative sample). Zoomed in on a settlement, every person is drawn. Notables are always drawn and highlighted.
- **Age gates** are rescaled for the new population sizes. The v1 Medieval gate (900 people) was barely reachable with 800 agents, and Industrial and Modern were impossible.
- **Chronicle, inspect panels, performance budget, acceptance criteria and build order** are updated to match.
- **World start.** A new game opens on a randomly generated world. The player starts civilizations by dropping small bands of people, who wander briefly, pick a site, build huts and grow from there (WorldBox-style). Painting terrain is kept as an optional tool.
- **Biomes.** World generation now produces biomes (grassland, forest, jungle, desert, steppe, tundra, swamp, hills, mountains) plus rivers and lakes. Biomes set how much food a place gives, how many people it can hold, how fast they grow and how they get sick.
- **Wildlife and Spawn Animals.** Animal herds live on the map as numbers per area, feed hunters and can be hunted out. A new god power, Spawn Animals, adds herds. That makes 9 god powers.
- **Unchanged:** the three Identity Pillars, Godot 4, the sim / render split, `config.gd`, the god powers and the Out of scope list.

## Vision

A top-down sandbox god game. A new world is generated at random. The player drops a few small bands of Stone Age people onto it, then watches them settle, build their first huts, grow, learn technology, build, expand, fight, rebel, and sometimes die out — entirely on their own. The player is never a ruler. They are a god in the background who can bless, feed, or punish the world and then live with the consequences.

This is not fantasy. No elves, orcs, or magic. One human species, realistic history: Stone Age → Bronze Age → Iron / Classical Age → Medieval Age → Industrial Age → Modern Age → and beyond.

History is made by crowds and by the people who lead them. The world simulates thousands of ordinary people as populations with moods, hunger and loyalties. A much smaller cast of named people (kings, heirs, generals, inventors, rebels) make the decisions that change history, and their choices push the crowd. Zoom in on any town and you see its people living their lives, with the notable ones highlighted.

**The pitch in one line:** Watch human history happen, read about it, and watch empires fall.

**Why this can work:** WorldBox proved the demand — same core idea, $19.99 on Steam, Early Access since 2 December 2021, Overwhelmingly Positive with about 30,000 reviews. It was not vibe-coded. Maxim Karpenko started it as a tiny Flash prototype in 2011–2012 and iterated for a decade before Steam. Lesson: ship the smallest watchable simulation first, then layer systems for years if it earns it.

**How this game differs:** It is built on the three Identity Pillars below. Everything else — the undo / snapshot system from day one, light goals so watching has payoff, simple legible rules, named characters who drive history — supports those three. If a feature does not serve a pillar, it does not ship.

## Identity pillars — what makes this not a WorldBox copy

These three pillars are locked. They are the game's identity, its Steam pitch, and the test for every future feature. Do not dilute them, do not make them optional DLC ideas, and do not ship a version that treats any of them as a minor system.

### 1. Full era progression

Civilizations advance through the whole arc of human history: Stone Age → Bronze Age → Iron / Classical Age → Medieval Age → Industrial Age → Modern Age → and beyond (Information Age and future ages as the endgame frontier).

This is the most-requested feature WorldBox refuses to build — its civilizations stay in a permanent fantasy-medieval stasis. Here, era is the main progression. Each era changes what a civilization looks like, how it farms and fights, how big it can get, and how it can fall. A civilization is defined by how far it has climbed, and by whether it can hold together once it gets there.

Design rules:
- Eras are per-civilization, not global, so different eras coexist and collide on the same map.
- Advancing an era is a major, visible, Chronicle-worthy event — new buildings, new jobs, new weapons, new city density.
- No era is just a stat bonus. Each era must unlock at least one new system, one new visual identity, and one new vulnerability.
- v0.1 implements through Medieval (see Ages). Industrial, Modern, and beyond are locked design targets in the roadmap, not cut features — build the age system so adding them is data and unlocks, not a rewrite.

### 2. The Chronicle

The game automatically writes a readable history as it plays. Not a debug log. Not a list of notifications. A history you can open, read start to finish, and share.

The Chronicle names names: kings and queens, dynasties that rise and are overthrown, great inventors tied to era advances, generals, rebels, and traitors. It records wars and why they started, betrayals and succession crises, plagues, god interventions, golden ages, and the fall of empires — in short narrative entries, in chronological order, in plain readable prose generated from simulation events.

Design rules:
- Every major simulation event must feed the Chronicle with who, where, when (in-game year and era), and a cause the player can understand.
- **The named actors in the Chronicle are notable characters.** Ordinary people appear as places and counts ("the farmers of Ostra", "4,200 dead of plague"), never as individuals. Any event that changes history should have a notable attached as its cause, its leader, or its victim.
- People who matter get names and continuity: a ruler reigns, founds a dynasty, dies, and is succeeded — the Chronicle tracks the line, not just the civilization.
- Inventions and era advances are attributed: a named scholar, ruler or civilization is credited, so progress has authors.
- Causes come from a notable's traits and goal plus the crowd's state ("Governor Ashkel the Cruel, hated by a starving city, was overthrown by the rebel Tamsin").
- The Chronicle is exportable / shareable as text. A finished (or collapsed) world should produce a history worth sending to someone else — that shareable story is the marketing loop.
- If an event is not worth a Chronicle entry, question whether it is worth simulating.

### 3. Collapse cycles

Empires rise, overextend, and fall. Collapse is not a lose condition or a rare accident — it is a core mechanic and the engine of the late game.

Large, old, or fast-expanding civilizations accumulate strain: overextended borders, starving frontier settlements, unhappy conquered peoples, succession disputes, ambitious generals, and armies stretched thin. Strain produces rebellions, civil wars, breakaway successor states, and — when a great power shatters — dark ages: periods where population, trade, and even era progress regress locally before successor states pick up the pieces, inherit part of the old civilization's territory, culture, and technology, and start the cycle again.

Design rules:
- Growth must create its own counter-pressure. The bigger and older an empire gets, the harder it is to hold together. No civilization is permanently stable.
- Collapse is usually partial before it is total: provinces rebel, dynasties split, capitals fall, successor states form. Total extinction is the end of a cycle, not the only form of it.
- Collapse needs both a crowd and a leader: unhappy settlements create the pressure, and a notable (rebel leader, rival heir, disloyal general or governor) turns it into a rebellion, coup or civil war.
- Successor states are new civilizations with a lineage link to the parent — the Chronicle records them as heirs, rebels, or usurpers, and they may start at a lower era than the parent at its peak.
- Dark ages are real regression, not just a label: lost settlements, lost population, and in severe cases a civilization dropping an era, until recovery begins.
- This is why the late game never stagnates the way WorldBox's does: even a dominant Modern empire can fracture, and a fractured world generates new history. The map should never settle into a permanent winner.

**Together:** Era progression gives history a direction, the Chronicle gives it a story, and collapse cycles give it a rhythm — rise, peak, fall, renewal. Remove any one and this becomes a WorldBox copy. With all three, it is a different game.

## Core loop

1. **Create** — A new game starts on a randomly generated island map (new seed each time, Regenerate button to reroll). Painting land, water, forest and mountains is optional, for players who want to shape the world first.
2. **Drop people** — Drop small bands of people anywhere on land, at the start or at any later time. Each band wanders a short way, picks a site, builds huts and becomes a new civilization led by its founding chief. A band dropped inside an existing civilization's border joins that settlement instead.
3. **Watch** — Time runs on its own. Settlements gather, farm, grow, research, expand, and form borders. Named leaders rise, scheme, and die. Zoom in on any town to watch its people.
4. **Intervene** — Use god powers on a brush: drop food, bless, rain, storm, drought, earthquake, plague, meteor.
5. **Remember** — Every major event is written to the Chronicle as readable history: foundings, named rulers and dynasties, inventions and age advances, wars, betrayals, rebellions, civil wars, collapses, dark ages, successor states, and every god intervention, with the in-game year and era. The player can read the world's history at any time and export it when a world ends.

If the player does nothing for 30 in-game years, the world must still change in interesting ways. That is the game.

## MVP scope — v0.1 only

**In scope**

- One map size: 128 × 128 tiles, top-down, readability over detail. Map size lives in `config.gd`.
- Biome-based world generation with rivers and lakes (see World generation and biomes).
- Random world generation on start, with an optional terrain brush.
- A Drop People tool (separate from the 9 god powers) with brush sizes small / medium / large = 10 / 25 / 50 people. Up to 8 civilizations alive at once in v0.1 (cap in `config.gd`); when the cap is reached, new drops join the nearest civilization or are refused with a message.
- Civilizations each with a name, color, capital, population, food stock, current age, and ruler.
- **Ordinary people as numbers.** Each settlement stores its people as a population with aggregate state (see Population model). Target: civilizations of 1,000–15,000 people in v0.1, world total up to 100,000.
- **Notable people as characters.** Rulers, heirs, governors, generals, scholars and rebel leaders, each with a name, traits, goal, loyalty and relationships. Cap: 60 alive per civilization, 300 world-wide in v0.1.
- **Figures at every zoom.** Zoomed out, each settlement shows a sample of walking figures (one per many people), with armies as marching columns. Zoomed in on one settlement, every person is drawn. Notables are always drawn and highlighted. See Rendering.
- Settlements that found new hamlets when crowded, build houses and farms automatically, and claim a visible colored border.
- War, rebellion, and collapse using the simple rules in Simulation systems below.
- 9 god powers, pause / 1× / 3× speed, save / load one world to disk via Godot's `user://` path (works the same on web and desktop), Chronicle panel, and a snapshot button (restore the world to 10 in-game years ago).

**Out of scope — do not build in v0.1**

Religion, trade routes, diplomacy screens, alliances, navies, individual family trees / genealogy beyond the ruler / dynasty line the Chronicle needs, languages, mod support, multiplayer, sound design beyond simple clicks, and any monetization. Ages past Medieval are not out of scope for the game — Industrial, Modern, and beyond are Pillar 1 roadmap targets, locked in `ROADMAP.md` — they are only out of scope for the v0.1 build. List the rest in a `ROADMAP.md` stub only.

## World generation and biomes

Every new game generates a random world from a seed. The same seed always produces the same world, so a world can be shared by its seed. Painting is optional and uses the same biomes.

### How the map is generated

1. **Height:** Noise (Godot's `FastNoiseLite`) plus an island falloff gives land, coast, hills and mountains.
2. **Temperature:** Colder toward the top and bottom of the map and at higher altitude.
3. **Moisture:** Noise, wetter near coasts and rivers, drier behind mountain ranges.
4. **Rivers and lakes:** A handful of rivers start in the mountains and run downhill to the sea. Low basins become lakes. Rivers are tile features, not a separate water simulation.
5. **Biome:** Each land tile takes a biome from its temperature and moisture (a simple lookup table in `config.gd`), with hills and mountains set by height.

All thresholds, noise settings and the biome lookup table live in `config.gd`.

### Biomes in v0.1

Water tiles: deep water, shallow water, beach, river, lake. Land biomes:

| Biome | Gathering food | Farm food (Bronze+) | Housing | Health | Movement / war | Notes |
|---|---|---|---|---|---|---|
| Grassland | Medium | High | High | Normal | Open | Best all-round farmland |
| Temperate forest | High | Medium (after clearing) | Medium | Normal | Slow, good for defenders | Wood for building |
| Jungle | High | Low | Low | Disease risk high | Slow | Rich early, poor for big cities |
| Steppe | Medium (hunting) | Low | Medium | Normal | Fast, open | Good for raiders and wide borders |
| Desert | Very low | Very low, High beside a river | Low | Normal | Slow, harsh | Empty unless a river runs through it |
| Tundra | Low | None | Low | Cold deaths in famine | Slow | Hard edge of the world |
| Swamp | Medium | Low | Low | Disease risk high | Very slow | Natural barrier |
| Hills | Low | Low | Medium | Normal | Slow, strong defense | Stone, later metal |
| Mountains | None | None | None | — | Impassable except passes | Borders and barriers |
| Snow peaks | None | None | None | — | Impassable | Decoration and borders |

Fresh water (river or lake next to a settlement) gives a food and growth bonus in every biome.

### How biomes affect the simulation

- **Food:** A settlement's food output is the sum of the tiles in its working radius, using the gathering value in Stone Age and the farm value once farms unlock.
- **Housing and size:** The biome multiplies the settlement's housing cap, so grassland and river valleys grow cities while jungle, desert and tundra stay small.
- **Growth and health:** Jungle and swamp raise the chance and spread of plague. Tundra raises deaths in a famine.
- **War:** Movement costs and defense bonuses come from the biome. Mountains and swamps shape borders and frontiers.
- **Look:** Settlements and huts use the local biome's materials in settlement view (wood in forest, mud brick in desert, stone in hills), within whichever art direction is chosen.
- **Chronicle:** Biomes give places character in the history ("the river kingdoms of the south", "the steppe raiders").

### Wildlife

Animals use the same idea as people: numbers, not individuals.

- **Herds as numbers:** Each map region (an 8 × 8 tile block, size in `config.gd`) stores a herd count for the animal native to its main biome: deer in forest, bison on grassland and steppe, goats in hills, boar in jungle and swamp, caribou in tundra, wild cattle beside rivers. Desert and mountains hold almost none.
- **Natural growth:** Herds grow toward a biome-set carrying capacity and slowly spread into nearby regions of the same kind.
- **Hunting:** In Stone Age, part of a settlement's gathering food comes from the herds in its working radius, and hunting reduces them. Overhunting empties a region, which cuts food and can push a band or village to move or starve. Once farms unlock, hunting matters less.
- **Visible:** Zoomed in, herds near the viewed settlement show as animal figures with simple grazing and fleeing routines, spawned from the numbers like people. Zoomed out, herds are drawn as a sample of animal figures, like people.
- **Chronicle:** Only big moments get entries: a herd hunted out causing famine, or a god sending animals to a starving people.

### Roadmap, not v0.1

Seasons and yearly weather, biomes that change over time (deforestation, desertification, Industrial pollution), mineral deposits (copper, tin, iron) as requirements for an age, predators that attack people, domestication and herding, biome-specific cultures, map size options and continent or archipelago presets. Add these to `ROADMAP.md`.

## Population model — crowds and notables

This is the core of v2. Two layers, one simulation.

### Layer 1: ordinary people (numbers)

Each settlement holds one record. No ordinary person exists as an object in `sim/`.

| Field | Meaning |
|---|---|
| `population` | Total people |
| `age_split` | Children / adults / elders as three counts (adults work, fight and have children) |
| `food_stock`, `food_rate` | Stored food and yearly surplus or deficit |
| `job_mix` | Share of adults in food (gatherer / farmer), builder, soldier |
| `mood` | 0–100. From food, recent deaths, war, god powers and notables |
| `loyalty` | 0–100, toward the civilization's ruler. From mood, ruler legitimacy, governor, conquest history |
| `unrest` | 0–100. Rises when mood and loyalty are both low. Fuel for rebellion |
| `skill` | 0–1. Average craft and learning. Raises food and build output and research speed. Grows slowly with stability and scholars |
| `sickness` | Share of people currently sick (for plague) |
| `housing_cap` | Set by buildings and age |

Births, deaths, starvation, plague and battle losses change these numbers with simple rates from `config.gd`. Every number has a short plain-language reason the inspect panel can show ("Mood falling: food deficit, war losses").

### Layer 2: notable people (characters)

Notables are full objects in `sim/`, stored as plain data (not Nodes).

| Field | Meaning |
|---|---|
| `name`, `dynasty` | Name, plus dynasty for rulers and heirs |
| `role` | Ruler, heir, governor, general, scholar or rebel leader |
| `age`, `alive` | They age and die (old age, battle, plague, execution, god powers) |
| `home` | The settlement they live in. Their figure appears there in settlement view |
| `traits` | Two from a small list: ambitious, loyal, cruel, just, brilliant, charismatic, cowardly, greedy, cautious, reckless |
| `competence` | 0–1. How well they do their role |
| `influence` | 0–100. How strongly they move the crowd. Grows with success and fame |
| `loyalty` | 0–100, toward their ruler (rulers: toward their own dynasty) |
| `goal` | One current goal: serve, seize power, rebel, defect, invent, conquer, expand |
| `relations` | Up to 3 named links: kin, friend or rival, each with a strength |

Notables re-pick their goal on a staggered schedule (every 6–12 ticks each). Goal choice is a simple weighted score from traits, loyalty, ambition and the state of the crowd around them. Weights live in `config.gd`. No scripted storylines.

### How notables move the crowd

Each notable affects the settlements within their reach: their home settlement, the province they govern, or the whole civilization for a ruler.

| Role | Effect on the crowd |
|---|---|
| Ruler | Sets civilization-wide loyalty and strain modifiers from traits and legitimacy (just: +loyalty; cruel: −mood, +order; greedy: −food). A weak or illegitimate ruler raises strain everywhere. Dies → succession |
| Heir | Carries legitimacy. Two heirs with rival claims, or no adult heir, can cause a succession crisis |
| Governor | Multiplies their settlement's food and build output by competence. Traits shift mood. A disloyal, ambitious governor can declare their province independent |
| General | Multiplies army strength by competence. Leads armies. A disloyal, ambitious general with an army can attempt a coup |
| Scholar | Raises skill in their home settlement and speeds age advance (shortens the years gate). Credited with inventions and age advances |
| Rebel leader | Raises unrest in their reach by charisma × grievance. Leads uprisings. Wins → becomes ruler of a new civilization |

### How the crowd creates notables

Notables come out of the crowd when conditions call for one. Each year, each settlement rolls for promotions, with chances in `config.gd`:

- A new settlement gets a governor.
- A civilization at war gets a general if it has fewer than its cap.
- A stable settlement with food surplus and high skill can produce a scholar.
- A settlement with high unrest and a grievance (starving, conquered, a cruel governor, recent defeat) can produce a rebel leader. The grievance becomes the cause in the Chronicle.
- Rulers have heirs (the dynasty line only, not full family trees).

When a role is needed and the cap is hit, the lowest-influence notable of that civilization retires from the record (dies quietly or fades out without a Chronicle entry).

### Founding bands — how civilizations start

A dropped band is the smallest form of a civilization. It uses the same two layers as everything else, so no special case is needed later.

- **On drop:** `sim/` creates a band record (a settlement with no fixed site yet) holding the people as numbers: population, age split (mostly adults), a small food stock, and mood. The band's leader is created as a notable: its founding chief, who becomes the civilization's first ruler and starts its dynasty. Bands of 25 or more also get one more notable, an elder or rival with their own traits and goal, so the first succession or betrayal has someone in it.
- **Wandering:** For up to 2 in-game years, the band moves toward the best nearby site (scored on the biome's food values, fresh water and distance to other civilizations, so bands favor river valleys and grassland and avoid desert and tundra). Its people show as a small group of figures walking together, with the chief highlighted.
- **Founding:** At the chosen site the band becomes a settlement and a civilization (name, color, border). Builders put up huts one by one, so zoomed in you see a camp turn into a village. Housing cap starts at the huts built. The founding is the civilization's first Chronicle entry ("In the year 3, Chief Orra led 25 people to the river mouth and founded Orrask").
- **Too few people:** A band below the minimum founding size (default 6) cannot found a settlement. It keeps wandering, joins the nearest band or settlement, or dies out.
- **Dropping later:** A band dropped inside a civilization's border adds its people to the nearest settlement as numbers. Its chief is not created. A band dropped on unclaimed land later in the game starts a new Stone Age civilization next to more advanced ones, which is meant to happen.
- **Growth:** From then on the band is an ordinary settlement. Its people stay numbers whether there are 20 of them or 20,000. Only the notables are tracked as individuals, from the first day.

### What an ordinary figure is

In settlement view, ordinary figures are spawned from the settlement's numbers. They are a picture of the crowd, not people the sim tracks. Zoom out and back in and you see the same number of people in the same jobs and moods, but not the same individuals. This is the trade that allows thousands of people per civilization. See Ordinary figures in Rendering for the details.

## Simulation systems — keep them simple and legible

- **Needs:** Food is the main need. Population grows when food surplus > 0, shrinks when food < 0. Starvation is the main early killer. Mood follows food, deaths and war.
- **Jobs:** Adults are split automatically into job shares: ~60% food (gatherer / farmer), ~25% builder, ~15% soldier when at war or in Iron Age or later. No player micromanagement.
- **Expansion:** When a settlement passes its housing cap and has food surplus for 3 straight years, it sends out a share of its population as settlers to found a hamlet on the nearest habitable, unclaimed tile cluster. The new hamlet gets a governor.
- **Technology / ages (Pillar 1):** An age advances when a civilization meets all three gates for the next age: minimum total population, minimum food surplus (as a share of consumption), and minimum years in the current age (see table). Scholars shorten the years gate (default: −10% per scholar, max −40%). Advancing unlocks its buildings, job, and combat bonus immediately, is credited in the Chronicle to a named scholar or ruler, and changes the civilization's look on the map. The gate system must be data-driven so Industrial, Modern, and later ages slot in without code changes.
- **Chronicle (Pillar 2):** Every system below writes structured events (actors, place, year, era, cause, outcome) to the Chronicle generator, which renders them as short readable prose entries. Actors are notables. Rulers have names, reign lengths, and a dynasty name; succession, betrayal (a governor, general or heir switching sides), invention, and founding events are all Chronicle events, not just combat results.
- **Armies:** An army is a group record: soldier count drawn from its settlements, strength (count × age bonus × general competence), a position and a target. Shown as a marching column of sampled soldier figures led by its general. Battles are resolved with numbers, and losses come out of the source settlements.
- **War:** Neighbors with a shared border and a strength difference under 3× may declare war. Rulers with the conquer goal or the ambitious / reckless traits declare more often. Armies move to the border and fight. Losing settlements lose population and tiles; a capital falling ends the civilization and its tiles go neutral or to the winner.
- **Rebellion:** If a settlement's unrest stays high for 2 years and it has a rebel leader (or a disloyal governor), it can split off as a new civilization with a new color, led by that notable. No leader, no rebellion: unrest without a leader causes riots (mood and output loss) but not secession.
- **Succession:** When a ruler dies, the eldest adult heir takes over. No adult heir, or a rival claimant with high ambition and influence, causes a succession crisis. A crisis can end peacefully, in a coup, or in civil war.
- **Collapse cycles (Pillar 3):** Track strain per civilization: size / border length, number of unhappy or starving settlements, recent war losses, ruler legitimacy and succession, and the number of disloyal ambitious notables. As strain rises, so do rebellion chance, civil war chance (one civilization splitting into two or more warring successors, each led by a notable), and province breakaway. A collapsing civilization does not simply vanish: its settlements become successor states (lineage-linked, possibly one era lower), go neutral, or are absorbed. If a major power collapses, its former territory enters a dark age — population, skill and food output fall, era progress can regress one age for the successors — until a successor stabilizes and recovery begins. A civilization with zero settlements is dead. Record the full arc in the Chronicle: cause (starved, conquered, plague, disaster, overextended, civil war, or rebelled apart), who led it, the successors, and what was lost.
- **Randomness:** All sim randomness uses one seeded RNG owned by `sim/`, so save, load and snapshot restore reproduce the same history. Rendering never touches the sim RNG.

Every rule above must be tunable from `config.gd` — no magic numbers scattered in code.

## Ages

v0.1 implements the first four ages. The full table is the locked Pillar 1 progression — do not redesign it away. Gates are starting values for tuning. Population is the civilization's total. Surplus is yearly food surplus as a share of yearly consumption.

| Age | Gate (pop. / surplus / years) | Unlocks |
|---|---|---|
| Stone Age | Starting age (each civ starts as a dropped band of 10–50 people) | Huts, gathering, fire |
| Bronze Age | 1,000 / +10% / 25 yrs | Farms, bronze soldiers, walls |
| Iron / Classical Age | 4,000 / +15% / 50 yrs | Roads, stone houses, larger armies |
| Medieval Age | 12,000 / +20% / 75 yrs | Castles, knights, second expansion wave |
| Industrial Age | Roadmap — provisional: 50,000 / +25% / 100 yrs | Factories, rail / fast roads, gunpowder armies, dense cities — and pollution, urban starvation strain, worker rebellion |
| Modern Age | Roadmap — provisional: 150,000 / +30% / 125 yrs | Motorized cities, aircraft-era warfare scale, mass media — and overextension at global scale, ideological civil war |
| Beyond — Information Age and later | Roadmap — provisional, define when Modern ships | Networks, automation, and future systems to be designed as an era, not a skin — each with its own new vulnerability |

Rough pacing check with default growth (net ~3% a year when fed in Stone Age, falling to ~2% by Iron): a civilization reaches Bronze in about 100 years, Iron around year 150–180 and Medieval around year 250–300, if it doesn't starve, lose a war or fall apart first. Tune growth rates so that pacing holds.

Ages are per-civilization, not global — a Bronze Age neighbor invading a Stone Age one should feel unfair, because it is. That asymmetry creates the stories. It also creates collapse pressure: a civilization that advances fast expands fast, and expansion is what feeds Pillar 3 strain.

## God powers

All powers use the same brush (small / medium / large), show an instant visible effect, cost nothing in v0.1, and write to the Chronicle. Powers act on the numbers of every settlement in the brush, and on any notables whose home is in the brush.

| Power | Effect |
|---|---|
| Spawn Food | Adds stored food to settlements and ripens crops in brush |
| Spawn Animals | Adds herds of the animal native to the biome (deer, bison, goats, boar, caribou, wild cattle) to the tiles in brush, which raises hunting food for nearby settlements |
| Bless | +health and +mood in brush for 5 years |
| Rain | Waters tiles, boosts farms, can end a drought |
| Storm | Damages buildings and crops, may start floods on coast |
| Drought | Kills crops and forest in brush, drains food |
| Earthquake | Destroys buildings near mountains / in brush, opens cracks, kills a share of population |
| Plague | Infects settlements in brush, then spreads settlement-to-settlement along borders and roads for up to 3 years, high mortality. Can kill notables |
| Meteor | Destroys everything in a small radius, leaves a crater |

## Art direction — PENDING

**Status: PENDING. Jason has not chosen yet.** Claude Code: do not write `render/` code until this section names a direction.

The two options under consideration:
- **Polished 2D**, in the range of RimWorld to Oxygen Not Included. Top-down or slight angle, sprites, TileMapLayer for terrain, MultiMeshInstance2D for crowds.
- **3D pixel art**, either voxels or low-poly models with a pixel-art shader. GridMap or chunked meshes for terrain, MultiMeshInstance3D for crowds, an orthographic camera.

Nothing in `sim/` may depend on this choice. Whatever is chosen, the rendering rules below apply.

## Rendering — views and crowds

### Zoom levels

People are drawn as little walking figures at every zoom level, like WorldBox and Black & White. What changes with zoom is how many people each figure stands for.

| Zoom level | What it shows | Ordinary people | Notables |
|---|---|---|---|
| World (fully zoomed out) | Whole map: terrain, borders, every settlement, armies, bands, herds | Sampled: about 1 figure per 50 people, at least 2 per settlement | All drawn, highlighted |
| Region (middle) | A few settlements and the land between them | Sampled: about 1 figure per 10 people, at least 4 per settlement | All drawn, highlighted, names on hover |
| Settlement (zoomed in on one settlement) | Buildings, fields and walls of that settlement | Full crowd: 1 figure per person up to 5,000 | All drawn, highlighted, clickable |

All ratios and minimums live in `config.gd`. On top of the ratios, a global cap on drawn ordinary figures (8,000 on desktop, 4,000 on web) wins: if the settlements on screen would need more, the ratio grows until they fit. Only settlements and armies on screen are drawn.

### Ordinary figures

- `render/` reads each on-screen settlement's numbers and spawns figures for it. Figure job, age group and look come from `job_mix` and `age_split`. At world and region zoom, figures are tinted toward their civilization's color so borders read at a glance.
- **No popping when zooming.** Each settlement's figures have stable index numbers spawned from the settlement id. Zooming in adds figures with higher indexes and zooming out removes them, so the figures already on screen stay where they are.
- **Cheap motion at world and region zoom.** Figures wander between their settlement, its fields and its work tiles, with no pathfinding and no collisions. Movement runs in the vertex shader from per-instance data (home position, wander radius, speed, phase), so the CPU only touches figures when counts or settlement state change. Do not update thousands of figure transforms in GDScript every frame.
- **Full routines at settlement zoom.** Figures follow cheap routines on a render-only day clock: walk between home, work and the town centre. Settlement state changes the routines: starving means fewer workers and a crowd at the granary, high unrest means crowds gathering around the rebel leader, war means soldiers drilling, plague means fewer figures out and some lying down, a blessing means festivities.
- **Groups in motion.** Bands show as a small cluster of walking figures. Armies show as a marching column of soldier figures (sampled the same way), led by their general. Herds show as sampled animal figures.
- All figures are drawn with MultiMesh, not one Node each. Nothing about ordinary figures is saved, and they are not tracked individuals.
- Clicking an ordinary figure at world or region zoom opens its settlement's panel. The ordinary figure panel opens only at settlement zoom.

### Notable figures

- Notables are always drawn 1:1 at every zoom (at most 300, so they cost little), as distinct figures with a highlight (outline, banner or icon by role) and their name on hover.
- They walk with their settlement or army and are persistent: the same notable always looks the same.
- Clicking one opens their inspect panel.

## Tech stack and architecture

- **Stack:** Godot 4 with GDScript. No backend, no accounts. One Godot project exports to both web (HTML5) and desktop / Steam (Windows, macOS, Linux), so there is no rewrite needed later to ship a downloadable game — build once, export everywhere.
- **Structure:** `sim/` (pure simulation scripts: world, tiles, civs, settlements, notables, armies, ages, events, Chronicle events — no scene-tree or rendering dependencies; settlements and notables as plain data, not Nodes), `render/` (terrain, borders, figures at every zoom and settlement view only; reads `sim/` state, never writes it), `ui/` (toolbar, Chronicle, inspect panels as Control scenes), `config.gd` (an autoload singleton holding all tuning), `main.gd` on the Main scene (game loop).
- **Loop:** Fixed simulation tick (1 tick = 1 in-game month). Default speeds: 1× = 2 ticks per second (6 real seconds per in-game year), 3× = 6 ticks per second. Rendering is decoupled from ticks; crowd animation runs every frame on its own clock.
- **Inspect panels:** Click a settlement, notable, army or ordinary figure. At most 8 fields each:

| Panel | Fields |
|---|---|
| Settlement | Name and civ, population, food (stock and trend), mood, loyalty, unrest, governor, top reason mood is changing |
| Notable | Name and role, age, dynasty (if any), traits, loyalty, influence, current goal, strongest relation |
| Army | Civ, soldiers, general, strength, target |
| Ordinary figure | Settlement, job, age group, settlement mood, "one of N people" — and a note that ordinary people are part of the crowd, not tracked individuals |

- **Performance budget — design for this now, not later:** WorldBox's biggest technical complaint is late-game lag with thousands of agents. Here, sim cost grows with settlements and notables, not with population. So:
  - Ordinary people cost almost nothing in `sim/`: one record per settlement.
  - Hard caps in v0.1: 300 notables, 200 settlements, 8,000 drawn ordinary figures on desktop and 4,000 on web (including up to 5,000 for a settlement at full zoom).
  - Notable decisions run on staggered ticks (not every notable every tick).
  - Only on-screen settlements draw figures, sampled by zoom level, using MultiMesh. Figure movement runs in a shader, not in GDScript. Off-screen and background work is paused or reduced.
  - Store settlement data in typed / packed arrays where it helps; profile before optimizing.
  - Target: smooth at 3× speed on a mid-range laptop with 8 civilizations, 100,000 people world-wide, 300 notables, and either the whole map in view with the figure cap reached or a 5,000-person settlement at full zoom. 60 fps on desktop, never below 30 fps on web.

## Build order — each step must be playable

1. **Map:** Terrain grid, biome world generation with rivers and lakes on start, Regenerate, optional terrain brush, pan / zoom, biome overlay.
2. **Life (numbers):** Drop People tool, bands wander and found camps, huts get built, wildlife herds grow and get hunted, population grows and shrinks with food, year clock runs, settlements show sampled walking figures (simple shapes are fine). Settlement inspect panel.
3. **Civilizations and rulers:** Borders, building, expansion, food economy, rulers, heirs, dynasties, governors, succession, Chronicle v1.
4. **Zoom and crowds:** Sampling by zoom level without popping, shader-driven motion, full crowd with routines driven by settlement state at settlement zoom, notables highlighted, notable and figure inspect panels.
5. **Ages and conflict:** Age gates and unlocks, scholars, generals and armies, war, rebel leaders, rebellion, succession crises, collapse.
6. **God:** All 9 powers, speed controls, save / load, snapshot restore, inspect panel polish.

Do not start step 5 before step 3 runs unaided for 100 in-game years without a crash or a frozen world.

## Acceptance criteria for v0.1

- A generated world with 3 dropped bands of 25 people, left untouched, produces at least one age advance, one expansion, and one war, rebellion, or collapse within 200 in-game years.
- In the same run, at least one civilization passes 1,000 people, and at least one Chronicle entry names a notable as the cause of a rebellion, coup, succession crisis or betrayal.
- Every generated world has at least 5 land biomes, at least one river, and a different layout for a different seed; the same seed gives the same world.
- Zoomed fully out, every settlement on screen shows walking figures and every notable is highlighted, and frame rate meets the performance budget with the whole map in view.
- Zooming in and out does not make figures already on screen jump or reshuffle.
- Zooming into any settlement shows its people as moving figures within 1 second, the figure count matches its population (or the stated people-per-figure ratio), and its notables are highlighted and clickable.
- Every god power visibly changes the world within 5 seconds of use and appears in the Chronicle.
- Save, reload, and snapshot-restore all return the same world state (same populations, ages, borders, and notables).
- No crash or freeze in a 60-minute real-time run at 3× speed; frame rate meets the performance budget target above.
- A first-time player can start a running world in under 60 seconds with no instructions beyond the toolbar labels.

## WorldBox lessons baked in

- **Start tiny, iterate long.** WorldBox began as a Flash prototype in 2011 and only reached Steam in 2021 — scope v0.1 to be finished, not impressive.
- **Emergence beats scripting.** Simple needs + borders + asymmetry produced WorldBox's wars, alliances, and rebellions. Do not script story events. Notables follow scored goals, not storylines.
- **Powers must feel tactile.** Immediate, visible, brush-based effects are why players stay. A power with a delayed or invisible effect is cut.
- **Give watchers a thread.** The Chronicle (Pillar 2) and its named characters are that thread, plus three optional goals ("Raise a civ to Medieval," "Survive a plague," "Watch an empire fall") — pure goal-less watching is the top boredom complaint. "Watch an empire fall" is not a joke goal: with collapse cycles (Pillar 3), it will happen on its own.
- **Protect the player's world.** Autosave, save slots, and snapshot restore from v0.1. No undo is a known WorldBox pain point.
- **Cap the simulation before it caps you.** Population-linked lag is WorldBox's recurring performance complaint. Here, population is numbers, notables are capped, drawn figures are a capped sample, and figure motion runs on the GPU — these rules are non-negotiable.
- **Don't overwhelm.** WorldBox's deep trait / culture screens wall off casual players. v0.1 inspect panels show at most 8 fields.

## Sources

- [WorldBox — Wikipedia](https://en.wikipedia.org/wiki/Worldbox) — developer Maxim Karpenko, 2011–2012 origins, Unity, civilization, war, alliance, and rebellion systems.
- [WorldBox — SteamDB](https://steamdb.info/app/1206560/history/) — Steam release 2 December 2021, Early Access, developer and publisher.
