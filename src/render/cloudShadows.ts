/**
 * Cloud shadows WITHOUT re-rendering the shadow map.
 *
 * The sun's shadow map is computed once (static, see ShadowController) for
 * FPS, so moving clouds can't use it. Instead every cloud puff is projected
 * along the sun onto the ground (a few dozen puffs), and they are drawn into
 * one tiny picture of the map (`drawCloudCover`, some 15 times a second).
 * Patched materials darken ONLY their direct sunlight by that picture: a
 * single texture read per pixel, however many clouds there are. (They used to
 * go through every puff at every pixel, the dearest part of the whole frame.)
 *
 * Usage: `patchCloudShadows(material)` once per material (idempotent).
 */

import * as THREE from 'three';

export const MAX_CLOUD_PUFFS = 64;
/** The square of the world the picture covers (the map and a margin), and its size in pixels. */
const AREA = 160;
const PIXELS = 160;

/** The puffs on the ground: xy = centre (world x, z), z = radius. */
export const CLOUD_PUFFS = {
  uPuffs: { value: Array.from({ length: MAX_CLOUD_PUFFS }, () => new THREE.Vector4()) },
  uCount: { value: 0 },
};

const cover = new THREE.WebGLRenderTarget(PIXELS, PIXELS, { depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter });

/** Shared uniforms (one set for every patched material). In a canvas without clouds the picture reads as empty. */
const UNIFORMS = {
  uCloudCover: { value: cover.texture },
  /** 0 = no shadow, 1 = full direct-light blockout. */
  uCloudStrength: { value: 0.45 },
};
export function setCloudStrength(k: number): void {
  UNIFORMS.uCloudStrength.value = k;
}

const painter = new THREE.Mesh(
  new THREE.PlaneGeometry(2, 2),
  new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: CLOUD_PUFFS,
    vertexShader: `varying vec2 vAt; void main() { vAt = position.xy * ${(AREA / 2).toFixed(1)}; gl_Position = vec4(position.xy, 0., 1.); }`,
    fragmentShader: `
      varying vec2 vAt; uniform vec4 uPuffs[${MAX_CLOUD_PUFFS}]; uniform int uCount;
      void main() {
        // A soft UNION of the puffs: their gentle falloffs summed, then saturated.
        float f = 0.;
        for (int i = 0; i < ${MAX_CLOUD_PUFFS}; i++) {
          if (i >= uCount) break;
          f += 1. - smoothstep(uPuffs[i].z * .2, uPuffs[i].z * 1.25, length(vAt - uPuffs[i].xy));
        }
        gl_FragColor = vec4(1. - exp(-f * 1.3), 0., 0., 1.);
      }`,
  }),
);
painter.frustumCulled = false;
const stage = new THREE.Scene();
stage.add(painter);
const eye = new THREE.Camera();

/** Draws the puffs' shadows into the picture. */
export function drawCloudCover(gl: THREE.WebGLRenderer): void {
  const was = gl.getRenderTarget();
  gl.setRenderTarget(cover);
  gl.render(stage, eye);
  gl.setRenderTarget(was);
}

const PATCHED = new WeakSet<THREE.Material>();

export function patchCloudShadows<T extends THREE.Material>(mat: T): T {
  if (PATCHED.has(mat)) return mat;
  PATCHED.add(mat);
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    Object.assign(shader.uniforms, UNIFORMS);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCloudAt;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          vec4 cw = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            cw = instanceMatrix * cw;
          #endif
          vCloudAt = (modelMatrix * cw).xz / ${AREA.toFixed(1)} + 0.5;
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCloudAt; uniform sampler2D uCloudCover; uniform float uCloudStrength;')
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          float cs = 1.0 - uCloudStrength * texture2D(uCloudCover, vCloudAt).r;
          reflectedLight.directDiffuse *= cs;
          reflectedLight.directSpecular *= cs;
        }`,
      );
  };
  // Different program from unpatched materials with the same params.
  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|cloudShadow';
  mat.needsUpdate = true;
  return mat;
}

/** Ref callback for JSX materials: `<meshStandardMaterial ref={patchRef} />`. */
export function patchRef(m: THREE.Material | null): void {
  if (m) patchCloudShadows(m);
}
