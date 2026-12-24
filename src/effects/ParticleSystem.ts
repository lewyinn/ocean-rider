import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LineSegments,
  Mesh,
  ShaderMaterial,
  Vector3,
  type IUniform,
} from 'three';
import type { BoardPhysics } from '../physics/BoardPhysics';
import { WaveField, type Wave } from '../waves/WaveField';
import { SEG } from '../waves/WaveProfile';

const REFERENCE_CAPACITY = 4500;
const MAX_EMITTED_PER_FRAME = 60;
const GRAVITY = 9.8;
const RAIN_DROPS = 5000;
const SPRITE_SIZE = 256;

const PARTICLE_STRIDE = 14;
const APPEARANCE_SIZE = 4;
const POSITION_X = 0;
const POSITION_Y = 1;
const POSITION_Z = 2;
const VELOCITY_X = 3;
const VELOCITY_Y = 4;
const VELOCITY_Z = 5;
const AGE = 6;
const LIFE = 7;
const START_SIZE = 8;
const END_SIZE = 9;
const ALPHA = 10;
const FALL_ACCELERATION = 11;
const DRAG = 12;
const MIST = 13;

const SPRAY_VERTEX_SHADER = `
  attribute vec4 aPos;
  attribute vec4 aMix;
  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;
  uniform vec3 uSun;
  uniform vec3 uFoamLight;
  uniform vec3 uSky;

  void main() {
    vec4 viewPosition = viewMatrix * vec4(aPos.xyz, 1.0);
    float angle = aMix.y * 6.2831853 + aMix.z;
    float c = cos(angle);
    float s = sin(angle);
    viewPosition.xy += mat2(c, s, -s, c) * position.xy * aPos.w;
    gl_Position = projectionMatrix * viewPosition;
    vec2 cell = vec2(floor(fract(aMix.y * 7.31) * 2.0), aMix.w);
    vUv = (position.xy + 0.5 + cell) * 0.5;
    vAlpha = aMix.x * smoothstep(0.6, mix(1.6, 4.5, aMix.w), -viewPosition.z);
    vec3 viewDirection = normalize(aPos.xyz - cameraPosition);
    float forwardScatter = pow(max(dot(viewDirection, uSun), 0.0), 8.0);
    float glint = mix(0.42, 0.2, aMix.w);
    vColor = uSky * 0.9 + uFoamLight * (0.07 + glint * forwardScatter);
  }
`;

const SPRAY_FRAGMENT_SHADER = `
  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;
  uniform sampler2D uTex;

  void main() {
    float alpha = texture2D(uTex, vUv).r * vAlpha;
    if (alpha < 0.004) {
      discard;
    }
    gl_FragColor = vec4(vColor, alpha);
  }
`;

const RAIN_VERTEX_SHADER = `
  uniform float uTime;
  uniform float uWind;
  varying float vAlpha;

  void main() {
    float isTail = step(1.5, position.z);
    vec3 box = vec3(26.0, 18.0, 26.0);
    vec3 seed = vec3(position.xy, fract(position.z));
    vec3 velocity = vec3(uWind * 0.12, -15.0, uWind * 0.35);
    vec3 drop = seed * box + velocity * uTime * (0.85 + 0.3 * fract(seed.x * 91.7));
    drop = mod(drop - cameraPosition, box) - box * 0.5 + cameraPosition;
    drop += velocity * 0.028 * isTail;
    vAlpha = 0.4 * (1.0 - isTail * 0.7);
    gl_Position = projectionMatrix * viewMatrix * vec4(drop, 1.0);
  }
`;

const RAIN_FRAGMENT_SHADER = `
  varying float vAlpha;
  uniform float uAlpha;
  uniform vec3 uSky;

  void main() {
    gl_FragColor = vec4(uSky * 1.5, vAlpha * uAlpha);
  }
`;

const randomUpTo = (max: number, min = 0) => min + (max - min) * Math.random();
const randomSigned = (amplitude: number) => (Math.random() - 0.5) * 2 * amplitude;
const randomSide = () => (Math.random() < 0.5 ? 1 : -1);

export class ParticleSystem {
  readonly group = new Group();
  rainAmount = 0;
  wind = 5;
  private capacity = 0;
  private nextSlot = 0;
  private emissionScale = 1;
  private particles = new Float32Array(0);
  private geometry!: InstancedBufferGeometry;
  private mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private placements!: InstancedBufferAttribute;
  private appearances!: InstancedBufferAttribute;
  private uniforms: Record<string, IUniform>;
  private rain: LineSegments<BufferGeometry, ShaderMaterial>;
  private emissionRemainders = new Map<string, number>();
  private profilePoint = new Float64Array(4);
  private emitter = new Vector3();
  private boardForward = new Vector3();
  private boardSide = new Vector3();

  constructor(sunDirection: Vector3, foamLight: Vector3, skyColor: Vector3) {
    this.uniforms = {
      uTex: { value: createSpriteAtlas() },
      uSun: { value: sunDirection },
      uFoamLight: { value: foamLight },
      uSky: { value: skyColor },
    };
    this.mesh = this.createSprayMesh();
    this.setCapacity(REFERENCE_CAPACITY);
    this.rain = createRain(skyColor);
    this.group.add(this.mesh, this.rain);
  }

  setCapacity(capacity: number): void {
    if (capacity === this.capacity) {
      return;
    }
    this.capacity = capacity;
    this.nextSlot = 0;
    this.emissionScale = Math.min(1.5, capacity / REFERENCE_CAPACITY);
    this.particles = new Float32Array(capacity * PARTICLE_STRIDE);
    this.placements = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.placements.setUsage(DynamicDrawUsage);
    this.appearances = new InstancedBufferAttribute(new Float32Array(capacity * APPEARANCE_SIZE), APPEARANCE_SIZE);
    this.appearances.setUsage(DynamicDrawUsage);
    this.geometry?.dispose();
    this.geometry = this.createSprayGeometry();
    this.mesh.geometry = this.geometry;
  }

  spawn(
    x: number,
    y: number,
    z: number,
    velocityX: number,
    velocityY: number,
    velocityZ: number,
    life: number,
    startSize: number,
    endSize: number,
    alpha: number,
    gravity: number,
    drag: number,
    isMist: boolean,
  ): void {
    const offset = this.nextSlot * PARTICLE_STRIDE;
    this.nextSlot = (this.nextSlot + 1) % this.capacity;
    this.particles.set(
      [x, y, z, velocityX, velocityY, velocityZ, 0, life, startSize, endSize, alpha, gravity, drag, Number(isMist)],
      offset,
    );
  }

  burst(position: Vector3, strength: number, velocity?: Vector3): void {
    const count = Math.round(46 * strength * this.emissionScale);
    const carriedX = (velocity?.x ?? 0) * 0.35;
    const carriedZ = (velocity?.z ?? 0) * 0.35;
    for (let i = 0; i < count; i++) {
      const angle = randomUpTo(6.283);
      const outwardSpeed = randomUpTo(3.4, 0.6) * Math.sqrt(strength);
      const upwardSpeed = randomUpTo(5.2, 1.2) * Math.sqrt(strength);
      const isCloud = i % 3 === 0;
      this.spawn(
        position.x + Math.cos(angle) * 0.3,
        position.y + 0.05,
        position.z + Math.sin(angle) * 0.3,
        carriedX + Math.cos(angle) * outwardSpeed,
        isCloud ? upwardSpeed * 0.6 : upwardSpeed,
        carriedZ + Math.sin(angle) * outwardSpeed,
        randomUpTo(1.1, 0.5),
        isCloud ? 0.3 : 0.14,
        isCloud ? 1.1 * strength + 0.4 : 0.5,
        isCloud ? 0.24 : 0.9,
        GRAVITY,
        isCloud ? 1.8 : 0.4,
        isCloud,
      );
    }
  }

  update(
    dt: number,
    time: number,
    cameraPosition: Vector3,
    waves: WaveField,
    board: BoardPhysics | null,
    riding: boolean,
  ): void {
    for (const wave of waves.waves) {
      if (wave.peel > 0 && wave.amp > 0.12) {
        this.emitBreakingWave(dt, waves, wave, cameraPosition);
      }
    }
    if (board) {
      this.emitBoardSpray(dt, board, riding);
    }
    this.simulate(dt);
    this.updateRain(dt, time);
  }

  clear(): void {
    for (let i = 0; i < this.capacity; i++) {
      const offset = i * PARTICLE_STRIDE;
      this.particles[offset + AGE] = this.particles[offset + LIFE];
    }
  }

  dispose(): void {
    this.geometry.dispose();
    this.mesh.material.dispose();
    this.uniforms.uTex.value.dispose();
    this.rain.geometry.dispose();
    this.rain.material.dispose();
  }

  private createSprayMesh(): Mesh<InstancedBufferGeometry, ShaderMaterial> {
    const material = new ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: SPRAY_VERTEX_SHADER,
      fragmentShader: SPRAY_FRAGMENT_SHADER,
    });
    const mesh = new Mesh(new InstancedBufferGeometry(), material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    return mesh;
  }

  private createSprayGeometry(): InstancedBufferGeometry {
    const corners = new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]);
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(corners, 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.setAttribute('aPos', this.placements);
    geometry.setAttribute('aMix', this.appearances);
    geometry.instanceCount = 0;
    return geometry;
  }

  private takeEmissionCount(key: string, rate: number, dt: number): number {
    const pending = (this.emissionRemainders.get(key) ?? 0) + rate * this.emissionScale * dt;
    const count = Math.floor(pending);
    this.emissionRemainders.set(key, pending - count);
    return Math.min(count, MAX_EMITTED_PER_FRAME);
  }

  private emitBreakingWave(dt: number, waves: WaveField, wave: Wave, cameraPosition: Vector3): void {
    this.emitPeelingSide(dt, waves, wave, -1, cameraPosition);
    this.emitPeelingSide(dt, waves, wave, 1, cameraPosition);
    this.emitWhitewater(dt, waves, wave, cameraPosition);
  }

  private emitPeelingSide(dt: number, waves: WaveField, wave: Wave, side: number, cameraPosition: Vector3): void {
    const lipX = this.peelPositionX(wave, side, 2.5);
    if (lipX === null) {
      return;
    }
    const proximity = Math.max(0, 1 - Math.hypot(lipX - cameraPosition.x, wave.z - cameraPosition.z) / 170);
    if (proximity <= 0) {
      return;
    }
    const sizeScale = 0.7 + wave.H * 0.28;
    this.emitLipMist(dt, waves, wave, side, proximity, sizeScale);
    this.emitLipImpact(dt, waves, wave, side, proximity, sizeScale);
  }

  private peelPositionX(wave: Wave, side: number, phase: number): number | null {
    const peeled = wave.peel - phase * wave.H;
    if (peeled <= 0) {
      return null;
    }
    return wave.xPeak + side * Math.sqrt((peeled + 3) * (peeled + 3) - 9);
  }

  private emitLipMist(
    dt: number,
    waves: WaveField,
    wave: Wave,
    side: number,
    proximity: number,
    sizeScale: number,
  ): void {
    const count = this.takeEmissionCount(`l${wave.id}${side}`, proximity * (50 + this.wind * 9), dt);
    for (let i = 0; i < count; i++) {
      const x = this.peelPositionX(wave, side, randomUpTo(5, 0.4));
      if (x === null) {
        continue;
      }
      waves.profile(wave, x, SEG.crest + Math.random() * (SEG.tip - SEG.crest), this.profilePoint);
      this.spawn(
        x,
        this.profilePoint[1] + 0.05,
        this.profilePoint[0],
        randomSigned(0.8),
        randomUpTo(1.8, 0.4),
        wave.c * 0.55 - this.wind * 0.18,
        randomUpTo(1.4, 0.6),
        0.22 * sizeScale,
        randomUpTo(1.5, 0.7) * sizeScale,
        randomUpTo(0.2, 0.07),
        3.2,
        1,
        true,
      );
    }
  }

  private emitLipImpact(
    dt: number,
    waves: WaveField,
    wave: Wave,
    side: number,
    proximity: number,
    sizeScale: number,
  ): void {
    const count = this.takeEmissionCount(`i${wave.id}${side}`, proximity * 95 * sizeScale, dt);
    for (let i = 0; i < count; i++) {
      const x = this.peelPositionX(wave, side, randomUpTo(7.5, 3));
      if (x === null) {
        continue;
      }
      waves.profile(wave, x, SEG.tip + 3, this.profilePoint);
      const isCloud = Math.random() < 0.45;
      this.spawn(
        x + randomSigned(0.4),
        Math.max(0.15, this.profilePoint[1] * 0.35),
        this.profilePoint[0] + randomUpTo(0.5),
        randomSigned(1.6) + side * 0.8,
        randomUpTo(5.2, 1.6) * Math.sqrt(sizeScale),
        wave.c * 0.85 + randomUpTo(2.2),
        randomUpTo(1.2, 0.5),
        isCloud ? 0.4 * sizeScale : 0.14,
        isCloud ? 1.9 * sizeScale : 0.5,
        isCloud ? 0.24 : 0.85,
        GRAVITY,
        isCloud ? 1.4 : 0.3,
        isCloud,
      );
    }
  }

  private emitWhitewater(dt: number, waves: WaveField, wave: Wave, cameraPosition: Vector3): void {
    const span = wave.peel + 3;
    const count = this.takeEmissionCount(`b${wave.id}`, Math.min(160, span * 3) * wave.amp, dt);
    for (let i = 0; i < count; i++) {
      const x = wave.xPeak + randomSigned(Math.min(span, 90));
      const phase = WaveField.phase(wave, x);
      if (phase < 7) {
        continue;
      }
      if (Math.hypot(x - cameraPosition.x, wave.z - cameraPosition.z) > 150) {
        continue;
      }
      waves.profile(wave, x, SEG.roof + randomUpTo(24), this.profilePoint);
      const fade = Math.max(0.25, 1 - (phase - 7) / 40);
      const isCloud = Math.random() < 0.5;
      this.spawn(
        x,
        this.profilePoint[1] + 0.1,
        this.profilePoint[0],
        randomSigned(1.1),
        randomUpTo(3.2, 0.8) * fade,
        wave.c * randomUpTo(1.15, 0.8),
        randomUpTo(1, 0.45),
        isCloud ? 0.35 : 0.13,
        isCloud ? 1.4 : 0.42,
        (isCloud ? 0.2 : 0.8) * fade,
        GRAVITY,
        0.9,
        isCloud,
      );
    }
  }

  private emitBoardSpray(dt: number, board: BoardPhysics, riding: boolean): void {
    const { speed, wet, yawRate, slip } = board.tel;
    if (wet < 0.03 || speed < 2.2) {
      return;
    }
    this.boardForward.set(0, 0, 1).applyQuaternion(board.rotation);
    this.boardSide.set(1, 0, 0).applyQuaternion(board.rotation);
    const turn = Math.min(1.6, Math.abs(yawRate) * 0.42 + slip * 0.22);
    const rate = riding ? speed * speed * (0.7 + 2.8 * turn * turn) : speed * 7;
    const buriedRailSide = Math.sign(yawRate) || 1;
    const count = this.takeEmissionCount('board', rate, dt);
    for (let i = 0; i < count; i++) {
      this.spawnBoardDroplet(board, speed, turn, buriedRailSide);
    }
  }

  private spawnBoardDroplet(board: BoardPhysics, speed: number, turn: number, buriedRailSide: number): void {
    const along = randomUpTo(0.35, -0.9);
    const isCloud = Math.random() < 0.25;
    const sprayRailSide = turn > 0.25 ? -buriedRailSide : randomSide();
    this.emitter
      .copy(board.position)
      .addScaledVector(this.boardForward, along)
      .addScaledVector(this.boardSide, sprayRailSide * 0.22);
    const throwSpeed = randomUpTo(1, 0.3) * speed * (0.12 + 0.34 * turn);
    const cloudGrowth = Math.min(1, speed / 14);
    this.spawn(
      this.emitter.x,
      this.emitter.y - 0.02,
      this.emitter.z,
      board.velocity.x * 0.45 + this.boardSide.x * sprayRailSide * throwSpeed + randomSigned(0.4),
      board.velocity.y * 0.4 + randomUpTo(1, 0.3) * speed * (0.08 + 0.3 * turn),
      board.velocity.z * 0.45 + this.boardSide.z * sprayRailSide * throwSpeed + randomSigned(0.4),
      randomUpTo(1.3, 0.45),
      isCloud ? 0.18 : 0.1,
      isCloud ? 0.35 + (0.2 + 0.5 * turn) * cloudGrowth : 0.34 + 0.2 * turn,
      isCloud ? 0.07 + 0.07 * turn : 0.85,
      GRAVITY,
      isCloud ? 1.6 : 0.35,
      isCloud,
    );
  }

  private simulate(dt: number): void {
    const particles = this.particles;
    let visibleCount = 0;
    for (let i = 0; i < this.capacity; i++) {
      const offset = i * PARTICLE_STRIDE;
      if (particles[offset + AGE] >= particles[offset + LIFE]) {
        continue;
      }
      particles[offset + AGE] += dt;
      const progress = particles[offset + AGE] / particles[offset + LIFE];
      if (progress >= 1) {
        particles[offset + AGE] = particles[offset + LIFE];
        continue;
      }
      this.moveParticle(offset, dt);
      this.writeInstance(visibleCount, i, offset, progress);
      visibleCount++;
    }
    this.uploadInstances(visibleCount);
  }

  private moveParticle(offset: number, dt: number): void {
    const particles = this.particles;
    const damping = Math.exp(-particles[offset + DRAG] * dt);
    particles[offset + VELOCITY_X] *= damping;
    particles[offset + VELOCITY_Y] =
      particles[offset + VELOCITY_Y] * damping - particles[offset + FALL_ACCELERATION] * dt;
    particles[offset + VELOCITY_Z] = particles[offset + VELOCITY_Z] * damping + (1 - damping) * this.wind * 0.15;
    particles[offset + POSITION_X] += particles[offset + VELOCITY_X] * dt;
    particles[offset + POSITION_Y] += particles[offset + VELOCITY_Y] * dt;
    particles[offset + POSITION_Z] += particles[offset + VELOCITY_Z] * dt;
  }

  private writeInstance(instance: number, slot: number, offset: number, progress: number): void {
    const particles = this.particles;
    const placements = this.placements.array as Float32Array;
    const appearances = this.appearances.array as Float32Array;
    const placement = instance * 4;
    const appearance = instance * APPEARANCE_SIZE;
    const startSize = particles[offset + START_SIZE];
    const endSize = particles[offset + END_SIZE];
    const fade = Math.min(1, progress * 9) * (1 - progress) * (1.4 - 0.4 * progress);
    placements[placement] = particles[offset + POSITION_X];
    placements[placement + 1] = particles[offset + POSITION_Y];
    placements[placement + 2] = particles[offset + POSITION_Z];
    placements[placement + 3] = startSize + (endSize - startSize) * Math.sqrt(progress);
    appearances[appearance] = particles[offset + ALPHA] * fade;
    appearances[appearance + 1] = (slot * 0.61803) % 1;
    appearances[appearance + 2] = progress * ((slot % 7) - 3) * 0.25;
    appearances[appearance + 3] = particles[offset + MIST];
  }

  private uploadInstances(count: number): void {
    this.geometry.instanceCount = count;
    this.placements.clearUpdateRanges();
    this.placements.addUpdateRange(0, count * 4);
    this.placements.needsUpdate = true;
    this.appearances.clearUpdateRanges();
    this.appearances.addUpdateRange(0, count * APPEARANCE_SIZE);
    this.appearances.needsUpdate = true;
  }

  private updateRain(dt: number, time: number): void {
    const { uTime, uWind, uAlpha } = this.rain.material.uniforms;
    uTime.value = time;
    uWind.value = this.wind;
    uAlpha.value += (this.rainAmount - uAlpha.value) * Math.min(1, dt);
    this.rain.visible = uAlpha.value > 0.02;
  }
}

function createRain(skyColor: Vector3): LineSegments<BufferGeometry, ShaderMaterial> {
  const positions = new Float32Array(RAIN_DROPS * 6);
  for (let i = 0; i < RAIN_DROPS; i++) {
    const x = Math.random();
    const y = Math.random();
    const z = Math.random();
    positions.set([x, y, z, x, y, z + 2], i * 6);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uAlpha: { value: 0 },
      uWind: { value: 5 },
      uSky: { value: skyColor },
    },
    vertexShader: RAIN_VERTEX_SHADER,
    fragmentShader: RAIN_FRAGMENT_SHADER,
  });
  const rain = new LineSegments(geometry, material);
  rain.frustumCulled = false;
  rain.renderOrder = 5;
  rain.visible = false;
  return rain;
}

function createSpriteAtlas(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = SPRITE_SIZE;
  canvas.height = SPRITE_SIZE;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#000';
  context.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  context.globalCompositeOperation = 'lighter';
  for (const centerX of [64, 192]) {
    drawMist(context, centerX, 64);
    drawDroplets(context, centerX, 192);
  }
  return new CanvasTexture(canvas);
}

function drawMist(context: CanvasRenderingContext2D, centerX: number, centerY: number): void {
  for (let i = 0; i < 34; i++) {
    const angle = randomUpTo(6.28);
    const distance = Math.random() * 34;
    const x = centerX + Math.cos(angle) * distance;
    const y = centerY + Math.sin(angle) * distance;
    drawSoftDot(context, x, y, randomUpTo(24, 7), 0.13);
  }
}

function drawDroplets(context: CanvasRenderingContext2D, centerX: number, centerY: number): void {
  for (let i = 0; i < 34; i++) {
    const angle = randomUpTo(6.28);
    const distance = Math.pow(Math.random(), 0.8) * 56;
    const x = centerX + Math.cos(angle) * distance;
    const y = centerY + Math.sin(angle) * distance;
    drawSoftDot(context, x, y, 1.8 + Math.pow(Math.random(), 5) * 5, randomUpTo(1, 0.45));
  }
}

function drawSoftDot(context: CanvasRenderingContext2D, x: number, y: number, radius: number, alpha: number): void {
  const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, `rgba(255,255,255,${alpha})`);
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.beginPath();
  context.arc(x, y, radius, 0, 7);
  context.fill();
}
