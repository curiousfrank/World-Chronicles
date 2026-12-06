// Toolbar: buttons and the on-screen labels.

export interface ToolbarHandlers {
  onRegenerate: () => void;
}

export class Toolbar {
  private seedLabel: HTMLElement;

  constructor(root: HTMLElement, handlers: ToolbarHandlers) {
    root.innerHTML = `
      <span class="title">God Sim</span>
      <button id="btn-regenerate" title="Make a brand new random world">Regenerate</button>
      <span class="spacer"></span>
      <span class="label">Seed: <b id="seed-label">-</b></span>
    `;
    this.seedLabel = root.querySelector('#seed-label')!;
    root.querySelector('#btn-regenerate')!.addEventListener('click', handlers.onRegenerate);
  }

  setSeed(seed: number): void {
    this.seedLabel.textContent = String(seed);
  }
}
