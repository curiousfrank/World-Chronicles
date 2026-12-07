// 3D camera: a perspective view that looks steeply down on the whole island
// and swoops low, toward the horizon, as you zoom in on a town or a battle.
// Drawing only. Pan, zoom, fly to a spot, turn around the middle of the
// screen, and tilt (lower or raise the view) by dragging.
//
// "tilePx" is the zoom: how many pixels one tile covers at the middle of the
// screen. Nearer things look bigger and farther things smaller.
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
  /** Extra tilt the player has added by dragging (radians; + looks more downward). */
  tilt = 0;
  /** Height of most land, where clicks land. */
  groundY = 1;
  w = 1;
  h = 1;
  readonly three = new THREE.PerspectiveCamera(CONFIG.camera.fovDeg, 1, 0.1, 2000);
  private readonly tanHalf = Math.tan((CONFIG.camera.fovDeg * Math.PI) / 360);
  /** What the matrices were last worked out for, to skip repeat work. */
  private synced = '';
  private v = new THREE.Vector3();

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

  /** 0 when zoomed far out, 1 when zoomed right in: how low the camera swoops. */
  get lowness(): number {
    const c = CONFIG.camera;
    const a = Math.log(c.lowFromTilePx);
    const b = Math.log(CONFIG.view.maxTilePx);
    return Math.max(0, Math.min(1, (Math.log(this.tilePx) - a) / (b - a)));
  }

  /** How steeply the camera looks down, in radians. */
  get pitch(): number {
    const c = CONFIG.camera;
    const t = this.lowness;
    const e = t * t * (3 - 2 * t);
    const deg = c.pitchFarDeg + (c.pitchNearDeg - c.pitchFarDeg) * e;
    return Math.max((c.minPitchDeg * Math.PI) / 180, Math.min((c.maxPitchDeg * Math.PI) / 180, (deg * Math.PI) / 180 + this.tilt));
  }

  /** Raise or lower the view (from dragging up and down). */
  tiltBy(radians: number): void {
    const c = CONFIG.camera;
    this.tilt = Math.max(((c.minPitchDeg - c.pitchFarDeg) * Math.PI) / 180, Math.min(((c.maxPitchDeg - c.pitchNearDeg) * Math.PI) / 180, this.tilt + radians));
  }

  /** Distance from the camera to the middle of the screen, in tiles. */
  get distance(): number {
    return this.h / 2 / (this.tilePx * this.tanHalf);
  }

  /** Pixels per tile at a world point (things far away are smaller). */
  scaleAt(wx: number, wy: number, h = this.groundY): number {
    this.sync();
    const p = this.three.position;
    const d = Math.hypot(wx - p.x, h - p.y, wy - p.z);
    return (this.h / 2) / (Math.max(0.5, d) * this.tanHalf);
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
    this.sync();
  }

  private sync(): void {
    const key = `${this.cx},${this.cy},${this.tilePx},${this.yaw},${this.tilt},${this.w},${this.h},${this.groundY}`;
    if (key === this.synced) return;
    this.synced = key;
    this.refresh();
    const c = this.three;
    const d = this.distance;
    c.aspect = this.w / Math.max(1, this.h);
    const center = new THREE.Vector3(this.cx, this.groundY, this.cy);
    c.position.copy(center).addScaledVector(this.fwd, -d);
    c.up.set(0, 1, 0);
    c.lookAt(center);
    c.near = Math.max(0.05, d * 0.02);
    c.far = d * 40 + 200;
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    c.matrixWorldInverse.copy(c.matrixWorld).invert();
  }

  /** Fit the whole map on screen. */
  fit(mapW: number, mapH: number, screenW: number, screenH: number): void {
    this.flight = null;
    this.setViewport(screenW, screenH);
    const v = CONFIG.view;
    const diag = (mapW + mapH) * 0.72;
    const px = Math.min(screenW / diag, screenH / (diag * Math.sin((CONFIG.camera.pitchFarDeg * Math.PI) / 180) + 4)) * 0.85;
    this.tilePx = Math.max(v.minTilePx, Math.min(v.maxTilePx, px));
    this.cx = mapW / 2;
    this.cy = mapH / 2;
  }

  worldToScreen(wx: number, wy: number, h = this.groundY): { x: number; y: number } {
    this.sync();
    const v = this.v.set(wx, h, wy).applyMatrix4(this.three.matrixWorldInverse);
    // Behind the camera: somewhere far off screen.
    if (v.z > -0.01) return { x: -1e5, y: -1e5 };
    v.applyMatrix4(this.three.projectionMatrix);
    return { x: (v.x + 1) * 0.5 * this.w, y: (1 - v.y) * 0.5 * this.h };
  }

  /** The point on the ground (at land height) under a screen pixel. */
  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    this.sync();
    const nx = (sx / this.w) * 2 - 1;
    const ny = 1 - (sy / this.h) * 2;
    const p = this.three.position;
    const dir = this.v.set(nx, ny, 0.5).unproject(this.three).sub(p).normalize();
    // Rays at or above the horizon never meet the ground: stop them far away.
    const maxT = this.distance * 30;
    const t = dir.y < -1e-4 ? Math.min(maxT, (this.groundY - p.y) / dir.y) : maxT;
    return { x: p.x + dir.x * t, y: p.z + dir.z * t };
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

  /** Face a direction at once, with no turn. */
  setYaw(radians: number): void {
    this.yaw = radians;
    this.targetYaw = radians;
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
