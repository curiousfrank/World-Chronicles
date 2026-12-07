// Battle markers: finds where soldiers are fighting right now, so the map can
// show a pulsing crossed-swords icon there. Drawing only: reads the sim, never
// changes it.

import type { Sim } from '../sim/sim';
import { CONFIG } from '../config';

export interface Battle {
  id: number;
  /** Middle of the fighting, in tiles (smoothed so the icon does not jump). */
  x: number;
  y: number;
  /** Soldiers fighting there right now. */
  fighters: number;
  civA: number;
  civB: number;
  place: string;
  /** Last month anyone fought here. */
  lastTick: number;
  /** Seconds since this battle was first seen, for the "new" flash. */
  age: number;
}

export class BattleTracker {
  battles: Battle[] = [];
  private nextId = 1;
  private lastTickSeen = -1;

  clear(): void {
    this.battles = [];
    this.lastTickSeen = -1;
  }

  update(sim: Sim, dtSeconds: number): void {
    for (const b of this.battles) b.age += dtSeconds;
    // Soldiers only move once a month, so only re-count then.
    if (sim.tick === this.lastTickSeen) return;
    this.lastTickSeen = sim.tick;
    const cfg = CONFIG.battles;

    const groups = new Map<Battle, { x: number; y: number; n: number; civs: Map<number, number> }>();
    for (const s of sim.war.soldiers) {
      if (s.state !== 'fight' || s.hp <= 0 || s.foeId === null) continue;
      let best: Battle | null = null;
      let bestD = cfg.groupTiles;
      for (const b of this.battles) {
        const d = Math.hypot(b.x - s.x, b.y - s.y);
        if (d < bestD) {
          bestD = d;
          best = b;
        }
      }
      if (!best) {
        best = { id: this.nextId++, x: s.x, y: s.y, fighters: 0, civA: s.civId, civB: -1, place: '', lastTick: sim.tick, age: 0 };
        this.battles.push(best);
      }
      let g = groups.get(best);
      if (!g) groups.set(best, (g = { x: 0, y: 0, n: 0, civs: new Map() }));
      g.x += s.x;
      g.y += s.y;
      g.n++;
      g.civs.set(s.civId, (g.civs.get(s.civId) ?? 0) + 1);
    }

    for (const b of this.battles) {
      const g = groups.get(b);
      if (!g) {
        b.fighters = 0;
        continue;
      }
      const mx = g.x / g.n;
      const my = g.y / g.n;
      const fresh = b.fighters === 0 && b.place === '';
      b.x = fresh ? mx : b.x + (mx - b.x) * 0.35;
      b.y = fresh ? my : b.y + (my - b.y) * 0.35;
      b.fighters = g.n;
      const sides = [...g.civs.entries()].sort((a, c) => c[1] - a[1]);
      if (sides.length >= 2) {
        // Keep the two sides in a fixed order so the alert text does not flip.
        b.civA = Math.min(sides[0][0], sides[1][0]);
        b.civB = Math.max(sides[0][0], sides[1][0]);
        b.lastTick = sim.tick;
        if (!b.place) b.place = sim.nearestVillage(Math.floor(b.x), Math.floor(b.y))?.name ?? 'the borderlands';
      }
    }

    // A battle needs two sides; one that has gone quiet fades after a few months.
    this.battles = this.battles.filter((b) => (b.place !== '' || b.fighters > 0) && sim.tick - b.lastTick <= cfg.lingerMonths);
    // Two fights that drift together become one battle.
    for (let i = 0; i < this.battles.length; i++) {
      for (let j = this.battles.length - 1; j > i; j--) {
        const a = this.battles[i];
        const b = this.battles[j];
        if (Math.hypot(a.x - b.x, a.y - b.y) < cfg.groupTiles * 0.6) {
          a.fighters += b.fighters;
          a.lastTick = Math.max(a.lastTick, b.lastTick);
          this.battles.splice(j, 1);
        }
      }
    }
  }

  /** Battles with two sides, biggest first. */
  shown(): Battle[] {
    return this.battles.filter((b) => b.place !== '').sort((a, b) => b.fighters - a.fighters);
  }
}

/** Draw the crossed-swords badge, centred on (x, y), r = badge radius. */
export function paintSwordsBadge(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, pulse: number, quiet: boolean): void {
  // Rings that grow outward and fade: the "something is happening here" pulse.
  if (!quiet) {
    for (let k = 0; k < 2; k++) {
      const t = (pulse + k * 0.5) % 1;
      ctx.beginPath();
      ctx.arc(x, y, r * (1 + t * 1.6), 0, Math.PI * 2);
      ctx.lineWidth = Math.max(1.5, r * 0.16 * (1 - t));
      ctx.strokeStyle = `rgba(255, 92, 60, ${0.85 * (1 - t)})`;
      ctx.stroke();
    }
  }
  const beat = quiet ? 1 : 1 + Math.sin(pulse * Math.PI * 2) * 0.06;
  const R = r * beat;
  ctx.beginPath();
  ctx.arc(x, y + R * 0.08, R, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, R, 0, Math.PI * 2);
  ctx.fillStyle = quiet ? '#5a3a34' : '#9c2a1c';
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, R * 0.13);
  ctx.strokeStyle = '#f5d27a';
  ctx.stroke();

  // Two swords, crossed.
  const s = R * 0.62;
  for (const dir of [1, -1]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((dir * Math.PI) / 4);
    // blade
    ctx.beginPath();
    ctx.moveTo(-s * 0.11, s * 0.35);
    ctx.lineTo(-s * 0.11, -s * 0.85);
    ctx.lineTo(0, -s * 1.08);
    ctx.lineTo(s * 0.11, -s * 0.85);
    ctx.lineTo(s * 0.11, s * 0.35);
    ctx.closePath();
    ctx.fillStyle = '#eef2f6';
    ctx.fill();
    // guard
    ctx.fillStyle = '#f5d27a';
    ctx.fillRect(-s * 0.36, s * 0.33, s * 0.72, s * 0.16);
    // grip and pommel
    ctx.fillStyle = '#6b4224';
    ctx.fillRect(-s * 0.08, s * 0.49, s * 0.16, s * 0.4);
    ctx.beginPath();
    ctx.arc(0, s * 0.95, s * 0.11, 0, Math.PI * 2);
    ctx.fillStyle = '#f5d27a';
    ctx.fill();
    ctx.restore();
  }
}
