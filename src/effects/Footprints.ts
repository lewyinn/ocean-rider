import {
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  MultiplyBlending,
  Object3D,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from 'three';
import { clamp01 } from '../core/math';
import { floorHeight } from '../world/terrainShape';

const CAPACITY = 480;
const SIZE = { width: 0.17, length: 0.34 };
const LIFETIME = 75;
const FADE_SECONDS = 14;
const WASH_SECONDS = 0.9;
const RAIN_WEAR = 4;
const HIGHEST_SWASH = 0.8;
const LIFT = 0.012;
const SLOPE_STEP = 0.3;
const RENDER_ORDER = 0.6;

const VERTEX_SHADER = `
  attribute float aStrength;
  varying vec2 vPrint;
  varying float vStrength;

  void main() {
    vPrint = uv * 2.0 - 1.0;
    vStrength = aStrength;
    gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;

const FRAGMENT_SHADER = `
  varying vec2 vPrint;
  varying float vStrength;

  float oval(vec2 centre, vec2 size) {
    return 1.0 - length((vPrint - centre) / size);
  }

  void main() {
    if (vStrength < 0.01) discard;
    float sole = max(oval(vec2(0.0, -0.62), vec2(0.4, 0.33)), oval(vec2(-0.02, 0.3), vec2(0.56, 0.38)));
    sole = max(sole, oval(vec2(-0.2, -0.16), vec2(0.3, 0.56)));
    float toes = oval(vec2(0.36, 0.8), vec2(0.2, 0.17));
    toes = max(toes, oval(vec2(0.06, 0.84), vec2(0.14, 0.12)));
    toes = max(toes, oval(vec2(-0.17, 0.78), vec2(0.13, 0.11)));
    toes = max(toes, oval(vec2(-0.37, 0.69), vec2(0.12, 0.1)));
    toes = max(toes, oval(vec2(-0.54, 0.57), vec2(0.11, 0.1)));
    float shape = max(sole, toes);
    float hollow = smoothstep(-0.02, 0.3, shape);
    float rim = smoothstep(-0.3, -0.06, shape) * (1.0 - smoothstep(-0.06, 0.08, shape));
    float tone = 1.0 - 0.6 * hollow + 0.45 * rim;
    gl_FragColor = vec4(vec3(mix(1.0, tone, vStrength)), 1.0);
  }
`;

interface Footprint {
  x: number;
  y: number;
  z: number;
  age: number;
}

type WaterLevel = (x: number, z: number) => number;

export class Footprints {
  readonly mesh: InstancedMesh<PlaneGeometry, ShaderMaterial>;
  private readonly prints: Footprint[] = [];
  private readonly strength = new InstancedBufferAttribute(new Float32Array(CAPACITY), 1);
  private readonly placer = new Object3D();
  private readonly normal = new Vector3();
  private next = 0;

  constructor() {
    const geometry = new PlaneGeometry(SIZE.width, SIZE.length).rotateX(-Math.PI / 2).rotateY(Math.PI);
    geometry.setAttribute('aStrength', this.strength.setUsage(DynamicDrawUsage));
    const material = new ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      blending: MultiplyBlending,
      premultipliedAlpha: true,
      transparent: true,
      side: DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.mesh = new InstancedMesh(geometry, material, CAPACITY);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = RENDER_ORDER;
  }

  add(x: number, z: number, heading: number, foot: 1 | -1): void {
    const index = this.next;
    const y = floorHeight(x, z);
    this.prints[index] = { x, y, z, age: 0 };
    this.next = (index + 1) % CAPACITY;
    this.mesh.count = this.prints.length;
    this.placeOnSlope(x, y, z, heading, foot);
    this.mesh.setMatrixAt(index, this.placer.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt: number, rain: number, waterLevel: WaterLevel): void {
    if (this.prints.length === 0) return;
    const wear = dt * (1 + RAIN_WEAR * rain);
    this.prints.forEach((print, index) => {
      const isWashed = print.y < HIGHEST_SWASH && waterLevel(print.x, print.z) > print.y;
      print.age += isWashed ? (dt * FADE_SECONDS) / WASH_SECONDS : wear;
      if (isWashed) print.age = Math.max(print.age, LIFETIME - FADE_SECONDS);
      this.strength.setX(index, clamp01((LIFETIME - print.age) / FADE_SECONDS));
    });
    this.strength.needsUpdate = true;
  }

  clear(): void {
    this.prints.length = 0;
    this.next = 0;
    this.mesh.count = 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }

  private placeOnSlope(x: number, y: number, z: number, heading: number, foot: 1 | -1): void {
    const { normal, placer } = this;
    const slopeX = (floorHeight(x + SLOPE_STEP, z) - floorHeight(x - SLOPE_STEP, z)) / (2 * SLOPE_STEP);
    const slopeZ = (floorHeight(x, z + SLOPE_STEP) - floorHeight(x, z - SLOPE_STEP)) / (2 * SLOPE_STEP);
    normal.set(-slopeX, 1, -slopeZ).normalize();
    const aheadX = Math.sin(heading);
    const aheadZ = Math.cos(heading);
    placer.position.set(x, y + LIFT, z);
    placer.up.copy(normal);
    placer.lookAt(x + aheadX, y + LIFT + aheadX * slopeX + aheadZ * slopeZ, z + aheadZ);
    placer.scale.set(foot, 1, 1);
    placer.updateMatrix();
  }
}
