/** Helpers any background can use. */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function shade(mesh, cast = false) {
  mesh.castShadow = cast;
  mesh.receiveShadow = false;
  return mesh;
}

/** Floor, felt, and the table. Everything else skips the spotlight shadow tap. */
export function stage(mesh, cast = true) {
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  return mesh;
}

export function box(w, h, d, mat, x, y, z) {
  const mesh = shade(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat));
  mesh.position.set(x, y, z);
  return mesh;
}

/**
 * Opaque meshes under root that share a material collapse into one draw call each, baked into root's
 * local space so root itself can still move. Transparent meshes (wings, glass) and anything under a
 * group flagged userData.keepSeparate (the hero lamp, hidden in Betting view) are left alone.
 */
export function mergeStatic(root) {
  root.updateMatrixWorld(true);
  const toLocal = root.matrixWorld.clone().invert();
  const groups = new Map();
  const separate = (obj) => {
    for (let node = obj; node && node !== root; node = node.parent) if (node.userData.keepSeparate) return true;
    return false;
  };
  root.traverse((obj) => {
    if (!obj.isMesh || obj.isInstancedMesh || obj.isSkinnedMesh || !obj.visible || separate(obj)) return;
    const mat = obj.material;
    if (Array.isArray(mat) || mat.transparent) return;
    const geo = obj.geometry;
    const key = [mat.uuid, obj.castShadow, obj.receiveShadow, obj.renderOrder, geo.index ? 'i' : 'n',
      Object.keys(geo.attributes).sort().join(',')].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(obj);
  });
  for (const meshes of groups.values()) {
    if (meshes.length < 2) continue;
    const merged = mergeGeometries(meshes.map((mesh) => (
      mesh.geometry.clone().applyMatrix4(toLocal.clone().multiply(mesh.matrixWorld))
    )), false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, meshes[0].material);
    mesh.castShadow = meshes[0].castShadow;
    mesh.receiveShadow = meshes[0].receiveShadow;
    mesh.renderOrder = meshes[0].renderOrder;
    for (const old of meshes) old.removeFromParent();
    root.add(mesh);
  }
  root.updateMatrixWorld(true);
}
