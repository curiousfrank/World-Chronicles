// Battle alerts: a short list over the map of battles happening right now.
// Each has a Watch button that flies the camera there.

import type { Battle } from '../render/battles';

const SWORDS_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4l11 11M20 4L9 15"/><path d="M13 17l4-4M11 17l-4-4"/><path d="M16 16l4 4M8 16l-4 4"/></g></svg>`;

export interface AlertInfo {
  battle: Battle;
  title: string;
  detail: string;
  colorA: string;
  colorB: string;
}

export class BattleAlerts {
  private el: HTMLElement;
  private lastKey = '';
  private seen = new Set<number>();
  private current: AlertInfo[] = [];
  onWatch: (b: Battle) => void = () => {};

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'battle-alerts';
    parent.appendChild(this.el);
    this.el.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('[data-battle]') as HTMLElement | null;
      if (!t) return;
      const a = this.current.find((x) => x.battle.id === Number(t.dataset.battle));
      if (a) this.onWatch(a.battle);
    });
  }

  clear(): void {
    this.seen.clear();
    this.update([]);
  }

  update(alerts: AlertInfo[]): void {
    this.current = alerts.slice(0, 3);
    const key = this.current.map((a) => `${a.battle.id}:${a.detail}:${a.battle.fighters > 0}`).join('|');
    if (key === this.lastKey) return;
    this.lastKey = key;
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    this.el.innerHTML = this.current
      .map((a) => {
        const isNew = !this.seen.has(a.battle.id);
        this.seen.add(a.battle.id);
        const quiet = a.battle.fighters === 0;
        return `<button class="battle-alert${isNew ? ' new' : ''}${quiet ? ' quiet' : ''}" data-battle="${a.battle.id}" title="Fly there and watch">
  <span class="battle-icon">${SWORDS_SVG}</span>
  <span class="battle-text"><b>${esc(a.title)}</b><span><i style="background:${a.colorA}"></i><i style="background:${a.colorB}"></i>${esc(a.detail)}</span></span>
  <span class="battle-watch">Watch</span>
</button>`;
      })
      .join('');
  }
}
