# God Sim — First Playable, Build Doc for Claude Code

> **For Claude Code:** Build only what this doc describes, one step at a time, in order. Every step must end with a game that runs in the browser. After each step: run the game, take a screenshot to check it yourself, run `npm run simcheck`, tell Jason in plain language what to try, and **commit** with a clear message once it works. If a bug fix has not worked after two tries, stop, explain the problem plainly, and offer to roll back to the last commit. Jason is not a programmer: never ask him to read or edit code, and explain every choice in plain words.
>
> Do not add anything from the Not in this build list. The full long-term design is in `god-sim-design-doc-v2.md`. Use it for background only. It is not the build list.

## Decisions made for this build

- **Browser game, not Godot (for now).** The long-term doc says Godot 4. This build is a browser game instead, because Claude Code can run it, screenshot it and check its own work, which matters for someone building without coding knowledge. If the game later moves to Godot, the design carries over but the code gets rewritten.
- **Placeholder art.** The art direction is still undecided. Use simple shapes only: colored squares for terrain, small circles for people, small triangles or squares for huts. Do not spend time on art.
- **Goal:** something Jason can finish in a few weekends and enjoy watching.

## What the player can do

1. Open the game and see a randomly generated world.
2. Press Regenerate for a different world.
3. Drop a band of people anywhere on land.
4. Watch the band walk, settle, build huts and grow into a village led by a chief.
5. Watch chiefs grow old, die and be succeeded.
6. Read the Chronicle, which writes this history down.
7. Use 3 god powers: Spawn Food, Drought and Lightning.
8. Pause, play at normal speed, or play at fast speed.
9. Watch civilizations send out settlers, found new villages and push their colored borders outward.

## Tech setup

- TypeScript, Vite and one HTML `<canvas>` with the plain Canvas 2D API. No game engine, no backend, no accounts.
- Folders: `src/sim/` (simulation only, with no drawing and no browser code), `src/render/` (drawing only; reads the sim, never changes it), `src/ui/` (buttons and panels), `src/config.ts` (every tuning number), `src/main.ts` (game loop).
- One seeded random number generator in `src/sim/`, so the same seed gives the same world and history. Drawing uses its own randomness and never touches the sim's.
- `npm run dev` runs the game. `npm run simcheck` runs the simulation with no graphics (see Health check).
- Use git from the first step.

## The world

- A 96 × 96 tile map, generated from a seed using a noise library (for example `simplex-noise`). An island shape: water at the edges.
- Five tile types only: **water**, **grassland**, **forest**, **desert** and **mountains**. Choose them from height (water, land, mountains) and one moisture noise (desert when dry, forest when wet, grassland in between).
- Each land tile has a food value in `config.ts`: grassland high, forest medium, desert low, mountains none. Mountains and water cannot be walked on.
- Pan by dragging, zoom with the mouse wheel. The seed is shown on screen.

## People: numbers plus a few named characters

Ordinary people are **not** simulated one by one. Each village (and each band) stores them as numbers:

| Field | Meaning |
|---|---|
| `population` | How many people |
| `food` | Food stored |
| `huts` | Huts built so far |
| `mood` | 0–100, from food and recent deaths |

Named characters are the only individuals: the **chief** and up to 2 **heirs**. Each has a name, age, one trait (kind, cruel, wise, foolish or brave) and is alive or dead. A chief's family name is their dynasty.

### Bands and villages

- **Drop People** (a toolbar button, then click on land) creates a band of 20 people with a chief and one heir.
- The band walks for up to 1 in-game year toward the best land nearby (most food within a 4-tile radius), then settles and becomes a village with its own name and color.
- Builders put up huts one by one. Each hut houses 5 people. People build a new hut when the village is near its housing limit and has food to spare.
- Each in-game year: food produced = sum of the food values of the village's land (tiles within 4 tiles of the village until step 8; its claimed tiles after), times a share of the population that works. Food eaten = population. Extra food is stored. With food to spare and room in the huts, population grows about 3% a year. With no food, people die and mood drops.
- Until step 8 is built, each civilization is one village, and its size is limited by its land.
- A band dropped within 4 tiles of a village joins it instead of founding a new one.
- A band smaller than 6 people cannot settle and joins the nearest village or dies out.

### Chiefs and succession

- Chiefs and heirs age one year per year. Each year after age 50 they have a growing chance to die (numbers in `config.ts`).
- When a chief dies, the oldest adult heir becomes chief. Every few years a chief may gain a new heir (a child).
- If there is no adult heir, the village picks a new chief from the crowd, who starts a new dynasty.
- The chief's trait changes the village a little: kind raises mood, cruel lowers mood but makes people work harder, wise raises food, foolish lowers it, brave has no effect in this build except in the Chronicle.

## Expansion and borders (step 8)

A civilization is a group of villages with one name, one color and one chief.

- **Borders:** Each village claims the land tiles within a radius that grows with its population (3 tiles at founding, +1 per 100 people, at most 7). A tile belongs to whoever claimed it first; borders stop where they meet another civilization's land. Claimed tiles are tinted with the civilization's color, with a darker outline on the border edge. A village's food comes from its claimed tiles.
- **Sending settlers:** When a village has had a food surplus for 3 years in a row and is at 80% or more of its housing limit, it sends 15 people as settlers. Settlers walk as a group of circles to the best unclaimed land tile 6–15 tiles away that they can reach on foot (a simple breadth-first search over walkable tiles), then found a new village of the same civilization, with a new name.
- **No room:** If no unclaimed land is reachable, the village sends no settlers and stops growing when its land runs out.
- **Limits:** At most 6 villages per civilization and 30 in the world (in `config.ts`).
- **The capital:** The first village is the capital, where the chief lives. If the capital dies out, the largest remaining village becomes the capital and the chief moves there. If the last village dies out, the civilization ends.
- **Chronicle:** New entries for settlers leaving, a new village founded, a civilization's borders first touching another's, and a civilization ending.
- **No war.** When borders meet, they just stop. War, rebellion and breakaway villages are not in this build.

## The Chronicle

A panel that lists short history entries in order, each with the year. It writes an entry when:

- a band is dropped, and when it founds a village;
- a chief dies and who succeeds them, including a new dynasty;
- a village reaches 100, 250 and 500 people;
- a famine kills people, and when a village dies out;
- a god power is used on a village.

Entries are plain sentences built from templates with the names filled in, for example: "Year 41. Chief Orra the Wise died at 63. Her son Tamsin became chief of Orrask." Have at least 3 templates per event type so it doesn't feel repetitive. A **Copy history** button copies the whole Chronicle as text.

## Showing people

- People are drawn as small moving circles in their village's color. Their number comes from the village's population.
- **Zoomed out:** 1 circle per 10 people, at least 2 per village.
- **Zoomed in:** 1 circle per person.
- Never draw more than 2,000 circles in total. If more would be needed, each circle stands for more people.
- Circles wander slowly around their village. No pathfinding.
- The chief is always drawn bigger, with a gold outline, at every zoom.
- Huts are drawn around the village center, one shape per hut.
- Clicking a village opens a small panel: name, civilization, chief, population, food, huts and mood. Clicking the chief opens their name, age, trait and heirs.

## God powers

Each uses a circle brush and writes to the Chronicle.

| Power | Effect |
|---|---|
| Spawn Food | Adds stored food to villages in the brush |
| Drought | For 3 years, land in the brush gives half its food |
| Lightning | Burns 1–3 huts and has a chance to kill the chief if they're inside the brush |

## Time

- 1 tick = 1 in-game month. Normal speed = 2 ticks per second. Fast = 12 ticks per second. A pause button.
- The year is shown on screen.

## Health check (`npm run simcheck`)

A script that runs the simulation with no graphics: it generates a world from a fixed seed, drops 3 bands, runs 300 in-game years in a few seconds, and prints a short summary (population per village, number of chiefs, number of Chronicle entries). It **fails loudly** if any number becomes negative, not-a-number or infinite, if a village has more people than its huts can hold for over 5 years, if a living civilization has no chief, if a tile is claimed by two villages, or if village limits are broken.

Run it after every step. It finds simulation bugs that are invisible on screen.

## Build steps — each one playable, commit after each

1. **Setup:** Vite + TypeScript project, a blank canvas, folders, `config.ts`, git. Commit.
2. **World:** Generated island with the 5 tile types, seed shown, Regenerate button, pan and zoom. Commit.
3. **Bands:** Drop People, the band walks as a group of circles, settles and becomes a village with a name and color. Commit.
4. **Growth:** Food, huts, population growth and famine, the year clock, pause and speeds, the village panel, and the zoom rule for circles. Add `npm run simcheck`. Commit.
5. **Chiefs:** Chiefs, heirs, aging, death, succession, dynasties, trait effects, the chief panel and gold outline. Commit.
6. **Chronicle:** The Chronicle panel, all entry types, Copy history. Commit.
7. **God powers:** Spawn Food, Drought, Lightning. Commit.
8. **Expansion:** Civilizations with several villages, claimed land and colored borders, settlers walking to new land, the capital rule, new Chronicle entries, and the new `simcheck` checks. Commit.

Do not start step 5 until the world runs 300 in-game years in `simcheck` with no failure. Do not start step 8 until steps 1–7 all work and `simcheck` passes.

## Done when

- A new world opens in under 5 seconds. Regenerate gives a different one, and the same seed gives the same world.
- 3 bands dropped on a fresh world, left alone for 200 in-game years, produce at least one village of 150+ people, at least one chief's death and succession, and at least 15 Chronicle entries that read like history.
- In the same 200-year run, at least one civilization founds a second village, and borders are visible and never overlap.
- Every god power has a visible effect within 2 seconds and shows up in the Chronicle.
- `npm run simcheck` passes.
- The game stays smooth at fast speed with 2,000 circles on screen.

## Not in this build

Saving and loading, ages and technology, war, armies, rebellion, collapse, villages breaking away, governors, generals, scholars and other notable roles, animals and Spawn Animals, rivers, other god powers, sound, and any art beyond placeholder shapes. These are all in the long-term design. Add them one at a time later, after this build works.
