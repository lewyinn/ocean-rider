import { MeshStandardMaterial } from 'three';
import { NOISE_GLSL } from '../rendering/noiseGlsl';

const VERTEX_WORLD = `#include <begin_vertex>
{
  vec4 rockPoint = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    rockPoint = instanceMatrix * rockPoint;
  #endif
  vRock = (modelMatrix * rockPoint).xyz;
}`;

const FRAGMENT_COMMON = `#include <common>
varying vec3 vRock;
${NOISE_GLSL}

float rockRelief(vec3 p) {
  float cracks = smoothstep(0.0, 0.16, abs(2.0 * solidNoise(p * vec3(0.9, 1.6, 0.9)) - 1.0));
  float pits = solidNoise(p * 7.3) * 0.6 + solidNoise(p * 17.0) * 0.4;
  return 0.22 * solidNoise(p * 0.6) + 0.3 * cracks + 0.48 * pits;
}`;

const FRAGMENT_SURFACE = `{
  float relief = rockRelief(vRock * ROCK_GRAIN);
  vec3 alongX = dFdx(vViewPosition);
  vec3 alongY = dFdy(vViewPosition);
  vec3 acrossX = cross(alongY, normal);
  vec3 acrossY = cross(normal, alongX);
  float area = dot(alongX, acrossX);
  vec3 slope = sign(area) * (dFdx(relief) * acrossX + dFdy(relief) * acrossY);
  vec3 bumped = normalize(abs(area) * normal + slope * (0.16 / ROCK_GRAIN));
  normal = normalize(mix(normal, bumped, 0.8));

  float up = inverseTransformDirection(normal, viewMatrix).y;
  vec3 stone = mix(vec3(0.035, 0.033, 0.032), vec3(0.24, 0.215, 0.185), relief * relief);
  float wet = smoothstep(ROCK_TIDE, 0.0, vRock.y);
  float moss = smoothstep(0.42, 0.78, up + 0.35 * (relief - 0.5)) * smoothstep(16.0, 26.0, vRock.y);
  stone = mix(stone, vec3(0.085, 0.12, 0.035) * (0.6 + relief), moss);
  diffuseColor.rgb = stone * mix(1.0, 0.42, wet);
}`;

export function createRockMaterial(grain: number, tide: number): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ roughness: 0.88 });
  material.defines = { ...material.defines, ROCK_GRAIN: grain.toFixed(3), ROCK_TIDE: tide.toFixed(3) };
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRock;')
      .replace('#include <begin_vertex>', VERTEX_WORLD);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', FRAGMENT_COMMON)
      .replace('#include <normal_fragment_maps>', FRAGMENT_SURFACE);
  };
  return material;
}
