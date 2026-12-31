/** The original chunky seated flies, their chairs, and the beetle dealer. All meshes are primitives. */

import * as THREE from 'three';
import { mergeStatic } from '../../backdrop/kit.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

const THREE_NS = THREE;

function makeTexture(c, repeatX = 1, repeatY = 1) {
  const tex = new THREE_NS.CanvasTexture(c);
  tex.colorSpace = THREE_NS.SRGBColorSpace;
  tex.wrapS = THREE_NS.RepeatWrapping;
  tex.wrapT = THREE_NS.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

function wingTexture() {
  const c = canvas(128, 256);
  const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 256);
  g.beginPath();
  g.moveTo(64, 8);
  g.quadraticCurveTo(124, 70, 108, 210);
  g.quadraticCurveTo(64, 250, 20, 210);
  g.quadraticCurveTo(4, 70, 64, 8);
  const sheen = g.createLinearGradient(0, 8, 0, 230);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.7)');
  sheen.addColorStop(0.6, 'rgba(235, 245, 255, 0.5)');
  sheen.addColorStop(1, 'rgba(255, 225, 235, 0.4)');
  g.fillStyle = sheen;
  g.fill();
  g.strokeStyle = 'rgba(40, 50, 60, 0.6)';
  g.lineWidth = 3;
  g.stroke();
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(64, 16);
  g.lineTo(64, 230);
  g.moveTo(64, 70);
  g.quadraticCurveTo(90, 120, 96, 190);
  g.moveTo(64, 70);
  g.quadraticCurveTo(38, 120, 32, 190);
  g.moveTo(64, 120);
  g.lineTo(86, 132);
  g.moveTo(64, 120);
  g.lineTo(42, 132);
  g.stroke();
  return makeTexture(c);
}

const wingGeo = new THREE.PlaneGeometry(0.62, 0.32);
let sharedWingTex = null;

function wingMap() {
  if (!sharedWingTex) sharedWingTex = wingTexture();
  return sharedWingTex;
}

function shade(mesh, cast = true) {
  // Shadows render on demand, so the cast relies on a soft floor shadow.
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

function limb(a, b, radius, material) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.72, len, 6), material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return shade(mesh);
}

function addLeg(group, side, index, material) {
  // Feet rest on the cushion. Hips stay on the body, knees bow out so the legs
  // clear the seat box instead of passing through it.
  const zHip = [0.08, -0.02, -0.1][index];
  const zFoot = [0.14, 0.04, -0.04][index];
  const hip = new THREE.Vector3(side * 0.14, 0.34, zHip);
  const knee = new THREE.Vector3(side * 0.28, 0.22, (zHip + zFoot) * 0.5);
  const foot = new THREE.Vector3(side * 0.2, 0.17, zFoot);
  group.add(limb(hip, knee, 0.028, material));
  group.add(limb(knee, foot, 0.02, material));
}

// Headwear covers the antennae, and the antennae accessory replaces them.
const NO_ANTENNAE = new Set(['top-hat', 'cap', 'bowler', 'crown', 'antennae']);

/** Where each antenna starts and ends, in head space, clear of the accessory. */
function antennaPath(kind, side) {
  if (NO_ANTENNAE.has(kind)) return null;
  const v = (x, y, z) => new THREE.Vector3(side * x, y, z);
  if (kind === 'bow') return [v(0.03, 0.09, -0.07), v(0.06, 0.2, -0.17)];
  return [v(0.025, 0.08, -0.005), v(0.068, 0.205, -0.082)];
}

function addAccessory(head, kind) {
  const black = new THREE.MeshStandardMaterial({ color: 0x16120f, roughness: 0.45 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xe6c15a, metalness: 0.75, roughness: 0.28 });
  const cloth = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.7 });
  const wine = new THREE.MeshStandardMaterial({ color: 0x8e1e32, roughness: 0.55 });

  if (kind === 'top-hat') {
    const brim = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.02, 14), black));
    brim.position.y = 0.12;
    const crown = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.16, 14), black));
    crown.position.y = 0.21;
    const band = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.102, 0.102, 0.03, 14), wine));
    band.position.y = 0.15;
    head.add(brim, crown, band);
  } else if (kind === 'scarf') {
    const wrap = shade(new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.032, 6, 14), wine));
    wrap.rotation.x = Math.PI / 2;
    wrap.position.set(0, -0.02, 0.04);
    const tail = shade(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.28, 0.025), wine));
    tail.position.set(0.12, -0.16, 0.06);
    tail.rotation.z = 0.35;
    const stripe = shade(new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.04, 0.028), cloth));
    stripe.position.copy(tail.position);
    stripe.rotation.z = tail.rotation.z;
    head.add(wrap, tail, stripe);
  } else if (kind === 'monocle') {
    const ring = shade(new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.01, 6, 14), gold));
    ring.position.set(0.1, 0.02, -0.155);
    const lens = new THREE.Mesh(
      new THREE.CircleGeometry(0.07, 12),
      new THREE.MeshStandardMaterial({
        color: 0xc9e4ff,
        transparent: true,
        opacity: 0.35,
        roughness: 0.05,
        metalness: 0.1,
      }),
    );
    lens.position.set(0.1, 0.02, -0.155);
    const chainMat = gold;
    for (let i = 0; i < 4; i++) {
      const bead = shade(new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 6), chainMat));
      bead.position.set(0.16 + i * 0.028, -0.02 - i * 0.04, -0.04);
      head.add(bead);
    }
    head.add(ring, lens);
  } else if (kind === 'bow') {
    const loopGeo = new THREE.SphereGeometry(0.07, 8, 6);
    const left = shade(new THREE.Mesh(loopGeo, cloth));
    left.scale.set(1.35, 0.85, 0.45);
    left.position.set(-0.07, 0.13, 0.05);
    left.rotation.z = 0.5;
    const right = shade(new THREE.Mesh(loopGeo, cloth));
    right.scale.set(1.35, 0.85, 0.45);
    right.position.set(0.07, 0.13, 0.05);
    right.rotation.z = -0.5;
    const knot = shade(new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), wine));
    knot.position.set(0, 0.125, 0.05);
    head.add(left, right, knot);
  } else if (kind === 'crown') {
    const band = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.05, 8), gold));
    band.position.y = 0.13;
    head.add(band);
    for (let i = 0; i < 5; i++) {
      const tip = shade(new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.1, 5), gold));
      const a = (i / 5) * Math.PI * 2;
      tip.position.set(Math.cos(a) * 0.09, 0.2, Math.sin(a) * 0.09);
      head.add(tip);
    }
    const jewel = shade(new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshStandardMaterial({
      color: 0x49b6e8,
      emissive: 0x1a6ea8,
      emissiveIntensity: 0.6,
      roughness: 0.2,
    })));
    jewel.position.set(0, 0.13, -0.118);
    head.add(jewel);
  } else if (kind === 'sunglasses') {
    const glass = new THREE.MeshStandardMaterial({ color: 0x07060c, metalness: 0.7, roughness: 0.12, emissive: 0x2a1650, emissiveIntensity: 0.25 });
    const lensGeo = new THREE.CylinderGeometry(0.082, 0.07, 0.02, 18);
    const rimGeo = new THREE.TorusGeometry(0.08, 0.009, 6, 18);
    for (const side of [-1, 1]) {
      const lens = shade(new THREE.Mesh(lensGeo, glass));
      lens.rotation.x = Math.PI / 2;
      lens.scale.set(1.15, 1, 0.85);
      lens.position.set(side * 0.1, 0.035, -0.175);
      const rim = shade(new THREE.Mesh(rimGeo, gold));
      rim.scale.set(1.15, 0.85, 1);
      rim.position.copy(lens.position);
      const arm = shade(new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.014, 0.2), gold));
      arm.position.set(side * 0.19, 0.05, -0.08);
      arm.rotation.y = side * -0.12;
      head.add(lens, rim, arm);
    }
    const bridge = shade(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, 0.012), gold));
    bridge.position.set(0, 0.06, -0.18);
    head.add(bridge);
  } else if (kind === 'pocketwatch') {
    const face = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.018, 16), gold));
    face.rotation.x = Math.PI / 2;
    face.position.set(0.14, -0.02, 0.02);
    const dial = shade(new THREE.Mesh(
      new THREE.CircleGeometry(0.055, 16),
      new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.45 }),
    ));
    dial.position.set(0.14, -0.02, 0.032);
    const hand = shade(new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.045, 0.008), black));
    hand.position.set(0.14, 0.0, 0.04);
    hand.rotation.z = 0.4;
    const chain = shade(new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.008, 6, 12, Math.PI), gold));
    chain.position.set(0.08, 0.04, 0.02);
    chain.rotation.z = -0.6;
    head.add(face, dial, hand, chain);
  } else if (kind === 'cap') {
    const brim = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.02, 14), black));
    brim.position.y = 0.1;
    const crown = shade(new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), black));
    crown.scale.set(1.05, 0.9, 1.05);
    crown.position.y = 0.105;
    const bill = shade(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.02, 0.12), black));
    bill.position.set(0, 0.1, -0.14);
    head.add(brim, crown, bill);
  } else if (kind === 'bowler') {
    const brim = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.018, 14), black));
    brim.position.y = 0.1;
    const dome = shade(new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), black));
    dome.scale.set(1, 1.3, 1);
    dome.position.y = 0.105;
    const band = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.112, 0.025, 14), wine));
    band.position.y = 0.12;
    head.add(brim, dome, band);
  } else if (kind === 'antennae') {
    const tip = new THREE.MeshStandardMaterial({ color: 0xe6c15a, emissive: 0x6a4a10, emissiveIntensity: 0.35, roughness: 0.4 });
    for (const side of [-1, 1]) {
      const end = new THREE.Vector3(side * 0.13, 0.31, -0.07);
      const stem = limb(new THREE.Vector3(side * 0.03, 0.09, -0.01), end, 0.012, black);
      const bulb = shade(new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), tip));
      bulb.position.copy(end);
      head.add(stem, bulb);
    }
  }
}

/**
 * Seated fly. Local origin is the seat, local -Z faces the table.
 * Returns the group plus pieces the scene animates.
 */
export function createFly(meta) {
  const group = new THREE.Group();
  group.name = meta.id;
  group.userData.flyId = meta.id;

  const color = new THREE.Color(meta.color);
  color.offsetHSL(0, 0.2, -0.05);
  const body = new THREE.MeshLambertMaterial({ color });
  const thoraxMat = new THREE.MeshLambertMaterial({
    color: color.clone().lerp(new THREE.Color(0x140c08), 0.1),
  });
  const bandMat = new THREE.MeshLambertMaterial({ color: color.clone().multiplyScalar(0.42) });
  const legMat = new THREE.MeshLambertMaterial({ color: color.clone().multiplyScalar(0.5) });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0x2a060c,
    emissive: 0x4a1018,
    emissiveIntensity: 0.35,
    roughness: 0.22,
    metalness: 0.08,
  });

  const abdomen = shade(new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), body));
  abdomen.scale.set(1.15, 0.9, 1.75);
  abdomen.position.set(0, 0.3, 0.16);
  abdomen.rotation.x = -0.4;
  group.add(abdomen);

  for (let i = 0; i < 3; i++) {
    const t = -0.35 + i * 0.38;
    const radial = Math.sqrt(Math.max(0.08, 1 - t * t));
    const band = shade(new THREE.Mesh(new THREE.TorusGeometry(0.16 * radial * 0.88, 0.011, 6, 12), bandMat));
    band.rotation.x = Math.PI / 2;
    band.position.set(0, 0, t * 0.16);
    abdomen.add(band);
  }

  const thorax = shade(new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), thoraxMat));
  thorax.scale.set(1.25, 1.05, 1.05);
  thorax.position.set(0, 0.4, -0.05);
  group.add(thorax);

  const neck = shade(new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), body));
  neck.position.set(0, 0.48, -0.16);
  group.add(neck);

  const head = new THREE.Group();
  head.position.set(0, 0.56, -0.24);
  const skull = shade(new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), body));
  skull.scale.set(1.15, 1.0, 0.95);
  head.add(skull);

  const eyes = [];
  for (const side of [-1, 1]) {
    const eye = shade(new THREE.Mesh(new THREE.SphereGeometry(0.086, 8, 7), eyeMat));
    eye.position.set(side * 0.1, 0.02, -0.08);
    head.add(eye);
    eyes.push(eye);
  }

  const antennaMat = legMat;
  for (const side of [-1, 1]) {
    const path = antennaPath(meta.accessory, side);
    if (!path) continue;
    const ant = limb(path[0], path[1], 0.011, antennaMat);
    ant.name = 'antenna';
    head.add(ant);
  }

  const worn = new THREE.Group();
  worn.name = 'accessory';
  addAccessory(worn, meta.accessory);
  head.add(worn);
  group.add(head);

  for (let i = 0; i < 3; i++) {
    addLeg(group, 1, i, legMat);
    addLeg(group, -1, i, legMat);
  }

  const wings = [];
  const wingBases = [];
  for (const side of [-1, 1]) {
    const mat = new THREE.MeshStandardMaterial({
      map: wingMap(),
      color: color.clone().lerp(new THREE.Color(0xffffff), 0.42),
      transparent: true,
      opacity: 0.78,
      roughness: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const wing = new THREE.Mesh(wingGeo, mat);
    wing.castShadow = false;
    wing.position.set(side * 0.14, 0.5, -0.02);
    const baseZ = side * 0.85;
    wing.rotation.set(-0.55, side * -0.15, baseZ);
    group.add(wing);
    wings.push(wing);
    wingBases.push(baseZ);
  }

  const toned = [
    { mat: body, base: color.clone() },
    { mat: thoraxMat, base: thoraxMat.color.clone() },
  ];
  return { group, wings, wingBases, eyes, eyeMat, toned, phase: Math.random() * Math.PI * 2 };
}

/** Smaller standing beetle. Local origin is the feet, local -Z faces the table. */
export function createBeetle() {
  const group = new THREE.Group();
  group.name = 'chip';

  const shellMat = new THREE.MeshStandardMaterial({
    color: 0x173528,
    emissive: 0x0c2418,
    emissiveIntensity: 0.25,
    metalness: 0.55,
    roughness: 0.32,
  });
  const dark = new THREE.MeshStandardMaterial({ color: 0x24180f, roughness: 0.6 });
  const hornMat = new THREE.MeshStandardMaterial({ color: 0x3a2a18, roughness: 0.4, metalness: 0.2 });

  const belly = shade(new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), dark));
  belly.scale.set(1.3, 0.7, 1.5);
  belly.position.set(0, 0.22, 0.02);
  group.add(belly);

  const shell = shade(new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 12), shellMat));
  shell.scale.set(1.25, 0.85, 1.45);
  shell.position.set(0, 0.34, 0.04);
  group.add(shell);

  const seam = shade(new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.08, 0.42), dark));
  seam.position.set(0, 0.46, 0.04);
  group.add(seam);

  const head = shade(new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), dark));
  head.position.set(0, 0.3, -0.22);
  group.add(head);

  const horn = shade(new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.26, 7), hornMat));
  horn.position.set(0, 0.1, -0.12);
  horn.rotation.x = -Math.PI / 2 + 0.5;
  head.add(horn);

  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0x1a120c,
    roughness: 0.3,
  });
  for (const side of [-1, 1]) {
    const eye = shade(new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 5), eyeMat));
    eye.position.set(side * 0.07, 0.34, -0.28);
    group.add(eye);
  }

  const legMat = dark;
  for (let i = 0; i < 3; i++) {
    for (const side of [-1, 1]) {
      const z = -0.08 + i * 0.1;
      const hip = new THREE.Vector3(side * 0.12, 0.18, z);
      const knee = new THREE.Vector3(side * 0.22, 0.1, z + 0.02);
      const foot = new THREE.Vector3(side * 0.16, 0.02, z + 0.06);
      group.add(limb(hip, knee, 0.02, legMat));
      group.add(limb(knee, foot, 0.016, legMat));
    }
  }

  group.scale.setScalar(1.28);
  return group;
}

const FADED_MESH_OPACITY = 0.28;

function collectBodyMaterials(group) {
  const materials = [];
  const seen = new Set();
  group.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const list = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of list) {
      if (seen.has(mat)) continue;
      seen.add(mat);
      materials.push({
        mat,
        opacity: mat.opacity,
        transparent: mat.transparent,
        depthWrite: mat.depthWrite,
      });
    }
  });
  return materials;
}

function applyFlyFade(fly, faded) {
  if (fly.faded === faded) return;
  fly.faded = faded;
  for (const entry of fly.bodyMaterials) {
    entry.mat.transparent = faded ? true : entry.transparent;
    entry.mat.opacity = faded ? FADED_MESH_OPACITY : entry.opacity;
    entry.mat.depthWrite = faded ? false : entry.depthWrite;
    entry.mat.needsUpdate = true;
  }
}

function makeChair(color) {
  const group = new THREE.Group();
  const wood = new THREE.MeshLambertMaterial({ color: 0x2e1a1c });
  const cushionColor = new THREE.Color(color).lerp(new THREE.Color(0x3a2a22), 0.55);
  const cushion = new THREE.MeshLambertMaterial({ color: cushionColor });
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.23, 0.08, 12), cushion);
  seat.scale.set(1.05, 1, 1.1);
  seat.position.set(0, 0.42, 0.06);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.04), wood);
  back.position.set(0, 0.55, 0.35);
  for (const x of [-0.14, 0.14]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.26, 0.035), wood);
    post.position.set(x, 0.42, 0.29);
    post.rotation.x = 0.55;
    group.add(post);
  }
  for (const [x, z] of [[-0.14, -0.08], [0.14, -0.08], [-0.14, 0.2], [0.14, 0.2]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 0.4, 6), wood);
    leg.position.set(x, 0.2, z);
    group.add(leg);
  }
  group.add(seat, back);
  mergeStatic(group);
  return group;
}

/** Original models, scaled so they read around the table. */
const SCALE = 1.18;
const SEAT_Y = 0.32;

function holder(x, z, yaw) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = yaw;
  const inner = new THREE.Group();
  inner.rotation.y = Math.PI; // the models face -Z
  group.add(inner);
  return { group, inner };
}

export function createFlyRig(meta, spot) {
  const { group, inner } = holder(spot.x, spot.z, spot.yaw);
  const fly = createFly(meta);
  fly.group.position.set(0, SEAT_Y, -0.12);
  const body = new THREE.Group();
  body.scale.setScalar(SCALE);
  body.add(makeChair(meta.color), fly.group);
  inner.add(body);
  mergeStatic(fly.group);
  fly.bodyMaterials = collectBodyMaterials(fly.group);
  fly.faded = false;
  return { ...fly, model: fly.group, group, accent: meta.color, top: 1.25 * SCALE, hop: -1, state: { out: false, hover: false } };
}

export function react(r, kind, now, delay = 0) {
  if (kind === 'bet' || kind === 'raise' || kind === 'allin' || kind === 'win') r.hop = now + delay;
}

export function animateFly(r, now, dt, still) {
  applyFlyFade(r, r.state.out);
  const flap = still ? 0 : Math.sin(now * 14 + r.phase) * 0.16;
  r.wings.forEach((wing, i) => { wing.rotation.z = r.wingBases[i] + flap * (i === 0 ? 1 : -1); });
  const t = (now - r.hop) / 0.45;
  r.model.position.y = SEAT_Y + (!still && r.hop >= 0 && t > 0 && t < 1 ? Math.sin(t * Math.PI) * 0.08 : 0);
  const want = r.state.hover ? 1.08 : 1;
  r.model.scale.setScalar(r.model.scale.x + (want - r.model.scale.x) * Math.min(1, dt * 14));
}

export function createBeetleRig(spot) {
  const { group, inner } = holder(spot.x, spot.z, spot.yaw);
  inner.scale.setScalar(SCALE);
  const wood = new THREE.MeshStandardMaterial({ color: 0x2e1a1c, roughness: 0.6 });
  const seatTop = 0.8;
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, seatTop - 0.06, 8), wood);
  post.position.y = (seatTop - 0.06) / 2;
  const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.08, 12), wood);
  stool.position.y = seatTop - 0.04;
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.06, 10), wood);
  foot.position.y = 0.03;
  const stand = new THREE.Group();
  stand.add(post, stool, foot);
  mergeStatic(stand);
  const model = createBeetle();
  model.position.y = seatTop;
  mergeStatic(model);
  inner.add(stand, model);
  return { group, model, base: seatTop, top: (seatTop + 0.75) * SCALE, throws: [] };
}

export function queueThrow(r, now, delay) {
  r.throws.push(now + delay);
}

export function animateBeetle(r, now, dt, still) {
  r.throws = r.throws.filter((at) => now - at < 0.3);
  const at = r.throws.find((v) => v <= now);
  r.model.position.y = r.base + (!still && at !== undefined ? Math.sin(((now - at) / 0.3) * Math.PI) * 0.05 : 0);
}

export function disposeRig(r) {
  r.group.traverse((obj) => {
    if (!obj.isMesh) return;
    if (obj.geometry !== wingGeo) obj.geometry.dispose();
    obj.material.dispose();
  });
}
