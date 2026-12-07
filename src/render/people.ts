// Little wandering circles that show people. Drawing only: these are not
// simulated, so they use Math.random, never the sim's random generator.

interface Walker {
  /** Offset from the group's centre, in tiles. */
  ox: number;
  oy: number;
  tx: number;
  ty: number;
  speed: number;
  /** Seconds left standing still before picking the next spot (royals at home stop and talk). */
  wait?: number;
}

export class PeopleLayer {
  private groups = new Map<string, Walker[]>();

  /** Get (and grow or shrink) the walkers for one band or village. */
  walkers(key: string, count: number, spread: number, lingers = false): Walker[] {
    let list = this.groups.get(key);
    if (!list) {
      list = [];
      this.groups.set(key, list);
    }
    while (list.length < count) {
      const [ox, oy] = randomInCircle(spread);
      const [tx, ty] = randomInCircle(spread);
      list.push(lingers ? { ox, oy, tx, ty, speed: 0.12 + Math.random() * 0.08, wait: Math.random() * 4 } : { ox, oy, tx, ty, speed: 0.15 + Math.random() * 0.25 });
    }
    if (list.length > count) list.length = count;
    return list;
  }

  /** Move every walker a little toward its target; pick a new one on arrival. */
  update(dtSeconds: number, spreadFor: (key: string) => number): void {
    for (const [key, list] of this.groups) {
      const spread = spreadFor(key);
      for (const w of list) {
        const dx = w.tx - w.ox;
        const dy = w.ty - w.oy;
        const d = Math.hypot(dx, dy);
        if (w.wait !== undefined && w.wait > 0) {
          w.wait -= dtSeconds;
          continue;
        }
        const step = w.speed * dtSeconds;
        if (d <= step) {
          w.ox = w.tx;
          w.oy = w.ty;
          [w.tx, w.ty] = randomInCircle(spread);
          // Royals at home linger: a few steps, then a long stand.
          if (w.wait !== undefined) w.wait = 3 + Math.random() * 7;
        } else {
          w.ox += (dx / d) * step;
          w.oy += (dy / d) * step;
        }
      }
    }
  }

  /** Forget groups that no longer exist. */
  prune(alive: Set<string>): void {
    for (const key of this.groups.keys()) if (!alive.has(key)) this.groups.delete(key);
  }

  clear(): void {
    this.groups.clear();
  }
}

function randomInCircle(r: number): [number, number] {
  const a = Math.random() * Math.PI * 2;
  const d = Math.sqrt(Math.random()) * r;
  return [Math.cos(a) * d, Math.sin(a) * d];
}
