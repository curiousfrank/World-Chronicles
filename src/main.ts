// Game loop: wires the simulation, drawing and buttons together.

import './style.css';
import { CONFIG } from './config';
import { Sim } from './sim/sim';
import { Camera } from './render/camera';
import { Renderer } from './render/renderer';
import { Toolbar } from './ui/toolbar';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const camera = new Camera();
const renderer = new Renderer(canvas, camera);

/** A seed from the address bar (#seed-123 or ?seed=123) or a fresh random one. */
function initialSeed(): number {
  const fromHash = /^#seed-(\d+)$/.exec(location.hash)?.[1];
  const fromQuery = new URLSearchParams(location.search).get('seed');
  const raw = fromHash ?? fromQuery;
  const n = raw == null || raw === '' ? NaN : Number(raw);
  return Number.isFinite(n) ? n >>> 0 : randomSeed();
}

function randomSeed(): number {
  // UI randomness only: picking a seed is not part of the simulation.
  return Math.floor(Math.random() * 1_000_000);
}

let sim: Sim;

const toolbar = new Toolbar(document.getElementById('toolbar')!, {
  onRegenerate: () => newWorld(randomSeed()),
  onDropPeopleToggle: (active) => canvas.classList.toggle('dropping', active),
});

function newWorld(seed: number): void {
  sim = new Sim(seed);
  toolbar.setSeed(seed);
  toolbar.setYear(0);
  try {
    // Put the seed in the address so a world can be shared or reopened.
    history.replaceState(null, '', `#seed-${seed}`);
  } catch {
    // Some embedded viewers do not allow this; the game works without it.
  }
  camera.fit(sim.world.width, sim.world.height, canvas.width, canvas.height);
}

function resize(): void {
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.max(1, Math.floor(rect.width));
  canvas.height = Math.max(1, Math.floor(rect.height));
}

// --- Pan by dragging, zoom with the mouse wheel ---
// A press that barely moves counts as a click (used to drop people).
let dragging = false;
let lastX = 0;
let lastY = 0;
let downX = 0;
let downY = 0;
canvas.addEventListener('pointerdown', (e) => {
  dragging = true;
  lastX = downX = e.clientX;
  lastY = downY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  camera.panByPixels(e.clientX - lastX, e.clientY - lastY);
  lastX = e.clientX;
  lastY = e.clientY;
});
canvas.addEventListener('pointerup', (e) => {
  dragging = false;
  const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
  if (moved < 5 && toolbar.dropActive) {
    const rect = canvas.getBoundingClientRect();
    const p = camera.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    const problem = sim.dropBand(Math.floor(p.x), Math.floor(p.y));
    if (problem) toolbar.showHint(problem);
  }
});
const stopDrag = () => (dragging = false);
canvas.addEventListener('pointercancel', stopDrag);
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const factor = e.deltaY < 0 ? CONFIG.view.zoomStep : 1 / CONFIG.view.zoomStep;
    camera.zoomAt(e.clientX - rect.left, e.clientY - rect.top, factor);
  },
  { passive: false },
);

window.addEventListener('resize', resize);
resize();
newWorld(initialSeed());

// --- Game loop: fixed simulation ticks, drawing every frame ---
let lastTime = performance.now();
let tickAccumulator = 0;

function frame(now: number): void {
  const dt = Math.min(0.25, (now - lastTime) / 1000);
  lastTime = now;
  tickAccumulator += dt * CONFIG.time.normalTicksPerSecond;
  while (tickAccumulator >= 1) {
    sim.step();
    tickAccumulator -= 1;
  }
  toolbar.setYear(sim.year);
  renderer.draw(sim, dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Escape leaves Drop People mode.
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && toolbar.dropActive) toolbar.setDropActive(false);
});
