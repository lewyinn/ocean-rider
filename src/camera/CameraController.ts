import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { WaveField, type Wave } from '../waves/WaveField';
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
}

interface CameraShape {
  dist: number;
  height: number;
  look: number;
  fov: number;
}

const CAMERA_MODES: CameraMode[] = ['chase', 'close', 'first', 'side'];

const SHAPE: Record<Exclude<CameraMode, 'first'>, CameraShape> = {
  chase: { dist: 12, height: 3, look: 1.8, fov: 60 },
  close: { dist: 5.5, height: 1.5, look: 1.1, fov: 62 },
  side: { dist: 16, height: 2.4, look: 1.4, fov: 40 },
};

const FIRST_PERSON_FOV = 78;
const MENU_FOV = 44;
const TUBE_ENTER = 0.35;
const TUBE_EXIT = 0.1;
const TUBE_FOLLOW_DISTANCES = [2.9, 2.2, 1.6];

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function easeFactor(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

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
  private readonly position = new Vector3(0, 3, -340);
  private readonly velocity = new Vector3();
  private readonly look = new Vector3(0, 1, -330);
  private readonly lookVelocity = new Vector3();
  private readonly targetPosition = new Vector3();
  private readonly targetLook = new Vector3();
  private readonly scratch = new Vector3();
  private readonly thirdPersonRotation = new Quaternion();
  private readonly firstPersonRotation = new Quaternion();
  private yaw = 0;
  private orbitYaw = 0;
  private orbitPitch = 0;
  private secondsSinceLook = 9;
  private zoom = 1;
  private shake = 0;
  private fov = 58;
  private tubeBlend = 0;
  private firstPersonBlend = 0;
  private seawardBlend = 0;
  private wasInsideTube = false;
  private menuAngle = 0;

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
    this.seawardBlend = 0;
    this.tubeBlend = 0;
    this.velocity.set(0, 0, 0);
    this.lookVelocity.set(0, 0, 0);
    this.computeTargets(subject, 0);
    this.position.copy(this.targetPosition);
    this.look.copy(this.targetLook);
  }

  update(dt: number, time: number, subject: CameraSubject, look: [number, number], wheel: number): void {
    this.applyLookInput(look);
    this.recentreOrbitWhenIdle(subject, dt);
    this.zoom = clamp(this.zoom + wheel * 0.0006, 0.6, 1.8);
    this.updateBlends(subject, dt);
    this.computeTargets(subject, dt);
    this.keepClearOfWaterAndTerrain(subject, this.targetPosition);
    this.cutWhenEnteringTube();
    this.moveTowardsTargets(subject, dt);
    this.camera.position.copy(this.position);
    this.camera.lookAt(this.look);
    if (this.firstPersonBlend > 0.001) this.blendFirstPersonView(subject);
    this.applyShakeAndRoll(subject, dt, time);
    this.updateFieldOfView(subject, dt);
    this.updateUnderwater(subject, dt);
  }

  updateMenu(dt: number, time: number, focus: Vector3): void {
    this.menuAngle += dt * 0.012;
    this.computeMenuTargets(focus);
    criticallyDampedSpring(this.position, this.velocity, this.targetPosition, 0.35, dt);
    criticallyDampedSpring(this.look, this.lookVelocity, this.targetLook, 0.4, dt);
    this.position.y = Math.max(this.position.y, this.waves.height(this.position.x, this.position.z) + 1);
    this.camera.position.copy(this.position);
    this.camera.lookAt(this.look);
    this.camera.rotateZ(0.006 * Math.sin(time * 0.5));
    this.fov += (MENU_FOV - this.fov) * easeFactor(1, dt);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
    this.underwater = 0;
  }

  private get ridesInsideTube(): boolean {
    return this.mode === 'close';
  }

  private applyLookInput([lookX, lookY]: [number, number]): void {
    if (!lookX && !lookY) return;
    const radiansPerPixel = 0.0024 * this.sensitivity;
    this.orbitYaw -= lookX * radiansPerPixel;
    this.orbitPitch = clamp(this.orbitPitch + lookY * radiansPerPixel, -0.35, 1.1);
    this.secondsSinceLook = 0;
  }

  private recentreOrbitWhenIdle(subject: CameraSubject, dt: number): void {
    this.secondsSinceLook += dt;
    if (this.secondsSinceLook <= (subject.riding ? 1.4 : 6)) return;
    const remaining = Math.exp(-1.6 * dt);
    this.orbitYaw = wrapAngle(this.orbitYaw) * remaining;
    this.orbitPitch *= remaining;
  }

  private updateBlends(subject: CameraSubject, dt: number): void {
    const tubeTarget = subject.inBarrel && this.mode !== 'side' ? 1 : 0;
    const firstPersonTarget = this.mode === 'first' && !subject.underwater ? 1 : 0;
    this.tubeBlend += (tubeTarget - this.tubeBlend) * easeFactor(3.2, dt);
    this.firstPersonBlend += (firstPersonTarget - this.firstPersonBlend) * easeFactor(5, dt);
  }

  private computeTargets(subject: CameraSubject, dt: number): void {
    const shapeMode = this.mode === 'first' ? 'chase' : this.mode;
    const shape = SHAPE[shapeMode];
    const wave = this.waves.waveAt(subject.position.x, subject.position.z);
    this.turnTowardsTravel(subject, wave, dt);
    const seawardRate = subject.seaward ? 1.1 : 2.6;
    this.seawardBlend += (subject.seaward - this.seawardBlend) * easeFactor(seawardRate, dt);
    this.placeBehindSubject(subject, shape);
    if (this.tubeBlend > 0.02 && wave) this.pullTowardsTube(subject, wave);
    this.scratch.set(subject.velocity.x * 0.11, shape.look, subject.velocity.z * 0.05);
    this.targetLook.copy(subject.position).add(this.scratch);
  }

  private turnTowardsTravel(subject: CameraSubject, wave: Wave | null, dt: number): void {
    const yawError = wrapAngle(this.travelDirection(subject, wave) - this.yaw);
    this.yaw += yawError * easeFactor(this.yawFollowRate(subject, wave), dt);
  }

  private travelDirection(subject: CameraSubject, wave: Wave | null): number {
    const { velocity } = subject;
    const horizontalSpeed = Math.hypot(velocity.x, velocity.z);
    const hasTravel = horizontalSpeed > 2.5 && subject.riding;
    const travel = hasTravel ? Math.atan2(velocity.x, velocity.z) : subject.heading;
    if (!subject.riding || !wave) return travel;
    return this.swingToBeachSide(subject, wave, travel);
  }

  private swingToBeachSide(subject: CameraSubject, wave: Wave, travel: number): number {
    const phase = WaveField.phase(wave, subject.position.x);
    const trimAmount = Math.abs(Math.sin(travel));
    const swing = clamp(Math.max((trimAmount - 0.3) / 0.45, (phase + 2.6) / 1.4), 0, 1);
    const beachSideAngle = 2.15 + 1.3 * clamp((phase + 2.6) / 2.2, 0, 1);
    return travelSide(subject) * (Math.abs(travel) * (1 - swing) + beachSideAngle * swing);
  }

  private yawFollowRate(subject: CameraSubject, wave: Wave | null): number {
    if (!subject.riding) return 1.5;
    return wave && WaveField.phase(wave, subject.position.x) > -1.6 ? 6.5 : 3;
  }

  private placeBehindSubject(subject: CameraSubject, shape: CameraShape): void {
    const yaw = this.viewYaw(subject);
    let distance = shape.dist * this.zoom * (1 - 0.42 * this.tubeBlend);
    let height = shape.height * (1 - this.tubeBlend) + 0.75 * this.tubeBlend;
    if (subject.underwater) {
      distance = 3.4;
      height = -0.25;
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
    if (this.mode !== 'side') return this.yaw + this.orbitYaw + this.seawardBlend * 2.65;
    const shoulderYaw = subject.riding ? travelSide(subject) * 3.79 : this.yaw + 1.2;
    return this.orbitYaw + shoulderYaw;
  }

  private pullTowardsTube(subject: CameraSubject, wave: Wave): void {
    if (this.ridesInsideTube) this.pullOntoTubeAxis(subject, wave);
    else this.pullInFrontOfTubeMouth(subject, wave);
  }

  private pullInFrontOfTubeMouth(subject: CameraSubject, wave: Wave): void {
    const { position } = subject;
    const centre = this.waves.tubeCentre(wave, position.x);
    const mouthZ = centre ? centre.z : position.z;
    this.scratch.set(position.x + travelSide(subject) * 7, position.y + 0.5, mouthZ + 0.8);
    this.targetPosition.lerp(this.scratch, this.tubeBlend);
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

  private keepClearOfWaterAndTerrain(subject: CameraSubject, point: Vector3): void {
    if (subject.underwater) {
      point.y = Math.min(point.y, this.waves.height(point.x, point.z) - 0.45);
    } else {
      const wave = this.waves.waveAt(point.x, point.z);
      if (wave && this.confineToTube(wave, point)) return;
      if (wave && subject.riding) this.keepInFrontOfWave(wave, point);
      point.y = Math.max(point.y, this.waves.height(point.x, point.z) + 0.45);
    }
    point.y = Math.max(point.y, floorHeight(point.x, point.z) + 0.6);
  }

  private confineToTube(wave: Wave, point: Vector3): boolean {
    if (!this.ridesInsideTube || this.tubeBlend <= TUBE_ENTER) return false;
    const centre = this.waves.tubeCentre(wave, point.x);
    if (!centre) return false;
    point.y = centre.y + clamp(point.y - centre.y, -0.35, 0.35);
    point.z = centre.z + clamp(point.z - centre.z, -0.4, 0.4);
    return true;
  }

  private keepInFrontOfWave(wave: Wave, point: Vector3): void {
    if (WaveField.phase(wave, point.x) <= -0.8) return;
    const front = this.waves.frontZ(wave, point.x, 0.5);
    if (front !== null && point.z > wave.z - 4 * wave.H) {
      point.z = Math.max(point.z, front + 1.3);
    }
  }

  private cutWhenEnteringTube(): void {
    const entersTube = this.ridesInsideTube && this.tubeBlend > TUBE_ENTER;
    if (entersTube && !this.wasInsideTube) {
      this.position.copy(this.targetPosition);
      this.velocity.set(0, 0, 0);
    }
    const threshold = this.wasInsideTube ? TUBE_EXIT : TUBE_ENTER;
    this.wasInsideTube = this.ridesInsideTube && this.tubeBlend > threshold;
  }

  private moveTowardsTargets(subject: CameraSubject, dt: number): void {
    this.position.addScaledVector(subject.velocity, dt * 0.92);
    this.look.addScaledVector(subject.velocity, dt * 0.96);
    const positionFrequency = subject.riding ? 3.4 : 2.2;
    criticallyDampedSpring(this.position, this.velocity, this.targetPosition, positionFrequency, dt);
    criticallyDampedSpring(this.look, this.lookVelocity, this.targetLook, 6, dt);
    this.keepClearOfWaterAndTerrain(subject, this.position);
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
    const speedFov = this.mode === 'side' ? 0 : Math.min(18, Math.max(0, subject.speed - 6) * 1.6);
    const targetFov = baseFov + speedFov + this.tubeBlend * 14;
    this.fov += (targetFov - this.fov) * easeFactor(3, dt);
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
    this.underwater += ((submerged ? 1 : 0) - this.underwater) * easeFactor(submerged ? 18 : 9, dt);
  }

  private computeMenuTargets(focus: Vector3): void {
    const angle = 0.55 + 0.35 * Math.sin(this.menuAngle);
    const { x, z } = this.menuFocusPoint(focus);
    const clampedZ = clamp(z, -300, -150);
    const target = this.targetPosition.set(x + 12 + 8 * Math.cos(angle), 1.9, clampedZ + 19);
    target.y = Math.max(target.y, this.waves.height(target.x, target.z) + 1.5);
    this.targetLook.set(x - 5, 1.5, clampedZ + 1);
  }

  private menuFocusPoint(focus: Vector3): { x: number; z: number } {
    let nearestDistance = Infinity;
    let x = 20;
    let z = focus.z - 10;
    for (const wave of this.waves.waves) {
      const distance = Math.abs(wave.z + 262);
      if (distance < nearestDistance && wave.stage === 2) {
        nearestDistance = distance;
        x = wave.xPeak + clamp(wave.peel, 0, 90);
        z = wave.z;
      }
    }
    return { x, z };
  }
}
