// Draws the world. Reads the simulation, never changes it.

import type { World } from '../sim/world';
import type { Sim, Village } from '../sim/sim';
import { CONFIG } from '../config';
import { Tile } from '../sim/tiles';
import { Camera } from './camera';
import { PeopleLayer } from './people';
import { Effects } from './effects';
import { ActorLayer, hutOffset, type Actor } from './actors';
import { paintFigure, roleScale, type FigureOpts } from './figures';
import { BattleTracker, paintSwordsBadge, type Battle } from './battles';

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
  return (1.2 + Math.sqrt(huts) * 0.32) * CONFIG.voxel.hutSpacing;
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
  readonly actors = new ActorLayer();
  readonly effects = new Effects();
  readonly battles = new BattleTracker();
  /** Where each battle badge was drawn this frame, for clicks (screen px). */
  readonly battleSpots: { battle: Battle; x: number; y: number; r: number }[] = [];
  private pulseClock = 0;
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

  /** How far between this month and the next we are (0-1), for smooth soldiers. */
  tickFraction = 0;

  draw(sim: Sim, dtSeconds: number): void {
    const world = sim.world;
    if (world !== this.mapWorld) {
      this.mapImage = this.buildMapImage(world);
      this.mapWorld = world;
      this.people.clear();
      this.actors.clear();
      this.effects.clear();
      this.battles.clear();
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
    // Only people near the screen count toward the 2,000 limit, so zooming in
    // on one area shows every person there individually.
    const tl0 = camera.screenToWorld(0, 0);
    const br0 = camera.screenToWorld(canvas.width, canvas.height);
    const onScreen = (x: number, y: number) => x > tl0.x - 8 && x < br0.x + 8 && y > tl0.y - 8 && y < br0.y + 8;
    const circlesAt = (per: number) => {
      let n = 0;
      for (const vil of sim.villages) if (onScreen(vil.x, vil.y)) n += Math.max(v.minCirclesPerVillage, Math.ceil(vil.population / per));
      for (const b of sim.bands) if (onScreen(b.x, b.y)) n += Math.max(v.minCirclesPerVillage, Math.ceil(b.population / per));
      return n;
    };
    while (circlesAt(perCircle) > v.maxCircles) perCircle *= 1.5;
    this.peoplePerCircle = perCircle;
    this.circlesDrawn = 0;

    this.actors.update(sim, dtSeconds * this.walkSpeed, perCircle, (vil) => onScreen(vil.x, vil.y));

    for (const vil of sim.villages) this.drawHuts(vil);
    for (const vil of sim.villages) this.drawVillage(vil);
    for (const b of sim.bands) {
      const color = b.civId !== null ? sim.civ(b.civId)?.color ?? BAND_COLOR : BAND_COLOR;
      this.drawGroup('b' + b.id, b.x, b.y, b.population, color, BAND_SPREAD, r);
    }
    this.drawWar(sim);

    // Chiefs: always drawn bigger, with a gold outline, at every zoom.
    this.chiefSpots.clear();
    for (const civ of sim.livingCivs()) {
      const cap = sim.village(civ.capitalId);
      if (!cap) continue;
      this.drawChief('c' + civ.id, cap.x + 0.5, cap.y + 0.5, civ.color, villageSpread(cap.huts) * 0.5, civ.chiefId);
    }
    for (const b of sim.bands) if (b.civId === null) this.drawChief('bc' + b.id, b.x, b.y, BAND_COLOR, 0.3, b.chiefId);
    // Night falls over the land (people are inside their huts).
    const dark = this.actors.darkness;
    if (dark > 0) {
      ctx.fillStyle = `rgba(10, 16, 48, ${dark * CONFIG.view.nightDarkness})`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    for (const vil of sim.villages) this.drawLabel(vil, sim.civ(vil.civId)?.capitalId === vil.id);

    this.battles.update(sim, dtSeconds);
    this.drawBattleBadges(dtSeconds);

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
        data.data[i + 3] = 70;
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
    this.drawFigure(p.x, p.y, color, { role: 'chief', moving: this.walkSpeed > 0, phase: performance.now() / 160, face: 1 });
    // A gold ring at the chief's feet so you can find them in a crowd.
    const r = Math.max(5, camera.tilePx * 0.3);
    ctx.strokeStyle = '#ffd34d';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r, r * 0.4, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  /** Soldiers, the fallen, and villages under siege. */
  private drawWar(sim: Sim): void {
    const { ctx, camera } = this;
    const ws = sim.war;
    // The fallen lie on the field for a while, fading.
    for (const f of ws.fallen) {
      const age = sim.tick - f.tick;
      const p = camera.worldToScreen(f.x, f.y);
      const h = Math.max(CONFIG.people.minFigurePx, camera.tilePx * 0.6);
      ctx.globalAlpha = Math.max(0, 1 - age / 36) * 0.85;
      ctx.fillStyle = '#7a1010';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, h * 0.3, h * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = sim.civ(f.civId)?.color ?? '#888';
      ctx.fillRect(p.x - h * 0.28, p.y - h * 0.08, h * 0.4, h * 0.13);
      ctx.fillStyle = '#e9c39b';
      ctx.beginPath();
      ctx.arc(p.x + h * 0.2, p.y - h * 0.02, h * 0.09, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    // Siege: a red ring that fills as the village is about to fall.
    for (const war of ws.wars) {
      if (war.over) continue;
      const v = sim.village(war.targetId);
      if (!v) continue;
      const prog = ws.siegeProgress(v);
      if (prog <= 0) continue;
      const c = camera.worldToScreen(v.x + 0.5, v.y + 0.5);
      const r = Math.max(14, camera.tilePx * 1.6);
      ctx.lineWidth = Math.max(3, camera.tilePx * 0.18);
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#ff3b30';
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
      ctx.stroke();
    }
    // Soldiers, smoothly between months, back to front.
    const f = this.tickFraction;
    const list = ws.soldiers
      .map((so) => ({ so, x: so.prevX + (so.x - so.prevX) * f, y: so.prevY + (so.y - so.prevY) * f }))
      .sort((a, b) => a.y - b.y);
    for (const { so, x, y } of list) {
      const p = camera.worldToScreen(x, y);
      if (p.x < -30 || p.y < -30 || p.x > this.canvas.width + 30 || p.y > this.canvas.height + 60) continue;
      const civ = sim.civ(so.civId);
      const moving = Math.abs(so.x - so.prevX) + Math.abs(so.y - so.prevY) > 0.01;
      const striking = ws.substep - so.lastStrike <= 2;
      const face = so.foeId !== null ? Math.sign((ws.soldiers.find((o) => o.id === so.foeId)?.x ?? so.x + 1) - so.x) || 1 : so.x >= so.prevX ? 1 : -1;
      this.drawFigure(p.x, p.y, civ?.color ?? '#888', {
        role: 'soldier',
        moving: moving && this.walkSpeed > 0,
        phase: (performance.now() / 120 + so.id) % 100,
        face,
        working: striking && this.walkSpeed > 0 ? (Math.floor(performance.now() / 180 + so.id) % 2 === 0) : false,
      });
      // A red flash when hit.
      if (ws.substep - so.lastHit <= 1) {
        const h = Math.max(CONFIG.people.minFigurePx, camera.tilePx * 0.6);
        ctx.fillStyle = 'rgba(255, 60, 40, 0.8)';
        ctx.beginPath();
        ctx.arc(p.x, p.y - h * 0.6, h * 0.18, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** Visual walking speed; set from the game speed so people hurry at fast speed. */
  walkSpeed = 1;
  peoplePerCircle = 10;
  circlesDrawn = 0;

  private drawHuts(vil: Village): void {
    const { ctx, camera } = this;
    const cx = vil.x + 0.5;
    const cy = vil.y + 0.5;
    const huts = vil.huts;
    const color = vil.color;
    const size = Math.max(2.5, camera.tilePx * 0.24);
    // The hut being built: a frame of poles that fills in as work goes on.
    if (vil.buildProgress > 0) {
      const [sx, sy] = this.actors.siteSpot(vil);
      const p = camera.worldToScreen(sx, sy);
      const done = Math.min(1, vil.buildProgress / CONFIG.huts.workMonthsPerHut);
      ctx.strokeStyle = '#6b4a2b';
      ctx.lineWidth = Math.max(1, size * 0.2);
      ctx.beginPath();
      ctx.moveTo(p.x - size, p.y + size * 0.7);
      ctx.lineTo(p.x, p.y - size);
      ctx.lineTo(p.x + size, p.y + size * 0.7);
      ctx.stroke();
      ctx.fillStyle = 'rgba(138, 100, 64, 0.85)';
      ctx.beginPath();
      ctx.moveTo(p.x - size, p.y + size * 0.7);
      ctx.lineTo(p.x - size + size * done, p.y + size * 0.7 - size * 1.7 * done);
      ctx.lineTo(p.x + size * done, p.y + size * 0.7);
      ctx.closePath();
      ctx.fill();
    }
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
    const sorted = [...walkers].sort((a, b) => a.oy - b.oy);
    const t = performance.now() / 150;
    sorted.forEach((w, i) => {
      const p = camera.worldToScreen(cx + w.ox, cy + w.oy);
      this.drawFigure(p.x, p.y, color, { role: 'wanderer', moving: this.walkSpeed > 0, phase: t + i, face: 1 });
    });
    return;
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

  private drawVillage(vil: Village): void {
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

    const actors = this.actors.actors(vil.id);
    this.circlesDrawn += actors.length;
    // Draw back to front so figures lower on screen overlap the ones behind.
    const visible = actors.filter((a) => a.state !== 'atHome').sort((a, b) => a.y - b.y);
    for (const a of visible) {
      const p = camera.worldToScreen(a.x, a.y);
      if (p.x < -20 || p.y < -20 || p.x > this.canvas.width + 20 || p.y > this.canvas.height + 40) continue;
      this.drawActor(a, p.x, p.y, color);
    }
  }


  private drawActor(a: Actor, x: number, y: number, color: string): void {
    this.drawFigure(x, y, color, {
      role: a.child ? 'child' : a.job,
      moving: a.moving,
      phase: a.phase,
      face: a.face,
      working: a.state === 'working' && a.timer > 0,
      carrying: a.carrying,
    });
  }

  /**
   * A little person: head, tunic in their people's colour, swinging legs and
   * arms. Feet are at (x, y). Placeholder art: simple shapes only.
   */
  private drawFigure(x: number, y: number, color: string, o: FigureOpts): void {
    // Never smaller than a readable figurine, even zoomed far out.
    const h = Math.max(CONFIG.people.minFigurePx * (o.role === 'child' ? 0.75 : 1), Math.round(this.camera.tilePx * roleScale(o.role)));
    // Drawing a figure from shapes is slow when there are thousands, so each
    // pose is drawn once into a small picture and then stamped.
    const frames = 4;
    const frame = o.moving || o.working ? ((Math.floor((o.phase / (Math.PI * 2)) * frames) % frames) + frames) % frames : 0;
    const key = `${color}|${h}|${o.role}|${o.moving ? 1 : 0}|${o.working ? 1 : 0}|${o.carrying ?? ''}|${o.face}|${frame}`;
    let sprite = this.sprites.get(key);
    if (!sprite) {
      if (this.sprites.size > 5000) this.sprites.clear(); // zoom changes make old sizes useless
      const w = Math.ceil(h * 1.5);
      const ht = Math.ceil(h * 1.65);
      sprite = document.createElement('canvas');
      sprite.width = w;
      sprite.height = ht;
      const sctx = sprite.getContext('2d')!;
      paintFigure(sctx, w / 2, h * 1.45, h, color, { ...o, phase: ((frame + 0.5) / frames) * Math.PI * 2 });
      this.sprites.set(key, sprite);
    }
    this.ctx.drawImage(sprite, Math.round(x - sprite.width / 2), Math.round(y - h * 1.45));
  }

  private sprites = new Map<string, HTMLCanvasElement>();

  /** Crossed swords over each battle; ones off screen sit at the edge, pointing the way. */
  private drawBattleBadges(dt: number): void {
    const { ctx, canvas, camera } = this;
    this.pulseClock = (this.pulseClock + dt / 1.3) % 1;
    this.battleSpots.length = 0;
    const r = CONFIG.battles.badgePx;
    const pad = r + 10;
    for (const b of this.battles.shown()) {
      const quiet = b.fighters === 0;
      const c = camera.worldToScreen(b.x, b.y);
      // Zoomed in, float the badge above the fighting so it does not hide it.
      c.y -= Math.min(70, camera.tilePx * 2.2);
      const inside = c.x >= pad && c.y >= pad && c.x <= canvas.width - pad && c.y <= canvas.height - pad;
      let x = c.x;
      let y = c.y;
      if (!inside) {
        x = Math.max(pad, Math.min(canvas.width - pad, c.x));
        y = Math.max(pad, Math.min(canvas.height - pad, c.y));
        // Arrow from the badge toward the battle.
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
      // "New!" flash for the first few seconds.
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

  /** The battle badge under a screen point, if any. */
  battleAt(sx: number, sy: number): Battle | null {
    for (const s of this.battleSpots) if (Math.hypot(s.x - sx, s.y - sy) <= s.r) return s.battle;
    return null;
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
