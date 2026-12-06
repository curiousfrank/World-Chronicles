// Draws the world. Reads the simulation, never changes it.

import type { World } from '../sim/world';
import type { Sim } from '../sim/sim';
import { Tile } from '../sim/tiles';
import { Camera } from './camera';
import { PeopleLayer } from './people';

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
const VILLAGE_SPREAD = 2.2; // tiles

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  /** The map drawn once at 1 pixel per tile, then scaled up each frame. */
  private mapImage: HTMLCanvasElement | null = null;
  private mapWorld: World | null = null;
  readonly people = new PeopleLayer();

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
    }
    const { ctx, canvas, camera } = this;
    ctx.fillStyle = '#1b2a44';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.imageSmoothingEnabled = false;
    const tl = camera.worldToScreen(0, 0);
    ctx.drawImage(this.mapImage!, tl.x, tl.y, world.width * camera.tilePx, world.height * camera.tilePx);

    // Keep the wandering circles in step with what exists in the sim.
    const alive = new Set<string>();
    for (const b of sim.bands) alive.add('b' + b.id);
    for (const v of sim.villages) alive.add('v' + v.id);
    this.people.prune(alive);
    this.people.update(dtSeconds, (key) => (key[0] === 'b' ? BAND_SPREAD : VILLAGE_SPREAD));

    const r = Math.max(2, camera.tilePx * 0.16);

    for (const v of sim.villages) this.drawVillage(v.id, v.x + 0.5, v.y + 0.5, v.population, v.color, v.name, r);
    for (const b of sim.bands) this.drawGroup('b' + b.id, b.x, b.y, b.population, BAND_COLOR, BAND_SPREAD, r);
  }

  private drawGroup(key: string, cx: number, cy: number, population: number, color: string, spread: number, r: number): void {
    const { ctx, camera } = this;
    // Step 3: one circle per person, capped so huge villages stay readable.
    // (Step 4 replaces this with the zoom rule.)
    const count = Math.max(2, Math.min(population, 60));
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

  private drawVillage(id: number, cx: number, cy: number, population: number, color: string, name: string, r: number): void {
    const { ctx, camera } = this;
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

    this.drawGroup('v' + id, cx, cy, population, color, VILLAGE_SPREAD, r);

    // Name label above the village.
    const fontPx = Math.max(11, Math.min(16, camera.tilePx * 0.9));
    ctx.font = `600 ${fontPx}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const ly = c.y - VILLAGE_SPREAD * camera.tilePx - 4;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.strokeText(`${name} (${population})`, c.x, ly);
    ctx.fillStyle = '#fff';
    ctx.fillText(`${name} (${population})`, c.x, ly);
  }
}
