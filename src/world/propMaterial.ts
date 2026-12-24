import { DoubleSide, MeshStandardMaterial, type IUniform, type Vector2 } from 'three';
import { createPropTexture } from './propTexture';

interface PropUniforms extends Record<string, IUniform> {
  uTime: IUniform<number>;
  uFold: IUniform<number>;
  uGust: IUniform<Vector2>;
}

const VERTEX_COMMON = `#include <common>
uniform float uTime;
uniform float uFold;
uniform vec2 uGust;
attribute vec4 aFlex;`;

const VERTEX_SWAY = `#include <begin_vertex>
{
  float phase = position.x * 0.35 + position.z * 0.23;
  float gust = 0.55 + 0.45 * sin(uTime * 1.7 + phase);
  gust += 0.16 * length(uGust) * sin(uTime * 8.0 + position.x * 2.6 + position.y * 3.1);
  transformed += aFlex.xyz * uFold;
  transformed.xz += uGust * gust * aFlex.w;
}`;

export function createPropMaterial(uniforms: PropUniforms): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ map: createPropTexture(), vertexColors: true, side: DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', VERTEX_COMMON)
      .replace('#include <begin_vertex>', VERTEX_SWAY);
  };
  return material;
}
