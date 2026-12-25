import { DoubleSide, MeshStandardMaterial, type IUniform } from 'three';
import { createSurfaceTexture } from './surfaces';

interface TownLight extends Record<string, IUniform> {
  uLamps: IUniform<number>;
  uRain: IUniform<number>;
}

const VERTEX_COMMON = `#include <common>
attribute vec3 aFinish;
varying vec3 vFinish;
varying vec2 vSurfaceUv;
varying vec3 vTint;
#ifdef USE_INSTANCING
attribute vec3 aWall;
attribute vec3 aAccent;
#endif`;

const VERTEX_FINISH = `#include <begin_vertex>
vFinish = aFinish;
vSurfaceUv = uv;
vTint = vec3(1.0);
#ifdef USE_INSTANCING
if (aFinish.y > 0.5) vTint = aWall;
if (aFinish.y > 1.5) vTint = aAccent;
#endif`;

const FRAGMENT_COMMON = `#include <common>
uniform highp sampler2DArray uSurfaces;
uniform float uLamps;
uniform float uRain;
varying vec3 vFinish;
varying vec2 vSurfaceUv;
varying vec3 vTint;
float gRelief;`;

const FRAGMENT_COLOR = `
{
  vec3 texel = texture(uSurfaces, vec3(vSurfaceUv, floor(vFinish.x + 0.5))).rgb;
  gRelief = texel.g;
  diffuseColor.rgb *= vColor.rgb * vTint * texel;
  diffuseColor.rgb *= 1.0 - 0.3 * uRain;
}`;

const FRAGMENT_NORMAL = `#include <normal_fragment_maps>
{
  vec3 alongX = dFdx(vViewPosition);
  vec3 alongY = dFdy(vViewPosition);
  vec3 acrossX = cross(alongY, normal);
  vec3 acrossY = cross(normal, alongX);
  float area = dot(alongX, acrossX);
  float nearness = smoothstep(45.0, 6.0, length(vViewPosition));
  vec3 slope = sign(area) * (dFdx(gRelief) * acrossX + dFdy(gRelief) * acrossY);
  normal = normalize(abs(area) * normal + slope * 0.012 * nearness);
}`;

const FRAGMENT_GLOW = `#include <emissivemap_fragment>
totalEmissiveRadiance += vFinish.z * uLamps * vColor.rgb * vec3(3.4, 1.9, 0.75);`;

export function createTownMaterial(light: TownLight): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.86 });
  const surfaces = { value: createSurfaceTexture() };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, light, { uSurfaces: surfaces });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', VERTEX_COMMON)
      .replace('#include <begin_vertex>', VERTEX_FINISH);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', FRAGMENT_COMMON)
      .replace('#include <color_fragment>', FRAGMENT_COLOR)
      .replace('#include <normal_fragment_maps>', FRAGMENT_NORMAL)
      .replace('#include <emissivemap_fragment>', FRAGMENT_GLOW);
  };
  return material;
}
