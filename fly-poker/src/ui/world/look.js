/** Warm environment reflections, subtle bloom, and a light vignette. No grain. */

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const VignetteShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.22 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uVignette;
    varying vec2 vUv;
    void main() {
      vec4 src = texture2D(tDiffuse, vUv);
      float vig = smoothstep(0.98, 0.42, length(vUv - 0.5));
      vec3 c = src.rgb * mix(1.0, vig, uVignette);
      gl_FragColor = vec4(c, src.a);
    }
  `,
};

export function applyEnvironment(scene, renderer, enabled) {
  if (!enabled) {
    scene.environment = null;
    return null;
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.28;
  pmrem.dispose();
  return env;
}

export function createLook(renderer, scene, camera, tier) {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.06, 0.25, 0.94);
  composer.addPass(bloom);
  const vignette = new ShaderPass(VignetteShader);
  composer.addPass(vignette);
  composer.addPass(new OutputPass());
  const look = {
    composer,
    bloom,
    vignette,
    setSize(w, h) {
      composer.setSize(w, h);
      bloom.setSize(w, h);
    },
    setTier(next) {
      bloom.enabled = Boolean(next.bloom);
      vignette.enabled = true;
    },
    render() {
      composer.render();
    },
    dispose() {
      composer.dispose();
    },
  };
  look.setTier(tier);
  return look;
}

export function applyLightRig(root, tier) {
  root.traverse((obj) => {
    if (obj.isSpotLight) {
      obj.castShadow = Boolean(tier.shadows);
      if (obj.shadow) obj.shadow.mapSize.set(tier.shadowSize, tier.shadowSize);
    }
  });
}
