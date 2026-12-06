// Game loop: wires the simulation, drawing and buttons together.

import './style.css';
import { CONFIG } from './config';
import { generateWorld, type World } from './sim/world';
import { Camera } from './render/camera';
import { Renderer } from './render/renderer';
import { Toolbar } from './ui/toolbar';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const camera = new Camera();
const renderer = new Renderer(canvas, camera);

/** A seed from the address bar (?seed=123) or a fresh random one. */
function initialSeed(): number {
  const fromUrl = new URLSearchParams(location.search).get('seed');
  const n = fromUrl === null ? NaN : Number(fromUrl);
  return Number.isFinite(n) ? n >>> 0 : randomSeed();
}

function randomSeed(): number {
  // UI randomness only: picking a seed is not part of the simulation.
  return Math.floor(Math.random() * 1_000_000);
}

let world: World;

const toolbar = new Toolbar(document.getElementById('toolbar')!, {
  onRegenerate: () => newWorld(randomSeed()),
});

function newWorld(seed: number): void {
  world = generateWorld(seed);
  toolbar.setSeed(seed);
  const url = new URL(location.href);
  url.searchParams.set('seed', String(seed));
  history.replaceState(null, '', url);
  camera.fit(world.width, world.height, canvas.width, canvas.height);
}

function resize(): void {
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.max(1, Math.floor(rect.width));
  canvas.height = Math.max(1, Math.floor(rect.height));
}

// --- Pan by dragging, zoom with the mouse wheel ---
let dragging = false;
let lastX = 0;
let lastY = 0;
canvas.addEventListener('pointerdown', (e) => {
  dragging = true;
  lastX = e.clientX;
  lastY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  camera.panByPixels(e.clientX - lastX, e.clientY - lastY);
  lastX = e.clientX;
  lastY = e.clientY;
});
const stopDrag = () => (dragging = false);
canvas.addEventListener('pointerup', stopDrag);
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

function frame(): void {
  renderer.draw(world);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
