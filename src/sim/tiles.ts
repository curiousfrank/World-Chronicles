// The five tile types and their basic rules.

export enum Tile {
  Water = 0,
  Grassland = 1,
  Forest = 2,
  Desert = 3,
  Mountains = 4,
}

export const TILE_NAMES: Record<Tile, string> = {
  [Tile.Water]: 'water',
  [Tile.Grassland]: 'grassland',
  [Tile.Forest]: 'forest',
  [Tile.Desert]: 'desert',
  [Tile.Mountains]: 'mountains',
};

export function isWalkable(t: Tile): boolean {
  return t !== Tile.Water && t !== Tile.Mountains;
}
