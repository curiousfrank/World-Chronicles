// 3D camera: a tilted, turnable view looking down on the island.
// Drawing only. Same controls as the flat camera (pan, zoom, fly to a spot),
// plus turning around the point at the middle of the screen.
//
// World tiles map to 3D as: tile x -> X, tile y -> Z, height -> Y (up).

import * as THREE from 'three';
import { CONFIG } from '../config';

export interface Projector {
  tilePx: number;
  worldToScreen(wx: number, wy: number, h?: number): { x: number; y: number };
}

export class Camera3D implements Projector {
  /** Pixels on screen per tile. */
  tilePx = 8;
  /** The world point (in tiles) at the middle of the screen. */
  cx = 48;
  cy = 48;
  /** Which way we look from (radians around the up axis). */
  yaw = Math.PI / 4;
  private targetYaw = Math.PI / 4;
  readonly pitch = (CONFIG.voxel.pitchDeg * Math.PI) / 180;
  /** Height of most land, where clicks land. */
  groundY = 1;
  w = 1;
  h = 1;
  readonly three = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);

  // Camera basis, kept up to date by refresh().
  private right = new THREE.Vector3();
  private up = new THREE.Vector3();
  private fwd = new THREE.Vector3();

  constructor() {
    this.refresh();
  }

  setViewport(w: number, h: number): void {
    this.w = w;
    this.h = h;
  }

  private refresh(): void {
    const cp = Math.cos(this.pitch);
    const o = new THREE.Vector3(cp * Math.cos(this.yaw), Math.sin(this.pitch), cp * Math.sin(this.yaw));
    this.fwd.copy(o).multiplyScalar(-1);
    this.right.crossVectors(this.fwd, new THREE.Vector3(0, 1, 0)).normalize();
    this.up.crossVectors(this.right, this.fwd).normalize();
  }

  /** Sync the three.js camera with our numbers. Call before rendering. */
  apply(): void {
    this.refresh();
    const c = this.three;
    const hw = this.w / 2 / this.tilePx;
    const hh = this.h / 2 / this.tilePx;
    c.left = -hw;
    c.right = hw;
    c.top = hh;
    c.bottom = -hh;
    const center = new THREE.Vector3(this.cx, this.groundY, this.cy);
    c.position.copy(center).addScaledVector(this.fwd, -300);
    c.up.set(0, 1, 0);
    c.lookAt(center);
    c.near = 1;
    c.far = 700;
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
  }

  /** Fit the whole map on screen. */
  fit(mapW: number, mapH: number, screenW: number, screenH: number): void {
    this.flight = null;
    this.setViewport(screenW, screenH);
    const v = CONFIG.view;
    const diag = (mapW + mapH) * 0.72;
    const px = Math.min(screenW / diag, screenH / (diag * Math.sin(this.pitch) + 4)) * 0.95;
    this.tilePx = Math.max(v.minTilePx, Math.min(v.maxTilePx, px));
    this.cx = mapW / 2;
    this.cy = mapH / 2;
  }

  worldToScreen(wx: number, wy: number, h = this.groundY): { x: number; y: number } {
    this.refresh();
    const dx = wx - this.cx;
    const dy = h - this.groundY;
    const dz = wy - this.cy;
    const r = this.right;
    const u = this.up;
    return {
      x: this.w / 2 + (dx * r.x + dy * r.y + dz * r.z) * this.tilePx,
      y: this.h / 2 - (dx * u.x + dy * u.y + dz * u.z) * this.tilePx,
    };
  }

  /** The point on the ground (at land height) under a screen pixel. */
  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    this.refresh();
    const a = (sx - this.w / 2) / this.tilePx;
    const b = -(sy - this.h / 2) / this.tilePx;
    const px = this.cx + this.right.x * a + this.up.x * b;
    const py = this.groundY + this.right.y * a + this.up.y * b;
    const pz = this.cy + this.right.z * a + this.up.z * b;
    const t = (this.groundY - py) / this.fwd.y;
    return { x: px + this.fwd.x * t, y: pz + this.fwd.z * t };
  }

  panByPixels(dx: number, dy: number): void {
    this.flight = null;
    const a = this.screenToWorld(this.w / 2, this.h / 2);
    const b = this.screenToWorld(this.w / 2 + dx, this.h / 2 + dy);
    this.cx -= b.x - a.x;
    this.cy -= b.y - a.y;
  }

  /** Zoom in or out, keeping the point under the mouse fixed. */
  zoomAt(sx: number, sy: number, factor: number): void {
    this.flight = null;
    const v = CONFIG.view;
    const before = this.screenToWorld(sx, sy);
    this.tilePx = Math.max(v.minTilePx, Math.min(v.maxTilePx, this.tilePx * factor));
    const after = this.screenToWorld(sx, sy);
    this.cx += before.x - after.x;
    this.cy += before.y - after.y;
  }

  /** Turn the view by a quarter (dir = 1 or -1), smoothly. */
  turn(dir: number): void {
    this.targetYaw += (dir * Math.PI) / 2;
  }

  /** Turn freely by an angle (from dragging). */
  turnBy(radians: number): void {
    this.yaw += radians;
    this.targetYaw = this.yaw;
  }

  // ---------------------------------------------------------------- flights

  private flight: {
    fromX: number; fromY: number; fromPx: number;
    target: () => { x: number; y: number } | null;
    toPx: number; t: number; seconds: number;
  } | null = null;

  get flying(): boolean {
    return this.flight !== null;
  }

  flyTo(target: () => { x: number; y: number } | null, toPx: number, seconds: number, screenW: number, screenH: number): void {
    this.setViewport(screenW, screenH);
    this.flight = { fromX: this.cx, fromY: this.cy, fromPx: this.tilePx, target, toPx, t: 0, seconds };
  }

  stopFlight(): void {
    this.flight = null;
  }

  update(dt: number, screenW: number, screenH: number): void {
    this.setViewport(screenW, screenH);
    // Smooth quarter turns.
    const dYaw = this.targetYaw - this.yaw;
    if (Math.abs(dYaw) > 0.0005) this.yaw += dYaw * Math.min(1, dt * 8);
    else this.yaw = this.targetYaw;

    const f = this.flight;
    if (!f) return;
    const goal = f.target();
    if (!goal) {
      this.flight = null;
      return;
    }
    f.t = Math.min(1, f.t + dt / f.seconds);
    const e = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2;
    const v = CONFIG.view;
    this.tilePx = Math.max(v.minTilePx, Math.min(v.maxTilePx, f.fromPx * Math.pow(f.toPx / f.fromPx, e)));
    this.cx = f.fromX + (goal.x - f.fromX) * e;
    this.cy = f.fromY + (goal.y - f.fromY) * e;
    if (f.t >= 1) this.flight = null;
  }
}
