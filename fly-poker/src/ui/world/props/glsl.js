/** Shared GLSL for the hand-lit graphic shading used by the cast and props. */

export const OUT = /* glsl */`
// Colors are authored in display space. Lift them a little so ACES keeps them punchy.
vec3 toScene(vec3 c) {
  vec3 l = pow(max(c, 0.0), vec3(2.2));
  return l * (1.0 + 0.55 * l);
}
`;

export const FINISH = /* glsl */`
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;
