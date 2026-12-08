// Little block people: legs, body, head, and a hat and tool for each role.
// Drawing only. A figure is 1 unit tall in its own space, then scaled.

import type { CubeBatch } from './cubes';
import { rgb } from './cubes';

export type Role3D = 'spy' | 'farmer' | 'gatherer' | 'builder' | 'woodcutter' | 'miner' | 'hunter' | 'trader' | 'taxman' | 'idle' | 'child' | 'chief' | 'soldier' | 'archer' | 'swordsman' | 'crossbowman' | 'horseman' | 'knight' | 'pikeman' | 'militia' | 'wanderer' | 'warchief' | 'hero';

export interface Figure3DOpts {
  role: Role3D;
  moving: boolean;
  phase: number;
  working?: boolean;
  carrying?: 'food' | 'meat' | 'wood' | 'stone' | 'iron' | 'gold' | 'silver' | 'copper' | 'coal' | null;
  /** Lying down (the fallen). */
  fallen?: boolean;
  /** Squared up to an enemy: a fighting stance instead of a walk. */
  combat?: Combat3D;
  /** The look on their face; left out when too far away to see one. */
  face?: Mood3D;
  /** A royal hero wears a crown. */
  crown?: boolean;
  /** A woman: long hair, and a skirt unless in armour or soldier's kit. */
  female?: boolean;
  /** Hair colour, picked once per person. */
  hair?: [number, number, number];
  /** What a soldier's helmet and mail are made of: 1 bronze, 2 iron, 3 steel (0 none: leather and cloth). */
  metal?: number;
}

const STEEL_LIGHT = rgb('#d4dbe2');
const SOLDIER_ROLES = new Set<Role3D>(['soldier', 'archer', 'swordsman', 'crossbowman', 'horseman', 'knight', 'pikeman', 'militia', 'warchief', 'hero']);
const STEEL_DARK = rgb('#5b636b');
const RIVET = rgb('#363b41');
export const HAIR_COLOURS: [number, number, number][] = [rgb('#5a3b22'), rgb('#2a1f18'), rgb('#a8742e'), rgb('#d8b45a'), rgb('#8a3a1e'), rgb('#3b2a1e')];

/** A rounded, Lego-style head: a short neck, a drum-shaped head (two crossed blocks) and a stud on top. */
function addHead(b: CubeBatch, x: number, y: number, z: number, yaw: number, s: number) {
  b.part(x, y, z, yaw, s, 0, 0.73, 0, 0, 0, 0, 0, 0.16, 0.04, 0.16, SKIN);
  // A rounded drum, stepped in from a cross so its corners read as a curve, with softened top and bottom rims.
  b.part(x, y, z, yaw, s, 0, 0.86, 0, 0, 0, 0, 0, 0.29, 0.2, 0.17, SKIN);
  b.part(x, y, z, yaw, s, 0, 0.86, 0, 0, 0, 0, 0, 0.17, 0.2, 0.29, SKIN);
  b.part(x, y, z, yaw, s, 0, 0.86, 0, 0, 0, 0, 0, 0.245, 0.2, 0.245, SKIN);
  b.part(x, y, z, yaw, s, 0, 0.75, 0, 0, 0, 0, 0, 0.22, 0.025, 0.22, SKIN);
  b.part(x, y, z, yaw, s, 0, 0.97, 0, 0, 0, 0, 0, 0.22, 0.025, 0.22, SKIN);
  b.part(x, y, z, yaw, s, 0, 0.995, 0, 0, 0, 0, 0, 0.13, 0.04, 0.13, SKIN);
}

/** Hair under any hat: a cap of it, and for a woman long locks down the back and sides. */
function addHair(b: CubeBatch, x: number, y: number, z: number, yaw: number, s: number, female: boolean, col: [number, number, number]) {
  b.part(x, y, z, yaw, s, 0, 0.97, -0.02, 0, 0, 0, 0, 0.3, 0.06, 0.27, col);
  b.part(x, y, z, yaw, s, 0, 0.9, -0.12, 0, 0, 0, 0, 0.28, 0.14, 0.06, col);
  if (!female) {
    // A short fringe so a man's hairline shows from the front.
    b.part(x, y, z, yaw, s, 0, 0.955, 0.13, 0, 0, 0, 0, 0.27, 0.035, 0.04, col);
    return;
  }
  // A woman: a parted fringe, locks framing the face down past the shoulders, and long hair down the back.
  b.part(x, y, z, yaw, s, -0.07, 0.95, 0.13, 0, 0, 0, 0, 0.12, 0.05, 0.05, col);
  b.part(x, y, z, yaw, s, 0.07, 0.95, 0.13, 0, 0, 0, 0, 0.12, 0.05, 0.05, col);
  b.part(x, y, z, yaw, s, 0, 0.7, -0.15, 0, 0, 0, 0, 0.3, 0.5, 0.06, col);
  for (const sx of [-1, 1]) {
    b.part(x, y, z, yaw, s, sx * 0.165, 0.8, -0.03, 0, 0, 0, 0, 0.05, 0.36, 0.2, col);
    b.part(x, y, z, yaw, s, sx * 0.16, 0.61, 0.02, 0, 0, 0, 0, 0.06, 0.1, 0.1, col);
  }
}

/** Plate armour that reads as metal: a bright breastplate with a ridge, dark seams and rivets, a gorget, tassets at the hips. */
function addPlate(b: CubeBatch, x: number, y: number, z: number, yaw: number, s: number) {
  const P = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, c: [number, number, number]) => b.part(x, y, z, yaw, s, cx, cy, cz, 0, 0, 0, 0, sx, sy, sz, c);
  P(0, 0.58, 0.005, 0.44, 0.3, 0.28, HELM);
  // A raised ridge down the middle catching the light, and the lower plate lames.
  P(0, 0.6, 0.142, 0.05, 0.24, 0.01, STEEL_LIGHT);
  P(-0.12, 0.64, 0.142, 0.1, 0.1, 0.008, STEEL_LIGHT);
  P(0.12, 0.64, 0.142, 0.1, 0.1, 0.008, STEEL_LIGHT);
  for (let k = 0; k < 2; k++) P(0, 0.47 + k * 0.045, 0.142, 0.42, 0.012, 0.01, STEEL_DARK);
  for (const rx of [-0.17, 0.17]) for (const ry of [0.5, 0.68]) P(rx, ry, 0.146, 0.022, 0.022, 0.008, RIVET);
  // A gorget at the neck.
  P(0, 0.74, 0, 0.26, 0.04, 0.24, STEEL_LIGHT);
  // Rounded shoulder plates in layers.
  for (const sx of [-1, 1]) {
    P(sx * 0.25, 0.71, 0, 0.16, 0.06, 0.22, STEEL_LIGHT);
    P(sx * 0.27, 0.66, 0, 0.15, 0.04, 0.21, HELM);
    P(sx * 0.29, 0.62, 0, 0.13, 0.03, 0.19, STEEL_DARK);
  }
  // Tassets: hanging plates over the hips, over a mail skirt.
  P(0, 0.4, 0, 0.44, 0.1, 0.28, MAIL);
  P(-0.11, 0.41, 0.145, 0.16, 0.1, 0.01, HELM);
  P(0.11, 0.41, 0.145, 0.16, 0.1, 0.01, HELM);
  P(0, 0.455, 0.15, 0.4, 0.015, 0.01, STEEL_DARK);
}

export type Mood3D = 'happy' | 'calm' | 'sad' | 'angry' | 'wince';

const EYE = rgb('#24170e');
const MOUTH = rgb('#5e1f19');
const TEETH = rgb('#f4efe2');
const BROW = rgb('#3a2414');

/** Eyes, brows and a mouth on the front of the head (head centre at y 0.86, front at z 0.14). */
function addFace(b: CubeBatch, x: number, y: number, z: number, yaw: number, s: number, mood: Mood3D): void {
  const f = 0.147;
  const p = (cx: number, cy: number, sx: number, sy: number, col: [number, number, number]) => b.part(x, y, z, yaw, s, cx, cy, f, 0, 0, 0, 0, sx, sy, 0.012, col);
  // Eyes: squeezed shut when wincing.
  if (mood === 'wince') {
    p(-0.065, 0.895, 0.065, 0.016, EYE);
    p(0.065, 0.895, 0.065, 0.016, EYE);
  } else {
    p(-0.065, 0.895, 0.045, 0.055, EYE);
    p(0.065, 0.895, 0.045, 0.055, EYE);
  }
  switch (mood) {
    case 'happy':
      p(0, 0.79, 0.08, 0.025, MOUTH);
      p(-0.055, 0.805, 0.03, 0.025, MOUTH);
      p(0.055, 0.805, 0.03, 0.025, MOUTH);
      break;
    case 'calm':
      p(0, 0.8, 0.09, 0.022, MOUTH);
      break;
    case 'sad':
      // Brows tilted up in the middle, mouth turned down.
      p(-0.08, 0.935, 0.035, 0.018, BROW);
      p(-0.045, 0.947, 0.035, 0.018, BROW);
      p(0.045, 0.947, 0.035, 0.018, BROW);
      p(0.08, 0.935, 0.035, 0.018, BROW);
      p(0, 0.805, 0.08, 0.025, MOUTH);
      p(-0.055, 0.79, 0.03, 0.025, MOUTH);
      p(0.055, 0.79, 0.03, 0.025, MOUTH);
      break;
    case 'angry':
      // Brows slanting down to the nose, teeth bared.
      p(-0.085, 0.94, 0.04, 0.022, BROW);
      p(-0.045, 0.925, 0.04, 0.022, BROW);
      p(0.045, 0.925, 0.04, 0.022, BROW);
      p(0.085, 0.94, 0.04, 0.022, BROW);
      p(0, 0.795, 0.12, 0.045, MOUTH);
      p(0, 0.807, 0.1, 0.014, TEETH);
      break;
    case 'wince':
      p(-0.08, 0.93, 0.045, 0.02, BROW);
      p(0.08, 0.93, 0.045, 0.02, BROW);
      p(0, 0.792, 0.13, 0.05, MOUTH);
      p(0, 0.792, 0.11, 0.018, TEETH);
      break;
  }
}

export interface Combat3D {
  /** Spear reach: below 0 is drawn back to strike, above 0 is a thrust. */
  thrust: number;
  /** 0-1: how high the shield is raised against a blow. */
  guard: number;
  /** Small shift of weight from foot to foot while waiting to strike. */
  sway: number;
}

const SKIN = rgb('#f0c08a');
const LEGS = rgb('#4a3a2a');
const WOOD = rgb('#8a5a2c');
const METAL = rgb('#cfd6dc');
const GOLD = rgb('#f2c230');
const STRAW = rgb('#e8c34e');
const HOOD = rgb('#3f7a3a');
const CAP = rgb('#7a4f2c');
const CAPE = rgb('#b8322a');
const SPY_HOOD = rgb('#24222a');
const HELM_IRON = rgb('#9aa4ad');
const HELM_BY_METAL = [rgb('#7a5a3a'), rgb('#b8864a'), HELM_IRON, rgb('#dde4ea')];
/** The helmet and mail colour for the figure being drawn. */
let HELM = HELM_IRON;
const MAIL = rgb('#6f747c');
const FOOD = rgb('#f0cf50');
const STAFF = rgb('#9c7a4e');
const HAIR = rgb('#5a3b22');
export const ORE_COLOR: Record<'stone' | 'iron' | 'gold' | 'silver' | 'copper' | 'coal', [number, number, number]> = {
  copper: rgb('#c06a3a'),
  coal: rgb('#2a2624'),
  stone: rgb('#b5aea2'),
  iron: rgb('#8a4a32'),
  gold: rgb('#f2c230'),
  silver: rgb('#dfe6ec'),
};

export function figureScale(role: Role3D): number {
  switch (role) {
    case 'child':
      return 0.68;
    case 'chief':
    case 'warchief':
      return 1.15;
    case 'hero':
      return 1.12;
    case 'soldier':
      return 1.05;
    default:
      return 1;
  }
}

/**
 * A wild animal: deer, boar, cattle, horse or sheep. s is its height at the
 * shoulder-ish; front faces +z. Grazing lowers the head.
 */
export function addAnimal(b: CubeBatch, x: number, y: number, z: number, yaw: number, s: number, kind: string, phase: number, moving: boolean, grazing: boolean, seed: number): void {
  const P = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, c: [number, number, number], a = 0, pivY = 0, pivZ = 0) =>
    b.part(x, y, z, yaw, s, cx, cy, cz, a, pivY, pivZ, 0, sx, sy, sz, c);
  const sw = moving ? Math.sin(phase) * 0.6 : 0;
  const legs = (lx: number, fz: number, bz: number, h: number, w: number, c: [number, number, number]) => {
    P(-lx, h / 2, fz, w, h, w, c, sw, h, fz);
    P(lx, h / 2, fz, w, h, w, c, -sw, h, fz);
    P(-lx, h / 2, bz, w, h, w, c, -sw, h, bz);
    P(lx, h / 2, bz, w, h, w, c, sw, h, bz);
  };
  const head = (hy: number, hz: number, sx: number, sy: number, sz: number, c: [number, number, number]) => {
    // Grazing: the head dips down to the grass.
    const dy = grazing ? -hy * 0.55 : 0;
    const dz = grazing ? 0.06 : 0;
    P(0, hy + dy, hz + dz, sx, sy, sz, c);
    return [hy + dy, hz + dz];
  };
  const odd = seed % 3;
  switch (kind) {
    case 'deer': {
      const hide = rgb(odd ? '#a0673a' : '#8f5a32');
      legs(0.08, 0.2, -0.2, 0.42, 0.05, rgb('#6b4423'));
      P(0, 0.5, 0, 0.2, 0.18, 0.5, hide);
      P(0, 0.48, -0.26, 0.08, 0.08, 0.04, rgb('#f4efe2'));
      P(0, 0.6, 0.24, 0.1, 0.18, 0.1, hide);
      const [hy, hz] = head(0.72, 0.32, 0.11, 0.11, 0.18, hide);
      P(0, hy - 0.02, hz + 0.1, 0.06, 0.05, 0.04, rgb('#2a1c12'));
      // Stags carry antlers.
      if (odd === 0) {
        P(-0.06, hy + 0.12, hz - 0.03, 0.02, 0.16, 0.02, rgb('#d9c49a'));
        P(0.06, hy + 0.12, hz - 0.03, 0.02, 0.16, 0.02, rgb('#d9c49a'));
        P(-0.1, hy + 0.18, hz - 0.03, 0.08, 0.02, 0.02, rgb('#d9c49a'));
        P(0.1, hy + 0.18, hz - 0.03, 0.08, 0.02, 0.02, rgb('#d9c49a'));
      } else {
        P(-0.06, hy + 0.07, hz - 0.04, 0.03, 0.06, 0.02, hide);
        P(0.06, hy + 0.07, hz - 0.04, 0.03, 0.06, 0.02, hide);
      }
      break;
    }
    case 'boar': {
      const hide = rgb(odd ? '#4a3a30' : '#5a463a');
      legs(0.08, 0.15, -0.15, 0.16, 0.06, rgb('#2e241e'));
      P(0, 0.26, 0, 0.24, 0.22, 0.44, hide);
      P(0, 0.38, -0.02, 0.06, 0.04, 0.36, rgb('#2e241e'));
      const [hy, hz] = head(0.26, 0.27, 0.16, 0.15, 0.16, hide);
      P(0, hy - 0.02, hz + 0.1, 0.08, 0.07, 0.04, rgb('#c99a8a'));
      P(-0.06, hy - 0.05, hz + 0.08, 0.02, 0.05, 0.02, rgb('#f4efe2'));
      P(0.06, hy - 0.05, hz + 0.08, 0.02, 0.05, 0.02, rgb('#f4efe2'));
      break;
    }
    case 'cattle': {
      const hide = rgb(odd === 0 ? '#7a4a2a' : odd === 1 ? '#3a302a' : '#e8e2d6');
      legs(0.11, 0.22, -0.22, 0.3, 0.07, odd === 2 ? rgb('#d8d2c6') : hide);
      P(0, 0.44, 0, 0.3, 0.26, 0.6, hide);
      if (odd === 2) P(0.08, 0.5, 0.05, 0.16, 0.14, 0.2, rgb('#2a2420'));
      P(0, 0.4, -0.31, 0.03, 0.2, 0.03, hide);
      const [hy, hz] = head(0.5, 0.36, 0.18, 0.16, 0.18, hide);
      P(0, hy - 0.03, hz + 0.1, 0.12, 0.08, 0.04, rgb('#c99a8a'));
      P(-0.12, hy + 0.08, hz - 0.04, 0.1, 0.03, 0.03, rgb('#e8dcc0'));
      P(0.12, hy + 0.08, hz - 0.04, 0.1, 0.03, 0.03, rgb('#e8dcc0'));
      break;
    }
    case 'horse': {
      const hide = rgb(odd === 0 ? '#6b3f22' : odd === 1 ? '#2a2420' : '#c9a87a');
      const mane = rgb(odd === 2 ? '#f4efe2' : '#1e1814');
      legs(0.08, 0.22, -0.22, 0.46, 0.06, hide);
      P(0, 0.56, 0, 0.22, 0.22, 0.56, hide);
      P(0, 0.52, -0.31, 0.06, 0.24, 0.06, mane);
      P(0, 0.72, 0.28, 0.12, 0.26, 0.12, hide);
      P(0, 0.78, 0.22, 0.04, 0.24, 0.08, mane);
      const [hy, hz] = head(0.86, 0.38, 0.11, 0.12, 0.24, hide);
      P(-0.04, hy + 0.08, hz - 0.08, 0.03, 0.06, 0.03, hide);
      P(0.04, hy + 0.08, hz - 0.08, 0.03, 0.06, 0.03, hide);
      break;
    }
    default: {
      // Sheep and goats: a woolly body on thin dark legs.
      const wool = rgb(odd === 0 ? '#e9e4d6' : odd === 1 ? '#f4f0e6' : '#d8cfbd');
      legs(0.07, 0.12, -0.12, 0.16, 0.04, rgb('#2a2420'));
      P(0, 0.26, 0, 0.26, 0.2, 0.36, wool);
      P(0, 0.35, 0, 0.2, 0.06, 0.28, wool);
      const [hy, hz] = head(0.3, 0.22, 0.1, 0.12, 0.12, rgb('#2a2420'));
      P(-0.07, hy + 0.02, hz - 0.03, 0.06, 0.03, 0.03, rgb('#2a2420'));
      P(0.07, hy + 0.02, hz - 0.03, 0.06, 0.03, 0.03, rgb('#2a2420'));
      break;
    }
  }
}

/**
 * A pack mule, s units tall at the shoulder-ish, walking (legs swing with phase),
 * with packs on its back in the load colour (or empty sacks).
 */
export function addMule(b: CubeBatch, x: number, y: number, z: number, yaw: number, s: number, phase: number, moving: boolean, load: [number, number, number] | null): void {
  const hide = rgb('#7a6250');
  const dark = rgb('#4a3a2e');
  const sw = moving ? Math.sin(phase) * 0.5 : 0;
  // Legs, front and back pairs swinging opposite.
  for (const [lx, lz, a] of [[-0.1, 0.22, sw], [0.1, 0.22, -sw], [-0.1, -0.22, -sw], [0.1, -0.22, sw]] as [number, number, number][]) {
    b.part(x, y, z, yaw, s, lx, 0.18, lz, a, 0.36, lz, 0, 0.08, 0.36, 0.08, dark);
  }
  b.part(x, y, z, yaw, s, 0, 0.46, 0, 0, 0, 0, 0, 0.3, 0.24, 0.62, hide);
  // Neck, head, long ears.
  b.part(x, y, z, yaw, s, 0, 0.6, 0.34, 0, 0, 0, 0, 0.14, 0.2, 0.14, hide);
  b.part(x, y, z, yaw, s, 0, 0.66, 0.48, 0, 0, 0, 0, 0.14, 0.14, 0.24, hide);
  b.part(x, y, z, yaw, s, 0, 0.62, 0.6, 0, 0, 0, 0, 0.1, 0.08, 0.06, dark);
  b.part(x, y, z, yaw, s, -0.05, 0.8, 0.42, 0, 0, 0, 0, 0.04, 0.16, 0.04, hide);
  b.part(x, y, z, yaw, s, 0.05, 0.8, 0.42, 0, 0, 0, 0, 0.04, 0.16, 0.04, hide);
  // Tail.
  b.part(x, y, z, yaw, s, 0, 0.42, -0.34, 0, 0, 0, 0, 0.04, 0.2, 0.04, dark);
  // Pack frame and loads hanging either side.
  b.part(x, y, z, yaw, s, 0, 0.6, 0, 0, 0, 0, 0, 0.34, 0.04, 0.3, rgb('#8a5a2c'));
  const sack = load ?? rgb('#c9b48a');
  const h = load ? 0.22 : 0.12;
  b.part(x, y, z, yaw, s, -0.21, 0.56 - h / 2 + 0.06, 0, 0, 0, 0, 0, 0.12, h, 0.26, sack);
  b.part(x, y, z, yaw, s, 0.21, 0.56 - h / 2 + 0.06, 0, 0, 0, 0, 0, 0.12, h, 0.26, sack);
  if (load) b.part(x, y, z, yaw, s, 0, 0.68, 0, 0, 0, 0, 0, 0.22, 0.12, 0.22, load);
}

/** Add one figure standing at (x, y, z) facing yaw, s units tall. */
export function addFigure(b: CubeBatch, x: number, y: number, z: number, yaw: number, s: number, tunicHex: string, o: Figure3DOpts): void {
  const tunic = rgb(tunicHex);
  HELM = o.metal === undefined ? HELM_IRON : HELM_BY_METAL[Math.max(0, Math.min(3, o.metal))];
  // A chief at war (warchief) looks like a chief and carries a spear and shield.
  const crowned = o.role === 'chief' || o.role === 'warchief';
  if (o.fallen) {
    // Lying on the ground: body and head flat, in a little red patch.
    b.part(x, y, z, yaw, s, 0, 0.02, 0, 0, 0, 0, 0, 0.7, 0.02, 0.5, rgb('#7a1010'));
    b.part(x, y, z, yaw, s, 0, 0.1, -0.05, 0, 0, 0, 0, 0.4, 0.16, 0.5, tunic);
    b.part(x, y, z, yaw, s, 0, 0.1, 0.32, 0, 0, 0, 0, 0.24, 0.2, 0.24, SKIN);
    return;
  }
  const c = o.combat;
  const swing = o.moving && !c ? Math.sin(o.phase) * 0.7 : 0;
  // In a fight: feet planted apart, leaning into the thrust or back behind the shield.
  const lean = c ? 0.04 + Math.max(0, c.thrust) * 0.12 + Math.min(0, c.thrust) * 0.1 - c.guard * 0.03 + c.sway * 0.02 : 0;
  const legL = c ? -0.45 : swing;
  const legR = c ? 0.35 : -swing;
  // Legs swing around the hip.
  // Heroes and chiefs at war wear mail leggings and steel on their arms.
  const armoured = o.role === 'hero' || o.role === 'warchief';
  const legC = armoured ? MAIL : LEGS;
  b.part(x, y, z, yaw, s, -0.1, 0.18, 0, legL, 0.36, 0, 0, 0.14, 0.36, 0.16, legC);
  b.part(x, y, z, yaw, s, 0.1, 0.18, 0, legR, 0.36, 0, 0, 0.14, 0.36, 0.16, legC);
  if (armoured) {
    // Greaves on the shins and bright knee plates, swinging with the legs.
    b.part(x, y, z, yaw, s, -0.1, 0.1, 0.02, legL, 0.36, 0, 0, 0.15, 0.16, 0.15, HELM);
    b.part(x, y, z, yaw, s, 0.1, 0.1, 0.02, legR, 0.36, 0, 0, 0.15, 0.16, 0.15, HELM);
    b.part(x, y, z, yaw, s, -0.1, 0.2, 0.07, legL, 0.36, 0, 0, 0.1, 0.06, 0.04, STEEL_LIGHT);
    b.part(x, y, z, yaw, s, 0.1, 0.2, 0.07, legR, 0.36, 0, 0, 0.1, 0.06, 0.04, STEEL_LIGHT);
  }
  // Women in everyday clothes wear a long skirt over their legs.
  const skirted = !!o.female && !armoured && !SOLDIER_ROLES.has(o.role);
  if (skirted) b.part(x, y, z, yaw, s, 0, 0.24, 0, 0, 0, 0, 0, 0.36, 0.3, 0.26, tunic);
  if (c) {
    z += Math.cos(yaw) * lean * s;
    x += Math.sin(yaw) * lean * s;
    y -= 0.03 * s;
  }
  // Cape behind a chief.
  if (crowned) b.part(x, y, z, yaw, s, 0, 0.48, -0.16, 0.12, 0.72, -0.14, 0, 0.46, 0.5, 0.06, CAPE);
  if (o.role === 'hero') b.part(x, y, z, yaw, s, 0, 0.48, -0.16, 0.12, 0.72, -0.14, 0, 0.46, 0.5, 0.06, CAPE);
  // Body and head.
  b.part(x, y, z, yaw, s, 0, 0.54, 0, 0, 0, 0, 0, 0.42, 0.36, 0.26, tunic);
  if (crowned || o.role === 'hero') b.part(x, y, z, yaw, s, 0, 0.47, 0, 0, 0, 0, 0, 0.44, 0.06, 0.28, GOLD);
  // Heroes and chiefs at war always fight in armour: a breastplate, shoulder plates and a mail skirt.
  if (armoured) addPlate(b, x, y, z, yaw, s);
  addHead(b, x, y, z, yaw, s);
  // Hair (under any hat): long for women. Heroes and chiefs show theirs too, unless crowned men.
  addHair(b, x, y, z, yaw, s, !!o.female, o.hair ?? HAIR);
  if (o.face) addFace(b, x, y, z, yaw, s, o.face);
  // A spy: a dark hooded cloak, the hood drawn over the head and down the back.
  if (o.role === 'spy') {
    b.part(x, y, z, yaw, s, 0, 0.9, -0.02, 0, 0, 0, 0, 0.32, 0.26, 0.32, SPY_HOOD);
    b.part(x, y, z, yaw, s, 0, 1.02, -0.06, 0, 0, 0, 0, 0.22, 0.06, 0.22, SPY_HOOD);
    b.part(x, y, z, yaw, s, 0, 0.4, -0.15, 0.08, 0.72, -0.1, 0, 0.44, 0.62, 0.06, SPY_HOOD);
  }
  // Arms swing opposite to the legs.
  const archer = o.role === 'archer' || o.role === 'crossbowman';
  const armSwing = c ? (archer ? -1.45 : -1.25 - c.thrust * 0.5) : o.working ? Math.sin(o.phase * 2) * 1.1 - 0.6 : -swing * 0.8;
  const shieldArm = c ? (archer ? -1.5 : -0.9 - c.guard * 0.6) : -swing * 0.8;
  b.part(x, y, z, yaw, s, -0.26, 0.56, 0, shieldArm, 0.7, 0, 0, 0.1, 0.3, 0.12, armoured ? HELM : tunic);
  b.part(x, y, z, yaw, s, 0.26, 0.56, 0, armSwing, 0.7, 0, 0, 0.1, 0.3, 0.12, armoured ? HELM : tunic);
  if (armoured) {
    // Elbow plates and steel gauntlets.
    b.part(x, y, z, yaw, s, -0.26, 0.56, 0.02, shieldArm, 0.7, 0, 0, 0.12, 0.05, 0.13, STEEL_LIGHT);
    b.part(x, y, z, yaw, s, 0.26, 0.56, 0.02, armSwing, 0.7, 0, 0, 0.12, 0.05, 0.13, STEEL_LIGHT);
    b.part(x, y, z, yaw, s, -0.26, 0.43, 0, shieldArm, 0.7, 0, 0, 0.11, 0.05, 0.13, STEEL_DARK);
    b.part(x, y, z, yaw, s, 0.26, 0.43, 0, armSwing, 0.7, 0, 0, 0.11, 0.05, 0.13, STEEL_DARK);
  }

  // Hats.
  switch (o.role) {
    case 'farmer':
      b.part(x, y, z, yaw, s, 0, 1.02, 0, 0, 0, 0, 0, 0.56, 0.05, 0.56, STRAW);
      b.part(x, y, z, yaw, s, 0, 1.08, 0, 0, 0, 0, 0, 0.26, 0.1, 0.26, STRAW);
      break;
    case 'gatherer':
      b.part(x, y, z, yaw, s, 0, 0.94, -0.03, 0, 0, 0, 0, 0.32, 0.2, 0.3, HOOD);
      break;
    case 'builder':
      b.part(x, y, z, yaw, s, 0, 1.03, 0.02, 0, 0, 0, 0, 0.3, 0.07, 0.34, CAP);
      break;
    case 'hunter':
      // A green hood with a feather.
      b.part(x, y, z, yaw, s, 0, 0.98, -0.03, 0, 0, 0, 0, 0.32, 0.18, 0.32, rgb('#3f6a32'));
      b.part(x, y, z, yaw, s, 0.1, 1.1, -0.1, 0, 0, 0, 0, 0.03, 0.16, 0.06, rgb('#c8303a'));
      break;
    case 'trader':
      // A broad travelling hat.
      b.part(x, y, z, yaw, s, 0, 1.02, 0, 0, 0, 0, 0, 0.5, 0.04, 0.5, rgb('#6b4a2a'));
      b.part(x, y, z, yaw, s, 0, 1.08, 0, 0, 0, 0, 0, 0.28, 0.1, 0.28, rgb('#6b4a2a'));
      break;
    case 'taxman':
      // A tall black hat with a gold band.
      b.part(x, y, z, yaw, s, 0, 1.1, 0, 0, 0, 0, 0, 0.26, 0.2, 0.26, rgb('#1e1b1a'));
      b.part(x, y, z, yaw, s, 0, 1.03, 0, 0, 0, 0, 0, 0.27, 0.04, 0.27, GOLD);
      break;
    case 'woodcutter':
      // A red knitted cap.
      b.part(x, y, z, yaw, s, 0, 1.03, -0.02, 0, 0, 0, 0, 0.3, 0.1, 0.3, rgb('#a8392c'));
      b.part(x, y, z, yaw, s, 0, 1.1, -0.06, 0, 0, 0, 0, 0.1, 0.08, 0.1, rgb('#a8392c'));
      break;
    case 'miner':
      // A leather hood with a little lamp.
      b.part(x, y, z, yaw, s, 0, 1.02, -0.02, 0, 0, 0, 0, 0.32, 0.1, 0.32, rgb('#5b4632'));
      b.part(x, y, z, yaw, s, 0, 1.04, 0.15, 0, 0, 0, 0, 0.08, 0.06, 0.04, rgb('#ffd23a'));
      break;
    case 'chief':
    case 'warchief':
      b.part(x, y, z, yaw, s, 0, 1.06, 0, 0, 0, 0, 0, 0.3, 0.1, 0.3, GOLD);
      b.part(x, y, z, yaw, s, 0, 1.14, 0, 0, 0, 0, 0, 0.08, 0.08, 0.08, CAPE);
      break;
    case 'hero':
      // Bare-headed so the face shows; a royal wears a crown, others their own hair and a mail coif at the neck.
      b.part(x, y, z, yaw, s, 0, 0.74, 0, 0, 0, 0, 0, 0.32, 0.06, 0.3, MAIL);
      if (o.crown) {
        b.part(x, y, z, yaw, s, 0, 1.06, 0, 0, 0, 0, 0, 0.3, 0.1, 0.3, GOLD);
        b.part(x, y, z, yaw, s, 0, 1.14, 0, 0, 0, 0, 0, 0.08, 0.08, 0.08, CAPE);
      }
      break;
    case 'archer':
      // A leather cap with a feather.
      b.part(x, y, z, yaw, s, 0, 1.02, 0, 0, 0, 0, 0, 0.3, 0.08, 0.32, CAP);
      b.part(x, y, z, yaw, s, 0.12, 1.1, -0.06, 0, 0, 0, 0, 0.03, 0.14, 0.08, rgb('#f4efe2'));
      break;
    case 'militia':
      // Bare-headed townsfolk.
      b.part(x, y, z, yaw, s, 0, 1.01, -0.02, 0, 0, 0, 0, 0.3, 0.06, 0.3, HAIR);
      break;
    case 'pikeman':
      // An open helmet with a brim.
      b.part(x, y, z, yaw, s, 0, 1.03, 0, 0, 0, 0, 0, 0.32, 0.12, 0.32, HELM);
      b.part(x, y, z, yaw, s, 0, 0.98, 0, 0, 0, 0, 0, 0.4, 0.03, 0.4, HELM);
      break;
    case 'soldier':
    case 'swordsman':
      b.part(x, y, z, yaw, s, 0, 1.03, 0, 0, 0, 0, 0, 0.32, 0.12, 0.32, HELM);
      b.part(x, y, z, yaw, s, 0, 1.13, -0.02, 0, 0, 0, 0, 0.07, 0.09, 0.28, tunic);
      if (o.role === 'swordsman') b.part(x, y, z, yaw, s, 0, 0.62, 0.005, 0, 0, 0, 0, 0.44, 0.2, 0.27, HELM); // a mail shirt
      break;
    case 'crossbowman':
      b.part(x, y, z, yaw, s, 0, 1.02, 0, 0, 0, 0, 0, 0.32, 0.1, 0.32, HELM);
      b.part(x, y, z, yaw, s, 0, 1.0, 0, 0, 0, 0, 0, 0.42, 0.03, 0.42, HELM);
      break;
    case 'horseman':
      b.part(x, y, z, yaw, s, 0, 1.02, -0.02, 0, 0, 0, 0, 0.32, 0.1, 0.32, rgb('#5b4632'));
      break;
    case 'knight':
      // A great helm with a slit, a plume in the people's colour, and plate on the body.
      b.part(x, y, z, yaw, s, 0, 0.88, 0, 0, 0, 0, 0, 0.32, 0.34, 0.32, METAL);
      b.part(x, y, z, yaw, s, 0, 0.9, 0.161, 0, 0, 0, 0, 0.22, 0.03, 0.01, rgb('#1e1e22'));
      b.part(x, y, z, yaw, s, 0, 1.1, -0.04, 0, 0, 0, 0, 0.07, 0.12, 0.24, tunic);
      b.part(x, y, z, yaw, s, 0, 0.6, 0.005, 0, 0, 0, 0, 0.44, 0.26, 0.27, METAL);
      break;
    case 'wanderer':
    case 'idle':
      b.part(x, y, z, yaw, s, 0, 1.01, -0.02, 0, 0, 0, 0, 0.3, 0.06, 0.3, HAIR);
      break;
    default:
      break;
  }

  // Tools, held in the right hand; they swing with the arm when working.
  const hand = (cy: number, sx: number, sy: number, sz: number, col: [number, number, number], cz = 0.1) =>
    b.part(x, y, z, yaw, s, 0.32, cy, cz, armSwing, 0.7, 0, 0, sx, sy, sz, col);
  switch (o.role) {
    case 'farmer':
      hand(0.55, 0.05, 0.7, 0.05, WOOD);
      hand(0.22, 0.05, 0.05, 0.2, METAL, 0.18);
      break;
    case 'gatherer':
      hand(0.5, 0.05, 0.5, 0.05, WOOD);
      hand(0.72, 0.04, 0.14, 0.14, METAL, 0.16);
      break;
    case 'builder':
      hand(0.5, 0.05, 0.4, 0.05, WOOD);
      hand(0.72, 0.14, 0.12, 0.2, CAP, 0.12);
      break;
    case 'hunter':
      // Bow in the left hand, quiver on the back.
      b.part(x, y, z, yaw, s, 0.1, 0.6, -0.17, 0, 0, 0, 0, 0.11, 0.36, 0.11, CAP);
      b.part(x, y, z, yaw, s, -0.32, 0.55, 0.1, 0, 0, 0, 0, 0.04, 0.5, 0.04, WOOD);
      b.part(x, y, z, yaw, s, -0.32, 0.55, 0.15, 0, 0, 0, 0, 0.015, 0.44, 0.015, rgb('#e8e2d0'));
      break;
    case 'trader':
      b.part(x, y, z, yaw, s, 0.32, 0.5, 0.12, 0, 0, 0, 0, 0.05, 1.0, 0.05, STAFF);
      // A purse at the belt.
      b.part(x, y, z, yaw, s, -0.18, 0.42, 0.12, 0, 0, 0, 0, 0.1, 0.12, 0.08, rgb('#8a5a2c'));
      break;
    case 'taxman':
      // The strongbox, carried in both arms.
      b.part(x, y, z, yaw, s, 0, 0.58, 0.22, 0, 0, 0, 0, 0.3, 0.2, 0.2, rgb('#6b4423'));
      b.part(x, y, z, yaw, s, 0, 0.68, 0.22, 0, 0, 0, 0, 0.32, 0.03, 0.22, GOLD);
      b.part(x, y, z, yaw, s, 0, 0.6, 0.325, 0, 0, 0, 0, 0.06, 0.06, 0.01, GOLD);
      break;
    case 'woodcutter':
      // An axe: long haft, broad head.
      if (o.carrying) break;
      hand(0.5, 0.05, 0.6, 0.05, WOOD);
      hand(0.76, 0.04, 0.16, 0.2, METAL, 0.2);
      break;
    case 'miner':
      // A pick: haft with a head pointing both ways.
      if (o.carrying) break;
      hand(0.5, 0.05, 0.6, 0.05, WOOD);
      hand(0.78, 0.04, 0.06, 0.42, METAL, 0.1);
      break;
    case 'swordsman': {
      // A sword in the right hand, swung when striking; a round shield on the left.
      hand(0.52, 0.07, 0.06, 0.07, rgb('#5b3a20'), 0.12);
      hand(0.52, 0.16, 0.03, 0.05, METAL, 0.12);
      hand(0.52, 0.04, 0.05, 0.5, METAL, 0.42);
      const g = c ? c.guard : 0;
      b.part(x, y, z, yaw, s, -0.3 + g * 0.1, 0.58 + g * 0.14, 0.18 + g * 0.08, 0, 0, 0, 0, 0.4, 0.4, 0.06, tunic);
      b.part(x, y, z, yaw, s, -0.3 + g * 0.1, 0.58 + g * 0.14, 0.22 + g * 0.08, 0, 0, 0, 0, 0.12, 0.12, 0.04, METAL);
      break;
    }
    case 'pikeman': {
      // A very long pike, levelled at the enemy in a fight, held upright on the march.
      if (c) {
        const reach = 0.3 + c.thrust * 0.4;
        b.part(x, y, z, yaw, s, 0.22, 0.7, reach + 0.6, 0, 0, 0, 0, 0.05, 0.05, 2.1, WOOD);
        b.part(x, y, z, yaw, s, 0.22, 0.7, reach + 1.7, 0, 0, 0, 0, 0.07, 0.07, 0.16, METAL);
      } else {
        b.part(x, y, z, yaw, s, 0.3, 1.05, 0.08, 0, 0, 0, 0, 0.05, 2.1, 0.05, WOOD);
        b.part(x, y, z, yaw, s, 0.3, 2.15, 0.08, 0, 0, 0, 0, 0.07, 0.16, 0.07, METAL);
      }
      break;
    }
    case 'militia': {
      // A pitchfork or a woodsman's axe, whatever came to hand.
      hand(0.55, 0.05, 0.75, 0.05, WOOD);
      if (o.phase % 2 > 1) hand(0.9, 0.16, 0.05, 0.04, METAL, 0.1);
      else hand(0.8, 0.04, 0.16, 0.2, METAL, 0.2);
      break;
    }
    case 'crossbowman': {
      // A crossbow held level in front, a bolt case at the hip.
      b.part(x, y, z, yaw, s, 0.18, 0.44, -0.05, 0, 0, 0, 0, 0.08, 0.24, 0.08, CAP);
      const up = c ? 0.12 : 0;
      b.part(x, y, z, yaw, s, 0.05, 0.62 + up, 0.3, 0, 0, 0, 0, 0.06, 0.06, 0.5, WOOD);
      b.part(x, y, z, yaw, s, 0.05, 0.64 + up, 0.52, 0, 0, 0, 0, 0.48, 0.04, 0.05, METAL);
      b.part(x, y, z, yaw, s, 0.05, 0.645 + up, 0.46, 0, 0, 0, 0, 0.46, 0.012, 0.012, rgb('#e8e2d0'));
      break;
    }
    case 'soldier':
    case 'horseman':
    case 'knight':
    case 'warchief':
    case 'hero': {
      if (c) {
        // Spear levelled at the enemy, drawn back and driven forward; shield up to catch blows.
        const reach = 0.2 + c.thrust * 0.45;
        b.part(x, y, z, yaw, s, 0.3, 0.66, reach + 0.25, 0, 0, 0, 0, 0.05, 0.05, 1.25, WOOD);
        b.part(x, y, z, yaw, s, 0.3, 0.66, reach + 0.92, 0, 0, 0, 0, 0.08, 0.08, 0.16, METAL);
        const gx = -0.3 + c.guard * 0.12;
        const gy = 0.58 + c.guard * 0.16;
        const gz = 0.2 + c.guard * 0.1;
        b.part(x, y, z, yaw, s, gx, gy, gz, 0, 0, 0, 0, 0.42, 0.44, 0.06, tunic);
        b.part(x, y, z, yaw, s, gx, gy, gz + 0.04, 0, 0, 0, 0, 0.1, 0.1, 0.04, GOLD);
        break;
      }
      // Spear upright (thrust forward when striking) and a shield on the other arm.
      const thrust = o.working ? 0.25 + Math.sin(o.phase * 2) * 0.15 : 0;
      b.part(x, y, z, yaw, s, 0.32, 0.7, 0.08 + thrust, 0, 0, 0, 0, 0.05, 1.25, 0.05, WOOD);
      b.part(x, y, z, yaw, s, 0.32, 1.38, 0.08 + thrust, 0, 0, 0, 0, 0.09, 0.16, 0.09, METAL);
      b.part(x, y, z, yaw, s, -0.32, 0.56, 0.08, 0, 0, 0, 0, 0.08, 0.42, 0.4, tunic);
      b.part(x, y, z, yaw, s, -0.37, 0.56, 0.08, 0, 0, 0, 0, 0.04, 0.1, 0.1, GOLD);
      break;
    }
    case 'archer': {
      // Quiver on the back, bow in the left hand.
      b.part(x, y, z, yaw, s, 0.1, 0.6, -0.17, 0, 0, 0, 0, 0.11, 0.36, 0.11, CAP);
      b.part(x, y, z, yaw, s, 0.1, 0.82, -0.17, 0, 0, 0, 0, 0.08, 0.08, 0.08, rgb('#f4efe2'));
      if (c) {
        // Bow held out in front; the right hand draws the string back, then lets go.
        const draw = Math.max(0, -c.thrust);
        b.part(x, y, z, yaw, s, -0.08, 0.7, 0.42, 0, 0, 0, 0, 0.04, 0.46, 0.04, WOOD);
        b.part(x, y, z, yaw, s, -0.08, 0.95, 0.37, 0, 0, 0, 0, 0.04, 0.08, 0.08, WOOD);
        b.part(x, y, z, yaw, s, -0.08, 0.45, 0.37, 0, 0, 0, 0, 0.04, 0.08, 0.08, WOOD);
        const sz = 0.33 - draw * 0.16;
        b.part(x, y, z, yaw, s, -0.08, 0.7, sz, 0, 0, 0, 0, 0.015, 0.46, 0.015, rgb('#e8e2d0'));
        if (c.thrust <= 0.1) b.part(x, y, z, yaw, s, -0.08, 0.7, sz + 0.18, 0, 0, 0, 0, 0.025, 0.025, 0.42, WOOD);
      } else {
        b.part(x, y, z, yaw, s, -0.32, 0.55, 0.1, 0, 0, 0, 0, 0.04, 0.5, 0.04, WOOD);
        b.part(x, y, z, yaw, s, -0.32, 0.55, 0.15, 0, 0, 0, 0, 0.015, 0.44, 0.015, rgb('#e8e2d0'));
      }
      break;
    }
    case 'wanderer':
      b.part(x, y, z, yaw, s, 0.32, 0.5, 0.12, 0, 0, 0, 0, 0.05, 1.0, 0.05, STAFF);
      break;
    default:
      break;
  }
  if (o.carrying === 'wood') {
    // Logs on the shoulder, held with both hands.
    b.part(x, y, z, yaw, s, 0.05, 1.12, 0, 0, 0, 0, 0, 0.11, 0.11, 0.7, WOOD);
    b.part(x, y, z, yaw, s, -0.08, 1.14, 0.02, 0, 0, 0, 0, 0.1, 0.1, 0.62, rgb('#6b4423'));
  } else if (o.carrying === 'meat') {
    // A carcass over the shoulders.
    b.part(x, y, z, yaw, s, 0, 1.1, -0.04, 0, 0, 0, 0, 0.5, 0.14, 0.16, rgb('#8a5a3a'));
    b.part(x, y, z, yaw, s, -0.27, 1.02, -0.04, 0, 0, 0, 0, 0.06, 0.14, 0.06, rgb('#5e3a22'));
    b.part(x, y, z, yaw, s, 0.27, 1.02, -0.04, 0, 0, 0, 0, 0.06, 0.14, 0.06, rgb('#5e3a22'));
  } else if (o.carrying === 'food') {
    b.part(x, y, z, yaw, s, 0, 1.18, 0, 0, 0, 0, 0, 0.26, 0.2, 0.26, FOOD);
  } else if (o.carrying) {
    // A basket of stone or ore carried in front.
    b.part(x, y, z, yaw, s, 0, 0.6, 0.24, 0, 0, 0, 0, 0.3, 0.16, 0.2, rgb('#9c7a4e'));
    b.part(x, y, z, yaw, s, -0.05, 0.7, 0.24, 0, 0, 0, 0, 0.12, 0.08, 0.12, ORE_COLOR[o.carrying]);
    b.part(x, y, z, yaw, s, 0.07, 0.69, 0.22, 0, 0, 0, 0, 0.1, 0.07, 0.1, ORE_COLOR[o.carrying]);
  }
}
