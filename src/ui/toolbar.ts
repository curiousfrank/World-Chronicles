// Toolbar: buttons and the on-screen labels.

export type Speed = 'pause' | 'normal' | 'fast';

export interface ToolbarHandlers {
  onRegenerate: () => void;
  onDropPeopleToggle: (active: boolean) => void;
  onSpeed: (speed: Speed) => void;
  onChronicleToggle: (visible: boolean) => void;
}

export class Toolbar {
  private seedLabel: HTMLElement;
  private yearLabel: HTMLElement;
  private dropBtn: HTMLButtonElement;
  private hint: HTMLElement;
  private speedBtns: Record<Speed, HTMLButtonElement>;
  private hintTimer = 0;
  dropActive = false;
  speed: Speed = 'normal';

  constructor(root: HTMLElement, private handlers: ToolbarHandlers) {
    root.innerHTML = `
      <span class="title">God Sim</span>
      <button id="btn-regenerate" title="Make a brand new random world">Regenerate</button>
      <span class="sep"></span>
      <button id="btn-drop" title="Then click on land to drop a band of 20 people">Drop People</button>
      <span class="sep"></span>
      <span class="group">
        <button id="btn-pause" title="Pause (Space)">❚❚ Pause</button>
        <button id="btn-normal" title="Normal speed">▶ Normal</button>
        <button id="btn-fast" title="Fast speed">▶▶ Fast</button>
      </span>
      <span id="hint" class="hint"></span>
      <span class="spacer"></span>
      <button id="btn-chronicle" class="active" title="Show or hide the Chronicle">Chronicle</button>
      <span class="label">Year <b id="year-label">0</b></span>
      <span class="label seed">Seed <b id="seed-label">-</b></span>
    `;
    this.seedLabel = root.querySelector('#seed-label')!;
    this.yearLabel = root.querySelector('#year-label')!;
    this.hint = root.querySelector('#hint')!;
    this.dropBtn = root.querySelector('#btn-drop')!;
    this.speedBtns = {
      pause: root.querySelector('#btn-pause')!,
      normal: root.querySelector('#btn-normal')!,
      fast: root.querySelector('#btn-fast')!,
    };
    root.querySelector('#btn-regenerate')!.addEventListener('click', handlers.onRegenerate);
    this.dropBtn.addEventListener('click', () => this.setDropActive(!this.dropActive));
    const chronBtn = root.querySelector('#btn-chronicle') as HTMLButtonElement;
    chronBtn.addEventListener('click', () => {
      const on = !chronBtn.classList.contains('active');
      chronBtn.classList.toggle('active', on);
      handlers.onChronicleToggle(on);
    });
    for (const s of ['pause', 'normal', 'fast'] as Speed[]) {
      this.speedBtns[s].addEventListener('click', () => this.setSpeed(s));
    }
    this.setSpeed('normal');
  }

  setSpeed(speed: Speed): void {
    this.speed = speed;
    for (const s of Object.keys(this.speedBtns) as Speed[]) this.speedBtns[s].classList.toggle('active', s === speed);
    this.handlers.onSpeed(speed);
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
