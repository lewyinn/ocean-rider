import {
  BackSide,
  DirectionalLight,
  EquirectangularReflectionMapping,
  FogExp2,
  Mesh,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Texture,
  Vector2,
  Vector3,
  type IUniform,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import type { AssetLoader } from '../core/AssetLoader';
import { clamp01, lerp } from '../core/math';
import type { OceanRenderer } from '../ocean/OceanRenderer';
import type { WaveField } from '../waves/WaveField';
import { averageSkyLight, HORIZON_DIRECTIONS, horizonColors } from './skyAnalysis';
import { GLOW, SKY_GLSL } from './skyGlsl';
import { mixPresets, WEATHER, type SkyId, type WeatherId, type WeatherPreset } from './weatherPresets';

export { WEATHER, type WeatherId } from './weatherPresets';

interface SkyMeta {
  sunDirection: [number, number, number];
  rows: number;
}

interface SkyLighting {
  target: WebGLRenderTarget;
  light: Vector3;
  horizon: Float32Array;
}

const SUN_DISTANCE = 80;
const FOG_SCALE = 1.15;
const HIDDEN_SUN = 0.8;
const CLEAR_SUN = 3;

const DOME_VERTEX = `
varying vec3 vDir;

void main() {
  vDir = position;
  vec4 projected = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position * 1000.0, 1.0);
  gl_Position = projected.xyww;
}`;

const DOME_FRAGMENT = `
#include <common>
varying vec3 vDir;
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec2 uCloudWind;
${SKY_GLSL}

vec3 drift(vec3 direction, float phase) {
  float height = direction.y + 0.14;
  vec2 plane = direction.xz / height + uCloudWind * (phase - 0.5) * 0.16;
  return normalize(vec3(plane.x * height, direction.y, plane.y * height));
}

vec3 movingSky(vec3 direction, float sunAlignment) {
  float amount = smoothstep(0.0, 0.18, direction.y) * (1.0 - pow(sunAlignment, 60.0));
  float phaseA = fract(uTime / 46.0);
  float phaseB = fract(uTime / 46.0 + 0.5);
  float weightA = 1.0 - abs(2.0 * phaseA - 1.0);
  vec3 cloudsA = skyColor(drift(direction, phaseA), 0.0);
  vec3 cloudsB = skyColor(drift(direction, phaseB), 0.0);
  return mix(skyColor(direction, 0.0), mix(cloudsB, cloudsA, weightA), amount);
}

void main() {
  vec3 direction = normalize(vDir);
  float sunAlignment = max(dot(direction, uSunDir), 0.0);
  vec3 color = direction.y > 0.0
    ? movingSky(direction, sunAlignment)
    : skyColor(vec3(direction.x, 0.004, direction.z), 2.0);
  float disc = smoothstep(0.99992, 0.99997, sunAlignment) * 18.0;
  float halo = pow(sunAlignment, 900.0) * 0.9 + pow(sunAlignment, 60.0) * 0.06 + pow(sunAlignment, 9.0) * 0.02;
  gl_FragColor = vec4(color + uSunCol * (disc + halo), 1.0);
}`;

const sunVisibility = (preset: WeatherPreset) => clamp01((preset.sun[0] - HIDDEN_SUN) / (CLEAR_SUN - HIDDEN_SUN));

export class WeatherSystem {
  readonly sun = new DirectionalLight(0xffffff, 1);
  readonly sunDirection = new Vector3(0, 1, 0);
  readonly fog = new FogExp2(0x9fb4c8, 0.0002);
  readonly skyLight = new Vector3(0.4, 0.45, 0.5);
  readonly skyUniforms: Record<string, IUniform> = {
    uSky: { value: null },
    uSkyPrev: { value: null },
    uSkyMix: { value: 1 },
    uSkyRows: { value: 0.5166 },
    uSkyGain: { value: 1 },
    uSkyTint: { value: new Vector3(1, 1, 1) },
    uGlow: { value: new Vector3(1, 1, 1) },
    uGlowDir: { value: this.sunDirection },
  };
  current: WeatherId = 'perfect';
  look: WeatherPreset = WEATHER.perfect;
  wind = WEATHER.perfect.wind;
  rain = 0;

  private readonly dome: Mesh<SphereGeometry, ShaderMaterial>;
  private readonly pmrem: PMREMGenerator;
  private readonly lighting = new Map<SkyId, SkyLighting>();
  private skyMeta?: Record<SkyId, SkyMeta>;
  private from!: WeatherPreset;
  private to?: WeatherPreset;
  private readonly fromSun = new Vector3();
  private readonly toSun = new Vector3();
  private readonly fromLight = new Vector3();
  private readonly toLight = new Vector3();
  private readonly fromHorizon = new Float32Array(HORIZON_DIRECTIONS * 3);
  private readonly toHorizon = new Float32Array(HORIZON_DIRECTIONS * 3);
  private readonly horizon = new Float32Array(HORIZON_DIRECTIONS * 3);
  private progress = 1;
  private duration = 5;
  private environmentSwapped = true;
  private request = 0;

  constructor(
    renderer: WebGLRenderer,
    private readonly scene: Scene,
    private readonly assets: AssetLoader,
  ) {
    this.pmrem = new PMREMGenerator(renderer);
    this.dome = this.createDome();
    this.configureSun();
    scene.add(this.dome, this.sun, this.sun.target);
    scene.fog = this.fog;
  }

  get preset(): WeatherPreset {
    return WEATHER[this.current];
  }

  setShadow(size: number, extent: number): void {
    const shadow = this.sun.shadow;
    const camera = shadow.camera;
    this.sun.castShadow = size > 0;
    if (size > 0 && shadow.mapSize.x !== size) {
      shadow.mapSize.set(size, size);
      shadow.map?.dispose();
      shadow.map = null;
    }
    camera.left = -extent;
    camera.bottom = -extent;
    camera.right = extent;
    camera.top = extent;
    camera.updateProjectionMatrix();
  }

  async set(id: WeatherId, waves: WaveField, seconds = 5): Promise<void> {
    const request = ++this.request;
    const preset = WEATHER[id];
    const { sky, lighting, meta } = await this.prepare(preset.sky);
    if (request !== this.request) {
      return;
    }
    const isFirst = !this.to;
    this.beginTransition(preset, lighting, meta);
    this.current = id;

    const uniforms = this.skyUniforms;
    uniforms.uSkyPrev.value = isFirst ? sky : uniforms.uSky.value;
    uniforms.uSky.value = sky;
    uniforms.uSkyRows.value = meta.rows;

    this.progress = isFirst || seconds <= 0 ? 1 : 0;
    this.duration = Math.max(seconds, 0.01);
    this.environmentSwapped = false;
    waves.sea = {
      waveHeight: preset.waveHeight,
      chop: this.progress === 1 ? preset.chop : waves.sea.chop,
      peel: preset.peel,
      period: preset.period,
    };
  }

  update(dt: number, time: number, focus: Vector3, view: Vector3, waves: WaveField, ocean: OceanRenderer): void {
    if (!this.to) {
      return;
    }
    this.progress = Math.min(1, this.progress + dt / this.duration);
    const blend = this.progress * this.progress * (3 - 2 * this.progress);
    const preset = mixPresets(this.from, this.to, blend);

    this.updateSky(preset, blend, time);
    this.updateFog(preset, blend, view);
    this.updateLights(preset, blend, focus);
    this.updateOcean(preset, ocean);

    waves.sea.chop = preset.chop;
    this.wind = preset.wind;
    this.rain = preset.rain;
    this.look = preset;
  }

  dispose(): void {
    this.dome.geometry.dispose();
    this.dome.material.dispose();
    this.pmrem.dispose();
    this.lighting.forEach((entry) => entry.target.dispose());
    (this.skyUniforms.uSky.value as Texture | null)?.dispose();
  }

  private createDome(): Mesh<SphereGeometry, ShaderMaterial> {
    const material = new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        ...this.skyUniforms,
        uTime: { value: 0 },
        uSunDir: { value: this.sunDirection },
        uSunCol: { value: new Vector3() },
        uCloudWind: { value: new Vector2(0.4, 1) },
      },
      vertexShader: DOME_VERTEX,
      fragmentShader: DOME_FRAGMENT,
    });
    const dome = new Mesh(new SphereGeometry(1, 64, 32), material);
    dome.frustumCulled = false;
    dome.renderOrder = 2;
    return dome;
  }

  private configureSun(): void {
    const shadow = this.sun.shadow;
    shadow.camera.near = 1;
    shadow.camera.far = 160;
    shadow.bias = -0.0004;
    shadow.normalBias = 0.02;
    shadow.radius = 2.2;
    this.setShadow(2048, 11);
  }

  private async prepare(id: SkyId): Promise<{ sky: Texture; lighting: SkyLighting; meta: SkyMeta }> {
    this.skyMeta ??= await this.assets.json<Record<SkyId, SkyMeta>>('sky/sky.json');
    const [sky, environment] = await Promise.all([this.assets.sky(id), this.assets.env(id)]);
    let lighting = this.lighting.get(id);
    if (!lighting) {
      environment.mapping = EquirectangularReflectionMapping;
      lighting = {
        target: this.pmrem.fromEquirectangular(environment),
        light: averageSkyLight(environment),
        horizon: horizonColors(environment),
      };
      this.lighting.set(id, lighting);
      environment.dispose();
    }
    return { sky, lighting, meta: this.skyMeta[id] };
  }

  private beginTransition(preset: WeatherPreset, lighting: SkyLighting, meta: SkyMeta): void {
    if (this.to) {
      this.from = mixPresets(this.from, this.to, this.progress);
      this.fromSun.copy(this.sunDirection);
      this.fromLight.copy(this.skyLight);
      this.fromHorizon.set(this.horizon);
    } else {
      this.from = preset;
      this.fromSun.fromArray(meta.sunDirection);
      this.fromLight.copy(lighting.light);
      this.fromHorizon.set(lighting.horizon);
    }
    this.to = preset;
    this.toSun.fromArray(meta.sunDirection);
    this.toLight.copy(lighting.light);
    this.toHorizon.set(lighting.horizon);
  }

  private updateSky(preset: WeatherPreset, blend: number, time: number): void {
    const uniforms = this.skyUniforms;
    const dome = this.dome.material.uniforms;
    uniforms.uSkyMix.value = blend;
    uniforms.uSkyGain.value = preset.skyGain;
    (uniforms.uSkyTint.value as Vector3).fromArray(preset.skyTint);
    (uniforms.uGlow.value as Vector3).fromArray(preset.glow);
    this.sunDirection.lerpVectors(this.fromSun, this.toSun, blend).normalize();
    this.skyLight.lerpVectors(this.fromLight, this.toLight, blend);
    dome.uTime.value = time;
    (dome.uSunCol.value as Vector3).fromArray(preset.sun).multiplyScalar(sunVisibility(preset));
  }

  private updateFog(preset: WeatherPreset, blend: number, view: Vector3): void {
    for (let i = 0; i < this.horizon.length; i++) {
      this.horizon[i] = lerp(this.fromHorizon[i], this.toHorizon[i], blend);
    }
    const turn = (Math.atan2(view.z, view.x) / (2 * Math.PI) + 1.5) % 1;
    const position = turn * HORIZON_DIRECTIONS;
    const first = Math.floor(position) % HORIZON_DIRECTIONS;
    const second = (first + 1) % HORIZON_DIRECTIONS;
    const fraction = position - Math.floor(position);
    const viewLength = Math.max(0.01, Math.hypot(view.x, view.z));
    const towardsSun = Math.max(0, (view.x * this.sunDirection.x + view.z * this.sunDirection.z) / viewLength);
    const glowAmount = lerp(GLOW.around, 1, towardsSun * towardsSun);
    const channel = (index: number) =>
      lerp(this.horizon[first * 3 + index], this.horizon[second * 3 + index], fraction) *
      preset.skyGain *
      preset.skyTint[index] *
      lerp(1, preset.glow[index], glowAmount);
    this.fog.color.setRGB(channel(0), channel(1), channel(2));
    this.fog.density = preset.fog * FOG_SCALE;
  }

  private updateLights(preset: WeatherPreset, blend: number, focus: Vector3): void {
    if (!this.environmentSwapped && blend >= 0.5) {
      this.scene.environment = this.lighting.get(this.preset.sky)!.target.texture;
      this.environmentSwapped = true;
    }
    this.scene.environmentIntensity = preset.environmentIntensity;
    this.sun.color.setRGB(preset.sun[0], preset.sun[1], preset.sun[2]);
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(this.sunDirection, SUN_DISTANCE);
  }

  private updateOcean(preset: WeatherPreset, ocean: OceanRenderer): void {
    const uniforms = ocean.uniforms;
    (uniforms.uSunDir.value as Vector3).copy(this.sunDirection);
    (uniforms.uSunColor.value as Vector3).fromArray(preset.sun);
    (uniforms.uSkyLight.value as Vector3)
      .copy(this.skyLight)
      .multiplyScalar(preset.skyGain)
      .multiply(this.skyUniforms.uSkyTint.value as Vector3);
    (uniforms.uScatter.value as Vector3).fromArray(preset.scatter);
    (uniforms.uAbsorb.value as Vector3).fromArray(preset.absorb);
    uniforms.uRipple.value = preset.ripple;
    uniforms.uWhitecaps.value = preset.whitecaps;
    uniforms.uFogDensity.value = preset.fog;
    uniforms.uWaveGlow.value = preset.waveGlow;
  }
}
