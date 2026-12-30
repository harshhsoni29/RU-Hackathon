/** Loads the packed neuropil meshes. Pure parsing, no three.js. */

const MAGIC = 0x52425046; // 'FPBR' little-endian

export function parseAnatomy(buffer) {
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== MAGIC) throw new Error('Bad brain mesh');
  const version = view.getUint16(4, true);
  const count = view.getUint16(6, true);
  if (version !== 1) throw new Error('Unsupported brain mesh');
  let o = 8;
  const meshes = [];
  const readStr = () => {
    const n = view.getUint8(o); o += 1;
    const s = new TextDecoder().decode(new Uint8Array(buffer, o, n));
    o += n;
    return s;
  };
  for (let i = 0; i < count; i++) {
    const name = readStr();
    const kind = readStr();
    const nv = view.getUint16(o, true); o += 2;
    const ni = view.getUint32(o, true); o += 4;
    const origin = [view.getFloat32(o, true), view.getFloat32(o + 4, true), view.getFloat32(o + 8, true)];
    const scale = view.getFloat32(o + 12, true); o += 16;
    const positions = new Float32Array(nv * 3);
    for (let v = 0; v < nv * 3; v++) {
      positions[v] = origin[v % 3] + view.getInt16(o, true) * scale;
      o += 2;
    }
    const indices = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    for (let k = 0; k < ni; k++) {
      indices[k] = nv > 65535 ? view.getUint32(o, true) : view.getUint16(o, true);
      o += nv > 65535 ? 4 : 2;
    }
    meshes.push({ name, kind, positions, indices });
  }
  return meshes;
}

export function boundsOf(pos) {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i++) {
    const k = i % 3;
    if (pos[i] < lo[k]) lo[k] = pos[i];
    if (pos[i] > hi[k]) hi[k] = pos[i];
  }
  return { lo, hi };
}

export function signedVolume({ positions: p, indices: t }) {
  let v = 0;
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i] * 3; const b = t[i + 1] * 3; const c = t[i + 2] * 3;
    v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1])
      + p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2])
      + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return v / 6;
}

/** Which stage of the signal each region stands for. -1 is background tissue. */
export function stageOf(name) {
  if (/^(LA|ME|LO|LOP)_/.test(name)) return 0;
  if (name.startsWith('MB_')) return 1;
  if (/^(EB|FB|PB|NO)$/.test(name)) return 2;
  if (name === 'GNG' || name === 'VNC') return 3;
  return -1;
}

/** Where the nerve cord hangs, top to bottom. */
export const CORD = { top: -0.46, bottom: -1.1, z: -0.02 };

/** Softens the facets left by simplification without shrinking the shape. */
function relax({ positions: p, indices: t }, rounds) {
  const n = p.length / 3;
  const sum = new Float32Array(p.length);
  const cnt = new Float32Array(n);
  for (let r = 0; r < rounds * 2; r++) {
    sum.fill(0); cnt.fill(0);
    for (let i = 0; i < t.length; i += 3) {
      for (let e = 0; e < 3; e++) {
        const a = t[i + e]; const b = t[i + ((e + 1) % 3)];
        for (let k = 0; k < 3; k++) { sum[a * 3 + k] += p[b * 3 + k]; sum[b * 3 + k] += p[a * 3 + k]; }
        cnt[a]++; cnt[b]++;
      }
    }
    const f = r % 2 ? -0.53 : 0.5;
    for (let v = 0; v < n; v++) {
      if (!cnt[v]) continue;
      for (let k = 0; k < 3; k++) p[v * 3 + k] += f * (sum[v * 3 + k] / cnt[v] - p[v * 3 + k]);
    }
  }
}

/** Readies parsed meshes for drawing. Mutates and returns them. */
export function prepareAnatomy(meshes) {
  for (const m of meshes) {
    if (signedVolume(m) < 0) {
      for (let i = 0; i < m.indices.length; i += 3) { const x = m.indices[i + 1]; m.indices[i + 1] = m.indices[i + 2]; m.indices[i + 2] = x; }
    }
    relax(m, m.kind === 'neuropil' ? 3 : 5);
    m.stage = stageOf(m.name);
  }
  return meshes;
}

export async function loadAnatomyFiles() {
  const binUrl = new URL('../../../assets/brain/anatomy.bin', import.meta.url);
  const metaUrl = new URL('../../../assets/brain/anatomy.json', import.meta.url);
  const [bin, meta] = await Promise.all([
    fetch(binUrl).then((r) => { if (!r.ok) throw new Error('Brain mesh missing'); return r.arrayBuffer(); }),
    fetch(metaUrl).then((r) => { if (!r.ok) throw new Error('Brain landmarks missing'); return r.json(); }),
  ]);
  return { meshes: prepareAnatomy(parseAnatomy(bin)), meta };
}
