/** Oval poker table. Felt top sits exactly at TABLE.top. */

import * as THREE from 'three';
import { SPOTS, TABLE } from '../stage.js';
import { feltTexture, leatherTexture, woodTexture } from './motifs.js';
import { FONT } from './palette.js';

function ovalMesh(rx, rz, material, y, segs = 48) {
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(1, segs), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.scale.set(rx, rz, 1);
  mesh.position.y = y;
  return mesh;
}

function ovalTube(rx, rz, radius, y, material, tubular = 40, radial = 8) {
  const pts = [];
  for (let i = 0; i < tubular; i++) {
    const a = (i / tubular) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * rx, 0, Math.sin(a) * rz));
  }
  const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.2);
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, tubular, radius, radial, true), material);
  mesh.position.y = y;
  return mesh;
}

export function buildTable() {
  const group = new THREE.Group();
  group.name = 'table';

  const felt = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    map: feltTexture(),
  });
  const leather = new THREE.MeshLambertMaterial({ map: leatherTexture() });
  const wood = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    map: woodTexture(),
  });
  const woodDark = new THREE.MeshLambertMaterial({
    color: 0x7a6464,
    map: woodTexture(),
  });

  const feltTop = ovalMesh(TABLE.feltRx, TABLE.feltRz, felt, TABLE.top, 72);
  feltTop.receiveShadow = true;
  feltTop.name = 'felt';
  group.add(feltTop);

  const railRx = (TABLE.feltRx + TABLE.apronRx) * 0.5;
  const railRz = (TABLE.feltRz + TABLE.apronRz) * 0.5;
  const rail = ovalTube(railRx, railRz, 0.16, TABLE.top + 0.04, leather, 72, 10);
  rail.castShadow = true;
  rail.receiveShadow = true;
  rail.name = 'rail';
  group.add(rail);

  const body = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.02, 0.2, 64), wood);
  body.scale.set(TABLE.apronRx, 1, TABLE.apronRz);
  body.position.y = TABLE.top - 0.14;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.55, 0.52, 12), woodDark);
  pedestal.position.y = 0.3;
  pedestal.castShadow = true;
  pedestal.receiveShadow = true;
  group.add(pedestal);

  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.82, 0.08, 12), wood);
  foot.position.y = 0.04;
  foot.receiveShadow = true;
  foot.castShadow = true;
  group.add(foot);

  const curve = new THREE.EllipseCurve(0, 0, TABLE.feltRx * 0.78, TABLE.feltRz * 0.7, 0, Math.PI * 2, false, 0);
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(
      curve.getPoints(64).map((p) => new THREE.Vector3(TABLE.x + p.x, TABLE.top + 0.006, TABLE.z + p.y)),
    ),
    new THREE.LineBasicMaterial({ color: 0xf7f1f1, transparent: true, opacity: 0.4 }),
  );
  line.name = 'bet-line';
  group.add(line);

  const pot = new THREE.Mesh(
    new THREE.RingGeometry(0.5, 0.58, 48),
    new THREE.MeshBasicMaterial({ color: 0xf7f1f1, transparent: true, opacity: 0.7, side: THREE.DoubleSide }),
  );
  pot.rotation.x = -Math.PI / 2;
  pot.position.set(SPOTS.pot.x, TABLE.top + 0.005, SPOTS.pot.z);
  pot.name = 'pot-mark';
  group.add(pot);

  const potLabel = new THREE.Mesh(
    new THREE.PlaneGeometry(0.78, 0.3),
    new THREE.MeshBasicMaterial({
      map: potTexture(),
      transparent: true,
      depthWrite: false,
    }),
  );
  potLabel.rotation.x = -Math.PI / 2;
  potLabel.position.set(SPOTS.pot.x, TABLE.top + 0.006, SPOTS.pot.z);
  group.add(potLabel);

  return group;
}

function potTexture() {
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 72;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 192, 72);
  g.fillStyle = 'rgba(247, 241, 241, 0.9)';
  g.font = `400 56px ${FONT.display}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('POT', 96, 36, 170);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
