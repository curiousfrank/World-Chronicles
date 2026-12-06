// Draws the world. Reads the simulation, never changes it.

import type { World } from '../sim/world';
import { Tile } from '../sim/tiles';
import { Camera } from './camera';

// Placeholder colours: simple flat squares, no art yet.
const TILE_COLORS: Record<Tile, [number, number, number]> = {
  [Tile.Water]: [46, 98, 168],
  [Tile.Grassland]: [120, 182, 86],
  [Tile.Forest]: [44, 120, 62],
  [Tile.Desert]: [222, 200, 128],
  [Tile.Mountains]: [128, 122, 116],
};

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  /** The map drawn once at 1 pixel per tile, then scaled up each frame. */
  private mapImage: HTMLCanvasElement | null = null;
  private mapWorld: World | null = null;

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

  draw(world: World): void {
    if (world !== this.mapWorld) {
      this.mapImage = this.buildMapImage(world);
      this.mapWorld = world;
    }
    const { ctx, canvas, camera } = this;
    ctx.fillStyle = '#1b2a44';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.imageSmoothingEnabled = false;
    const tl = camera.worldToScreen(0, 0);
    ctx.drawImage(this.mapImage!, tl.x, tl.y, world.width * camera.tilePx, world.height * camera.tilePx);
  }
}
