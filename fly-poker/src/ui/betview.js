/** Top-down betting camera. Hole cards face the lens; rail view puts them back toward each fly. */

import * as THREE from 'three';
import { setCastTopView } from './flies.js';
import { fitTopPose, padsFromHud } from './world/framing.js';

function ease(t) {
  return 1 - (1 - t) ** 3;
}

function hudPads() {
  const hud = document.getElementById('hud');
  const header = document.querySelector('#hud .top');
  const dock = document.querySelector('#hud .dock');
  const headerBox = header?.getBoundingClientRect();
  const dockBox = dock?.getBoundingClientRect();
  return padsFromHud({
    height: window.innerHeight || 1,
    width: window.innerWidth || 1,
    hudHidden: !hud || hud.hidden || hud.getClientRects().length === 0,
    titleOpen: false,
    headerBottom: headerBox && headerBox.height > 2 ? headerBox.bottom : null,
    dockTop: dockBox && dockBox.height > 2 ? dockBox.top : null,
  });
}

export function mountBetView(view, { getDealModule, getDealLayer } = {}) {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'bet-view';
  button.textContent = 'Top view';
  button.setAttribute('aria-pressed', 'false');
  const dock = document.querySelector('#hud .controls');
  if (dock) dock.appendChild(button);
  else document.body.appendChild(button);

  const camera = view.camera;
  const controls = view.controls;
  const renderer = view.renderer;
  const orbitUpdate = controls.update.bind(controls);
  let mode = 'rail';
  let saved = null;
  let savedFog = null;
  let tween = null;

  function paintCards(next) {
    const mod = typeof getDealModule === 'function' ? getDealModule() : null;
    const layer = typeof getDealLayer === 'function' ? getDealLayer() : null;
    if (!mod || typeof mod.setCardView !== 'function' || !layer) return;
    try {
      mod.setCardView(layer, next);
    } catch (error) {
      console.warn('setCardView failed', error);
    }
  }

  function applyTop() {
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    const pose = fitTopPose({ width: w, height: h, ...hudPads() });
    camera.fov = pose.fov;
    camera.up.set(pose.up.x, pose.up.y, pose.up.z);
    camera.position.set(pose.position.x, pose.position.y, pose.position.z);
    camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
    camera.far = pose.far;
    camera.updateProjectionMatrix();
    const fog = view.scene.fog;
    if (fog && fog.isFog) {
      if (!savedFog) savedFog = { near: fog.near, far: fog.far };
      fog.near = Math.max(fog.near, pose.dist + 2);
      fog.far = Math.max(fog.far, pose.dist + 28);
    }
    view.backdrop.setOverhead(true);
    paintCards('top');
  }

  function snapshot() {
    return {
      position: camera.position.clone(),
      target: controls.target.clone(),
      up: camera.up.clone(),
      fov: camera.fov,
      far: camera.far,
      quat: camera.quaternion.clone(),
      exposure: renderer.toneMappingExposure,
    };
  }

  function startTween(toTop) {
    const from = snapshot();
    if (toTop) applyTop();
    else {
      camera.up.copy(saved.up);
      camera.position.copy(saved.position);
      camera.fov = saved.fov;
      camera.far = saved.far || 48;
      controls.target.copy(saved.target);
      camera.updateProjectionMatrix();
      camera.lookAt(saved.target);
    }
    const to = snapshot();
    if (toTop) {
      camera.position.copy(from.position);
      camera.quaternion.copy(from.quat);
      camera.up.copy(from.up);
      camera.fov = from.fov;
    } else {
      camera.position.copy(from.position);
      camera.quaternion.copy(from.quat);
      camera.up.copy(from.up);
      camera.fov = from.fov;
    }
    tween = { from, to, start: performance.now(), dur: 720, toTop };
  }

  function stepTween(now) {
    if (!tween) return false;
    const t = Math.min(1, (now - tween.start) / tween.dur);
    const k = ease(t);
    camera.position.lerpVectors(tween.from.position, tween.to.position, k);
    camera.quaternion.slerpQuaternions(tween.from.quat, tween.to.quat, k);
    camera.up.lerpVectors(tween.from.up, tween.to.up, k).normalize();
    camera.fov = THREE.MathUtils.lerp(tween.from.fov, tween.to.fov, k);
    camera.far = THREE.MathUtils.lerp(tween.from.far, tween.to.far, k);
    camera.updateProjectionMatrix();
    if (t >= 1) {
      const doneTop = tween.toTop;
      tween = null;
      if (!doneTop) {
        controls.enabled = true;
        orbitUpdate();
      }
    }
    return true;
  }

  function showTop() {
    if (mode === 'top' || tween?.toTop) return;
    saved = snapshot();
    mode = 'top';
    controls.enabled = false;
    button.textContent = 'Table view';
    button.setAttribute('aria-pressed', 'true');
    button.classList.add('on');
    setCastTopView(true);
    renderer.toneMappingExposure = saved.exposure + 0.06;
    startTween(true);
  }

  function showRail() {
    if (mode !== 'top' || !saved) return;
    mode = 'rail';
    paintCards('rail');
    setCastTopView(false);
    renderer.toneMappingExposure = saved.exposure;
    if (savedFog && view.scene.fog) {
      view.scene.fog.near = savedFog.near;
      view.scene.fog.far = savedFog.far;
      savedFog = null;
    }
    view.backdrop.setOverhead(false);
    button.textContent = 'Top view';
    button.setAttribute('aria-pressed', 'false');
    button.classList.remove('on');
    startTween(false);
  }

  controls.update = function update() {
    if (stepTween(performance.now())) return;
    if (mode === 'top') return;
    return orbitUpdate();
  };

  button.addEventListener('click', () => {
    if (mode === 'top') showRail();
    else showTop();
  });

  return { showTop, showRail };
}
