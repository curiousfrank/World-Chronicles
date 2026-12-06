// A small panel that shows details of whatever the player clicked.

export interface InfoRow {
  label: string;
  value: string;
  /** If set, the value is a link that calls this when clicked. */
  onClick?: () => void;
}

export class InfoPanel {
  private el: HTMLElement;
  private titleEl: HTMLElement;
  private body: HTMLElement;
  private lastHtml = '';
  private clickHandlers: (() => void)[] = [];
  onClose: () => void = () => {};

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'info-panel hidden';
    this.el.innerHTML = `<div class="info-head"><b class="info-title"></b><button class="info-close" title="Close">×</button></div><div class="info-body"></div>`;
    parent.appendChild(this.el);
    this.titleEl = this.el.querySelector('.info-title')!;
    this.body = this.el.querySelector('.info-body')!;
    this.el.querySelector('.info-close')!.addEventListener('click', () => {
      this.hide();
      this.onClose();
    });
    this.body.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('[data-link]') as HTMLElement | null;
      if (t) this.clickHandlers[Number(t.dataset.link)]?.();
    });
  }

  show(title: string, rows: InfoRow[], color?: string): void {
    this.el.classList.remove('hidden');
    this.titleEl.textContent = title;
    this.titleEl.style.color = color ?? '';
    this.clickHandlers = [];
    const html = rows
      .map((r) => {
        let value = escapeHtml(r.value);
        if (r.onClick) {
          this.clickHandlers.push(r.onClick);
          value = `<a href="#" data-link="${this.clickHandlers.length - 1}" onclick="return false">${value}</a>`;
        }
        return `<div class="info-row"><span>${escapeHtml(r.label)}</span><span>${value}</span></div>`;
      })
      .join('');
    // Only touch the page when something changed, so links stay clickable.
    if (html !== this.lastHtml) {
      this.body.innerHTML = html;
      this.lastHtml = html;
    }
  }

  hide(): void {
    this.el.classList.add('hidden');
    this.lastHtml = '';
  }
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
