/**
 * A few accents for the den: paper lanterns, shoji screens, bamboo, a torii, and low seating.
 * Every model sits in assets/room/decor.glb, with sources and licences in LICENSE.txt beside it.
 * The file loads after the room is up.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROOM } from '../stage.js';

const MODELS = new URL('../../../assets/room/decor.glb', import.meta.url).href;
const PI = Math.PI;

/* `u` runs left to right as seen from the table and `d` is the distance out from the wall. */
const prop = (model, u, d, height, { y = 0, turn = 0, cloth } = {}) => ({ model, u, d, height, y, turn, cloth });
const lantern = (u, y, height = 0.85) => prop('lantern', u, 0.75, height, { y, turn: u });
const lanterns = (from, to, n, y) => Array.from({ length: n }, (_, i) => lantern(from + ((to - from) * i) / (n - 1), y - (i % 2) * 0.25));
const shoji = (u, n = 2, height = 2.3) => Array.from({ length: n }, (_, i) => prop('shoji', u + (i - (n - 1) / 2) * height * 0.9, 0.35, height));
const bamboo = (u, d = 0.9) => [prop('planter', u, d, 0.75), prop('bamboo', u, d, 2.6, { y: 0.6, turn: u })];
const bench = (u) => prop('bench', u, 0.9, 0.8);

const sofa = (u, d = 0.95) => [prop('sofa', u, d, 1.2, { cloth: 'wine' }), prop('table', u, d + 1.35, 0.6)];

const LAYOUT = {
  'wall-far': [
    ...lanterns(0.1, 2.3, 3, 3.6),
    ...sofa(-5.6),
    lantern(-8.9, 3.2, 1.0),
    lantern(-2.9, 3.2, 1.0),
    ...shoji(7.0, 2, 2.8),
    bench(7.0),
    ...bamboo(10.0, 1.2),
  ],
  'wall-right': [
    ...shoji(-0.4, 2, 2.8),
    ...sofa(-0.4, 1.15),
    lantern(-3.9, 3.4, 0.85),
    lantern(3.1, 3.4, 0.85),
    ...bamboo(6.8),
  ],
  'wall-left': [
    ...shoji(-1.2, 2, 2.8),
    prop('chair', -2.4, 1.5, 1.15, { turn: 0.35, cloth: 'wine' }),
    prop('chair', 0.0, 1.5, 1.15, { turn: -0.35, cloth: 'wine' }),
    lantern(-4.7, 3.4, 0.85),
    lantern(2.3, 3.4, 0.85),
    ...bamboo(-7.4),
  ],
  'wall-near': [
    prop('torii', 2.15, 0.6, 3.6),
    lantern(-0.7, 3.4, 0.95),
    lantern(5.0, 3.4, 0.95),
    ...shoji(-5.0, 2, 2.8),
    bench(-5.0),
    ...bamboo(8.4),
  ],
};

/** Where each wall's frame sits, turned so +Z points into the room. */
const WALLS = {
  'wall-far': [0, -ROOM.halfD, 0],
  'wall-near': [0, ROOM.halfD, PI],
  'wall-left': [-ROOM.halfW, 0, PI / 2],
  'wall-right': [ROOM.halfW, 0, -PI / 2],
};

function materials() {
  const flat = (color) => new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });
  const lit = (color, emissive, emissiveIntensity) => new THREE.MeshLambertMaterial({ color, emissive, emissiveIntensity, side: THREE.DoubleSide });
  return {
    ink: flat(0x1c1416),
    red: lit(0x7a1020, 0x4a060e, 0.5),
    wine: flat(0x5a1420),
    leaf: flat(0x2a3a2c),
    leaf2: flat(0x3a4c36),
    glow: lit(0x5a4030, 0xe89048, 0.4),
    rib: lit(0x3e2a20, 0xa85a2c, 0.3),
    paper: lit(0x4a3c38, 0x5a3c32, 0.5),
  };
}

function plain(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  return g;
}

function prepare(node) {
  const parts = [];
  node.traverse((o) => {
    if (!o.isMesh) return;
    const geo = plain(o.geometry);
    geo.computeVertexNormals();
    // Some models have zero-area triangles. Their empty normals turn into NaN pixels, which bloom smears into black bands.
    const n = geo.attributes.normal;
    for (let i = 0; i < n.count; i++) {
      if (!(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) > 0.5)) n.setXYZ(i, 0, 1, 0);
    }
    parts.push({ geo, role: o.material.name });
  });
  return parts;
}

export async function loadDecor(root) {
  const { scene } = await new GLTFLoader().loadAsync(MODELS);
  const models = new Map(scene.children.map((n) => [n.name, prepare(n)]));
  const mats = materials();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (const [wall, list] of Object.entries(LAYOUT)) {
    const [x, z, ry] = WALLS[wall];
    const group = new THREE.Group();
    group.name = `decor:${wall}`;
    group.userData.wall = wall;
    group.userData.keepSeparate = true;
    group.position.set(x, 0, z);
    group.rotation.y = ry;
    const buckets = new Map();
    const add = (role, geo) => {
      if (!buckets.has(role)) buckets.set(role, []);
      buckets.get(role).push(geo);
    };
    for (const item of list) {
      const { model, u, d, height, y, turn, cloth } = item;
      m.compose(new THREE.Vector3(u, y, d), q.setFromAxisAngle(up, turn), new THREE.Vector3(height, height, height));
      for (const p of models.get(model) || []) add(cloth && p.role === 'red' ? cloth : p.role, p.geo.clone().applyMatrix4(m));
      if (model === 'lantern') {
        const top = y + height - 0.05;
        const len = ROOM.height - top;
        add('ink', plain(new THREE.BoxGeometry(0.035, len, 0.035)).translate(u, top + len / 2, d));
      }
    }
    // One draw call per material on each wall.
    for (const [role, geos] of buckets) {
      const mesh = new THREE.Mesh(mergeGeometries(geos, false), mats[role]);
      mesh.raycast = () => {};
      group.add(mesh);
    }
    group.traverse((o) => { o.updateMatrix(); o.matrixAutoUpdate = false; });
    root.add(group);
  }
}
