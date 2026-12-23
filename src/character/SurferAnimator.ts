import { Quaternion, Vector3 } from 'three';
import type { BoardPhysics } from '../physics/BoardPhysics';
import type { PlayerController } from '../player/PlayerController';
import {
  AIR,
  blendPose,
  clonePose,
  copyPose,
  CROUCH,
  CUTBACK,
  INDY,
  LEAN_LEFT,
  LEAN_RIGHT,
  MELON,
  PRONE,
  PUSH,
  SIT,
  SNAP,
  STANCE,
  SWIM,
  TREAD,
  TUBE,
  TUCK,
  TUMBLE,
  WOBBLE,
} from './poses';
import { SurferRig } from './SurferRig';

interface Motion {
  poseRate: number;
  balance: number;
}

const UP = new Vector3(0, 1, 0);
const IDENTITY = new Quaternion();
const GRAVITY = 9.81;
const MAX_ACCELERATION = 26;

const smooth = (amount: number) => amount * amount * (3 - 2 * amount);
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const clamp01 = (value: number) => clamp(value, 0, 1);
const approach = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

const TUMBLE_SWINGS = [
  ['leftHand', 0, 5.1, 0.12],
  ['leftHand', 1, 6.3, 0.2],
  ['rightHand', 1, 5.7, 0.2],
  ['rightHand', 2, 6.9, 0.14],
  ['leftFoot', 1, 4.7, 0.2],
  ['rightFoot', 2, 5.3, 0.3],
  ['leftFoot', 2, 4.1, 0.26],
] as const;

export class SurferAnimator {
  private readonly pose = clonePose(PRONE);
  private readonly target = clonePose(PRONE);
  private readonly weights = new Map<string, number>();
  private readonly balance = new Quaternion();
  private readonly balanceTarget = new Quaternion();
  private readonly lastVelocity = new Vector3();
  private readonly acceleration = new Vector3();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly fromPosition = new Vector3();
  private readonly fromRotation = new Quaternion();
  private readonly scratch = new Vector3();
  private readonly scratchRotation = new Quaternion();
  private stroke = 0;
  private lean = 0;
  private frameBlend = 1;
  private wasInWater = false;

  constructor(private readonly rig: SurferRig) {}

  update(
    dt: number,
    time: number,
    player: PlayerController,
    board: BoardPhysics,
    boardPosition: Vector3,
    boardRotation: Quaternion,
    swimmerPosition: Vector3,
  ): void {
    this.trackAcceleration(dt, board);
    const motion = this.chooseMotion(dt, time, player, board);
    blendPose(this.pose, this.target, approach(motion.poseRate, dt));
    this.updateBalance(dt, motion.balance, boardRotation);

    const inWater = player.state === 'WIPEOUT' || player.state === 'SWIMMING';
    this.startFrameBlend(dt, inWater);
    if (inWater) {
      this.followSwimmer(dt, player, board, swimmerPosition);
    } else {
      this.position.copy(boardPosition);
      this.rotation.copy(boardRotation);
    }
    const blend = smooth(this.frameBlend);
    this.rig.group.position.lerpVectors(this.fromPosition, this.position, blend);
    this.rig.group.quaternion.slerpQuaternions(this.fromRotation, this.rotation, blend);
    this.rig.apply(this.pose, this.balance);
  }

  private weight(name: string, target: number, rate: number, dt: number): number {
    const current = this.weights.get(name) ?? 0;
    const next = current + (target - current) * approach(rate, dt);
    this.weights.set(name, next);
    return next;
  }

  private trackAcceleration(dt: number, board: BoardPhysics): void {
    if (dt <= 0) {
      return;
    }
    const measured = this.scratch.copy(board.velocity).sub(this.lastVelocity).divideScalar(dt);
    this.acceleration.lerp(measured.clampLength(0, MAX_ACCELERATION), approach(7, dt));
    this.lastVelocity.copy(board.velocity);
  }

  private chooseMotion(dt: number, time: number, player: PlayerController, board: BoardPhysics): Motion {
    switch (player.state) {
      case 'READY':
      case 'PADDLING':
        return this.animatePaddling(dt, time, player);
      case 'POPUP':
        return this.animatePopup(player.popup);
      case 'RIDING':
      case 'AIRBORNE':
        return this.animateRiding(dt, time, player, board);
      case 'SWIMMING':
        return this.animateSwimming(dt, time, board);
      case 'WIPEOUT':
        return this.animateTumble(time, player.stateTime);
    }
  }

  private animatePaddling(dt: number, time: number, player: PlayerController): Motion {
    const { target } = this;
    const { input } = player;
    const paddling = this.weight('paddle', input.paddle, 5, dt);
    const sitting = this.weight('sit', player.sitting ? 1 : 0, 3.2, dt);
    this.stroke += dt * (3 + 2.6 * paddling + 3.2 * input.sprint);

    copyPose(target, PRONE);
    this.paddleArm(target.leftHand, target.leftPalm, 1, this.stroke, paddling);
    this.paddleArm(target.rightHand, target.rightPalm, -1, this.stroke + Math.PI, paddling);
    target.palmFlat *= 1 - paddling;

    const roll = Math.sin(this.stroke) * 0.1 * paddling;
    target.hipRoll += roll;
    target.spineSide += roll;
    target.leftShrug = Math.cos(this.stroke) * 0.35 * paddling;
    target.rightShrug = -target.leftShrug;
    const kick = Math.sin(this.stroke * 2) * 0.05 * paddling;
    target.leftFoot[1] += kick;
    target.rightFoot[1] -= kick;
    target.spineTwist -= input.steer * 0.16;
    target.headYaw += player.lookBack * 1.1 - input.steer * 0.4;

    blendPose(target, SIT, smooth(sitting));
    target.spinePitch += 0.03 * Math.sin(time * 1.4) * sitting;
    target.headYaw += Math.sin(time * 0.37) * 0.35 * sitting;
    return { poseRate: 9, balance: 0 };
  }

  private paddleArm(hand: number[], palm: number[], side: number, phase: number, amount: number): void {
    const height = Math.sin(phase);
    const pull = Math.max(0, -height);
    const lift = height < 0 ? height * 0.4 : height * 0.2;
    hand[0] += (side * (0.35 + 0.08 * Math.abs(height)) - hand[0]) * amount;
    hand[1] += (lift + 0.06 - hand[1]) * amount;
    hand[2] += (0.38 + Math.cos(phase) * 0.42 - hand[2]) * amount;
    palm[2] -= pull * amount;
  }

  private animatePopup(progress: number): Motion {
    const { target } = this;
    if (progress < 0.38) {
      copyPose(target, PRONE);
      blendPose(target, PUSH, smooth(clamp01(progress / 0.38)));
    } else if (progress < 0.72) {
      copyPose(target, PUSH);
      blendPose(target, TUCK, smooth(clamp01((progress - 0.38) / 0.3)));
    } else {
      copyPose(target, TUCK);
      blendPose(target, CROUCH, smooth(clamp01((progress - 0.72) / 0.28)));
    }
    return { poseRate: 24, balance: clamp01((progress - 0.5) * 2) * 0.6 };
  }

  private animateRiding(dt: number, time: number, player: PlayerController, board: BoardPhysics): Motion {
    const { target } = this;
    const { input } = player;
    const telemetry = board.tel;
    const wantedLean = clamp(telemetry.lean * 0.55 - telemetry.yawRate * 0.34, -1, 1);
    this.lean += (wantedLean - this.lean) * approach(8, dt);

    copyPose(target, STANCE);
    blendPose(target, LEAN_LEFT, clamp01(-this.lean));
    blendPose(target, LEAN_RIGHT, clamp01(this.lean));
    blendPose(target, CUTBACK, this.weight('cutback', player.maneuverPose === 'cutback' ? 0.85 : 0, 8, dt));
    blendPose(target, SNAP, this.weight('snap', player.maneuverPose === 'snap' ? 0.9 : 0, 11, dt));
    const crouch = Math.max(input.crouch, clamp01((telemetry.impact - 2) * 0.25));
    blendPose(target, CROUCH, this.weight('crouch', crouch, 9, dt));
    blendPose(target, TUBE, this.weight('tube', player.inBarrel ? 1 : 0, 6, dt));
    blendPose(target, AIR, this.weight('air', telemetry.airTime > 0.07 ? 1 : 0, 10, dt));
    blendPose(target, INDY, this.weight('indy', player.trick.grab === 'indy' ? 1 : 0, 14, dt));
    blendPose(target, MELON, this.weight('melon', player.trick.grab === 'melon' ? 1 : 0, 14, dt));
    this.addWobble(this.weight('wobble', clamp01((0.62 - player.balance) * 2.2), 6, dt), time);

    target.hipZ += input.trim * 0.13;
    target.spinePitch += input.trim * 0.1;
    const breathing = 0.012 * Math.sin(time * 5.1) * Math.min(1, telemetry.speed / 8);
    target.hipY += clamp(-this.acceleration.y * 0.008, -0.12, 0.1) + breathing;
    return { poseRate: 9, balance: 1 };
  }

  private addWobble(amount: number, time: number): void {
    const { target } = this;
    blendPose(target, WOBBLE, amount * 0.8);
    target.spineSide += Math.sin(time * 6.3) * 0.12 * amount;
    target.leftHand[1] += Math.sin(time * 7.1) * 0.1 * amount;
    target.rightHand[1] -= Math.sin(time * 6.7 + 1) * 0.1 * amount;
  }

  private animateSwimming(dt: number, time: number, board: BoardPhysics): Motion {
    const { target } = this;
    const swimming = this.weight('swimming', board.swimmerVelocity.length() > 0.5 ? 1 : 0, 3, dt);
    this.stroke += dt * 4.2;

    copyPose(target, TREAD);
    const scull = Math.sin(time * 2.6) * 0.1;
    const pedal = Math.sin(time * 3) * 0.15;
    target.leftHand[0] += scull;
    target.rightHand[0] -= scull;
    target.leftFoot[2] += pedal;
    target.rightFoot[2] -= pedal;

    blendPose(target, SWIM, swimming);
    this.swimArm(target.leftHand, this.stroke, swimming);
    this.swimArm(target.rightHand, this.stroke + Math.PI, swimming);
    const kick = Math.sin(this.stroke * 2.2) * 0.12 * swimming;
    target.leftFoot[1] += kick;
    target.rightFoot[1] -= kick;
    return { poseRate: 6, balance: 0 };
  }

  private swimArm(hand: number[], phase: number, amount: number): void {
    hand[1] += (0.12 + Math.cos(phase) * 0.4 - hand[1]) * amount;
    hand[2] += (0.2 - Math.sin(phase) * 0.28 - hand[2]) * amount;
  }

  private animateTumble(time: number, elapsed: number): Motion {
    const { target } = this;
    const strength = Math.exp(-elapsed * 0.35);
    copyPose(target, TUMBLE);
    for (const [limb, axis, frequency, amplitude] of TUMBLE_SWINGS) {
      target[limb][axis] += Math.sin(time * frequency + axis * 2) * amplitude * strength;
    }
    target.spineSide += Math.sin(time * 3.3) * 0.3 * strength;
    return { poseRate: 8, balance: 0 };
  }

  private updateBalance(dt: number, amount: number, boardRotation: Quaternion): void {
    this.balanceTarget.identity();
    if (amount > 0) {
      const { x, y, z } = this.acceleration;
      const up = this.scratch.set(x * 0.55, GRAVITY + Math.max(-6, y * 0.3), z * 0.55).normalize();
      up.applyQuaternion(this.scratchRotation.copy(boardRotation).invert());
      up.z *= 0.45;
      this.balanceTarget.setFromUnitVectors(UP, up.normalize());
      const angle = 2 * Math.acos(Math.min(1, Math.abs(this.balanceTarget.w)));
      const limited = Math.min(1, 1 / Math.max(angle, 1e-3));
      this.balanceTarget.slerp(IDENTITY, 1 - amount * 0.85 * limited);
    }
    this.balance.slerp(this.balanceTarget, approach(7, dt));
  }

  private startFrameBlend(dt: number, inWater: boolean): void {
    if (inWater !== this.wasInWater) {
      this.wasInWater = inWater;
      this.frameBlend = 0;
      this.fromPosition.copy(this.position);
      this.fromRotation.copy(this.rotation);
    }
    this.frameBlend = Math.min(1, this.frameBlend + dt / (inWater ? 0.18 : 0.8));
  }

  private followSwimmer(dt: number, player: PlayerController, board: BoardPhysics, position: Vector3): void {
    this.position.copy(position);
    if (player.state === 'WIPEOUT') {
      board.swimmerRotation(this.rotation);
      return;
    }
    const velocity = board.swimmerVelocity;
    const isMoving = Math.hypot(velocity.x, velocity.z) > 0.3;
    const currentYaw = 2 * Math.atan2(this.rotation.y, this.rotation.w);
    const yaw = isMoving ? Math.atan2(velocity.x, velocity.z) : currentYaw;
    this.rotation.slerp(this.scratchRotation.setFromAxisAngle(UP, yaw), approach(4, dt));
  }
}
