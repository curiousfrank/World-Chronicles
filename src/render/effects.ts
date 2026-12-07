// Short visual effects for god powers. Drawing only.

import type { Projector } from '../render3d/camera3d';

type Effect =
  | { kind: 'food'; x: number; y: number; r: number; age: number; bits: { ox: number; oy: number; vy: number }[] }
  | { kind: 'drought'; x: number; y: number; r: number; age: number }
  | { kind: 'lightning'; x: number; y: number; r: number; age: number; bolts: { x: number; y: number; path: [number, number][] }[] }
  | { kind: 'fire'; x: number; y: number; age: number; life: number };

export class Effects {
  private list: Effect[] = [];

  food(x: number, y: number, r: number): void {
    const bits = Array.from({ length: 40 }, () => {
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random()) * r;
      return { ox: Math.cos(a) * d, oy: Math.sin(a) * d, vy: 0.6 + Math.random() * 0.8 };
    });
    this.list.push({ kind: 'food', x, y, r, age: 0, bits });
  }

  drought(x: number, y: number, r: number): void {
    this.list.push({ kind: 'drought', x, y, r, age: 0 });
  }

  /** Lightning at the brush; bolts hit each target point (village centres). */
  lightning(x: number, y: number, r: number, targets: { x: number; y: number }[]): void {
    const points = targets.length > 0 ? targets : [{ x, y }];
    const bolts = points.map((t) => {
      const path: [number, number][] = [];
      const top = t.y - 14;
      let px = t.x + (Math.random() - 0.5) * 4;
      for (let i = 0; i <= 10; i++) {
        const py = top + ((t.y - top) * i) / 10;
        path.push([px, py]);
        px += (Math.random() - 0.5) * 1.6;
        if (i === 9) px = t.x;
      }
      return { x: t.x, y: t.y, path };
    });
    this.list.push({ kind: 'lightning', x, y, r, age: 0, bolts });
    for (const t of targets) this.list.push({ kind: 'fire', x: t.x, y: t.y, age: 0, life: 2.5 });
  }

  clear(): void {
    this.list = [];
  }

  draw(ctx: CanvasRenderingContext2D, camera: Projector, dt: number): void {
    const keep: Effect[] = [];
    for (const e of this.list) {
      e.age += dt;
      const alive = this.drawOne(ctx, camera, e);
      if (alive) keep.push(e);
    }
    this.list = keep;
  }

  private drawOne(ctx: CanvasRenderingContext2D, camera: Projector, e: Effect): boolean {
    const c = camera.worldToScreen(e.x, e.y);
    const px = camera.tilePx;
    switch (e.kind) {
      case 'food': {
        const life = 1.8;
        if (e.age > life) return false;
        const t = e.age / life;
        // Expanding golden ring.
        ctx.strokeStyle = `rgba(255, 214, 90, ${1 - t})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(c.x, c.y, e.r * px * (0.4 + t * 0.6), 0, Math.PI * 2);
        ctx.stroke();
        // Falling grain: little golden squares dropping in and fading.
        ctx.fillStyle = `rgba(255, 220, 110, ${1 - t})`;
        const s = Math.max(3, px * 0.25);
        for (const b of e.bits) {
          const p = camera.worldToScreen(e.x + b.ox, e.y + b.oy - (1 - t) * 3 * b.vy);
          ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
        }
        return true;
      }
      case 'drought': {
        const life = 1.5;
        if (e.age > life) return false;
        const t = e.age / life;
        ctx.fillStyle = `rgba(200, 120, 40, ${0.45 * (1 - t)})`;
        ctx.beginPath();
        ctx.arc(c.x, c.y, e.r * px, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(255, 170, 60, ${1 - t})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(c.x, c.y, e.r * px * (1 + t * 0.3), 0, Math.PI * 2);
        ctx.stroke();
        return true;
      }
      case 'lightning': {
        const life = 0.7;
        if (e.age > life) return false;
        const t = e.age / life;
        // Whole-screen flash at the start.
        if (e.age < 0.12) {
          ctx.fillStyle = `rgba(255,255,255,${0.35 * (1 - e.age / 0.12)})`;
          ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
        }
        const flicker = Math.random() < 0.8 ? 1 : 0.3;
        for (const b of e.bolts) {
          ctx.strokeStyle = `rgba(200, 230, 255, ${(1 - t) * flicker})`;
          ctx.lineWidth = 6;
          ctx.beginPath();
          b.path.forEach(([x, y], i) => {
            const p = camera.worldToScreen(x, y);
            if (i === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          });
          ctx.stroke();
          ctx.strokeStyle = `rgba(255, 255, 255, ${(1 - t) * flicker})`;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        return true;
      }
      case 'fire': {
        if (e.age > e.life) return false;
        const t = e.age / e.life;
        for (let i = 0; i < 14; i++) {
          const a = i * 2.4 + e.age * 3;
          const d = (0.4 + (i % 5) * 0.25) * Math.max(1, px * 0.12);
          const p = camera.worldToScreen(e.x + Math.cos(a) * d * 0.9, e.y + Math.sin(a) * d * 0.6 - ((e.age * 2 + i * 0.13) % 1) * 1.2);
          ctx.fillStyle = i % 3 === 0 ? `rgba(255, 230, 120, ${1 - t})` : `rgba(255, ${90 + (i % 4) * 30}, 30, ${1 - t})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(2, px * 0.18) * (1 - t * 0.5), 0, Math.PI * 2);
          ctx.fill();
        }
        return true;
      }
    }
  }
}
