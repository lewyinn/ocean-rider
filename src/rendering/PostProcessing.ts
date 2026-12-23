import {
  AdditiveBlending,
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  NoBlending,
  RedFormat,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type PerspectiveCamera,
  type Scene,
  type WebGLRenderer,
} from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

const BLOOM_LEVELS = 5;
const BLOOM_STRENGTH = 0.07;
const BLOOM_SPREAD = 0.85;

const FULL_SCREEN_VERTEX_SHADER = `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const BLOOM_DOWN_SHADER = `
  varying vec2 vUv;
  uniform sampler2D tSource;
  uniform vec2 uTexel;
  uniform float uIsFirst;

  vec3 tap(float x, float y) {
    vec3 color = min(texture2D(tSource, vUv + vec2(x, y) * uTexel).rgb, vec3(40.0));
    if (uIsFirst > 0.5) {
      return color / (1.0 + 0.25 * max(color.r, max(color.g, color.b)));
    }
    return color;
  }

  void main() {
    vec3 innerCorners = tap(-1.0, -1.0) + tap(1.0, -1.0) + tap(-1.0, 1.0) + tap(1.0, 1.0);
    vec3 outerEdges = tap(-2.0, 0.0) + tap(2.0, 0.0) + tap(0.0, -2.0) + tap(0.0, 2.0);
    vec3 outerCorners = tap(-2.0, -2.0) + tap(2.0, -2.0) + tap(-2.0, 2.0) + tap(2.0, 2.0);
    vec3 color = tap(0.0, 0.0) * 0.125 + innerCorners * 0.125;
    color += outerEdges * 0.0625 + outerCorners * 0.03125;
    if (uIsFirst > 0.5) {
      float brightness = max(color.r, max(color.g, color.b));
      color *= smoothstep(0.9, 2.4, brightness);
    }
    gl_FragColor = vec4(color, 1.0);
  }
`;

const BLOOM_UP_SHADER = `
  varying vec2 vUv;
  uniform sampler2D tSource;
  uniform vec2 uTexel;
  uniform float uSpread;

  vec3 tap(float x, float y) {
    return texture2D(tSource, vUv + vec2(x, y) * uTexel).rgb;
  }

  void main() {
    vec3 color = tap(0.0, 0.0) * 4.0;
    color += (tap(1.0, 0.0) + tap(-1.0, 0.0) + tap(0.0, 1.0) + tap(0.0, -1.0)) * 2.0;
    color += tap(1.0, 1.0) + tap(-1.0, -1.0) + tap(1.0, -1.0) + tap(-1.0, 1.0);
    gl_FragColor = vec4(color / 16.0 * uSpread, 1.0);
  }
`;

const AMBIENT_OCCLUSION_SHADER = `
  varying vec2 vUv;
  uniform sampler2D tDepth;
  uniform vec2 uTexel;
  uniform mat4 uProjection;
  uniform mat4 uProjectionInverse;

  const float RADIUS = 0.42;

  vec3 viewPositionAt(vec2 uv) {
    vec3 screen = vec3(uv, texture2D(tDepth, uv).x);
    vec4 position = uProjectionInverse * vec4(screen * 2.0 - 1.0, 1.0);
    return position.xyz / position.w;
  }

  vec3 normalAt(vec3 center) {
    vec3 right = viewPositionAt(vUv + vec2(uTexel.x, 0.0)) - center;
    vec3 left = center - viewPositionAt(vUv - vec2(uTexel.x, 0.0));
    vec3 up = viewPositionAt(vUv + vec2(0.0, uTexel.y)) - center;
    vec3 down = center - viewPositionAt(vUv - vec2(0.0, uTexel.y));
    vec3 horizontal = abs(right.z) < abs(left.z) ? right : left;
    vec3 vertical = abs(up.z) < abs(down.z) ? up : down;
    return normalize(cross(horizontal, vertical));
  }

  void main() {
    vec3 center = viewPositionAt(vUv);
    float fade = 1.0 - smoothstep(22.0, 45.0, -center.z);
    if (fade <= 0.0) {
      gl_FragColor = vec4(1.0);
      return;
    }
    vec3 normal = normalAt(center);
    float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float startAngle = 6.2831853 * noise;
    float screenRadius = min(RADIUS * uProjection[1][1] * 0.5 / -center.z, 0.16);
    float occlusion = 0.0;
    for (int i = 0; i < 12; i++) {
      float progress = (float(i) + 0.5) / 12.0;
      float angle = startAngle + progress * 6.2831853 * 2.6;
      vec2 direction = vec2(cos(angle) * uTexel.x / uTexel.y, sin(angle));
      vec3 toSample = viewPositionAt(vUv + direction * screenRadius * progress) - center;
      float sampleDistance = length(toSample) + 1e-4;
      float blocked = max(dot(normal, toSample) / sampleDistance - 0.12, 0.0);
      occlusion += blocked * smoothstep(RADIUS * 1.6, 0.0, sampleDistance);
    }
    gl_FragColor = vec4(mix(1.0, clamp(1.0 - occlusion / 12.0 * 2.6, 0.0, 1.0), fade));
  }
`;

const DEPTH_AWARE_BLUR_SHADER = `
  varying vec2 vUv;
  uniform sampler2D tSource;
  uniform sampler2D tDepth;
  uniform vec2 uTexel;

  void main() {
    float centerDepth = texture2D(tDepth, vUv).x;
    float sum = 0.0;
    float totalWeight = 0.0;
    for (int y = -2; y <= 1; y++) {
      for (int x = -2; x <= 1; x++) {
        vec2 uv = vUv + (vec2(x, y) + 0.5) * uTexel;
        float depthDifference = abs(texture2D(tDepth, uv).x - centerDepth);
        float weight = 1.0 / (1e-4 + depthDifference / max(1.0 - centerDepth, 1e-6));
        weight = min(weight, 60.0);
        sum += texture2D(tSource, uv).x * weight;
        totalWeight += weight;
      }
    }
    gl_FragColor = vec4(sum / totalWeight);
  }
`;

const FINAL_SHADER = `
  varying vec2 vUv;
  uniform sampler2D tColor;
  uniform sampler2D tBloom;
  uniform sampler2D tAO;
  uniform sampler2D tDepth;
  uniform float uExposure;
  uniform float uUnder;
  uniform float uTime;
  uniform float uFade;
  uniform float uBloom;
  uniform float uAO;
  uniform float uAspect;
  uniform float uSpeedBlur;
  uniform vec3 uWater;
  uniform vec2 uNearFar;

  vec3 fitToneCurve(vec3 v) {
    vec3 numerator = v * (v + 0.0245786) - 0.000090537;
    vec3 denominator = v * (0.983729 * v + 0.4329510) + 0.238081;
    return numerator / denominator;
  }

  vec3 toneMapAces(vec3 color) {
    const mat3 toAces = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
    const mat3 fromAces = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
    return clamp(fromAces * fitToneCurve(toAces * (color / 0.6)), 0.0, 1.0);
  }

  float linearDepth(float depth) {
    float near = uNearFar.x;
    float far = uNearFar.y;
    return 2.0 * near * far / (far + near - (depth * 2.0 - 1.0) * (far - near));
  }

  vec2 refract2D(vec2 uv) {
    float shiftX = sin(uv.y * 14.0 + uTime * 2.3) + sin(uv.y * 31.0 - uTime * 3.1) * 0.4;
    float shiftY = cos(uv.x * 12.0 + uTime * 1.9);
    return uv + uUnder * 0.006 * vec2(shiftX, shiftY);
  }

  float lightRays(vec2 uv) {
    vec2 fromSurface = vec2((uv.x - 0.5) * uAspect, uv.y - 1.25);
    float angle = atan(fromSurface.x, -fromSurface.y);
    float wobble = sin(angle * 9.0 - uTime * 0.4) * 2.0;
    float ray = pow(0.5 + 0.5 * sin(angle * 26.0 + uTime * 0.7 + wobble), 3.0);
    return ray * smoothstep(0.1, 1.0, uv.y);
  }

  vec3 applyWater(vec3 color, vec2 uv) {
    float depth = linearDepth(texture2D(tDepth, uv).x);
    vec3 transmittance = exp(-min(depth, 60.0) * vec3(0.52, 0.17, 0.13));
    vec3 inscatter = uWater * (1.0 - transmittance) * (0.45 + 1.1 * uv.y + 0.9 * lightRays(uv));
    return mix(color, color * transmittance + inscatter, uUnder);
  }

  vec3 blurTowardsEdges(vec3 color, vec2 uv) {
    vec2 outward = uv - 0.5;
    float edge = smoothstep(0.22, 0.75, length(outward));
    vec2 stretch = outward * edge * uSpeedBlur * 0.13;
    vec3 sum = color;
    for (int i = 1; i <= 6; i++) {
      sum += min(texture2D(tColor, uv - stretch * float(i) / 6.0).rgb, vec3(40.0));
    }
    return sum / 7.0;
  }

  vec3 encodeSrgb(vec3 color) {
    vec3 curve = 1.055 * pow(max(color, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
    return mix(color * 12.92, curve, step(0.0031308, color));
  }

  void main() {
    vec2 uv = vUv;
    if (uUnder > 0.001) {
      uv = refract2D(uv);
    }
    vec3 color = texture2D(tColor, uv).rgb;
    if (uSpeedBlur > 0.01) {
      color = blurTowardsEdges(color, uv);
    }
    if (uAO > 0.5) {
      color *= mix(vec3(1.0), vec3(texture2D(tAO, uv).x), 0.8);
    }
    if (uUnder > 0.001) {
      color = applyWater(color, uv);
    }
    color += texture2D(tBloom, uv).rgb * uBloom * (1.0 + 2.0 * uUnder);
    color = toneMapAces(color * uExposure);
    vec2 fromCenter = (vUv - 0.5) * vec2(1.0, 0.86);
    color *= 1.0 - dot(fromCenter, fromCenter) * (0.42 + 0.7 * uUnder);
    color = encodeSrgb(color);
    vec2 grainSeed = gl_FragCoord.xy + fract(uTime) * 61.0;
    color += (fract(sin(dot(grainSeed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.010;
    gl_FragColor = vec4(color * (1.0 - uFade), 1.0);
  }
`;

interface GradeParams {
  exposure: number;
  underwater: number;
  time: number;
  water: Vector3;
  fade: number;
  speedBlur: number;
}

function createPass(uniforms: ShaderMaterial['uniforms'], fragmentShader: string, additive = false): ShaderMaterial {
  return new ShaderMaterial({
    uniforms,
    vertexShader: FULL_SCREEN_VERTEX_SHADER,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    transparent: additive,
    blending: additive ? AdditiveBlending : NoBlending,
  });
}

function createOcclusionTarget(): WebGLRenderTarget {
  return new WebGLRenderTarget(2, 2, {
    format: RedFormat,
    type: UnsignedByteType,
    depthBuffer: false,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
  });
}

function createBloomTarget(): WebGLRenderTarget {
  return new WebGLRenderTarget(2, 2, {
    type: HalfFloatType,
    depthBuffer: false,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
  });
}

function createGradedTarget(): WebGLRenderTarget {
  return new WebGLRenderTarget(2, 2, {
    type: UnsignedByteType,
    depthBuffer: false,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
  });
}

export class PostProcessing {
  private useOcclusion = true;
  private useBloom = true;
  private useSpeedBlur = true;
  private width = 2;
  private height = 2;
  private quad = new FullScreenQuad();
  private sceneTarget = this.createSceneTarget();
  private occlusionTarget = createOcclusionTarget();
  private blurredOcclusionTarget = createOcclusionTarget();
  private bloomTargets = Array.from({ length: BLOOM_LEVELS }, createBloomTarget);
  private gradedTarget = createGradedTarget();
  private bloomDownPass = createPass(
    {
      tSource: { value: null },
      uTexel: { value: new Vector2() },
      uIsFirst: { value: 1 },
    },
    BLOOM_DOWN_SHADER,
  );
  private bloomUpPass = createPass(
    {
      tSource: { value: null },
      uTexel: { value: new Vector2() },
      uSpread: { value: BLOOM_SPREAD },
    },
    BLOOM_UP_SHADER,
    true,
  );
  private occlusionPass = createPass(
    {
      tDepth: { value: null },
      uTexel: { value: new Vector2() },
      uProjection: { value: new Matrix4() },
      uProjectionInverse: { value: new Matrix4() },
    },
    AMBIENT_OCCLUSION_SHADER,
  );
  private blurPass = createPass(
    {
      tSource: { value: null },
      tDepth: { value: null },
      uTexel: { value: new Vector2() },
    },
    DEPTH_AWARE_BLUR_SHADER,
  );
  private finalPass = createPass(
    {
      tColor: { value: null },
      tBloom: { value: null },
      tAO: { value: null },
      tDepth: { value: null },
      uExposure: { value: 0.7 },
      uUnder: { value: 0 },
      uTime: { value: 0 },
      uFade: { value: 0 },
      uBloom: { value: 0.1 },
      uAO: { value: 1 },
      uWater: { value: new Vector3() },
      uNearFar: { value: new Vector2(0.15, 9000) },
      uAspect: { value: 1.7 },
      uSpeedBlur: { value: 0 },
    },
    FINAL_SHADER,
  );
  private antialiasPass = createPass(
    {
      tDiffuse: { value: null },
      resolution: { value: new Vector2() },
    },
    FXAAShader.fragmentShader,
  );

  constructor(private readonly renderer: WebGLRenderer) {}

  configure(ssao: boolean, bloom: boolean, speedBlur: boolean): void {
    this.useOcclusion = ssao;
    this.useBloom = bloom;
    this.useSpeedBlur = speedBlur;
  }

  setSize(requestedWidth: number, requestedHeight: number): void {
    const width = Math.max(2, Math.round(requestedWidth));
    const height = Math.max(2, Math.round(requestedHeight));
    if (width === this.width && height === this.height) {
      return;
    }
    this.width = width;
    this.height = height;
    this.sceneTarget.setSize(width, height);
    this.gradedTarget.setSize(width, height);
    this.occlusionTarget.setSize(width >> 1, height >> 1);
    this.blurredOcclusionTarget.setSize(width >> 1, height >> 1);
    this.bloomTargets.forEach((target, level) => {
      target.setSize(Math.max(2, width >> (level + 1)), Math.max(2, height >> (level + 1)));
    });
  }

  render(scene: Scene, camera: PerspectiveCamera, grade: GradeParams): void {
    const renderer = this.renderer;
    const previousAutoClear = renderer.autoClear;
    renderer.setRenderTarget(this.sceneTarget);
    renderer.autoClear = true;
    renderer.render(scene, camera);
    renderer.autoClear = false;
    if (this.useOcclusion) {
      this.renderOcclusion(camera);
    }
    if (this.useBloom) {
      this.renderBloom();
    }
    this.renderFinal(camera, grade);
    this.renderAntialiased();
    renderer.autoClear = previousAutoClear;
  }

  dispose(): void {
    this.sceneTarget.dispose();
    this.occlusionTarget.dispose();
    this.blurredOcclusionTarget.dispose();
    this.bloomTargets.forEach((target) => target.dispose());
    this.gradedTarget.dispose();
    this.bloomDownPass.dispose();
    this.bloomUpPass.dispose();
    this.occlusionPass.dispose();
    this.blurPass.dispose();
    this.finalPass.dispose();
    this.antialiasPass.dispose();
    this.quad.dispose();
  }

  private createSceneTarget(): WebGLRenderTarget {
    return new WebGLRenderTarget(this.width, this.height, {
      type: HalfFloatType,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      depthTexture: new DepthTexture(this.width, this.height),
    });
  }

  private draw(material: ShaderMaterial, target: WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }

  private renderOcclusion(camera: PerspectiveCamera): void {
    const depth = this.sceneTarget.depthTexture;
    const occlusion = this.occlusionPass.uniforms;
    occlusion.tDepth.value = depth;
    occlusion.uTexel.value.set(1 / this.width, 1 / this.height);
    occlusion.uProjection.value.copy(camera.projectionMatrix);
    occlusion.uProjectionInverse.value.copy(camera.projectionMatrixInverse);
    this.draw(this.occlusionPass, this.occlusionTarget);

    const blur = this.blurPass.uniforms;
    blur.tSource.value = this.occlusionTarget.texture;
    blur.tDepth.value = depth;
    blur.uTexel.value.set(2 / this.width, 2 / this.height);
    this.draw(this.blurPass, this.blurredOcclusionTarget);
  }

  private renderBloom(): void {
    const down = this.bloomDownPass.uniforms;
    let source = this.sceneTarget;
    for (let level = 0; level < BLOOM_LEVELS; level++) {
      const target = this.bloomTargets[level];
      down.tSource.value = source.texture;
      down.uTexel.value.set(1 / source.width, 1 / source.height);
      down.uIsFirst.value = level === 0 ? 1 : 0;
      this.draw(this.bloomDownPass, target);
      source = target;
    }

    const up = this.bloomUpPass.uniforms;
    for (let level = BLOOM_LEVELS - 1; level > 0; level--) {
      const smaller = this.bloomTargets[level];
      up.tSource.value = smaller.texture;
      up.uTexel.value.set(1 / smaller.width, 1 / smaller.height);
      this.draw(this.bloomUpPass, this.bloomTargets[level - 1]);
    }
  }

  private renderFinal(camera: PerspectiveCamera, grade: GradeParams): void {
    const uniforms = this.finalPass.uniforms;
    uniforms.tColor.value = this.sceneTarget.texture;
    uniforms.tBloom.value = this.bloomTargets[0].texture;
    uniforms.tAO.value = this.blurredOcclusionTarget.texture;
    uniforms.tDepth.value = this.sceneTarget.depthTexture;
    uniforms.uBloom.value = this.useBloom ? BLOOM_STRENGTH : 0;
    uniforms.uAO.value = this.useOcclusion ? 1 : 0;
    uniforms.uExposure.value = grade.exposure;
    uniforms.uUnder.value = grade.underwater;
    uniforms.uTime.value = grade.time;
    uniforms.uFade.value = grade.fade;
    uniforms.uSpeedBlur.value = this.useSpeedBlur ? grade.speedBlur : 0;
    uniforms.uWater.value.copy(grade.water);
    uniforms.uNearFar.value.set(camera.near, camera.far);
    uniforms.uAspect.value = this.width / this.height;
    this.draw(this.finalPass, this.gradedTarget);
  }

  private renderAntialiased(): void {
    const uniforms = this.antialiasPass.uniforms;
    uniforms.tDiffuse.value = this.gradedTarget.texture;
    uniforms.resolution.value.set(1 / this.width, 1 / this.height);
    this.draw(this.antialiasPass, null);
  }
}
