# God Sim (first playable)

A browser sandbox god game: generate an island, drop bands of people, and watch
villages, chiefs and history emerge. Build plan: `docs/first-playable.md`.
Long-term vision (background only): `docs/god-sim-design-doc-v2.md`.

## Run it

1. Install Node.js (version 20 or newer).
2. In this folder: `npm install`, then `npm run dev`, then open the link it prints.

## Commands

- `npm run dev` — play the game in your browser.
- `npm run simcheck` — run the simulation with no graphics and fail loudly on bugs.
- `npm run build` — make a playable copy in `dist/`.

## Layout

- `src/sim/` — simulation only (no drawing, no browser code).
- `src/render/` — drawing only; reads the sim, never changes it.
- `src/ui/` — buttons and panels.
- `src/config.ts` — every tuning number.
- `src/main.ts` — game loop.

Add `?seed=123` to the address to open a specific world.
