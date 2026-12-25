import { Matrix4, Quaternion, Vector3 } from 'three';
import { paddlePose } from '../character/paddlePose';
import {
  blendPose,
  clonePose,
  copyPose,
  CROUCH,
  LEAN_LEFT,
  LEAN_RIGHT,
  SIT,
  STANCE,
  type Pose,
} from '../character/poses';
import { BOARD_IDS, type BoardId } from '../core/gear';
import { approach, clamp, wrapAngle } from '../core/math';
import { createRandom } from '../core/random';
import type { WakeHull } from '../effects/Wake';
import { LINEUP_Z, SurfaceSample, WaveField, type Wave } from '../waves/WaveField';
import { COAST_REACH } from '../world/terrainShape';
import { randomLook, type Look } from './looks';
import type { FigureKind, Role, Surroundings } from './Role';

type Phase = 'waiting' | 'paddling' | 'riding' | 'returning';

interface Home {
  x: number;
  z: number;
}

const TO_SEA = Math.PI;
const SPACING = 55;
const REST_DISTANCE = 170;
const SPREAD = { along: 34, nearest: 10, depth: 18 };
const RAIN_TOLERANCE = 0.8;
const DRIFT = { rate: 0.4, room: 5 };
const PADDLE = { towardsWave: 2.8, home: 3.6, turnRate: 2.4, giveUpAfter: 9 };
const CATCH = { from: 9, to: 24, nearestPeak: 13, farthestPeak: 52, slope: 0.2 };
const RIDE = {
  phase: -1.5,
  phaseSwing: 0.55,
  height: 0.42,
  heightSwing: 0.13,
  fastest: 9.5,
  response: 1.3,
  standsFrom: -5.5,
  shallowest: -95,
  caughtBy: 1.7,
  longest: 24,
  room: 9,
};
const DUCK = { phase: -0.6, foam: 0.25, depth: 1.5 };
const BANK_PER_TURN = 0.3;
const TILT = 0.85;

const WATER_NORMAL = new Vector3();
const FORWARD = new Vector3();
const SIDEWAYS = new Vector3();
const BASIS = new Matrix4();
const TURN = new Quaternion();
const BANK = new Quaternion();

const takenShoulders = new WeakMap<Wave, Set<number>>();

function claimShoulder(wave: Wave, side: number): boolean {
  const taken = takenShoulders.get(wave) ?? new Set();
  if (taken.has(side)) return false;
  takenShoulders.set(wave, taken.add(side));
  return true;
}

export class LineupSurfer implements Role {
  readonly rainTolerance = RAIN_TOLERANCE;
  readonly position = new Vector3();
  readonly rotation = new Quaternion();
  private readonly hull: WakeHull = {
    position: this.position,
    rotation: this.rotation,
    beam: 0.04,
    tel: { speed: 0, wet: 1, yawRate: 0 },
  };

  private phase: Phase = 'waiting';
  private phaseTime = 0;
  private wave: Wave | null = null;
  private side = 1;
  private heading = TO_SEA;
  private offsetFromWave = 0;
  private lean = 0;
  private stroke = 0;
  private sitting = 1;
  private standing = 0;
  private ducking = 0;
  private readonly up = new Vector3(0, 1, 0);
  private readonly surface = new SurfaceSample();
  private readonly velocity = new Vector3();
  private readonly riding = clonePose(STANCE);

  constructor(
    private readonly home: Home,
    readonly look: Look,
    readonly board: BoardId,
    private readonly timeOffset: number,
  ) {
    this.goHome();
  }

  get isBusy(): boolean {
    return this.phase !== 'waiting';
  }

  get figure(): FigureKind {
    return this.standing > 0.5 ? 'surfing' : 'onBoard';
  }

  get wake(): WakeHull | null {
    return this.phase === 'riding' && this.standing > 0.3 ? this.hull : null;
  }

  update(dt: number, around: Surroundings): void {
    if (Math.abs(this.home.x - around.player.x) > REST_DISTANCE) {
      if (this.isBusy) this.goHome();
      return;
    }
    this.phaseTime += dt;
    if (this.phase === 'waiting') this.wait(dt, around);
    else if (this.phase === 'paddling') this.paddleForWave(dt, around);
    else if (this.phase === 'riding') this.ride(dt, around);
    else this.paddleHome(dt, around);
    this.changeStance(dt);
    this.face(dt);
  }

  animate(target: Pose, time: number): void {
    const now = time + this.timeOffset;
    paddlePose(target, this.stroke, 1 - this.sitting);
    blendPose(target, SIT, this.sitting);
    target.headYaw += Math.sin(now * 0.37) * 0.4 * this.sitting;
    if (this.standing < 0.01) return;
    const pose = this.riding;
    copyPose(pose, STANCE);
    blendPose(pose, this.lean < 0 ? LEAN_LEFT : LEAN_RIGHT, Math.min(1, Math.abs(this.lean)));
    blendPose(pose, CROUCH, 0.35 + 0.25 * Math.sin(now * 1.7));
    pose.leftHand[1] += 0.06 * Math.sin(now * 2.3);
    pose.rightHand[1] += 0.06 * Math.sin(now * 2.9 + 1);
    blendPose(target, pose, this.standing);
  }

  private goHome(): void {
    this.position.set(this.home.x, 0, this.home.z);
    this.heading = TO_SEA;
    this.wave = null;
    this.standing = 0;
    this.enter('waiting');
  }

  private enter(phase: Phase): void {
    this.phase = phase;
    this.phaseTime = 0;
  }

  private wait(dt: number, around: Surroundings): void {
    const { home, position } = this;
    position.x += (home.x - position.x) * approach(DRIFT.rate, dt);
    position.z += (home.z - position.z) * approach(DRIFT.rate, dt);
    this.turnTowards(TO_SEA, dt);
    this.makeRoom(dt, around);
    this.floatOn(dt, around.waves);
    const wave = around.waves.waves.find((candidate) => this.canCatch(candidate));
    if (!wave) return;
    const side = Math.sign(position.x - wave.xPeak);
    if (!claimShoulder(wave, side)) return;
    this.wave = wave;
    this.side = side;
    this.enter('paddling');
  }

  private canCatch(wave: Wave): boolean {
    const { x, z } = this.position;
    const ahead = WaveField.metresAhead(wave, x, z);
    const fromPeak = Math.abs(x - wave.xPeak);
    const isInReach = ahead > CATCH.from && ahead < CATCH.to;
    return wave.locked && isInReach && fromPeak > CATCH.nearestPeak && fromPeak < CATCH.farthestPeak;
  }

  private paddleForWave(dt: number, around: Surroundings): void {
    const { position, wave } = this;
    this.turnTowards(0, dt);
    this.moveAhead(PADDLE.towardsWave * Math.max(0, Math.cos(this.heading)), dt);
    this.makeRoom(dt, around);
    this.floatOn(dt, around.waves);
    if (!wave || this.phaseTime > PADDLE.giveUpAfter) {
      this.enter('returning');
      return;
    }
    const isLifted = this.surface.wave === wave && this.surface.rel > CATCH.slope;
    if (!isLifted) return;
    this.offsetFromWave = position.z - wave.z;
    this.enter('riding');
  }

  private ride(dt: number, around: Surroundings): void {
    const { position, velocity, wave } = this;
    if (!wave || this.mustPullOut(wave, around)) {
      this.pullOut();
      return;
    }
    if (dt <= 0) return;
    const time = this.phaseTime + this.timeOffset;
    const lastX = position.x;
    const lastZ = position.z;
    const wantedPhase = RIDE.phase + RIDE.phaseSwing * Math.sin(time * 1.15);
    const sideways = (this.lineX(wave, wantedPhase) - position.x) * this.side * RIDE.response;
    position.x += this.side * clamp(sideways, 0.6, RIDE.fastest) * dt;

    const faceHeight = RIDE.height + RIDE.heightSwing * Math.sin(time * 1.15 + 1.2);
    const faceZ = around.waves.frontZ(wave, position.x, faceHeight * WaveField.heightAt(wave, position.x));
    if (faceZ !== null) this.offsetFromWave += (faceZ - wave.z - this.offsetFromWave) * approach(2.2, dt);
    position.z = wave.z + this.offsetFromWave;
    velocity.set((position.x - lastX) / dt, 0, (position.z - lastZ) / dt);
    this.hull.tel.speed = velocity.length();
    this.turnTowards(Math.atan2(velocity.x, velocity.z), dt);
    this.floatOn(dt, around.waves);
    if (faceZ === null) this.pullOut();
  }

  private lineX(wave: Wave, phase: number): number {
    const fromPeak = Math.max(0, wave.peel - phase * wave.H) + 3;
    return wave.xPeak + this.side * Math.sqrt(Math.max(0, fromPeak * fromPeak - 9));
  }

  private mustPullOut(wave: Wave, { isPlayerRiding, player, waves }: Surroundings): boolean {
    const { x, z } = this.position;
    const isWaveGone = wave.z > RIDE.shallowest || !waves.waves.includes(wave);
    const isPlayerClose = isPlayerRiding && Math.hypot(player.x - x, player.z - z) < RIDE.room;
    const isCaught = WaveField.phase(wave, x) > RIDE.caughtBy;
    return isWaveGone || isPlayerClose || isCaught || this.phaseTime > RIDE.longest;
  }

  private pullOut(): void {
    this.wave = null;
    this.lean = 0;
    this.hull.tel.speed = 0;
    this.enter('returning');
  }

  private paddleHome(dt: number, around: Surroundings): void {
    const { home, position } = this;
    const remaining = Math.hypot(home.x - position.x, home.z - position.z);
    this.turnTowards(Math.atan2(home.x - position.x, home.z - position.z), dt);
    this.moveAhead(PADDLE.home, dt);
    this.makeRoom(dt, around);
    this.floatOn(dt, around.waves);
    if (remaining < 3) this.enter('waiting');
  }

  private moveAhead(speed: number, dt: number): void {
    this.position.x += Math.sin(this.heading) * speed * dt;
    this.position.z += Math.cos(this.heading) * speed * dt;
  }

  private makeRoom(dt: number, { obstacles }: Surroundings): void {
    const { position } = this;
    for (const obstacle of obstacles) {
      const offsetX = position.x - obstacle.x;
      const offsetZ = position.z - obstacle.z;
      const distance = Math.hypot(offsetX, offsetZ);
      if (distance >= DRIFT.room || distance < 1e-3) continue;
      const push = ((DRIFT.room - distance) / distance) * approach(3, dt);
      position.x += offsetX * push;
      position.z += offsetZ * push;
    }
  }

  private turnTowards(heading: number, dt: number): void {
    const change = wrapAngle(heading - this.heading) * approach(PADDLE.turnRate, dt);
    this.heading = wrapAngle(this.heading + change);
    const yawRate = dt > 0 ? change / dt : 0;
    this.hull.tel.yawRate = yawRate;
    this.lean += (clamp(-yawRate, -1, 1) - this.lean) * approach(5, dt);
  }

  private floatOn(dt: number, waves: WaveField): void {
    const { position, surface, up } = this;
    waves.sample(position.x, position.y, position.z, surface);
    const isBroken = surface.k > DUCK.phase && surface.foam > DUCK.foam && this.phase !== 'riding';
    this.ducking += ((isBroken ? 1 : 0) - this.ducking) * approach(isBroken ? 5 : 1.6, dt);
    const level = waves.height(position.x, position.z) - DUCK.depth * this.ducking;
    position.y += (level - position.y) * approach(14, dt);
    const tilt = TILT * (1 - this.ducking);
    WATER_NORMAL.set(surface.nx * tilt, Math.max(surface.ny, 0.3), surface.nz * tilt).normalize();
    up.lerp(WATER_NORMAL, approach(6, dt)).normalize();
  }

  private changeStance(dt: number): void {
    const { phase, wave } = this;
    const isStanding = phase === 'riding' && !!wave && WaveField.phase(wave, this.position.x) > RIDE.standsFrom;
    this.standing += ((isStanding ? 1 : 0) - this.standing) * approach(4.5, dt);
    this.sitting += ((phase === 'waiting' ? 1 : 0) - this.sitting) * approach(3, dt);
    this.stroke += dt * 5.6 * (1 - this.sitting);
  }

  private face(dt: number): void {
    const { heading, lean, standing, up } = this;
    FORWARD.set(Math.sin(heading), 0, Math.cos(heading));
    FORWARD.addScaledVector(up, -FORWARD.dot(up)).normalize();
    SIDEWAYS.crossVectors(up, FORWARD);
    TURN.setFromRotationMatrix(BASIS.makeBasis(SIDEWAYS, up, FORWARD));
    BANK.setFromAxisAngle(FORWARD, lean * BANK_PER_TURN * standing);
    this.rotation.slerp(BANK.multiply(TURN), approach(12, dt));
  }
}

export function createLineupSurfers(): LineupSurfer[] {
  const random = createRandom(97);
  const surfers: LineupSurfer[] = [];
  for (let x = -COAST_REACH + SPACING; x < COAST_REACH; x += SPACING) {
    const home = {
      x: x + SPREAD.along * (random() - 0.5),
      z: LINEUP_Z - SPREAD.nearest - SPREAD.depth * random(),
    };
    const board = BOARD_IDS[Math.floor(random() * BOARD_IDS.length)];
    surfers.push(new LineupSurfer(home, randomLook(random), board, random() * 60));
  }
  return surfers;
}
