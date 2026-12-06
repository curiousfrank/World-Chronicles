// The Chronicle panel: the world's history, newest at the bottom.

import type { ChronicleEntry } from '../sim/chronicle';

export class ChroniclePanel {
  readonly el: HTMLElement;
  private list: HTMLElement;
  private countEl: HTMLElement;
  private copyBtn: HTMLButtonElement;
  private shown: ChronicleEntry[] = [];
  getText: () => string = () => '';

  constructor(parent: HTMLElement) {
    this.el = document.createElement('aside');
    this.el.className = 'chronicle';
    this.el.innerHTML = `
      <div class="chronicle-head">
        <b>Chronicle</b>
        <span class="chronicle-count"></span>
        <button class="chronicle-copy" title="Copy the whole history as text">Copy history</button>
      </div>
      <div class="chronicle-list"><p class="chronicle-empty">Nothing has happened yet. Drop some people on the land.</p></div>`;
    parent.appendChild(this.el);
    this.list = this.el.querySelector('.chronicle-list')!;
    this.countEl = this.el.querySelector('.chronicle-count')!;
    this.copyBtn = this.el.querySelector('.chronicle-copy')!;
    this.copyBtn.addEventListener('click', () => this.copy());
  }

  private async copy(): Promise<void> {
    const text = this.getText();
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      // Fallback for browsers or frames that block the clipboard API.
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      ta.remove();
    }
    this.copyBtn.textContent = ok ? 'Copied!' : 'Copy failed';
    window.setTimeout(() => (this.copyBtn.textContent = 'Copy history'), 1500);
  }

  /** Show any new entries. Cheap to call every frame. */
  update(entries: ChronicleEntry[]): void {
    const sameStart = this.shown.length > 0 && entries[0] === this.shown[0];
    if (entries.length === this.shown.length && (sameStart || entries.length === 0)) return;
    const atBottom = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 40;

    if (!sameStart || entries.length < this.shown.length) {
      // New world or old entries trimmed: rebuild.
      this.list.innerHTML = entries.length === 0 ? '<p class="chronicle-empty">Nothing has happened yet. Drop some people on the land.</p>' : '';
      this.shown = [];
    }
    if (this.shown.length === 0 && entries.length > 0) this.list.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (let i = this.shown.length; i < entries.length; i++) {
      const p = document.createElement('p');
      p.className = 'entry entry-' + entries[i].kind;
      const m = /^(Year \d+\.)\s(.*)$/.exec(entries[i].text);
      if (m) {
        const y = document.createElement('span');
        y.className = 'entry-year';
        y.textContent = m[1];
        p.append(y, ' ' + m[2]);
      } else {
        p.textContent = entries[i].text;
      }
      frag.appendChild(p);
    }
    this.list.appendChild(frag);
    this.shown = entries.slice();
    this.countEl.textContent = entries.length ? `${entries.length} entries` : '';
    if (atBottom) this.list.scrollTop = this.list.scrollHeight;
  }

  setVisible(v: boolean): void {
    this.el.classList.toggle('hidden', !v);
  }
}
