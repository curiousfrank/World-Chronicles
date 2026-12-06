// Draws the world. Reads the simulation, never changes it.

import type { World } from '../sim/world';
import type { Sim, Village } from '../sim/sim';
import { CONFIG } from '../config';
import { Tile } from '../sim/tiles';
import { Camera } from './camera';
import { PeopleLayer } from './people';
import { Effects } from './effects';

// Placeholder colours: simple flat squares, no art yet.
const TILE_COLORS: Record<Tile, [number, number, number]> = {
  [Tile.Water]: [46, 98, 168],
  [Tile.Grassland]: [120, 182, 86],
  [Tile.Forest]: [44, 120, 62],
  [Tile.Desert]: [222, 200, 128],
  [Tile.Mountains]: [128, 122, 116],
};

const BAND_COLOR = '#f4efe2';
const BAND_SPREAD = 0.9; // tiles

/** How far a village's people and huts spread, in tiles. */
export function villageSpread(huts: number): number {
  return 1.2 + Math.sqrt(huts) * 0.32;
}

/** Hut positions around a village centre (a fixed spiral, so huts don't jump). */
function hutOffset(i: number): [number, number] {
  const golden = 2.39996;
  const d = 0.9 + Math.sqrt(i + 1) * 0.32;
  return [Math.cos(i * golden) * d, Math.sin(i * golden) * d];
}

function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, v + amt));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  /** The map drawn once at 1 pixel per tile, then scaled up each frame. */
  private mapImage: HTMLCanvasElement | null = null;
  private mapWorld: World | null = null;
  readonly people = new PeopleLayer();
  readonly effects = new Effects();
  /** Circle showing where a god power will land, if one is selected. */
  brush: { x: number; y: number; r: number; color: string } | null = null;

  constructor(private canvas: HTMLCanvasElement, public camera: Camera) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available in this browser.');
    this.ctx = ctx;
  }

  private buildMapImage(world: World): HTMLCanvasElement {
    const img = document.createElement('canvas');
    img.width = world.width;
    img.height = world.height;
    const ictx = img.getContext('2d')!;
    const data = ictx.createImageData(world.width, world.height);
    for (let i = 0; i < world.tiles.length; i++) {
      const [r, g, b] = TILE_COLORS[world.tiles[i] as Tile];
      // Slight checker shading so individual tiles are readable when zoomed in.
      const x = i % world.width;
      const y = Math.floor(i / world.width);
      const shade = (x + y) % 2 === 0 ? 0 : -8;
      data.data[i * 4] = r + shade;
      data.data[i * 4 + 1] = g + shade;
      data.data[i * 4 + 2] = b + shade;
      data.data[i * 4 + 3] = 255;
    }
    ictx.putImageData(data, 0, 0);
    return img;
  }

  draw(sim: Sim, dtSeconds: number): void {
    const world = sim.world;
    if (world !== this.mapWorld) {
      this.mapImage = this.buildMapImage(world);
      this.mapWorld = world;
      this.people.clear();
      this.effects.clear();
      this.borderVersion = -1; // a new world: rebuild its borders
    }
    const { ctx, canvas, camera } = this;
    ctx.fillStyle = '#1b2a44';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.imageSmoothingEnabled = false;
    const tl = camera.worldToScreen(0, 0);
    ctx.drawImage(this.mapImage!, tl.x, tl.y, world.width * camera.tilePx, world.height * camera.tilePx);

    this.drawBorders(sim);
    this.drawDrought(sim);

    // Keep the wandering circles in step with what exists in the sim.
    const alive = new Set<string>();
    for (const b of sim.bands) {
      alive.add('b' + b.id);
      alive.add('bc' + b.id);
    }
    for (const v of sim.villages) alive.add('v' + v.id);
    for (const c of sim.civs) if (c.alive) alive.add('c' + c.id);
    this.people.prune(alive);
    const spreads = new Map<string, number>();
    for (const v of sim.villages) spreads.set('v' + v.id, villageSpread(v.huts));
    for (const c of sim.livingCivs()) {
      const cap = sim.village(c.capitalId);
      if (cap) spreads.set('c' + c.id, villageSpread(cap.huts) * 0.5);
    }
    this.people.update(dtSeconds * this.walkSpeed, (key) => spreads.get(key) ?? (key.startsWith('bc') ? 0.3 : BAND_SPREAD));

    const r = Math.max(2, camera.tilePx * 0.16);

    // The zoom rule: how many people one circle stands for.
    const v = CONFIG.view;
    let perCircle = camera.tilePx >= v.zoomedInTilePx ? 1 : v.peoplePerCircleZoomedOut;
    const circlesAt = (per: number) => {
      let n = 0;
      for (const vil of sim.villages) n += Math.max(v.minCirclesPerVillage, Math.ceil(vil.population / per));
      for (const b of sim.bands) n += Math.max(v.minCirclesPerVillage, Math.ceil(b.population / per));
      return n;
    };
    while (circlesAt(perCircle) > v.maxCircles) perCircle *= 1.5;
    this.peoplePerCircle = perCircle;
    this.circlesDrawn = 0;

    for (const vil of sim.villages) this.drawHuts(vil.x + 0.5, vil.y + 0.5, vil.huts, vil.color);
    for (const vil of sim.villages) this.drawVillage(vil, r);
    for (const b of sim.bands) {
      const color = b.civId !== null ? sim.civ(b.civId)?.color ?? BAND_COLOR : BAND_COLOR;
      this.drawGroup('b' + b.id, b.x, b.y, b.population, color, BAND_SPREAD, r);
    }
    // Chiefs: always drawn bigger, with a gold outline, at every zoom.
    this.chiefSpots.clear();
    for (const civ of sim.livingCivs()) {
      const cap = sim.village(civ.capitalId);
      if (!cap) continue;
      this.drawChief('c' + civ.id, cap.x + 0.5, cap.y + 0.5, civ.color, villageSpread(cap.huts) * 0.5, civ.chiefId);
    }
    for (const b of sim.bands) if (b.civId === null) this.drawChief('bc' + b.id, b.x, b.y, BAND_COLOR, 0.3, b.chiefId);
    for (const vil of sim.villages) this.drawLabel(vil, sim.civ(vil.civId)?.capitalId === vil.id);

    this.effects.draw(ctx, camera, dtSeconds);
    if (this.brush) {
      const b = this.brush;
      const c = camera.worldToScreen(b.x, b.y);
      ctx.setLineDash([6, 5]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = b.color;
      ctx.beginPath();
      ctx.arc(c.x, c.y, b.r * camera.tilePx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  private borderVersion = -1;
  private borderImage: HTMLCanvasElement | null = null;
  private borderEdges = new Map<string, number[]>();

  /** Rebuild the tint image and the edge lines when claims change. */
  private buildBorders(sim: Sim): void {
    const { width, height } = sim.world;
    const img = document.createElement('canvas');
    img.width = width;
    img.height = height;
    const ictx = img.getContext('2d')!;
    const data = ictx.createImageData(width, height);
    const colorOfVillage = new Map<number, string>();
    const civOfVillage = new Map<number, number>();
    for (const v of sim.villages) {
      colorOfVillage.set(v.id, v.color);
      civOfVillage.set(v.id, v.civId);
    }
    const rgb = (hex: string) => {
      const n = parseInt(hex.slice(1), 16);
      return [n >> 16, (n >> 8) & 255, n & 255];
    };
    const civAt = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= width || y >= height) return -1;
      const o = sim.owner[y * width + x];
      return o ? civOfVillage.get(o) ?? -1 : -1;
    };
    this.borderEdges.clear();
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const o = sim.owner[y * width + x];
        if (!o) continue;
        const color = colorOfVillage.get(o);
        if (!color) continue;
        const [r, g, b] = rgb(color);
        const i = (y * width + x) * 4;
        data.data[i] = r;
        data.data[i + 1] = g;
        data.data[i + 2] = b;
        data.data[i + 3] = 95;
        // Border edges: where the next tile belongs to a different people (or nobody).
        const civ = civAt(x, y);
        const edges = this.borderEdges.get(color) ?? [];
        if (civAt(x - 1, y) !== civ) edges.push(x, y, x, y + 1);
        if (civAt(x + 1, y) !== civ) edges.push(x + 1, y, x + 1, y + 1);
        if (civAt(x, y - 1) !== civ) edges.push(x, y, x + 1, y);
        if (civAt(x, y + 1) !== civ) edges.push(x, y + 1, x + 1, y + 1);
        this.borderEdges.set(color, edges);
      }
    }
    ictx.putImageData(data, 0, 0);
    this.borderImage = img;
  }

  /** Claimed land is tinted with its people's colour, with a darker outline. */
  private drawBorders(sim: Sim): void {
    if (sim.claimVersion !== this.borderVersion || !this.borderImage) {
      this.buildBorders(sim);
      this.borderVersion = sim.claimVersion;
    }
    const { ctx, camera } = this;
    const tl = camera.worldToScreen(0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.borderImage!, tl.x, tl.y, sim.world.width * camera.tilePx, sim.world.height * camera.tilePx);
    ctx.lineWidth = Math.max(1.5, camera.tilePx * 0.14);
    ctx.lineCap = 'round';
    for (const [color, e] of this.borderEdges) {
      ctx.strokeStyle = shade(color, -70);
      ctx.beginPath();
      for (let i = 0; i < e.length; i += 4) {
        const a = camera.worldToScreen(e[i], e[i + 1]);
        const b = camera.worldToScreen(e[i + 2], e[i + 3]);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();
    }
  }

  /** Tiles in a drought get a dry, cracked-brown tint. */
  private drawDrought(sim: Sim): void {
    const { ctx, camera } = this;
    const { width, height } = sim.world;
    const px = camera.tilePx;
    ctx.fillStyle = 'rgba(176, 112, 40, 0.55)';
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!sim.inDrought(x, y)) continue;
        const p = camera.worldToScreen(x, y);
        ctx.fillRect(p.x, p.y, px + 0.5, px + 0.5);
      }
    }
  }

  /** Where each chief was drawn last frame, in world tiles, for clicking. */
  readonly chiefSpots = new Map<number, { x: number; y: number }>();

  private drawChief(key: string, cx: number, cy: number, color: string, spread: number, chiefId: number): void {
    const { ctx, camera } = this;
    const [w] = this.people.walkers(key, 1, spread);
    const wx = cx + w.ox;
    const wy = cy + w.oy;
    this.chiefSpots.set(chiefId, { x: wx, y: wy });
    const p = camera.worldToScreen(wx, wy);
    const r = Math.max(4.5, camera.tilePx * 0.32);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = Math.max(2, r * 0.4);
    ctx.strokeStyle = '#ffd34d';
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, r + ctx.lineWidth + 1, 0, Math.PI * 2);
    ctx.stroke();
  }

  /** Visual walking speed; set from the game speed so people hurry at fast speed. */
  walkSpeed = 1;
  peoplePerCircle = 10;
  circlesDrawn = 0;

  private drawHuts(cx: number, cy: number, huts: number, color: string): void {
    const { ctx, camera } = this;
    const size = Math.max(2.5, camera.tilePx * 0.32);
    // Brown huts with a roof edge in the village colour.
    ctx.fillStyle = '#8a6440';
    ctx.strokeStyle = shade(color, -30);
    ctx.lineWidth = Math.max(1, size * 0.3);
    for (let i = 0; i < huts; i++) {
      const [ox, oy] = hutOffset(i);
      const p = camera.worldToScreen(cx + ox, cy + oy);
      // A small triangle: the placeholder hut.
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - size);
      ctx.lineTo(p.x + size, p.y + size * 0.7);
      ctx.lineTo(p.x - size, p.y + size * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  private drawGroup(key: string, cx: number, cy: number, population: number, color: string, spread: number, r: number): void {
    const { ctx, camera } = this;
    const count = population <= 0 ? 0 : Math.max(CONFIG.view.minCirclesPerVillage, Math.ceil(population / this.peoplePerCircle));
    this.circlesDrawn += count;
    const walkers = this.people.walkers(key, count, spread);
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 1;
    for (const w of walkers) {
      const p = camera.worldToScreen(cx + w.ox, cy + w.oy);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  private drawVillage(vil: Village, r: number): void {
    const { ctx, camera } = this;
    const cx = vil.x + 0.5;
    const cy = vil.y + 0.5;
    const color = vil.color;
    const c = camera.worldToScreen(cx, cy);
    // Village centre: a ring in the village colour.
    const ring = Math.max(5, camera.tilePx * 0.7);
    ctx.lineWidth = Math.max(2, camera.tilePx * 0.15);
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath();
    ctx.arc(c.x, c.y, ring + 1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(c.x, c.y, ring, 0, Math.PI * 2);
    ctx.stroke();

    this.drawGroup('v' + vil.id, cx, cy, vil.population, color, villageSpread(vil.huts), r);
  }

  private drawLabel(vil: Village, isCapital: boolean): void {
    const { ctx, camera } = this;
    // Zoomed far out, only capitals are named so labels don't pile up.
    if (!isCapital && camera.tilePx < CONFIG.view.allLabelsTilePx) return;
    const c = camera.worldToScreen(vil.x + 0.5, vil.y + 0.5);
    const fontPx = Math.max(11, Math.min(16, camera.tilePx * 0.9));
    ctx.font = `600 ${fontPx}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const ly = c.y - villageSpread(vil.huts) * camera.tilePx - 4;
    const text = `${vil.name} (${vil.population})`;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.strokeText(text, c.x, ly);
    ctx.fillStyle = '#fff';
    ctx.fillText(text, c.x, ly);
  }
}
