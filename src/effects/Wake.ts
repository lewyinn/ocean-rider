import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Mesh,
  ShaderMaterial,
  Vector3,
  type IUniform,
  type Quaternion,
} from 'three';
import { WaveField } from '../waves/WaveField';

const SAMPLE_COUNT = 100;
const VERTICES_PER_SAMPLE = 2;
const DATA_SIZE = 4;
const SAMPLE_INTERVAL = 0.04;
const SAMPLE_LIFETIME = 4;
const TOUCHING_WET = 0.002;
const CONTACT_GAIN = 9;
const CONTACT_LOSS = 2.6;
const FOAM_RISE_TIME = 0.14;
const SPREAD_SPEED = 0.34;
const WHITEWATER_PHASE = 7;
const WHITEWATER_FADE = 8;
const BOARD_WAKE = { beam: 0.15, stern: -0.7 };

const WAKE_VERTEX_SHADER = `
  attribute vec4 aData;
  varying vec4 vData;
  varying float vNearFade;

  void main() {
    vec4 viewPosition = viewMatrix * vec4(position, 1.0);
    vData = aData;
    vNearFade = smoothstep(0.6, 2.4, -viewPosition.z);
    gl_Position = projectionMatrix * viewPosition;
  }
`;

const WAKE_FRAGMENT_SHADER = `
  varying vec4 vData;
  varying float vNearFade;
  uniform sampler2D uFoam;
  uniform vec3 uFoamLight;
  uniform vec3 uSky;

  void main() {
    float strength = vData.y;
    vec2 water = vec2(vData.x * vData.w, vData.z);
    float web = texture2D(uFoam, water * vec2(0.62, 0.4)).r;
    float bubbles = texture2D(uFoam, water * vec2(1.7, 1.25) + 0.3).g;
    float froth = texture2D(uFoam, water * 3.9 + 0.7).g;
    float raggedEdge = abs(vData.x) + (0.42 - web) * 0.5 + (0.5 - bubbles) * 0.22;
    float trail = smoothstep(0.62, 0.1, raggedEdge);
    float rim = smoothstep(0.42, 0.66, raggedEdge) * smoothstep(0.98, 0.74, raggedEdge);
    float density = strength * (trail * 0.78 + rim * 0.6);
    float pattern = web * 0.5 + bubbles * 0.32 + froth * 0.26;
    float foam = smoothstep(1.0 - density, 1.32 - density, pattern + 0.12);
    float relief = 0.62 + 0.5 * froth + 0.3 * (bubbles - 0.4);
    vec3 color = (uSky * 0.85 + uFoamLight * 0.075) * relief;
    float alpha = foam * vNearFade * smoothstep(0.0, 0.2, strength);
    gl_FragColor = vec4(color, alpha * 0.9);
  }
`;

interface WakeLight {
  uFoamLight: IUniform;
  uSky: IUniform;
  uFoam: IUniform;
}

export interface WakeHull {
  position: Vector3;
  rotation: Quaternion;
  tel: { speed: number; wet: number; yawRate: number };
  beam?: number;
  stern?: number;
}

interface WakeSample {
  position: Vector3;
  side: Vector3;
  age: number;
  halfWidth: number;
  strength: number;
  distance: number;
}

function foamAmount(age: number): number {
  const rising = Math.min(1, 0.25 + age / FOAM_RISE_TIME);
  const fading = Math.max(0, 1 - age / SAMPLE_LIFETIME);
  return rising * fading;
}

export class Wake {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private samples: WakeSample[] = [];
  private positions = new BufferAttribute(new Float32Array(SAMPLE_COUNT * VERTICES_PER_SAMPLE * 3), 3);
  private data = new BufferAttribute(new Float32Array(SAMPLE_COUNT * VERTICES_PER_SAMPLE * DATA_SIZE), DATA_SIZE);
  private timeSinceSample = 0;
  private distance = 0;
  private contact = 0;
  private edgePoint = new Vector3();

  constructor(light: WakeLight) {
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -60,
      uniforms: { ...light },
      vertexShader: WAKE_VERTEX_SHADER,
      fragmentShader: WAKE_FRAGMENT_SHADER,
    });
    this.mesh = new Mesh(this.createRibbon(), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  update(dt: number, waves: WaveField, hull: WakeHull | null): void {
    this.timeSinceSample += dt;
    this.followContact(dt, hull);
    if (this.timeSinceSample > SAMPLE_INTERVAL && hull) {
      this.addSample(hull);
    }
    for (let i = 0; i < SAMPLE_COUNT; i++) {
      this.updateSample(i, dt, waves);
    }
    this.positions.needsUpdate = true;
    this.data.needsUpdate = true;
  }

  clear(): void {
    this.samples.length = 0;
    this.contact = 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  private createRibbon(): BufferGeometry {
    const indices: number[] = [];
    for (let i = 0; i < SAMPLE_COUNT - 1; i++) {
      const first = i * 2;
      indices.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', this.positions);
    geometry.setAttribute('aData', this.data);
    geometry.setIndex(indices);
    return geometry;
  }

  private followContact(dt: number, hull: WakeHull | null): void {
    const touchesWater = hull !== null && hull.tel.wet > TOUCHING_WET;
    const rate = touchesWater ? CONTACT_GAIN : -CONTACT_LOSS;
    this.contact = Math.min(1, Math.max(0, this.contact + rate * dt));
  }

  private addSample({ beam = BOARD_WAKE.beam, position, rotation, stern = BOARD_WAKE.stern, tel }: WakeHull): void {
    const { speed, yawRate } = tel;
    this.distance += speed * this.timeSinceSample;
    this.timeSinceSample = 0;
    this.samples.unshift({
      position: new Vector3(0, 0, stern).applyQuaternion(rotation).add(position),
      side: new Vector3(1, 0, 0).applyQuaternion(rotation),
      age: 0,
      halfWidth: beam + Math.min(0.2, speed * 0.013) + Math.min(0.3, Math.abs(yawRate) * 0.09),
      strength: this.contact * Math.min(1, Math.max(0, speed - 1.8) * 0.2),
      distance: this.distance,
    });
    if (this.samples.length > SAMPLE_COUNT) {
      this.samples.pop();
    }
  }

  private updateSample(index: number, dt: number, waves: WaveField): void {
    const isLive = index < this.samples.length;
    const sample = this.samples[index] ?? this.samples[this.samples.length - 1];
    const vertex = index * VERTICES_PER_SAMPLE;
    if (!sample) {
      this.data.setY(vertex, 0);
      this.data.setY(vertex + 1, 0);
      return;
    }
    if (isLive) {
      this.ageSample(sample, dt, waves);
    }
    const alpha = isLive ? sample.strength * foamAmount(sample.age) : 0;
    this.writeEdge(vertex, sample, -1, alpha, waves);
    this.writeEdge(vertex + 1, sample, 1, alpha, waves);
  }

  private ageSample(sample: WakeSample, dt: number, waves: WaveField): void {
    const position = sample.position;
    sample.age += dt;
    const wave = waves.waveAt(position.x, position.z);
    if (wave && WaveField.phase(wave, position.x) > WHITEWATER_PHASE) {
      sample.strength *= Math.exp(-dt * WHITEWATER_FADE);
    } else if (wave) {
      const height = Math.max(0, waves.height(position.x, position.z));
      position.z += Math.min(wave.c * 0.9, height * 2.6) * dt * 0.8;
    }
    sample.halfWidth += dt * SPREAD_SPEED;
  }

  private writeEdge(vertex: number, sample: WakeSample, side: number, alpha: number, waves: WaveField): void {
    const point = this.edgePoint.copy(sample.position).addScaledVector(sample.side, side * sample.halfWidth);
    this.positions.setXYZ(vertex, point.x, waves.height(point.x, point.z) + 0.05, point.z);
    this.data.setXYZW(vertex, side, alpha, sample.distance, sample.halfWidth);
  }
}
