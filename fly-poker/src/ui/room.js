/** The fixed stage: renderer, camera, table, lighting, and quality. */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { bindThree } from './textures.js';
import { SPOTS, TABLE } from './stage.js';
import { buildTable } from './world/table.js';
import { mountBackdrop } from './backdrop/index.js';
import { fitRailPose, padsFromHud, restingBox } from './world/framing.js';
import { TIERS, createFpsGuard, parseQualityQuery, pickQuality, renderRatio } from './world/quality.js';
import { applyEnvironment, applyLightRig, createLook } from './world/look.js';

export { DEALER_ANGLE, ROOM, SEAT, SEAT_ANGLES, TABLE, ovalPoint } from './stage.js';
export { mergeStatic } from './backdrop/kit.js';

export const tableAnchors = () => ({ deck: SPOTS.deck, board: SPOTS.board, pot: SPOTS.pot });

function readHudPads() {
  const hud = document.getElementById('hud');
  const header = document.querySelector('#hud .top');
  const dock = document.querySelector('#hud .dock');
  const title = document.querySelector('#title');
  const headerBox = restingBox(header);
  const dockBox = restingBox(dock);
  return padsFromHud({
    height: window.innerHeight || 1,
    width: window.innerWidth || 1,
    hudHidden: !hud || hud.hidden || hud.getClientRects().length === 0,
    titleOpen: Boolean(title && !title.hidden),
    headerBottom: headerBox?.bottom ?? null,
    dockTop: dockBox?.top ?? null,
  });
}

export function createRailView(canvas) {
  bindThree(THREE);
  const search = globalThis.location?.search || '';
  const locked = Boolean(parseQualityQuery(search));
  let tierName = pickQuality(search, {
    width: window.innerWidth,
    dpr: window.devicePixelRatio || 1,
  });
  let tier = TIERS[tierName];

  const ratio = () => renderRatio(tierName, { width: window.innerWidth, dpr: window.devicePixelRatio || 1 });
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: tier.antialias,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(ratio());
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.28;
  renderer.shadowMap.enabled = tier.shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.setClearColor(0x120c09);

  const scene = new THREE.Scene();
  applyEnvironment(scene, renderer, tier.env);
  const backdrop = mountBackdrop({ scene, renderer }, buildTable);
  const { mats, lamp } = backdrop;
  scene.updateMatrixWorld(true);

  const camera = new THREE.PerspectiveCamera(48, 1, 0.08, 56);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.minDistance = 6.2;
  controls.maxDistance = 48;
  controls.minPolarAngle = 0.28;
  controls.maxPolarAngle = 1.38;
  controls.enablePan = false;
  controls.autoRotateSpeed = 0.4;

  let userMoved = false;
  controls.addEventListener('start', () => { userMoved = true; });

  let look = null;
  try {
    look = createLook(renderer, scene, camera, tier);
  } catch (error) {
    console.warn('Post-processing unavailable.', error);
  }

  const guard = createFpsGuard({ start: tierName, locked, floor: 36, holdMs: 160, warmupMs: 700, recoverMs: 4000 });
  let lastTime = 0;
  let lastPadKey = '';
  let framed = fitRailPose({ width: 1440, height: 900 });

  function applyPose(pose) {
    framed = pose;
    camera.fov = pose.fov;
    camera.near = 0.08;
    camera.far = pose.far;
    camera.up.set(pose.up.x, pose.up.y, pose.up.z);
    camera.position.set(pose.position.x, pose.position.y, pose.position.z);
    controls.target.set(pose.target.x, pose.target.y, pose.target.z);
    camera.updateProjectionMatrix();
    controls.update();
    controls.saveState();
  }

  // Resetting the canvas clears it, so only do that when its size or pixel ratio changes.
  let sized = '';
  function sizeCanvas(w, h) {
    const key = `${w}|${h}|${renderer.getPixelRatio()}`;
    if (key === sized) return;
    sized = key;
    renderer.setSize(w, h, false);
    look?.setSize(w, h);
  }

  function applyQuality(name) {
    if (!TIERS[name]) return;
    tierName = name;
    tier = TIERS[name];
    renderer.setPixelRatio(ratio());
    renderer.shadowMap.enabled = tier.shadows;
    renderer.shadowMap.needsUpdate = true;
    applyLightRig(backdrop.root, tier);
    applyEnvironment(scene, renderer, tier.env);
    look?.setTier(tier);
    sizeCanvas(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight);
    canvas.dataset.quality = tierName;
  }

  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    if (w < 2 || h < 2) return;
    camera.aspect = w / h;
    const pads = readHudPads();
    lastPadKey = `${pads.headerPx}|${pads.dockPx}|${w}|${h}`;
    const pose = fitRailPose({ width: w, height: h, ...pads });
    if (!userMoved || controls.autoRotate) applyPose(pose);
    else {
      framed = pose;
      camera.far = pose.far;
      camera.updateProjectionMatrix();
    }
    sizeCanvas(w, h);
  }

  applyQuality(tierName);
  applyPose(fitRailPose({
    width: canvas.clientWidth || window.innerWidth,
    height: canvas.clientHeight || window.innerHeight,
    ...readHudPads(),
  }));

  backdrop.ready?.then?.(() => {
    renderer.shadowMap.needsUpdate = true;
    applyLightRig(backdrop.root, tier);
  });

  function setQuality(name) {
    if (!TIERS[name]) return tierName;
    applyQuality(name);
    return tierName;
  }

  function focus(point) {
    if (!point) return;
    controls.target.set(point.x ?? TABLE.x, point.y ?? TABLE.top, point.z ?? TABLE.z);
  }

  function render(time = 0) {
    if (document.hidden) {
      lastTime = 0;
      return;
    }
    const now = time || performance.now();
    if (lastTime) {
      const dt = now - lastTime;
      const fps = 1000 / Math.max(1, dt);
      const next = guard.sample(now, fps, dt);
      if (next !== tierName) applyQuality(next);
    }
    lastTime = now;
    const pads = readHudPads();
    const key = `${pads.headerPx}|${pads.dockPx}|${canvas.clientWidth}|${canvas.clientHeight}`;
    if (key !== lastPadKey && (!userMoved || controls.autoRotate)) resize();
    backdrop.hideCameraWalls?.(camera);
    if (look && (tier.bloom || tierName !== 'low')) look.render();
    else renderer.render(scene, camera);
  }

  return {
    render,
    setQuality,
    focus,
    renderer,
    scene,
    camera,
    controls,
    mats,
    lamp,
    backdrop,
    anchors: tableAnchors(),
    resize,
    get quality() { return tierName; },
    framedPose: () => framed,
  };
}
