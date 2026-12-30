/** Enclosed poker den: carpet, velvet, wood, bar, lounge, cage. See index.js for the contract. */

import * as THREE from 'three';
import { artTexture, carpetTexture, feltTexture, rulesTexture, velvetTexture, woodTexture } from '../textures.js';
import { box, shade, stage } from './kit.js';
import { ROOM, TABLE } from '../stage.js';

export function createMaterials() {
  const woodMap = woodTexture();
  const velvetMap = velvetTexture();
  const carpetMap = carpetTexture();
  const feltMap = feltTexture();
  return {
    wood: new THREE.MeshLambertMaterial({ map: woodMap, color: 0xffffff }),
    woodDark: new THREE.MeshLambertMaterial({ map: woodMap, color: 0x6a5038 }),
    velvet: new THREE.MeshLambertMaterial({ map: velvetMap, color: 0xffffff, side: THREE.DoubleSide }),
    carpet: new THREE.MeshLambertMaterial({ map: carpetMap, color: 0x6a5056 }),
    felt: new THREE.MeshLambertMaterial({ map: feltMap, color: 0xffffff }),
    leather: new THREE.MeshLambertMaterial({ color: 0x3a2218 }),
    leatherDark: new THREE.MeshLambertMaterial({ color: 0x24140e }),
    woodMatte: new THREE.MeshLambertMaterial({ map: woodMap, color: 0xffffff }),
    woodDarkMatte: new THREE.MeshLambertMaterial({ map: woodMap, color: 0x6a5038 }),
    leatherMatte: new THREE.MeshLambertMaterial({ color: 0x3a2218 }),
    leatherDarkMatte: new THREE.MeshLambertMaterial({ color: 0x24140e }),
    brass: new THREE.MeshStandardMaterial({ color: 0xd4b06a, metalness: 0.72, roughness: 0.34 }),
    bulb: new THREE.MeshStandardMaterial({
      color: 0xfff1d2,
      emissive: 0xffc48a,
      emissiveIntensity: 0.85,
      toneMapped: false,
    }),
    shade: new THREE.MeshLambertMaterial({ color: 0x2a1a10, side: THREE.DoubleSide }),
    bottleAmber: new THREE.MeshLambertMaterial({ color: 0xc47a22 }),
    bottleGreen: new THREE.MeshLambertMaterial({ color: 0x1f6a3a }),
    rug: new THREE.MeshLambertMaterial({ color: 0x2e1a1e }),
    chipRed: new THREE.MeshLambertMaterial({ color: 0xc73a3a }),
    chipBlue: new THREE.MeshLambertMaterial({ color: 0x2a5bd7 }),
    chipGreen: new THREE.MeshLambertMaterial({ color: 0x1f8a4a }),
    chipBlack: new THREE.MeshLambertMaterial({ color: 0x1a1a1a }),
    chipGold: new THREE.MeshLambertMaterial({ color: 0xe6c15a }),
  };
}

function wallPlane(w, h, mat, x, y, z, rotY, name) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.y = rotY;
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  mesh.name = name;
  mesh.userData.keepSeparate = true;
  mesh.userData.wall = name;
  return mesh;
}

function addShell(parent, mats) {
  const { halfW, halfD, height } = ROOM;
  const floor = stage(new THREE.Mesh(new THREE.PlaneGeometry(halfW * 2, halfD * 2), mats.carpet), false);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0;
  parent.add(floor);

  const fall = document.createElement('canvas');
  fall.width = fall.height = 256;
  const fg = fall.getContext('2d');
  const grd = fg.createRadialGradient(128, 128, 28, 128, 128, 128);
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    grd.addColorStop(t, `rgba(8,3,5,${(0.74 * t * t * (3 - 2 * t)).toFixed(3)})`);
  }
  fg.fillStyle = grd;
  fg.fillRect(0, 0, 256, 256);
  const fallTex = new THREE.CanvasTexture(fall);
  const shadeFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(halfW * 2, halfD * 2),
    new THREE.MeshBasicMaterial({ map: fallTex, transparent: true, depthWrite: false }),
  );
  shadeFloor.rotation.x = -Math.PI / 2;
  shadeFloor.position.y = 0.008;
  shadeFloor.raycast = () => {};
  parent.add(shadeFloor);

  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(halfW * 2, halfD * 2),
    new THREE.MeshLambertMaterial({ color: 0x1a120e }),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = height;
  ceiling.userData.hideFromAbove = true;
  ceiling.userData.keepSeparate = true;
  ceiling.name = 'ceiling';
  parent.add(ceiling);

  parent.add(wallPlane(halfW * 2, height, mats.velvet, 0, height / 2, -halfD, 0, 'wall-far'));
  parent.add(wallPlane(halfW * 2, height, mats.velvet, 0, height / 2, halfD, Math.PI, 'wall-near'));
  parent.add(wallPlane(halfD * 2, height, mats.velvet, -halfW, height / 2, 0, Math.PI / 2, 'wall-left'));
  parent.add(wallPlane(halfD * 2, height, mats.velvet, halfW, height / 2, 0, -Math.PI / 2, 'wall-right'));
}

function wallGroup(name) {
  const g = new THREE.Group();
  g.userData.wall = name;
  g.userData.keepSeparate = true;
  return g;
}

function addTrim(parent, mats) {
  const { halfW, halfD, height } = ROOM;
  const railY = 1.15;
  const t = 0.08;
  const far = wallGroup('wall-far');
  const near = wallGroup('wall-near');
  const left = wallGroup('wall-left');
  const right = wallGroup('wall-right');
  far.add(box(halfW * 2, railY, t, mats.woodDarkMatte, 0, railY / 2, -halfD + t / 2));
  near.add(box(halfW * 2, railY, t, mats.woodDarkMatte, 0, railY / 2, halfD - t / 2));
  left.add(box(t, railY, halfD * 2, mats.woodDarkMatte, -halfW + t / 2, railY / 2, 0));
  right.add(box(t, railY, halfD * 2, mats.woodDarkMatte, halfW - t / 2, railY / 2, 0));
  far.add(box(halfW * 2, 0.08, 0.1, mats.woodMatte, 0, railY, -halfD + 0.08));
  near.add(box(halfW * 2, 0.08, 0.1, mats.woodMatte, 0, railY, halfD - 0.08));
  left.add(box(0.1, 0.08, halfD * 2, mats.woodMatte, -halfW + 0.08, railY, 0));
  right.add(box(0.1, 0.08, halfD * 2, mats.woodMatte, halfW - 0.08, railY, 0));
  far.add(box(halfW * 2, 0.1, 0.16, mats.woodDarkMatte, 0, height - 0.05, -halfD + 0.06));
  parent.add(far, near, left, right);
}

function addPicture(parent, mats, x, y, z, ry, kind) {
  const frame = box(0.92, 0.92, 0.05, mats.woodMatte, x, y, z);
  frame.rotation.y = ry;
  const art = new THREE.Mesh(
    new THREE.PlaneGeometry(0.74, 0.74),
    new THREE.MeshLambertMaterial({ map: kind === 'rules' ? rulesTexture() : artTexture(kind) }),
  );
  const normal = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
  art.position.set(x, y, z).addScaledVector(normal, 0.028);
  art.rotation.y = ry;
  parent.add(frame, art);
}

function chipStack(mats, n, x, y, z) {
  const colors = [mats.chipRed, mats.chipBlue, mats.chipGreen, mats.chipBlack, mats.chipGold];
  const group = new THREE.Group();
  const geo = new THREE.CylinderGeometry(0.09, 0.09, 0.028, 10);
  for (let i = 0; i < n; i++) {
    const chip = new THREE.Mesh(geo, colors[i % colors.length]);
    chip.castShadow = false;
    chip.receiveShadow = false;
    chip.position.set(x, y + 0.014 + i * 0.028, z);
    group.add(chip);
  }
  return group;
}

function bottle(mats, x, y, z, kind) {
  const mat = kind === 'green' ? mats.bottleGreen : mats.bottleAmber;
  const body = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.062, 0.26, 8), mat));
  body.position.set(x, y + 0.13, z);
  const neck = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.026, 0.09, 6), mat));
  neck.position.set(x, y + 0.305, z);
  const cap = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.028, 6), mats.brass));
  cap.position.set(x, y + 0.364, z);
  return [body, neck, cap];
}

function addBar(parent, mats) {
  const wallZ = -ROOM.halfD;
  const z = wallZ + 0.52;
  const topY = 1.04;
  const topH = 0.1;
  const baseH = topY - topH / 2;
  parent.add(box(3.2, baseH, 0.5, mats.woodDarkMatte, 1.15, baseH / 2, z));
  parent.add(box(3.28, topH, 0.62, mats.woodMatte, 1.15, topY, z));
  parent.add(box(3.22, 0.035, 0.04, mats.brass, 1.15, 0.7, z + 0.27));

  const shelfZ = wallZ + 0.16;
  const shelfD = 0.24;
  const shelfH = 0.05;
  const shelf1Y = 1.78;
  const shelf2Y = 2.28;
  parent.add(box(2.5, shelfH, shelfD, mats.woodMatte, 1.2, shelf1Y, shelfZ));
  parent.add(box(2.5, shelfH, shelfD, mats.woodMatte, 1.2, shelf2Y, shelfZ));
  parent.add(box(0.05, shelf2Y - 1.15, 0.05, mats.woodDarkMatte, 0.0, (shelf2Y + 1.15) / 2, shelfZ));
  parent.add(box(0.05, shelf2Y - 1.15, 0.05, mats.woodDarkMatte, 2.4, (shelf2Y + 1.15) / 2, shelfZ));

  const barTop = topY + topH / 2;
  for (let i = 0; i < 5; i++) {
    const x = 0.05 + i * 0.52;
    parent.add(...bottle(mats, x, barTop, z, i % 2 ? 'green' : 'amber'));
    parent.add(...bottle(mats, x + 0.08, shelf1Y + shelfH / 2, shelfZ, i % 2 ? 'amber' : 'green'));
  }

  for (let i = 0; i < 3; i++) {
    const x = 0.2 + i * 0.9;
    const stool = new THREE.Group();
    const poleH = 0.68;
    const pole = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, poleH, 6), mats.brass));
    pole.position.y = poleH / 2;
    const seat = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.07, 10), mats.leatherMatte));
    seat.position.y = poleH + 0.02;
    const foot = shade(new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.014, 6, 12), mats.brass));
    foot.rotation.x = Math.PI / 2;
    foot.position.y = 0.26;
    const spokeA = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.13, 5), mats.brass));
    spokeA.rotation.z = Math.PI / 2;
    spokeA.position.set(0.065, 0.26, 0);
    const spokeB = spokeA.clone();
    spokeB.position.set(-0.065, 0.26, 0);
    const spokeC = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.13, 5), mats.brass));
    spokeC.rotation.x = Math.PI / 2;
    spokeC.position.set(0, 0.26, 0.065);
    const spokeD = spokeC.clone();
    spokeD.position.set(0, 0.26, -0.065);
    stool.add(pole, seat, foot, spokeA, spokeB, spokeC, spokeD);
    stool.position.set(x, 0, z + 0.58);
    parent.add(stool);
  }
}

function addLounge(parent, mats) {
  const x = -7.4;
  const z = -7.55;
  const seatH = 0.28;
  const seatY = 0.22;
  parent.add(box(0.1, 0.16, 0.1, mats.woodDarkMatte, x - 0.62, 0.08, z - 0.22));
  parent.add(box(0.1, 0.16, 0.1, mats.woodDarkMatte, x + 0.62, 0.08, z - 0.22));
  parent.add(box(0.1, 0.16, 0.1, mats.woodDarkMatte, x - 0.62, 0.08, z + 0.22));
  parent.add(box(0.1, 0.16, 0.1, mats.woodDarkMatte, x + 0.62, 0.08, z + 0.22));
  parent.add(box(1.5, seatH, 0.62, mats.leatherMatte, x, seatY, z));
  parent.add(box(1.5, 0.52, 0.14, mats.leatherDarkMatte, x, 0.54, z - 0.24));
  parent.add(box(0.14, 0.38, 0.62, mats.leatherDarkMatte, x - 0.68, 0.47, z));
  parent.add(box(0.14, 0.38, 0.62, mats.leatherDarkMatte, x + 0.68, 0.47, z));

  const tx = x;
  const tz = z + 0.95;
  const tableTop = 0.4;
  parent.add(box(0.72, 0.07, 0.46, mats.woodMatte, tx, tableTop, tz));
  const legH = tableTop - 0.035;
  for (const [lx, lz] of [[-0.28, -0.16], [0.28, -0.16], [-0.28, 0.16], [0.28, 0.16]]) {
    parent.add(box(0.06, legH, 0.06, mats.woodDarkMatte, tx + lx, legH / 2, tz + lz));
  }
  parent.add(chipStack(mats, 6, tx, tableTop + 0.035, tz));
}

function addCage(parent, mats) {
  const x = -ROOM.halfW + 0.72;
  const z = -5.2;
  const counterY = 0.88;
  parent.add(box(0.08, 0.84, 0.08, mats.woodDarkMatte, x - 0.28, 0.42, z - 0.5));
  parent.add(box(0.08, 0.84, 0.08, mats.woodDarkMatte, x + 0.28, 0.42, z - 0.5));
  parent.add(box(0.08, 0.84, 0.08, mats.woodDarkMatte, x - 0.28, 0.42, z + 0.5));
  parent.add(box(0.08, 0.84, 0.08, mats.woodDarkMatte, x + 0.28, 0.42, z + 0.5));
  parent.add(box(0.72, 0.08, 1.18, mats.woodMatte, x, counterY, z));

  const barMat = mats.brass;
  const railY = 1.58;
  const barH = railY - (counterY + 0.04);
  const barMid = counterY + 0.04 + barH / 2;
  for (let i = 0; i < 4; i++) {
    const bx = x - 0.24 + i * 0.16;
    parent.add(box(0.025, barH, 0.025, barMat, bx, barMid, z - 0.5));
    parent.add(box(0.025, barH, 0.025, barMat, bx, barMid, z + 0.5));
  }
  parent.add(box(0.025, barH, 0.025, barMat, x - 0.32, barMid, z - 0.34));
  parent.add(box(0.025, barH, 0.025, barMat, x - 0.32, barMid, z));
  parent.add(box(0.025, barH, 0.025, barMat, x - 0.32, barMid, z + 0.34));
  parent.add(box(0.66, 0.03, 0.03, barMat, x, railY, z - 0.5));
  parent.add(box(0.66, 0.03, 0.03, barMat, x, railY, z + 0.5));
  parent.add(box(0.03, 0.03, 1.03, barMat, x - 0.32, railY, z));
  parent.add(box(0.03, 0.03, 1.03, barMat, x + 0.32, railY, z));
  for (let i = 0; i < 4; i++) {
    parent.add(box(0.025, barH, 0.025, barMat, x + 0.32, barMid, z - 0.36 + i * 0.24));
  }
  const stackY = counterY + 0.04;
  parent.add(chipStack(mats, 10, x - 0.16, stackY, z - 0.2));
  parent.add(chipStack(mats, 8, x + 0.14, stackY, z));
  parent.add(chipStack(mats, 12, x, stackY, z + 0.28));
}

function addDoor(parent, mats) {
  const z = ROOM.halfD - 0.05;
  parent.add(box(0.95, 2.15, 0.08, mats.woodDarkMatte, -2.15, 1.08, z));
  parent.add(box(0.72, 1.85, 0.04, mats.woodMatte, -2.15, 1.05, z - 0.03));
  const knob = shade(new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), mats.brass));
  knob.position.set(-1.88, 1.02, z - 0.06);
  parent.add(knob);
}

function addHeroLamp(parent, mats) {
  const g = new THREE.Group();
  const hang = 4.35;
  g.position.set(TABLE.x, hang, TABLE.z);
  const cordH = 1.15;
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, cordH, 6), mats.woodDark);
  cord.position.y = -cordH / 2;
  const cap = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.05, 8), mats.brass));
  cap.position.y = -cordH - 0.02;
  const shadeMesh = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.34, 0.24, 8), mats.shade));
  shadeMesh.position.y = -cordH - 0.16;
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), mats.bulb);
  bulb.position.y = -cordH - 0.28;
  g.add(cord, cap, shadeMesh, bulb);
  g.userData.keepSeparate = true;
  g.userData.hideFromAbove = true;
  parent.add(g);
  const rise = ROOM.height - hang;
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, rise, 6), mats.woodDark);
  cable.position.set(TABLE.x, hang + rise / 2, TABLE.z);
  cable.userData.hideFromAbove = true;
  cable.userData.keepSeparate = true;
  parent.add(cable);

  const spot = new THREE.SpotLight(0xffc48a, 5.2, 18, 1.15, 0.8, 1.45);
  spot.position.set(TABLE.x, hang - cordH - 0.2, TABLE.z);
  spot.target.position.set(TABLE.x, TABLE.top, TABLE.z);
  spot.castShadow = true;
  spot.shadow.mapSize.set(1024, 1024);
  spot.shadow.camera.near = 0.4;
  spot.shadow.camera.far = 8;
  spot.shadow.bias = -0.0006;
  spot.shadow.normalBias = 0.04;
  parent.add(spot);
  parent.add(spot.target);

  return { spot, bulb };
}

function addSconce(parent, mats, x, y, z, ry) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  const plate = shade(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, 0.03), mats.brass));
  const arm = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.1, 6), mats.brass));
  arm.rotation.x = Math.PI / 2;
  arm.position.z = 0.06;
  const cup = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.07, 8, 1, true), mats.shade));
  cup.position.set(0, -0.01, 0.12);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), mats.bulb);
  bulb.position.set(0, -0.01, 0.12);
  const glow = new THREE.PointLight(0xffd2a0, 0.35, 3.2, 2);
  glow.position.set(0, -0.01, 0.16);
  glow.castShadow = false;
  g.add(plate, arm, cup, bulb, glow);
  parent.add(g);
}

function addRug(parent, mats) {
  const rug = stage(new THREE.Mesh(new THREE.CircleGeometry(1, 32), mats.rug), false);
  rug.rotation.x = -Math.PI / 2;
  rug.scale.set(7.3, 6.0, 1);
  rug.position.set(TABLE.x, 0.012, TABLE.z);
  parent.add(rug);
}

function buildRoom(root, mats) {
  addShell(root, mats);
  addTrim(root, mats);
  const farFit = wallGroup('wall-far');
  const leftFit = wallGroup('wall-left');
  addBar(farFit, mats);
  addLounge(farFit, mats);
  addCage(leftFit, mats);
  root.add(farFit, leftFit);
  const far = wallGroup('wall-far');
  const near = wallGroup('wall-near');
  const left = wallGroup('wall-left');
  const right = wallGroup('wall-right');
  addPicture(far, mats, -3.35, 2.12, -ROOM.halfD + 0.06, 0, 'suits');
  addPicture(far, mats, 3.55, 2.12, -ROOM.halfD + 0.06, 0, 'house');
  addPicture(right, mats, ROOM.halfW - 0.06, 2.05, 0.4, -Math.PI / 2, 'house');
  addPicture(right, mats, ROOM.halfW - 0.06, 2.12, -2.5, -Math.PI / 2, 'suits');
  addPicture(left, mats, -ROOM.halfW + 0.06, 2.05, 2.2, Math.PI / 2, 'rules');
  addPicture(left, mats, -ROOM.halfW + 0.06, 2.15, -2.4, Math.PI / 2, 'suits');
  addDoor(near, mats);
  addSconce(left, mats, -ROOM.halfW + 0.05, 2.05, -0.4, Math.PI / 2);
  addSconce(left, mats, -ROOM.halfW + 0.05, 2.05, 4.3, Math.PI / 2);
  addSconce(right, mats, ROOM.halfW - 0.05, 2.05, 1.6, -Math.PI / 2);
  addSconce(right, mats, ROOM.halfW - 0.05, 2.05, -4.6, -Math.PI / 2);
  addSconce(far, mats, -5.4, 2.12, -ROOM.halfD + 0.05, 0);
  addSconce(far, mats, 5.5, 2.12, -ROOM.halfD + 0.05, 0);
  root.add(far, near, left, right);
  const lamp = addHeroLamp(root, mats);
  addRug(root, mats);
  return lamp;
}

export function hideCameraWalls(root, camera) {
  if (!root || !camera) return;
  const { halfW, halfD } = ROOM;
  const p = camera.position;
  root.traverse((obj) => {
    const wall = obj.userData?.wall;
    if (!wall) return;
    if (wall === 'wall-near') obj.visible = p.z < halfD - 0.15;
    else if (wall === 'wall-far') obj.visible = p.z > -halfD + 0.15;
    else if (wall === 'wall-left') obj.visible = p.x > -halfW + 0.15;
    else if (wall === 'wall-right') obj.visible = p.x < halfW - 0.15;
  });
}

export function build(ctx) {
  const { root, scene, renderer } = ctx;
  renderer.toneMappingExposure = 1.28;
  renderer.setClearColor(0x120c09);
  scene.fog = new THREE.Fog(0x1a100e, 46, 90);
  scene.background = new THREE.Color(0x1a1012);
  root.add(new THREE.AmbientLight(0xffe2c4, 0.58));
  root.add(new THREE.HemisphereLight(0xffd2a8, 0x2a1210, 0.68));
  for (const [x, z] of [[9.5, 0], [-9.5, 0], [0, 8.6], [0, -8.6]]) {
    const wash = new THREE.DirectionalLight(0xffd4ae, 0.88);
    wash.position.set(x, 6.2, z);
    root.add(wash);
  }
  const fill = new THREE.DirectionalLight(0xffe0bc, 1.05);
  fill.position.set(1.2, 3.4, 5.2);
  root.add(fill);
  const rim = new THREE.DirectionalLight(0xffc898, 0.55);
  rim.position.set(-3.4, 2.8, -4.2);
  root.add(rim);
  const face = new THREE.DirectionalLight(0xfff0d8, 0.7);
  face.position.set(0.2, 2.6, 6.4);
  root.add(face);
  const mats = createMaterials();
  const lamp = buildRoom(root, mats);
  return {
    mats,
    lamp,
    animated: false,
    tick() {},
  };
}

/** Kept for the unused legacy scene in ../scene.js. */
export function buildRoomInto(scene, mats) {
  const root = new THREE.Group();
  scene.add(root);
  return buildRoom(root, mats);
}
