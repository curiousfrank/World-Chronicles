// Toolbar: buttons and the on-screen labels.

export interface ToolbarHandlers {
  onRegenerate: () => void;
  onDropPeopleToggle: (active: boolean) => void;
}

export class Toolbar {
  private seedLabel: HTMLElement;
  private yearLabel: HTMLElement;
  private dropBtn: HTMLButtonElement;
  private hint: HTMLElement;
  private hintTimer = 0;
  dropActive = false;

  constructor(root: HTMLElement, private handlers: ToolbarHandlers) {
    root.innerHTML = `
      <span class="title">God Sim</span>
      <button id="btn-regenerate" title="Make a brand new random world">Regenerate</button>
      <button id="btn-drop" title="Then click on land to drop a band of 20 people">Drop People</button>
      <span id="hint" class="hint"></span>
      <span class="spacer"></span>
      <span class="label">Year <b id="year-label">0</b></span>
      <span class="label">Seed: <b id="seed-label">-</b></span>
    `;
    this.seedLabel = root.querySelector('#seed-label')!;
    this.yearLabel = root.querySelector('#year-label')!;
    this.hint = root.querySelector('#hint')!;
    this.dropBtn = root.querySelector('#btn-drop')!;
    root.querySelector('#btn-regenerate')!.addEventListener('click', handlers.onRegenerate);
    this.dropBtn.addEventListener('click', () => this.setDropActive(!this.dropActive));
  }

  setDropActive(active: boolean): void {
    this.dropActive = active;
    this.dropBtn.classList.toggle('active', active);
    this.showHint(active ? 'Click on land to drop a band of people.' : '', active ? 0 : 1);
    this.handlers.onDropPeopleToggle(active);
  }

  /** Show a short message next to the buttons. seconds = 0 keeps it until replaced. */
  showHint(text: string, seconds = 3): void {
    this.hint.textContent = text;
    window.clearTimeout(this.hintTimer);
    if (seconds > 0 && text) {
      this.hintTimer = window.setTimeout(() => {
        this.hint.textContent = this.dropActive ? 'Click on land to drop a band of people.' : '';
      }, seconds * 1000);
    }
  }

  setSeed(seed: number): void {
    this.seedLabel.textContent = String(seed);
  }

  setYear(year: number): void {
    this.yearLabel.textContent = String(year);
  }
}
