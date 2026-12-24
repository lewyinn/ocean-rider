import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  ShaderMaterial,
  type IUniform,
  type Vector2,
  type Vector3,
} from 'three';

export type LightSource = 'lamp' | 'fire';

interface FlameUniforms extends Record<string, IUniform> {
  uTime: IUniform<number>;
  uFire: IUniform<number>;
  uGust: IUniform<Vector2>;
}

const enum Shape {
  Flame,
  Halo,
  Pool,
}

const CORNERS = [
  [-0.5, 0],
  [0.5, 0],
  [0.5, 1],
  [-0.5, 1],
] as const;

const FLAME_COLOR = new Color(9, 3.4, 0.7);

const VERTEX_SHADER = `
  uniform float uTime;
  uniform float uFire;
  uniform vec2 uGust;
  attribute vec2 aCorner;
  attribute vec4 aShape;
  attribute vec4 aColor;
  varying vec2 vCorner;
  varying vec2 vKind;
  varying vec3 vColor;

  void main() {
    vec3 toCamera = cameraPosition - position;
    vec3 right = normalize(vec3(toCamera.z, 0.0, -toCamera.x));
    vec3 place = position;
    if (aShape.z < 0.5) {
      float tall = aCorner.y * aShape.y * (0.3 + 0.7 * uFire);
      float gust = 0.75 + 0.25 * sin(uTime * 6.0 + aShape.w * 20.0);
      place += right * aCorner.x * aShape.x + vec3(0.0, tall, 0.0);
      place.xz += uGust * gust * aCorner.y * aCorner.y * aShape.y;
    } else if (aShape.z < 1.5) {
      vec3 up = normalize(cross(normalize(toCamera), right));
      place += (right * aCorner.x + up * (aCorner.y - 0.5)) * aShape.x + normalize(toCamera) * 0.15;
    } else {
      place += vec3(aCorner.x, 0.0, aCorner.y - 0.5) * aShape.x;
    }
    vCorner = aCorner;
    vKind = aShape.zw;
    vColor = aColor.rgb * mix(1.0, smoothstep(0.02, 0.7, uFire), aColor.a);
    gl_Position = projectionMatrix * viewMatrix * vec4(place, 1.0);
  }
`;

const FRAGMENT_SHADER = `
  uniform float uTime;
  varying vec2 vCorner;
  varying vec2 vKind;
  varying vec3 vColor;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise(vec2 p) {
    vec2 cell = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float low = mix(hash(cell), hash(cell + vec2(1.0, 0.0)), f.x);
    float high = mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0, 1.0)), f.x);
    return mix(low, high, f.y);
  }

  void main() {
    float flicker = 0.86 + 0.14 * noise(vec2(uTime * 5.0, vKind.y * 31.0));
    if (vKind.x > 0.5) {
      float distance = length(vCorner - vec2(0.0, 0.5)) * 2.0;
      float glow = pow(max(0.0, 1.0 - distance), 2.4);
      gl_FragColor = vec4(vColor * glow * flicker, 1.0);
      return;
    }
    float rise = vCorner.y;
    vec2 flow = vec2(vCorner.x * 5.0 + vKind.y * 17.0, rise * 3.2 - uTime * 2.6);
    float turbulence = noise(flow) * 0.65 + noise(flow * 2.3 + 4.0) * 0.35;
    float drift = (turbulence - 0.5) * 0.55 * rise;
    float halfWidth = 0.36 * pow(max(0.0, 1.0 - rise), 0.65) * (0.55 + 0.9 * rise * (1.0 - rise) * 2.0) + 0.01;
    float body = smoothstep(1.0, 0.15, abs(vCorner.x + drift) / halfWidth);
    float tongue = smoothstep(1.0, 0.45, rise + turbulence * 0.45 - 0.12);
    float strength = body * tongue * smoothstep(0.0, 0.06, rise);
    vec3 color = mix(vColor * vec3(0.8, 0.45, 0.4), vColor * vec3(1.0, 1.6, 2.4), strength * (1.0 - rise));
    gl_FragColor = vec4(color * strength * flicker, 1.0);
  }
`;

const DROWNED_SHARE = 0.94;

export function fireStrength(rain: number): number {
  return 1 - DROWNED_SHARE * Math.pow(rain, 1.4);
}

export class FlameBuilder {
  private readonly centres: number[] = [];
  private readonly corners: number[] = [];
  private readonly shapes: number[] = [];
  private readonly colors: number[] = [];
  private readonly indices: number[] = [];

  flame(at: Vector3, width: number, height: number): void {
    this.quad(at, Shape.Flame, width, height, FLAME_COLOR, 'fire');
  }

  halo(at: Vector3, size: number, color: Color, source: LightSource): void {
    this.quad(at, Shape.Halo, size, size, color, source);
  }

  pool(at: Vector3, size: number, color: Color, source: LightSource): void {
    this.quad(at, Shape.Pool, size, size, color, source);
  }

  build(): BufferGeometry | null {
    if (this.indices.length === 0) return null;
    const geometry = new BufferGeometry();
    const attribute = (values: number[], size: number) => new BufferAttribute(new Float32Array(values), size);
    geometry.setAttribute('position', attribute(this.centres, 3));
    geometry.setAttribute('aCorner', attribute(this.corners, 2));
    geometry.setAttribute('aShape', attribute(this.shapes, 4));
    geometry.setAttribute('aColor', attribute(this.colors, 4));
    geometry.setIndex(this.indices);
    return geometry;
  }

  private quad(at: Vector3, shape: Shape, width: number, height: number, color: Color, source: LightSource): void {
    const first = this.centres.length / 3;
    const seed = (Math.abs(at.x * 7.3 + at.z * 3.1) + first) % 1;
    for (const corner of CORNERS) {
      this.centres.push(at.x, at.y, at.z);
      this.corners.push(...corner);
      this.shapes.push(width, height, shape, seed);
      this.colors.push(color.r, color.g, color.b, source === 'fire' ? 1 : 0);
    }
    this.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
}

export function createFlameMaterial(uniforms: FlameUniforms): ShaderMaterial {
  return new ShaderMaterial({
    uniforms,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
}
