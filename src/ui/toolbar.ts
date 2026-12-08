// Toolbar: buttons and the on-screen labels.

export type Speed = 'pause' | 'x1' | 'x2' | 'x3' | 'x4' | 'x5' | 'x10' | 'x20';
const SPEEDS: Speed[] = ['pause', 'x1', 'x2', 'x3', 'x4', 'x5', 'x10', 'x20'];
/** How many times normal speed each button runs at. */
export function speedFactor(s: Speed): number {
  return s === 'pause' ? 0 : Number(s.slice(1));
}
export type Tool = 'none' | 'drop' | 'food' | 'drought' | 'lightning' | 'bandits';

const TOOL_HINTS: Record<Tool, string> = {
  none: '',
  drop: 'Click on land to drop a band of people.',
  food: 'Click on villages to send them food.',
  drought: 'Click to bring a 3-year drought.',
  lightning: 'Click to strike with lightning.',
  bandits: 'Click on land to set up a camp of outlaws.',
};

export interface ToolbarHandlers {
  onRegenerate: () => void;
  onTool: (tool: Tool) => void;
  onSpeed: (speed: Speed) => void;
  onMapType: (type: string) => void;
  onChronicleToggle: (visible: boolean) => void;
  onReports: () => void;
  onTurn: (dir: number) => void;
}

export class Toolbar {
  private seedLabel: HTMLElement;
  private yearLabel: HTMLElement;
  private hint: HTMLElement;
  private speedBtns: Record<Speed, HTMLButtonElement>;
  private toolBtns: Partial<Record<Tool, HTMLButtonElement>>;
  private hintTimer = 0;
  tool: Tool = 'none';
  speed: Speed = 'x1';

  constructor(root: HTMLElement, private handlers: ToolbarHandlers) {
    root.innerHTML = `
      <span class="title">God Sim</span>
      <button id="btn-regenerate" title="Make a brand new random world">Regenerate</button>
      <select id="map-type" title="The shape of the next world">
        <option value="continent">One continent</option>
        <option value="continents">Several continents</option>
        <option value="islands">Islands</option>
        <option value="europe">Europe</option>
      </select>
      <span class="sep"></span>
      <button id="btn-drop" title="Then click on land to drop a band of 20 people">Drop People</button>
      <span class="group">
        <button id="btn-food" title="Adds a year of stored food to villages in the circle">Spawn Food</button>
        <button id="btn-drought" title="Land in the circle gives half its food for 3 years">Drought</button>
        <button id="btn-lightning" title="Sets 1-3 houses alight; may kill a chief in the circle">Lightning</button>
        <button id="btn-bandits" title="A camp of outlaws who rob travellers, raid villages and take captives for ransom">Bandits</button>
      </span>
      <span class="sep"></span>
      <span class="group">
        <button id="btn-pause" title="Pause (Space)">❚❚ Pause</button>
        <button id="btn-x1" title="Normal speed: a year in 30 seconds">1x</button>
        <button id="btn-x2" title="Twice as fast">2x</button>
        <button id="btn-x3" title="Three times as fast">3x</button>
        <button id="btn-x4" title="Four times as fast">4x</button>
        <button id="btn-x5" title="Five times as fast">5x</button>
        <button id="btn-x10" title="Ten times as fast">10x</button>
        <button id="btn-x20" title="Twenty times as fast (for testing)">20x</button>
      </span>
      <span class="sep"></span>
      <span class="group">
        <button id="btn-turn-left" title="Turn the view left (Q)">↺</button>
        <button id="btn-turn-right" title="Turn the view right (E)">↻</button>
      </span>
      <span class="spacer"></span>
      <button id="btn-reports" title="Reports comparing every nation: tech tree, kingdoms (R)">Reports</button>
      <button id="btn-chronicle" class="active" title="Show or hide the Chronicle">Chronicle</button>
      <span class="label">Year <b id="year-label">0</b></span>
      <span class="label seed">Seed <b id="seed-label">-</b></span>
    `;
    this.seedLabel = root.querySelector('#seed-label')!;
    this.yearLabel = root.querySelector('#year-label')!;
    // The hint floats over the top of the map so the toolbar never wraps.
    this.hint = document.createElement('div');
    this.hint.className = 'hint empty';
    document.getElementById('main')!.appendChild(this.hint);
    this.speedBtns = Object.fromEntries(SPEEDS.map((s) => [s, root.querySelector(`#btn-${s}`)!])) as Record<Speed, HTMLButtonElement>;
    const mapType = root.querySelector('#map-type') as HTMLSelectElement;
    mapType.addEventListener('change', () => handlers.onMapType(mapType.value));
    this.toolBtns = {
      drop: root.querySelector('#btn-drop')!,
      food: root.querySelector('#btn-food')!,
      drought: root.querySelector('#btn-drought')!,
      lightning: root.querySelector('#btn-lightning')!,
      bandits: root.querySelector('#btn-bandits')!,
    };
    root.querySelector('#btn-regenerate')!.addEventListener('click', handlers.onRegenerate);
    root.querySelector('#btn-turn-left')!.addEventListener('click', () => handlers.onTurn(-1));
    root.querySelector('#btn-turn-right')!.addEventListener('click', () => handlers.onTurn(1));
    for (const t of Object.keys(this.toolBtns) as Tool[]) {
      this.toolBtns[t]!.addEventListener('click', () => this.setTool(this.tool === t ? 'none' : t));
    }
    for (const s of SPEEDS) {
      this.speedBtns[s].addEventListener('click', () => this.setSpeed(s));
    }
    root.querySelector('#btn-reports')!.addEventListener('click', () => handlers.onReports());
    const chronBtn = root.querySelector('#btn-chronicle') as HTMLButtonElement;
    chronBtn.addEventListener('click', () => {
      const on = !chronBtn.classList.contains('active');
      chronBtn.classList.toggle('active', on);
      handlers.onChronicleToggle(on);
    });
    this.setSpeed('x1');
  }

  setSpeed(speed: Speed): void {
    this.speed = speed;
    for (const s of Object.keys(this.speedBtns) as Speed[]) this.speedBtns[s].classList.toggle('active', s === speed);
    this.handlers.onSpeed(speed);
  }

  setTool(tool: Tool): void {
    this.tool = tool;
    for (const t of Object.keys(this.toolBtns) as Tool[]) this.toolBtns[t]!.classList.toggle('active', t === tool);
    this.showHint(TOOL_HINTS[tool], 0);
    this.handlers.onTool(tool);
  }

  /** Show a short message next to the buttons. seconds = 0 keeps it until replaced. */
  showHint(text: string, seconds = 3): void {
    this.hint.textContent = text;
    this.hint.classList.toggle('empty', !text);
    window.clearTimeout(this.hintTimer);
    if (seconds > 0 && text) {
      this.hintTimer = window.setTimeout(() => this.showHint(TOOL_HINTS[this.tool], 0), seconds * 1000);
    }
  }

  setSeed(seed: number): void {
    this.seedLabel.textContent = String(seed);
  }

  setYear(year: number): void {
    this.yearLabel.textContent = String(year);
  }
}
