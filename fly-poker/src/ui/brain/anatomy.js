/**
 * Real Drosophila neuropil meshes, simplified and packed.
 * Signal lines still follow the model's own connections.
 */
import { loadAnatomyFiles } from './mesh.js';
import { buildFibres, glomeruli } from './fibres.js';
import { FORK, MOTOR_TIPS } from './routes.js';

export const NEUROPIL_NAMES = {
  hull: 'Brain surface',
  core: 'Central brain',
  LA_R: 'Lamina', LA_L: 'Lamina',
  ME_R: 'Medulla', ME_L: 'Medulla',
  LO_R: 'Lobula', LO_L: 'Lobula',
  LOP_R: 'Lobula plate', LOP_L: 'Lobula plate',
  AL_R: 'Antennal lobe', AL_L: 'Antennal lobe',
  LH_R: 'Lateral horn', LH_L: 'Lateral horn',
  MB_CA_R: 'Mushroom body', MB_CA_L: 'Mushroom body',
  MB_PED_R: 'Mushroom body', MB_PED_L: 'Mushroom body',
  MB_VL_R: 'Mushroom body', MB_VL_L: 'Mushroom body',
  MB_ML_R: 'Mushroom body', MB_ML_L: 'Mushroom body',
  EB: 'Ellipsoid body', FB: 'Fan-shaped body', PB: 'Protocerebral bridge', NO: 'Noduli',
  GNG: 'Subesophageal zone', SAD: 'Saddle',
  VNC: 'Ventral nerve cord',
  neck: 'Neck connective',
};

let pending = null;

export function loadAnatomy(lite = false) {
  if (!pending) pending = loadAnatomyFiles().catch((error) => { pending = null; throw error; });
  return pending.then(({ meshes, meta }) => ({
    meshes,
    landmarks: meta.landmarks,
    motorTips: MOTOR_TIPS,
    fork: FORK,
    fibres: buildFibres(meta.landmarks, MOTOR_TIPS, lite),
    glomeruli: glomeruli(meta.landmarks, lite),
  }));
}
