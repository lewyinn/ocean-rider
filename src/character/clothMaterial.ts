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

type Print = 'planar' | 'wrapped';

interface Cut {
  print: Print;
  hasHem: boolean;
  isLoose: boolean;
}

export const TOP: Cut = { print: 'planar', hasHem: true, isLoose: true };
export const SHORTS: Cut = { print: 'wrapped', hasHem: false, isLoose: false };
export const SKIRT: Cut = { print: 'wrapped', hasHem: true, isLoose: false };

export const breeze: IUniform<Vector2> = { value: new Vector2() };

const VERTEX_COMMON = `#include <common>
#ifdef HAS_HEM
attribute float _hem;
varying float vHem;
#endif
#ifdef WRAPPED_PRINT
varying vec2 vPrintUv;
#endif
varying vec3 vRest;
varying vec3 vRestNormal;
varying mat3 vRestToView;
uniform vec2 uBreeze;`;

const VERTEX_REST = `#include <begin_vertex>
vRest = position;
vRestNormal = normal;
vRestToView = normalMatrix * mat3(skinMatrix);
#ifdef HAS_HEM
vHem = _hem;
#endif
#ifdef WRAPPED_PRINT
vPrintUv = uv;
#endif
#ifdef IS_LOOSE
{
  float loose = smoothstep(1.34, 0.96, position.y) * smoothstep(0.07, -0.05, position.z);
  float flap = sin(uBreeze.x * 17.0 + position.y * 26.0 + position.x * 9.0);
  flap += 0.6 * sin(uBreeze.x * 27.0 - position.x * 31.0 + position.y * 12.0);
  transformed += normal * loose * uBreeze.y * (0.012 + 0.008 * flap);
}
#endif`;

const FRAGMENT_COMMON = `#include <common>
#ifdef HAS_HEM
varying float vHem;
#endif
#ifdef WRAPPED_PRINT
varying vec2 vPrintUv;
#endif
varying vec3 vRest;
varying vec3 vRestNormal;
varying mat3 vRestToView;
uniform sampler2D uPrint;
${NOISE_GLSL}

float foldHeight(vec3 p) {
  vec3 q = vec3(p.x * 7.0, p.y * 4.0 + abs(p.x) * 6.0, p.z * 7.0);
  float drape = solidNoise(q + solidNoise(q * 0.6) * 1.6);
  float wrinkle = solidNoise(q * 2.7 + 7.0);
  return drape * drape * 0.055 + wrinkle * 0.009;
}

vec3 foldedNormal(vec3 surfaceNormal, float facing) {
  float reach = 0.006;
  float height = foldHeight(vRest);
  vec3 slope = vec3(
    foldHeight(vRest + vec3(reach, 0.0, 0.0)),
    foldHeight(vRest + vec3(0.0, reach, 0.0)),
    foldHeight(vRest + vec3(0.0, 0.0, reach))
  );
  slope = (slope - height) / reach;
  vec3 restNormal = normalize(vRestNormal);
  slope -= restNormal * dot(slope, restNormal);
  return normalize(surfaceNormal - vRestToView * slope * facing);
}

vec2 printPlace() {
#ifdef WRAPPED_PRINT
  return vPrintUv;
#else
  float side = clamp(vRest.x / ${PRINT_AREA.width.toFixed(3)}, -0.48, 0.48);
  float down = (${PRINT_AREA.top.toFixed(3)} - vRest.y) / ${PRINT_AREA.height.toFixed(3)};
  return vec2(vRest.z < 0.02 ? 0.25 - 0.5 * side : 0.75 + 0.5 * side, down);
#endif
}

vec3 garmentColor() {
  vec3 color = texture2D(uPrint, printPlace()).rgb;
  float weave = 0.94 + 0.06 * sin(vRest.y * 2600.0) * sin((vRest.x + vRest.z) * 2600.0);
  float distanceFade = smoothstep(2.4, 0.8, length(vViewPosition));
  color *= mix(1.0, weave, distanceFade);
#ifdef HAS_HEM
  float seam = smoothstep(0.0022, 0.0006, abs(vHem - 0.017));
  color *= 1.0 - 0.3 * seam;
#endif
  return color * (gl_FrontFacing ? 1.0 : 0.45);
}`;

const FRAGMENT_COLOR = `
#ifdef HAS_HEM
if (vHem < 0.0) discard;
#endif
diffuseColor.rgb *= garmentColor();`;

const FRAGMENT_NORMAL = `#include <normal_fragment_maps>
normal = foldedNormal(normal, faceDirection);`;

const THIN_CLOTH_LIGHT = `${RIM_LIGHT}
#if NUM_DIR_LIGHTS > 0
{
  float through = max(0.0, dot(-normal, directionalLights[0].direction));
  reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb * through * 0.045;
}
#endif`;

export class GarmentMaterial extends MeshStandardMaterial {
  readonly print: IUniform<Texture | null> = { value: null };

  constructor(private readonly cut: Cut) {
    super({ roughness: 0.84, side: DoubleSide });
    const { hasHem, isLoose, print } = cut;
    this.defines = { ...this.defines };
    if (hasHem) this.defines.HAS_HEM = '';
    if (isLoose) this.defines.IS_LOOSE = '';
    if (print === 'wrapped') this.defines.WRAPPED_PRINT = '';
  }

  another(): GarmentMaterial {
    return new GarmentMaterial(this.cut);
  }

  override onBeforeCompile = (shader: WebGLProgramParametersWithUniforms): void => {
    shader.uniforms.uPrint = this.print;
    shader.uniforms.uBreeze = breeze;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', VERTEX_COMMON)
      .replace('#include <begin_vertex>', VERTEX_REST);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', FRAGMENT_COMMON)
      .replace('#include <map_fragment>', FRAGMENT_COLOR)
      .replace('#include <normal_fragment_maps>', FRAGMENT_NORMAL)
      .replace('#include <lights_fragment_end>', THIN_CLOTH_LIGHT);
  };
}
