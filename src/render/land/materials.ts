/**
 * The land's materials. All of them are plain (Lambert): on matte ground it
 * looks the same as the physical material and costs far less per pixel.
 * The building grid is painted by them too, round the cursor (`GRID`).
 */
import * as THREE from 'three';
import { patchCloudShadows } from '../cloudShadows';

/** The building grid: x, z = the cursor (world), z = strength (0 = none). */
export const GRID = { value: new THREE.Vector3(0, 0, 0) };
export const TIME = { value: 0 };

const GRID_HEAD = /* glsl */ `
uniform vec3 uGrid;
vec3 withGrid(vec3 c, vec2 at) {
  if (uGrid.z <= 0.) return c;
  float far = length(at - uGrid.xy);
  if (far > 15.) return c;
  vec2 e = abs(fract(at) - .5), w = fwidth(at);
  float g = max(1. - smoothstep(w.x * .5, w.x * 1.5, .5 - e.x), 1. - smoothstep(w.y * .5, w.y * 1.5, .5 - e.y));
  return mix(c, vec3(1., .97, .88), g * uGrid.z * (1. - smoothstep(6., 15., far)));
}`;

function groundMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.uniforms.uGrid = GRID;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position.xz + .5;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vAt;${GRID_HEAD}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = withGrid(diffuseColor.rgb, vAt);');
  };
  m.customProgramCacheKey = () => 'land-ground';
  return patchCloudShadows(m);
}

/** A small tile of smooth noise: one texture read instead of computing it at every pixel. */
function noiseTile(): THREE.DataTexture {
  const n = 64, data = new Uint8Array(n * n);
  let s = 7;
  for (let i = 0; i < data.length; i++) {
    s = (s * 1103515245 + 12345) % 2147483648;
    data[i] = (s / 2147483648) * 255;
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RedFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** The water's depth map (depth, share of water): one point per ground vertex. */
export const DEPTH: { value: THREE.DataTexture | null } = { value: null };

function waterMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ transparent: true });
  const noise = { value: noiseTile() };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uGrid: GRID, uDepth: DEPTH, uNoise: noise, uTime: TIME });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float tone; varying float vTone; varying vec2 vP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTone = tone; vP = position.xz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
      uniform sampler2D uDepth, uNoise; uniform float uTime; varying float vTone; varying vec2 vP;${GRID_HEAD}
      float nn(vec2 p) { return texture2D(uNoise, p / 64.).r; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 size = vec2(textureSize(uDepth, 0));
      float d = texture2D(uDepth, ((vP / (size.x - 1.) * 2. + .5) * (size - 1.) + .5) / size).r - .2;
      vec3 c = mix(vec3(.37, .75, .63), vec3(.19, .57, .54), smoothstep(.02, .32, d));
      c = mix(c, vec3(.10, .39, .46), smoothstep(.35, .8, d)) * (.9 + vTone * .2);
      float slow = uTime * .12;
      float wob = nn(vP * 1.6 + slow) * .06 + nn(vP * 5. - slow) * .03;
      float foam = 1. - smoothstep(.045, .075, d + wob - .01);
      foam += .55 * (1. - smoothstep(.006, .02, abs(d + wob * 1.2 - .2))) * step(.42, nn(vP * .9 + 7.));
      float glint = step(.95, nn(vec2(vP.x * 1.1 + vP.y * .6 + slow, vP.y * 4.2 - vP.x * 2.2))) * smoothstep(.3, .6, d) * .5;
      foam = clamp(foam, 0., 1.);
      diffuseColor.rgb = withGrid(mix(c, vec3(1., .98, .92), max(foam * .9, glint)), vP + .5);
      diffuseColor.a = clamp(mix(.5, .93, smoothstep(.0, .4, d)) + foam * .5, 0., 1.);`);
  };
  m.customProgramCacheKey = () => 'land-water';
  return patchCloudShadows(m);
}

export const GROUND = groundMaterial();
export const WATER = waterMaterial();
/** Plants: each has its own colour, but not on its wood (painted with a minus sign). */
function plantMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <color_vertex>', 'vColor = color.r < 0. ? -color : color * instanceColor;');
  };
  m.customProgramCacheKey = () => 'land-plant';
  return patchCloudShadows(m);
}
export const PLANT = plantMaterial();
/** The cut side. */
export const PLAIN = patchCloudShadows(new THREE.MeshLambertMaterial({ vertexColors: true }));
