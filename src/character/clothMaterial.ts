import {
  DoubleSide,
  MeshStandardMaterial,
  Vector2,
  type IUniform,
  type Texture,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { NOISE_GLSL } from '../rendering/noiseGlsl';
import { RIM_LIGHT } from './rimLight';
import { PRINT_AREA } from './shirtPrint';

export const breeze: IUniform<Vector2> = { value: new Vector2() };

const VERTEX_COMMON = `#include <common>
varying vec3 vRest;`;

const VERTEX_REST = `#include <begin_vertex>
vRest = position;`;

const SHIRT_VERTEX_COMMON = `#include <common>
attribute float aHem;
varying float vHem;
varying vec3 vRest;
uniform vec2 uBreeze;`;

const SHIRT_VERTEX = `#include <begin_vertex>
vRest = position;
vHem = aHem;
{
  float loose = smoothstep(1.34, 0.96, position.y) * smoothstep(0.07, -0.05, position.z);
  float flap = sin(uBreeze.x * 17.0 + position.y * 26.0 + position.x * 9.0);
  flap += 0.6 * sin(uBreeze.x * 27.0 - position.x * 31.0 + position.y * 12.0);
  transformed += normal * loose * uBreeze.y * (0.012 + 0.008 * flap);
}`;

const FOLDS = `
varying vec3 vRest;
${NOISE_GLSL}

float foldHeight(vec3 p) {
  vec3 q = vec3(p.x * 9.0, p.y * 6.0 + abs(p.x) * 7.0, p.z * 9.0);
  float bent = solidNoise(q * 0.7) * 2.2;
  float large = 1.0 - abs(2.0 * solidNoise(q + bent) - 1.0);
  float small = 1.0 - abs(2.0 * solidNoise(q * 2.6 + 7.0) - 1.0);
  return large * large * 0.017 + small * 0.005;
}

vec3 creased(vec3 surface, vec3 smoothNormal, float facing) {
  float height = foldHeight(vRest);
  float alongX = foldHeight(vRest + dFdx(vRest)) - height;
  float alongY = foldHeight(vRest + dFdy(vRest)) - height;
  vec3 stepX = dFdx(surface);
  vec3 stepY = dFdy(surface);
  vec3 acrossX = cross(stepY, smoothNormal);
  vec3 acrossY = cross(smoothNormal, stepX);
  float area = dot(stepX, acrossX) * facing;
  vec3 slope = sign(area) * (alongX * acrossX + alongY * acrossY);
  return normalize(abs(area) * smoothNormal - slope);
}`;

const CREASED_NORMAL = `#include <normal_fragment_maps>
normal = creased(-vViewPosition, normal, faceDirection);`;

const SHIRT_FRAGMENT_COMMON = `#include <common>
varying float vHem;
uniform sampler2D uPrint;
${FOLDS}

vec3 shirtColor() {
  float side = clamp(vRest.x / ${PRINT_AREA.width.toFixed(3)}, -0.48, 0.48);
  float down = (${PRINT_AREA.top.toFixed(3)} - vRest.y) / ${PRINT_AREA.height.toFixed(3)};
  float across = vRest.z < 0.02 ? 0.25 - 0.5 * side : 0.75 + 0.5 * side;
  vec3 color = texture2D(uPrint, vec2(across, down)).rgb;
  float seam = smoothstep(0.0022, 0.0006, abs(vHem - 0.017));
  float underside = gl_FrontFacing ? 1.0 : 0.45;
  return color * (1.0 - 0.3 * seam) * underside;
}`;

const THIN_CLOTH_LIGHT = `${RIM_LIGHT}
#if NUM_DIR_LIGHTS > 0
{
  float through = max(0.0, dot(-normal, directionalLights[0].direction));
  reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb * through * 0.045;
}
#endif`;

function crease(shader: WebGLProgramParametersWithUniforms): void {
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <normal_fragment_maps>', CREASED_NORMAL)
    .replace('#include <lights_fragment_end>', THIN_CLOTH_LIGHT);
}

export class ShirtMaterial extends MeshStandardMaterial {
  readonly print: IUniform<Texture | null> = { value: null };

  constructor() {
    super({ roughness: 0.82, side: DoubleSide });
  }

  override onBeforeCompile = (shader: WebGLProgramParametersWithUniforms): void => {
    shader.uniforms.uPrint = this.print;
    shader.uniforms.uBreeze = breeze;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', SHIRT_VERTEX_COMMON)
      .replace('#include <begin_vertex>', SHIRT_VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', SHIRT_FRAGMENT_COMMON)
      .replace('#include <map_fragment>', 'if (vHem < 0.0) discard;\ndiffuseColor.rgb = shirtColor();');
    crease(shader);
  };
}

export function createShortsMaterial(source: MeshStandardMaterial): MeshStandardMaterial {
  const shorts = source.clone();
  shorts.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', VERTEX_COMMON)
      .replace('#include <begin_vertex>', VERTEX_REST);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>${FOLDS}`);
    crease(shader);
  };
  return shorts;
}
