/** Still portraits of the real 3D flies, rendered once and kept as images. */
import * as THREE from 'three';
import { createFly, disposeRig } from './world/cast/classic.js';

const SIZE = 384;
const RAW = 640; // rendered loose, then cropped around the visible pixels
const shots = new Map();
let studio = null;
let failed = false;

function openStudio() {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  } catch {
    failed = true;
    return null;
  }
  renderer.setSize(RAW, RAW, false);
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x554455, 2.2));
  const key = new THREE.DirectionalLight(0xfff0dc, 2.6);
  key.position.set(1.5, 2.5, -2);
  const rim = new THREE.DirectionalLight(0xffffff, 1.6);
  rim.position.set(-2, 1.5, 1.5);
  scene.add(key, rim);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 10);
  const dir = new THREE.Vector3(0.7, 0.4, -1).normalize(); // flies face -z
  camera.position.set(0, 0.42, -0.02).addScaledVector(dir, 2.6);
  camera.lookAt(0, 0.42, -0.02);
  const canvas = () => Object.assign(document.createElement('canvas'), { width: RAW, height: RAW });
  const probe = canvas().getContext('2d', { willReadFrequently: true });
  const out = Object.assign(canvas(), { width: SIZE, height: SIZE }).getContext('2d');
  out.imageSmoothingQuality = 'high';
  return { renderer, scene, camera, probe, out };
}

function shoot(meta) {
  if (failed || shots.has(meta.id)) return;
  studio ??= openStudio();
  if (!studio) return;
  const { renderer, scene, camera, probe, out } = studio;
  const rig = createFly(meta);
  scene.add(rig.group);
  renderer.render(scene, camera);
  probe.clearRect(0, 0, RAW, RAW);
  probe.drawImage(renderer.domElement, 0, 0);
  const { data } = probe.getImageData(0, 0, RAW, RAW);
  let x0 = RAW, y0 = RAW, x1 = 0, y1 = 0;
  for (let y = 0; y < RAW; y += 2) {
    for (let x = 0; x < RAW; x += 2) {
      if (data[(y * RAW + x) * 4 + 3] < 40) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  x0 = Math.max(0, x0 - 2); y0 = Math.max(0, y0 - 2);
  x1 = Math.min(RAW - 1, x1 + 2); y1 = Math.min(RAW - 1, y1 + 2);
  const w = Math.max(1, x1 - x0 + 1);
  const h = Math.max(1, y1 - y0 + 1);
  const k = (SIZE * 0.9) / Math.max(w, h);
  const dw = w * k, dh = h * k;
  const dx = (SIZE - dw) / 2, dy = (SIZE - dh) / 2;
  out.clearRect(0, 0, SIZE, SIZE);
  out.save();
  out.shadowColor = 'rgba(20, 8, 10, 0.92)';
  out.shadowBlur = 0;
  out.shadowOffsetX = 6;
  out.shadowOffsetY = 8;
  out.drawImage(probe.canvas, x0, y0, w, h, dx, dy, dw, dh);
  out.restore();
  shots.set(meta.id, out.canvas.toDataURL('image/png'));
  scene.remove(rig.group);
  disposeRig(rig);
}

function closeStudio() {
  if (!studio) return;
  studio.renderer.dispose();
  studio.renderer.forceContextLoss();
  studio = null;
}

export function renderPortraits(flies) {
  flies.forEach(shoot);
  closeStudio();
  return shots;
}

export function portraitShots() {
  return shots;
}

const idle = (fn) => (globalThis.requestIdleCallback
  ? requestIdleCallback(fn, { timeout: 240 })
  : setTimeout(fn, 32));

/** Finish any missing portraits without blocking the click that opened the guide. */
export function fillPortraits(flies, onEach) {
  const queue = flies.filter((f) => !shots.has(f.id));
  const next = () => {
    const fly = queue.shift();
    if (!fly || failed) { closeStudio(); return; }
    shoot(fly);
    onEach?.(fly.id, shots.get(fly.id));
    idle(next);
  };
  if (queue.length) idle(next);
  else closeStudio();
}

/** Render ahead of time, one fly per idle slice, so the first open doesn't stall. */
export function warmPortraits(flies) {
  const start = () => fillPortraits(flies);
  setTimeout(() => {
    if (globalThis.requestIdleCallback) requestIdleCallback(start, { timeout: 1200 });
    else start();
  }, 1800);
}
