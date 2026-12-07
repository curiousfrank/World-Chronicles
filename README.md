# God Sim (first playable)

A browser sandbox god game. An island is generated at random. Drop bands of
people on it and watch them settle, build huts, grow into villages led by
chiefs, send out settlers, push their coloured borders outward and go to war
with their neighbours, while the Chronicle writes the history down. Bless or
punish them with three god powers.

The world is drawn in 3D blocks (voxels) with a crisp pixel finish, seen
from a tilted camera you can turn (three.js). Every person is drawn as a little block figurine with a look for their role
(farmers in straw hats, gatherers in green hoods, builders, children, chiefs
with crowns and capes, soldiers with helmets, spears and shields). Everyday
people act out their village's numbers; soldiers are fully simulated
individuals who march, fight one on one, besiege villages and die.

Chiefs may lead their armies in person: soldiers near them fight better,
but if the chief falls the army loses heart (fights worse, some flee) and
the heir takes over. A soldier who fells 5 enemies becomes a named hero of
their people (at most one new hero per side per war, three living per
people). Traits change how chiefs and heroes fight (brave hits harder and
inspires, cruel deals more damage, wise helps nearby soldiers dodge, kind
tends the wounded, foolish gives poor orders), and each living hero gives
their nation a small bonus or penalty (food, mood, or soldiers' skill).
Click a chief or hero in the field, or a village's Heroes row, for details.

Build plan: `docs/first-playable.md`.
Long-term vision (background only): `docs/god-sim-design-doc-v2.md`.

## Run it

1. Install Node.js (version 20 or newer).
2. In this folder: `npm install`, then `npm run dev`, then open the link it prints.

## Commands

- `npm run dev` — play the game in your browser.
- `npm run simcheck` — run the simulation with no graphics (10 worlds x 300
  years) and fail loudly on bugs. Also reports the "Done when" goals.
- `npm run build` — make a playable copy in `dist/`.

## How to play

- **Regenerate** makes a new island. The seed is shown top right; add
  `#seed-123` to the address to reopen a world.
- **Drop People**, then click on land: a band of 20 walks to good land and
  founds a village.
- **Spawn Food**, **Drought**, **Lightning**: pick one, then click. The dashed
  circle shows where it lands.
- **Pause / Normal / Fast** (Space pauses). Drag, arrow keys or WASD to move
  the map; mouse wheel to zoom; Q / E, the turn buttons, or right-drag to turn it.
- Click a village (or its land) for its panel; click the gold-ringed chief, or
  the chief's name in the panel, for the chief's panel.
- **Chronicle** shows or hides the history; **Copy history** copies it.
- When a battle starts, a pulsing crossed-swords badge appears over it (at the
  screen edge, with an arrow, if it is off screen) and an alert appears top
  left. Click either one to fly there and zoom in on the fighting.

## Layout

- `src/sim/` — simulation only (no drawing, no browser code): world
  generation, villages, chiefs, expansion, war (`war.ts`), god powers, the
  Chronicle.
- `src/render3d/` — the 3D block view (camera, land, huts, figures) and a 2D
  layer on top for names, battle badges and effects.
- `src/render/` — shared drawing helpers (people's movements, battles,
  effects) and the old flat 2D renderer. Drawing never changes the sim.
- `src/ui/` — buttons and panels.
- `src/config.ts` — every tuning number.
- `src/main.ts` — game loop.
- `scripts/simcheck.ts` — the health check.
