// Camera: where we are looking and how zoomed in. Drawing only.

import { CONFIG } from '../config';

export class Camera {
  /** Pixels per tile on screen. */
  tilePx = 8;
  /** World position (in tiles) at the top-left of the screen. */
  x = 0;
  y = 0;

  /** Fit the whole map in a screen of the given size. */
  fit(mapW: number, mapH: number, screenW: number, screenH: number): void {
    const v = CONFIG.view;
    this.tilePx = Math.max(v.minTilePx, Math.min(v.maxTilePx, Math.min(screenW / mapW, screenH / mapH) * 0.95));
    this.x = mapW / 2 - screenW / this.tilePx / 2;
    this.y = mapH / 2 - screenH / this.tilePx / 2;
  }

  panByPixels(dx: number, dy: number): void {
    this.x -= dx / this.tilePx;
    this.y -= dy / this.tilePx;
  }

  /** Zoom in or out, keeping the point under the mouse fixed. */
  zoomAt(screenX: number, screenY: number, factor: number): void {
    const v = CONFIG.view;
    const before = this.screenToWorld(screenX, screenY);
    this.tilePx = Math.max(v.minTilePx, Math.min(v.maxTilePx, this.tilePx * factor));
    this.x = before.x - screenX / this.tilePx;
    this.y = before.y - screenY / this.tilePx;
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return { x: this.x + sx / this.tilePx, y: this.y + sy / this.tilePx };
  }

  worldToScreen(wx: number, wy: number): { x: number; y: number } {
    return { x: (wx - this.x) * this.tilePx, y: (wy - this.y) * this.tilePx };
  }
}
