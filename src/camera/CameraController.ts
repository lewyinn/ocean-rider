import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { approach, clamp, smooth, wrapAngle } from '../core/math';
import { LINEUP_Z, SurfaceSample, WaveField, type Wave } from '../waves/WaveField';
import { distanceToBlocker } from '../world/sightBlockers';
import { floorHeight } from '../world/terrainShape';

export type CameraMode = 'chase' | 'close' | 'first' | 'side';

export const CAMERA_LABEL: Record<CameraMode, string> = {
  chase: 'Chase',
  close: 'Close',
  first: 'First person',
  side: 'Cinematic side',
};

export interface CameraSubject {
  position: Vector3;
  velocity: Vector3;
  heading: number;
  head: Vector3;
  headRot: Quaternion;
  riding: boolean;
  inBarrel: boolean;
  underwater: boolean;
  speed: number;
  intensity: number;
  seaward: number;
  stepBack?: number;
  looseBoard?: Vector3;
}

interface CameraShape {
  dist: number;
  height: number;
  look: number;
  fov: number;
}

const CAMERA_MODES: CameraMode[] = ['chase', 'close', 'first', 'side'];

const SHAPE: Record<Exclude<CameraMode, 'first'>, CameraShape> = {
  chase: { dist: 3.3, height: 1.2, look: 1, fov: 56 },
  close: { dist: 2.4, height: 1.15, look: 1, fov: 58 },
  side: { dist: 13, height: 1.8, look: 1.2, fov: 40 },
};

const FIRST_PERSON_FOV = 78;
const MENU_FOV = 44;
const MENU_FOLLOW_RATE = 2;
const MENU_LAST_Z = -150;
const MENU_EMPTY_SEA = { x: 0, z: -280 };
const TUBE_ENTER = 0.35;
const TUBE_EXIT = 0.1;
const TUBE_FOLLOW_DISTANCES = [3.4, 2.9, 2.2, 1.6];
const LOOK_RADIANS_PER_PIXEL = 0.0024;
const LOWEST_PITCH = -0.25;
const HIGHEST_PITCH = 0.7;
const LOOK_HOLD_SECONDS = { riding: 4, resting: 8 };
const RECENTRE_RATE = 0.6;
const RIDE_START_RECENTRE_RATE = 3;
const SETTLED_ANGLE = 0.04;
const SEAWARD_ANGLE = 2.65;
const LARGEST_BEACH_OFFSET = 0.5;
const ALONG_THE_WAVE = 1.75;
const TARGET_CLEARANCE = 1.1;
const SMALLEST_CLEARANCE = 0.2;
const SIDE_STEPS = [0, 0.3, 0.6, 0.9, 1.2, 1.45];
const SIDE_STEP_RATE = { out: 5, back: 1.2 };
const CHEST_SHARE = 0.8;
const REACH_RATE = { in: 16, out: 4 };
const LONGEST_REACH = 50;
const SIGHT = { start: 0.9, step: 0.4, margin: 0.25, nearest: 1.9 };
const NEAREST_TO_CHEST = 0.7;
const LENS_CLEARANCE = 0.4;
const BOARD_CLEARANCE = 2.6;
const UNDERWATER_VIEW = { dist: 4.4, height: -0.25 };
const FOLLOW_RATE = { active: 4.2, resting: 2.6 };
const TUBE_BLEND_RATE = { enter: 2.2, leave: 6 };
const ZOOM_LIMITS = [0.6, 2.5] as const;

function travelSide(subject: CameraSubject): number {
  return Math.sign(subject.velocity.x || 1);
}

function criticallyDampedSpring(
  position: Vector3,
  velocity: Vector3,
  target: Vector3,
  frequency: number,
  dt: number,
): void {
  const omega = frequency * 2;
  const decay = Math.exp(-omega * dt);
  for (const axis of ['x', 'y', 'z'] as const) {
    const offset = position[axis] - target[axis];
    const impulse = (velocity[axis] + omega * offset) * dt;
    velocity[axis] = (velocity[axis] - omega * impulse) * decay;
    position[axis] = target[axis] + (offset + impulse) * decay;
  }
}

export class CameraController {
  mode: CameraMode = 'chase';
  underwater = 0;
  shakeScale = 1;
  sensitivity = 1;
  private readonly position = new Vector3(0, 3, LINEUP_Z - 10);
  private readonly velocity = new Vector3();
  private readonly look = new Vector3(0, 1, LINEUP_Z);
  private readonly lookVelocity = new Vector3();
  private readonly targetPosition = new Vector3();
  private readonly targetLook = new Vector3();
  private readonly scratch = new Vector3();
  private readonly thirdPersonRotation = new Quaternion();
  private readonly firstPersonRotation = new Quaternion();
  private yaw = 0;
  private orbitYaw = 0;
  private orbitPitch = 0;
  private secondsSinceLook = LOOK_HOLD_SECONDS.resting;
  private wasRiding = false;
  private isSettlingBehind = false;
  private zoom = 1;
  private shake = 0;
  private fov = 58;
  private tubeBlend = 0;
  private firstPersonBlend = 0;
  private seawardBlend = 0;
  private sideStep = 0;
  private reach = LONGEST_REACH;
  private readonly chest = new Vector3();
  private readonly sightPoint = new Vector3();
  private readonly surface = new SurfaceSample();
  private wasInsideTube = false;
  private menuWave: Wave | undefined;

  constructor(
    readonly camera: PerspectiveCamera,
    private readonly waves: WaveField,
  ) {}

  cycle(): CameraMode {
    this.mode = CAMERA_MODES[(CAMERA_MODES.indexOf(this.mode) + 1) % CAMERA_MODES.length];
    return this.mode;
  }

  addShake(amount: number): void {
    this.shake = Math.min(1.4, this.shake + amount);
  }

  snap(subject: CameraSubject): void {
    this.yaw = subject.heading;
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    this.secondsSinceLook = LOOK_HOLD_SECONDS.resting;
    this.isSettlingBehind = false;
    this.wasRiding = subject.riding;
    this.seawardBlend = 0;
    this.sideStep = 0;
    this.reach = LONGEST_REACH;
    this.tubeBlend = 0;
    this.computeTargets(subject, 0);
    this.cutToTargets();
  }

  private cutToTargets(): void {
    this.velocity.set(0, 0, 0);
    this.lookVelocity.set(0, 0, 0);
    this.position.copy(this.targetPosition);
    this.look.copy(this.targetLook);
  }

  update(dt: number, time: number, subject: CameraSubject, look: [number, number], wheel: number): void {
    this.settleBehindWhenRideStarts(subject);
    this.applyLookInput(look);
    this.recentreOrbit(subject, dt);
    this.zoom = clamp(this.zoom + wheel * 0.0008, ...ZOOM_LIMITS);
    this.updateBlends(subject, dt);
    this.computeTargets(subject, dt);
    this.keepClearOfWaterAndTerrain(subject, this.targetPosition, TARGET_CLEARANCE);
    this.cutWhenEnteringTube();
    this.moveTowardsTargets(subject, dt);
    this.placeInFrontOfWater(subject, dt);
    if (subject.looseBoard) this.keepClearOfBoard(subject, subject.looseBoard);
    this.camera.lookAt(this.look);
    if (this.firstPersonBlend > 0.001) this.blendFirstPersonView(subject);
    this.applyShakeAndRoll(subject, dt, time);
    this.updateFieldOfView(subject, dt);
    this.updateUnderwater(subject, dt);
  }

  updateMenu(dt: number, time: number): void {
    const wave = this.nextMenuWave();
    this.computeMenuTargets(wave, time);
    if (wave !== this.menuWave) this.cutToTargets();
    this.menuWave = wave;
    criticallyDampedSpring(this.position, this.velocity, this.targetPosition, MENU_FOLLOW_RATE, dt);
    criticallyDampedSpring(this.look, this.lookVelocity, this.targetLook, MENU_FOLLOW_RATE, dt);
    this.camera.position.copy(this.position);
    this.camera.lookAt(this.look);
    this.camera.rotateZ(0.006 * Math.sin(time * 0.5));
    this.fov += (MENU_FOV - this.fov) * approach(1, dt);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
    this.underwater = 0;
  }

  private settleBehindWhenRideStarts(subject: CameraSubject): void {
    if (subject.riding && !this.wasRiding) this.isSettlingBehind = true;
    this.wasRiding = subject.riding;
  }

  private applyLookInput([lookX, lookY]: [number, number]): void {
    if (!lookX && !lookY) return;
    const radiansPerPixel = LOOK_RADIANS_PER_PIXEL * this.sensitivity;
    this.takeOverSeawardView();
    this.orbitYaw = wrapAngle(this.orbitYaw - lookX * radiansPerPixel);
    this.orbitPitch = clamp(this.orbitPitch + lookY * radiansPerPixel, LOWEST_PITCH, HIGHEST_PITCH);
    this.secondsSinceLook = 0;
    this.isSettlingBehind = false;
  }

  private takeOverSeawardView(): void {
    this.orbitYaw += this.seawardBlend * SEAWARD_ANGLE;
    this.seawardBlend = 0;
  }

  private recentreOrbit(subject: CameraSubject, dt: number): void {
    this.secondsSinceLook += dt;
    if (!this.isSettlingBehind && this.isPlayerAiming(subject)) return;
    const rate = this.isSettlingBehind ? RIDE_START_RECENTRE_RATE : RECENTRE_RATE;
    const remaining = Math.exp(-rate * dt);
    this.orbitYaw *= remaining;
    this.orbitPitch *= remaining;
    if (Math.abs(this.orbitYaw) < SETTLED_ANGLE) this.isSettlingBehind = false;
  }

  private isPlayerAiming(subject: CameraSubject): boolean {
    return this.secondsSinceLook < (subject.riding ? LOOK_HOLD_SECONDS.riding : LOOK_HOLD_SECONDS.resting);
  }

  private updateBlends(subject: CameraSubject, dt: number): void {
    const isInTube = subject.inBarrel || this.isLipClosingBehind(subject);
    const tubeTarget = isInTube && this.mode !== 'side' ? 1 : 0;
    const firstPersonTarget = this.mode === 'first' && !subject.underwater ? 1 : 0;
    const tubeRate = tubeTarget ? TUBE_BLEND_RATE.enter : TUBE_BLEND_RATE.leave;
    this.tubeBlend += (tubeTarget - this.tubeBlend) * approach(tubeRate, dt);
    this.firstPersonBlend += (firstPersonTarget - this.firstPersonBlend) * approach(5, dt);
  }

  private isLipClosingBehind(subject: CameraSubject): boolean {
    if (!subject.riding) return false;
    const { x, y, z } = subject.head;
    return this.waves.lipQuery(x - travelSide(subject) * TUBE_FOLLOW_DISTANCES[0], y, z).covered;
  }

  private computeTargets(subject: CameraSubject, dt: number): void {
    const shapeMode = this.mode === 'first' ? 'chase' : this.mode;
    const shape = SHAPE[shapeMode];
    const wave = this.waves.waveAt(subject.position.x, subject.position.z);
    this.turnTowardsTravel(subject, wave, dt);
    const seaward = this.isPlayerAiming(subject) ? 0 : subject.seaward;
    this.seawardBlend += (seaward - this.seawardBlend) * approach(seaward ? 1.1 : 2.6, dt);
    this.updateSideStep(subject, shape, dt);
    this.placeBehindSubject(subject, shape, this.sideStep);
    if (this.tubeBlend > 0.02 && wave) this.pullOntoTubeAxis(subject, wave);
    this.scratch.set(subject.velocity.x * 0.11, shape.look, subject.velocity.z * 0.05);
    this.targetLook.copy(subject.position).add(this.scratch);
  }

  private turnTowardsTravel(subject: CameraSubject, wave: Wave | null, dt: number): void {
    if (subject.looseBoard) return;
    const yawError = wrapAngle(this.travelDirection(subject, wave) - this.yaw);
    this.yaw += yawError * approach(subject.riding ? 3.6 : 1.8, dt);
  }

  private travelDirection(subject: CameraSubject, wave: Wave | null): number {
    const { velocity } = subject;
    const horizontalSpeed = Math.hypot(velocity.x, velocity.z);
    const hasTravel = horizontalSpeed > 2.5 && subject.riding;
    const travel = hasTravel ? Math.atan2(velocity.x, velocity.z) : subject.heading;
    if (!subject.riding || !wave) return travel;
    return travel + this.beachSideOffset(travel);
  }

  private beachSideOffset(travel: number): number {
    const room = clamp(ALONG_THE_WAVE - Math.abs(travel), 0, LARGEST_BEACH_OFFSET);
    return Math.sign(travel) * room * smooth(0.25, 0.8, Math.abs(Math.sin(travel)));
  }

  private updateSideStep(subject: CameraSubject, shape: CameraShape, dt: number): void {
    const wanted = this.clearSideStep(subject, shape);
    const rate = Math.abs(wanted) > Math.abs(this.sideStep) ? SIDE_STEP_RATE.out : SIDE_STEP_RATE.back;
    this.sideStep += (wanted - this.sideStep) * approach(rate, dt);
  }

  private clearSideStep(subject: CameraSubject, shape: CameraShape): number {
    const isFree = subject.riding && this.tubeBlend < TUBE_ENTER && !this.isPlayerAiming(subject);
    if (!isFree) return 0;
    const side = Math.sign(Math.abs(this.sideStep) > SETTLED_ANGLE ? this.sideStep : this.yaw) || 1;
    for (const angle of SIDE_STEPS) {
      this.placeBehindSubject(subject, shape, side * angle);
      this.keepClearOfWaterAndTerrain(subject, this.targetPosition, TARGET_CLEARANCE);
      if (this.clearDistance(subject, this.targetPosition) === Infinity) return side * angle;
    }
    return side * SIDE_STEPS[SIDE_STEPS.length - 1];
  }

  private locateChest(subject: CameraSubject): Vector3 {
    return this.chest.lerpVectors(subject.position, subject.head, CHEST_SHARE);
  }

  private clearDistance(subject: CameraSubject, point: Vector3): number {
    const chest = this.locateChest(subject);
    const length = chest.distanceTo(point);
    for (let distance = SIGHT.start; distance <= length; distance += SIGHT.step) {
      const sight = this.sightPoint.lerpVectors(chest, point, distance / length);
      this.waves.sample(sight.x, sight.y, sight.z, this.surface);
      if (this.surface.dist < SIGHT.margin) return distance - SIGHT.step;
    }
    return Infinity;
  }

  private placeInFrontOfWater(subject: CameraSubject, dt: number): void {
    const { camera, position } = this;
    const chest = this.locateChest(subject);
    const length = chest.distanceTo(position);
    camera.position.copy(position);
    if (subject.underwater) {
      this.reach = length;
      return;
    }
    const clear = subject.looseBoard ? Infinity : this.clearDistance(subject, position);
    const wanted = Math.min(length, Math.max(SIGHT.nearest, clear));
    const blocked = Math.max(NEAREST_TO_CHEST, distanceToBlocker(chest, position));
    const rate = wanted < this.reach ? REACH_RATE.in : REACH_RATE.out;
    this.reach = Math.min(length, blocked, this.reach + (wanted - this.reach) * approach(rate, dt));
    camera.position.lerpVectors(chest, position, this.reach / length);
    this.pushLensOutOfWater(camera.position);
  }

  private keepClearOfBoard(subject: CameraSubject, board: Vector3): void {
    const lens = this.camera.position;
    const away = this.scratch.subVectors(lens, board);
    const distance = away.length();
    if (distance === 0 || distance >= BOARD_CLEARANCE) return;
    lens.addScaledVector(away, BOARD_CLEARANCE / distance - 1);
    if (!subject.underwater) this.pushLensOutOfWater(lens);
  }

  private pushLensOutOfWater(lens: Vector3): void {
    const { dist, nx, ny, nz } = this.waves.sample(lens.x, lens.y, lens.z, this.surface);
    const push = Math.max(0, LENS_CLEARANCE - dist);
    lens.x += nx * push;
    lens.y += ny * push;
    lens.z += nz * push;
  }

  private placeBehindSubject(subject: CameraSubject, shape: CameraShape, sideStep: number): void {
    const yaw = this.viewYaw(subject) + sideStep;
    let distance = shape.dist * (subject.stepBack ?? 1) * this.zoom * (1 - 0.42 * this.tubeBlend);
    const openHeight = shape.height * (0.6 + 0.4 * this.zoom);
    let height = openHeight * (1 - this.tubeBlend) + 0.75 * this.tubeBlend;
    if (subject.underwater) {
      distance = UNDERWATER_VIEW.dist;
      height = UNDERWATER_VIEW.height;
    }
    const cosPitch = Math.cos(this.orbitPitch);
    const rise = height + Math.sin(this.orbitPitch) * distance;
    this.targetPosition.set(
      subject.position.x - Math.sin(yaw) * distance * cosPitch,
      subject.position.y + rise,
      subject.position.z - Math.cos(yaw) * distance * cosPitch,
    );
  }

  private viewYaw(subject: CameraSubject): number {
    if (this.mode !== 'side') return this.yaw + this.orbitYaw + this.seawardBlend * SEAWARD_ANGLE;
    const shoulderYaw = subject.riding ? travelSide(subject) * 3.79 : this.yaw + 1.2;
    return this.orbitYaw + shoulderYaw;
  }

  private pullOntoTubeAxis(subject: CameraSubject, wave: Wave): void {
    for (const distanceBehind of TUBE_FOLLOW_DISTANCES) {
      const x = subject.position.x - travelSide(subject) * distanceBehind;
      const centre = this.waves.tubeCentre(wave, x);
      if (centre) {
        this.scratch.set(x, centre.y, centre.z);
        this.targetPosition.lerp(this.scratch, Math.min(1, this.tubeBlend * 1.25));
        return;
      }
    }
  }

  private keepClearOfWaterAndTerrain(subject: CameraSubject, point: Vector3, clearance: number): void {
    if (subject.underwater) {
      point.y = Math.min(point.y, this.waves.height(point.x, point.z) - 0.45);
    } else {
      const wave = this.waves.waveAt(point.x, point.z);
      if (wave && this.confineToTube(wave, point)) return;
      if (wave && subject.riding) this.keepInFrontOfWave(wave, point, clearance);
      point.y = Math.max(point.y, this.waves.height(point.x, point.z) + 0.45);
    }
    point.y = Math.max(point.y, floorHeight(point.x, point.z) + 0.6);
  }

  private confineToTube(wave: Wave, point: Vector3): boolean {
    if (this.tubeBlend <= TUBE_ENTER) return false;
    const centre = this.waves.tubeCentre(wave, point.x);
    if (!centre) return false;
    point.y = centre.y + clamp(point.y - centre.y, -0.35, 0.35);
    point.z = centre.z + clamp(point.z - centre.z, -0.4, 0.4);
    return true;
  }

  private keepInFrontOfWave(wave: Wave, point: Vector3, clearance: number): void {
    const steepness = smooth(-2, -0.4, WaveField.phase(wave, point.x));
    const alongWave = smooth(0.45, 0.85, Math.abs(Math.sin(this.yaw)));
    const push = steepness * alongWave;
    if (push === 0 || point.z < wave.z - 4 * wave.H) return;
    const front = this.waves.frontZ(wave, point.x, Math.max(0.5, point.y - 0.6));
    if (front === null) return;
    point.z += Math.max(0, front + clearance - point.z) * push;
  }

  private cutWhenEnteringTube(): void {
    if (this.tubeBlend > TUBE_ENTER && !this.wasInsideTube) {
      this.position.copy(this.targetPosition);
      this.velocity.set(0, 0, 0);
    }
    this.wasInsideTube = this.tubeBlend > (this.wasInsideTube ? TUBE_EXIT : TUBE_ENTER);
  }

  private moveTowardsTargets(subject: CameraSubject, dt: number): void {
    this.position.addScaledVector(subject.velocity, dt * 0.92);
    this.look.addScaledVector(subject.velocity, dt * 0.96);
    const followRate = subject.riding || subject.looseBoard ? FOLLOW_RATE.active : FOLLOW_RATE.resting;
    criticallyDampedSpring(this.position, this.velocity, this.targetPosition, followRate, dt);
    criticallyDampedSpring(this.look, this.lookVelocity, this.targetLook, 6, dt);
    this.keepClearOfWaterAndTerrain(subject, this.position, SMALLEST_CLEARANCE);
  }

  private blendFirstPersonView(subject: CameraSubject): void {
    const { camera, firstPersonBlend } = this;
    const eye = this.scratch.set(0, 0.03, 0.13).applyQuaternion(subject.headRot).add(subject.head);
    const forward = subject.riding ? Math.atan2(subject.velocity.x, subject.velocity.z) : subject.heading;
    const yaw = forward + this.orbitYaw;
    const pitch = -this.orbitPitch - 0.12;
    const cosPitch = Math.cos(pitch);
    const lookPoint = this.targetPosition
      .set(Math.sin(yaw) * cosPitch, Math.sin(pitch), Math.cos(yaw) * cosPitch)
      .add(eye);
    camera.position.lerp(eye, firstPersonBlend);
    this.thirdPersonRotation.copy(camera.quaternion);
    camera.lookAt(lookPoint);
    this.firstPersonRotation.copy(camera.quaternion);
    camera.quaternion.copy(this.thirdPersonRotation).slerp(this.firstPersonRotation, firstPersonBlend);
  }

  private applyShakeAndRoll(subject: CameraSubject, dt: number, time: number): void {
    this.shake *= Math.exp(-2.6 * dt);
    const amplitude = (this.shake + subject.intensity * 0.12) * this.shakeScale;
    const pitchWave = Math.sin(time * 23) + 0.6 * Math.sin(time * 37.7 + 1);
    const yawWave = Math.sin(time * 19.3 + 2) + 0.6 * Math.sin(time * 41.1);
    const rollWave = Math.sin(time * 15.7 + 4);
    const bank = subject.riding ? clamp(this.velocity.x * 0.004, -0.07, 0.07) : 0;
    this.camera.rotateX(0.01 * amplitude * pitchWave);
    this.camera.rotateY(0.008 * amplitude * yawWave);
    this.camera.rotateZ(0.01 * amplitude * rollWave - bank);
  }

  private updateFieldOfView(subject: CameraSubject, dt: number): void {
    const baseFov = this.mode === 'first' ? FIRST_PERSON_FOV : SHAPE[this.mode].fov;
    const speedFov = this.mode === 'side' ? 0 : Math.min(14, Math.max(0, subject.speed - 6) * 1.3);
    const targetFov = baseFov + speedFov + this.tubeBlend * 14;
    this.fov += (targetFov - this.fov) * approach(3, dt);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  private updateUnderwater(subject: CameraSubject, dt: number): void {
    const { position } = this.camera;
    const depth = this.waves.height(position.x, position.z) - position.y;
    const canSubmerge = subject.underwater || this.firstPersonBlend > 0.5;
    const submerged = canSubmerge && depth > 0;
    this.underwater += ((submerged ? 1 : 0) - this.underwater) * approach(submerged ? 18 : 9, dt);
  }

  private nextMenuWave(): Wave | undefined {
    const breaking = this.waves.waves.filter((wave) => wave.stage === 2 && wave.z < MENU_LAST_Z);
    if (this.menuWave && breaking.includes(this.menuWave)) return this.menuWave;
    return breaking.sort((a, b) => a.z - b.z)[0];
  }

  private computeMenuTargets(wave: Wave | undefined, time: number): void {
    const { x, z } = wave ? { x: wave.xPeak + wave.peel, z: wave.z } : MENU_EMPTY_SEA;
    const sway = 2 * Math.sin(time * 0.12);
    const target = this.targetPosition.set(x - 2 + sway, 1.6, z + 21);
    target.y = Math.max(target.y, this.waves.height(target.x, target.z) + 1.2);
    this.targetLook.set(x + 4, 3, z);
  }
}
