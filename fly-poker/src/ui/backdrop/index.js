/**
 * Swappable backgrounds for the poker table.
 *
 * To add one, create a file here that exports `build(ctx)` and register it in BACKDROPS.
 * Open the game with `?backdrop=name` to try it, then change DEFAULT_BACKDROP to ship it.
 *
 * ctx: { scene, renderer, root, TABLE, SEAT, ROOM, refresh }
 *   Put every mesh and light in `root`. Set fog, exposure, clear color, and environment on
 *   `scene` and `renderer`. `build` must return synchronously; load models in the background
 *   and call ctx.refresh() when they arrive.
 *
 * Return {
 *   mats,        // wood, woodDark, felt, leather for the table; missing keys get plain fallbacks
 *   lamp,        // optional { spot, bulb }
 *   animated,    // true if anything in root moves
 *   tick(time),  // optional, called each frame in milliseconds
 *   dispose(),   // optional cleanup
 * }
 * Flag anything hanging over the table with userData.hideFromAbove so Betting view hides it.
 * See BACKDROP.md for sizes and limits.
 */
import * as THREE from 'three';
import { ROOM, SEAT, TABLE } from '../stage.js';
import { mergeStatic } from './kit.js';
import * as den from './den.js';

export const BACKDROPS = { den };
export const DEFAULT_BACKDROP = 'den';

export function pickBackdrop(search = globalThis.location?.search || '') {
  const name = new URLSearchParams(search).get('backdrop');
  if (!name) return DEFAULT_BACKDROP;
  if (Object.hasOwn(BACKDROPS, name)) return name;
  console.warn(`Unknown backdrop "${name}", using ${DEFAULT_BACKDROP}.`);
  return DEFAULT_BACKDROP;
}

function tableMats(mats = {}) {
  const plain = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
  const out = { ...mats };
  if (!out.wood) out.wood = plain(0x5a3a22);
  if (!out.woodDark) out.woodDark = plain(0x2e1c12);
  if (!out.felt) out.felt = plain(0x1f7a4d);
  if (!out.leather) out.leather = plain(0x3a2218);
  return out;
}

export function mountBackdrop({ scene, renderer }, buildTable, name = pickBackdrop()) {
  if (!Object.hasOwn(BACKDROPS, name) || typeof BACKDROPS[name]?.build !== 'function') {
    console.warn(`Unknown backdrop "${name}", using ${DEFAULT_BACKDROP}.`);
    name = DEFAULT_BACKDROP;
  }
  const root = new THREE.Group();
  root.name = `backdrop:${name}`;
  scene.add(root);
  const overhead = [];
  let above = false;
  const collect = () => {
    overhead.length = 0;
    root.traverse((obj) => {
      if (obj.userData.hideFromAbove || obj.name === 'ceiling-beam') {
        obj.userData.keepSeparate = true;
        obj.visible = !above;
        overhead.push(obj);
      }
    });
  };
  const refresh = () => {
    collect();
    // Late arrivals keep matrixAutoUpdate, so a moved .glb still shows up after a freeze of the rest.
    root.traverse((obj) => {
      if (obj.matrixAutoUpdate) obj.updateMatrix();
    });
    root.updateMatrixWorld(true);
    renderer.shadowMap.needsUpdate = true;
  };

  const made = BACKDROPS[name].build({ scene, renderer, root, TABLE, SEAT, ROOM, refresh }) || {};
  const mats = tableMats(made.mats);
  const built = typeof buildTable === 'function' ? buildTable(mats) : null;
  const table = built?.isObject3D ? built : new THREE.Group();
  if (!built?.isObject3D) {
    table.name = 'table';
    buildTable(table, mats);
  } else if (!table.name) {
    table.name = 'table';
  }
  scene.add(table);
  collect();
  for (const group of made.animated ? [] : [root]) {
    mergeStatic(group);
    group.updateMatrixWorld(true);
    group.traverse((obj) => { obj.matrixAutoUpdate = false; });
  }
  return {
    name,
    root,
    table,
    mats,
    lamp: made.lamp || null,
    ready: made.ready || Promise.resolve(),
    tick: made.tick || (() => {}),
    hideCameraWalls: made.hideCameraWalls || ((cam) => den.hideCameraWalls(root, cam)),
    setOverhead(on) {
      above = on;
      for (const obj of overhead) obj.visible = !on;
    },
    dispose() {
      made.dispose?.();
      scene.remove(root, table);
    },
  };
}
