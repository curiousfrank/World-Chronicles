// Draws the world in 3D blocks (voxels), seen from a tilted camera that can
// turn. Reads the simulation, never changes it. Flat things that must stay
// readable (names, battle badges, god-power effects) are drawn on a 2D layer
// on top.

import * as THREE from 'three';
import type { World } from '../sim/world';
import { walkable } from '../sim/world';
import type { Sim, Village } from '../sim/sim';
import { CONFIG } from '../config';
import { Tile } from '../sim/tiles';
import { PeopleLayer } from '../render/people';
import { Effects } from '../render/effects';
import { ActorLayer, type Actor } from '../render/actors';
import type { Fort } from '../sim/forts';
import { housesDrawn, houseSpot, townSpread, townStreets } from '../sim/town';
import { stageOf, type DamageStage } from '../sim/fire';
import { BattleTracker, paintSwordsBadge, type Battle } from '../render/battles';
import { Camera3D } from './camera3d';
import { CubeBatch, rgb } from './cubes';
import { addAnimal, addFigure, addMule, figureScale, HAIR_COLOURS, ORE_COLOR, type Figure3DOpts, type Mood3D, type Role3D } from './figures3d';
import { civicSpots, fieldTiles, pastureSpot, resetSites, shipyardSpot, storeSpot, workSites } from '../sim/sites';
import { CIVIC, type BuildingId } from '../sim/buildings';
import type { TroopClass } from '../sim/war';
import type { Good } from '../sim/resources';
import { dropSpot, type Carrier, type HaulCart } from '../render/actors';
import { alongTrail } from '../sim/nav';

const BAND_COLOR = '#f4efe2';
/** How far each of the royal family strays from their spot at home: the ruler, the consort, the children. */
const ROYAL_SPREAD = { c: 0.16, q: 0.2, h: 0.3 };

/** Where the royal family spends its days at home: just out in front of the keep's door, or on the square before there is a keep. */
function royalHome(cap: Village): [number, number] {
  return cap.keepLevel >= 1 ? [cap.x + 0.5, cap.y + 1.1] : [cap.x + 0.5, cap.y + 0.5];
}

/** Royal children are out of doors about a quarter of the time, each on their own rhythm. */
function outToPlay(id: number, now: number): boolean {
  const period = CONFIG.royals.playPeriodSeconds;
  return ((now / period + ((id * 0.6180339) % 1)) % 1) < CONFIG.people.childrenOutShare;
}

const BAND_SPREAD = 0.9;

// Block colours for each kind of land.
const TILE_COLORS: Record<Tile, string[]> = {
  [Tile.Water]: ['#3f86c9', '#4690d2', '#3a7fc0'],
  [Tile.Grassland]: ['#7dbb56', '#7ab853', '#80be59'],
  [Tile.Forest]: ['#5a9a47', '#579745', '#5d9d4a'],
  [Tile.Desert]: ['#e6d394', '#e3cf8f', '#e9d79a'],
  [Tile.Mountains]: ['#8f8a84', '#878079', '#99938c'],
};

function hash(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function mix(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function shadeHex(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, v + amt));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

const WALL = rgb('#d8b98a');
const DOOR = rgb('#5a3a22');
const LIT_DOOR = rgb('#ffcf6a');
const THATCH = rgb('#d39a48');
const THATCH_DARK = rgb('#b8802f');
const POLE = rgb('#7a5230');
const ROAD = rgb('#b59a6c');
const PAVE_DARK = rgb('#5e5247');
const PAVE_LIGHT = rgb('#a89a86');
const ASH = rgb('#3a3430');
const ARROW_SHAFT = rgb('#c9a36a');
const ROCK_GREY = rgb('#8d8a82');
const RUBBLE = rgb('#6f6a5f');
const ARROW_TIP = rgb('#3d3b38');
const ARROW_FLETCH = rgb('#f4efe2');
const STONE = rgb('#a29c90');
const STONE_DARK = rgb('#7d776d');
const LOG = rgb('#8a5c30');
const LOG_DARK = rgb('#6b4423');
const HULL = rgb('#8a5a32');
const TENT = rgb('#d8c9a3');
const TENT_DARK = rgb('#a8946a');
const HULL_DARK = rgb('#5a3a1e');
const HULL_LIGHT = rgb('#c49a62');
const BARREL = rgb('#7a4e2a');
/** Height of the walk along the top of a palisade (1) or stone wall (2), where archers stand. */
const WALL_TOP: Record<number, number> = { 1: 0.62, 2: 1.2 };
const IRON = rgb('#3d3b38');
const IRON_HURT = rgb('#5d4b3a');
const DOOR_HURT = rgb('#3e2a1c');
const WINDOW = rgb('#2a2622');
const DUST = rgb('#cbb68c');
const CHAR = rgb('#1f1a17');
const SMOKE = rgb('#6b6a68');
const FIRE_ORANGE = rgb('#ff7a1a');
const FIRE_YELLOW = rgb('#ffd23a');
const GOLD = rgb('#f2c230');
const SNOW: [number, number, number] = [0.93, 0.95, 0.98];
const ICE: [number, number, number] = [0.78, 0.88, 0.95];
const DROUGHT = rgb('#b07028');
const PIT = rgb('#2e2924');
const STONE_LIGHT = rgb('#c4beb2');
const TRACK = rgb('#a88d60');
const TRACK_DARK = rgb('#8f7550');
const PLANK = rgb('#9b6b3a');
const PLANK_DARK = rgb('#7f552c');
const LOG_END = rgb('#d9b27a');
const ROPE = rgb('#d8c79a');
const FISH_SILVER = rgb('#c9d6de');
const FISH_BACK = rgb('#4f6f86');
const FISH_FIN = rgb('#8aa2b4');
const FISH_EYE = rgb('#111111');
const SHOAL_DARK = rgb('#2c5a78');
const FOOTING = rgb('#8d877c');
const CROP_GREEN = rgb('#7fae46');
const CROP_GOLD = rgb('#d9b84a');
const FURROW = rgb('#8a6a42');
const SAIL = rgb('#efe6cf');
const MILL_WALL = rgb('#e3d6b8');
const CLAY = rgb('#b9714a');
const AWNING_A = rgb('#c8553d');
const AWNING_B = rgb('#e8d9a8');
const ANIMAL_SIZE: Record<string, number> = { pig: 0.85, cattle: 1.05, horse: 1.1, sheep: 0.8 };
const WARE_COLOR: Record<string, [number, number, number]> = {
  food: rgb('#e8c34e'),
  wood: rgb('#8a5c30'),
  stone: rgb('#b5aea2'),
  iron: rgb('#8a4a32'),
  gold: rgb('#f2c230'),
  silver: rgb('#dfe6ec'),
  wool: rgb('#f1ede2'),
  leather: rgb('#8b5a35'),
  horses: rgb('#6e4a2e'),
};
const TIMBER = rgb('#5b3a20');
const SHUTTER = rgb('#4f6b3a');
const SHINGLE = rgb('#8a5236');
const TILE_RED = rgb('#a8452f');
const CROWD_HEX = ['#c8463a', '#3a6fb8', '#e8c040', '#6e9a4a', '#e8e2d6', '#8a5aa8'];
const SHINGLE_DARK = rgb('#6f3f2a');
const HIT_RED = rgb('#ff2a1a');
const TROOP_ROLE: Record<TroopClass, Role3D> = { spear: 'soldier', archer: 'archer', sword: 'swordsman', pike: 'pikeman', crossbow: 'crossbowman', horse: 'horseman', knight: 'knight', militia: 'militia' };

/** "King Orra" or "Queen Orra". */
function ruler(c: { name: string; sex: string }, rebel = false): string {
  // A rebel holds no crown until other rulers recognise the realm.
  if (rebel) return `Rebel ${c.sex === 'f' ? 'lady' : 'lord'} ${c.name}`;
  return `${c.sex === 'f' ? 'Queen' : 'King'} ${c.name}`;
}

/** A five-pointed gold star, centred at (x, y), of radius r. */
function drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(0,0,0,0.7)';
  ctx.stroke();
  ctx.fillStyle = '#ffcc33';
  ctx.fill();
}

/** How far a frontier fort's palisade stands from its keep: wider the more soldiers are stationed there. */
function fortRadius(garrison: number): number {
  return 2.0 + 0.12 * Math.min(CONFIG.strongholds.stoneUpgrade.garrison, Math.max(0, garrison));
}

/** A little fort, centred at (x, y), w wide: a crenellated wall with a tower and a pennant in the nation's colour. */
function drawFortIcon(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, stone: boolean, flag: string): void {
  const h = w * 0.7;
  const l = x - w / 2;
  const b = y + h / 2;
  const m = w / 7; // merlon width
  ctx.beginPath();
  // The wall with merlons along the top, and a taller tower in the middle.
  ctx.moveTo(l, b);
  ctx.lineTo(l, b - h * 0.75);
  for (let i = 0; i < 7; i++) {
    const x0 = l + i * m;
    const tower = i === 3;
    const top = tower ? b - h * 1.15 : b - h * 0.75;
    if (i % 2 === 0 || tower) {
      ctx.lineTo(x0, top);
      ctx.lineTo(x0 + m, top);
    } else {
      ctx.lineTo(x0, b - h * 0.58);
      ctx.lineTo(x0 + m, b - h * 0.58);
    }
  }
  ctx.lineTo(l + w, b - h * 0.75);
  ctx.lineTo(l + w, b);
  ctx.closePath();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.stroke();
  ctx.fillStyle = stone ? '#bdb6a8' : '#9a6a3c';
  ctx.fill();
  // The gate.
  ctx.fillStyle = '#2a1c10';
  ctx.fillRect(x - m * 0.5, b - h * 0.4, m, h * 0.4);
  // The pennant on the tower.
  const px = x;
  const pt = b - h * 1.15;
  ctx.beginPath();
  ctx.moveTo(px, pt);
  ctx.lineTo(px, pt - h * 0.45);
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = '#222';
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(px, pt - h * 0.45);
  ctx.lineTo(px + w * 0.32, pt - h * 0.33);
  ctx.lineTo(px, pt - h * 0.21);
  ctx.closePath();
  ctx.fillStyle = flag;
  ctx.fill();
}

/** A little three-pointed crown, centred at (x, y), w wide. */
function drawCrown(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, color: string): void {
  const h = w * 0.8;
  const l = x - w / 2;
  const t = y - h / 2;
  ctx.beginPath();
  ctx.moveTo(l, t + h);
  ctx.lineTo(l, t + h * 0.2);
  ctx.lineTo(l + w * 0.25, t + h * 0.55);
  ctx.lineTo(x, t);
  ctx.lineTo(l + w * 0.75, t + h * 0.55);
  ctx.lineTo(l + w, t + h * 0.2);
  ctx.lineTo(l + w, t + h);
  ctx.closePath();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fill();
}

/** Mountains stand this much higher, so they rise above the highest hills. */
const MOUNT_LIFT = 0.8;

/** A track out to a work camp stays this many months after the crew last worked there. */
const TRACK_KEEP_MONTHS = 36;

export class Renderer3D {
  private overlay: CanvasRenderingContext2D;
  private gl: THREE.WebGLRenderer;
  private glCanvas: HTMLCanvasElement;
  private scene = new THREE.Scene();
  private hemi = new THREE.HemisphereLight('#fff1d8', '#5a5048', 1.15);
  private sun = new THREE.DirectionalLight('#ffe4bc', 2.5);
  /** Open sea beyond the edge of the map, so a low view sees water to the horizon. */
  private sea = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshLambertMaterial({ color: '#1f4f8a' }));
  private fog = new THREE.Fog('#c9d6e0', 100, 400);
  private skyColor = new THREE.Color();
  private material = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  private glowMaterial = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  private cubes: CubeBatch;
  private glow: CubeBatch;

  // The land, built once per world.
  private mapWorld: World | null = null;
  private landVersion = 0;
  /** Ground cleared of trees for frontier forts (centre and radius), and the key it was built for. */
  private clearings: { x: number; y: number; r: number }[] = [];
  private clearingsKey = '';
  private landBuiltAt = 0;
  private terrain: THREE.InstancedMesh | null = null;
  /** Each tree part's own colour, before any snow. */
  private treeBase: Float32Array | null = null;
  /** Snow lying this month (0 to about 0.9), for roofs. */
  private snowNow = 0;
  private trees: THREE.InstancedMesh | null = null;
  private baseColors: Float32Array = new Float32Array(0);
  /** Top of the land at each tile. */
  private tops: Float32Array = new Float32Array(0);
  private borderLines: THREE.LineSegments | null = null;
  private colorSig = '';

  readonly people = new PeopleLayer();
  readonly actors = new ActorLayer();
  readonly effects = new Effects();
  readonly battles = new BattleTracker();
  readonly battleSpots: { battle: Battle; x: number; y: number; r: number }[] = [];
  /** Where each chief was drawn, in world tiles, for clicking. */
  readonly chiefSpots = new Map<number, { x: number; y: number }>();
  /** Where each hero in the field was drawn, in world tiles, for clicking. */
  readonly heroSpots = new Map<number, { x: number; y: number }>();
  /** Chiefs and heroes in the field this frame, for name tags. */
  private leaderTags: { x: number; y: number; h: number; text: string; crown?: 'gold' | 'silver' }[] = [];
  brush: { x: number; y: number; r: number; color: string } | null = null;
  tickFraction = 0;
  /** Month of the year (0-11) being drawn. */
  private month = 0;
  private roadVersion = -1;
  private roadSim: Sim | null = null;
  private roadTiles: number[] = [];
  /** Village id -> work sites lately worked (key kind|x|y), so tracks don't flicker as crews come and go. */
  private siteMemory = new Map<number, Map<string, { site: ReturnType<typeof workSites>[number]; tick: number }>>();
  walkSpeed = 1;
  peoplePerCircle = 10;
  circlesDrawn = 0;
  private pulseClock = 0;
  private yaws = new WeakMap<object, number>();

  constructor(private canvas: HTMLCanvasElement, public camera: Camera3D) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available in this browser.');
    this.overlay = ctx;
    this.glCanvas = document.createElement('canvas');
    this.glCanvas.className = 'gl-view';
    canvas.parentElement!.insertBefore(this.glCanvas, canvas);
    this.gl = new THREE.WebGLRenderer({ canvas: this.glCanvas, antialias: true });
    this.gl.setClearColor('#1b2a44');
    // Soft shadows give the blocks depth.
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.hemi, this.sun, this.sun.target);
    this.cubes = new CubeBatch(CONFIG.voxel.maxCubes, this.material);
    this.cubes.mesh.castShadow = true;
    this.cubes.mesh.receiveShadow = true;
    this.glow = new CubeBatch(6000, this.glowMaterial);
    this.scene.add(this.cubes.mesh, this.glow.mesh);
    this.sea.rotation.x = -Math.PI / 2;
    this.sea.receiveShadow = true;
    this.scene.add(this.sea);
    this.scene.fog = this.fog;
  }

  /** Height of the land top at a world point. */
  groundAt(wx: number, wy: number): number {
    const w = this.mapWorld;
    if (!w) return CONFIG.voxel.landHeight;
    const x = Math.max(0, Math.min(w.width - 1, Math.floor(wx)));
    const y = Math.max(0, Math.min(w.height - 1, Math.floor(wy)));
    return this.tops[y * w.width + x];
  }

  // ---------------------------------------------------------------- the land

  private buildLand(world: World): void {
    const v = CONFIG.voxel;
    const { width: W, height: H, tiles } = world;
    for (const m of [this.terrain, this.trees]) {
      if (m) {
        this.scene.remove(m);
        m.geometry.dispose();
        m.dispose();
      }
    }
    // How far each water tile is from land, for deeper colours out at sea.
    const depth = new Int8Array(W * H).fill(9);
    for (let i = 0; i < W * H; i++) if (tiles[i] !== Tile.Water) depth[i] = 0;
    for (let pass = 1; pass < 5; pass++) {
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (depth[i] !== 9) continue;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < W && ny < H && depth[ny * W + nx] === pass - 1) {
            depth[i] = pass;
            break;
          }
        }
      }
    }
    // Mountains rise higher the deeper they sit inside a range.
    this.tops = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const t = tiles[i] as Tile;
      let h = v.landHeight;
      if (t === Tile.Water) h = v.waterHeight - Math.min(4, depth[i]) * 0.06;
      else if (t === Tile.Desert) h = v.landHeight - 0.1;
      if (t !== Tile.Water && t !== Tile.Mountains) {
        // Hills, mounds and valleys, in low steps like terraces.
        h += world.elev?.[i] ?? 0;
      } else if (t === Tile.Mountains) {
        let n = 0;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < W && ny < H && tiles[ny * W + nx] === Tile.Mountains) n++;
        }
        h = v.landHeight + MOUNT_LIFT + 0.35 + Math.round(((n / 25) * v.mountainExtra + hash(x, y) * 0.5) * 4) / 4;
      }
      this.tops[i] = h;
    }

    const box = new THREE.BoxGeometry(1, 1, 1);
    this.sea.position.set(W / 2, CONFIG.voxel.waterHeight - 0.25, H / 2);
    const terrain = new THREE.InstancedMesh(box, this.material, W * H);
    terrain.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(W * H * 3), 3);
    this.baseColors = new Float32Array(W * H * 3);
    const m = new THREE.Matrix4();
    const bottom = -0.8;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const t = tiles[i] as Tile;
      const top = this.tops[i];
      const gap = t === Tile.Water ? 1 : 0.965;
      m.makeScale(gap, top - bottom, gap).setPosition(x + 0.5, (top + bottom) / 2, y + 0.5);
      terrain.setMatrixAt(i, m);
      const list = TILE_COLORS[t];
      let c = rgb(list[Math.floor(hash(x, y) * list.length)]);
      if (t === Tile.Water) c = mix(c, rgb('#1f4f8a'), Math.min(1, depth[i] / 5));
      if (t === Tile.Water && depth[i] === 1) c = mix(c, rgb('#7cc6e8'), 0.35);
      if (t === Tile.Mountains && top > v.landHeight + MOUNT_LIFT + 2.6) c = mix(c, rgb('#f2f4f6'), 0.5);
      this.baseColors.set(c, i * 3);
    }
    terrain.instanceColor.array.set(this.baseColors);
    terrain.instanceColor.needsUpdate = true;
    terrain.receiveShadow = true;
    terrain.castShadow = true;
    this.terrain = terrain;
    this.scene.add(terrain);

    // Trees, rocks and plants, each built from many small blocks.
    const parts: { x: number; y: number; z: number; sx: number; sy: number; sz: number; c: [number, number, number] }[] = [];
    const put = (x: number, y: number, z: number, sx: number, sy: number, sz: number, c: [number, number, number]) => parts.push({ x, y, z, sx, sy, sz, c });
    const BARK = rgb('#6b4527');
    const BARK_DARK = rgb('#523319');
    const BIRCH = rgb('#e8e4d8');
    const LEAF_A = rgb('#3f7f3a');
    const LEAF_B = rgb('#5aa34e');
    const LEAF_LIGHT = rgb('#8fd06c');
    const PINE_A = rgb('#2f6337');
    const PINE_B = rgb('#3d7a44');
    // A leafy tree: trunk with a fork, and a crown of overlapping clumps.
    const oak = (tx: number, top: number, tz: number, sz: number, seed: number) => {
      const th = (0.2 + hash(seed, 3) * 0.12) * sz;
      put(tx, top + th / 2, tz, 0.07 * sz, th, 0.07 * sz, BARK);
      put(tx + 0.03 * sz, top + th * 0.95, tz, 0.04 * sz, 0.08 * sz, 0.04 * sz, BARK_DARK);
      put(tx, top + 0.015, tz, 0.11 * sz, 0.03, 0.11 * sz, BARK_DARK);
      const cy = top + th + 0.12 * sz;
      const base = mix(LEAF_A, LEAF_B, hash(seed, 7));
      const clumps: [number, number, number, number][] = [
        [0, 0, 0, 0.3], [0.12, -0.04, 0.05, 0.2], [-0.12, -0.03, -0.04, 0.21], [0.03, -0.05, 0.13, 0.19], [-0.04, -0.04, -0.13, 0.2], [0.02, 0.13, 0, 0.18], [0.07, 0.09, -0.06, 0.12], [-0.08, 0.08, 0.07, 0.12],
      ];
      clumps.forEach(([ox, oy, oz, w], j) => {
        const c = j >= 5 ? mix(base, LEAF_LIGHT, 0.35) : mix(base, LEAF_A, hash(seed + j, 11) * 0.4);
        put(tx + ox * sz, cy + oy * sz, tz + oz * sz, w * sz, w * 0.85 * sz, w * sz, c);
      });
    };
    // A pine: thin trunk and tiers of needles narrowing to a point.
    const pine = (tx: number, top: number, tz: number, sz: number, seed: number) => {
      put(tx, top + 0.08 * sz, tz, 0.06 * sz, 0.16 * sz, 0.06 * sz, BARK_DARK);
      const tiers = [0.36, 0.29, 0.22, 0.15, 0.08];
      const col = mix(PINE_A, PINE_B, hash(seed, 5));
      tiers.forEach((w, j) => {
        const y = top + (0.18 + j * 0.1) * sz;
        put(tx, y, tz, w * sz, 0.11 * sz, w * sz, j % 2 ? col : mix(col, PINE_A, 0.5));
        // Ragged edges: a few twigs sticking out of the lower tiers.
        if (j < 3) put(tx + (hash(seed, j) - 0.5) * w * sz * 0.9, y - 0.03 * sz, tz + (hash(j, seed) - 0.5) * w * sz * 0.9, 0.08 * sz, 0.05 * sz, 0.08 * sz, col);
      });
      put(tx, top + 0.72 * sz, tz, 0.04 * sz, 0.08 * sz, 0.04 * sz, col);
    };
    // A birch: pale trunk with dark marks, and a small light crown.
    const birch = (tx: number, top: number, tz: number, sz: number, seed: number) => {
      const th = 0.42 * sz;
      put(tx, top + th / 2, tz, 0.05 * sz, th, 0.05 * sz, BIRCH);
      put(tx, top + th * 0.3, tz, 0.055 * sz, 0.02 * sz, 0.055 * sz, BARK_DARK);
      put(tx, top + th * 0.62, tz, 0.055 * sz, 0.02 * sz, 0.055 * sz, BARK_DARK);
      const c = mix(LEAF_B, LEAF_LIGHT, 0.4 + hash(seed, 2) * 0.3);
      put(tx, top + th + 0.06 * sz, tz, 0.2 * sz, 0.18 * sz, 0.2 * sz, c);
      put(tx + 0.07 * sz, top + th - 0.02 * sz, tz + 0.04 * sz, 0.13 * sz, 0.12 * sz, 0.13 * sz, mix(c, LEAF_B, 0.4));
      put(tx - 0.06 * sz, top + th + 0.0 * sz, tz - 0.05 * sz, 0.12 * sz, 0.12 * sz, 0.12 * sz, c);
      put(tx, top + th + 0.17 * sz, tz, 0.1 * sz, 0.08 * sz, 0.1 * sz, mix(c, LEAF_LIGHT, 0.5));
    };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (tiles[i] !== Tile.Forest) continue;
      if (this.clearings.some((c) => Math.max(Math.abs(x + 0.5 - c.x), Math.abs(y + 0.5 - c.y)) < c.r)) continue;
      const top = this.tops[i];
      // Forests near mountains are mostly pine; elsewhere mostly broadleaf with some birch.
      let nearRock = false;
      for (let dy = -2; dy <= 2 && !nearRock; dy++) for (let dx = -2; dx <= 2; dx++) if (tiles[Math.min(W * H - 1, Math.max(0, (y + dy) * W + x + dx))] === Tile.Mountains) nearRock = true;
      const full = 2 + Math.floor(hash(x + 7, y) * 2);
      // A forest being cut thins out: fewer trees for less standing timber, and stumps where they stood.
      const stock = world.wood ? world.wood[i] / CONFIG.forests.woodPerTile : 1;
      const n = Math.max(1, Math.ceil(full * stock));
      for (let k = n; k < full; k++) put(x + 0.18 + hash(x, y + k * 13) * 0.64, top + 0.04, y + 0.18 + hash(x + k * 17, y) * 0.64, 0.1, 0.08, 0.1, BARK);
      for (let k = 0; k < n; k++) {
        const tx = x + 0.18 + hash(x, y + k * 13) * 0.64;
        const tz = y + 0.18 + hash(x + k * 17, y) * 0.64;
        const sz = 0.8 + hash(x * 3, y + k) * 0.45;
        const seed = x * 131 + y * 17 + k;
        const r = hash(x * 5 + k, y * 3);
        if (r < (nearRock ? 0.7 : 0.15)) pine(tx, top, tz, sz, seed);
        else if (r < (nearRock ? 0.8 : 0.32)) birch(tx, top, tz, sz, seed);
        else oak(tx, top, tz, sz, seed);
      }
      // Undergrowth: ferns and fallen twigs.
      if (hash(x * 13, y * 7) > 0.4) put(x + 0.2 + hash(x, y * 9) * 0.6, top + 0.04, y + 0.2 + hash(x * 9, y) * 0.6, 0.14, 0.08, 0.14, mix(LEAF_A, LEAF_LIGHT, 0.3));
      if (hash(x * 17, y * 3) > 0.7) put(x + 0.2 + hash(x, y * 4) * 0.6, top + 0.02, y + 0.2 + hash(x * 4, y) * 0.6, 0.22, 0.03, 0.04, BARK);
    }
    // Stumps and a few logs where a forest was cut down.
    if (world.felled) {
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (!world.felled[i] || tiles[i] === Tile.Forest) continue;
        const top = this.tops[i];
        for (let k = 0; k < 3; k++) put(x + 0.18 + hash(x, y + k * 13) * 0.64, top + 0.04, y + 0.18 + hash(x + k * 17, y) * 0.64, 0.1, 0.08, 0.1, BARK);
        if (hash(x * 7, y * 11) > 0.6) put(x + 0.5, top + 0.03, y + 0.4, 0.34, 0.05, 0.06, BARK_DARK);
      }
    }
    // Mountains: each square is a cluster of rock columns, stepped toward the peak, snow on the high ones.
    const SNOW = rgb('#f2f4f6');
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (tiles[i] !== Tile.Mountains) continue;
      const top = this.tops[i];
      const rock = mix(rgb('#7d766c'), rgb('#9a9286'), hash(x, y * 3));
      for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++) {
        const px = x + 0.18 + sx * 0.32;
        const pz = y + 0.18 + sy * 0.32;
        const centre = sx === 1 && sy === 1 ? 0.25 : 0;
        const h = 0.08 + hash(x * 3 + sx, y * 5 + sy) * 0.45 + centre + (top - v.landHeight - MOUNT_LIFT) * 0.25;
        const abs = top + h;
        const c = mix(rock, rgb(hash(sx + x, sy + y) > 0.5 ? '#625c54' : '#a8a092'), 0.4);
        const w = 0.3 + hash(x + sx * 7, y + sy * 3) * 0.06;
        put(px, top + h / 2, pz, w, h, w, abs > v.landHeight + MOUNT_LIFT + 2.8 ? mix(c, SNOW, 0.75) : c);
        // Snow caps on the high peaks, loose rocks lower down.
        if (abs > v.landHeight + MOUNT_LIFT + 2.55) put(px, abs + 0.035, pz, w * 0.8, 0.07, w * 0.8, SNOW);
        else if (hash(x + sx, y * 7 + sy) > 0.7) put(px + 0.06, abs + 0.04, pz - 0.05, 0.1, 0.08, 0.1, c);
      }
      // A rocky spire now and then.
      if (hash(x * 31, y * 17) > 0.6) {
        const h = 0.3 + hash(x, y + 9) * 0.35;
        const base = top + 0.08 + (top - v.landHeight - MOUNT_LIFT) * 0.25 + 0.5;
        put(x + 0.5, base + h / 2, y + 0.5, 0.18, h, 0.18, base + h > v.landHeight + MOUNT_LIFT + 3.2 ? SNOW : rock);
      }
    }
    // Grassland and desert: stones, bushes, flowers, tufts of grass; cacti and dunes in the desert.
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const t = tiles[i] as Tile;
      const top = this.tops[i];
      const r = hash(x * 31, y * 17);
      if (t === Tile.Grassland) {
        // Tufts of taller grass.
        for (let k = 0; k < 2; k++) if (hash(x + k * 5, y * 11) > 0.45) put(x + 0.15 + hash(x * 7 + k, y) * 0.7, top + 0.035, y + 0.15 + hash(x, y * 7 + k) * 0.7, 0.05, 0.07, 0.05, rgb(k ? '#6aa84a' : '#8cc663'));
        if (r < 0.06) {
          const bx = x + 0.3 + hash(x, y + 1) * 0.4;
          const bz = y + 0.3 + hash(x + 1, y) * 0.4;
          put(bx, top + 0.05, bz, 0.16, 0.1, 0.13, rgb('#9a9a92'));
          put(bx + 0.09, top + 0.03, bz + 0.05, 0.08, 0.06, 0.08, rgb('#85857d'));
        } else if (r < 0.14) {
          const bx = x + 0.3 + hash(x, y + 2) * 0.4;
          const bz = y + 0.3 + hash(x + 2, y) * 0.4;
          put(bx, top + 0.08, bz, 0.2, 0.16, 0.2, rgb('#5f9e45'));
          put(bx + 0.07, top + 0.13, bz - 0.04, 0.12, 0.1, 0.12, rgb('#73b354'));
          if (r < 0.1) put(bx - 0.06, top + 0.15, bz + 0.05, 0.04, 0.04, 0.04, rgb('#c8303a'));
        } else if (r < 0.2) for (let k = 0; k < 4; k++) put(x + 0.2 + hash(x + k, y + 5) * 0.6, top + 0.03, y + 0.2 + hash(x + 5, y + k) * 0.6, 0.05, 0.06, 0.05, rgb(['#f2e25a', '#f4f0e8', '#e88aa8', '#b08ee8'][k]));
      } else if (t === Tile.Desert) {
        if (r < 0.05) {
          const cx = x + 0.3 + hash(x, y + 4) * 0.4;
          const cz = y + 0.3 + hash(x + 4, y) * 0.4;
          put(cx, top + 0.22, cz, 0.1, 0.44, 0.1, rgb('#4f9a4a'));
          put(cx + 0.09, top + 0.24, cz, 0.08, 0.05, 0.06, rgb('#4f9a4a'));
          put(cx + 0.12, top + 0.3, cz, 0.06, 0.14, 0.06, rgb('#4f9a4a'));
          put(cx - 0.08, top + 0.3, cz, 0.06, 0.05, 0.06, rgb('#4f9a4a'));
          put(cx - 0.1, top + 0.36, cz, 0.05, 0.12, 0.05, rgb('#4f9a4a'));
          if (r < 0.02) put(cx, top + 0.46, cz, 0.05, 0.04, 0.05, rgb('#f07aa0'));
        } else if (r < 0.12) {
          const dx = x + 0.3 + hash(x, y + 6) * 0.4;
          const dz = y + 0.3 + hash(x + 6, y) * 0.4;
          put(dx, top + 0.03, dz, 0.34, 0.06, 0.22, rgb('#d9bf80'));
          put(dx + 0.04, top + 0.07, dz, 0.18, 0.04, 0.14, rgb('#e6d394'));
        } else if (r < 0.15) put(x + 0.3 + hash(x, y + 8) * 0.4, top + 0.04, y + 0.3 + hash(x + 8, y) * 0.4, 0.14, 0.08, 0.12, rgb('#b89a6a'));
      }
    }
    const trees = new THREE.InstancedMesh(box, this.material, Math.max(1, parts.length));
    trees.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, parts.length) * 3), 3);
    parts.forEach((p, i) => {
      m.makeScale(p.sx, p.sy, p.sz).setPosition(p.x, p.y, p.z);
      trees.setMatrixAt(i, m);
      trees.instanceColor!.array.set(p.c, i * 3);
    });
    trees.count = parts.length;
    this.treeBase = new Float32Array(trees.instanceColor.array as Float32Array);
    trees.castShadow = true;
    trees.receiveShadow = true;
    this.trees = trees;
    this.scene.add(trees);
    this.colorSig = '';
    this.camera.groundY = v.landHeight;
  }

  /** Tint claimed land in its people's colour, and dry land in a drought. */
  private recolorLand(sim: Sim): void {
    let droughtCount = 0;
    let droughtSum = 0;
    const { width: W, height: H } = sim.world;
    for (let i = 0; i < W * H; i++) if (sim.droughtUntil[i] > sim.tick) {
      droughtCount++;
      droughtSum += i;
    }
    // Snow in winter: a dusting in December, deep in January and February, and lying into March after a harsh one.
    const snow = this.snowAmount(sim);
    this.snowNow = snow;
    const sig = `${sim.claimVersion}|${droughtCount}|${droughtSum}|${snow}`;
    if (sig === this.colorSig || !this.terrain) return;
    const claimsChanged = !this.colorSig.startsWith(`${sim.claimVersion}|`);
    this.colorSig = sig;
    const colorOf = new Map<number, [number, number, number]>();
    for (const v of sim.villages) colorOf.set(v.id, rgb(v.color));
    const out = this.terrain.instanceColor!.array as Float32Array;
    for (let i = 0; i < W * H; i++) {
      let c: [number, number, number] = [this.baseColors[i * 3], this.baseColors[i * 3 + 1], this.baseColors[i * 3 + 2]];
      const o = sim.owner[i];
      const vc = o ? colorOf.get(o) : undefined;
      if (vc && sim.world.tiles[i] !== Tile.Water) c = mix(c, vc, 0.28);
      if (sim.droughtUntil[i] > sim.tick) c = mix(c, DROUGHT, 0.5);
      if (snow > 0) {
        const t = sim.world.tiles[i];
        // Water freezes pale at the edges only in a harsh winter; the desert gets little.
        if (t === Tile.Water) c = mix(c, ICE, snow > 0.6 ? 0.25 : 0);
        else c = mix(c, SNOW, snow * (t === Tile.Desert ? 0.35 : t === Tile.Mountains ? 1.15 : 1));
      }
      out[i * 3] = c[0];
      out[i * 3 + 1] = c[1];
      out[i * 3 + 2] = c[2];
    }
    this.terrain.instanceColor!.needsUpdate = true;
    // Snow on the trees too.
    if (this.trees && this.treeBase) {
      const tc = this.trees.instanceColor!.array as Float32Array;
      const n = Math.min(tc.length, this.treeBase.length);
      const k = snow * 0.6;
      for (let j = 0; j < n; j += 3) {
        tc[j] = this.treeBase[j] + (SNOW[0] - this.treeBase[j]) * k;
        tc[j + 1] = this.treeBase[j + 1] + (SNOW[1] - this.treeBase[j + 1]) * k;
        tc[j + 2] = this.treeBase[j + 2] + (SNOW[2] - this.treeBase[j + 2]) * k;
      }
      this.trees.instanceColor!.needsUpdate = true;
    }
    if (claimsChanged) this.buildBorderLines(sim);
  }

  /** How much snow lies on the land this month (0 none, about 0.75 deep). */
  private snowAmount(sim: Sim): number {
    if (!CONFIG.atmosphere.snow) return 0;
    const m = sim.seasons.month();
    const harsh = sim.seasons.harsh();
    if (m === 11) return harsh ? 0.7 : 0.45;
    if (m === 0 || m === 1) return harsh ? 0.92 : 0.78;
    if (m === 2 && harsh) return 0.65;
    return 0;
  }

  /** Lines along the edges between different peoples' land. */
  private buildBorderLines(sim: Sim): void {
    if (this.borderLines) {
      this.scene.remove(this.borderLines);
      this.borderLines.geometry.dispose();
    }
    const { width: W, height: H } = sim.world;
    const civOf = new Map<number, number>();
    const colorOf = new Map<number, string>();
    for (const v of sim.villages) {
      civOf.set(v.id, v.civId);
      colorOf.set(v.id, v.color);
    }
    const civAt = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return -1;
      const o = sim.owner[y * W + x];
      return o ? civOf.get(o) ?? -1 : -1;
    };
    const top = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : this.tops[y * W + x]);
    const pos: number[] = [];
    const col: number[] = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const o = sim.owner[y * W + x];
      if (!o) continue;
      const civ = civAt(x, y);
      const c = rgb(shadeHex(colorOf.get(o) ?? '#888888', -60).replace(/^rgb\((\d+),(\d+),(\d+)\)$/, (_s, r, g, b) => '#' + [r, g, b].map((n) => Number(n).toString(16).padStart(2, '0')).join('')));
      const add = (x1: number, z1: number, x2: number, z2: number, h: number) => {
        pos.push(x1, h + 0.03, z1, x2, h + 0.03, z2);
        col.push(...c, ...c);
      };
      const h = top(x, y);
      if (civAt(x - 1, y) !== civ) add(x, y, x, y + 1, Math.max(h, top(x - 1, y)));
      if (civAt(x + 1, y) !== civ) add(x + 1, y, x + 1, y + 1, Math.max(h, top(x + 1, y)));
      if (civAt(x, y - 1) !== civ) add(x, y, x + 1, y, Math.max(h, top(x, y - 1)));
      if (civAt(x, y + 1) !== civ) add(x, y + 1, x + 1, y + 1, Math.max(h, top(x, y + 1)));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.borderLines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true }));
    this.scene.add(this.borderLines);
  }

  // ---------------------------------------------------------------- each frame

  private syncSize(): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const ps = CONFIG.voxel.pixelSize;
    const want = `${w}x${h}`;
    if (this.glCanvas.dataset.size !== want) {
      this.glCanvas.dataset.size = want;
      this.gl.setPixelRatio(Math.min(2, window.devicePixelRatio || 1) / ps);
      this.gl.setSize(w, h, false);
      this.glCanvas.style.width = `${w}px`;
      this.glCanvas.style.height = `${h}px`;
    }
    this.glCanvas.style.left = `${this.canvas.offsetLeft}px`;
    this.glCanvas.style.top = `${this.canvas.offsetTop}px`;
    this.camera.setViewport(this.canvas.clientWidth, this.canvas.clientHeight);
  }

  private onScreen(x: number, y: number, margin = 60): boolean {
    const p = this.camera.worldToScreen(x, y, this.groundAt(x, y));
    return p.x > -margin && p.y > -margin * 1.5 && p.x < this.canvas.clientWidth + margin && p.y < this.canvas.clientHeight + margin * 2;
  }

  /** How tall a figure is drawn: real size close up, never too small far out. */
  private figSize(role: Role3D): number {
    return Math.max(CONFIG.voxel.figureTiles, CONFIG.people.minFigurePx / this.camera.tilePx) * figureScale(role);
  }

  private yawFor(key: object, dx: number, dz: number): number {
    if (Math.abs(dx) + Math.abs(dz) > 0.001) {
      const y = Math.atan2(dx, dz);
      this.yaws.set(key, y);
      return y;
    }
    return this.yaws.get(key) ?? 0;
  }

  /** Which way each royal out walking faces, and whether they are on the move (their guards follow suit). */
  private royalPose = new Map<string, { yaw: number; moving: boolean }>();

  draw(sim: Sim, dtSeconds: number): void {
    const world = sim.world;
    // Forests felled or grown back: rebuild the land now and then (not every frame).
    // Forts clear the woods inside their palisade: when one goes up, grows or is gone, the trees are redrawn.
    const forts = sim.strongholds.forts.map((f) => ({ x: f.x, y: f.y, r: fortRadius(f.garrison) + 0.3 }));
    const key = forts.map((c) => `${c.x},${c.y},${c.r.toFixed(2)}`).join(';');
    if (key !== this.clearingsKey) {
      this.clearingsKey = key;
      this.clearings = forts;
      this.landVersion = -1;
    }
    if (world === this.mapWorld && (world.version ?? 0) !== this.landVersion && performance.now() - this.landBuiltAt > 4000) {
      this.landVersion = world.version ?? 0;
      this.landBuiltAt = performance.now();
      resetSites();
      this.buildLand(world);
    }
    if (world !== this.mapWorld) {
      this.mapWorld = world;
      this.landVersion = world.version ?? 0;
      this.landBuiltAt = performance.now();
      resetSites();
      this.buildLand(world);
      this.people.clear();
      this.actors.clear();
      this.effects.clear();
      this.battles.clear();
    }
    this.syncSize();
    this.recolorLand(sim);
    const { camera } = this;

    // People: how many each figure stands for (the same zoom rule as before).
    const alive = new Set<string>();
    for (const b of sim.bands) {
      alive.add('b' + b.id);
      alive.add('bc' + b.id);
    }
    for (const c of sim.civs) if (c.alive) {
      alive.add('c' + c.id);
      for (const id of c.heirIds) alive.add('h' + id);
      if (c.consortId !== undefined) alive.add('q' + c.consortId);
    }
    this.people.prune(alive);
    const spreads = new Map<string, number>();
    for (const c of sim.livingCivs()) {
      spreads.set('c' + c.id, ROYAL_SPREAD.c);
      if (c.consortId !== undefined) spreads.set('q' + c.consortId, ROYAL_SPREAD.q);
      for (const id of c.heirIds) spreads.set('h' + id, ROYAL_SPREAD.h);
    }
    this.people.update(dtSeconds * this.walkSpeed, (key) => spreads.get(key) ?? (key.startsWith('bc') ? 0.3 : BAND_SPREAD));

    const v = CONFIG.view;
    let perCircle = camera.tilePx >= v.zoomedInTilePx ? 1 : v.peoplePerCircleZoomedOut;
    const visibleVillages = sim.villages.filter((vil) => this.onScreen(vil.x + 0.5, vil.y + 0.5, 120));
    const figuresAt = (per: number) => {
      let n = 0;
      for (const vil of visibleVillages) n += Math.max(v.minCirclesPerVillage, Math.ceil(vil.population / per));
      for (const b of sim.bands) if (this.onScreen(b.x, b.y)) n += Math.max(v.minCirclesPerVillage, Math.ceil(b.population / per));
      return n;
    };
    while (figuresAt(perCircle) > v.maxCircles) perCircle *= 1.5;
    this.peoplePerCircle = perCircle;
    this.circlesDrawn = 0;
    const visibleSet = new Set(visibleVillages);
    this.actors.update(sim, dtSeconds * this.walkSpeed, perCircle, (vil) => visibleSet.has(vil));

    const night = this.actors.darkness;
    this.month = sim.tick % 12;
    this.cubes.begin();
    this.glow.begin();
    this.fortsDrawn.clear();
    this.addDeposits(sim);
    this.addRoads(sim);
    this.addCaravans(sim);
    this.addWagons(sim);
    this.addAnimals(sim);
    for (const vil of visibleVillages) this.addHuts(sim, vil, night);
    this.addRuins(sim, night);
    // Work sites, fields and pastures reach well past the town, so look further out for their villages.
    const reach = Math.max(120, 14 * this.camera.tilePx);
    for (const vil of sim.villages) if (this.onScreen(vil.x + 0.5, vil.y + 0.5, reach)) this.addWorkSites(sim, vil);
    for (const vil of visibleVillages) this.addVillagers(vil);
    this.addOutposts(sim);
    // Walls whose town is off screen can still reach into view.
    for (const fort of sim.forts.forts.values()) {
      if (this.fortsDrawn.has(fort.id)) continue;
      if (!fort.tiles.some((t) => this.onScreen(t.x + 0.5, t.y + 0.5, 60))) continue;
      this.fortsDrawn.add(fort.id);
      this.addFort(fort);
    }
    for (const b of sim.bands) {
      if (!this.onScreen(b.x, b.y)) continue;
      const color = b.civId !== null ? sim.civ(b.civId)?.color ?? BAND_COLOR : BAND_COLOR;
      // Settlers crossing the sea go in a boat.
      if (this.onWater(sim, b.x, b.y)) {
        const p = b.path[0];
        this.addBoat(b.x, b.y, p ? Math.atan2(p.x + 0.5 - b.x, p.y + 0.5 - b.y) : 0, 1.8, color, true, true, b.id);
        continue;
      }
      const count = b.population <= 0 ? 0 : Math.max(v.minCirclesPerVillage, Math.ceil(b.population / perCircle));
      const t = performance.now() / 150;
      this.people.walkers('b' + b.id, count, BAND_SPREAD).forEach((w, i) => {
        const x = b.x + w.ox;
        const y = b.y + w.oy;
        const yaw = this.yawFor(w, w.tx - w.ox, w.ty - w.oy);
        addFigure(this.cubes, x, this.groundAt(x, y), y, yaw, this.figSize('wanderer'), color, { role: 'wanderer', moving: this.walkSpeed > 0, phase: t + i });
      });
    }
    this.chiefSpots.clear();
    this.addWar(sim);
    for (const vil of sim.villages) this.addPatrol(sim, vil);
    this.addChiefs(sim);
    this.cubes.end();
    this.glow.end();

    // Light: warm by day, dim and blue at night; the sun turns with the camera.
    const dark = night * CONFIG.view.nightDarkness * 1.8;
    this.hemi.intensity = 1.15 * (1 - dark * 0.7);
    this.hemi.color.set('#fff6e0').lerp(new THREE.Color('#7088c8'), Math.min(1, dark));
    this.sun.intensity = 2.5 * (1 - dark * 0.85);
    camera.apply();
    // Haze: a low view fades into a pale sky at the horizon; at night the sky goes deep blue.
    const low = camera.lowness;
    const atm = CONFIG.atmosphere;
    this.skyColor.set(atm.dayHaze).lerp(new THREE.Color(atm.nightSky), Math.min(1, dark));
    this.fog.color.copy(this.skyColor);
    const d = camera.distance;
    this.fog.near = d * (atm.fogNear + (1 - low) * 30);
    this.fog.far = d * (atm.fogFar + (1 - low) * 60);
    this.gl.setClearColor(this.skyColor);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.three.quaternion);
    const toCam = new THREE.Vector3(0, 0, 1).applyQuaternion(camera.three.quaternion);
    const center = new THREE.Vector3(camera.cx, camera.groundY, camera.cy);
    this.sun.target.position.copy(center);
    this.sun.position.copy(center).addScaledVector(right, -50).addScaledVector(toCam, -8).add(new THREE.Vector3(0, 60, 0));
    // Shadows only where we are looking, so they stay crisp when zoomed in.
    const half = Math.min(110, Math.max(camera.w, camera.h) / camera.tilePx * (0.75 + camera.lowness * 0.8) + 4);
    const sc = this.sun.shadow.camera;
    sc.left = -half;
    sc.right = half;
    sc.top = half;
    sc.bottom = -half;
    sc.near = 1;
    sc.far = 250;
    sc.updateProjectionMatrix();
    this.gl.render(this.scene, camera.three);

    this.drawOverlay(sim, dtSeconds);
  }

  /**
   * Empty towns: houses standing roofless or fallen in, more of them as the years go by, stumps of
   * the old walls, and heaps of rubble where the workshops stood. A town that has moved back in
   * covers the old houses it has patched up; the rest stay ruined.
   */
  private addRuins(sim: Sim, night: number): void {
    const b = this.cubes;
    const k = CONFIG.voxel.hutScale;
    for (const r of sim.ruins.ruins) {
      if (!this.onScreen(r.x + 0.5, r.y + 0.5) && !this.onScreen(r.x + 6, r.y + 6) && !this.onScreen(r.x - 6, r.y - 6)) continue;
      const taker = r.takenById !== undefined ? sim.village(r.takenById) : undefined;
      const skip = taker ? housesDrawn(sim, taker) : 0;
      const standing = sim.ruins.standing(r);
      // Which houses have gone first: a fixed scatter, so they fall one by one rather than all at once.
      const order = r.houses.map((_, i) => i).sort((a, c) => ((a * 7919 + r.id * 13) % 97) - ((c * 7919 + r.id * 13) % 97));
      const gone = new Set(order.slice(standing));
      for (let i = skip; i < r.houses.length; i++) {
        const [x, z] = r.houses[i];
        const g = this.groundAt(x, z);
        if (gone.has(i)) {
          // Only a low mound of rubble and weeds is left.
          b.box(x, g + 0.03 * k, z, 0.4 * k, 0.06 * k, 0.36 * k, RUBBLE);
          continue;
        }
        const ox = x - (r.x + 0.5);
        const oz = z - (r.y + 0.5);
        const yaw = Math.abs(ox) > Math.abs(oz) ? (ox > 0 ? Math.PI / 2 : -Math.PI / 2) : oz > 0 ? 0 : Math.PI;
        // Fresh ruins still have their roofs, dark and sagging; older ones are bare frames.
        const fallen = ((i * 31 + r.id) % 10) / 10 < r.decay * 2.2;
        this.addHouse(x, g, z, yaw, k, RUBBLE, night * 0, i, 0, fallen ? 3 : 2);
      }
      // The walls: broken stumps, fewer as they are carted off or fall.
      for (let j = 0; j < r.walls.length; j++) {
        const w = r.walls[j];
        if (((j * 37 + r.id * 11) % 100) / 100 < r.decay * 1.4) continue;
        const x = w.x + 0.5;
        const z = w.y + 0.5;
        const g = this.groundAt(x, z);
        const h = (0.15 + ((j * 13) % 5) * 0.06) * (1 - r.decay * 0.6);
        if (r.wallLevel === 2) b.box(x, g + h / 2, z, 0.8, h, 0.8, j % 2 ? STONE : STONE_LIGHT);
        else for (let q = 0; q < 3; q++) if ((j + q) % 2 === 0) b.box(x - 0.3 + q * 0.3, g + h / 2, z, 0.13, h, 0.13, LOG_DARK);
      }
      // Workshops and halls: heaps of rubble and a fallen beam.
      for (const w of r.buildings) {
        if (taker && sim.buildings.has(taker, w.id)) continue;
        const g = this.groundAt(w.x, w.y);
        b.box(w.x, g + 0.06, w.y, 0.55, 0.12, 0.5, RUBBLE);
        b.box(w.x + 0.1, g + 0.15, w.y - 0.05, 0.08, 0.08, 0.6, LOG_DARK, 0.7);
      }
    }
  }

  private addHuts(sim: Sim, vil: Village, night: number): void {
    const b = this.cubes;
    const k = CONFIG.voxel.hutScale;
    const cx = vil.x + 0.5;
    const cy = vil.y + 0.5;
    const peak = rgb(vil.color);
    const houses = housesDrawn(sim, vil);
    // Dirt streets between the blocks and a square round the flag, as far as the town reaches.
    if (houses > 1) {
      const reach = townSpread(sim, vil);
      const p = CONFIG.town.blockLots + 1;
      const t = performance.now() / 1000;
      const streets = townStreets(sim, vil, reach);
      const onStreet = new Set(streets.map(([sx, sy]) => sy * 100000 + sx));
      for (const [tx, ty] of streets) {
        const g = this.groundAt(tx + 0.5, ty + 0.5);
        // Lanes of paving stones to the next street tile east and south; the square round the flag is paved wider.
        const square = tx === vil.x && ty === vil.y;
        if (square) b.box(tx + 0.5, g + 0.01, ty + 0.5, 0.7, 0.02, 0.7, ROAD);
        for (const [dx, dy] of [[1, 0], [0, 1]]) if (onStreet.has((ty + dy) * 100000 + tx + dx)) this.addPath(tx + 0.5, ty + 0.5, tx + dx + 0.5, ty + dy + 0.5, 3);
        // A torch post where streets cross; lit at dusk.
        const gx = tx - vil.x;
        const gy = ty - vil.y;
        if (gx % p === 0 && gy % p === 0 && (gx !== 0 || gy !== 0)) {
          const px = tx + 0.15;
          const pz = ty + 0.15;
          b.box(px, g + 0.3, pz, 0.05, 0.6, 0.05, POLE);
          if (night > 0.15) {
            const f = 0.75 + 0.25 * Math.sin(t * 11 + tx * 3.1 + ty * 1.7);
            this.glow.box(px, g + 0.64, pz, 0.1 * f, 0.14 * f, 0.1 * f, FIRE_ORANGE);
            this.glow.box(px, g + 0.68, pz, 0.05, 0.08 * f, 0.05, FIRE_YELLOW);
          }
        }
      }
    }
    for (let i = 0; i < houses; i++) {
      const [x, z] = houseSpot(sim, vil, i);
      const g = this.groundAt(x, z);
      // Doors face the nearest street, so each block looks outward.
      const ox = x - cx;
      const oz = z - cy;
      const yaw = Math.abs(ox) > Math.abs(oz) ? (ox > 0 ? Math.PI / 2 : -Math.PI / 2) : oz > 0 ? 0 : Math.PI;
      const st = sim.fire.stateOf(vil, i);
      const stage = st ? stageOf(st.hp) : 0;
      if (stage === 4) {
        // Burned to the ground: ash and a few charred posts.
        b.box(x, g + 0.03 * k, z, 0.56 * k, 0.06 * k, 0.5 * k, ASH);
        b.box(x - 0.18 * k, g + 0.15 * k, z - 0.15 * k, 0.07 * k, 0.3 * k, 0.07 * k, CHAR);
        b.box(x + 0.2 * k, g + 0.1 * k, z + 0.12 * k, 0.07 * k, 0.2 * k, 0.07 * k, CHAR);
        b.box(x, g + 0.1 * k, z, 0.46 * k, 0.06 * k, 0.06 * k, CHAR, 0.6);
      } else this.addHouse(x, g, z, yaw, k, peak, night, i, vil.population, stage, sim.fire.stone(vil, i));
      if (st && st.fire > 0) this.addFire(x, g + (stage >= 3 ? 0.1 : 0.45) * k, z, k * (0.5 + st.fire * 0.6), performance.now() / 1000, i);
    }
    // The hut being built: corner posts, and a roof that grows.
    if (vil.buildProgress > 0) {
      const [sx, sz] = this.actors.siteSpot(sim, vil);
      const g = this.groundAt(sx, sz);
      const done = Math.min(1, vil.buildProgress / CONFIG.huts.workMonthsPerHut);
      for (const [px, pz] of [[-0.22, -0.19], [0.22, -0.19], [-0.22, 0.19], [0.22, 0.19]]) b.box(sx + px * k, g + 0.2 * k, sz + pz * k, 0.05 * k, 0.4 * k, 0.05 * k, POLE);
      if (done > 0.15) b.box(sx, g + 0.17 * done * k, sz, 0.5 * k, 0.34 * done * k, 0.44 * k, WALL);
      if (done > 0.6) b.box(sx, g + 0.39 * k, sz, 0.62 * done * k, 0.08 * k, 0.56 * done * k, THATCH_DARK);
    }
    const fort = sim.forts.fortOf(vil);
    // Towns sharing walls draw them once a frame.
    if (fort && !this.fortsDrawn.has(fort.id)) {
      this.fortsDrawn.add(fort.id);
      this.addFort(fort);
    }
    // A flag pole in the middle of the village (on top of the keep, if it has one).
    let g = this.groundAt(cx, cy);
    if (vil.keepLevel === 1) {
      // A timber keep: a square tower of stacked logs on a stone footing, a gallery and a shingled roof.
      b.box(cx, g + 0.06, cy, 0.84, 0.12, 0.84, STONE_DARK);
      for (let r = 0; r < 11; r++) {
        const y = g + 0.16 + r * 0.1;
        const c = r % 2 ? LOG : LOG_DARK;
        b.box(cx, y, cy - 0.34, 0.72, 0.1, 0.07, c);
        b.box(cx, y, cy + 0.34, 0.72, 0.1, 0.07, c);
        b.box(cx - 0.34, y, cy, 0.07, 0.1, 0.72, c);
        b.box(cx + 0.34, y, cy, 0.07, 0.1, 0.72, c);
      }
      // The gallery juts out round the top, for archers.
      b.box(cx, g + 1.27, cy, 0.92, 0.06, 0.92, PLANK_DARK);
      for (const [mx, mz] of [[-0.43, -0.43], [0.43, -0.43], [-0.43, 0.43], [0.43, 0.43], [0, -0.43], [0, 0.43], [-0.43, 0], [0.43, 0]]) b.box(cx + mx, g + 1.36, cy + mz, 0.06, 0.14, 0.06, POLE);
      b.box(cx, g + 1.5, cy, 0.8, 0.12, 0.8, PLANK);
      b.box(cx, g + 1.6, cy, 0.56, 0.1, 0.56, PLANK_DARK);
      b.box(cx, g + 1.68, cy, 0.3, 0.08, 0.3, PLANK);
      // A door and lit windows.
      b.box(cx, g + 0.3, cy + 0.38, 0.16, 0.26, 0.02, DOOR);
      for (const [wx, wz] of [[0, 0.38], [0, -0.38], [0.38, 0], [-0.38, 0]]) b.box(cx + wx, g + 0.85, cy + wz, wx ? 0.02 : 0.1, 0.14, wz ? 0.02 : 0.1, WINDOW);
      g += 1.7;
    } else if (vil.keepWork > 0 && vil.keepLevel === 0) {
      // Going up: a footing and a frame of scaffold poles.
      const f = Math.min(1, vil.keepWork / CONFIG.keep.woodWork);
      b.box(cx, g + 0.06, cy, 0.84, 0.12, 0.84, STONE_DARK);
      b.box(cx, g + 0.12 + f * 0.5, cy, 0.68, f, 0.68, LOG);
      for (const [mx, mz] of [[-0.42, -0.42], [0.42, -0.42], [-0.42, 0.42], [0.42, 0.42]]) b.box(cx + mx, g + 0.65, cy + mz, 0.04, 1.3, 0.04, POLE);
    }
    if (sim.forts.hasKeep(vil)) {
      b.box(cx, g + 0.9, cy, 0.86, 1.8, 0.86, STONE);
      b.box(cx, g + 1.82, cy, 0.96, 0.06, 0.96, STONE_DARK);
      for (const [mx, mz] of [[-0.38, -0.38], [0, -0.38], [0.38, -0.38], [-0.38, 0], [0.38, 0], [-0.38, 0.38], [0, 0.38], [0.38, 0.38]]) b.box(cx + mx, g + 1.94, cy + mz, 0.18, 0.18, 0.18, STONE);
      for (const [wx, wz] of [[0, 0.44], [0, -0.44], [0.44, 0], [-0.44, 0]]) b.box(cx + wx, g + 1.2, cy + wz, wx ? 0.03 : 0.12, 0.22, wz ? 0.03 : 0.12, WINDOW);
      g += 1.85;
    }
    b.box(cx, g + 0.8, cy, 0.07, 1.6, 0.07, POLE);
    b.box(cx + 0.24, g + 1.4, cy, 0.44, 0.3, 0.05, peak);
    b.box(cx, g + 1.64, cy, 0.12, 0.12, 0.12, GOLD);
  }

  /**
   * One house, built from many small blocks: a stone footing, timber-framed walls,
   * a door, shuttered windows, a gabled roof and a chimney. Three kinds, picked
   * by the lot: a thatched cottage, a plank longhouse, and (in big towns) a
   * two-storey house. Front faces +z before turning by yaw.
   */
  private addHouse(x: number, g: number, z: number, yaw: number, k: number, peak: [number, number, number], night: number, lot: number, population: number, stage: DamageStage = 0, stone = false): void {
    const b = this.cubes;
    // A house rebuilt in stone: stone walls, dark stone quoins for the timbers, a shingle roof for the thatch.
    const mason = (c: [number, number, number]): [number, number, number] =>
      !stone ? c : c === WALL || c === PLANK ? STONE_LIGHT : c === TIMBER ? STONE_DARK : c === THATCH ? SHINGLE : c === THATCH_DARK ? SHINGLE_DARK : c;
    // Damage: scorch marks on a lightly hurt house, soot over a badly hurt one.
    const sooty = (c0: [number, number, number], n: number): [number, number, number] => {
      const c = mason(c0);
      return stage === 0 ? c : mix(c, CHAR, stage === 1 ? (n % 3 === 0 ? 0.55 : 0) : stage === 2 ? 0.45 : 0.7);
    };
    let part = 0;
    const P = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, c: [number, number, number]) =>
      b.part(x, g, z, yaw, k, cx, cy, cz, 0, 0, 0, 0, sx, sy, sz, sooty(c, part++));
    if (stage === 3) {
      // A bare, blackened frame: the footing, the corner posts and a stub of wall.
      P(0, 0.02, 0, 0.52, 0.04, 0.46, FOOTING);
      for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P(px * 0.24, 0.2, pz * 0.21, 0.035, 0.36, 0.035, TIMBER);
      P(0, 0.1, 0.21, 0.48, 0.12, 0.02, WALL);
      P(0.24, 0.08, 0, 0.02, 0.08, 0.42, WALL);
      P(0, 0.37, 0.21, 0.48, 0.03, 0.03, TIMBER);
      return;
    }
    // Far away the fine work can't be seen: a plain block house will do.
    if (this.camera.tilePx < CONFIG.voxel.detailFromTilePx) {
      P(0, 0.19, 0, 0.5, 0.34, 0.44, WALL);
      P(0, 0.41, 0, 0.6, 0.1, 0.52, THATCH);
      P(0, 0.51, 0, 0.6, 0.1, 0.3, THATCH_DARK);
      P(0, 0.58, 0, 0.62, 0.04, 0.08, peak);
      return;
    }
    const r = hash(lot * 7 + 3, Math.round(x * 13 + z * 7));
    const kind = population > 150 && r < 0.35 ? 2 : r < 0.62 ? 0 : 1;
    const W = kind === 1 ? 0.58 : 0.48;
    const D = kind === 1 ? 0.38 : 0.42;
    const H = kind === 2 ? 0.5 : kind === 1 ? 0.26 : 0.3;
    const lit = night > 0.3;
    // Footing.
    P(0, 0.02, 0, W + 0.04, 0.04, D + 0.04, FOOTING);
    // Walls: plaster for cottages, planks for longhouses, stone below and plaster above for tall houses.
    if (kind === 2) {
      P(0, 0.04 + 0.12, 0, W, 0.24, D, STONE);
      P(0, 0.28 + 0.13, 0, W + 0.04, 0.26, D + 0.04, WALL);
      P(0, 0.28, 0, W + 0.06, 0.03, D + 0.06, TIMBER);
    } else {
      P(0, 0.04 + H / 2, 0, W, H, D, kind === 1 ? PLANK : WALL);
    }
    // Timber frame: corner posts and a beam round the top (and the middle on cottages).
    const top = 0.04 + H;
    const fw = kind === 2 ? W + 0.04 : W;
    const fd = kind === 2 ? D + 0.04 : D;
    const y0 = kind === 2 ? 0.28 : 0.04;
    for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P((px * fw) / 2, (y0 + top) / 2, (pz * fd) / 2, 0.035, top - y0, 0.035, TIMBER);
    P(0, top - 0.015, fd / 2, fw, 0.03, 0.02, TIMBER);
    P(0, top - 0.015, -fd / 2, fw, 0.03, 0.02, TIMBER);
    if (kind === 0) {
      P(0, 0.04 + H * 0.55, D / 2, W, 0.02, 0.02, TIMBER);
      P(-W / 4, 0.04 + H / 2, D / 2 + 0.005, 0.02, H, 0.015, TIMBER);
      P(W / 4, 0.04 + H / 2, D / 2 + 0.005, 0.02, H, 0.015, TIMBER);
    }
    if (kind === 1) for (let j = 1; j < 4; j++) P(0, 0.04 + j * (H / 4), D / 2 + 0.003, W, 0.008, 0.01, PLANK_DARK);
    // Door with a frame, a step, and light through it at night.
    const dx = kind === 1 ? -W * 0.25 : 0;
    P(dx, 0.13, D / 2 + 0.01, 0.13, 0.2, 0.015, TIMBER);
    P(dx, 0.12, D / 2 + 0.016, 0.1, 0.17, 0.012, lit ? LIT_DOOR : DOOR);
    P(dx, 0.02, D / 2 + 0.05, 0.14, 0.03, 0.06, FOOTING);
    // Windows with shutters: on the front beside the door, and on each side.
    const win = (wx: number, wy: number, wz: number, side: boolean) => {
      const sx = side ? 0.012 : 0.08;
      const sz = side ? 0.08 : 0.012;
      if (lit) {
        const [lx, ly, lz] = this.local(x, g, z, yaw, k, wx, wy, wz);
        this.glow.box(lx, ly, lz, sx * k, 0.07 * k, sz * k, LIT_DOOR, yaw);
      }
      else P(wx, wy, wz, sx, 0.07, sz, WINDOW);
      // Shutters, open to either side.
      const ox = side ? 0 : 0.055;
      const oz = side ? 0.055 : 0;
      P(wx - ox, wy, wz - oz, side ? 0.016 : 0.03, 0.08, side ? 0.03 : 0.016, SHUTTER);
      P(wx + ox, wy, wz + oz, side ? 0.016 : 0.03, 0.08, side ? 0.03 : 0.016, SHUTTER);
    };
    const wy = kind === 2 ? 0.42 : 0.04 + H * 0.6;
    if (kind === 1) win(W * 0.18, wy, D / 2 + 0.008, false);
    else {
      win(-W * 0.3, wy, D / 2 + (kind === 2 ? 0.028 : 0.008), false);
      win(W * 0.3, wy, D / 2 + (kind === 2 ? 0.028 : 0.008), false);
    }
    win(fw / 2 + 0.008, wy, 0, true);
    win(-fw / 2 - 0.008, wy, 0, true);
    // Gabled roof: layers along the ridge, narrowing front to back, with overhanging eaves.
    // Snow lies on the roofs in winter.
    const roof = mix(kind === 1 ? SHINGLE : THATCH, SNOW, this.snowNow * 0.85);
    const roofDark = mix(kind === 1 ? SHINGLE_DARK : THATCH_DARK, SNOW, this.snowNow * 0.75);
    const layers = kind === 2 ? 6 : 5;
    const lh = kind === 2 ? 0.06 : 0.055;
    const rw = fw + 0.1;
    // Half wrecked: the upper roof has fallen in.
    const roofLayers = stage >= 2 ? 2 : layers;
    for (let j = 0; j < roofLayers; j++) {
      const depth = (fd + 0.14) * (1 - j / layers);
      P(0, top + lh / 2 + j * lh, 0, rw, lh, depth, j % 2 ? roofDark : roof);
    }
    // Gable ends filled in under the roof.
    for (let j = 0; j < layers - 1; j++) {
      const depth = fd * (1 - (j + 1) / layers);
      P(fw / 2 - 0.01, top + lh / 2 + j * lh, 0, 0.02, lh, depth, kind === 1 ? PLANK_DARK : WALL);
      P(-fw / 2 + 0.01, top + lh / 2 + j * lh, 0, 0.02, lh, depth, kind === 1 ? PLANK_DARK : WALL);
    }
    if (stage >= 2) return;
    // Ridge in the village colour.
    P(0, top + layers * lh + 0.015, 0, rw + 0.02, 0.03, 0.06, peak);
    // Chimney at one end.
    const cx = (fw / 2 - 0.08) * (r > 0.5 ? 1 : -1);
    const ch = top + layers * lh * 0.8;
    P(cx, ch, -fd * 0.15, 0.08, layers * lh * 0.9, 0.08, FOOTING);
    P(cx, ch + layers * lh * 0.45 + 0.015, -fd * 0.15, 0.1, 0.03, 0.1, STONE_DARK);
  }

  /** A point in a building's own space, turned and scaled into the world. */
  private local(x: number, g: number, z: number, yaw: number, k: number, cx: number, cy: number, cz: number): [number, number, number] {
    const ct = Math.cos(yaw);
    const st = Math.sin(yaw);
    return [x + k * (ct * cx + st * cz), g + k * cy, z + k * (-st * cx + ct * cz)];
  }

  /** Outlaw camps (ragged tents, a fire, rogues lounging and captives tied up), pirate ships, and soldiers sent against them. */
  private addBandits(sim: Sim): void {
    const t = performance.now() / 1000;
    const ROGUE = '#3b3530';
    for (const c of sim.bandits.camps) {
      if (!this.onScreen(c.x, c.y)) continue;
      const g = this.groundAt(c.x, c.y);
      const tents = Math.min(8, 2 + Math.floor(c.rogues / 6));
      for (let k = 0; k < tents; k++) {
        const a = k * 1.3 + c.id;
        const r = 0.6 + (k % 3) * 0.35;
        const x = c.x + Math.cos(a) * r;
        const z = c.y + Math.sin(a) * r;
        this.cubes.box(x, this.groundAt(x, z) + 0.1, z, 0.34, 0.2, 0.28, TENT_DARK, a);
        this.cubes.box(x, this.groundAt(x, z) + 0.22, z, 0.06, 0.05, 0.3, CHAR, a);
      }
      this.addFire(c.x, g + 0.05, c.y, 0.45, t, c.id);
      this.cubes.box(c.x - 0.5, g + 0.5, c.y + 0.4, 0.03, 1.0, 0.03, CHAR);
      this.cubes.box(c.x - 0.38, g + 0.88, c.y + 0.4, 0.22, 0.16, 0.015, rgb('#1a1a1a'));
      // Those at home sit round the fire, each in their own spot; one keeps watch at the edge of the camp, looking about.
      const home = sim.bandits.atCamp(c);
      const n = Math.min(10, home);
      for (let k = 0; k < n; k++) {
        if (k === 0) {
          const a = c.id * 2.1;
          const x = c.x + Math.cos(a) * 1.7;
          const z = c.y + Math.sin(a) * 1.7;
          addFigure(this.cubes, x, this.groundAt(x, z), z, a + Math.sin(t * 0.4 + c.id) * 1.2, this.figSize('soldier'), ROGUE, { role: 'militia', moving: false, phase: k, working: false, carrying: null });
          continue;
        }
        const a = (k / Math.max(1, n - 1)) * Math.PI * 2 + c.id;
        const r = 0.55 + (k % 2) * 0.12;
        const x = c.x + Math.cos(a) * r;
        const z = c.y + Math.sin(a) * r;
        // Facing the fire; now and then one gets up to stretch.
        const sit = Math.sin(t * 0.15 + k * 2.3 + c.id) > -0.8;
        addFigure(this.cubes, x, this.groundAt(x, z) - (sit ? 0.07 : 0), z, Math.atan2(c.x - x, c.y - z), this.figSize('soldier') * (sit ? 0.82 : 1), ROGUE, { role: 'militia', moving: false, phase: k, working: false, carrying: null });
      }
      // Captives, sitting tied to a stake.
      const caps = Math.min(4, c.captives.reduce((m, q) => m + q.count, 0));
      for (let k = 0; k < caps; k++) {
        const x = c.x + 0.3 + k * 0.18;
        const z = c.y - 0.55;
        this.cubes.box(x, this.groundAt(x, z) + 0.08, z, 0.1, 0.16, 0.1, rgb('#c9b79a'));
      }
      if (caps > 0) this.cubes.box(c.x + 0.55, g + 0.25, c.y - 0.55, 0.05, 0.5, 0.05, LOG_DARK);
    }
    // Rogues out from their camps: hunters, men lying in wait by a road, raiders going out and coming back laden.
    for (const p of sim.bandits.parties) {
      const fr = this.tickFraction;
      const x = p.prevX + (p.x - p.prevX) * fr;
      const y = p.prevY + (p.y - p.prevY) * fr;
      if (!this.onScreen(x, y)) continue;
      const moving = (p.x !== p.prevX || p.y !== p.prevY) && this.walkSpeed > 0;
      const yaw = moving ? Math.atan2(p.x - p.prevX, p.y - p.prevY) : p.id;
      const laden = p.phase === 'back' && (p.food > 0 || p.loot > 0);
      const m = Math.min(8, p.n);
      for (let k = 0; k < m; k++) {
        // A loose file on the move; spread out under cover when waiting.
        const spread = p.phase === 'wait' ? 0.45 : 0.28;
        const ox = Math.cos(k * 2.4 + p.id) * spread * (k > 0 ? 1 : 0);
        const oz = Math.sin(k * 2.4 + p.id) * spread * (k > 0 ? 1 : 0);
        const fx = x + ox;
        const fz = y + oz;
        const look = moving ? yaw : yaw + Math.sin(t * 0.3 + k) * 0.8;
        addFigure(this.cubes, fx, this.groundAt(fx, fz) - (p.phase === 'wait' && p.kind === 'ambush' && k % 2 ? 0.07 : 0), fz, look, this.figSize('soldier'), ROGUE, { role: 'militia', moving, phase: t * 6 + k, working: p.phase === 'wait' && p.kind === 'hunt' && k % 2 === 0, carrying: laden && k % 2 === 0 ? (p.kind === 'hunt' ? 'meat' : 'food') : null });
      }
      // Captives led along in the middle of the band.
      const caps = Math.min(3, p.captives.reduce((a, q) => a + q.count, 0));
      for (let k = 0; k < caps; k++) {
        const fx = x - Math.sin(yaw) * (0.3 + k * 0.2);
        const fz = y - Math.cos(yaw) * (0.3 + k * 0.2);
        addFigure(this.cubes, fx, this.groundAt(fx, fz), fz, yaw, this.figSize('idle'), '#c9b79a', { role: 'idle', moving, phase: t * 6 + k, working: false, carrying: null });
      }
    }
    for (const s of sim.bandits.ships) {
      const fr = this.tickFraction;
      const x = s.prevX + (s.x - s.prevX) * fr;
      const y = s.prevY + (s.y - s.prevY) * fr;
      if (!this.onScreen(x, y)) continue;
      const p = s.path[Math.min(s.step, s.path.length - 1)];
      this.addBoat(x, y, p ? Math.atan2(p.x - s.x, p.y - s.y) : 0, 2, '#151515', true, true, s.id);
    }
    for (const p of sim.bandits.posses) {
      const fr = this.tickFraction;
      const x = p.prevX + (p.x - p.prevX) * fr;
      const y = p.prevY + (p.y - p.prevY) * fr;
      if (!this.onScreen(x, y)) continue;
      const color = sim.civ(p.civId)?.color ?? '#888888';
      const yaw = Math.atan2(p.x - p.prevX, p.y - p.prevY);
      for (let k = 0; k < Math.min(8, Math.ceil(p.soldiers / 3)); k++) {
        const ox = ((k % 3) - 1) * 0.25;
        const oz = Math.floor(k / 3) * 0.25;
        addFigure(this.cubes, x + ox, this.groundAt(x + ox, y + oz), y + oz, yaw, this.figSize('soldier'), color, { role: 'soldier', moving: this.walkSpeed > 0, phase: t * 6 + k, working: false, carrying: null });
      }
    }
  }

  /** Besiegers' camps: rows of tents, a cook fire, a banner, and a ring of stakes going up round them. */
  private addSiegeCamps(sim: Sim): void {
    const t = performance.now() / 1000;
    for (const war of sim.war.wars) {
      // The siege lines round a walled town: a palisade of stakes going up all the way round, out of bowshot.
      const L = sim.war.siegeLines(war);
      if (L) {
        const n = Math.max(24, Math.round(L.r * 2 * Math.PI * 1.6));
        const built = Math.floor(n * L.built);
        for (let k = 0; k < built; k++) {
          const a = (k / n) * Math.PI * 2;
          const x = L.x + Math.cos(a) * L.r;
          const z = L.y + Math.sin(a) * L.r;
          if (!this.onScreen(x, z)) continue;
          const g = this.groundAt(x, z);
          if (g < 0.02) continue; // not out in the water
          this.cubes.box(x, g + 0.22, z, 0.12, 0.44 + (k % 3) * 0.05, 0.12, k % 2 ? LOG : LOG_DARK);
          if (k % 2 === 0) this.cubes.box(x, g + 0.3, z, 0.05, 0.05, 0.7, LOG_DARK, a);
        }
      }
      const c = war.camp;
      if (war.over || !c || !this.onScreen(c.x, c.y)) continue;
      const color = rgb(sim.civ(war.attackerId)?.color ?? '#888888');
      const g = this.groundAt(c.x, c.y);
      const R = sim.war.campRadius(war);
      // One tent for every few soldiers in the army, in rows facing the lanes, round the cook fires.
      const army = sim.war.soldiers.filter((s) => s.warId === war.id && s.civId === war.attackerId && s.hp > 0 && s.aboard === undefined).length;
      // The camp goes up over months: a few tents first, then the rest.
      const tents = Math.max(1, Math.ceil(Math.max(2, Math.ceil(army / CONFIG.war.camp.tentSoldiers)) * (c.up ?? 1)));
      const away = Math.atan2(c.y - (sim.village(war.targetId)?.y ?? c.y), c.x - (sim.village(war.targetId)?.x ?? c.x));
      const ca = Math.cos(away);
      const sa = Math.sin(away);
      let placed = 0;
      // Rows 0.75 apart, tents 0.55 apart along a row, filling outward from the middle and leaving lanes.
      for (let ring = 0; placed < tents && ring < 12; ring++) {
        for (let row = -ring; row <= ring && placed < tents; row++) {
          for (let col = -ring; col <= ring && placed < tents; col++) {
            if (Math.max(Math.abs(row), Math.abs(col)) !== ring) continue;
            if (col === 0 || row === 0) continue; // the lanes, and the fires at the crossing
            const u = col * 0.62;
            const w = row * 0.85;
            if (Math.hypot(u, w) > R - 0.45) continue;
            const x = c.x + u * ca - w * sa;
            const z = c.y + u * sa + w * ca;
            const tg = this.groundAt(x, z);
            const yaw = away + Math.PI / 2;
            // A ridge tent: walls, a sloping roof in two steps, and a pennant in the army's colour on every few.
            this.cubes.box(x, tg + 0.1, z, 0.48, 0.2, 0.36, placed % 2 ? TENT : TENT_DARK, yaw);
            this.cubes.box(x, tg + 0.24, z, 0.32, 0.1, 0.38, placed % 2 ? TENT : TENT_DARK, yaw);
            this.cubes.box(x, tg + 0.32, z, 0.12, 0.07, 0.4, TENT_DARK, yaw);
            if (placed % 3 === 0) {
              this.cubes.box(x, tg + 0.45, z, 0.02, 0.26, 0.02, LOG_DARK);
              this.cubes.box(x + 0.06, tg + 0.53, z, 0.1, 0.07, 0.01, color);
            }
            placed++;
          }
        }
      }
      // Cook fires down the middle lane: more for a bigger army.
      const fires = Math.max(1, Math.min(4, Math.round((army / 25) * (c.up ?? 1))));
      for (let k = 0; k < fires; k++) {
        const off = (k - (fires - 1) / 2) * 1.1;
        const fx = c.x - off * sa;
        const fz = c.y + off * ca;
        this.addFire(fx, this.groundAt(fx, fz) + 0.05, fz, 0.5, t, war.id * 7 + k);
      }
      // Supplies piled by the gate: sacks and barrels, more as the foragers bring them in.
      const piles = Math.min(6, Math.ceil((war.campFood ?? 0) / 4));
      for (let k = 0; k < piles; k++) {
        const px = c.x + ca * (R - 0.6) + (k - 2.5) * 0.18 * -sa;
        const pz = c.y + sa * (R - 0.6) + (k - 2.5) * 0.18 * ca;
        this.cubes.box(px, this.groundAt(px, pz) + 0.08, pz, 0.15, 0.16, 0.15, k % 2 ? LOG : TENT_DARK);
      }
      this.cubes.box(c.x + 0.4, g + 0.5, c.y - 0.3, 0.03, 1.0, 0.03, LOG_DARK);
      this.cubes.box(c.x + 0.52, g + 0.88, c.y - 0.3, 0.22, 0.16, 0.015, color);
      // The palisade goes up stake by stake.
      const n = Math.round(28 * (R / CONFIG.war.camp.radius));
      const stakes = Math.floor(n * c.built);
      for (let k = 0; k < stakes; k++) {
        if (k === Math.round(n / 4)) continue; // the way out
        const a = (k / n) * Math.PI * 2;
        const x = c.x + Math.cos(a) * R;
        const z = c.y + Math.sin(a) * R;
        this.cubes.box(x, this.groundAt(x, z) + 0.25, z, 0.13, 0.5 + (k % 3) * 0.05, 0.13, k % 2 ? LOG : LOG_DARK);
      }
    }
  }

  /** Troop ships and warships at sea; a ship under attack flashes. */
  private addWarships(sim: Sim, fr: number): void {
    for (const ship of sim.war.navy.ships) {
      const x = ship.prevX + (ship.x - ship.prevX) * fr;
      const y = ship.prevY + (ship.y - ship.prevY) * fr;
      if (!this.onScreen(x, y)) continue;
      const p = ship.path[Math.min(ship.step, ship.path.length - 1)];
      const dx = p ? p.x - ship.x : ship.x - ship.prevX;
      const dy = p ? p.y - ship.y : ship.y - ship.prevY;
      const yaw = Math.abs(dx) + Math.abs(dy) > 0.01 ? Math.atan2(dx, dy) : (ship.id * 1.3) % 6.28;
      const color = sim.civ(ship.civId)?.color ?? '#888888';
      const war = ship.kind === 'warship';
      // A warship is far bigger than a troop ship, and both dwarf the fishing boats.
      const k = war ? 2.6 : 2.1;
      this.addBoat(x, y, yaw, k, color, true, true, ship.id);
      const g = this.groundAt(x, y);
      const along = (u: number, v = 0): [number, number] => [x + Math.sin(yaw) * u + Math.cos(yaw) * v, y + Math.cos(yaw) * u - Math.sin(yaw) * v];
      if (war) {
        const L = 0.9 * k;
        const Wd = 0.34 * k;
        // Fighting castles fore and aft, a row of shields in the nation's colour along each side, a second mast.
        for (const u of [0.36, -0.36]) {
          const [cx, cz] = along(u * L);
          this.cubes.box(cx, g + 0.32, cz, Wd * 0.95, 0.2, L * 0.16, HULL_DARK, yaw);
          this.cubes.box(cx, g + 0.45, cz, Wd * 1.0, 0.05, L * 0.17, HULL_LIGHT, yaw);
        }
        for (let i = 0; i < 6; i++) {
          const u = (-0.25 + i * 0.1) * L;
          for (const side of [-1, 1]) {
            const [sx, sz] = along(u, side * Wd * 0.52);
            this.cubes.box(sx, g + 0.22, sz, 0.02, 0.12, 0.12, i % 2 ? rgb(color) : HULL_LIGHT, yaw);
          }
        }
        const [mx, mz] = along(-0.22 * L);
        this.cubes.box(mx, g + 0.45, mz, 0.06, 0.8, 0.06, HULL_DARK);
        this.cubes.box(mx, g + 0.6, mz, Wd * 1.1, 0.4, 0.025, rgb(color), yaw);
        // Marines on deck, bows in hand: more of them, the bigger the crew.
        const marines = Math.min(8, Math.ceil(Math.max(0, ship.crew - CONFIG.navy.sailorsStay) / 2));
        for (let i = 0; i < marines; i++) {
          const [fx, fz] = along((-0.3 + (i >> 1) * 0.17) * L, (i % 2 ? 1 : -1) * Wd * 0.25);
          addFigure(this.cubes, fx, g + 0.16, fz, yaw + (i % 2 ? Math.PI / 2 : -Math.PI / 2), this.figSize('archer'), color, { role: 'archer', moving: false, phase: i });
        }
      }
      // Soldiers crowded on deck, and a red flash when the ship is hit.
      if (ship.aboard.length > 0) {
        for (let i = 0; i < Math.min(6, Math.ceil(ship.aboard.length / 4)); i++) {
          const u = (i / 6 - 0.4) * 1.1;
          this.cubes.box(x + Math.sin(yaw) * u, g + 0.22, y + Math.cos(yaw) * u, 0.09, 0.16, 0.09, rgb(color));
        }
      }
      if (sim.war.substep - ship.lastHit <= 1) this.glow.box(x, g + 0.3, y, 0.5, 0.25, 0.5, rgb('#ff5533'));
    }
  }

  /** Is this map point on water? */
  private onWater(sim: Sim, x: number, y: number): boolean {
    const W = sim.world.width;
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= W || ty >= sim.world.height) return false;
    return sim.world.tiles[ty * W + tx] === Tile.Water;
  }

  /**
   * A wooden boat on the water, bobbing: a small rowing boat, or with a mast
   * and a sail in the nation's colour; a big one is a trading ship.
   */
  private addBoat(x: number, z: number, yaw: number, k: number, color: string, sail: boolean, big = false, seed = 0): void {
    const b = this.cubes;
    const t = performance.now() / 1000;
    const g = this.groundAt(x, z) + Math.sin(t * 1.6 + seed) * 0.02 * k;
    const tilt = Math.sin(t * 1.3 + seed * 1.7) * 0.05;
    const L = (big ? 0.9 : 0.5) * k;
    const Wd = (big ? 0.34 : 0.2) * k;
    // Hull along the boat's own z axis (its heading), stem narrowing at the front.
    const along = (u: number): [number, number] => [x + Math.sin(yaw) * u, z + Math.cos(yaw) * u];
    const hull = big ? HULL_DARK : HULL;
    for (const [u, w, h] of [[-0.42, 0.8, 1], [-0.15, 1, 1], [0.15, 1, 1], [0.38, 0.65, 0.9], [0.5, 0.3, 0.8]] as const) {
      const [px, pz] = along(u * L);
      b.box(px, g + 0.035 * k * h + tilt * u * k * 0.3, pz, Wd * w, 0.08 * k * h, L * 0.3, hull, yaw);
    }
    // A gunwale stripe and thwarts.
    const [cx, cz] = along(0);
    b.box(cx, g + 0.085 * k, cz, Wd * 1.02, 0.015 * k, L * 0.9, HULL_LIGHT, yaw);
    if (!sail) {
      // Rowers' oars out to each side, dipping.
      const dip = Math.sin(t * 3 + seed) * 0.04 * k;
      for (const side of [-1, 1]) b.box(cx + Math.cos(yaw) * side * Wd * 0.9, g + 0.06 * k + dip, cz - Math.sin(yaw) * side * Wd * 0.9, 0.3 * k, 0.015 * k, 0.025 * k, HULL_LIGHT, yaw + Math.PI / 2);
      return;
    }
    const mastH = (big ? 0.62 : 0.55) * k;
    b.box(cx, g + mastH / 2 + 0.06 * k, cz, 0.035 * k, mastH, 0.035 * k, HULL_DARK);
    // A square sail across the boat, bellied a little, in the nation's colour.
    const [sx, sz] = along(0.04 * k);
    b.box(sx, g + mastH * 0.6 + 0.06 * k, sz, Wd * 1.6, mastH * 0.6, 0.02 * k, rgb(color), yaw);
    b.box(cx, g + mastH * 0.92 + 0.06 * k, cz, Wd * 1.8, 0.025 * k, 0.025 * k, HULL_DARK, yaw);
    if (big) {
      // A raised stern deck and a cargo of barrels.
      const [ax, az] = along(-0.35 * L);
      b.box(ax, g + 0.13 * k, az, Wd * 0.9, 0.08 * k, L * 0.22, HULL_DARK, yaw);
      for (const u of [0.12, 0.25]) {
        const [bx, bz] = along(u * L);
        b.box(bx, g + 0.12 * k, bz, 0.09 * k, 0.09 * k, 0.09 * k, BARREL, yaw);
      }
    }
  }

  /** Each fishing boat: where it is, the shoal it is making for, the way there, and when it was last moved. */
  private fishBoats = new Map<string, { x: number; y: number; shoal: number; path: { x: number; y: number }[]; last: number; yaw: number }>();

  /**
   * Fishing boats from a coastal village that fishes: a boat for every few fishers, each making for a shoal
   * in the town's grounds and working it, and moving on to another when it is fished out. None go out
   * while enemy warships keep them in.
   */
  private addFishingBoats(sim: Sim, vil: Village): void {
    const shoals = sim.fish.shoalsIn(vil);
    const n = Math.min(12, Math.ceil(sim.fishersOf(vil) / 4));
    const yard = sim.buildings.has(vil, 'shipyard');
    const out = shoals.length > 0 && !sim.blockaded(vil);
    const h = sim.war.navy.harbour(vil);
    if (!h) return;
    const W = sim.world.width;
    const now = performance.now() / 1000;
    for (let i = 0; i < 12; i++) {
      const key = `${vil.id}:${i}`;
      let b = this.fishBoats.get(key);
      if (i >= n && !b) continue;
      if (!b) {
        b = { x: h.x + 0.5, y: h.y + 0.5, shoal: -1, path: [], last: now, yaw: 0 };
        this.fishBoats.set(key, b);
      }
      const dt = Math.min(0.5, now - b.last) * (this.walkSpeed > 0 ? 1 : 0);
      b.last = now;
      // Its shoal fished out (or none yet): on to another, or home to the harbour.
      const home = !out || i >= n;
      const want = home ? -1 : shoals.includes(b.shoal) ? b.shoal : shoals[(i * 7 + vil.id) % shoals.length];
      if (want !== b.shoal || (b.path.length === 0 && Math.hypot((want < 0 ? h.x : want % W) + 0.5 - b.x, (want < 0 ? h.y : Math.floor(want / W)) + 0.5 - b.y) > 1)) {
        b.shoal = want;
        const tx = want < 0 ? h.x : want % W;
        const ty = want < 0 ? h.y : Math.floor(want / W);
        b.path = sim.war.navy.sailPath({ x: Math.floor(b.x), y: Math.floor(b.y) }, { x: tx, y: ty }) ?? [];
      }
      let step = dt * 0.9;
      let moving = false;
      while (step > 0 && b.path.length > 0) {
        const p = b.path[0];
        const d = Math.hypot(p.x - b.x, p.y - b.y);
        if (d < 1e-3) {
          b.path.shift();
          continue;
        }
        b.yaw = Math.atan2(p.x - b.x, p.y - b.y);
        moving = true;
        if (d <= step) {
          b.x = p.x;
          b.y = p.y;
          step -= d;
          b.path.shift();
        } else {
          b.x += ((p.x - b.x) / d) * step;
          b.y += ((p.y - b.y) / d) * step;
          step = 0;
        }
      }
      // Back in harbour and not wanted: tied up out of sight.
      if (home && b.path.length === 0 && i >= n) {
        this.fishBoats.delete(key);
        continue;
      }
      // At the shoal, drifting slowly round with the nets out.
      let x = b.x;
      let z = b.y;
      let yaw = b.yaw;
      if (!moving && !home) {
        const a = now * 0.15 + i * 2.1;
        x += Math.cos(a) * 0.25;
        z += Math.sin(a) * 0.25;
        yaw = a + Math.PI / 2;
      }
      if (!this.onScreen(x, z)) continue;
      this.addBoat(x, z, yaw, 1.3, vil.color, yard && i % 2 === 0, false, i + vil.id);
    }
  }

  /** A fish: a plump body tapering to a forked tail, a fin on its back, a darker back, an eye; pitched as it leaps. */
  private addFish(x: number, y: number, z: number, yaw: number, pitch: number, seed: number): void {
    const b = this.cubes;
    const s = 0.9 + (seed % 3) * 0.12;
    const fwd = (u: number): [number, number, number] => [x + Math.sin(yaw) * Math.cos(pitch) * u, y + Math.sin(pitch) * u, z + Math.cos(yaw) * Math.cos(pitch) * u];
    // Body: thickest a little behind the head, in three pieces.
    for (const [u, w, h, l] of [[0.06, 0.035, 0.05, 0.05], [0, 0.05, 0.07, 0.08], [-0.065, 0.035, 0.05, 0.06], [-0.11, 0.02, 0.03, 0.04]] as const) {
      const [px, py, pz] = fwd(u * s);
      b.part(px, py, pz, yaw, 1, 0, 0, 0, -pitch, 0, 0, 0, w * s, h * s, l * s, FISH_SILVER);
    }
    // Darker back along the top.
    const [bx, by, bz] = fwd(-0.01 * s);
    b.part(bx, by + 0.03 * s, bz, yaw, 1, 0, 0, 0, -pitch, 0, 0, 0, 0.03 * s, 0.015 * s, 0.11 * s, FISH_BACK);
    // Dorsal fin.
    b.part(bx, by + 0.05 * s, bz, yaw, 1, 0, 0, 0, -pitch - 0.4, 0, 0, 0, 0.008 * s, 0.035 * s, 0.04 * s, FISH_FIN);
    // Forked tail: two flukes spread up and down.
    const [tx, ty, tz] = fwd(-0.145 * s);
    for (const side of [-1, 1]) b.part(tx, ty + side * 0.022 * s, tz, yaw, 1, 0, 0, 0, -pitch + side * 0.7, 0, 0, 0, 0.008 * s, 0.05 * s, 0.03 * s, FISH_FIN);
    // Eyes.
    const [ex, ey, ez] = fwd(0.075 * s);
    for (const side of [-1, 1]) b.box(ex + Math.cos(yaw) * side * 0.019 * s, ey + 0.01 * s, ez - Math.sin(yaw) * side * 0.019 * s, 0.012 * s, 0.012 * s, 0.012 * s, FISH_EYE);
  }

  /** Shoals of fish: silver fish leaping and a darker swirl in the water. */
  private addShoals(sim: Sim): void {
    const W = sim.world.width;
    const t = performance.now() / 1000;
    for (const [i, s] of sim.fish.shoals) {
      const x = (i % W) + 0.5;
      const z = Math.floor(i / W) + 0.5;
      if (!this.onScreen(x, z)) continue;
      const g = this.groundAt(x, z);
      const many = Math.max(1, Math.round((s.left / s.start) * 4));
      for (let k = 0; k < many; k++) {
        const ph = (t * 0.9 + k * 0.37 + i * 0.13) % 1;
        const a = k * 1.9 + i;
        const r = 0.15 + 0.1 * k;
        const fx = x + Math.cos(a + t * 0.3) * r;
        const fz = z + Math.sin(a + t * 0.3) * r;
        // A leap: up and down in an arc, for a third of the time, nose up then nose down.
        if (ph < 0.33) {
          const q = ph / 0.33;
          const yaw = a + t * 0.3 + Math.PI / 2;
          const fy = g + Math.sin(q * Math.PI) * 0.22 + 0.02;
          this.addFish(fx, fy, fz, yaw, (0.5 - q) * 1.4, k);
        }
        this.cubes.box(fx, g + 0.005, fz, 0.12, 0.01, 0.12, SHOAL_DARK);
      }
    }
  }

  /** A shipyard on the shore: a slipway into the water with a ship's ribs on it, a crane, and a boat tied up. */
  private addShipyard(x: number, z: number, dx: number, dy: number, color: string, level = 1, building = -1): void {
    const b = this.cubes;
    const g = this.groundAt(x, z);
    const yaw = Math.atan2(dx, dy);
    const along = (u: number, v = 0): [number, number] => [x + dx * u + dy * v, z + dy * u - dx * v];
    // The slipway: planks running down to the water.
    for (let i = 0; i < 5; i++) {
      const [px, pz] = along(-0.2 + i * 0.2);
      b.box(px, g + 0.02 - i * 0.02, pz, 0.36, 0.03, 0.2, PLANK_DARK, yaw);
    }
    // Ribs of a ship being built: a bare keel and ribs, planked over as the work goes on.
    const ribs = building < 0 ? 4 : 7;
    for (let i = 0; i < ribs; i++) {
      const u = -0.15 + i * (building < 0 ? 0.12 : 0.08);
      const [px, pz] = along(u);
      for (const side of [-1, 1]) {
        const [rx, rz] = along(u, side * 0.13);
        b.box(rx, g + 0.12, rz, 0.03, 0.2, 0.03, HULL, yaw);
      }
      b.box(px, g + 0.05, pz, 0.28, 0.03, 0.03, HULL_DARK, yaw);
    }
    if (building > 0) {
      const planked = Math.floor(building * 4);
      for (let k = 0; k < planked; k++) {
        for (const side of [-1, 1]) {
          const [rx, rz] = along(0.09, side * 0.14);
          b.box(rx, g + 0.05 + k * 0.045, rz, 0.025, 0.04, 0.55, k % 2 ? HULL : HULL_DARK, yaw);
        }
      }
    }
    const [kx, kz] = along(0.07);
    b.box(kx, g + 0.04, kz, 0.04, 0.04, 0.62, HULL_DARK, yaw);
    // A tall timber crane over the slipway (two at a bigger yard): a treadwheel at its foot, the jib out over the hull,
    // a rope and a beam hanging from it.
    for (let c = 0; c < Math.min(2, level); c++) {
      const sd = c === 0 ? 0.42 : -0.42;
      const [cx, cz] = along(-0.1, sd);
      b.box(cx, g + 0.65, cz, 0.08, 1.3, 0.08, LOG_DARK);
      // Bracing legs.
      for (const [ou, ov] of [[-0.18, 0], [0.18, 0], [0, sd > 0 ? 0.18 : -0.18]]) {
        const [lx, lz] = along(-0.1 + ou * 0.5, sd + ov * 0.5);
        b.box(lx, g + 0.3, lz, 0.04, 0.62, 0.04, LOG, yaw + ou * 2);
      }
      // The jib, reaching out over the hull.
      const [jx, jz] = along(-0.1, sd * 0.45);
      b.box(jx, g + 1.28, jz, 0.06, 0.06, 0.05, LOG_DARK, yaw);
      b.box(jx, g + 1.28, jz, 0.05, 0.05, Math.abs(sd) * 1.2, LOG_DARK, yaw + Math.PI / 2);
      // Rope down, and a beam on it.
      const [rx, rz] = along(-0.1, sd * 0.05);
      b.box(rx, g + 0.98, rz, 0.012, 0.6, 0.012, ROPE);
      b.box(rx, g + 0.66, rz, 0.32, 0.05, 0.05, LOG, yaw);
      // The treadwheel at the foot.
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2;
        const [ox, oz] = along(-0.1 + Math.cos(a) * 0.2, sd * 1.35);
        b.box(ox, g + 0.24 + Math.sin(a) * 0.2, oz, 0.07, 0.07, 0.1, LOG, yaw);
      }
      const [wx, wz] = along(-0.1, sd * 1.35);
      b.box(wx, g + 0.24, wz, 0.05, 0.05, 0.14, LOG_DARK, yaw);
    }
    // A stack of timber.
    const [tx, tz] = along(-0.35, -0.3);
    for (let i = 0; i < 3; i++) b.box(tx, g + 0.03 + i * 0.05, tz, 0.3, 0.045, 0.06 + (i % 2) * 0.02, i % 2 ? LOG : LOG_DARK, yaw + Math.PI / 2);
    // A boat tied up in the water beside the slip.
    const [bx, bz] = along(0.95, 0.35);
    this.addBoat(bx, bz, yaw + Math.PI / 2, 1.8, color, true, false, x * 3 + z);
  }

  /** A town's palisade or stone walls, gates and towers. Wall walks are at WALL_TOP. */
  private addFort(fort: Fort): void {
    const b = this.cubes;
    const stone = fort.level === 2;
    for (const t of fort.tiles) {
      const x = t.x + 0.5;
      const z = t.y + 0.5;
      const g = this.groundAt(x, z);
      const corner = t.corner;
      const alongZ = t.alongZ;
      const yaw = alongZ ? Math.PI / 2 : 0;
      // Offset along the wall, turned to the right side.
      const at = (u: number): [number, number] => (alongZ ? [x, z + u] : [x + u, z]);
      if (t.hp <= 0) {
        // Broken through: rubble and splinters.
        b.box(x, g + 0.07, z, 0.9, 0.14, 0.5, stone ? STONE_DARK : LOG_DARK, yaw);
        const [ax, az] = at(-0.3);
        b.box(ax, g + 0.2, az, 0.22, 0.18, 0.22, stone ? STONE : LOG, yaw + 0.4);
        continue;
      }
      const ratio = t.hp / t.maxHp;
      if (ratio < 0.85) {
        // Still going up, or battered half down: only part of it stands, ragged at the top.
        const full = stone ? WALL_TOP[2] : 1.0;
        const h = Math.max(0.12, full * ratio * (corner && fort.towers ? 1.5 : 1));
        if (stone) {
          b.box(x, g + h / 2, z, corner ? 0.8 : 1.0, h, corner ? 0.8 : 0.62, ratio < 0.5 ? STONE_DARK : STONE, yaw);
          const [ax, az] = at(((t.x * 7 + t.y * 3) % 3) * 0.25 - 0.25);
          b.box(ax, g + h + 0.05, az, 0.32, 0.1, 0.5, STONE, yaw);
        } else {
          const logs = Math.max(1, Math.ceil(4 * ratio));
          for (let j = 0; j < logs; j++) {
            const [lx, lz] = at(-0.375 + j * 0.25);
            const lh = 0.95 * Math.min(1, ratio * 1.4) - ((j * 5 + t.x) % 3) * 0.08;
            b.box(lx, g + Math.max(0.1, lh) / 2, lz, 0.2, Math.max(0.1, lh), 0.2, j % 2 === 0 ? LOG : LOG_DARK, yaw);
          }
        }
        if (t.rising) {
          // Scaffolding and a pile of material beside the work.
          for (const u of [-0.42, 0.42]) {
            const [px, pz] = at(u);
            b.box(px + (alongZ ? t.inX * 0.4 : 0), g + (h + 0.35) / 2, pz + (alongZ ? 0 : t.inY * 0.4), 0.05, h + 0.35, 0.05, POLE);
          }
          const [px, pz] = at(0);
          b.box(px + (alongZ ? t.inX * 0.4 : 0), g + h + 0.1, pz + (alongZ ? 0 : t.inY * 0.4), 0.9, 0.03, 0.12, LOG_DARK, yaw);
          b.box(px - (alongZ ? t.inX * 0.55 : 0), g + 0.06, pz - (alongZ ? 0 : t.inY * 0.55), 0.3, 0.12, 0.2, stone ? STONE : LOG, yaw);
        }
        continue;
      }
      const hurt = t.hp < t.maxHp * 0.95;
      if (corner) {
        if (fort.towers && stone) {
          b.box(x, g + 1.05, z, 0.9, 2.1, 0.9, STONE);
          b.box(x, g + 2.12, z, 0.98, 0.06, 0.98, STONE_DARK);
          for (const [mx, mz] of [[-0.38, -0.38], [0.38, -0.38], [-0.38, 0.38], [0.38, 0.38], [0, -0.38], [0, 0.38], [-0.38, 0], [0.38, 0]]) b.box(x + mx, g + 2.25, z + mz, 0.16, 0.2, 0.16, STONE);
        } else if (fort.towers) {
          // Wooden watch tower: four legs, a platform, a little roof.
          for (const [mx, mz] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) b.box(x + mx, g + 0.9, z + mz, 0.09, 1.8, 0.09, LOG);
          b.box(x, g + 1.62, z, 0.72, 0.08, 0.72, LOG_DARK);
          b.box(x, g + 1.78, z, 0.68, 0.24, 0.68, LOG);
          b.box(x, g + 2.05, z, 0.52, 0.1, 0.52, THATCH);
          b.box(x, g + 2.15, z, 0.32, 0.1, 0.32, THATCH_DARK);
        } else {
          b.box(x, g + (stone ? 0.68 : 0.52), z, stone ? 0.66 : 0.24, stone ? 1.36 : 1.04, stone ? 0.66 : 0.24, stone ? STONE : LOG);
        }
        continue;
      }
      if (t.gate) {
        const open = t.openPrev + (t.open - t.openPrev) * this.tickFraction;
        if (stone) {
          // Gatehouse: two towers and an arch, with a portcullis while it holds.
          for (const u of [-0.36, 0.36]) {
            const [px, pz] = at(u);
            b.box(px, g + 0.8, pz, 0.32, 1.6, 0.72, STONE, yaw);
            b.box(px, g + 1.68, pz, 0.36, 0.16, 0.76, STONE_DARK, yaw);
          }
          b.box(x, g + 1.15, z, 0.5, 0.5, 0.66, STONE, yaw);
          // The portcullis winds up into the arch as the gate opens.
          b.box(x, g + 0.4 + open * 0.42, z, 0.44, 0.8 - open * 0.5, 0.06, hurt ? IRON_HURT : IRON, yaw);
        } else {
          for (const u of [-0.4, 0.4]) {
            const [px, pz] = at(u);
            b.box(px, g + 0.6, pz, 0.16, 1.2, 0.16, LOG_DARK, yaw);
          }
          b.box(x, g + 1.1, z, 0.95, 0.1, 0.14, LOG_DARK, yaw);
          // Two doors on hinges, swinging in toward the town.
          const ux = alongZ ? 0 : 1;
          const uz = alongZ ? 1 : 0;
          const nx = alongZ ? t.inX : 0;
          const nz = alongZ ? 0 : t.inY;
          const th = open * 1.45;
          for (const side of [-1, 1]) {
            const hx = x + side * 0.33 * ux;
            const hz = z + side * 0.33 * uz;
            const lx = -side * ux * Math.cos(th) + nx * Math.sin(th);
            const lz = -side * uz * Math.cos(th) + nz * Math.sin(th);
            b.box(hx + lx * 0.165, g + 0.36, hz + lz * 0.165, 0.07, 0.72, 0.33, hurt ? DOOR_HURT : DOOR, Math.atan2(lx, lz));
          }
        }
        continue;
      }
      // Outward from town, across the wall.
      const ox = alongZ ? -t.inX : 0;
      const oz = alongZ ? 0 : -t.inY;
      if (stone) {
        // A thick curtain wall with a walk along the top and battlements on the outer edge.
        const top = WALL_TOP[2];
        b.box(x, g + top / 2, z, 1.0, top, 0.62, hurt ? STONE_DARK : STONE, yaw);
        b.box(x, g + top + 0.005, z, 1.0, 0.01, 0.4, STONE_DARK, yaw);
        b.box(x + ox * 0.27, g + top + 0.07, z + oz * 0.27, 1.0, 0.14, 0.08, STONE, yaw);
        for (const u of [-0.375, -0.125, 0.125, 0.375]) {
          const [mx, mz] = at(u);
          b.box(mx + ox * 0.27, g + top + 0.2, mz + oz * 0.27, 0.14, 0.14, 0.08, hurt ? STONE_DARK : STONE, yaw);
        }
        // A string course of darker stone partway up.
        b.box(x + ox * 0.315, g + top * 0.55, z + oz * 0.315, 1.0, 0.04, 0.01, STONE_DARK, yaw);
      } else {
        // Sharpened logs side by side, with a fighting platform on the town side.
        const top = WALL_TOP[1];
        for (let j = 0; j < 4; j++) {
          const [lx, lz] = at(-0.375 + j * 0.25);
          const h = 0.95 + ((j * 7 + t.x + t.y) % 3) * 0.05;
          b.box(lx + ox * 0.15, g + h / 2, lz + oz * 0.15, 0.2, h, 0.2, j % 2 === 0 ? LOG : LOG_DARK, yaw);
          b.box(lx + ox * 0.15, g + h + 0.04, lz + oz * 0.15, 0.09, 0.08, 0.09, LOG, yaw);
        }
        b.box(x - ox * 0.12, g + top, z - oz * 0.12, 1.0, 0.04, 0.32, LOG_DARK, yaw);
        for (const u of [-0.4, 0.4]) {
          const [px, pz] = at(u);
          b.box(px - ox * 0.22, g + top / 2, pz - oz * 0.22, 0.06, top, 0.06, LOG_DARK, yaw);
        }
        if (hurt) b.box(x, g + 0.1, z, 0.5, 0.06, 0.3, LOG_DARK, yaw + 0.5);
      }
    }
  }

  /** Flickering flames and rising smoke, standing on (x, y, z). */
  private addFire(x: number, y: number, z: number, k: number, t: number, seed: number): void {
    const spots = [[-0.12, -0.08], [0.1, 0.06], [0, 0.12], [0.08, -0.12]];
    for (let j = 0; j < spots.length; j++) {
      const f = 0.5 + 0.5 * Math.sin(t * 9 + j * 2.1 + seed * 1.7);
      const h = (0.18 + 0.22 * f) * k;
      const [ox, oz] = spots[j];
      this.glow.box(x + ox * k, y + h / 2, z + oz * k, 0.13 * k, h, 0.13 * k, j % 2 === 0 ? FIRE_ORANGE : FIRE_YELLOW);
      if (f > 0.7) this.glow.box(x + ox * k, y + h + 0.05 * k, z + oz * k, 0.06 * k, 0.08 * k, 0.06 * k, FIRE_YELLOW);
    }
    // Smoke puffs drift up and shrink.
    for (let j = 0; j < 3; j++) {
      const p = (t * 0.35 + j / 3 + seed * 0.13) % 1;
      const s = (0.26 - p * 0.14) * k;
      this.cubes.box(x + Math.sin(p * 3 + seed) * 0.15 * k, y + (0.45 + p * 1.6) * k, z + p * 0.2 * k, s, s, s, SMOKE);
    }
  }

  /** Tiles worn into roads by traders: a dirt patch joined to each neighbouring road tile. */
  private addRoads(sim: Sim): void {
    const tr = sim.trade;
    const W = sim.world.width;
    if (tr.roadVersion !== this.roadVersion || this.roadSim !== sim) {
      this.roadVersion = tr.roadVersion;
      this.roadSim = sim;
      this.roadTiles = [];
      for (const [i] of tr.wear) if (tr.isRoad(i)) this.roadTiles.push(i);
    }
    const dirs: [number, number][] = [[1, 0], [0, 1], [1, 1], [1, -1]];
    for (const i of this.roadTiles) {
      const [x, z] = this.roadNode(i, W);
      if (!this.onScreen(x, z, 30)) continue;
      // Join to road neighbours (each pair drawn once, from this side); skip a diagonal where a straight step already joins.
      for (const [dx, dy] of dirs) {
        const j = i + dy * W + dx;
        if (!tr.isRoad(j)) continue;
        if (dx !== 0 && dy !== 0 && (tr.isRoad(i + dx) || tr.isRoad(i + dy * W))) continue;
        const [x2, z2] = this.roadNode(j, W);
        // Paved where both ends are paved: a wider stone road; otherwise a dirt track.
        if (tr.isPaved(i) && tr.isPaved(j)) this.addPath(x, z, x2, z2, 2);
        else this.addPath(x, z, x2, z2, 1, true);
      }
    }
  }

  /** Where a road passes through a tile: near the middle, wandering a little so roads wind. */
  private roadNode(i: number, W: number): [number, number] {
    return [(i % W) + 0.5 + (hash(i, 11) - 0.5) * 0.36, Math.floor(i / W) + 0.5 + (hash(i, 13) - 0.5) * 0.36];
  }

  /** A narrow paved path between two points: a chequer of small dark and light stones, rows side by side. */
  private addPath(x1: number, z1: number, x2: number, z2: number, rows: number, dirt = false): void {
    const b = this.cubes;
    const len = Math.hypot(x2 - x1, z2 - z1);
    const n = Math.max(1, Math.round(len / 0.09));
    const yaw = Math.atan2(x2 - x1, z2 - z1);
    const px = Math.cos(yaw);
    const pz = -Math.sin(yaw);
    for (let k = 0; k < n; k++) {
      const f = (k + 0.5) / n;
      const x = x1 + (x2 - x1) * f;
      const z = z1 + (z2 - z1) * f;
      const g = this.groundAt(x, z) + 0.012;
      for (let r = 0; r < rows; r++) {
        const o = (r - (rows - 1) / 2) * 0.075;
        if (dirt) b.box(x + px * o, g - 0.004, z + pz * o, 0.12, 0.016, 0.1, k % 3 ? TRACK : TRACK_DARK, yaw);
        else b.box(x + px * o, g, z + pz * o, 0.07, 0.022, 0.08, (k + r) % 2 ? PAVE_DARK : PAVE_LIGHT, yaw);
      }
    }
  }


  /** Wild herds: a few animals each (one per few when zoomed out), milling about and grazing. */
  private addAnimals(sim: Sim): void {
    const fr = this.tickFraction;
    const t = performance.now() / 1000;
    const s0 = this.figSize('idle');
    const most = this.camera.tilePx >= CONFIG.view.zoomedInTilePx ? CONFIG.animals.drawnPerHerd : Math.ceil(CONFIG.animals.drawnPerHerd / 2);
    for (const h of sim.animals.herds) {
      const hx = h.prevX + (h.x - h.prevX) * fr;
      const hz = h.prevY + (h.y - h.prevY) * fr;
      if (!this.onScreen(hx, hz, 40)) continue;
      const n = Math.min(most, Math.ceil(h.count));
      const herdMoving = Math.abs(h.x - h.prevX) + Math.abs(h.y - h.prevY) > 0.05 && this.walkSpeed > 0;
      for (let k = 0; k < n; k++) {
        // Each animal mills about its own spot in the herd, now walking, now grazing.
        const a = hash(h.id, k) * Math.PI * 2;
        const r = 0.25 + hash(k, h.id) * 0.7;
        const cyc = t * 0.25 + hash(h.id * 3, k) * 10;
        const ox = Math.cos(a) * r + Math.sin(cyc) * 0.15;
        const oz = Math.sin(a) * r + Math.cos(cyc * 0.8) * 0.15;
        const x = hx + ox;
        const z = hz + oz;
        const walking = herdMoving || Math.sin(cyc * 2.1) > 0.6;
        const yaw = herdMoving ? this.yawFor(h, h.x - h.prevX, h.y - h.prevY) : a + Math.floor(cyc) * 1.3;
        addAnimal(this.cubes, x, this.groundAt(x, z), z, yaw, s0 * ANIMAL_SIZE[h.kind], h.kind, t * 8 + k, walking && this.walkSpeed > 0, !walking, h.id + k);
      }
    }
  }

  private wagonCarts = new Map<number, HaulCart>();

  /** Wagons of plunder rolling home from a sacked town, a soldier or two walking beside. */
  private addWagons(sim: Sim): void {
    const fr = this.tickFraction;
    const t = performance.now() / 1000;
    const seen = new Set<number>();
    for (const w of sim.war.sacks.wagons) {
      seen.add(w.id);
      const [x, y] = alongTrail(w.prevX, w.prevY, w, fr);
      if (!this.onScreen(x, y, 40)) continue;
      const color = sim.civ(w.civId)?.color ?? BAND_COLOR;
      const moving = (w.x !== w.prevX || w.y !== w.prevY) && this.walkSpeed > 0;
      const [ax, ay] = alongTrail(w.prevX, w.prevY, w, Math.min(1, fr + 0.02));
      let c = this.wagonCarts.get(w.id);
      if (!c) {
        const kind = (w.load.stone ?? 0) > (w.load.wood ?? 0) ? 'stone' : (w.load.iron ?? 0) + (w.load.steel ?? 0) > (w.load.wood ?? 0) ? 'iron' : 'wood';
        c = { x, y, tx: x, ty: y, site: w.id, kind, state: 'toTown', timer: 0, full: Math.min(1, w.weight / CONFIG.war.sack.wagonLoad), horse: (w.load.horses ?? 0) >= 1, phase: w.id, moving };
        this.wagonCarts.set(w.id, c);
      }
      c.x = x;
      c.y = y;
      c.tx = ax !== x || ay !== y ? ax : x + (w.x - w.prevX);
      c.ty = ax !== x || ay !== y ? ay : y + (w.y - w.prevY);
      c.moving = moving;
      c.phase = t * 7 + w.id;
      if (!w.onFoot) {
        this.addHaulCart(c, color);
        // Plunder, not timber: chests, bulging sacks and a pole with the victors' banner over the heap.
        const b = this.cubes;
        const g = this.groundAt(x, y);
        const yw = this.yawFor(c, c.moving ? c.tx - c.x : 0, c.moving ? c.ty - c.y : 0);
        const fx = Math.sin(yw);
        const fz = Math.cos(yw);
        b.box(x - fx * 0.08, g + 0.24, y - fz * 0.08, 0.12, 0.08, 0.1, PLANK_DARK, yw);
        b.box(x - fx * 0.08, g + 0.285, y - fz * 0.08, 0.13, 0.015, 0.11, GOLD, yw);
        b.box(x + fx * 0.07, g + 0.23, y + fz * 0.07, 0.1, 0.07, 0.09, rgb('#cdb98a'), yw);
        if ((w.load.coins ?? 0) + (w.load.gold ?? 0) + (w.load.silver ?? 0) > 1) b.box(x + fx * 0.07, g + 0.275, y + fz * 0.07, 0.05, 0.03, 0.05, GOLD, yw);
        b.box(x - fx * 0.16, g + 0.42, y - fz * 0.16, 0.015, 0.4, 0.015, POLE);
        b.box(x - fx * 0.16 + Math.cos(yw) * 0.05, g + 0.56, y - fz * 0.16 - Math.sin(yw) * 0.05, 0.1, 0.08, 0.01, rgb(color), yw);
      }
      // The guard walks beside it.
      const s = this.figSize('soldier');
      const yaw = Math.atan2(c.tx - x, c.ty - y);
      for (let k = 0; k < w.guards; k++) {
        const side = k % 2 ? -1 : 1;
        const gx = x + Math.cos(yaw) * 0.3 * side;
        const gz = y - Math.sin(yaw) * 0.3 * side;
        addFigure(this.cubes, gx, this.groundAt(gx, gz), gz, yaw, s, color, { role: 'soldier', moving, phase: c.phase + 1.3 + k, carrying: w.onFoot ? 'gold' : null });
      }
    }
    for (const id of [...this.wagonCarts.keys()]) if (!seen.has(id)) this.wagonCarts.delete(id);
  }

  /** Traders with their pack mules, and tax collectors carrying the strongbox to the capital. */
  private addCaravans(sim: Sim): void {
    const fr = this.tickFraction;
    const t = performance.now() / 1000;
    for (const c of sim.trade.caravans) {
      const x = c.prevX + (c.x - c.prevX) * fr;
      const z = c.prevY + (c.y - c.prevY) * fr;
      if (!this.onScreen(x, z, 40)) continue;
      const color = sim.civ(c.civId)?.color ?? BAND_COLOR;
      const moving = Math.abs(c.x - c.prevX) + Math.abs(c.y - c.prevY) > 0.01 && this.walkSpeed > 0;
      const yaw = this.yawFor(c, c.x - c.prevX, c.y - c.prevY);
      const s = this.figSize('trader');
      const phase = t * 7 + c.id;
      const g = this.groundAt(x, z);
      // At sea: a trading ship under sail.
      if (this.onWater(sim, x, z)) {
        this.addBoat(x, z, yaw, 1.8, color, true, c.kind === 'trade', c.id);
        continue;
      }
      // Hired guards walk alongside, one each side, then behind.
      for (let k = 0; k < Math.min(4, c.guards); k++) {
        const side = k % 2 ? -1 : 1;
        const back = Math.floor(k / 2) * 0.5 + 0.1;
        const gx = x + Math.cos(yaw) * s * 0.6 * side - Math.sin(yaw) * s * back;
        const gz = z - Math.sin(yaw) * s * 0.6 * side - Math.cos(yaw) * s * back;
        addFigure(this.cubes, gx, this.groundAt(gx, gz), gz, yaw, s, color, { role: 'soldier', moving, phase: phase + 1.3 + k });
      }
      if (c.kind === 'tax') {
        addFigure(this.cubes, x, g, z, yaw, s, color, { role: 'taxman', moving, phase });
        continue;
      }
      // The trader walks at the head of his packhorse, or carries a small pack himself on foot.
      const fx = x + Math.sin(yaw) * s * 0.35 + Math.cos(yaw) * s * 0.4;
      const fz = z + Math.cos(yaw) * s * 0.35 - Math.sin(yaw) * s * 0.4;
      addFigure(this.cubes, fx, this.groundAt(fx, fz), fz, yaw, s, color, { role: 'trader', moving, phase });
      const load = c.leg === 'out' && c.ware && c.ware !== 'horses' ? WARE_COLOR[c.ware] : null;
      if (c.horse) addMule(this.cubes, x, g, z, yaw, s * 0.9, phase + 0.5, moving, load);
      // Horses for sale are led along behind.
      if (c.leg === 'out' && c.ware === 'horses') {
        for (let k = 0; k < Math.min(3, Math.ceil(c.amount)); k++) {
          const bx = x - Math.sin(yaw) * s * (0.6 + k * 0.6);
          const bz = z - Math.cos(yaw) * s * (0.6 + k * 0.6);
          addAnimal(this.cubes, bx, this.groundAt(bx, bz), bz, yaw, s * 1.1, 'horse', phase + k, moving, false, c.id + k);
        }
      }
    }
  }

  /** Known deposits as piles of rock and ore, shrinking as they are dug; spent ones as empty pits. */
  private addDeposits(sim: Sim): void {
    const b = this.cubes;
    for (const d of sim.resources.deposits) {
      if (!d.found) continue;
      const x = d.x + 0.5;
      const z = d.y + 0.5;
      if (!this.onScreen(x, z, 40)) continue;
      const g = this.groundAt(x, z);
      if (d.spentTick >= 0) {
        b.box(x, g + 0.01, z, 0.7, 0.02, 0.7, PIT);
        b.box(x - 0.2, g + 0.05, z + 0.15, 0.14, 0.1, 0.12, STONE_DARK);
        b.box(x + 0.18, g + 0.04, z - 0.2, 0.1, 0.08, 0.1, STONE_DARK);
        continue;
      }
      const left = 0.35 + 0.65 * (d.amount / d.start);
      const ore = ORE_COLOR[d.kind];
      // A heap of grey rock with the ore showing through in seams and lumps.
      const rocks: [number, number, number, number][] = [
        [0, 0, 0.5, 0.3], [-0.22, 0.16, 0.3, 0.2], [0.2, -0.15, 0.32, 0.22], [0.18, 0.2, 0.22, 0.16], [-0.2, -0.2, 0.24, 0.14], [0.02, 0.02, 0.3, 0.42],
      ];
      rocks.forEach(([ox, oz, w, h], j) => {
        const ww = w * left;
        const hh = h * left;
        const rock = d.kind === 'stone' ? (j % 2 ? STONE : STONE_LIGHT) : j % 2 ? STONE_DARK : STONE;
        b.box(x + ox, g + hh / 2, z + oz, ww, hh, ww * 0.9, rock, j * 0.7);
      });
      if (d.kind !== 'stone') {
        const lumps: [number, number, number][] = [[0.12, 0.08, 0.3], [-0.14, 0.12, 0.18], [0.16, -0.1, 0.2], [-0.05, -0.16, 0.12], [0.02, 0.04, 0.44]];
        for (const [ox, oz, h] of lumps) b.box(x + ox * left, g + h * left, z + oz * left, 0.09, 0.07, 0.09, ore);
      } else {
        // Cut faces: a few squared blocks.
        b.box(x - 0.3, g + 0.06, z - 0.02, 0.14, 0.12, 0.14, STONE_LIGHT);
        b.box(x + 0.3, g + 0.05, z + 0.05, 0.12, 0.1, 0.12, STONE_LIGHT);
      }
    }
  }

  /** The woodcutters' camp, quarries and mines a village is working, the roads out to them, and its store yard. */
  private addWorkSites(sim: Sim, vil: Village): void {
    const b = this.cubes;
    const sites = workSites(sim, vil);
    const [hx, hz] = storeSpot(sim, vil);
    const spread = townSpread(sim, vil);
    // Crews come and go from a camp month to month (a building job needs wood, then the stores are full),
    // but the track and the camp stay a while: they don't vanish the month the crew is called home.
    let mem = this.siteMemory.get(vil.id);
    if (!mem) this.siteMemory.set(vil.id, (mem = new Map()));
    for (const s of sites) if (s.kind !== 'hunt') mem.set(`${s.kind}|${s.x}|${s.y}`, { site: s, tick: sim.tick });
    const shown: { site: (typeof sites)[number]; active: boolean }[] = [];
    for (const [k, m] of mem) {
      if (sim.tick - m.tick > TRACK_KEEP_MONTHS || m.tick > sim.tick) mem.delete(k);
      else shown.push({ site: m.site, active: m.tick === sim.tick });
    }
    for (const { site: s, active } of shown) {
      if (s.kind === 'hunt') continue;
      // A dirt track from the edge of town out to the site.
      const len = Math.hypot(s.x - hx, s.y - hz);
      const steps = Math.floor(len / 0.4);
      for (let i = 1; i < steps; i++) {
        const f = i / steps;
        const px = hx + (s.x - hx) * f;
        const pz = hz + (s.y - hz) * f;
        if (Math.hypot(px - vil.x - 0.5, pz - vil.y - 0.5) < spread - 0.3) continue;
        if (Math.hypot(px - s.x, pz - s.y) < 0.45) continue;
        b.box(px, this.groundAt(px, pz) + 0.012, pz, 0.34, 0.02, 0.34, TRACK, Math.atan2(s.x - hx, s.y - hz));
      }
      const g = this.groundAt(s.x, s.y);
      // The pile where gatherers drop their loads for the cart (only while they're working there).
      const [px, pz] = dropSpot(s);
      const pg = this.groundAt(px + 0.2, pz);
      if (!active) {
        // left idle: just the track and the camp
      } else if (s.kind === 'wood') {
        for (const [ox, oy] of [[-0.06, 0], [0.06, 0], [0, 1]]) b.box(px + 0.22 + ox, pg + 0.04 + oy * 0.07, pz, 0.065, 0.065, 0.26, oy ? LOG_DARK : LOG);
      } else {
        b.box(px + 0.22, pg + 0.04, pz, 0.16, 0.08, 0.16, s.kind === 'stone' ? STONE_LIGHT : ORE_COLOR[s.kind]);
      }
      if (s.kind === 'wood') {
        if (sim.buildings.has(vil, 'camp')) this.addCamp(s.x + 0.25, g, s.y - 0.25);
      }
      else if (s.kind === 'stone') this.addQuarry(s.x - 0.3, g, s.y + 0.28);
      else this.addMine(s.x - 0.3, g, s.y + 0.28, s.kind);
    }
    this.addStoreYard(hx, this.groundAt(hx, hz), hz, vil);
    this.addBuildings(sim, vil, sites);
  }

  /** Where a building of this village stands (null if there is no room for it). */
  private buildingSpot(sim: Sim, vil: Village, id: BuildingId, sites: ReturnType<typeof workSites>): [number, number] | null {
    const W = sim.world.width;
    // Everything but the fields, the pen and the camp has a tile of its own.
    const own = sim.buildings.of(vil).spots.get(id);
    if (own) return own;
    if (id === 'fields' || id === 'windmill') {
      const f = fieldTiles(sim, vil);
      if (f.length === 0) return null;
      const t = id === 'windmill' ? f[Math.min(1, f.length - 1)] : f[0];
      return id === 'windmill' ? [(t % W) + 0.78, Math.floor(t / W) + 0.22] : [(t % W) + 0.5, Math.floor(t / W) + 0.5];
    }
    if (id === 'pasture') return pastureSpot(sim, vil);
    if (id === 'camp') {
      const w = sites.find((s) => s.kind === 'wood');
      if (!w) return null;
      return id === 'camp' ? [w.x + 0.25, w.y - 0.25] : [w.x - 0.55, w.y + 0.5];
    }
    if (id === 'fishery') {
      const yard = shipyardSpot(sim, vil);
      return yard ? [yard.x + 0.5 - yard.dx * 0.6, yard.y + 0.5 - yard.dy * 0.6] : null;
    }
    if (id === 'granary' || id === 'market' || id === 'storehouse') {
      const c = civicSpots(sim, vil);
      const spot = c[id === 'granary' ? 0 : id === 'market' ? 1 : 2];
      return spot ?? null;
    }
    return null;
  }

  /** Farm fields, windmill, hunting lodge, pasture, granary and market, and scaffolding on whatever is going up. */
  private addBuildings(sim: Sim, vil: Village, sites: ReturnType<typeof workSites>): void {
    const works = sim.buildings.of(vil);
    const W = sim.world.width;
    // Every field the village has made, out on the grass past the houses.
    fieldTiles(sim, vil).forEach((t, i) => this.addField((t % W) + 0.5, Math.floor(t / W) + 0.5, i));
    for (const id of ['windmill', 'pasture', 'granary', 'market', 'storehouse'] as BuildingId[]) {
      if (!works.built.has(id)) continue;
      const spot = this.buildingSpot(sim, vil, id, sites);
      if (!spot) continue;
      const [x, z] = spot;
      const g = this.groundAt(x, z);
      if (id === 'windmill') this.addWindmill(x, g, z);
      else if (id === 'pasture') {
        // One fenced pen for each the town has built, laid out side by side.
        const n = sim.buildings.level(vil, 'pasture');
        const at = [[0, 0], [2, 0], [0, 2], [2, 2], [-2, 0], [-2, 2], [0, -2], [2, -2]];
        for (let k = 0; k < Math.min(n, at.length); k++) {
          const px = x + at[k][0], pz = z + at[k][1];
          if (k > 0 && !walkable(sim.world, Math.floor(px), Math.floor(pz))) continue;
          this.addPasture(px, this.groundAt(px, pz), pz);
        }
      }
      else if (id === 'granary') {
        // One granary for each size, side by side.
        const n = sim.buildings.level(vil, 'granary');
        for (let k = 0; k < n; k++) {
          const ox = (k - (n - 1) / 2) * 0.4;
          this.addGranary(x + ox, this.groundAt(x + ox, z), z, n > 1 ? 1 : 1.4);
        }
      } else if (id === 'storehouse') this.addStorehouse(x, g, z, sim.buildings.level(vil, 'storehouse'));
      else this.addMarket(x, g, z, vil, sim.buildings.level(vil, 'market'));
    }
    if (works.built.has('shipyard')) {
      const yard = shipyardSpot(sim, vil);
      if (yard) {
        // The ship on the slipway, more of her each month the yard works on her.
        const order = sim.war.navy.orders.find((o) => o.yardId === vil.id);
        const done = order ? 1 - Math.max(0, order.left) / CONFIG.navy.shipMonths[order.kind] : 0;
        this.addShipyard(yard.x + 0.5, yard.y + 0.5, yard.dx, yard.dy, vil.color, sim.buildings.level(vil, 'shipyard'), order ? done : -1);
      }
    }
    this.addFishingBoats(sim, vil);
    // The newer buildings, on their lots.
    for (const id of [...CIVIC, 'builders' as BuildingId]) {
      if (!works.built.has(id)) continue;
      const spot = this.buildingSpot(sim, vil, id, sites);
      if (!spot || !this.onScreen(spot[0], spot[1], 4)) continue;
      // A building over many tiles stands level with the highest of them, so the ground doesn't poke through its floor.
      const fp = CONFIG.buildings.footprint[id];
      let gy = this.groundAt(spot[0], spot[1]);
      if (fp) for (const ox of [-fp[0] / 2, 0, fp[0] / 2]) for (const oz of [-fp[1] / 2, 0, fp[1] / 2]) gy = Math.max(gy, this.groundAt(spot[0] + ox * 0.95, spot[1] + oz * 0.95));
      this.addWorkshop(id, spot[0], gy, spot[1], vil, sim.buildings.level(vil, id));
    }
    // Something under construction: a timber frame and a heap of materials.
    for (const p of works.projects) {
      let spot: [number, number] | null = null;
      if (p.id === 'quarry' || p.id === 'mine') {
        const d = sim.resources.deposit(p.depositId);
        if (d) spot = [d.x + 0.2, d.y + 0.78];
      } else spot = this.buildingSpot(sim, vil, p.id, sites);
      // An enlargement goes up beside what is already there.
      if (spot && p.level > 1) spot = [spot[0] + 0.3, spot[1] + 0.3];
      if (spot) this.addScaffold(spot[0], this.groundAt(spot[0], spot[1]), spot[1], p.progress / Math.max(1, sim.buildings.workAt(p.id, p.level)));
    }
  }

  /** The newer buildings: each a small building with something to show what it is. */
  private addWorkshop(id: BuildingId, x: number, g: number, z: number, vil: Village, level: number): void {
    const b = this.cubes;
    const t = performance.now() / 1000;
    const flag = rgb(vil.color);
    // A plain building: walls, a roof in two slopes, a door.
    const house = (cx: number, cz: number, w: number, d: number, h: number, wall: [number, number, number], roof: [number, number, number], stone = false) => {
      b.box(cx, g + 0.02, cz, w + 0.04, 0.04, d + 0.04, stone ? STONE_DARK : FOOTING);
      b.box(cx, g + 0.04 + h / 2, cz, w, h, d, wall);
      b.box(cx, g + 0.04 + h + 0.04, cz - d / 4, w + 0.06, 0.08, d / 2 + 0.04, roof);
      b.box(cx, g + 0.04 + h + 0.04, cz + d / 4, w + 0.06, 0.08, d / 2 + 0.04, roof);
      b.box(cx, g + 0.04 + h + 0.12, cz, w + 0.06, 0.08, d / 2, roof);
      b.box(cx, g + 0.04 + h + 0.18, cz, w + 0.08, 0.04, 0.08, SHINGLE_DARK);
      b.box(cx, g + 0.04 + 0.1, cz + d / 2 + 0.005, 0.1, 0.2, 0.01, DOOR);
      if (h > 0.22) b.box(cx + w * 0.3, g + 0.04 + h * 0.65, cz + d / 2 + 0.005, 0.07, 0.07, 0.01, WINDOW);
    };
    const smoke = (sx: number, sy: number, sz: number, n = 3) => {
      for (let j = 0; j < n; j++) {
        const p = (t * 0.3 + j / n + x * 0.37) % 1;
        const s = 0.08 + p * 0.1;
        b.box(sx + Math.sin(p * 4 + z) * 0.05, sy + p * 0.6, sz, s, s, s, SMOKE);
      }
    };
    const tree = (tx: number, tz: number, h: number, leaf: [number, number, number]) => {
      b.box(tx, g + h / 2, tz, 0.04, h, 0.04, LOG_DARK);
      b.box(tx, g + h + 0.06, tz, 0.18, 0.14, 0.18, leaf);
    };
    switch (id) {
      case 'bakery': {
        // Two great domed clay ovens in front of a small thatched bakehouse, a woodpile and flour sacks.
        house(x, z - 0.2, 0.44, 0.24, 0.22, WALL, THATCH);
        b.box(x + 0.14, g + 0.44, z - 0.24, 0.08, 0.2, 0.08, STONE_DARK);
        smoke(x + 0.14, g + 0.56, z - 0.24, 4);
        for (const ox of [-0.16, 0.16]) {
          b.box(x + ox, g + 0.07, z + 0.14, 0.24, 0.14, 0.22, CLAY);
          b.box(x + ox, g + 0.17, z + 0.14, 0.16, 0.07, 0.15, CLAY);
          b.box(x + ox, g + 0.22, z + 0.14, 0.08, 0.04, 0.08, CLAY);
          this.glow.box(x + ox, g + 0.07, z + 0.255, 0.08, 0.07, 0.01, FIRE_ORANGE);
          smoke(x + ox, g + 0.26, z + 0.14, 4);
        }
        for (let k = 0; k < 3; k++) b.box(x + 0.4, g + 0.03 + k * 0.05, z - 0.05, 0.08, 0.05, 0.3, k % 2 ? LOG : LOG_DARK);
        for (let k = 0; k < 3; k++) b.box(x - 0.38, g + 0.05, z - 0.1 + k * 0.11, 0.09, 0.1, 0.08, rgb('#e8dcc0'));
        break;
      }
      case 'brewery':
        house(x, z, 0.56, 0.42, 0.3, WALL, SHINGLE);
        // The malt kiln: a square tower with a pointed cowl, venting steam.
        b.box(x - 0.2, g + 0.36, z - 0.08, 0.18, 0.72, 0.18, WALL);
        b.box(x - 0.2, g + 0.76, z - 0.08, 0.22, 0.08, 0.22, SHINGLE_DARK);
        b.box(x - 0.2, g + 0.84, z - 0.08, 0.12, 0.08, 0.12, SHINGLE_DARK);
        smoke(x - 0.2, g + 0.9, z - 0.08, 2);
        for (let k = 0; k < 3; k++) b.box(x - 0.18 + k * 0.14, g + 0.06, z + 0.32, 0.1, 0.12, 0.1, BARREL);
        b.box(x - 0.11, g + 0.17, z + 0.32, 0.1, 0.1, 0.1, BARREL);
        break;
      case 'smokehouse': {
        // A squat round hut of stacked logs under a tall cone of a roof, smoke pouring from its vent, fish and hams on racks.
        for (let k = 0; k < 4; k++) {
          const w = 0.34 - (k % 2) * 0.02;
          b.box(x - 0.08, g + 0.04 + k * 0.06, z, w, 0.06, 0.34 - ((k + 1) % 2) * 0.02, k % 2 ? LOG : LOG_DARK);
        }
        for (let k = 0; k < 4; k++) b.box(x - 0.08, g + 0.3 + k * 0.07, z, 0.4 - k * 0.1, 0.07, 0.4 - k * 0.1, SHINGLE_DARK);
        // Thick smoke billowing from the vent, and wisps leaking out between the logs.
        for (let j = 0; j < 7; j++) {
          const p = (t * 0.25 + j / 7 + x * 0.37) % 1;
          const sz = 0.1 + p * 0.22;
          b.box(x - 0.08 + Math.sin(p * 5 + z + j) * 0.08 + p * 0.15, g + 0.6 + p * 1.1, z + Math.cos(p * 4 + j) * 0.05, sz, sz, sz, SMOKE);
        }
        for (const ox of [-0.2, 0.06]) smoke(x + ox, g + 0.22, z + 0.17, 2);
        b.box(x - 0.08, g + 0.12, z + 0.175, 0.08, 0.16, 0.005, DOOR);
        b.box(x + 0.26, g + 0.26, z, 0.02, 0.02, 0.36, POLE);
        for (const pz of [-0.16, 0.16]) b.box(x + 0.26, g + 0.13, z + pz, 0.02, 0.26, 0.02, POLE);
        for (let k = 0; k < 5; k++) b.box(x + 0.26, g + 0.2, z - 0.12 + k * 0.06, 0.03, 0.09, 0.03, k % 2 ? rgb('#8a3a2a') : STONE_LIGHT);
        break;
      }
      case 'fishery':
        // Drying racks hung with fish, and a pile of nets.
        for (let k = 0; k < 2; k++) {
          const rx = x + (k - 0.5) * 0.34;
          b.box(rx - 0.12, g + 0.14, z, 0.03, 0.28, 0.03, POLE);
          b.box(rx + 0.12, g + 0.14, z, 0.03, 0.28, 0.03, POLE);
          b.box(rx, g + 0.27, z, 0.28, 0.02, 0.02, POLE);
          for (let f = 0; f < 4; f++) b.box(rx - 0.09 + f * 0.06, g + 0.21, z, 0.03, 0.1, 0.02, STONE_LIGHT);
        }
        b.box(x, g + 0.03, z + 0.25, 0.22, 0.06, 0.14, ROPE);
        break;
      case 'orchard':
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) tree(x - 0.3 + c * 0.3, z - 0.3 + r * 0.3, 0.16, (r + c) % 3 ? CROP_GREEN : rgb('#4f8a3a'));
        for (let k = 0; k < 4; k++) b.box(x - 0.3 + k * 0.2, g + 0.25, z - 0.27 + (k % 2) * 0.3, 0.03, 0.03, 0.03, FIRE_ORANGE);
        break;
      case 'dairy':
        house(x - 0.12, z - 0.12, 0.42, 0.3, 0.22, WALL, THATCH_DARK);
        for (let k = 0; k < 3; k++) b.box(x - 0.3 + k * 0.1, g + 0.06, z + 0.1, 0.06, 0.12, 0.06, STONE_LIGHT);
        // A milking pen with a cow in it.
        for (const [ox, oz, w, d] of [[0.25, 0.08, 0.34, 0.02], [0.25, 0.4, 0.34, 0.02], [0.08, 0.24, 0.02, 0.32], [0.42, 0.24, 0.02, 0.32]] as [number, number, number, number][]) b.box(x + ox, g + 0.07, z + oz, w, 0.04, d, POLE);
        addAnimal(this.cubes, x + 0.25, g, z + 0.24, 1.2, this.figSize('trader') * 0.7, 'cattle', 0, false, true, vil.id + 3);
        break;
      case 'builders': {
        // The builders' yard: a lean-to shed, a crane of poles, timber and dressed stone stacked ready; bigger with each size.
        house(x - 0.15, z - 0.12, 0.34, 0.26, 0.2, WALL, SHINGLE);
        for (let k = 0; k < Math.min(4, level + 1); k++) b.box(x + 0.22, g + 0.02 + k * 0.035, z - 0.05, 0.3, 0.03, 0.1, k % 2 ? PLANK : PLANK_DARK);
        for (let k = 0; k < level; k++) b.box(x - 0.2 + k * 0.13, g + 0.05, z + 0.25, 0.1, 0.09, 0.1, STONE_DARK);
        b.box(x + 0.28, g + 0.3, z + 0.18, 0.03, 0.6, 0.03, LOG_DARK);
        b.box(x + 0.18, g + 0.58, z + 0.18, 0.24, 0.03, 0.03, LOG_DARK);
        break;
      }
      case 'sawmill':
        // An open shed over the saw pit, and stacks of sawn planks.
        for (const [px, pz] of [[-0.25, -0.18], [0.25, -0.18], [-0.25, 0.18], [0.25, 0.18]]) b.box(x + px, g + 0.16, z + pz, 0.04, 0.32, 0.04, LOG_DARK);
        b.box(x, g + 0.34, z, 0.6, 0.05, 0.46, SHINGLE);
        b.box(x, g + 0.06, z, 0.5, 0.06, 0.08, LOG);
        for (let k = 0; k < 4; k++) b.box(x + 0.36, g + 0.02 + k * 0.035, z, 0.14, 0.03, 0.4, k % 2 ? PLANK : PLANK_DARK);
        break;
      case 'kiln':
        b.box(x, g + 0.12, z, 0.32, 0.24, 0.32, CLAY);
        b.box(x, g + 0.28, z, 0.2, 0.1, 0.2, CLAY);
        b.box(x, g + 0.08, z + 0.165, 0.08, 0.08, 0.01, FIRE_ORANGE);
        smoke(x, g + 0.36, z);
        for (let k = 0; k < 6; k++) b.box(x + 0.3, g + 0.03 + Math.floor(k / 2) * 0.05, z - 0.1 + (k % 2) * 0.1, 0.12, 0.05, 0.08, rgb('#a5533a'));
        break;
      case 'charcoal':
        // A turf-covered clamp, smouldering, and a stack of wood waiting.
        b.box(x, g + 0.08, z, 0.42, 0.16, 0.42, rgb('#4a3b2a'));
        b.box(x, g + 0.18, z, 0.26, 0.08, 0.26, rgb('#3b2e22'));
        smoke(x, g + 0.24, z, 4);
        for (let k = 0; k < 3; k++) b.box(x + 0.34, g + 0.04 + k * 0.07, z, 0.08, 0.07, 0.36, k % 2 ? LOG_DARK : LOG);
        break;
      case 'smelter':
        b.box(x, g + 0.22, z, 0.3, 0.44, 0.3, STONE);
        b.box(x, g + 0.48, z, 0.2, 0.1, 0.2, STONE_DARK);
        b.box(x, g + 0.1, z + 0.155, 0.1, 0.1, 0.01, FIRE_YELLOW);
        this.glow.box(x, g + 0.54, z, 0.1, 0.04, 0.1, FIRE_ORANGE);
        smoke(x, g + 0.56, z);
        b.box(x + 0.3, g + 0.04, z, 0.16, 0.08, 0.16, IRON);
        break;
      case 'forge':
        // A tall stone forge with a great chimney, glowing, bars of steel stacked by the door.
        b.box(x, g + 0.2, z, 0.42, 0.4, 0.34, STONE);
        b.box(x + 0.12, g + 0.55, z - 0.06, 0.12, 0.3, 0.12, STONE_DARK);
        this.glow.box(x - 0.08, g + 0.1, z + 0.175, 0.14, 0.1, 0.01, FIRE_ORANGE);
        smoke(x + 0.12, g + 0.72, z - 0.06, 3);
        for (let k = 0; k < 3; k++) b.box(x + 0.3, g + 0.03 + k * 0.035, z + 0.12, 0.14, 0.03, 0.05, rgb('#c9d1d8'));
        break;
      case 'smithy': {
        // An open-sided forge shed: four posts and a roof, no walls, a great hearth and its chimney through the roof.
        for (const [px, pz] of [[-0.3, -0.24], [0.3, -0.24], [-0.3, 0.24], [0.3, 0.24]]) b.box(x + px, g + 0.17, z + pz, 0.04, 0.34, 0.04, LOG_DARK);
        b.box(x, g + 0.36, z, 0.7, 0.04, 0.56, SHINGLE_DARK);
        b.box(x - 0.14, g + 0.1, z - 0.1, 0.22, 0.2, 0.2, STONE_DARK);
        this.glow.box(x - 0.14, g + 0.21, z - 0.1, 0.14, 0.02, 0.14, FIRE_ORANGE);
        b.box(x - 0.14, g + 0.42, z - 0.1, 0.1, 0.5, 0.1, STONE_DARK);
        smoke(x - 0.14, g + 0.7, z - 0.1, 3);
        // Anvil on its block, a grindstone wheel, a quenching tub, a heap of iron.
        b.box(x + 0.12, g + 0.04, z + 0.06, 0.06, 0.08, 0.06, LOG_DARK);
        b.box(x + 0.12, g + 0.1, z + 0.06, 0.14, 0.05, 0.06, IRON);
        b.box(x + 0.2, g + 0.1, z - 0.14, 0.02, 0.16, 0.16, STONE_LIGHT);
        b.box(x - 0.2, g + 0.05, z + 0.16, 0.1, 0.1, 0.1, BARREL);
        for (let k = 0; k < 3; k++) b.box(x + 0.42, g + 0.02 + k * 0.03, z + 0.1, 0.12, 0.03, 0.05, IRON);
        break;
      }
      case 'armourer': {
        // A flat-roofed stone workshop under a red-tiled front awning, a row of suits of mail on stands, shields on the wall.
        b.box(x, g + 0.02, z - 0.08, 0.62, 0.04, 0.4, STONE_DARK);
        b.box(x, g + 0.18, z - 0.08, 0.58, 0.32, 0.36, STONE);
        b.box(x, g + 0.35, z - 0.08, 0.62, 0.03, 0.4, STONE_DARK);
        b.box(x, g + 0.3, z + 0.16, 0.62, 0.03, 0.14, TILE_RED);
        for (const px of [-0.28, 0.28]) b.box(x + px, g + 0.15, z + 0.22, 0.03, 0.3, 0.03, POLE);
        for (let k = 0; k < 3; k++) b.box(x - 0.18 + k * 0.18, g + 0.22, z + 0.105, 0.1, 0.12, 0.01, k === 1 ? flag : IRON);
        b.box(x + 0.2, g + 0.42, z - 0.18, 0.08, 0.14, 0.08, STONE_DARK);
        smoke(x + 0.2, g + 0.5, z - 0.18, 2);
        for (let k = 0; k < 3; k++) {
          const sx = x - 0.24 + k * 0.24;
          b.box(sx, g + 0.12, z + 0.36, 0.02, 0.24, 0.02, POLE);
          b.box(sx, g + 0.2, z + 0.36, 0.12, 0.13, 0.06, IRON);
          b.box(sx, g + 0.3, z + 0.36, 0.07, 0.07, 0.07, IRON);
        }
        break;
      }
      case 'weaponsmith': {
        // A walled yard: a small forge hut in the back corner, a tall rack of spears and swords, a straw dummy to try the edge on.
        for (const [ox, oz, w, d] of [[0, -0.36, 0.76, 0.05], [-0.36, 0, 0.05, 0.76], [0.36, 0, 0.05, 0.76], [-0.24, 0.36, 0.28, 0.05], [0.24, 0.36, 0.28, 0.05]] as [number, number, number, number][]) b.box(x + ox, g + 0.07, z + oz, w, 0.14, d, STONE);
        house(x - 0.17, z - 0.18, 0.3, 0.26, 0.24, STONE, SHINGLE_DARK, true);
        b.box(x - 0.26, g + 0.42, z - 0.26, 0.08, 0.16, 0.08, STONE_DARK);
        smoke(x - 0.26, g + 0.52, z - 0.26, 2);
        b.box(x + 0.2, g + 0.3, z - 0.2, 0.24, 0.02, 0.02, POLE);
        b.box(x + 0.2, g + 0.06, z - 0.2, 0.24, 0.02, 0.02, POLE);
        for (let k = 0; k < 6; k++) b.box(x + 0.1 + k * 0.04, g + 0.2, z - 0.19, 0.012, 0.4, 0.012, k % 2 ? IRON : LOG);
        for (let k = 0; k < 3; k++) b.box(x + 0.12 + k * 0.08, g + 0.43, z - 0.19, 0.02, 0.05, 0.02, IRON);
        // The dummy: a post, a sack body, a crossbar.
        b.box(x + 0.16, g + 0.14, z + 0.16, 0.03, 0.28, 0.03, POLE);
        b.box(x + 0.16, g + 0.22, z + 0.16, 0.1, 0.12, 0.08, rgb('#cdb98a'));
        b.box(x + 0.16, g + 0.24, z + 0.16, 0.24, 0.02, 0.02, POLE);
        break;
      }
      case 'fletcher': {
        // An open drying shed full of racked shafts, and an archery butt to try the arrows.
        for (const [px, pz] of [[-0.3, -0.2], [0.1, -0.2], [-0.3, 0.12], [0.1, 0.12]]) b.box(x + px, g + 0.14, z + pz, 0.03, 0.28, 0.03, POLE);
        b.box(x - 0.1, g + 0.3, z - 0.04, 0.48, 0.03, 0.4, THATCH);
        for (let r = 0; r < 2; r++) {
          b.box(x - 0.1, g + 0.2 - r * 0.08, z - 0.12 + r * 0.14, 0.38, 0.015, 0.015, POLE);
          for (let k = 0; k < 9; k++) b.box(x - 0.27 + k * 0.042, g + 0.12 - r * 0.08, z - 0.11 + r * 0.14, 0.01, 0.18, 0.01, ARROW_SHAFT);
        }
        b.box(x + 0.34, g + 0.06, z + 0.2, 0.06, 0.12, 0.06, rgb('#e8dcc0'));
        // The butt: a straw boss on legs with its painted rings.
        b.box(x + 0.32, g + 0.18, z - 0.18, 0.04, 0.32, 0.24, rgb('#d8bf6a'));
        b.box(x + 0.3, g + 0.2, z - 0.18, 0.01, 0.16, 0.16, rgb('#f4efe2'));
        b.box(x + 0.295, g + 0.2, z - 0.18, 0.01, 0.1, 0.1, rgb('#b8322a'));
        b.box(x + 0.29, g + 0.2, z - 0.18, 0.01, 0.04, 0.04, GOLD);
        break;
      }
      case 'weaver': {
        // A long, low cottage and, out front, a great standing loom strung in colours, and dye vats in a row.
        house(x, z - 0.2, 0.66, 0.22, 0.18, WALL, THATCH_DARK);
        b.box(x - 0.06, g + 0.17, z + 0.1, 0.03, 0.34, 0.03, LOG_DARK);
        b.box(x + 0.3, g + 0.17, z + 0.1, 0.03, 0.34, 0.03, LOG_DARK);
        b.box(x + 0.12, g + 0.33, z + 0.1, 0.4, 0.03, 0.03, LOG_DARK);
        b.box(x + 0.12, g + 0.06, z + 0.1, 0.4, 0.03, 0.03, LOG_DARK);
        for (let k = 0; k < 8; k++) b.box(x - 0.03 + k * 0.042, g + 0.2, z + 0.1, 0.03, 0.24, 0.005, [flag, rgb('#c9a23a'), rgb('#6f8fc9'), rgb('#e8e2d6')][k % 4]);
        for (let k = 0; k < 3; k++) {
          b.box(x - 0.3 + k * 0.1, g + 0.05, z + 0.28, 0.08, 0.1, 0.08, BARREL);
          b.box(x - 0.3 + k * 0.1, g + 0.101, z + 0.28, 0.06, 0.005, 0.06, [rgb('#b8322a'), rgb('#3a5fa8'), rgb('#d8b23a')][k]);
        }
        break;
      }
      case 'tannery': {
        // A field of soaking pits, each a different brew, hides stretched on frames, and a reeking shed.
        house(x - 0.26, z - 0.26, 0.24, 0.2, 0.18, LOG_DARK, THATCH_DARK);
        const brews = [rgb('#6b4a2a'), rgb('#a8893a'), rgb('#8a6a4a'), rgb('#5a6a3a'), rgb('#9a7a50'), rgb('#6b4a2a')];
        for (let k = 0; k < 6; k++) {
          const px = x - 0.1 + (k % 3) * 0.17;
          const pz = z + 0.02 + Math.floor(k / 3) * 0.17;
          b.box(px, g + 0.02, pz, 0.14, 0.04, 0.14, STONE_DARK);
          b.box(px, g + 0.041, pz, 0.1, 0.005, 0.1, brews[k]);
        }
        for (let k = 0; k < 2; k++) {
          const fx = x + 0.06 + k * 0.24;
          b.box(fx - 0.09, g + 0.14, z - 0.26, 0.02, 0.28, 0.02, POLE);
          b.box(fx + 0.09, g + 0.14, z - 0.26, 0.02, 0.28, 0.02, POLE);
          b.box(fx, g + 0.17, z - 0.26, 0.16, 0.18, 0.01, rgb('#8a5a35'));
        }
        b.box(x - 0.34, g + 0.06, z + 0.2, 0.1, 0.12, 0.1, BARREL);
        break;
      }
      case 'warehouse': {
        // A great long barn on a stone plinth with a hipped roof, a loft hoist over wide doors, crates, sacks and a cart at the dock.
        b.box(x, g + 0.05, z, 0.84, 0.1, 0.56, STONE_DARK);
        b.box(x, g + 0.25, z, 0.8, 0.3, 0.52, TIMBER);
        for (let k = 0; k < 6; k++) b.box(x - 0.35 + k * 0.14, g + 0.25, z + 0.261, 0.02, 0.3, 0.005, LOG_DARK);
        for (let k = 0; k < 3; k++) b.box(x, g + 0.44 + k * 0.07, z, 0.86 - k * 0.2, 0.07, 0.58 - k * 0.18, k % 2 ? SHINGLE_DARK : SHINGLE);
        b.box(x - 0.14, g + 0.22, z + 0.264, 0.26, 0.24, 0.005, rgb('#cdb98a'));
        b.box(x - 0.14, g + 0.22, z + 0.266, 0.01, 0.24, 0.005, PLANK_DARK);
        b.box(x + 0.22, g + 0.36, z + 0.264, 0.1, 0.08, 0.005, PLANK_DARK);
        b.box(x + 0.22, g + 0.47, z + 0.33, 0.03, 0.03, 0.16, LOG_DARK);
        b.box(x + 0.22, g + 0.32, z + 0.4, 0.005, 0.28, 0.005, ROPE);
        b.box(x + 0.22, g + 0.18, z + 0.4, 0.06, 0.06, 0.06, PLANK);
        for (let k = 0; k < 4; k++) b.box(x - 0.34 + k * 0.1, g + 0.05 + (k === 1 ? 0.09 : 0), z + 0.36, 0.09, 0.09, 0.09, PLANK);
        // The cart, backed up to the doors.
        b.box(x + 0.02, g + 0.08, z + 0.42, 0.16, 0.04, 0.2, PLANK_DARK);
        for (const ox of [-0.09, 0.11]) b.box(x + ox, g + 0.05, z + 0.42, 0.02, 0.1, 0.1, LOG_DARK);
        b.box(x + 0.02, g + 0.13, z + 0.42, 0.1, 0.06, 0.12, rgb('#cdb98a'));
        break;
      }
      case 'inn': {
        // Two full storeys, the upper one jutting out on every side, half-timbered, a stable lean-to and a hanging sign.
        b.box(x, g + 0.02, z, 0.58, 0.04, 0.44, FOOTING);
        b.box(x, g + 0.17, z, 0.54, 0.3, 0.4, STONE_LIGHT);
        b.box(x, g + 0.44, z, 0.64, 0.24, 0.5, WALL);
        for (let k = 0; k < 5; k++) b.box(x - 0.28 + k * 0.14, g + 0.44, z + 0.251, 0.02, 0.24, 0.005, TIMBER);
        b.box(x, g + 0.44, z + 0.252, 0.64, 0.02, 0.005, TIMBER);
        for (let k = 0; k < 4; k++) b.box(x - 0.21 + k * 0.14, g + 0.47, z + 0.253, 0.06, 0.06, 0.005, WINDOW);
        for (let k = 0; k < 2; k++) b.box(x - 0.15 + k * 0.3, g + 0.2, z + 0.201, 0.08, 0.08, 0.005, WINDOW);
        b.box(x, g + 0.12, z + 0.201, 0.1, 0.18, 0.005, LIT_DOOR);
        b.box(x, g + 0.6, z - 0.13, 0.68, 0.08, 0.27, SHINGLE);
        b.box(x, g + 0.6, z + 0.13, 0.68, 0.08, 0.27, SHINGLE);
        b.box(x, g + 0.68, z, 0.68, 0.08, 0.26, SHINGLE);
        b.box(x, g + 0.74, z, 0.7, 0.04, 0.08, SHINGLE_DARK);
        b.box(x - 0.2, g + 0.78, z - 0.1, 0.08, 0.2, 0.08, STONE_DARK);
        smoke(x - 0.2, g + 0.9, z - 0.1, 4);
        b.box(x + 0.2, g + 0.78, z + 0.1, 0.07, 0.16, 0.07, STONE_DARK);
        smoke(x + 0.2, g + 0.88, z + 0.1, 3);
        // The stable lean-to on the side, a trough, the sign on its bracket, a lantern.
        b.box(x + 0.4, g + 0.24, z, 0.16, 0.03, 0.4, THATCH);
        for (const pz of [-0.18, 0.18]) b.box(x + 0.46, g + 0.11, z + pz, 0.03, 0.22, 0.03, POLE);
        b.box(x + 0.4, g + 0.04, z + 0.1, 0.08, 0.06, 0.16, PLANK_DARK);
        b.box(x - 0.36, g + 0.38, z + 0.28, 0.14, 0.02, 0.02, POLE);
        b.box(x - 0.4, g + 0.31, z + 0.28, 0.1, 0.12, 0.01, flag);
        b.box(x + 0.12, g + 0.22, z + 0.21, 0.04, 0.05, 0.04, FIRE_YELLOW);
        // Benches and a table out front.
        b.box(x - 0.12, g + 0.07, z + 0.36, 0.22, 0.02, 0.1, PLANK);
        b.box(x - 0.12, g + 0.035, z + 0.36, 0.04, 0.07, 0.04, PLANK_DARK);
        break;
      }
      case 'mint': {
        // A windowless strong-house of pale stone behind a low wall, battlemented, a gilded dome at its heart, a guard at the iron door.
        for (const [ox, oz, w, d] of [[0, -0.38, 0.8, 0.04], [-0.38, 0, 0.04, 0.8], [0.38, 0, 0.04, 0.8], [-0.24, 0.38, 0.32, 0.04], [0.24, 0.38, 0.32, 0.04]] as [number, number, number, number][]) b.box(x + ox, g + 0.06, z + oz, w, 0.12, d, STONE_LIGHT);
        b.box(x, g + 0.2, z - 0.06, 0.5, 0.4, 0.44, STONE_LIGHT);
        for (let k = 0; k < 5; k++) for (const oz of [-0.27, 0.15]) b.box(x - 0.22 + k * 0.11, g + 0.43, z + oz, 0.06, 0.06, 0.04, STONE_LIGHT);
        b.box(x, g + 0.44, z - 0.06, 0.24, 0.08, 0.24, GOLD);
        b.box(x, g + 0.51, z - 0.06, 0.16, 0.06, 0.16, GOLD);
        b.box(x, g + 0.56, z - 0.06, 0.06, 0.06, 0.06, GOLD);
        b.box(x, g + 0.12, z + 0.161, 0.1, 0.2, 0.005, IRON);
        b.box(x, g + 0.3, z + 0.162, 0.08, 0.08, 0.005, GOLD);
        b.box(x + 0.32, g + 0.3, z + 0.32, 0.02, 0.6, 0.02, POLE);
        b.box(x + 0.25, g + 0.53, z + 0.32, 0.12, 0.08, 0.01, flag);
        break;
      }
      case 'library': {
        // A long scholars' hall with tall arched windows, and a round reading tower with a blue cone of a roof.
        house(x - 0.1, z, 0.5, 0.36, 0.34, STONE_LIGHT, rgb('#4a5a7a'), true);
        for (let k = 0; k < 3; k++) {
          b.box(x - 0.26 + k * 0.16, g + 0.22, z + 0.185, 0.06, 0.18, 0.01, rgb('#e8c870'));
          b.box(x - 0.26 + k * 0.16, g + 0.32, z + 0.185, 0.04, 0.03, 0.01, rgb('#e8c870'));
        }
        b.box(x + 0.27, g + 0.36, z - 0.06, 0.22, 0.72, 0.22, STONE_LIGHT);
        for (let k = 0; k < 4; k++) b.box(x + 0.27, g + 0.76 + k * 0.07, z - 0.06, 0.28 - k * 0.07, 0.07, 0.28 - k * 0.07, rgb('#4a5a7a'));
        b.box(x + 0.27, g + 0.55, z + 0.055, 0.05, 0.1, 0.01, rgb('#e8c870'));
        b.box(x - 0.1, g + 0.06, z + 0.32, 0.3, 0.03, 0.08, PLANK);
        b.box(x - 0.18, g + 0.09, z + 0.32, 0.08, 0.02, 0.06, rgb('#e8dcc0'));
        break;
      }
      case 'chapel':
      case 'church': {
        const big = id === 'church';
        const w = big ? 0.5 : 0.36;
        const d = big ? 0.72 : 0.5;
        const h = big ? 0.42 : 0.3;
        house(x, z + 0.06, w, d, h, STONE_LIGHT, SHINGLE_DARK, true);
        // A bell tower at the front, a spire on a church.
        const th = big ? 0.9 : 0.58;
        b.box(x, g + th / 2, z - d / 2 + 0.06, w * 0.5, th, w * 0.5, STONE_LIGHT);
        b.box(x, g + th - 0.12, z - d / 2 + 0.06 + w * 0.25 + 0.005, 0.06, 0.1, 0.01, WINDOW);
        if (big) {
          b.box(x, g + th + 0.12, z - d / 2 + 0.06, w * 0.36, 0.24, w * 0.36, SHINGLE_DARK);
          b.box(x, g + th + 0.3, z - d / 2 + 0.06, w * 0.18, 0.14, w * 0.18, SHINGLE_DARK);
        } else b.box(x, g + th + 0.06, z - d / 2 + 0.06, w * 0.56, 0.1, w * 0.56, SHINGLE_DARK);
        const top = g + th + (big ? 0.42 : 0.14);
        b.box(x, top + 0.06, z - d / 2 + 0.06, 0.02, 0.14, 0.02, GOLD);
        b.box(x, top + 0.09, z - d / 2 + 0.06, 0.08, 0.02, 0.02, GOLD);
        // Lit windows down the side.
        for (let k = 0; k < (big ? 3 : 2); k++) b.box(x + w / 2 + 0.005, g + h * 0.6, z - 0.05 + k * 0.18, 0.01, 0.12, 0.05, k % 2 ? WINDOW : rgb('#6f8fc9'));
        break;
      }
      case 'well':
        for (const [ox, oz, w, d] of [[0, -0.09, 0.22, 0.04], [0, 0.09, 0.22, 0.04], [-0.09, 0, 0.04, 0.22], [0.09, 0, 0.04, 0.22]] as [number, number, number, number][]) b.box(x + ox, g + 0.06, z + oz, w, 0.12, d, STONE);
        b.box(x, g + 0.08, z, 0.14, 0.02, 0.14, rgb('#3a6f9a'));
        b.box(x - 0.1, g + 0.2, z, 0.025, 0.28, 0.025, POLE);
        b.box(x + 0.1, g + 0.2, z, 0.025, 0.28, 0.025, POLE);
        b.box(x, g + 0.36, z, 0.28, 0.05, 0.2, SHINGLE);
        b.box(x, g + 0.24, z, 0.02, 0.1, 0.02, ROPE);
        break;
      case 'fountain': {
        b.box(x, g + 0.05, z, 0.4, 0.1, 0.4, STONE_LIGHT);
        b.box(x, g + 0.09, z, 0.32, 0.03, 0.32, rgb('#4a8ac0'));
        b.box(x, g + 0.18, z, 0.08, 0.2, 0.08, STONE_LIGHT);
        const p = (t * 1.5) % 1;
        this.glow.box(x, g + 0.3 + p * 0.06, z, 0.04, 0.06, 0.04, rgb('#9fd0f0'));
        break;
      }
      case 'statue':
        b.box(x, g + 0.1, z, 0.26, 0.2, 0.26, STONE);
        b.box(x, g + 0.22, z, 0.2, 0.04, 0.2, STONE_LIGHT);
        // A hero with a raised sword, in bronze.
        b.box(x, g + 0.36, z, 0.1, 0.24, 0.07, rgb('#9a7a40'));
        b.box(x, g + 0.52, z, 0.07, 0.07, 0.07, rgb('#9a7a40'));
        b.box(x + 0.07, g + 0.56, z, 0.02, 0.2, 0.02, rgb('#c8c8c8'));
        break;
      case 'bathhouse':
        house(x, z - 0.12, 0.6, 0.34, 0.28, STONE_LIGHT, SHINGLE, true);
        b.box(x, g + 0.04, z + 0.24, 0.5, 0.06, 0.2, STONE);
        b.box(x, g + 0.075, z + 0.24, 0.42, 0.01, 0.14, rgb('#4a8ac0'));
        smoke(x + 0.2, g + 0.44, z - 0.12, 2);
        break;
      case 'apothecary': {
        // A tall, narrow three-storey house with a green door and a mortar-and-pestle sign, herbs drying from a rail, a walled herb garden.
        b.box(x - 0.18, g + 0.02, z - 0.1, 0.3, 0.04, 0.3, FOOTING);
        b.box(x - 0.18, g + 0.34, z - 0.1, 0.26, 0.66, 0.26, WALL);
        for (let f = 0; f < 3; f++) b.box(x - 0.18, g + 0.14 + f * 0.22, z + 0.031, 0.27, 0.015, 0.005, TIMBER);
        for (let f = 1; f < 3; f++) b.box(x - 0.18, g + 0.24 + f * 0.2, z + 0.032, 0.07, 0.07, 0.005, WINDOW);
        b.box(x - 0.18, g + 0.1, z + 0.032, 0.08, 0.16, 0.005, rgb('#3f7a4a'));
        b.box(x - 0.18, g + 0.71, z - 0.1, 0.3, 0.08, 0.3, SHINGLE_DARK);
        b.box(x - 0.18, g + 0.79, z - 0.1, 0.18, 0.08, 0.18, SHINGLE_DARK);
        b.box(x - 0.18, g + 0.86, z - 0.1, 0.08, 0.06, 0.08, SHINGLE_DARK);
        b.box(x - 0.02, g + 0.36, z + 0.06, 0.1, 0.02, 0.02, POLE);
        b.box(x + 0.01, g + 0.3, z + 0.06, 0.07, 0.06, 0.06, rgb('#e8e2d6'));
        b.box(x + 0.01, g + 0.34, z + 0.06, 0.015, 0.08, 0.015, LOG_DARK);
        for (let k = 0; k < 3; k++) b.box(x - 0.28 + k * 0.1, g + 0.2, z + 0.05, 0.04, 0.07, 0.02, CROP_GREEN);
        // The herb garden behind a low wall, in beds of different greens.
        for (const [ox, oz, w, d] of [[0.2, -0.28, 0.36, 0.03], [0.2, 0.32, 0.36, 0.03], [0.38, 0.02, 0.03, 0.6]] as [number, number, number, number][]) b.box(x + ox, g + 0.04, z + oz, w, 0.08, d, STONE_LIGHT);
        for (let k = 0; k < 4; k++) b.box(x + 0.2, g + 0.03, z - 0.2 + k * 0.14, 0.26, 0.06, 0.09, [rgb('#6e9a4a'), rgb('#9ab85a'), rgb('#4f7a3a'), rgb('#8a6aa8')][k]);
        break;
      }
      case 'hospital':
        house(x, z - 0.14, 0.74, 0.3, 0.34, STONE_LIGHT, SHINGLE_DARK, true);
        // Two wings round a cloister garden with a well of fresh water.
        house(x - 0.3, z + 0.2, 0.16, 0.38, 0.26, STONE_LIGHT, SHINGLE_DARK, true);
        house(x + 0.3, z + 0.2, 0.16, 0.38, 0.26, STONE_LIGHT, SHINGLE_DARK, true);
        b.box(x, g + 0.01, z + 0.2, 0.4, 0.02, 0.34, CROP_GREEN);
        b.box(x, g + 0.05, z + 0.2, 0.08, 0.08, 0.08, STONE);
        b.box(x, g + 0.3, z + 0.015, 0.12, 0.03, 0.01, rgb('#f4efe2'));
        b.box(x, g + 0.3, z + 0.015, 0.03, 0.12, 0.01, rgb('#f4efe2'));
        break;
      case 'garden':
        for (const [ox, oz, w, d] of [[0, -0.36, 0.8, 0.06], [0, 0.36, 0.8, 0.06], [-0.36, 0, 0.06, 0.8], [0.36, 0, 0.06, 0.8]] as [number, number, number, number][]) b.box(x + ox, g + 0.05, z + oz, w, 0.1, d, rgb('#3f6a32'));
        for (let k = 0; k < 8; k++) b.box(x - 0.24 + (k % 4) * 0.16, g + 0.04, z - 0.12 + Math.floor(k / 4) * 0.24, 0.1, 0.06, 0.1, [rgb('#d0507a'), rgb('#f2c230'), rgb('#e8e2d6'), rgb('#8a6ad0')][k % 4]);
        tree(x, z, 0.22, CROP_GREEN);
        break;
      case 'festival':
        // A paved square strung with bunting, with long tables.
        b.box(x, g + 0.01, z, 0.9, 0.02, 0.9, PAVE_LIGHT);
        for (const [ox, oz] of [[-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4]]) b.box(x + ox, g + 0.25, z + oz, 0.03, 0.5, 0.03, POLE);
        for (let k = 0; k < 8; k++) {
          const f = (k + 0.5) / 8;
          b.box(x - 0.4 + f * 0.8, g + 0.44 - Math.sin(f * Math.PI) * 0.06, z - 0.4, 0.05, 0.05, 0.01, k % 2 ? flag : GOLD);
          b.box(x - 0.4 + f * 0.8, g + 0.44 - Math.sin(f * Math.PI) * 0.06, z + 0.4, 0.05, 0.05, 0.01, k % 2 ? GOLD : flag);
        }
        b.box(x, g + 0.08, z - 0.12, 0.5, 0.03, 0.1, PLANK);
        b.box(x, g + 0.08, z + 0.12, 0.5, 0.03, 0.1, PLANK);
        break;
      case 'barracks':
        house(x, z - 0.12, 0.76, 0.32, 0.3, TIMBER, SHINGLE_DARK);
        // A rack of spears by the door, and a beaten-earth drill ground before it.
        b.box(x, g + 0.008, z + 0.28, 0.76, 0.016, 0.3, DUST);
        b.box(x - 0.26, g + 0.2, z + 0.08, 0.24, 0.02, 0.02, POLE);
        for (let k = 0; k < 5; k++) b.box(x - 0.36 + k * 0.05, g + 0.17, z + 0.09, 0.012, 0.34, 0.012, IRON);
        b.box(x + 0.42, g + 0.4, z, 0.03, 0.8, 0.03, POLE);
        b.box(x + 0.52, g + 0.72, z, 0.18, 0.12, 0.01, flag);
        break;
      case 'armoury':
        // A squat, windowless stone keep with battlements: the town's arms under lock.
        b.box(x, g + 0.28, z, 0.48, 0.56, 0.42, STONE);
        for (let k = 0; k < 4; k++) {
          b.box(x - 0.18 + k * 0.12, g + 0.6, z - 0.19, 0.07, 0.08, 0.04, STONE_DARK);
          b.box(x - 0.18 + k * 0.12, g + 0.6, z + 0.19, 0.07, 0.08, 0.04, STONE_DARK);
        }
        b.box(x, g + 0.12, z + 0.215, 0.12, 0.22, 0.01, IRON);
        b.box(x, g + 0.36, z + 0.215, 0.14, 0.14, 0.01, flag);
        break;
      case 'stable': {
        // An open-fronted stable with stalls, and a horse looking out.
        b.box(x, g + 0.18, z - 0.18, 0.7, 0.36, 0.04, PLANK_DARK);
        b.box(x - 0.35, g + 0.18, z, 0.04, 0.36, 0.4, PLANK_DARK);
        b.box(x + 0.35, g + 0.18, z, 0.04, 0.36, 0.4, PLANK_DARK);
        b.box(x, g + 0.4, z - 0.02, 0.78, 0.05, 0.46, THATCH);
        for (let k = 0; k < 3; k++) b.box(x - 0.24 + k * 0.24, g + 0.08, z + 0.18, 0.02, 0.16, 0.02, POLE);
        addAnimal(this.cubes, x - 0.1, g, z, 0, this.figSize('trader') * 0.8, 'horse', 0, false, false, vil.id);
        break;
      }
      case 'range':
        // Butts with targets at one end, a line of stakes to shoot from.
        for (let k = 0; k < 3; k++) {
          const tx = x - 0.28 + k * 0.28;
          b.box(tx, g + 0.1, z - 0.32, 0.18, 0.2, 0.06, THATCH);
          b.box(tx, g + 0.12, z - 0.285, 0.12, 0.12, 0.01, rgb('#e8dcc0'));
          b.box(tx, g + 0.12, z - 0.28, 0.05, 0.05, 0.01, rgb('#b8322a'));
          b.box(tx, g + 0.04, z + 0.3, 0.03, 0.08, 0.03, POLE);
        }
        break;
      case 'yard': {
        // A training ground of beaten earth inside a rail: pairs sparring, a line of spearmen drilling at a sergeant's call,
        // archers loosing at butts at the far end, straw dummies and a weapon rack.
        const HX = 2.4;
        const HZ = 1.4;
        b.box(x, g + 0.008, z, 2 * HX, 0.016, 2 * HZ, DUST);
        for (const sz of [-1, 1]) b.box(x, g + 0.08, z + sz * HZ, 2 * HX, 0.03, 0.03, POLE);
        for (const sx of [-1, 1]) b.box(x + sx * HX, g + 0.08, z, 0.03, 0.03, 2 * HZ, POLE);
        for (let k = 0; k <= 12; k++) for (const sz of [-1, 1]) b.box(x - HX + (k * 2 * HX) / 12, g + 0.06, z + sz * HZ, 0.03, 0.12, 0.03, POLE);
        const s = this.figSize('soldier');
        const col = vil.color;
        const fig = (fx: number, fz: number, yaw: number, role: Role3D, o: Partial<Figure3DOpts> = {}) =>
          addFigure(b, fx, g, fz, yaw, s, col, { role, moving: false, phase: t * 6 + fx * 3 + fz, metal: 1, ...o });
        // Sparring pairs, trading blows.
        for (let k = 0; k < 3; k++) {
          const px = x - 1.6 + k * 0.7;
          const pz = z - 0.6;
          const swing = Math.sin(t * 5 + k * 2);
          fig(px - 0.16, pz, Math.PI / 2, 'swordsman', { combat: { thrust: swing, guard: Math.max(0, -swing), sway: Math.sin(t * 3 + k) * 0.5 }, working: true });
          fig(px + 0.16, pz, -Math.PI / 2, k === 1 ? 'pikeman' : 'swordsman', { combat: { thrust: -swing, guard: Math.max(0, swing), sway: Math.cos(t * 3 + k) * 0.5 }, working: true });
        }
        // A line of spearmen thrusting together on the sergeant's count.
        const beat = Math.sin(t * 3) > 0 ? 1 : -1;
        for (let k = 0; k < 5; k++) fig(x - 1.6 + k * 0.3, z + 0.5, Math.PI, 'soldier', { combat: { thrust: beat, guard: 0.3, sway: 0 } });
        fig(x - 1.0, z + 1.0, 0, 'warchief', { metal: 2 });
        // Straw dummies, struck by a recruit.
        for (let k = 0; k < 2; k++) {
          const dx = x + 0.4 + k * 0.5;
          const dz = z + 0.5;
          b.box(dx, g + 0.12, dz, 0.03, 0.24, 0.03, POLE);
          b.box(dx, g + 0.2, dz, 0.12, 0.1, 0.06, THATCH);
          b.box(dx, g + 0.28, dz, 0.06, 0.06, 0.06, THATCH_DARK);
          fig(dx, dz + 0.22, Math.PI, 'militia', { working: true, combat: { thrust: Math.sin(t * 6 + k), guard: 0, sway: 0 } });
        }
        // Archers at their mark, loosing at butts at the far end; an arrow in flight now and then.
        for (let k = 0; k < 3; k++) {
          const az = z - 0.9 + k * 0.45;
          fig(x + 0.9, az, Math.PI / 2, 'archer', { working: true });
          b.box(x + 2.15, g + 0.18, az, 0.05, 0.3, 0.26, rgb('#d8bf6a'));
          b.box(x + 2.12, g + 0.2, az, 0.01, 0.16, 0.16, rgb('#f4efe2'));
          b.box(x + 2.115, g + 0.2, az, 0.01, 0.08, 0.08, rgb('#b8322a'));
          const f = (t * 0.9 + k * 0.33) % 1;
          b.box(x + 1.0 + f * 1.1, g + 0.22 + Math.sin(f * Math.PI) * 0.08, az, 0.12, 0.012, 0.012, ARROW_SHAFT);
        }
        // A rack of practice weapons and a water butt.
        b.box(x - 2.1, g + 0.18, z + 0.9, 0.03, 0.03, 0.5, POLE);
        for (let k = 0; k < 6; k++) b.box(x - 2.1, g + 0.16, z + 0.7 + k * 0.08, 0.012, 0.32, 0.012, k % 2 ? LOG : IRON);
        b.box(x - 2.1, g + 0.07, z + 0.4, 0.12, 0.14, 0.12, BARREL);
        break;
      }
      case 'arena': {
        // Sanded ground inside a low rail, tiered stands down both long sides packed with cheering people,
        // a canopied box for the lord, banners. By turns a joust down the tilt, or a horse race round the rail.
        const L = 3.2;
        const Dz = 1.4;
        b.box(x, g + 0.01, z, 2 * L, 0.02, 2 * Dz, rgb('#d8c08a'));
        for (const sz of [-1, 1]) b.box(x, g + 0.05, z + sz * Dz, 2 * L, 0.04, 0.02, PLANK);
        for (const sx of [-1, 1]) b.box(x + sx * L, g + 0.05, z, 0.02, 0.04, 2 * Dz, PLANK);
        // The stands: three tiers on each long side.
        // Spectators in bright clothes.
        for (const side of [-1, 1]) {
          for (let tier = 0; tier < 3; tier++) {
            const tz = z + side * (Dz + 0.12 + tier * 0.22);
            const ty = 0.06 + tier * 0.1;
            b.box(x, g + ty / 2, tz, 2 * L - 0.1, ty, 0.22, tier % 2 ? PLANK_DARK : PLANK);
            // A bench along the back of each tier.
            b.box(x, g + ty + 0.025, tz + side * 0.06, 2 * L - 0.1, 0.05, 0.08, LOG_DARK);
            // The crowd on this tier: bobbing up and down, arms raised when they cheer.
            // The crowd, seated on the benches; now and then one leaps up to cheer, arms in the air.
            const fs = this.figSize('idle');
            for (let k = 0; k < 22; k++) {
              const px = x - L + 0.2 + k * 0.28 + (tier % 2) * 0.12;
              if (px > x + L - 0.15) break;
              const cheer = Math.sin(t * 2.2 + k * 1.7 + tier * 2.3 + side * 0.9);
              const up = cheer > 0.55;
              const hop = up ? Math.abs(Math.sin(t * 9 + k)) * 0.03 : 0;
              const yaw = side > 0 ? Math.PI : 0;
              addFigure(b, px, g + ty + (up ? 0 : -fs * 0.22) + hop, tz + side * 0.04, yaw, fs * (up ? 1 : 0.85), CROWD_HEX[(k + tier * 2 + (side > 0 ? 3 : 0)) % CROWD_HEX.length], { role: (k + tier) % 5 === 0 ? 'child' : 'idle', moving: false, phase: k, working: up, face: up ? 'happy' : undefined, female: (k * 7 + tier) % 3 === 0 });
              if (up) for (const ax of [-1, 1]) {
                const [hx, hy, hz] = this.local(px, g + ty + hop, tz + side * 0.04, yaw, fs, ax * 0.2, 0.95, 0);
                b.box(hx, hy, hz, 0.07 * fs, 0.25 * fs, 0.07 * fs, rgb('#e0b48a'));
              }
            }
          }
          // A banner at each end of the stand.
          for (const ex of [-1, 1]) {
            b.box(x + ex * (L - 0.04), g + 0.5, z + side * (Dz + 0.7), 0.03, 1.0, 0.03, POLE);
            b.box(x + ex * (L - 0.04) + 0.08, g + 0.88, z + side * (Dz + 0.7), 0.16, 0.2, 0.005, ex > 0 ? flag : GOLD);
          }
        }
        // The lord's box in the middle of the far stand, under a striped canopy.
        b.box(x, g + 0.62, z - (Dz + 0.4), 0.8, 0.04, 0.7, flag);
        for (const ox of [-0.38, 0.38]) for (const oz of [0.05, 0.7]) b.box(x + ox, g + 0.31, z - Dz - oz, 0.03, 0.62, 0.03, POLE);
        const joust = Math.floor(t / 25) % 2 === 0;
        const s = this.figSize('knight');
        const hs = s * 1.25;
        const rider = (rx: number, rz: number, yaw: number, kind: 'knight' | 'horseman', color: string, phase: number, seed: number) => {
          addAnimal(b, rx, g, rz, yaw, hs, 'horse', phase, true, false, seed);
          b.part(rx, g, rz, yaw, hs, 0, kind === 'knight' ? 0.5 : 0.66, 0, 0, 0, 0, 0, 0.26, kind === 'knight' ? 0.3 : 0.06, kind === 'knight' ? 0.6 : 0.3, rgb(color));
          addFigure(b, rx, g + hs * 0.5, rz, yaw, s, color, { role: kind, moving: false, phase });
        };
        if (joust) {
          // The tilt: a long barrier down the middle, a knight on each side charging at the other, lances levelled.
          b.box(x, g + 0.08, z, 2 * L - 0.8, 0.12, 0.04, flag);
          const p = Math.sin(t * 0.6);
          const ax = x - p * (L - 0.5);
          const bx = x + p * (L - 0.5);
          const dirA = Math.cos(t * 0.6) >= 0 ? -1 : 1;
          rider(ax, z - 0.15, dirA > 0 ? Math.PI / 2 : -Math.PI / 2, 'knight', vil.color, t * 9, vil.id);
          rider(bx, z + 0.15, dirA > 0 ? -Math.PI / 2 : Math.PI / 2, 'knight', '#e8e2d6', t * 9 + 1, vil.id + 1);
          b.box(ax + dirA * 0.22, g + hs * 0.5 + s * 0.55, z - 0.1, 0.45, 0.02, 0.02, PLANK);
          b.box(bx - dirA * 0.22, g + hs * 0.5 + s * 0.55, z + 0.1, 0.45, 0.02, 0.02, PLANK);
          // Squires and heralds at each end of the lists.
          for (const ex of [-1, 1]) addFigure(b, x + ex * (L - 0.2), g, z + ex * 0.5, ex > 0 ? -Math.PI / 2 : Math.PI / 2, s, ex > 0 ? '#e8e2d6' : vil.color, { role: 'idle', moving: false, phase: ex });
        } else {
          // A horse race round the inside of the rail: three riders, each at their own pace, round a grass island.
          b.box(x, g + 0.02, z, 2 * L - 1.6, 0.02, 2 * Dz - 1.4, CROP_GREEN);
          const colors = ['#c8463a', '#3a6fb8', '#e8c040'];
          for (let k = 0; k < 3; k++) {
            const a = t * (0.9 + k * 0.07) + k * 0.4;
            const lane = 0.25 + k * 0.18;
            const rx = x + Math.cos(a) * (L - lane);
            const rz = z + Math.sin(a) * (Dz - lane);
            const vx = -Math.sin(a) * (L - lane);
            const vz = Math.cos(a) * (Dz - lane);
            rider(rx, rz, Math.atan2(vx, vz), 'horseman', colors[k], t * 12 + k, vil.id + 5 + k);
          }
        }
        break;
      }
      case 'fair': {
        // Striped tents and stalls round a maypole hung with ribbons, bunting overhead, children at play.
        const F = 2.4;
        const Q = 1.6;
        const B = (bx: number, by: number, bz: number, w: number, h: number, d: number, c: [number, number, number]) => b.box(x + (bx - x) * F, g + (by - g) * Q, z + (bz - z) * F, w * Q, h * Q, d * Q, c);
        const stripes = [rgb('#c8463a'), rgb('#e8e2d6'), rgb('#3a6fb8'), rgb('#e8c040')];
        for (let k = 0; k < 3; k++) {
          const tx = x - 0.3 + k * 0.3;
          const tz = z - 0.28;
          const c = stripes[k % stripes.length];
          B(tx, g + 0.08, tz, 0.2, 0.16, 0.18, k % 2 ? rgb('#e8e2d6') : c);
          B(tx, g + 0.19, tz, 0.16, 0.06, 0.14, c);
          B(tx, g + 0.24, tz, 0.08, 0.05, 0.07, c);
          B(tx, g + 0.29, tz, 0.012, 0.06, 0.012, POLE);
          B(tx + 0.01, g + 0.31, tz, 0.04, 0.025, 0.005, flag);
        }
        // Two stalls with awnings and goods.
        for (const sz of [0.06, 0.26]) {
          B(x - 0.34, g + 0.06, z + sz, 0.14, 0.12, 0.12, PLANK);
          B(x - 0.32, g + 0.17, z + sz, 0.2, 0.02, 0.16, sz < 0.1 ? AWNING_A : AWNING_B);
          B(x - 0.34, g + 0.13, z + sz + 0.04, 0.1, 0.03, 0.03, sz < 0.1 ? rgb('#d8a040') : rgb('#a83a3a'));
        }
        // The maypole, its ribbons spinning round, and a ring of children dancing.
        B(x + 0.12, g + 0.3, z + 0.12, 0.03, 0.6, 0.03, rgb('#f4efe2'));
        B(x + 0.12, g + 0.6, z + 0.12, 0.08, 0.04, 0.08, CROP_GREEN);
        for (let k = 0; k < 6; k++) {
          const a = t * 0.8 + (k / 6) * Math.PI * 2;
          B(x + 0.12 + Math.cos(a) * 0.1, g + 0.42, z + 0.12 + Math.sin(a) * 0.1, 0.012, 0.3, 0.012, stripes[k % 4]);
          const cx = x + 0.12 + Math.cos(a) * 0.2;
          const cz = z + 0.12 + Math.sin(a) * 0.2;
          B(cx, g + 0.04, cz, 0.035, 0.08, 0.035, stripes[(k + 1) % 4]);
          B(cx, g + 0.1, cz, 0.03, 0.03, 0.03, rgb('#e0b48a'));
        }
        // Bunting strung from the pole to the tents.
        for (let k = 0; k < 5; k++) B(x + 0.12 - k * 0.08, g + 0.5 - k * 0.04, z + 0.12 - k * 0.08, 0.03, 0.03, 0.005, stripes[k % 4]);
        break;
      }
      case 'tourney': {
        // The lists: a long tilt barrier, a fence round the field, and striped pavilions.
        for (const [ox, oz, w, d] of [[0, -0.44, 0.9, 0.03], [0, 0.44, 0.9, 0.03], [-0.44, 0, 0.03, 0.9], [0.44, 0, 0.03, 0.9]] as [number, number, number, number][]) b.box(x + ox, g + 0.07, z + oz, w, 0.04, d, PLANK);
        b.box(x, g + 0.08, z, 0.7, 0.1, 0.03, flag);
        for (let k = 0; k < 2; k++) {
          const px = x + (k ? 0.32 : -0.32);
          b.box(px, g + 0.12, z + 0.3, 0.16, 0.24, 0.16, k ? flag : rgb('#e8e2d6'));
          b.box(px, g + 0.28, z + 0.3, 0.06, 0.1, 0.06, k ? rgb('#e8e2d6') : flag);
          b.box(px, g + 0.4, z + 0.3, 0.015, 0.16, 0.015, POLE);
        }
        break;
      }
      default:
        house(x, z, 0.44, 0.36, 0.26, WALL, THATCH);
    }
    if (level > 1) b.box(x + 0.4, g + 0.02, z + 0.4, 0.08, 0.04, 0.08, GOLD);
  }

  /** A farm field: furrowed earth with rows of crop, green early in the year and gold by harvest. */
  private addField(x: number, z: number, i: number): void {
    const b = this.cubes;
    const g = this.groundAt(x, z);
    const month = this.month;
    const ripe = month >= 6 && month <= 9;
    const bare = month <= 1 || month >= 11;
    const crop = ripe ? CROP_GOLD : CROP_GREEN;
    const across = i % 2 === 0;
    b.box(x, g + 0.008, z, 0.94, 0.016, 0.94, FURROW);
    for (let r = 0; r < 6; r++) {
      const o = -0.39 + r * 0.156;
      if (bare) {
        b.box(across ? x + o : x, g + 0.022, across ? z : z + o, across ? 0.05 : 0.86, 0.014, across ? 0.86 : 0.05, LOG_DARK);
        continue;
      }
      const h = ripe ? 0.09 : 0.05 + (month % 6) * 0.006;
      b.box(across ? x + o : x, g + 0.016 + h / 2, across ? z : z + o, across ? 0.08 : 0.86, h, across ? 0.86 : 0.08, crop);
    }
    // A post at one corner marks the field.
    b.box(x - 0.45, g + 0.08, z - 0.45, 0.03, 0.16, 0.03, POLE);
  }

  /** A post mill: a round stone base, a timber body, and four sails that turn. */
  private addWindmill(x: number, g: number, z: number): void {
    const b = this.cubes;
    // Base: a stepped stone drum.
    b.box(x, g + 0.08, z, 0.34, 0.16, 0.34, STONE);
    b.box(x, g + 0.08, z, 0.26, 0.16, 0.4, STONE);
    b.box(x, g + 0.08, z, 0.4, 0.16, 0.26, STONE);
    // Body: a tall plastered tower with a door and a window.
    b.box(x, g + 0.42, z, 0.28, 0.52, 0.28, MILL_WALL);
    b.box(x, g + 0.42, z, 0.3, 0.04, 0.3, TIMBER);
    b.box(x + 0.141, g + 0.24, z, 0.01, 0.16, 0.09, DOOR);
    b.box(x + 0.141, g + 0.52, z, 0.01, 0.07, 0.06, WINDOW);
    // Cap: a pointed roof.
    b.box(x, g + 0.72, z, 0.32, 0.08, 0.32, SHINGLE);
    b.box(x, g + 0.79, z, 0.22, 0.07, 0.22, SHINGLE_DARK);
    b.box(x, g + 0.85, z, 0.1, 0.05, 0.1, SHINGLE);
    // Sails turn about an axle that points out of the front (local x).
    const spin = this.walkSpeed > 0 ? performance.now() / 900 : 0.4;
    const hubY = 0.62;
    b.box(x + 0.18, g + hubY, z, 0.1, 0.04, 0.04, LOG_DARK);
    b.part(x, g, z, 0, 1, 0.23, hubY, 0, 0, hubY, 0, 0, 0.04, 0.06, 0.06, LOG_DARK);
    for (let k = 0; k < 4; k++) {
      const a = spin + (k * Math.PI) / 2;
      // The arm, then the cloth beside it.
      b.part(x, g, z, 0, 1, 0.24, hubY + 0.27, 0, a, hubY, 0, 0, 0.02, 0.52, 0.025, LOG_DARK);
      b.part(x, g, z, 0, 1, 0.245, hubY + 0.3, 0.07, a, hubY, 0, 0, 0.012, 0.42, 0.12, SAIL);
    }
  }

  /** A fenced pasture with a trough and a shelter; the tamed herd grazes in it. */
  private addPasture(x: number, g: number, z: number): void {
    const b = this.cubes;
    const R = 0.95;
    const posts = 10;
    for (let side = 0; side < 4; side++) {
      for (let i = 0; i <= posts; i++) {
        const f = -R + (2 * R * i) / posts;
        const [px, pz] = side === 0 ? [x + f, z - R] : side === 1 ? [x + f, z + R] : side === 2 ? [x - R, z + f] : [x + R, z + f];
        if (side === 1 && Math.abs(f) < 0.2) continue; // the gate
        b.box(px, this.groundAt(px, pz) + 0.07, pz, 0.03, 0.14, 0.03, POLE);
      }
      // Two rails along each side.
      const horiz = side < 2;
      const [cx, cz] = side === 0 ? [x, z - R] : side === 1 ? [x, z + R] : side === 2 ? [x - R, z] : [x + R, z];
      for (const h of [0.06, 0.12]) {
        if (side === 1) {
          b.box(x - R / 2 - 0.1, g + h, cz, R - 0.2, 0.015, 0.015, LOG);
          b.box(x + R / 2 + 0.1, g + h, cz, R - 0.2, 0.015, 0.015, LOG);
        } else b.box(cx, g + h, cz, horiz ? 2 * R : 0.015, 0.015, horiz ? 0.015 : 2 * R, LOG);
      }
    }
    // Water trough and a lean-to shelter.
    b.box(x - 0.5, g + 0.04, z + 0.55, 0.3, 0.08, 0.1, PLANK_DARK);
    b.box(x - 0.5, g + 0.075, z + 0.55, 0.24, 0.01, 0.06, rgb('#4a7fa8'));
    b.box(x + 0.55, g + 0.1, z - 0.62, 0.03, 0.2, 0.03, POLE);
    b.box(x + 0.75, g + 0.1, z - 0.62, 0.03, 0.2, 0.03, POLE);
    b.box(x + 0.65, g + 0.21, z - 0.74, 0.3, 0.03, 0.3, THATCH);
  }

  /** A granary on stone stilts, so rats can't get at the grain. */
  private addGranary(x0: number, g: number, z0: number, sc = 1): void {
    const b = this.cubes;
    // Drawn at a scale about its own centre.
    const x = x0;
    const z = z0;
    const B = { box: (px: number, py: number, pz: number, sx: number, sy: number, sz: number, c: [number, number, number]) => b.box(x + (px - x) * sc, g + (py - g) * sc, z + (pz - z) * sc, sx * sc, sy * sc, sz * sc, c) };
    for (const [ox, oz] of [[-0.13, -0.13], [0.13, -0.13], [-0.13, 0.13], [0.13, 0.13]]) {
      B.box(x + ox, g + 0.05, z + oz, 0.06, 0.1, 0.06, STONE);
      B.box(x + ox, g + 0.105, z + oz, 0.1, 0.02, 0.1, STONE_LIGHT);
    }
    B.box(x, g + 0.125, z, 0.38, 0.03, 0.38, PLANK_DARK);
    B.box(x, g + 0.26, z, 0.32, 0.24, 0.32, CLAY);
    for (const oy of [0.18, 0.34]) B.box(x, g + oy, z, 0.33, 0.02, 0.33, TIMBER);
    B.box(x, g + 0.25, z + 0.161, 0.08, 0.12, 0.01, DOOR);
    B.box(x, g + 0.42, z, 0.4, 0.07, 0.4, THATCH);
    B.box(x, g + 0.48, z, 0.28, 0.06, 0.28, THATCH_DARK);
    B.box(x, g + 0.53, z, 0.14, 0.05, 0.14, THATCH);
    // Sacks waiting by the steps.
    B.box(x + 0.12, g + 0.04, z + 0.26, 0.08, 0.08, 0.07, ROPE);
    B.box(x + 0.02, g + 0.035, z + 0.28, 0.07, 0.07, 0.07, LOG_END);
  }

  /** Market stalls round the square: striped awnings over tables of goods. */
  private addMarket(x: number, g: number, z: number, vil: Village, level: number): void {
    const b = this.cubes;
    const goods = [CROP_GOLD, rgb('#c0392b'), LOG_END, STONE_LIGHT, rgb('#5d8a3a'), CLAY];
    const stalls = 1 + level;
    for (let k = 0; k < stalls; k++) {
      const sx = x - 0.28 + k * (0.56 / Math.max(1, stalls - 1));
      const sz = z + (k % 2 ? 0.12 : -0.12);
      for (const [ox, oz] of [[-0.09, -0.07], [0.09, -0.07], [-0.09, 0.07], [0.09, 0.07]]) b.box(sx + ox, g + 0.11, sz + oz, 0.02, 0.22, 0.02, POLE);
      b.box(sx, g + 0.09, sz, 0.2, 0.025, 0.16, PLANK);
      for (let j = 0; j < 3; j++) b.box(sx - 0.06 + j * 0.06, g + 0.12, sz, 0.045, 0.035, 0.05, goods[(k * 3 + j + vil.id) % goods.length]);
      for (let j = 0; j < 4; j++) b.box(sx - 0.075 + j * 0.05, g + 0.235, sz, 0.05, 0.02, 0.2, j % 2 ? AWNING_B : AWNING_A);
    }
  }

  /** A storehouse: a long barn on a stone footing, one bay longer for each size. */
  private addStorehouse(x: number, g: number, z: number, level: number): void {
    const b = this.cubes;
    const len = 0.3 + 0.18 * level;
    b.box(x, g + 0.03, z, len + 0.04, 0.06, 0.36, STONE);
    b.box(x, g + 0.17, z, len, 0.22, 0.32, PLANK);
    for (let k = 0; k <= level; k++) b.box(x - len / 2 + (k * len) / level, g + 0.17, z + 0.161, 0.03, 0.22, 0.01, TIMBER);
    b.box(x, g + 0.14, z + 0.162, 0.12, 0.16, 0.01, DOOR);
    b.box(x, g + 0.31, z - 0.08, len + 0.06, 0.05, 0.22, SHINGLE);
    b.box(x, g + 0.31, z + 0.08, len + 0.06, 0.05, 0.22, SHINGLE_DARK);
    b.box(x, g + 0.36, z, len + 0.06, 0.04, 0.08, SHINGLE);
    // Crates and a barrel by the door.
    b.box(x + len / 2 - 0.05, g + 0.04, z + 0.25, 0.08, 0.08, 0.08, PLANK_DARK);
    b.box(x - len / 2 + 0.06, g + 0.05, z + 0.25, 0.07, 0.1, 0.07, LOG);
  }

  /** A building going up: a timber frame that rises with the work done, and a heap of materials. */
  private addScaffold(x: number, g: number, z: number, done: number): void {
    const b = this.cubes;
    const h = 0.1 + Math.min(1, done) * 0.35;
    for (const [ox, oz] of [[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15]]) b.box(x + ox, g + h / 2, z + oz, 0.03, h, 0.03, POLE);
    b.box(x, g + h, z - 0.15, 0.34, 0.025, 0.025, POLE);
    b.box(x, g + h, z + 0.15, 0.34, 0.025, 0.025, POLE);
    b.box(x - 0.15, g + h, z, 0.025, 0.025, 0.34, POLE);
    b.box(x + 0.15, g + h, z, 0.025, 0.025, 0.34, POLE);
    if (done > 0.5) b.box(x, g + h * 0.5, z - 0.15, 0.3, 0.02, 0.02, POLE, 0.6);
    b.box(x + 0.3, g + 0.03, z + 0.22, 0.16, 0.06, 0.1, LOG);
    b.box(x + 0.3, g + 0.08, z + 0.22, 0.12, 0.04, 0.08, LOG_DARK);
    b.box(x + 0.26, g + 0.04, z + 0.34, 0.1, 0.08, 0.1, STONE_LIGHT);
  }

  /** A log cabin, a stack of logs and a chopping block. */
  /** Logging and mining camps away from home, their workers, any palisade round them, and scouts out searching. */
  private addOutposts(sim: Sim): void {
    const t = performance.now() / 1000;
    for (const p of sim.outposts.outposts) {
      const x = p.x + 0.5;
      const z = p.y + 0.5;
      if (!this.onScreen(x, z)) continue;
      const g = this.groundAt(x, z);
      const color = sim.civ(p.civId)?.color ?? BAND_COLOR;
      if (p.kind === 'wood') this.addCamp(x + 0.2, g, z - 0.2);
      else if (p.kind === 'stone') this.addQuarry(x - 0.2, g, z + 0.2);
      else this.addMine(x - 0.2, g, z + 0.2, p.kind);
      // A tent for the workers, and a little flag in the village colour.
      this.cubes.box(x - 0.35, g + 0.1, z - 0.3, 0.3, 0.2, 0.24, TENT);
      this.cubes.box(x - 0.35, g + 0.22, z - 0.3, 0.06, 0.06, 0.26, TENT_DARK);
      this.cubes.box(x + 0.4, g + 0.3, z + 0.4, 0.025, 0.6, 0.025, LOG_DARK);
      this.cubes.box(x + 0.48, g + 0.52, z + 0.4, 0.14, 0.1, 0.015, rgb(color));
      // Workers at it.
      const n = Math.min(3, Math.max(1, Math.round(p.workers / 2)));
      for (let k = 0; k < n; k++) {
        const a = k * 2.1 + p.id;
        const wx = x + Math.cos(a) * 0.3;
        const wz = z + Math.sin(a) * 0.3;
        addFigure(this.cubes, wx, this.groundAt(wx, wz), wz, a + Math.PI, this.figSize('woodcutter'), color, {
          role: p.kind === 'wood' ? 'woodcutter' : 'miner',
          moving: false,
          phase: t * 6 + k,
          working: this.walkSpeed > 0,
          carrying: null,
        });
      }
      // A palisade round the camp.
      if (p.walled) {
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          if (k === 4) continue; // the way in
          const px = x + Math.cos(a) * 0.62;
          const pz = z + Math.sin(a) * 0.62;
          this.cubes.box(px, g + 0.22, pz, 0.12, 0.44 + (k % 3) * 0.04, 0.12, k % 2 ? LOG : LOG_DARK);
        }
      }
    }
    for (const s of sim.outposts.scouts) {
      if (!this.onScreen(s.x, s.y)) continue;
      const color = sim.civ(s.civId)?.color ?? BAND_COLOR;
      const next = s.path[0];
      const yaw = next ? Math.atan2(next.x + 0.5 - s.x, next.y + 0.5 - s.y) : 0;
      for (let k = 0; k < 3; k++) {
        const ox = Math.sin(yaw) * -k * 0.22 + Math.cos(yaw) * (k % 2 ? 0.1 : -0.1);
        const oz = Math.cos(yaw) * -k * 0.22 - Math.sin(yaw) * (k % 2 ? 0.1 : -0.1);
        addFigure(this.cubes, s.x + ox, this.groundAt(s.x + ox, s.y + oz), s.y + oz, yaw, this.figSize('wanderer'), color, { role: 'wanderer', moving: this.walkSpeed > 0, phase: t * 7 + k });
      }
    }
    // Frontier forts: a walled compound. A broad keep in the middle with the nation's flag on its tower, a gatehouse,
    // corner towers, a wall-walk behind the walls, a barracks and a storehouse, and the garrison's tents in rows.
    // The more soldiers stationed there, the wider it is drawn and the more tents fill it. Timber at first; once the
    // masons have been at work, stone, stretch by stretch.
    for (const f of sim.strongholds.forts) {
      if (!this.onScreen(f.x, f.y)) continue;
      this.addStronghold(sim, f, t);
    }
    // Spies: lone hooded figures on the roads (out of sight while they take ship).
    const fr = this.tickFraction;
    for (const m of sim.spies.missions) {
      const [x, y] = alongTrail(m.prevX, m.prevY, m as never, fr);
      if (!this.onScreen(x, y)) continue;
      if (!walkable(sim.world, Math.floor(x), Math.floor(y))) continue;
      const [ax, ay] = alongTrail(m.prevX, m.prevY, m as never, Math.min(1, fr + 0.02));
      const moving = (m.x !== m.prevX || m.y !== m.prevY) && this.walkSpeed > 0;
      const yaw = ax !== x || ay !== y ? Math.atan2(ax - x, ay - y) : Math.atan2(m.x - m.prevX, m.y - m.prevY);
      addFigure(this.cubes, x, this.groundAt(x, y), y, yaw, this.figSize('wanderer'), sim.civ(m.civId)?.color ?? BAND_COLOR, { role: 'spy', moving, phase: t * 7 + m.id });
    }
  }

  private addStronghold(sim: Sim, f: { id: number; x: number; y: number; civId: number; garrison: number; built: number; stone?: number }, t: number): void {
    const b = this.cubes;
    const g = this.groundAt(f.x, f.y);
    const color = sim.civ(f.civId)?.color ?? BAND_COLOR;
    const flag = rgb(color);
    const men = Math.max(0, f.garrison);
    const R = fortRadius(men);
    const done = f.built >= 1;
    const up = Math.max(0.15, Math.min(1, f.built));
    const stoneShare = f.stone ?? 0;
    const allStone = stoneShare >= 1;
    const wallH = (allStone ? 0.72 : 0.6) * up;
    // The walls: four sides, each in segments; a stretch is stone once the masons have reached it.
    const seg = 0.5;
    const n = Math.max(4, Math.round((2 * R) / seg));
    for (let side = 0; side < 4; side++) {
      for (let k = 0; k < n; k++) {
        const o = -R + (k + 0.5) * ((2 * R) / n);
        const len = (2 * R) / n + 0.02;
        // The gate: a gap in the middle of the east wall.
        if (side === 3 && Math.abs(o) < 0.45) continue;
        const stone = (side + (k + 0.5) / n) / 4 < stoneShare;
        const [px, pz, w, d] = side === 0 ? [f.x + o, f.y - R, len, 0.2] : side === 1 ? [f.x + o, f.y + R, len, 0.2] : side === 2 ? [f.x - R, f.y + o, 0.2, len] : [f.x + R, f.y + o, 0.2, len];
        const h = stone ? wallH * 1.08 : wallH;
        b.box(px, g + h / 2, pz, stone ? w + 0.04 : w, h, stone ? d + 0.06 : d, stone ? (k % 2 ? STONE : STONE_DARK) : k % 2 ? LOG : LOG_DARK);
        if (!done) continue;
        if (stone) {
          // Battlements.
          b.box(px, g + h + 0.06, pz, side < 2 ? len * 0.45 : 0.24, 0.12, side < 2 ? 0.24 : len * 0.45, STONE_LIGHT);
        } else {
          // Sharpened stake tips along the top.
          for (const q of [-0.3, 0, 0.3]) {
            const qx = side < 2 ? px + q * len : px;
            const qz = side < 2 ? pz : pz + q * len;
            b.box(qx, g + h + 0.05, qz, 0.09, 0.1, 0.09, LOG_DARK, 0.785);
          }
        }
        // The wall-walk behind it, where the archers stand.
        const ix = side === 2 ? 0.17 : side === 3 ? -0.17 : 0;
        const iz = side === 0 ? 0.17 : side === 1 ? -0.17 : 0;
        b.box(px + ix, g + h * 0.72, pz + iz, side < 2 ? len : 0.16, 0.04, side < 2 ? 0.16 : len, PLANK_DARK);
      }
    }
    // Corner towers.
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const tx = f.x + sx * R;
      const tz = f.y + sz * R;
      const th = (allStone ? 1.15 : 0.95) * up;
      const tw = allStone ? 0.5 : 0.42;
      b.box(tx, g + th / 2, tz, tw, th, tw, allStone ? STONE_DARK : LOG_DARK);
      if (!done) continue;
      if (allStone) {
        b.box(tx, g + th + 0.03, tz, tw + 0.08, 0.06, tw + 0.08, STONE);
        for (const [mx, mz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.box(tx + mx * tw * 0.42, g + th + 0.12, tz + mz * tw * 0.42, 0.1, 0.12, 0.1, STONE_LIGHT);
      } else {
        // A timber tower with a little shingled roof.
        b.box(tx, g + th + 0.02, tz, tw + 0.1, 0.05, tw + 0.1, PLANK);
        for (const [mx, mz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.box(tx + mx * tw * 0.45, g + th + 0.12, tz + mz * tw * 0.45, 0.05, 0.18, 0.05, LOG_DARK);
        for (let r = 0; r < 3; r++) b.box(tx, g + th + 0.24 + r * 0.06, tz, tw + 0.12 - r * 0.17, 0.06, tw + 0.12 - r * 0.17, r % 2 ? PLANK_DARK : PLANK);
      }
    }
    // The gatehouse: two towers flanking the gate on the east wall, a beam (or arch) over it, and the gates open.
    {
      const gx = f.x + R;
      const gh = (allStone ? 1.05 : 0.9) * up;
      for (const s of [-1, 1]) {
        b.box(gx, g + gh / 2, f.y + s * 0.5, 0.42, gh, 0.32, allStone ? STONE_DARK : LOG_DARK);
        if (done) b.box(gx, g + gh + 0.05, f.y + s * 0.5, 0.48, 0.1, 0.38, allStone ? STONE_LIGHT : PLANK);
      }
      if (done) {
        b.box(gx, g + gh * 0.78, f.y, 0.36, gh * 0.3, 0.7, allStone ? STONE : LOG);
        b.box(gx + 0.12, g + 0.22, f.y - 0.3, 0.22, 0.4, 0.04, DOOR, 0.6);
        b.box(gx + 0.12, g + 0.22, f.y + 0.3, 0.22, 0.4, 0.04, DOOR, -0.6);
        b.box(gx, g + gh + 0.4, f.y, 0.03, 0.6, 0.03, LOG_DARK);
        b.box(gx, g + gh + 0.6, f.y + 0.13, 0.02, 0.16, 0.24, flag);
      }
    }
    // The keep: a broad two-storey hall on a stone footing, with a tower at one corner flying the flag.
    {
      const kw = 1.25;
      const kd = 0.95;
      const kh = 0.75 * up;
      b.box(f.x, g + 0.06, f.y, kw + 0.12, 0.12, kd + 0.12, STONE_DARK);
      if (allStone) b.box(f.x, g + 0.12 + kh / 2, f.y, kw, kh, kd, STONE);
      else {
        const rows = Math.max(1, Math.round(kh / 0.1));
        for (let r = 0; r < rows; r++) {
          const y = g + 0.17 + r * 0.1;
          const c = r % 2 ? LOG : LOG_DARK;
          b.box(f.x, y, f.y - kd / 2, kw, 0.1, 0.08, c);
          b.box(f.x, y, f.y + kd / 2, kw, 0.1, 0.08, c);
          b.box(f.x - kw / 2, y, f.y, 0.08, 0.1, kd, c);
          b.box(f.x + kw / 2, y, f.y, 0.08, 0.1, kd, c);
        }
        b.box(f.x, g + 0.12 + kh / 2, f.y, kw - 0.1, kh, kd - 0.1, PLANK_DARK);
      }
      if (done) {
        const top = g + 0.12 + kh;
        if (allStone) {
          b.box(f.x, top + 0.03, f.y, kw + 0.06, 0.06, kd + 0.06, STONE_DARK);
          for (let i = -2; i <= 2; i++) {
            b.box(f.x + i * kw * 0.2, top + 0.12, f.y - kd / 2, 0.1, 0.12, 0.1, STONE_LIGHT);
            b.box(f.x + i * kw * 0.2, top + 0.12, f.y + kd / 2, 0.1, 0.12, 0.1, STONE_LIGHT);
          }
        } else {
          // A pitched shingle roof, stepped.
          for (let r = 0; r < 4; r++) b.box(f.x, top + 0.04 + r * 0.07, f.y, kw + 0.12, 0.07, kd + 0.12 - r * 0.28, r % 2 ? PLANK_DARK : PLANK);
        }
        // Door and windows.
        b.box(f.x + kw / 2 + 0.03, g + 0.3, f.y, 0.02, 0.3, 0.18, DOOR);
        for (const wz of [-0.28, 0.28]) b.box(f.x + kw / 2 + 0.03, g + 0.62 * up + 0.1, f.y + wz, 0.02, 0.1, 0.08, DOOR);
        // The tower.
        const tx = f.x - kw / 2 + 0.2;
        const tz = f.y - kd / 2 + 0.2;
        const th = kh + 0.65;
        b.box(tx, g + 0.12 + th / 2, tz, 0.44, th, 0.44, allStone ? STONE_DARK : LOG_DARK);
        const tt = g + 0.12 + th;
        b.box(tx, tt + 0.03, tz, 0.52, 0.06, 0.52, allStone ? STONE : PLANK);
        for (const [mx, mz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.box(tx + mx * 0.21, tt + 0.12, tz + mz * 0.21, 0.08, 0.12, 0.08, allStone ? STONE_LIGHT : LOG_DARK);
        b.box(tx, tt + 0.45, tz, 0.03, 0.85, 0.03, LOG_DARK);
        const wave = Math.sin(t * 3 + f.id) * 0.04;
        b.box(tx + 0.17, tt + 0.74, tz, 0.3, 0.2, 0.02, flag, wave);
        if (men > 0) addFigure(b, tx + 0.08, tt + 0.06, tz + 0.08, t * 0.3 + f.id, this.figSize('soldier'), color, { role: 'archer', moving: false, phase: f.id });
      }
    }
    if (!done) return;
    // A barracks along the north wall and a storehouse along the west wall: long timber halls with shingled roofs.
    const hall = (x: number, z: number, w: number, d: number): void => {
      b.box(x, g + 0.16, z, w, 0.32, d, LOG);
      b.box(x, g + 0.16, z, w + 0.02, 0.06, d + 0.02, LOG_DARK);
      for (let r = 0; r < 3; r++) b.box(x, g + 0.35 + r * 0.06, z, w + 0.08 - (w < d ? r * (w / 3) : 0), 0.06, d + 0.08 - (w >= d ? r * (d / 3) : 0), r % 2 ? PLANK_DARK : PLANK);
    };
    const bl = Math.max(1.2, 2 * R - 2.0);
    hall(f.x - 0.3, f.y - R + 0.5, bl, 0.5);
    if (R >= 2.4) hall(f.x - R + 0.5, f.y + 0.5, 0.5, Math.max(0.9, R - 1.0));
    // A well and a haystack by the keep.
    b.box(f.x + 0.95, g + 0.08, f.y + 0.75, 0.22, 0.16, 0.22, STONE);
    b.box(f.x + 0.95, g + 0.3, f.y + 0.75, 0.26, 0.04, 0.04, LOG_DARK);
    b.box(f.x - 0.95, g + 0.12, f.y - 0.05, 0.26, 0.24, 0.22, THATCH);
    // The garrison's tents, in rows across the yard south of the keep: one for each soldier.
    const x0 = f.x - R + (R >= 2.4 ? 1.05 : 0.5);
    const x1 = f.x + R - 0.85;
    const z0 = f.y + 0.85;
    const z1 = f.y + R - 0.35;
    let k = 0;
    for (let z = z0; z <= z1 && k < men; z += 0.5) {
      for (let x = x0; x <= x1 && k < men; x += 0.52) {
        const c = k % 2 ? TENT : TENT_DARK;
        b.box(x, g + 0.09, z, 0.36, 0.18, 0.3, c);
        b.box(x, g + 0.21, z, 0.24, 0.07, 0.32, c);
        b.box(x, g + 0.27, z, 0.08, 0.05, 0.34, TENT_DARK);
        k++;
      }
    }
    // Soldiers on the walls and in the yard.
    const archers = Math.min(4, men);
    for (let i = 0; i < archers; i++) {
      const side = (i + f.id) % 4;
      const o = ((i * 0.37 + f.id * 0.13) % 1) * 1.6 - 0.8;
      const h = wallH * 0.72 + 0.02;
      const [px, pz] = side === 0 ? [f.x + o, f.y - R + 0.17] : side === 1 ? [f.x + o, f.y + R - 0.17] : side === 2 ? [f.x - R + 0.17, f.y + o] : [f.x + R - 0.17, f.y + o + (o > 0 ? 0.5 : -0.5)];
      const yaw = side === 0 ? Math.PI : side === 1 ? 0 : side === 2 ? -Math.PI / 2 : Math.PI / 2;
      addFigure(b, px, g + h, pz, yaw, this.figSize('soldier'), color, { role: 'archer', moving: false, phase: f.id + i });
    }
    // Patrols: pairs of the garrison walking a wide loop round the fort, watching the country.
    if (men >= 3) {
      const pairs = Math.min(2, Math.floor(men / 3));
      for (let p = 0; p < pairs; p++) {
        const a = (t * 0.15 + p * Math.PI + f.id) % (Math.PI * 2);
        const pr = R + 3.5;
        for (let q = 0; q < 2; q++) {
          const aa = a - q * 0.12;
          const px = f.x + Math.cos(aa) * pr;
          const pz = f.y + Math.sin(aa) * pr;
          if (!walkable(sim.world, Math.floor(px), Math.floor(pz))) continue;
          const yaw = Math.atan2(-Math.sin(aa), Math.cos(aa));
          addFigure(b, px, this.groundAt(px, pz), pz, yaw, this.figSize('soldier'), color, { role: q ? 'archer' : 'soldier', moving: this.walkSpeed > 0, phase: t * 7 + q + p });
        }
      }
    }
  }

  private addCamp(x: number, g: number, z: number): void {
    const b = this.cubes;
    // Cabin walls of stacked logs, a plank roof.
    for (let r = 0; r < 4; r++) {
      const y = g + 0.04 + r * 0.07;
      const c = r % 2 ? LOG : LOG_DARK;
      b.box(x, y, z - 0.14, 0.42, 0.07, 0.06, c);
      b.box(x, y, z + 0.14, 0.42, 0.07, 0.06, c);
      b.box(x - 0.18, y, z, 0.06, 0.07, 0.34, c);
      b.box(x + 0.18, y, z, 0.06, 0.07, 0.34, c);
    }
    b.box(x, g + 0.33, z - 0.08, 0.5, 0.05, 0.24, PLANK, 0);
    b.box(x, g + 0.33, z + 0.08, 0.5, 0.05, 0.24, PLANK_DARK, 0);
    b.box(x, g + 0.37, z, 0.52, 0.04, 0.06, LOG_DARK);
    b.box(x + 0.18, g + 0.1, z + 0.17, 0.08, 0.16, 0.02, DOOR);
    // Log pile: three, two, one.
    const lx = x - 0.05;
    const lz = z + 0.36;
    for (const [ox, oy] of [[-0.09, 0], [0, 0], [0.09, 0], [-0.045, 1], [0.045, 1], [0, 2]]) b.box(lx + ox, g + 0.045 + oy * 0.08, lz, 0.08, 0.08, 0.36, oy === 1 ? LOG_DARK : LOG);
    for (const [ox, oy] of [[-0.09, 0], [0, 0], [0.09, 0], [-0.045, 1], [0.045, 1], [0, 2]]) b.box(lx + ox, g + 0.045 + oy * 0.08, lz + 0.181, 0.06, 0.06, 0.005, LOG_END);
    // Chopping block with an axe in it.
    b.box(x + 0.32, g + 0.06, z + 0.3, 0.12, 0.12, 0.12, LOG);
    b.box(x + 0.32, g + 0.125, z + 0.3, 0.1, 0.01, 0.1, LOG_END);
    b.box(x + 0.34, g + 0.2, z + 0.3, 0.025, 0.18, 0.025, POLE, 0.3);
  }

  /** A stone-cutters' yard: squared blocks, a lifting frame and a cart. */
  private addQuarry(x: number, g: number, z: number): void {
    const b = this.cubes;
    for (const [ox, oz, oy] of [[0, 0, 0], [0.13, 0, 0], [0, 0.13, 0], [0.13, 0.13, 0], [0.065, 0.065, 1]]) b.box(x + ox, g + 0.055 + oy * 0.11, z + oz, 0.12, 0.11, 0.12, oy ? STONE_LIGHT : STONE);
    // A wooden lifting frame: two legs, a beam, a rope and a hanging block.
    const fx = x + 0.45;
    b.box(fx - 0.15, g + 0.28, z, 0.04, 0.56, 0.04, POLE);
    b.box(fx + 0.15, g + 0.28, z, 0.04, 0.56, 0.04, POLE);
    b.box(fx, g + 0.57, z, 0.38, 0.04, 0.05, POLE);
    b.box(fx, g + 0.44, z, 0.01, 0.24, 0.01, ROPE);
    b.box(fx, g + 0.29, z, 0.1, 0.08, 0.1, STONE_LIGHT);
    this.addCart(x + 0.2, g, z - 0.3, STONE_LIGHT);
  }

  /** A mine mouth framed in timber, an ore heap and a cart. */
  private addMine(x: number, g: number, z: number, kind: 'iron' | 'gold' | 'silver' | 'copper' | 'coal'): void {
    const b = this.cubes;
    // Rock mound with a dark opening in front.
    b.box(x, g + 0.18, z, 0.5, 0.36, 0.36, STONE_DARK);
    b.box(x, g + 0.4, z - 0.02, 0.36, 0.1, 0.28, STONE);
    b.box(x, g + 0.12, z + 0.181, 0.2, 0.24, 0.01, PIT);
    b.box(x - 0.12, g + 0.13, z + 0.19, 0.04, 0.26, 0.04, POLE);
    b.box(x + 0.12, g + 0.13, z + 0.19, 0.04, 0.26, 0.04, POLE);
    b.box(x, g + 0.27, z + 0.19, 0.3, 0.04, 0.05, POLE);
    // A lantern by the door.
    b.box(x + 0.16, g + 0.22, z + 0.22, 0.04, 0.05, 0.04, FIRE_YELLOW);
    // Rails out of the mine, and a heap of ore.
    for (let i = 0; i < 4; i++) b.box(x, g + 0.01, z + 0.25 + i * 0.1, 0.16, 0.015, 0.025, POLE);
    b.box(x - 0.05, g + 0.015, z + 0.4, 0.015, 0.012, 0.36, IRON);
    b.box(x + 0.05, g + 0.015, z + 0.4, 0.015, 0.012, 0.36, IRON);
    const ore = ORE_COLOR[kind];
    b.box(x + 0.36, g + 0.05, z + 0.25, 0.2, 0.1, 0.18, STONE_DARK);
    b.box(x + 0.34, g + 0.12, z + 0.24, 0.1, 0.06, 0.1, ore);
    b.box(x + 0.4, g + 0.1, z + 0.3, 0.07, 0.05, 0.07, ore);
    this.addCart(x, g, z + 0.5, ore);
  }

  /** A little hand cart with a load. */
  private addCart(x: number, g: number, z: number, load: [number, number, number]): void {
    const b = this.cubes;
    b.box(x, g + 0.1, z, 0.18, 0.08, 0.26, PLANK);
    b.box(x, g + 0.15, z, 0.14, 0.04, 0.2, load);
    b.box(x - 0.1, g + 0.06, z - 0.07, 0.02, 0.1, 0.1, LOG_DARK);
    b.box(x + 0.1, g + 0.06, z - 0.07, 0.02, 0.1, 0.1, LOG_DARK);
    b.box(x, g + 0.1, z + 0.18, 0.03, 0.03, 0.14, POLE);
  }

  /** The store yard by the square: piles of wood and stone that grow with the store. */
  private addStoreYard(x: number, g: number, z: number, vil: Village): void {
    const b = this.cubes;
    const r = CONFIG.resources;
    const st = vil.store;
    const fill = (k: Good) => Math.min(1, st[k] / Math.max(1, r.storeBase[k] + vil.population * r.storePerPerson[k]));
    // A low fence around the yard.
    for (const [ox, oz, w, d] of [[0, -0.42, 0.84, 0.03], [-0.42, 0, 0.03, 0.84], [0.42, 0, 0.03, 0.84]] as [number, number, number, number][]) b.box(x + ox, g + 0.07, z + oz, w, 0.05, d, POLE);
    // Wood: up to four rows of logs.
    const wood = Math.ceil(fill('wood') * 4);
    for (let i = 0; i < wood; i++) for (let j = 0; j < 3 - (i % 2); j++) b.box(x - 0.24 + j * 0.08 + (i % 2) * 0.04, g + 0.04 + i * 0.07, z - 0.18, 0.07, 0.07, 0.34, i % 2 ? LOG_DARK : LOG);
    // Stone: a stack of blocks.
    const stone = Math.ceil(fill('stone') * 6);
    for (let i = 0; i < stone; i++) b.box(x + 0.12 + (i % 2) * 0.13, g + 0.05 + Math.floor(i / 2) * 0.1, z - 0.2, 0.12, 0.1, 0.12, i % 3 ? STONE : STONE_LIGHT);
    // Wool bales and a stack of hides at the back.
    const wool = Math.ceil(fill('wool') * 4);
    for (let i = 0; i < wool; i++) b.box(x - 0.3 + (i % 2) * 0.1, g + 0.045 + Math.floor(i / 2) * 0.08, z + 0.02, 0.09, 0.08, 0.12, WARE_COLOR.wool);
    const hides = Math.ceil(fill('leather') * 5);
    for (let i = 0; i < hides; i++) b.box(x + 0.28, g + 0.01 + i * 0.02, z + 0.02, 0.18, 0.018, 0.14, i % 2 ? WARE_COLOR.leather : LOG_END);
    // Metals: small heaps in a row along the front.
    (['iron', 'silver', 'gold'] as const).forEach((k, j) => {
      const f = fill(k);
      if (f <= 0.01) return;
      const h = 0.04 + f * 0.12;
      b.box(x - 0.2 + j * 0.2, g + h / 2, z + 0.2, 0.14, h, 0.14, ORE_COLOR[k]);
    });
  }

  private addVillagers(vil: Village): void {
    const actors = this.actors.actors(vil.id);
    const carriers = this.actors.carriers(vil.id);
    this.circlesDrawn += actors.length + carriers.length;
    for (const c of carriers) if (c.state !== 'home') this.addCarrier(c, vil.color);
    for (const c of this.actors.carts(vil.id)) this.addHaulCart(c, vil.color);
    for (const a of actors) {
      if (a.state === 'atHome') continue;
      this.addActor(a, vil.color, this.moodFace(vil.mood));
    }
  }

  /** A face for the village's mood, or none when figures are too small to show one. */
  private moodFace(mood: number): Mood3D | undefined {
    if (!this.facesShown) return undefined;
    return mood >= CONFIG.people.happyAbove ? 'happy' : mood < CONFIG.people.sadBelow ? 'sad' : 'calm';
  }

  /** Faces are drawn only when figures are big enough on screen to read them. */
  private get facesShown(): boolean {
    return CONFIG.voxel.figureTiles * this.camera.tilePx >= CONFIG.people.facesFromFigurePx;
  }

  /**
   * The town watch: armed townsfolk taking up their spears at the square, walking out through the
   * gate and round the outskirts and work camps in single file, then back in to lay them down.
   */
  private addPatrol(sim: Sim, vil: Village): void {
    const t = performance.now() / 1000;
    const fr = this.tickFraction;
    const s = this.figSize('soldier');
    for (const p of sim.patrols.patrols) {
      if (p.villageId !== vil.id) continue;
      const x = p.prevX + (p.x - p.prevX) * fr;
      const z = p.prevY + (p.y - p.prevY) * fr;
      if (!this.onScreen(x, z)) continue;
      const still = p.phase === 'arming' || p.phase === 'disarming';
      const dx = p.x - p.prevX;
      const dz = p.y - p.prevY;
      const moving = !still && this.walkSpeed > 0 && Math.hypot(dx, dz) > 0.01;
      const yaw = moving ? Math.atan2(dx, dz) : (p.id * 1.7) % (Math.PI * 2);
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      for (let k = 0; k < p.men; k++) {
        // Walking: in single file. At the square: in a little knot, half of them still getting their kit on.
        const px = still ? x + Math.cos(k * 2.1 + p.id) * 0.35 : x - fx * k * 0.32;
        const pz = still ? z + Math.sin(k * 2.1 + p.id) * 0.35 : z - fz * k * 0.32;
        const role = still && k >= p.men / 2 ? 'idle' : k === p.men - 1 && p.men >= 3 ? 'archer' : 'soldier';
        addFigure(this.cubes, px, this.groundAt(px, pz), pz, still ? yaw + k * 1.3 : yaw, s, vil.color, { role, moving, phase: t * 7 + k, female: (p.id * 7 + k * 13) % 10 < 3, hair: HAIR_COLOURS[(p.id * 3 + k) % HAIR_COLOURS.length] });
      }
    }
  }

  /** A haul cart: four wheels, a bed piled with logs or ore, pulled by a villager or a horse. */
  private addHaulCart(c: HaulCart, color: string): void {
    const b = this.cubes;
    const yaw = this.yawFor(c, c.moving ? c.tx - c.x : 0, c.moving ? c.ty - c.y : 0);
    const g = this.groundAt(c.x, c.y);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const sx = Math.cos(yaw);
    const sz = -Math.sin(yaw);
    // The bed and its sides.
    b.box(c.x, g + 0.12, c.y, 0.22, 0.04, 0.36, PLANK, yaw);
    b.box(c.x + sx * 0.11, g + 0.17, c.y + sz * 0.11, 0.02, 0.07, 0.36, PLANK_DARK, yaw);
    b.box(c.x - sx * 0.11, g + 0.17, c.y - sz * 0.11, 0.02, 0.07, 0.36, PLANK_DARK, yaw);
    // Wheels, turning as it rolls (drawn as a spoked square that twists).
    for (const [s, f] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const wx = c.x + sx * 0.13 * s + fx * 0.11 * f;
      const wz = c.y + sz * 0.13 * s + fz * 0.11 * f;
      b.box(wx, g + 0.06, wz, 0.025, 0.12, 0.12, LOG_DARK, yaw);
    }
    // The load: logs laid lengthways, or a heap of stone or ore.
    if (c.full > 0.05) {
      const h = 0.03 + c.full * 0.09;
      if (c.kind === 'wood') {
        for (let k = 0; k < 3; k++) b.box(c.x + sx * (k - 1) * 0.065, g + 0.16 + h / 2, c.y + sz * (k - 1) * 0.065, 0.06, h, 0.38, k % 2 ? LOG_DARK : LOG, yaw);
      } else {
        const col = c.kind === 'stone' ? STONE_LIGHT : ORE_COLOR[c.kind];
        b.box(c.x, g + 0.15 + h / 2, c.y, 0.18, h, 0.3, col, yaw);
      }
    }
    // Shafts out front, and whoever pulls.
    b.box(c.x + fx * 0.28, g + 0.11, c.y + fz * 0.28, 0.14, 0.02, 0.22, POLE, yaw);
    const s = this.figSize('woodcutter');
    const px = c.x + fx * 0.44;
    const pz = c.y + fz * 0.44;
    if (c.horse) {
      addAnimal(this.cubes, c.x + fx * 0.5, this.groundAt(c.x + fx * 0.5, c.y + fz * 0.5), c.y + fz * 0.5, yaw, s * 0.8, 'horse', c.phase, c.moving, false, c.site);
      // The carter walks alongside.
      const cx = c.x + sx * 0.22;
      const cz = c.y + sz * 0.22;
      addFigure(this.cubes, cx, this.groundAt(cx, cz), cz, yaw, s, color, { role: c.kind === 'wood' ? 'woodcutter' : 'miner', moving: c.moving, phase: c.phase + 1 });
    } else {
      addFigure(this.cubes, px, this.groundAt(px, pz), pz, yaw, s, color, { role: c.kind === 'wood' ? 'woodcutter' : 'miner', moving: c.moving, phase: c.phase });
    }
  }

  private addCarrier(c: Carrier, color: string): void {
    const role: Role3D = c.kind === 'wood' ? 'woodcutter' : c.kind === 'hunt' ? 'hunter' : 'miner';
    const yaw = this.yawFor(c, c.moving ? c.tx - c.x : 0, c.moving ? c.ty - c.y : 0);
    addFigure(this.cubes, c.x, this.groundAt(c.x, c.y), c.y, yaw, this.figSize(role), color, {
      role,
      moving: c.moving,
      phase: c.phase,
      working: c.state === 'work' && c.timer > 0,
      carrying: c.carrying,
      ...this.lookOf(c, 0.25),
    });
  }

  /** Each person drawn is a man or a woman, with their own hair colour, picked once and kept. */
  private looks = new WeakMap<object, { female: boolean; hair: [number, number, number] }>();
  private lookOf(key: object, femaleChance: number): { female: boolean; hair: [number, number, number] } {
    let l = this.looks.get(key);
    if (!l) {
      l = { female: Math.random() < femaleChance, hair: HAIR_COLOURS[Math.floor(Math.random() * HAIR_COLOURS.length)] };
      this.looks.set(key, l);
    }
    return l;
  }
  private charLook(sim: Sim, charId: number): { female: boolean; hair: [number, number, number] } {
    const ch = sim.char(charId);
    return { female: ch.sex === 'f', hair: HAIR_COLOURS[charId % HAIR_COLOURS.length] };
  }

  private addActor(a: Actor, color: string, face: Mood3D | undefined): void {
    const role: Role3D = a.child ? 'child' : a.job;
    // Walking: the way they go (to the next waypoint). Standing: toward whoever they're talking to.
    const [wx, wy] = a.path && a.path.length > 0 ? a.path[0] : [a.tx, a.ty];
    const yaw = this.yawFor(a, a.moving ? wx - a.x : a.lookX !== undefined ? a.lookX - a.x : 0, a.moving ? wy - a.y : a.lookY !== undefined ? a.lookY - a.y : 0);
    addFigure(this.cubes, a.x, this.groundAt(a.x, a.y), a.y, yaw, this.figSize(role), color, {
      role,
      moving: a.moving,
      phase: a.phase,
      working: a.state === 'working' && a.timer > 0,
      carrying: a.carrying,
      face,
      ...this.lookOf(a, 0.5),
    });
  }

  private addChiefs(sim: Sim): void {
    const add = (key: string, cx: number, cy: number, color: string, spread: number, chiefId: number, tag: string, crown?: 'gold' | 'silver', town?: Village) => {
      const royal = !key.startsWith('bc');
      const [w] = this.people.walkers(key, 1, spread, royal);
      // Royals at home walk about their capital's streets; a band's chief stays among their people.
      const walk = town ? this.actors.stroll(sim, town, key, this.walkSpeed, [cx, cy]) : null;
      const walking = walk ? walk.moving : this.walkSpeed > 0 && !(w.wait !== undefined && w.wait > 0) && Math.hypot(w.tx - w.ox, w.ty - w.oy) > 0.01;
      const x = walk ? walk.x : cx + w.ox;
      const y = walk ? walk.y : cy + w.oy;
      this.chiefSpots.set(chiefId, { x, y });
      if (!this.onScreen(x, y)) return;
      const g = this.groundAt(x, y);
      const heir = crown === 'silver';
      const s = this.figSize('chief') * (heir ? 0.85 : 1);
      // Ruler's tag highest, the consort's a little lower, the children's lower still, so they don't sit on top of each other.
      this.leaderTags.push({ x, y, h: g + s * (heir ? 1.2 : key.startsWith('q') ? 1.55 : 2.0), text: tag, crown });
      const yaw = walk ? (walk.moving ? Math.atan2(walk.dx, walk.dy) : this.royalPose.get(key)?.yaw ?? 0) : this.yawFor(w, w.tx - w.ox, w.ty - w.oy);
      if (walk) this.royalPose.set(key, { yaw, moving: walk.moving });
      const cap = sim.villages.find((v) => v.x + 0.5 === cx && v.y + 0.5 === cy);
      addFigure(this.cubes, x, g, y, yaw, s, color, { role: 'chief', moving: royal ? walking : this.walkSpeed > 0, phase: performance.now() / 160, face: this.moodFace(cap ? cap.mood : 50), ...this.charLook(sim, chiefId) });
      if (heir) return;
      // A gold square at the chief's feet, to find them in a crowd.
      const r = s * 0.45;
      const t = s * 0.07;
      this.glow.box(x, g + 0.02, y - r, r * 2, 0.03, t, GOLD);
      this.glow.box(x, g + 0.02, y + r, r * 2, 0.03, t, GOLD);
      this.glow.box(x - r, g + 0.02, y, t, 0.03, r * 2, GOLD);
      this.glow.box(x + r, g + 0.02, y, t, 0.03, r * 2, GOLD);
    };
    const inField = new Set(sim.war.soldiers.filter((s) => s.leader !== null).map((s) => s.charId));
    // Royals away on their travels are drawn on the road, not at home.
    const away = (id: number) => inField.has(id) || !!sim.royals.tourOf(id);
    const now = performance.now() / 1000;
    for (const civ of sim.livingCivs()) {
      const cap = sim.village(civ.capitalId);
      if (!cap) continue;
      // At home the royal family keeps to the keep: out in front of its door, or (with no keep yet) the square.
      const [hx, hy] = royalHome(cap);
      if (!away(civ.chiefId)) {
        add('c' + civ.id, hx, hy, civ.color, ROYAL_SPREAD.c, civ.chiefId, ruler(sim.char(civ.chiefId), sim.isRebel(civ.id)), sim.isRebel(civ.id) ? 'silver' : 'gold', cap);
        // Two of the royal guard walk with the ruler about the town.
        const at = this.chiefSpots.get(civ.chiefId);
        const n = Math.min(2, sim.royals.guards(civ));
        if (at) this.addGuards(sim, civ.id, 'home' + civ.id, at.x, at.y, n, this.royalPose.get('c' + civ.id)?.moving ?? false, this.royalPose.get('c' + civ.id)?.yaw ?? 0);
      }
      // The king's queen, or the queen's king, stays beside them.
      if (civ.consortId !== undefined) {
        const q = sim.char(civ.consortId);
        if (q?.alive && !away(q.id)) add('q' + q.id, hx, hy, civ.color, ROYAL_SPREAD.q, q.id, `${q.sex === 'f' ? 'Queen' : 'King'} ${q.name}`, 'gold', cap);
      }
      // The royal children are mostly indoors; now and then they come out to play by the door.
      for (const id of civ.heirIds) {
        const h = sim.char(id);
        if (!h.alive || away(id)) continue;
        if (h.age < CONFIG.chiefs.adultAge && !outToPlay(id, now)) continue;
        add('h' + id, hx, hy, civ.color, ROYAL_SPREAD.h, id, `${h.sex === 'f' ? 'Princess' : 'Prince'} ${h.name}`, 'silver', cap);
      }
    }
    // Royals on their travels, with their escort round them.
    const fr = this.tickFraction;
    for (const t of sim.royals.tours) {
      const civ = sim.civ(t.civId);
      const ch = sim.characters.get(t.charId);
      if (!civ || !ch) continue;
      const [x, y] = alongTrail(t.prevX, t.prevY, t, fr);
      if (!this.onScreen(x, y)) continue;
      const moving = (t.x !== t.prevX || t.y !== t.prevY) && this.walkSpeed > 0;
      const [ax, ay] = alongTrail(t.prevX, t.prevY, t, Math.min(1, fr + 0.02));
      const yaw = moving ? (ax !== x || ay !== y ? Math.atan2(ax - x, ay - y) : Math.atan2(t.x - t.prevX, t.y - t.prevY)) : t.id;
      if (t.bereft) {
        // The royal is gone: only the escort walks home.
        this.addGuards(sim, civ.id, 'tour' + t.id, x, y, t.guards, moving, yaw);
        continue;
      }
      const g = this.groundAt(x, y);
      const heir = civ.heirIds.includes(t.charId);
      const s = this.figSize('chief') * (heir ? 0.85 : 1);
      const title = t.charId === civ.chiefId ? ruler(ch, sim.isRebel(civ.id)) : civ.consortId === ch.id ? `${ch.sex === 'f' ? 'Queen' : 'King'} ${ch.name}` : `${ch.sex === 'f' ? 'Princess' : 'Prince'} ${ch.name}`;
      this.leaderTags.push({ x, y, h: g + s * 2.0, text: title, crown: heir ? 'silver' : 'gold' });
      addFigure(this.cubes, x, g, y, yaw, s, civ.color, { role: 'chief', moving, phase: performance.now() / 160, ...this.charLook(sim, t.charId) });
      this.addGuards(sim, civ.id, 'tour' + t.id, x, y, t.guards, moving, yaw);
    }
    // People leaving a town on foot, bundles on their backs: movers, the homeless, deserters slipping out of a siege.
    for (const p of sim.leavers.parties) {
      const [x, y] = sim.leavers.at(p, fr);
      if (!this.onScreen(x, y)) continue;
      const moving = (p.x !== p.prevX || p.y !== p.prevY) && this.walkSpeed > 0;
      const [ax, ay] = sim.leavers.at(p, Math.min(1, fr + 0.02));
      const yaw = moving ? (ax !== x || ay !== y ? Math.atan2(ax - x, ay - y) : Math.atan2(p.x - p.prevX, p.y - p.prevY)) : p.id;
      const color = sim.civ(p.civId)?.color ?? '#888888';
      const n = Math.min(6, Math.max(1, Math.ceil(p.people / 3)));
      const s = this.figSize('wanderer');
      for (let k = 0; k < n; k++) {
        // In a file along the road, two abreast.
        const back = Math.floor(k / 2) * s * 0.9;
        const side = (k % 2 ? 1 : -1) * s * 0.3;
        const fx = x - Math.sin(yaw) * back + Math.cos(yaw) * side;
        const fz = y - Math.cos(yaw) * back - Math.sin(yaw) * side;
        addFigure(this.cubes, fx, this.groundAt(fx, fz), fz, yaw, s * (k % 3 === 2 ? 0.75 : 1), color, { role: k % 3 === 2 ? 'child' : 'wanderer', moving, phase: performance.now() / 150 + k, carrying: k % 3 === 0 ? 'food' : null, female: k % 2 === 1 });
      }
    }
    // Raiders off the warships: running in with their weapons, running back to the boats laden with plunder.
    for (const r of sim.war.navy.raiders) {
      const [x, y] = sim.war.navy.raiderAt(r, fr);
      if (!this.onScreen(x, y)) continue;
      const moving = (r.x !== r.prevX || r.y !== r.prevY) && this.walkSpeed > 0;
      const yaw = moving ? Math.atan2(r.x - r.prevX, r.y - r.prevY) : r.id;
      const color = sim.civ(r.civId)?.color ?? '#888888';
      const s = this.figSize('swordsman');
      const n = Math.min(8, r.men);
      for (let k = 0; k < n; k++) {
        const back = Math.floor(k / 2) * s * 0.8;
        const side = (k % 2 ? 1 : -1) * s * 0.35;
        const fx = x - Math.sin(yaw) * back + Math.cos(yaw) * side;
        const fz = y - Math.cos(yaw) * back - Math.sin(yaw) * side;
        addFigure(this.cubes, fx, this.groundAt(fx, fz), fz, yaw, s, color, { role: k % 3 === 0 ? 'archer' : 'swordsman', moving, phase: performance.now() / 110 + k, carrying: r.phase === 'out' && k % 2 === 0 ? (k % 4 === 0 ? 'gold' : 'food') : null });
      }
    }
    // Archers on a town's waterfront, shooting at enemy ships in the harbour.
    for (const a of sim.war.navy.shore) {
      if (!this.onScreen(a.x, a.y)) continue;
      const color = sim.civ(a.civId)?.color ?? '#888888';
      const s = this.figSize('archer');
      for (let k = 0; k < Math.min(6, Math.ceil(a.archers / 3)); k++) {
        const fx = a.x + ((k % 3) - 1) * s * 0.7;
        const fz = a.y + (Math.floor(k / 3) - 0.5) * s * 0.7;
        addFigure(this.cubes, fx, this.groundAt(fx, fz), fz, k, s, color, { role: 'archer', moving: false, phase: k });
      }
    }
    for (const b of sim.bands) if (b.civId === null) add('bc' + b.id, b.x, b.y, BAND_COLOR, 0.3, b.chiefId, `Chief ${sim.char(b.chiefId).name}`);
  }

  /** Royal guards round a royal: in the best armour the nation has, close about them. */
  /** Each royal guard's own footing: where they stand, the post they are walking to, and how long they hold it. */
  private guardFeet = new Map<string, { x: number; y: number; ox: number; oy: number; wait: number; yaw: number; last: number; seen: number; phase: number }>();

  /**
   * Royal guards round a royal, each walking on their own feet: they take up a post a little way off,
   * stand watch facing outward a while, then stroll to another post. When the royal moves they follow
   * at a walk, hurrying when left behind, in the best armour the nation has.
   */
  private addGuards(sim: Sim, civId: number, group: string, x: number, y: number, n: number, moving: boolean, yaw = 0): void {
    const civ = sim.civ(civId);
    if (!civ || n <= 0) return;
    const metal = sim.war.metalAge(civId);
    const role = sim.tech.knows(civId, 'chivalry') ? 'knight' : 'swordsman';
    const now = performance.now() / 1000;
    const m = Math.min(6, n);
    const P = CONFIG.royals;
    for (let k = 0; k < m; k++) {
      const key = `${group}:${k}`;
      const base = (k / m) * Math.PI * 2 + 0.6;
      const post = (): [number, number] => {
        // Walking with the royal: posts round them, a little ahead to either side and behind.
        const a = (moving ? yaw : 0) + base + (Math.random() - 0.5) * 0.9;
        const r = P.guardNear + Math.random() * P.guardRoam;
        return [Math.sin(a) * r, Math.cos(a) * r];
      };
      let f = this.guardFeet.get(key);
      if (!f || now - f.seen > 2) {
        const [ox, oy] = post();
        f = { x: x + ox, y: y + oy, ox, oy, wait: Math.random() * 3, yaw: Math.atan2(ox, oy), last: now, seen: now, phase: Math.random() * 6 };
        this.guardFeet.set(key, f);
      }
      const dt = Math.min(0.1, now - f.last) * this.walkSpeed;
      f.last = now;
      f.seen = now;
      const tx = x + f.ox;
      const ty = y + f.oy;
      const dx = tx - f.x;
      const dy = ty - f.y;
      const d = Math.hypot(dx, dy);
      // A steady walk; a jog when the royal has drawn ahead.
      const speed = P.guardWalk * (d > 0.6 ? 2.2 : 1);
      let walking = false;
      if (d > 0.02) {
        const step = Math.min(d, speed * dt);
        f.x += (dx / d) * step;
        f.y += (dy / d) * step;
        f.yaw = Math.atan2(dx, dy);
        f.phase += step * 9;
        walking = step > 0;
      } else if (!moving) {
        // At the post: stand watch facing outward, then move on to another.
        f.yaw = Math.atan2(f.ox, f.oy);
        f.wait -= dt;
        if (f.wait <= 0) {
          [f.ox, f.oy] = post();
          f.wait = 3 + Math.random() * 6;
        }
      }
      if (moving && f.wait > 0) f.wait = 0;
      if (!this.onScreen(f.x, f.y)) continue;
      addFigure(this.cubes, f.x, this.groundAt(f.x, f.y), f.y, f.yaw, this.figSize('soldier'), civ.color, { role, moving: walking, phase: f.phase, metal });
    }
    for (const [key, f] of this.guardFeet) if (now - f.seen > 10) this.guardFeet.delete(key);
  }

  /** Soldiers reeling from a blow: when it started (seconds) and which way they fly. */
  private reels = new Map<number, { t0: number; dx: number; dy: number; hit: number }>();
  /** Spear thrusts in progress: when each started, by soldier id. */
  private strikes = new Map<number, { t0: number; at: number }>();

  private fortsDrawn = new Set<number>();

  /** Arrows in flight, and spent ones stuck in the ground. Real-time start of each, by arrow id. */
  private arrowStarts = new Map<number, number>();

  private addArrows(sim: Sim, now: number): void {
    const ws = sim.war;
    const FLIGHT = 0.5;
    const seen = new Set<number>();
    for (const a of ws.arrows) {
      seen.add(a.id);
      let t0 = this.arrowStarts.get(a.id);
      if (t0 === undefined) {
        t0 = now + ((a.id * 0.29) % 1) * 0.3;
        this.arrowStarts.set(a.id, t0);
      }
      const p = (now - t0) / (a.rock ? FLIGHT * 2.4 : FLIGHT);
      if (p < 0 || p > 3 || (p >= 1 && (a.hit || a.rock))) continue;
      if (!this.onScreen(a.toX, a.toY)) continue;
      const g0 = this.groundAt(a.fromX, a.fromY) + a.fromH;
      const g1 = this.groundAt(a.toX, a.toY) + (a.hit ? 0.25 : 0);
      const dist = Math.hypot(a.toX - a.fromX, a.toY - a.fromY);
      const yaw = Math.atan2(a.toX - a.fromX, a.toY - a.fromY);
      const arc = dist * (a.rock ? 0.45 : 0.2);
      const q = Math.min(1, p);
      const x = a.fromX + (a.toX - a.fromX) * q;
      const z = a.fromY + (a.toY - a.fromY) * q;
      const y = g0 + (g1 - g0) * q + arc * 4 * q * (1 - q);
      // Slope of the flight, for pointing the arrow.
      const dy = g1 - g0 + arc * 4 * (1 - 2 * q);
      const pitch = -Math.atan2(dy, Math.max(0.01, dist));
      const b = this.cubes;
      if (a.rock) {
        // A catapult stone tumbling through the air.
        b.part(x, y, z, yaw + q * 6, 1, 0, 0, 0, q * 5, 0, 0, 0, 0.22, 0.2, 0.22, ROCK_GREY);
        continue;
      }
      b.part(x, y, z, yaw, 1, 0, 0, 0, pitch, 0, 0, 0, 0.03, 0.03, 0.4, ARROW_SHAFT);
      b.part(x, y, z, yaw, 1, 0, 0, 0.2, pitch, 0, 0, 0, 0.05, 0.05, 0.06, ARROW_TIP);
      b.part(x, y, z, yaw, 1, 0, 0, -0.18, pitch, 0, 0, 0, 0.06, 0.06, 0.06, ARROW_FLETCH);
    }
    for (const [id, t0] of this.arrowStarts) if (!seen.has(id) && now - t0 > 4) this.arrowStarts.delete(id);
  }

  /** Battering rams and siege towers. */
  private addEngines(sim: Sim, now: number): void {
    const b = this.cubes;
    const fr = this.tickFraction;
    for (const e of sim.war.engines) {
      const x = e.prevX + (e.x - e.prevX) * fr;
      const z = e.prevY + (e.y - e.prevY) * fr;
      if (!this.onScreen(x, z)) continue;
      const g = this.groundAt(x, z);
      const yaw = Math.atan2(e.tx + 0.5 - x, e.ty + 0.5 - z);
      const banner = rgb(sim.civ(e.civId)?.color ?? '#888888');
      const P = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, col: [number, number, number]) => b.part(x, g, z, yaw, 1, cx, cy, cz, 0, 0, 0, 0, sx, sy, sz, col);
      // Wheels.
      for (const [wx, wz] of [[-0.36, -0.3], [0.36, -0.3], [-0.36, 0.3], [0.36, 0.3]]) P(wx, 0.13, wz, 0.08, 0.26, 0.26, LOG_DARK);
      if (e.kind === 'catapult') {
        // A throwing arm on a frame: it whips up when a stone is loosed.
        P(0, 0.24, 0, 0.7, 0.1, 0.95, LOG_DARK);
        for (const sx of [-0.28, 0.28]) {
          P(sx, 0.48, 0.05, 0.08, 0.5, 0.08, LOG);
          P(sx, 0.48, -0.2, 0.06, 0.06, 0.5, LOG_DARK);
        }
        P(0, 0.7, 0.05, 0.62, 0.08, 0.08, LOG_DARK);
        // The arm rests cocked back, and whips over when it throws.
        const cycle = (now * 0.8 + e.id * 0.37) % 1;
        const fling = e.docked && this.walkSpeed > 0 ? (cycle < 0.15 ? cycle / 0.15 : Math.max(0, 1 - (cycle - 0.15) / 0.6)) : 0;
        const ang = -0.45 + fling * 1.5;
        b.part(x, g, z, yaw, 1, 0, 0.7, -0.25, ang, 0.7, 0.05, 0, 0.1, 0.1, 1.0, LOG);
        b.part(x, g, z, yaw, 1, 0, 0.76, -0.72, ang, 0.7, 0.05, 0, 0.24, 0.1, 0.24, LOG_DARK);
        P(0, 0.35, -0.42, 0.26, 0.26, 0.26, IRON);
        P(0.3, 0.9, -0.45, 0.04, 0.4, 0.04, POLE);
        P(0.42, 1.02, -0.45, 0.2, 0.14, 0.02, banner);
      } else if (e.kind === 'ram') {
        P(0, 0.24, 0, 0.62, 0.08, 0.9, LOG_DARK);
        for (const [px, pz] of [[-0.28, -0.4], [0.28, -0.4], [-0.28, 0.4], [0.28, 0.4]]) P(px, 0.5, pz, 0.07, 0.5, 0.07, LOG);
        P(0, 0.78, 0, 0.74, 0.08, 0.98, THATCH_DARK);
        P(0, 0.86, 0, 0.42, 0.08, 0.98, THATCH);
        // The ram swings forward on each blow.
        const swingP = (now * 2.2 + e.id * 0.3) % 1;
        const ram = e.docked && this.walkSpeed > 0 ? Math.max(0, Math.sin(swingP * Math.PI * 2)) * 0.3 : 0;
        P(0, 0.48, 0.15 + ram, 0.17, 0.17, 1.15, LOG);
        P(0, 0.48, 0.78 + ram, 0.22, 0.22, 0.14, IRON);
        P(0, 0.95, -0.3, 0.04, 0.3, 0.04, POLE);
        P(0.09, 1.03, -0.3, 0.16, 0.12, 0.02, banner);
      } else {
        P(0, 0.28, 0, 0.9, 0.12, 0.9, LOG_DARK);
        P(0, 1.2, 0, 0.8, 1.8, 0.8, LOG);
        for (const ly of [0.6, 1.2, 1.8]) P(0, ly, 0, 0.84, 0.05, 0.84, LOG_DARK);
        P(0, 2.15, 0, 0.88, 0.1, 0.88, LOG_DARK);
        for (const [mx, mz] of [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]]) P(mx, 2.3, mz, 0.14, 0.2, 0.14, LOG);
        P(0, 2.55, -0.3, 0.04, 0.5, 0.04, POLE);
        P(0.12, 2.7, -0.3, 0.22, 0.16, 0.02, banner);
        // The bridge: upright while rolling, down across the wall top once there.
        if (e.docked) P(0, 0.95, 0.72, 0.5, 0.05, 0.65, LOG);
        else P(0, 1.3, 0.42, 0.5, 0.7, 0.05, LOG_DARK);
      }
    }
  }

  private addWar(sim: Sim): void {
    const ws = sim.war;
    const nowS = performance.now() / 1000;
    this.addArrows(sim, nowS);
    this.addEngines(sim, nowS);
    this.addSiegeCamps(sim);
    this.addBandits(sim);
    for (const f of ws.fallen) {
      if (sim.tick - f.tick > 36 || !this.onScreen(f.x, f.y)) continue;
      addFigure(this.cubes, f.x, this.groundAt(f.x, f.y), f.y, (f.x * 7 + f.y * 3) % 6, this.figSize('soldier'), sim.civ(f.civId)?.color ?? '#888888', { role: 'soldier', moving: false, phase: 0, fallen: true });
    }
    this.heroSpots.clear();
    this.leaderTags.length = 0;
    const fr = this.tickFraction;
    const byId = new Map(ws.soldiers.map((s) => [s.id, s]));
    for (const id of this.reels.keys()) if (!byId.has(id)) this.reels.delete(id);
    for (const id of this.strikes.keys()) if (!byId.has(id)) this.strikes.delete(id);
    const now = performance.now() / 1000;
    const STRIKE_S = 0.55;
    // A fresh blow from the sim starts a thrust: draw back, drive in, recover.
    for (const so of ws.soldiers) {
      if (ws.substep - so.lastStrike > 1) continue;
      const st = this.strikes.get(so.id);
      if (st && st.at === so.lastStrike) continue;
      if (st && now - st.t0 < STRIKE_S) continue;
      // Stagger thrusts a little so a line doesn't move as one.
      this.strikes.set(so.id, { t0: now + ((so.id * 0.37) % 1) * 0.25, at: so.lastStrike });
    }
    const strikeAt = (id: number): number => {
      const st = this.strikes.get(id);
      if (!st || this.walkSpeed <= 0) return 0;
      const p = (now - st.t0) / STRIKE_S;
      if (p < 0 || p >= 1) return 0;
      // -1 (wound up) at 0.35, +1 (full thrust) at 0.55, back to rest by 1.
      if (p < 0.35) return -Math.sin((p / 0.35) * Math.PI * 0.5);
      if (p < 0.55) return -1 + 2 * ((p - 0.35) / 0.2);
      return 1 - (p - 0.55) / 0.45;
    };
    this.addWarships(sim, fr);
    this.addShoals(sim);
    for (const so of ws.soldiers) {
      if (so.aboard !== undefined) continue;
      let x = so.prevX + (so.x - so.prevX) * fr;
      let y = so.prevY + (so.y - so.prevY) * fr;
      // A fresh blow: start a short bounce away from the attacker, with a red flash.
      let reel = this.reels.get(so.id);
      if (ws.substep - so.lastHit <= 1 && (!reel || reel.hit !== so.lastHit)) {
        const foeNow = so.foeId !== null ? byId.get(so.foeId) : undefined;
        const ax = foeNow ? so.x - foeNow.x : -(so.x - so.prevX);
        const ay = foeNow ? so.y - foeNow.y : -(so.y - so.prevY);
        const d = Math.hypot(ax, ay) || 1;
        reel = { t0: now, dx: ax / d, dy: ay / d, hit: so.lastHit };
        this.reels.set(so.id, reel);
      }
      let lift = 0;
      let flash = 0;
      // Up on the wall walk.
      if (so.onWall !== undefined) {
        const W = sim.world.width;
        const wt = sim.forts.at(so.onWall % W, Math.floor(so.onWall / W));
        if (wt) lift += WALL_TOP[wt.fort.level] ?? 0;
      }
      if (reel) {
        const p = (now - reel.t0) / 0.4;
        if (p >= 1) this.reels.delete(so.id);
        else {
          const bump = Math.sin(Math.PI * p);
          x += reel.dx * 0.3 * bump;
          y += reel.dy * 0.3 * bump;
          lift = 0.12 * bump;
          flash = 1 - p;
        }
      }
      if (so.leader && so.charId !== null) {
        if (so.leader === 'chief') this.chiefSpots.set(so.charId, { x, y });
        else this.heroSpots.set(so.charId, { x, y });
      }
      if (!this.onScreen(x, y)) continue;
      const foe = so.foeId !== null ? byId.get(so.foeId) : undefined;
      const atWall = so.state === 'assault' && so.wallX !== undefined && so.wallY !== undefined;
      const yaw = foe ? this.yawFor(so, foe.x - so.x, foe.y - so.y) : atWall ? this.yawFor(so, so.wallX! - so.x, so.wallY! - so.y) : this.yawFor(so, so.x - so.prevX, so.y - so.prevY);
      const moving = Math.abs(so.x - so.prevX) + Math.abs(so.y - so.prevY) > 0.01;
      // Squared up to an enemy within reach: fighting stance, thrusts, and the shield raised
      // when the enemy is driving at us.
      let combat: { thrust: number; guard: number; sway: number } | undefined;
      if ((so.kind === 'archer' || so.kind === 'crossbow') && foe && so.state === 'fight' && ws.substep - so.lastStrike <= 2 && Math.hypot(foe.x - so.x, foe.y - so.y) > CONFIG.war.archerMinRange) {
        // Shooting: draw, loose, nock the next.
        combat = { thrust: strikeAt(so.id), guard: 0, sway: 0 };
      } else if (atWall && !foe) {
        // Hacking and ramming at a gate or wall.
        combat = { thrust: strikeAt(so.id), guard: 0, sway: this.walkSpeed > 0 ? Math.sin(now * 3.2 + so.id) : 0 };
      } else if (foe && so.state === 'fight' && Math.hypot(foe.x - so.x, foe.y - so.y) <= CONFIG.war.reachTiles + 0.25) {
        const thrust = strikeAt(so.id);
        const foeThrust = strikeAt(foe.id);
        const guard = flash > 0 ? 0 : Math.max(0, -foeThrust * 0.6, foeThrust);
        const sway = this.walkSpeed > 0 ? Math.sin(now * 3.2 + so.id) : 0;
        combat = { thrust, guard, sway };
        // Step into the thrust.
        const fd = Math.hypot(foe.x - so.x, foe.y - so.y) || 1;
        const step = Math.max(0, thrust) * 0.1;
        x += ((foe.x - so.x) / fd) * step;
        y += ((foe.y - so.y) / fd) * step;
        // Dust kicked up by shuffling feet.
        if (this.walkSpeed > 0) {
          const s0 = this.figSize('soldier');
          const p = (now * 0.9 + so.id * 0.37) % 1;
          const ds = (0.12 + 0.18 * p) * s0 * (1 - p * 0.6);
          const back = -0.15 - p * 0.15;
          this.cubes.box(x + ((foe.x - so.x) / fd) * back * s0 + Math.sin(so.id) * 0.1 * s0, this.groundAt(x, y) + 0.03 + p * 0.3 * s0, y + ((foe.y - so.y) / fd) * back * s0, ds, ds, ds, DUST);
        }
      }
      const striking = ws.substep - so.lastStrike <= 2;
      const g = this.groundAt(x, y);
      const role: Role3D = so.leader === 'chief' ? 'warchief' : so.leader === 'hero' ? 'hero' : TROOP_ROLE[so.kind];
      // Royal heroes (heirs of the crown) wear a crown into battle.
      const crowned = so.leader === 'hero' && so.charId !== null && !!sim.civ(so.civId)?.heirIds.includes(so.charId);
      const s = this.figSize(role);
      if (so.leader && so.charId !== null) {
        // Gold square at the feet, and a name tag when close enough to read.
        const r = s * 0.45;
        const t = s * 0.07;
        this.glow.box(x, g + 0.02, y - r, r * 2, 0.03, t, GOLD);
        this.glow.box(x, g + 0.02, y + r, r * 2, 0.03, t, GOLD);
        this.glow.box(x - r, g + 0.02, y, t, 0.03, r * 2, GOLD);
        this.glow.box(x + r, g + 0.02, y, t, 0.03, r * 2, GOLD);
        const ch = sim.char(so.charId);
        this.leaderTags.push(so.leader === 'chief' ? { x, y, h: g + s * 1.5, text: ruler(ch, sim.isRebel(so.civId)), crown: 'gold' } : { x, y, h: g + s * 1.5, text: `${ch.name} the hero` });
      }
      if (flash > 0) {
        this.cubes.tint = HIT_RED;
        this.cubes.tintAmount = 0.75 * flash;
      }
      // Horsemen and knights ride: the horse below, the rider on its back.
      const riding = !so.leader && (so.kind === 'horse' || so.kind === 'knight');
      if (riding) {
        const hs = s * 1.25;
        const civColor = sim.civ(so.auxOf ?? so.civId)?.color ?? '#888888';
        addAnimal(this.cubes, x, g + lift, y, yaw, hs, 'horse', performance.now() / 110 + so.id, moving && this.walkSpeed > 0, false, so.id);
        // A saddle cloth in the people's colour (a long caparison for a knight).
        this.cubes.part(x, g + lift, y, yaw, hs, 0, so.kind === 'knight' ? 0.5 : 0.66, 0, 0, 0, 0, 0, 0.26, so.kind === 'knight' ? 0.3 : 0.06, so.kind === 'knight' ? 0.6 : 0.3, rgb(civColor));
        lift += hs * 0.5;
      }
      // Resting in the besiegers' camp: most sit about the fires, a few stand.
      const camp = so.state === 'siege' && !moving && !riding && !so.leader ? ws.wars.find((w) => w.id === so.warId && w.camp && w.attackerId === so.civId)?.camp : undefined;
      const sitting = !!camp && so.id % 3 !== 0 && Math.hypot(camp.x - x, camp.y - y) < ws.campRadius(ws.wars.find((w) => w.id === so.warId)!);
      if (sitting) lift -= 0.07;
      addFigure(this.cubes, x, g + lift, y, yaw, s * (sitting ? 0.82 : 1), sim.civ(so.auxOf ?? so.civId)?.color ?? '#888888', {
        role,
        moving: moving && this.walkSpeed > 0 && !riding,
        phase: performance.now() / 110 + so.id,
        working: striking && this.walkSpeed > 0,
        combat,
        face: !this.facesShown ? undefined : flash > 0 ? 'wince' : combat || so.state === 'fight' ? 'angry' : so.routed ? 'sad' : 'calm',
        crown: crowned,
        metal: so.leader ? undefined : so.armour,
        // Leaders as they are; the townsfolk called to arms are men and women alike.
        ...(so.charId !== null ? this.charLook(sim, so.charId) : this.lookOf(so, so.kind === 'militia' ? 0.4 : 0)),
      });
      this.cubes.tint = null;
    }
  }

  // ---------------------------------------------------------------- 2D layer on top

  private drawOverlay(sim: Sim, dt: number): void {
    const ctx = this.overlay;
    const { camera, canvas } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const scale = canvas.width / Math.max(1, canvas.clientWidth);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;


    // Villages under siege: a red ring that fills as the village is about to fall.
    for (const war of sim.war.wars) {
      if (war.over) continue;
      const v = sim.village(war.targetId);
      if (!v) continue;
      const prog = sim.war.siegeProgress(v);
      if (prog <= 0) continue;
      const c = camera.worldToScreen(v.x + 0.5, v.y + 0.5, this.groundAt(v.x, v.y));
      const k = camera.scaleAt(v.x + 0.5, v.y + 0.5, this.groundAt(v.x, v.y));
      const r = Math.max(14, k * 1.6);
      const ry = r * Math.sin(camera.pitch);
      ctx.lineWidth = Math.max(3, k * 0.18);
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, r, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#ff3b30';
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, r, ry, 0, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
      ctx.stroke();
    }

    // Village names.
    for (const vil of sim.villages) {
      const isCapital = sim.civ(vil.civId)?.capitalId === vil.id;
      if (!isCapital && camera.tilePx < CONFIG.view.allLabelsTilePx) continue;
      const c = camera.worldToScreen(vil.x + 0.5, vil.y + 0.5, this.groundAt(vil.x, vil.y) + 1.5);
      if (c.x < -100 || c.y < -20 || c.x > W + 100 || c.y > H + 20) continue;
      const fontPx = Math.max(11, Math.min(16, camera.tilePx * 0.9));
      ctx.font = `600 ${fontPx}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const text = `${vil.name} (${vil.population})${sim.isRebel(vil.civId) ? ' · rebels' : ''}`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.strokeText(text, c.x, c.y - 4);
      ctx.fillStyle = '#fff';
      ctx.fillText(text, c.x, c.y - 4);
      // A gold star before the name of each capital.
      if (isCapital) drawStar(ctx, c.x - ctx.measureText(text).width / 2 - fontPx * 0.65, c.y - 4 - fontPx * 0.45, fontPx * 0.5);
    }

    // Ruins, by name.
    if (camera.tilePx >= CONFIG.view.allLabelsTilePx) {
      // Outlaw camps: their name and how many are there, so it is plain what sits in the woods.
      for (const b of sim.bandits.camps) {
        const c = camera.worldToScreen(b.x, b.y, this.groundAt(b.x, b.y) + 1.4);
        if (c.x < -100 || c.y < -20 || c.x > W + 100 || c.y > H + 20) continue;
        const fontPx = Math.max(10, Math.min(14, camera.tilePx * 0.8));
        ctx.font = `italic 600 ${fontPx}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        const caps = b.captives.reduce((a, q) => a + q.count, 0);
        const text = `${b.name[0].toUpperCase()}${b.name.slice(1)} · ${b.rogues} outlaws${caps ? ` · ${caps} captive${caps > 1 ? 's' : ''}` : ''}`;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.strokeText(text, c.x, c.y - 4);
        ctx.fillStyle = '#e0a98a';
        ctx.fillText(text, c.x, c.y - 4);
      }
      // Frontier forts: a little fort before the name, the garrison after it.
      for (const f of sim.strongholds.forts) {
        const c = camera.worldToScreen(f.x, f.y, this.groundAt(f.x, f.y) + 2.3);
        if (c.x < -100 || c.y < -20 || c.x > W + 100 || c.y > H + 20) continue;
        const fontPx = Math.max(10, Math.min(14, camera.tilePx * 0.8));
        ctx.font = `600 ${fontPx}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        const text = `${f.name ?? 'Fort'}${f.built < 1 ? ' (building)' : ` · ${f.garrison} men`}`;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        ctx.strokeText(text, c.x, c.y - 4);
        ctx.fillStyle = '#f0e2c0';
        ctx.fillText(text, c.x, c.y - 4);
        drawFortIcon(ctx, c.x - ctx.measureText(text).width / 2 - fontPx * 0.7, c.y - 4 - fontPx * 0.5, fontPx * 0.95, (f.stone ?? 0) >= 1, sim.civ(f.civId)?.color ?? '#c33');
      }
      for (const r of sim.ruins.ruins) {
        if (r.takenById !== undefined) continue;
        const c = camera.worldToScreen(r.x + 0.5, r.y + 0.5, this.groundAt(r.x, r.y) + 1.2);
        if (c.x < -100 || c.y < -20 || c.x > W + 100 || c.y > H + 20) continue;
        const fontPx = Math.max(10, Math.min(14, camera.tilePx * 0.8));
        ctx.font = `italic 600 ${fontPx}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        const text = `Ruins of ${r.name}`;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.strokeText(text, c.x, c.y - 4);
        ctx.fillStyle = '#d9d2c3';
        ctx.fillText(text, c.x, c.y - 4);
      }
    }

    // Name tags over chiefs and heroes in the field.
    if (camera.tilePx >= 14) {
      ctx.font = '700 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      // Tags that would overlap are nudged up, so every name can be read.
      const placed: { x0: number; x1: number; y: number }[] = [];
      const tags = this.leaderTags.map((t) => ({ t, p: camera.worldToScreen(t.x, t.y, t.h) })).sort((a, b) => b.p.y - a.p.y);
      for (const { t, p } of tags) {
        const w = ctx.measureText(t.text).width + 24;
        for (let tries = 0; tries < 8; tries++) {
          const hit = placed.find((q) => Math.abs(q.y - p.y) < 14 && p.x + w / 2 > q.x0 && p.x - w / 2 < q.x1);
          if (!hit) break;
          p.y = hit.y - 14;
        }
        placed.push({ x0: p.x - w / 2, x1: p.x + w / 2, y: p.y });
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.75)';
        ctx.strokeText(t.text, p.x, p.y);
        ctx.fillStyle = t.crown === 'silver' ? '#e4e8ee' : '#ffd34d';
        ctx.fillText(t.text, p.x, p.y);
        if (t.crown) drawCrown(ctx, p.x - ctx.measureText(t.text).width / 2 - 11, p.y - 7, 8, t.crown === 'gold' ? '#ffcc33' : '#d6dbe3');
      }
    }

    this.battles.update(sim, dt);
    this.drawBattleBadges(dt);
    this.drawLootBadges(sim);
    this.drawCaptureBadges(sim);
    this.drawRevoltBadges(sim);
    this.effects.draw(ctx, camera, dt);

    if (this.brush) {
      const b = this.brush;
      const c = camera.worldToScreen(b.x, b.y);
      ctx.setLineDash([6, 5]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = b.color;
      ctx.beginPath();
      const k = camera.scaleAt(b.x, b.y, this.groundAt(b.x, b.y));
      ctx.ellipse(c.x, c.y, b.r * k, b.r * k * Math.sin(camera.pitch), 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  /** Towns looted or sacked lately: a badge with a flickering fire over the town, fading out over the months after. */
  private drawLootBadges(sim: Sim): void {
    const ctx = this.overlay;
    const { canvas, camera } = this;
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    const r = CONFIG.battles.badgePx;
    const now = performance.now() / 1000;
    const months = CONFIG.battles.lootBadgeMonths;
    for (const [id, tick] of sim.looted) {
      const age = sim.tick - tick;
      if (age > months) continue;
      const v = sim.village(id);
      if (!v) continue;
      const sacking = sim.war.sacks.sacks.some((s) => s.villageId === id && !s.done);
      const fresh = age <= 1 || sacking;
      const c = camera.worldToScreen(v.x + 0.5, v.y + 0.5, this.groundAt(v.x + 0.5, v.y + 0.5) + 2.4);
      // A town both taken and sacked shows the two badges side by side.
      const both = this.captureShown(sim, id);
      if (both) c.x += r * 1.15;
      if (c.x < -r || c.y < -r || c.x > W + r || c.y > H + r) continue;
      const fade = fresh ? 1 : Math.max(0.35, 1 - age / months);
      ctx.save();
      ctx.globalAlpha = fade;
      // Rings pulsing outward while the plundering goes on.
      if (fresh) {
        for (let k = 0; k < 2; k++) {
          const t = (now / 1.3 + k * 0.5) % 1;
          ctx.beginPath();
          ctx.arc(c.x, c.y, r * (1 + t * 1.6), 0, Math.PI * 2);
          ctx.lineWidth = Math.max(1.5, r * 0.16 * (1 - t));
          ctx.strokeStyle = `rgba(255, 140, 40, ${0.85 * (1 - t)})`;
          ctx.stroke();
        }
      }
      ctx.beginPath();
      ctx.arc(c.x, c.y + r * 0.08, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
      ctx.fillStyle = '#3a1a10';
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, r * 0.13);
      ctx.strokeStyle = '#f5d27a';
      ctx.stroke();
      // The fire: three tongues of flame, outer red, middle orange, inner yellow, each flickering on its own.
      const layers: [string, number][] = [['#d8321c', 1], ['#ff8a1e', 0.72], ['#ffe15a', 0.42]];
      for (const [col, k] of layers) {
        const f1 = 1 + Math.sin(now * 11 + k * 7) * 0.08 + Math.sin(now * 17 + k * 3) * 0.05;
        const sway = Math.sin(now * 6 + k * 5) * r * 0.08;
        const h = r * 0.95 * k * f1;
        const w = r * 0.5 * k;
        const by = c.y + r * 0.5;
        ctx.beginPath();
        ctx.moveTo(c.x - w, by);
        ctx.bezierCurveTo(c.x - w * 1.1, by - h * 0.55, c.x - w * 0.2 + sway, by - h * 0.7, c.x + sway * 1.5, by - h * 1.25);
        ctx.bezierCurveTo(c.x + w * 0.3 + sway, by - h * 0.75, c.x + w * 1.1, by - h * 0.5, c.x + w, by);
        ctx.closePath();
        ctx.fillStyle = col;
        ctx.fill();
      }
      if (fresh) {
        const text = sacking ? 'SACKED' : 'LOOTED';
        ctx.font = '700 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.75)';
        // Beside a CAPTURED label, this one goes on the line under it.
        const ly = c.y + r + 5 + (both ? 13 : 0);
        const lx = both ? c.x - r * 1.15 : c.x;
        ctx.strokeText(text, lx, ly);
        ctx.fillStyle = '#ffb347';
        ctx.fillText(text, lx, ly);
      }
      ctx.restore();
    }
  }

  /** Towns whose people riot or rise: a pitchfork shaking in the air over flames, with RIOT or REVOLT under it. */
  private drawRevoltBadges(sim: Sim): void {
    const ctx = this.overlay;
    const { canvas, camera } = this;
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    const r = CONFIG.battles.badgePx;
    const now = performance.now() / 1000;
    for (const [id, e] of sim.unrest.risings) {
      const months = e.kind === 'rising' ? CONFIG.battles.risingBadgeMonths : CONFIG.battles.riotBadgeMonths;
      const age = sim.tick - e.tick;
      if (age > months || age < 0) continue;
      const v = sim.village(id);
      if (!v) continue;
      // Above the other badges, so it never sits on top of a sacked or captured one.
      const c = camera.worldToScreen(v.x + 0.5, v.y + 0.5, this.groundAt(v.x + 0.5, v.y + 0.5) + 2.4);
      c.y -= r * 2.5;
      if (c.x < -r * 2 || c.y < -r * 2 || c.x > W + r * 2 || c.y > H + r * 2) continue;
      const fresh = age <= 1;
      ctx.save();
      ctx.globalAlpha = fresh ? 1 : Math.max(0.4, 1 - age / months);
      // The disc.
      ctx.beginPath();
      ctx.arc(c.x, c.y + r * 0.08, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
      ctx.fillStyle = '#2a1410';
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, r * 0.13);
      ctx.strokeStyle = e.kind === 'rising' ? '#ff5a3c' : '#f5d27a';
      ctx.stroke();
      // Flames licking up behind the fork.
      const layers: [string, number][] = [['#d8321c', 1], ['#ff8a1e', 0.72], ['#ffe15a', 0.42]];
      for (const [col, k] of layers) {
        const f1 = 1 + Math.sin(now * 12 + k * 7) * 0.09 + Math.sin(now * 19 + k * 3) * 0.05;
        const sway = Math.sin(now * 7 + k * 5) * r * 0.08;
        const h = r * 0.75 * k * f1;
        const w = r * 0.55 * k;
        const by = c.y + r * 0.62;
        ctx.beginPath();
        ctx.moveTo(c.x - w, by);
        ctx.bezierCurveTo(c.x - w * 1.1, by - h * 0.55, c.x - w * 0.2 + sway, by - h * 0.7, c.x + sway * 1.5, by - h * 1.25);
        ctx.bezierCurveTo(c.x + w * 0.3 + sway, by - h * 0.75, c.x + w * 1.1, by - h * 0.5, c.x + w, by);
        ctx.closePath();
        ctx.fillStyle = col;
        ctx.fill();
      }
      // The pitchfork, shaken in the air: a quick jitter and a little rocking.
      const shake = fresh || e.kind === 'rising' ? 1 : 0.5;
      const jx = (Math.sin(now * 47) + Math.sin(now * 31) * 0.6) * r * 0.06 * shake;
      const jy = Math.sin(now * 39) * r * 0.05 * shake;
      ctx.translate(c.x + jx, c.y + jy);
      ctx.rotate(Math.sin(now * 23) * 0.12 * shake - 0.15);
      ctx.lineCap = 'round';
      // Shaft.
      ctx.beginPath();
      ctx.moveTo(0, r * 0.85);
      ctx.lineTo(0, -r * 0.25);
      ctx.lineWidth = Math.max(2, r * 0.16);
      ctx.strokeStyle = '#8a5a2b';
      ctx.stroke();
      // Head: a crosspiece and three tines.
      ctx.beginPath();
      ctx.moveTo(-r * 0.36, -r * 0.25);
      ctx.lineTo(r * 0.36, -r * 0.25);
      for (const tx of [-0.36, 0, 0.36]) {
        ctx.moveTo(tx * r, -r * 0.25);
        ctx.lineTo(tx * r, -r * 0.78);
      }
      ctx.lineWidth = Math.max(1.6, r * 0.11);
      ctx.strokeStyle = '#d9dde2';
      ctx.stroke();
      ctx.restore();
      ctx.save();
      // The label, while it is fresh.
      if (age <= 2) {
        const text = e.kind === 'riot' ? 'RIOT' : e.won ? 'REVOLT' : 'REVOLT CRUSHED';
        ctx.font = '700 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.75)';
        ctx.strokeText(text, c.x, c.y - r - 4);
        ctx.fillStyle = e.kind === 'riot' ? '#ffb347' : '#ff6a4a';
        ctx.fillText(text, c.x, c.y - r - 4);
      }
      ctx.restore();
    }
  }

  private captureShown(sim: Sim, id: number): boolean {
    const t = sim.captured.get(id);
    return t !== undefined && sim.tick - t <= CONFIG.battles.captureBadgeMonths;
  }

  private lootShown(sim: Sim, id: number): boolean {
    const t = sim.looted.get(id);
    return t !== undefined && sim.tick - t <= CONFIG.battles.lootBadgeMonths;
  }

  /** Towns taken in war lately: a banner in the captor's colour planted over and over, glowing yellow, fading over the months after. */
  private drawCaptureBadges(sim: Sim): void {
    const ctx = this.overlay;
    const { canvas, camera } = this;
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    const r = CONFIG.battles.badgePx;
    const now = performance.now() / 1000;
    const months = CONFIG.battles.captureBadgeMonths;
    for (const [id, tick] of sim.captured) {
      const age = sim.tick - tick;
      if (age > months) {
        if (age > months + 12) sim.captured.delete(id);
        continue;
      }
      const v = sim.village(id);
      if (!v) continue;
      const fresh = age <= 1;
      const c = camera.worldToScreen(v.x + 0.5, v.y + 0.5, this.groundAt(v.x + 0.5, v.y + 0.5) + 2.4);
      const both = this.lootShown(sim, id);
      if (both) c.x -= r * 1.15;
      if (c.x < -r || c.y < -r || c.x > W + r || c.y > H + r) continue;
      const fade = fresh ? 1 : Math.max(0.35, 1 - age / months);
      ctx.save();
      ctx.globalAlpha = fade;
      if (fresh) {
        for (let k = 0; k < 2; k++) {
          const t = (now / 1.3 + k * 0.5) % 1;
          ctx.beginPath();
          ctx.arc(c.x, c.y, r * (1 + t * 1.6), 0, Math.PI * 2);
          ctx.lineWidth = Math.max(1.5, r * 0.16 * (1 - t));
          ctx.strokeStyle = `rgba(255, 215, 90, ${0.85 * (1 - t)})`;
          ctx.stroke();
        }
      }
      // A banner in the captor's colour is driven into the ground, again and again: it drops in, bites,
      // shakes out on the wind, and a warm yellow light swells out from it.
      const cyc = (now / 2.6) % 1;
      const drop = cyc < 0.18 ? 1 - cyc / 0.18 : 0; // 1 = still in the air, 0 = planted
      const bite = cyc >= 0.18 && cyc < 0.26 ? Math.sin(((cyc - 0.18) / 0.08) * Math.PI) : 0; // the jolt as it strikes
      const shine = cyc < 0.18 ? 0 : cyc < 0.35 ? (cyc - 0.18) / 0.17 : cyc < 0.85 ? 1 : 1 - (cyc - 0.85) / 0.15;
      const baseY = c.y + r * 0.75;
      const poleH = r * 1.9;
      const lift = drop * drop * r * 1.4;
      const footY = baseY - lift + bite * r * 0.08;
      const poleX = c.x - r * 0.35;
      const topY = footY - poleH;
      // The glow, brightest at the cloth and spreading out round the town.
      const glowR = r * (1.6 + 0.35 * Math.sin(now * 3.1)) * (0.5 + 0.5 * shine);
      const glow = ctx.createRadialGradient(poleX + r * 0.35, topY + r * 0.45, 0, poleX + r * 0.35, topY + r * 0.45, glowR);
      glow.addColorStop(0, `rgba(255, 228, 110, ${0.75 * shine})`);
      glow.addColorStop(0.45, `rgba(255, 205, 60, ${0.35 * shine})`);
      glow.addColorStop(1, 'rgba(255, 190, 40, 0)');
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(poleX + r * 0.35, topY + r * 0.45, glowR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      // Dirt kicked up where the pole bites.
      if (bite > 0) {
        ctx.fillStyle = 'rgba(120, 95, 60, 0.9)';
        for (let k = 0; k < 5; k++) {
          const a = Math.PI + (k / 4) * Math.PI;
          const d = r * (0.15 + bite * 0.35);
          ctx.fillRect(poleX + Math.cos(a) * d - 1, baseY + Math.sin(a) * d * 0.6 - 1, 2.4, 2.4);
        }
      }
      // A small mound of earth at the foot, once planted.
      if (drop === 0) {
        ctx.beginPath();
        ctx.ellipse(poleX, baseY + 1, r * 0.32, r * 0.1, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(70, 52, 32, 0.9)';
        ctx.fill();
      }
      // The pole, with a gilt finial.
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1.5, r * 0.11);
      ctx.strokeStyle = '#3a2a18';
      ctx.beginPath();
      ctx.moveTo(poleX, footY);
      ctx.lineTo(poleX, topY);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(poleX, topY - r * 0.05, Math.max(1.5, r * 0.11), 0, Math.PI * 2);
      ctx.fillStyle = '#ffd54a';
      ctx.fill();
      // The cloth, rippling: limp while it falls, streaming once planted.
      const flagW = r * 1.15 * (0.55 + 0.45 * (1 - drop));
      const flagH = r * 0.75;
      const wave = (1 - drop) * r * 0.12;
      ctx.beginPath();
      ctx.moveTo(poleX, topY);
      const N = 6;
      for (let i = 1; i <= N; i++) {
        const t = i / N;
        ctx.lineTo(poleX + flagW * t, topY + Math.sin(now * 6 - t * 4) * wave * t + drop * t * r * 0.35);
      }
      for (let i = N; i >= 0; i--) {
        const t = i / N;
        ctx.lineTo(poleX + flagW * t, topY + flagH + Math.sin(now * 6 - t * 4 + 0.6) * wave * t + drop * t * r * 0.35);
      }
      ctx.closePath();
      ctx.fillStyle = v.color;
      ctx.fill();
      ctx.lineWidth = Math.max(1, r * 0.07);
      ctx.strokeStyle = 'rgba(20, 16, 10, 0.85)';
      ctx.stroke();
      ctx.lineCap = 'butt';
      if (fresh) {
        ctx.font = '700 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.75)';
        const lx = both ? c.x + r * 1.15 : c.x;
        ctx.strokeText('CAPTURED', lx, c.y + r + 5);
        ctx.fillStyle = '#ffe08a';
        ctx.fillText('CAPTURED', lx, c.y + r + 5);
      }
      ctx.restore();
    }
  }

  private drawBattleBadges(dt: number): void {
    const ctx = this.overlay;
    const { canvas, camera } = this;
    this.pulseClock = (this.pulseClock + dt / 1.3) % 1;
    this.battleSpots.length = 0;
    const r = CONFIG.battles.badgePx;
    const pad = r + 10;
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    for (const b of this.battles.shown()) {
      const quiet = b.fighters === 0;
      const c = camera.worldToScreen(b.x, b.y, this.groundAt(b.x, b.y) + Math.max(1.6, this.figSize('soldier') * 1.9));
      const inside = c.x >= pad && c.y >= pad && c.x <= W - pad && c.y <= H - pad;
      let x = c.x;
      let y = c.y;
      if (!inside) {
        x = Math.max(pad, Math.min(W - pad, c.x));
        y = Math.max(pad, Math.min(H - pad, c.y));
        const a = Math.atan2(c.y - y, c.x - x);
        ctx.save();
        ctx.translate(x + Math.cos(a) * (r + 4), y + Math.sin(a) * (r + 4));
        ctx.rotate(a);
        ctx.beginPath();
        ctx.moveTo(9, 0);
        ctx.lineTo(-2, -7);
        ctx.lineTo(-2, 7);
        ctx.closePath();
        ctx.fillStyle = '#f5d27a';
        ctx.fill();
        ctx.restore();
      }
      const scale = inside ? 1 : 0.8;
      paintSwordsBadge(ctx, x, y, r * scale, this.pulseClock, quiet);
      if (b.age < 4 && !quiet) {
        ctx.font = '700 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.75)';
        ctx.strokeText('BATTLE', x, y + r * scale + 5);
        ctx.fillStyle = '#ffd34d';
        ctx.fillText('BATTLE', x, y + r * scale + 5);
      }
      this.battleSpots.push({ battle: b, x, y, r: r * scale + 6 });
    }
  }

  battleAt(sx: number, sy: number): Battle | null {
    for (const s of this.battleSpots) if (Math.hypot(s.x - sx, s.y - sy) <= s.r) return s.battle;
    return null;
  }
}
