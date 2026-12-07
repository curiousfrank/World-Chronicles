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
    this.flight = null;
    const v = CONFIG.view;
    this.tilePx = Math.max(v.minTilePx, Math.min(v.maxTilePx, Math.min(screenW / mapW, screenH / mapH) * 0.95));
    this.x = mapW / 2 - screenW / this.tilePx / 2;
    this.y = mapH / 2 - screenH / this.tilePx / 2;
  }

  /** A smooth flight to a spot, if one is under way. */
  private flight: {
    fromX: number; fromY: number; fromPx: number;
    target: () => { x: number; y: number } | null;
    toPx: number; t: number; seconds: number;
  } | null = null;

  get flying(): boolean {
    return this.flight !== null;
  }

  /** Fly smoothly to a spot (which may keep moving) and zoom to toPx. */
  flyTo(target: () => { x: number; y: number } | null, toPx: number, seconds: number, screenW: number, screenH: number): void {
    const c = this.screenToWorld(screenW / 2, screenH / 2);
    this.flight = { fromX: c.x, fromY: c.y, fromPx: this.tilePx, target, toPx, t: 0, seconds };
  }

  stopFlight(): void {
    this.flight = null;
  }

  /** Move the camera along its flight. Call once a frame. */
  update(dt: number, screenW: number, screenH: number): void {
    const f = this.flight;
    if (!f) return;
    const goal = f.target();
    if (!goal) {
      this.flight = null;
      return;
    }
    f.t = Math.min(1, f.t + dt / f.seconds);
    const e = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2; // ease in and out
    const v = CONFIG.view;
    this.tilePx = Math.max(v.minTilePx, Math.min(v.maxTilePx, f.fromPx * Math.pow(f.toPx / f.fromPx, e)));
    const cx = f.fromX + (goal.x - f.fromX) * e;
    const cy = f.fromY + (goal.y - f.fromY) * e;
    this.x = cx - screenW / this.tilePx / 2;
    this.y = cy - screenH / this.tilePx / 2;
    if (f.t >= 1) this.flight = null;
  }

  panByPixels(dx: number, dy: number): void {
    this.flight = null;
    this.x -= dx / this.tilePx;
    this.y -= dy / this.tilePx;
  }

  /** Zoom in or out, keeping the point under the mouse fixed. */
  zoomAt(screenX: number, screenY: number, factor: number): void {
    const v = CONFIG.view;
    this.flight = null;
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
