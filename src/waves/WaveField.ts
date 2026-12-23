import { createRandom } from '../core/random';
import { BACK, FRONT, K_MAX, K_MIN, NK, NS, PROFILE, SEG, kToRow } from './WaveProfile';

type GerstnerComponent = readonly [
  directionAngle: number,
  wavelength: number,
  amplitude: number,
  phase: number,
  steepness: number,
];

export const NW = 6;
export const GERSTNER: readonly GerstnerComponent[] = [
  [0.1, 41, 0.11, 0.0, 0.55],
  [-0.32, 26, 0.075, 1.7, 0.6],
  [0.48, 16.5, 0.052, 4.1, 0.65],
  [-0.85, 10.2, 0.034, 2.9, 0.7],
  [0.95, 6.3, 0.021, 5.2, 0.75],
  [-1.45, 4.1, 0.0135, 0.8, 0.8],
  [0.2, 2.7, 0.009, 3.3, 0.8],
];

const GRAVITY = 9.81;
const SPAWN_Z = -760;
const LINEUP_LIMIT_Z = -120;
const SLOPE_STEP = 0.35;
const HEAVE_TIME_STEP = 0.05;
const CROSS_WAVE_STEP = 0.6;
const PROFILE_CHANNELS = 4;
const ROW_STRIDE = NS * PROFILE_CHANNELS;

const GERSTNER_WAVENUMBER = GERSTNER.map((g) => (2 * Math.PI) / g[1]);
const GERSTNER_FREQUENCY = GERSTNER_WAVENUMBER.map((k) => Math.sqrt(GRAVITY * k));
const GERSTNER_DIR_X = GERSTNER.map((g) => Math.sin(g[0]));
const GERSTNER_DIR_Z = GERSTNER.map((g) => Math.cos(g[0]));

const clamp = (x: number, min: number, max: number) => (x < min ? min : x > max ? max : x);

const smooth = (from: number, to: number, x: number) => {
  const t = clamp((x - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

const bend = (x: number) => 3.2 * Math.sin(x * 0.013) + 1.4 * Math.sin(x * 0.031 + 2);

const shoreAtt = (z: number) => clamp(-z / 70, 0, 1);

const swash = (x: number, z: number, t: number) =>
  0.26 * Math.exp(-(z * z) / 900) * (Math.sin(t * 0.55 + x * 0.011) + 0.45 * Math.sin(t * 0.93 + x * 0.027 + 1.3));

export interface Wave {
  id: number;
  H: number;
  c: number;
  vp: number;
  z: number;
  xPeak: number;
  peel: number;
  stage: 0 | 1 | 2;
  age: number;
  amp: number;
  locked: boolean;
  seed: number;
}

export class SurfaceSample {
  dist = 0;
  nx = 0;
  ny = 1;
  nz = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  foam = 0;
  k = K_MIN;
  s = NS - 1;
  rel = 0;
  wave: Wave | null = null;
}

export interface SeaState {
  waveHeight: number;
  chop: number;
  peel: number;
  period: number;
}

export class WaveField {
  time = 0;
  waves: Wave[] = [];
  sea: SeaState = { waveHeight: 2.2, chop: 1, peel: 0.85, period: 17 };
  riding = false;
  pacing = 1;
  pocket = -1;
  focusX = 0;
  focusZ = -330;

  private nextId = 1;
  private sinceSet = 0;
  private rng = createRandom(20261);
  private readonly ambientOffset = new Float64Array(3);
  private readonly pointA = new Float64Array(PROFILE_CHANNELS);
  private readonly pointB = new Float64Array(PROFILE_CHANNELS);
  private readonly pointC = new Float64Array(PROFILE_CHANNELS);
  private readonly rest = { x: 0, y: 0, z: 0, influence: 0, foam: 0, column: NS - 1 };
  private readonly ambientMotion = { slopeX: 0, slopeZ: 0, heave: 0 };
  private readonly faceTangent = { y: 0, z: 0 };

  static phase(w: Wave, x: number): number {
    const dx = x - w.xPeak;
    const distance = Math.sqrt(dx * dx + 9) - 3;
    return clamp((w.peel - distance - Math.max(0, distance - 210) * 0.4) / w.H, K_MIN, K_MAX);
  }

  static heightAt(w: Wave, x: number): number {
    const dx = (x - w.xPeak) / 190;
    return w.H * w.amp * (0.55 + 0.45 * Math.exp(-dx * dx));
  }

  reset(px: number, pz: number, lead = 14): void {
    this.waves = [];
    this.sinceSet = 0;
    for (let i = 0; i < NW - 1; i++) {
      const w = this.make();
      w.z = pz - w.c * (lead + i * this.sea.period);
      if (w.z < SPAWN_Z) break;
      this.waves.push(w);
    }
    this.update(0, px, pz);
  }

  update(dt: number, px: number, pz: number): void {
    this.time += dt;
    let lastZ = Infinity;
    for (const w of this.waves) {
      this.advanceWave(w, dt, px, pz);
      lastZ = Math.min(lastZ, w.z);
    }
    this.waves = this.waves.filter((w) => w.z < 8);
    this.spawnIfDue(lastZ);
  }

  waveAt(x: number, z: number): Wave | null {
    const straightZ = z - bend(x);
    for (const w of this.waves) {
      if (straightZ > w.z - BACK * w.H && straightZ < w.z + FRONT * w.H) return w;
    }
    return null;
  }

  profile(w: Wave, x: number, s: number, o: Float64Array): void {
    const row = kToRow(WaveField.phase(w, x));
    const row0 = Math.min(Math.floor(row), NK - 2);
    const rowFraction = row - row0;
    const column0 = Math.min(Math.floor(s), NS - 2);
    const columnFraction = s - column0;
    const a = (row0 * NS + column0) * PROFILE_CHANNELS;
    const b = a + ROW_STRIDE;
    for (let j = 0; j < PROFILE_CHANNELS; j++) {
      const p = PROFILE[a + j] + (PROFILE[a + 4 + j] - PROFILE[a + j]) * columnFraction;
      const q = PROFILE[b + j] + (PROFILE[b + 4 + j] - PROFILE[b + j]) * columnFraction;
      o[j] = p + (q - p) * rowFraction;
    }
    o[0] = w.z + bend(x) + o[0] * w.H;
    o[1] *= WaveField.heightAt(w, x);
  }

  sample(x: number, y: number, z: number, out: SurfaceSample): SurfaceSample {
    const w = this.waveAt(x, z);
    this.locateRestPoint(x, y, z, w);
    this.measureAmbientMotion(z);
    out.foam = this.rest.foam;
    if (!w) {
      this.writeOpenWater(out);
      return out;
    }
    this.writeWaveSurface(w, out);
    this.writeWaveFlow(w, out);
    return out;
  }

  height(x: number, z: number): number {
    const w = this.waveAt(x, z);
    let base = 0;
    let influence = 0;
    if (w) {
      base = this.waveHeightAbove(w, x, z);
      influence = clamp(base / (0.5 * w.H), 0, 1);
    }
    const scale = this.ambientScale(z, influence);
    const offset = this.ambient(x, z, scale);
    return base + this.ambient(x - offset[0], z - offset[2], scale)[1] + swash(x, z, this.time);
  }

  frontZ(w: Wave, x: number, y: number): number | null {
    const point = this.pointA;
    let z = -Infinity;
    for (let s = SEG.crest - 24; s < NS; s += 2) {
      this.profile(w, x, s, point);
      if (point[1] > y && point[0] > z) z = point[0];
    }
    return z === -Infinity ? null : z;
  }

  tubeCentre(w: Wave, x: number): { y: number; z: number } | null {
    const k = WaveField.phase(w, x);
    if (k < 0.8 || k > 6.5) return null;
    const point = this.pointA;
    this.profile(w, x, SEG.tip, point);
    const tipZ = point[0];
    let faceZ = Infinity;
    let roof = 0;
    let floor = Infinity;
    for (let s = SEG.tip + 2; s < NS; s += 2) {
      this.profile(w, x, s, point);
      const z = point[0];
      const y = point[1];
      if (z < faceZ) faceZ = z;
      if (z < tipZ && s < SEG.roof + 6) roof = Math.max(roof, y);
      if (z < tipZ && s > SEG.bottom - 12) floor = Math.min(floor, y);
    }
    if (floor === Infinity || roof - floor < 0.8) return null;
    return { y: floor + (roof - floor) * 0.5, z: faceZ + (tipZ - faceZ) * 0.55 };
  }

  lipQuery(x: number, y: number, z: number): { covered: boolean; hit: boolean; roof: number; k: number } {
    const w = this.waveAt(x, z);
    const result = { covered: false, hit: false, roof: Infinity, k: K_MIN };
    if (!w) return result;
    result.k = WaveField.phase(w, x);
    if (result.k < 0.6 || result.k > 9) return result;
    const point = this.pointA;
    let inner = -1;
    let outer = -1;
    for (let s = SEG.crest; s <= SEG.roof; s++) {
      this.profile(w, x, s, point);
      const startZ = point[0];
      const startY = point[1];
      this.profile(w, x, s + 1, point);
      const minZ = Math.min(startZ, point[0]);
      const maxZ = Math.max(startZ, point[0]);
      if (z >= minZ && z <= maxZ && maxZ - minZ > 1e-5) {
        const lipY = startY + ((z - startZ) / (point[0] - startZ)) * (point[1] - startY);
        if (s < SEG.tip) outer = Math.max(outer, lipY);
        else inner = Math.max(inner, lipY);
      }
    }
    if (outer < 0 || inner < 0) return result;
    result.roof = inner;
    result.hit = y > inner - 0.02 && y < outer + 0.12;
    this.profile(w, x, SEG.tip, point);
    result.covered = y < inner && point[0] > z + 0.15 && point[1] < y + 0.35;
    return result;
  }

  private make(): Wave {
    const random = this.rng;
    const isSetWave = this.sinceSet++ % 3 === 1;
    const H = this.sea.waveHeight * (isSetWave ? 1.04 + random() * 0.08 : 0.9 + random() * 0.1);
    const c = 4.35 * Math.sqrt(H);
    return {
      id: this.nextId++,
      H,
      c,
      vp: c * this.sea.peel * (0.92 + random() * 0.16),
      z: SPAWN_Z,
      xPeak: (random() - 0.5) * 60,
      peel: -70,
      stage: 0,
      age: 0,
      amp: 0.5,
      locked: false,
      seed: random() * 100,
    };
  }

  private spawnIfDue(lastZ: number): void {
    if (this.waves.length >= NW) return;
    const spacing = 5 * Math.sqrt(this.sea.waveHeight) * this.sea.period;
    if (lastZ === Infinity || lastZ > SPAWN_Z + spacing) this.waves.push(this.make());
  }

  private advanceWave(w: Wave, dt: number, px: number, pz: number): void {
    w.z += w.c * dt;
    const ahead = (pz - bend(px) - w.z) / w.H;
    if (!w.locked && w.z > pz - 130) this.lockPeak(w, px);
    if (w.stage < 2) this.advanceUnbroken(w, dt, px, ahead, pz < LINEUP_LIMIT_Z);
    else this.advanceBreaking(w, dt, px, ahead);
    w.amp = (0.5 + 0.5 * smooth(-680, -400, w.z)) * (1 - smooth(-85, 6, w.z));
  }

  private lockPeak(w: Wave, px: number): void {
    const random = this.rng;
    w.locked = true;
    w.xPeak = px + (random() < 0.5 ? -1 : 1) * (3 + random() * 9);
  }

  private advanceUnbroken(w: Wave, dt: number, px: number, ahead: number, atLineup: boolean): void {
    if (w.stage === 0 && atLineup && ahead > 0 && ahead < 7.5) {
      w.stage = 1;
      w.peel = Math.max(w.peel, Math.abs(px - w.xPeak) - 8 * w.H);
    }
    if (w.stage === 1) {
      this.steepen(w, dt, px, ahead);
    } else if ((!atLineup || ahead < 0) && w.z > -345) {
      w.stage = 2;
      w.peel = Math.max(w.peel, -8 * w.H);
    }
  }

  private steepen(w: Wave, dt: number, px: number, ahead: number): void {
    w.age += dt;
    const dx = px - w.xPeak;
    const peakDistance = Math.sqrt(dx * dx + 9) - 3;
    const targetPhase = Math.max(-2.6 - 1.1 * Math.max(0, ahead - 1.25), -8 + Math.max(0, w.age - 6) * 2);
    const targetPeel = peakDistance + w.H * targetPhase;
    const minChange = dt === 0 ? -99 : 0;
    const maxChange = dt === 0 ? 99 : w.vp * 2.2 * dt;
    w.peel += clamp(targetPeel - w.peel, minChange, maxChange);
    if (ahead < 1.25 || w.age > 9 || peakDistance > 40) w.stage = 2;
  }

  private advanceBreaking(w: Wave, dt: number, px: number, ahead: number): void {
    let pace = 1;
    if (this.riding && ahead > -1.5 && ahead < 6) {
      pace = clamp(1 + 0.3 * (this.pocket - WaveField.phase(w, px)) * this.pacing, 0.6, 1.9);
    }
    w.peel += w.vp * pace * dt;
  }

  private ambientScale(z: number, influence: number): number {
    return shoreAtt(z) * this.sea.chop * (1 - 0.72 * influence);
  }

  private ambient(x: number, z: number, scale: number, time = this.time): Float64Array {
    let offsetX = 0;
    let offsetY = 0;
    let offsetZ = 0;
    const focusDistance = Math.hypot(x - this.focusX, z - this.focusZ);
    const nearFade = 1 - smooth(60, 150, focusDistance);
    for (let i = 0; i < GERSTNER.length; i++) {
      const g = GERSTNER[i];
      const amplitude = g[2] * scale * (i > 3 ? nearFade : 1);
      const theta =
        GERSTNER_WAVENUMBER[i] * (GERSTNER_DIR_X[i] * x + GERSTNER_DIR_Z[i] * z) - GERSTNER_FREQUENCY[i] * time + g[3];
      const horizontal = Math.cos(theta) * amplitude * g[4];
      offsetX += GERSTNER_DIR_X[i] * horizontal;
      offsetZ += GERSTNER_DIR_Z[i] * horizontal;
      offsetY += Math.sin(theta) * amplitude;
    }
    this.ambientOffset[0] = offsetX;
    this.ambientOffset[1] = offsetY;
    this.ambientOffset[2] = offsetZ;
    return this.ambientOffset;
  }

  private turbulence(x: number, z: number): number {
    const t = this.time;
    const coarse = Math.sin(1.9 * x + 1.3 * t) * Math.sin(1.6 * z - 2.1 * t) * 0.6;
    return coarse + Math.sin(3.7 * x - 2.3 * t + 1.7 * z) * 0.4;
  }

  private locateRestPoint(x: number, y: number, z: number, w: Wave | null): void {
    const rest = this.rest;
    const point = this.pointA;
    rest.influence = 0;
    rest.foam = 0;
    rest.column = NS - 1;
    for (let pass = 0; pass < 2; pass++) {
      this.removeAmbientOffset(x, y, z, w);
      if (!w) return;
      this.findNearestColumn(w);
      this.profile(w, rest.x, rest.column, point);
      rest.influence = clamp(point[1] / (0.5 * w.H), 0, 1);
      rest.foam = point[2];
    }
  }

  private removeAmbientOffset(x: number, y: number, z: number, w: Wave | null): void {
    const rest = this.rest;
    const scale = this.ambientScale(z, rest.influence);
    const firstGuess = this.ambient(x, z, scale);
    const offset = this.ambient(x - firstGuess[0], z - firstGuess[2], scale);
    rest.x = x - offset[0];
    rest.z = z - offset[2];
    const foamBump = w ? rest.foam * 0.09 * WaveField.heightAt(w, x) * this.turbulence(rest.x, rest.z) : 0;
    rest.y = y - offset[1] - swash(x, z, this.time) - foamBump;
  }

  private findNearestColumn(w: Wave): void {
    const rest = this.rest;
    const targetY = rest.y;
    const targetZ = rest.z;
    const row = kToRow(WaveField.phase(w, rest.x));
    const row0 = Math.min(Math.floor(row), NK - 2);
    const rowFraction = row - row0;
    const height = WaveField.heightAt(w, rest.x);
    const crestZ = w.z + bend(rest.x);
    let bestDistance = Infinity;
    let previousZ = 0;
    let previousY = 0;
    let hasPrevious = false;
    for (let s = 0; s < NS; s++) {
      if (s === SEG.tip + 1) {
        s = SEG.roof;
        hasPrevious = false;
      }
      const a = (row0 * NS + s) * PROFILE_CHANNELS;
      const b = a + ROW_STRIDE;
      const currentZ = crestZ + (PROFILE[a] + (PROFILE[b] - PROFILE[a]) * rowFraction) * w.H;
      const currentY = (PROFILE[a + 1] + (PROFILE[b + 1] - PROFILE[a + 1]) * rowFraction) * height;
      if (hasPrevious) {
        const edgeZ = currentZ - previousZ;
        const edgeY = currentY - previousY;
        const edgeLengthSq = edgeZ * edgeZ + edgeY * edgeY;
        if (edgeLengthSq > 1e-8) {
          const projection = (targetZ - previousZ) * edgeZ + (targetY - previousY) * edgeY;
          const f = clamp(projection / edgeLengthSq, 0, 1);
          const dz = targetZ - previousZ - edgeZ * f;
          const dy = targetY - previousY - edgeY * f;
          const distance = dz * dz + dy * dy;
          if (distance < bestDistance) {
            bestDistance = distance;
            rest.column = s - 1 + f;
          }
        }
      }
      previousZ = currentZ;
      previousY = currentY;
      hasPrevious = true;
    }
  }

  private measureAmbientMotion(z: number): void {
    const rest = this.rest;
    const motion = this.ambientMotion;
    const scale = this.ambientScale(z, rest.influence);
    const height = this.ambient(rest.x, rest.z, scale)[1];
    motion.slopeX = (this.ambient(rest.x + SLOPE_STEP, rest.z, scale)[1] - height) / SLOPE_STEP;
    motion.slopeZ = (this.ambient(rest.x, rest.z + SLOPE_STEP, scale)[1] - height) / SLOPE_STEP;
    const laterHeight = this.ambient(rest.x, rest.z, scale, this.time + HEAVE_TIME_STEP)[1];
    motion.heave = (laterHeight - height) / HEAVE_TIME_STEP;
  }

  private writeOpenWater(out: SurfaceSample): void {
    const { slopeX, slopeZ, heave } = this.ambientMotion;
    const inverseLength = 1 / Math.hypot(slopeX, 1, slopeZ);
    out.dist = this.rest.y * inverseLength;
    out.nx = -slopeX * inverseLength;
    out.ny = inverseLength;
    out.nz = -slopeZ * inverseLength;
    out.vx = 0;
    out.vy = heave;
    out.vz = 0;
    out.k = K_MIN;
    out.s = NS - 1;
    out.rel = 0;
    out.wave = null;
  }

  private writeWaveSurface(w: Wave, out: SurfaceSample): void {
    const { x, y, z, column } = this.rest;
    const { slopeX, slopeZ } = this.ambientMotion;
    const tangent = this.faceTangent;
    const point = this.pointA;
    const before = this.pointB;
    const after = this.pointC;

    this.profile(w, x, column, point);
    this.profile(w, x, Math.max(0, column - 1), before);
    this.profile(w, x, Math.min(NS - 1, column + 1), after);
    const tangentZ = after[0] - before[0];
    const tangentY = after[1] - before[1];
    const tangentLength = Math.hypot(tangentZ, tangentY) || 1;
    tangent.z = tangentZ / tangentLength;
    tangent.y = tangentY / tangentLength;

    this.profile(w, x + CROSS_WAVE_STEP, column, before);
    this.profile(w, x - CROSS_WAVE_STEP, column, after);
    const acrossX = 1.2;
    const acrossY = before[1] - after[1];
    const acrossZ = before[0] - after[0];

    let nx = tangent.y * acrossZ - tangent.z * acrossY;
    let ny = tangent.z * acrossX;
    let nz = -tangent.y * acrossX;
    let length = Math.hypot(nx, ny, nz) || 1;
    nx /= length;
    ny /= length;
    nz /= length;

    const tilt = Math.max(ny, 0.15);
    nx -= slopeX * tilt;
    nz -= slopeZ * tilt;
    length = Math.hypot(nx, ny, nz);
    nx /= length;
    ny /= length;
    nz /= length;

    out.dist = (y - point[1]) * ny + (z - point[0]) * nz;
    out.nx = nx;
    out.ny = ny;
    out.nz = nz;
    out.s = column;
    out.wave = w;
    out.rel = point[1] / w.H;
  }

  private writeWaveFlow(w: Wave, out: SurfaceSample): void {
    const { x, influence, foam } = this.rest;
    const tangent = this.faceTangent;
    const surfaceY = this.pointA[1];
    const k = WaveField.phase(w, x);
    const streamSpeed = Math.sqrt(Math.max(w.c * w.c - 2 * GRAVITY * Math.max(surfaceY, 0), 1.2));
    const bore = smooth(6, 9.5, k) * foam;
    out.k = k;
    out.vx = 0;
    out.vy = -tangent.y * streamSpeed * (1 - bore) + this.ambientMotion.heave * (1 - influence);
    out.vz = (w.c - tangent.z * streamSpeed) * (1 - bore) + w.c * 0.82 * bore;
  }

  private waveHeightAbove(w: Wave, x: number, z: number): number {
    const row = kToRow(WaveField.phase(w, x));
    const row0 = Math.min(Math.floor(row), NK - 2);
    const rowFraction = row - row0;
    const height = WaveField.heightAt(w, x);
    const profileZ = (z - w.z - bend(x)) / w.H;
    for (let s = NS - 2; s >= SEG.roof; s--) {
      const startZ = profileValue(row0, rowFraction, s, 0);
      const endZ = profileValue(row0, rowFraction, s + 1, 0);
      if (profileZ <= endZ && profileZ >= startZ) {
        return height * segmentHeight(row0, rowFraction, s, profileZ, startZ, endZ);
      }
      if (startZ > endZ) break;
    }
    for (let s = 0; s < SEG.tip; s++) {
      const startZ = profileValue(row0, rowFraction, s, 0);
      const endZ = profileValue(row0, rowFraction, s + 1, 0);
      if (profileZ >= startZ && profileZ <= endZ) {
        return height * segmentHeight(row0, rowFraction, s, profileZ, startZ, endZ);
      }
    }
    return height;
  }
}

function profileValue(row0: number, rowFraction: number, column: number, channel: number): number {
  const index = (row0 * NS + column) * PROFILE_CHANNELS + channel;
  return PROFILE[index] + (PROFILE[index + ROW_STRIDE] - PROFILE[index]) * rowFraction;
}

function segmentHeight(
  row0: number,
  rowFraction: number,
  column: number,
  z: number,
  startZ: number,
  endZ: number,
): number {
  const startY = profileValue(row0, rowFraction, column, 1);
  const endY = profileValue(row0, rowFraction, column + 1, 1);
  return startY + ((z - startZ) / (endZ - startZ || 1)) * (endY - startY);
}
