import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, ShaderMaterial, Vector3, type IUniform } from 'three';
import type { BoardPhysics } from '../physics/BoardPhysics';
import { WaveField } from '../waves/WaveField';

const SAMPLE_COUNT = 100;
const FLOATS_PER_SAMPLE = 6;
const SAMPLE_INTERVAL = 0.04;
const SAMPLE_LIFETIME = 4;
const SPREAD_SPEED = 0.34;

const WAKE_VERTEX_SHADER = `
  attribute vec3 aData;
  varying vec3 vData;

  void main() {
    vData = aData;
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  }
`;

const WAKE_FRAGMENT_SHADER = `
  varying vec3 vData;
  uniform sampler2D uFoam;
  uniform vec3 uSunC;
  uniform vec3 uSky;

  void main() {
    float across = vData.x;
    float strength = vData.y;
    float along = vData.z;
    float edgeDistance = abs(across);
    float edge = smoothstep(1.0, 0.45, edgeDistance) * (0.55 + 0.75 * smoothstep(0.2, 0.7, edgeDistance));
    float coarseFoam = texture2D(uFoam, vec2(across * 0.22, along * 0.42)).r;
    float fineFoam = texture2D(uFoam, vec2(across * 0.5 + 0.3, along * 1.1)).r;
    float foam = coarseFoam * 0.6 + fineFoam * 0.5;
    float coverage = smoothstep(1.0 - strength * 0.72, 1.3 - strength * 0.6, foam + 0.16);
    float alpha = coverage * edge * min(1.0, strength * 1.6);
    gl_FragColor = vec4(uSky * 0.9 + uSunC * 0.17, alpha * 0.7 * smoothstep(0.0, 0.25, strength));
  }
`;

interface WakeLight {
  uSunC: IUniform;
  uSky: IUniform;
  uFoam: IUniform;
}

interface WakeSample {
  position: Vector3;
  side: Vector3;
  age: number;
  halfWidth: number;
  strength: number;
  distance: number;
}

export class Wake {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private samples: WakeSample[] = [];
  private positions = new BufferAttribute(new Float32Array(SAMPLE_COUNT * FLOATS_PER_SAMPLE), 3);
  private data = new BufferAttribute(new Float32Array(SAMPLE_COUNT * FLOATS_PER_SAMPLE), 3);
  private timeSinceSample = 0;
  private distance = 0;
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

  update(dt: number, waves: WaveField, board: BoardPhysics, active: boolean): void {
    this.timeSinceSample += dt;
    if (this.timeSinceSample > SAMPLE_INTERVAL && active) {
      this.addSample(board);
    }
    for (let i = 0; i < SAMPLE_COUNT; i++) {
      this.updateSample(i, dt, waves);
    }
    this.positions.needsUpdate = true;
    this.data.needsUpdate = true;
  }

  clear(): void {
    this.samples.length = 0;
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

  private addSample(board: BoardPhysics): void {
    const { speed, wet, yawRate } = board.tel;
    this.timeSinceSample = 0;
    this.distance += Math.min(1.4, speed * 0.072);
    this.samples.unshift({
      position: new Vector3(0, 0, -0.7).applyQuaternion(board.rotation).add(board.position),
      side: new Vector3(1, 0, 0).applyQuaternion(board.rotation),
      age: 0,
      halfWidth: 0.15 + Math.min(0.2, speed * 0.013) + Math.min(0.3, Math.abs(yawRate) * 0.09),
      strength: wet > 0.05 ? Math.min(1, Math.max(0, speed - 1.8) * 0.2) : 0,
      distance: this.distance,
    });
    if (this.samples.length > SAMPLE_COUNT) {
      this.samples.pop();
    }
  }

  private updateSample(index: number, dt: number, waves: WaveField): void {
    const isLive = index < this.samples.length;
    const sample = this.samples[index] ?? this.samples[this.samples.length - 1];
    const offset = index * FLOATS_PER_SAMPLE;
    if (!sample) {
      const data = this.data.array as Float32Array;
      data[offset + 1] = 0;
      data[offset + 4] = 0;
      return;
    }
    if (isLive) {
      this.ageSample(sample, dt, waves);
    }
    const alpha = isLive ? sample.strength * Math.max(0, 1 - sample.age / SAMPLE_LIFETIME) : 0;
    this.writeEdge(offset, sample, -1, alpha, waves);
    this.writeEdge(offset + 3, sample, 1, alpha, waves);
  }

  private ageSample(sample: WakeSample, dt: number, waves: WaveField): void {
    const position = sample.position;
    sample.age += dt;
    const wave = waves.waveAt(position.x, position.z);
    if (wave && WaveField.phase(wave, position.x) < 9) {
      const height = Math.max(0, waves.height(position.x, position.z));
      position.z += Math.min(wave.c * 0.9, height * 2.6) * dt * 0.8;
    }
    sample.halfWidth += dt * SPREAD_SPEED;
  }

  private writeEdge(offset: number, sample: WakeSample, side: number, alpha: number, waves: WaveField): void {
    const positions = this.positions.array as Float32Array;
    const data = this.data.array as Float32Array;
    const point = this.edgePoint.copy(sample.position).addScaledVector(sample.side, side * sample.halfWidth);
    positions[offset] = point.x;
    positions[offset + 1] = waves.height(point.x, point.z) + 0.05;
    positions[offset + 2] = point.z;
    data[offset] = side;
    data[offset + 1] = alpha;
    data[offset + 2] = sample.distance;
  }
}
