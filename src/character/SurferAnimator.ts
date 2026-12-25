import { Quaternion, Vector3 } from 'three';
import { approach, clamp, clamp01, easeInOut } from '../core/math';
import type { BoardPhysics } from '../physics/BoardPhysics';
import type { BeachWalk } from '../player/BeachWalk';
import type { PlayerController } from '../player/PlayerController';
import type { Posture } from '../world/places';
import { FrameBlend } from './FrameBlend';
import { Gait, gaitOf } from './Gait';
import { holdCup, sipAt } from './holding';
import { paddlePose } from './paddlePose';
import {
  AIR,
  blendPose,
  CARRY_BOARD,
  CARVE_LEFT,
  CARVE_RIGHT,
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
  FREE_HANDS,
  WOBBLE,
} from './poses';
import { restPose } from './restPose';
import { Spring } from './Spring';
import { SurferRig } from './SurferRig';

interface Motion {
  poseRate: number;
  balance: number;
}

type Footing = 'board' | 'water' | 'land' | 'seat' | 'boat';

const BLEND_SECONDS: Record<Footing, number> = { board: 0.3, water: 0.18, land: 0.5, seat: 0.8, boat: 0.01 };
const LIE_DOWN = { seconds: 0.4, firstRate: 1, rate: 9 };
const STANDING_UP = { seconds: 0.7, firstRate: 8, gain: 60 };
const JUMP_ON = { perSpeed: 0.08, highest: 0.36, seconds: 0.5 };

const UP = new Vector3(0, 1, 0);
const IDENTITY = new Quaternion();
const GRAVITY = 9.81;
const MAX_ACCELERATION = 26;
const LOWEST_HIP = 0.3;
const AIRBORNE_SECONDS = 0.07;
const ARM_SWING = { perAcceleration: 0.011, farthest: 0.16 };
const LANDING_KICK = { perSpeed: 0.32, largest: 2.6 };
const LONGEST_SPRING_STEP = 1 / 40;
const HEAD_HEIGHT = 1.3;
const HEAD_CLEARANCE = 0.4;
const LEAN_AWAY = { gain: 6, strongest: 2.5, rate: 13 };
const BALANCE_RATE = 7;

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
  isHoldingCup = false;
  private readonly pose = clonePose(PRONE);
  private readonly target = clonePose(PRONE);
  private readonly weights = new Map<string, number>();
  private readonly balance = new Quaternion();
  private readonly balanceTarget = new Quaternion();
  private readonly lastVelocity = new Vector3();
  private readonly acceleration = new Vector3();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly frameBlend = new FrameBlend();
  private footing: Footing = 'board';
  private secondsOnFeet = 0;
  private readonly gaitWithBoard = new Gait(CARRY_BOARD, ['left']);
  private readonly gaitWithoutBoard = new Gait(FREE_HANDS, ['left', 'right']);
  private readonly scratch = new Vector3();
  private readonly scratchRotation = new Quaternion();
  private stroke = 0;
  private lean = 0;
  private turnLead = 0;
  private wasAirborne = false;
  private landingSpeed = 0;
  private readonly knees = new Spring(130, 13);
  private readonly armSwing = [new Spring(90, 9), new Spring(90, 9), new Spring(90, 9)];
  private readonly swing = new Vector3();
  private readonly leanAway = new Vector3();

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
    this.updateBalance(dt, motion.balance, board, boardRotation);

    this.changeFooting(player);
    if (this.footing === 'water') this.followSwimmer(dt, player, board, swimmerPosition);
    else if (this.footing === 'boat') this.standAt(player.boat.passenger, player.boat.rotation);
    else if (this.footing === 'board') this.standAt(boardPosition, boardRotation);
    else this.standAt(player.walk.position, player.walk.rotation);
    this.frameBlend.apply(this.rig.group, this.position, this.rotation, dt);
    this.rig.apply(this.pose, this.balance);
  }

  private standAt(position: Vector3, rotation: Quaternion): void {
    this.position.copy(position);
    this.rotation.copy(rotation);
  }

  private changeFooting(player: PlayerController): void {
    const footing = this.footingOf(player);
    if (footing === this.footing) return;
    const hop = footing === 'board' ? this.jumpHeight(player) : 0;
    if (footing === 'land') this.secondsOnFeet = 0;
    this.footing = footing;
    this.frameBlend.start(this.rig.group, hop > 0 ? JUMP_ON.seconds : BLEND_SECONDS[footing], hop);
  }

  private footingOf(player: PlayerController): Footing {
    switch (player.state) {
      case 'WIPEOUT':
      case 'SWIMMING':
        return 'water';
      case 'BOATING':
        return 'boat';
      case 'WALKING':
        return player.walk.seat ? 'seat' : 'land';
      default:
        return 'board';
    }
  }

  private jumpHeight(player: PlayerController): number {
    if (this.footing === 'boat') return JUMP_ON.highest;
    return this.footing === 'land' ? Math.min(JUMP_ON.highest, player.walk.speed * JUMP_ON.perSpeed) : 0;
  }

  private weight(name: string, target: number, rate: number, dt: number): number {
    const current = this.weights.get(name) ?? 0;
    const next = current + (target - current) * approach(rate, dt);
    this.weights.set(name, next);
    return next;
  }

  private trackAcceleration(dt: number, board: BoardPhysics): void {
    if (dt <= 0) return;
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
        this.settleBody();
        return this.animatePopup(player.popup);
      case 'RIDING':
      case 'AIRBORNE':
        return this.animateRiding(dt, time, player, board);
      case 'SWIMMING':
        return this.animateSwimming(dt, time, board);
      case 'WIPEOUT':
        return this.animateTumble(time, player.stateTime);
      case 'WALKING':
        return this.animateWalking(dt, time, player.walk);
      case 'BOATING':
        return this.animateResting(time, 'log');
    }
  }

  private animateWalking(dt: number, time: number, walk: BeachWalk): Motion {
    if (walk.seat) return this.animateResting(time, walk.seat.posture);
    const settled = clamp01(this.secondsOnFeet / STANDING_UP.seconds);
    this.secondsOnFeet += dt;
    const gait = gaitOf(walk, time);
    gait.moving = this.weight('walk', easeInOut(gait.moving), 12, dt);
    gait.running = this.weight('run', easeInOut(gait.running), 9, dt);
    const arms = walk.hasBoard ? this.gaitWithBoard : this.gaitWithoutBoard;
    arms.apply(this.target, gait);
    if (this.isHoldingCup) holdCup(this.target, sipAt(time) * (1 - gait.running));
    return { poseRate: STANDING_UP.firstRate + STANDING_UP.gain * settled * settled, balance: 0 };
  }

  private animateResting(time: number, posture: Posture): Motion {
    this.secondsOnFeet = 0;
    restPose(this.target, posture, time);
    if (this.isHoldingCup) holdCup(this.target, sipAt(time));
    return { poseRate: 5, balance: 0 };
  }

  private animatePaddling(dt: number, time: number, player: PlayerController): Motion {
    const { target } = this;
    const { input } = player;
    const paddling = this.weight('paddle', input.paddle, 5, dt);
    const sitting = this.weight('sit', player.sitting ? 1 : 0, 3.2, dt);
    this.stroke += dt * (3 + 2.6 * paddling + 3.2 * input.sprint);

    paddlePose(target, this.stroke, paddling);
    target.spineTwist -= input.steer * 0.16;
    target.headYaw += player.lookBack * 1.1 - input.steer * 0.4;

    blendPose(target, SIT, easeInOut(sitting));
    target.spinePitch += 0.03 * Math.sin(time * 1.4) * sitting;
    target.headYaw += Math.sin(time * 0.37) * 0.35 * sitting;
    const lyingDown = clamp01(player.stateTime / LIE_DOWN.seconds);
    return { poseRate: LIE_DOWN.firstRate + (LIE_DOWN.rate - LIE_DOWN.firstRate) * lyingDown, balance: 0 };
  }

  private animatePopup(progress: number): Motion {
    const { target } = this;
    if (progress < 0.38) {
      copyPose(target, PRONE);
      blendPose(target, PUSH, easeInOut(clamp01(progress / 0.38)));
    } else if (progress < 0.72) {
      copyPose(target, PUSH);
      blendPose(target, TUCK, easeInOut(clamp01((progress - 0.38) / 0.3)));
    } else {
      copyPose(target, TUCK);
      blendPose(target, CROUCH, easeInOut(clamp01((progress - 0.72) / 0.28)));
    }
    return { poseRate: 24, balance: clamp01((progress - 0.5) * 2) * 0.6 };
  }

  private animateRiding(dt: number, time: number, player: PlayerController, board: BoardPhysics): Motion {
    copyPose(this.target, STANCE);
    this.blendTurn(dt, player, board);
    this.blendStates(dt, time, player, board);
    this.leadWithHead(dt, player);
    this.absorbWater(dt, time, player, board);
    this.swingArms(dt, board);
    return { poseRate: 15, balance: 1 };
  }

  private blendTurn(dt: number, player: PlayerController, board: BoardPhysics): void {
    const { target } = this;
    const { lean, yawRate, speed, airTime } = board.tel;
    const wantedLean = airTime > AIRBORNE_SECONDS ? 0 : clamp(lean * 0.9 - yawRate * 0.22, -1, 1);
    this.lean += (wantedLean - this.lean) * approach(7, dt);
    blendPose(target, LEAN_LEFT, clamp01(-this.lean));
    blendPose(target, LEAN_RIGHT, clamp01(this.lean));

    const depth = clamp01((Math.abs(this.lean) - 0.55) * 3) * clamp01((speed - 6) / 4);
    const carve = easeInOut(this.weight('carve', player.inBarrel ? 0 : depth, 7, dt));
    blendPose(target, this.lean < 0 ? CARVE_LEFT : CARVE_RIGHT, carve);
    blendPose(target, CUTBACK, this.weight('cutback', player.maneuverPose === 'cutback' ? 0.85 : 0, 8, dt));
    blendPose(target, SNAP, this.weight('snap', player.maneuverPose === 'snap' ? 0.9 : 0, 11, dt));
  }

  private blendStates(dt: number, time: number, player: PlayerController, board: BoardPhysics): void {
    const { target } = this;
    const { grab } = player.trick;
    const isAirborne = board.tel.airTime > AIRBORNE_SECONDS;
    const ducking = this.leanAway.length() / LEAN_AWAY.strongest;
    blendPose(target, CROUCH, this.weight('crouch', Math.max(player.input.crouch, ducking), 9, dt));
    blendPose(target, TUBE, this.weight('tube', player.inBarrel ? 1 : 0, 6, dt));
    blendPose(target, AIR, this.weight('air', isAirborne ? 1 : 0, 10, dt));
    blendPose(target, INDY, this.weight('indy', grab === 'indy' ? 1 : 0, 14, dt));
    blendPose(target, MELON, this.weight('melon', grab === 'melon' ? 1 : 0, 14, dt));
    this.addWobble(this.weight('wobble', clamp01((0.62 - player.balance) * 2.2), 6, dt), time);
  }

  private leadWithHead(dt: number, player: PlayerController): void {
    const { target } = this;
    this.turnLead += (player.input.steer - this.turnLead) * approach(12, dt);
    const hipsBehind = this.turnLead - this.lean;
    target.headYaw = clamp(target.headYaw - this.turnLead * 0.45, -0.4, 1.25);
    target.spineTwist -= this.turnLead * 0.26 + hipsBehind * 0.14;
    target.hipYaw -= this.lean * 0.16;
  }

  private absorbWater(dt: number, time: number, player: PlayerController, board: BoardPhysics): void {
    const { target, knees } = this;
    const { airTime, speed } = board.tel;
    const isAirborne = airTime > AIRBORNE_SECONDS;
    if (this.wasAirborne && !isAirborne) {
      knees.kick(-Math.min(LANDING_KICK.largest, Math.abs(this.landingSpeed) * LANDING_KICK.perSpeed));
    }
    if (isAirborne) this.landingSpeed = Math.min(0, board.velocity.y);
    this.wasAirborne = isAirborne;

    const give = isAirborne ? 0 : clamp(-this.acceleration.y * 0.012, -0.16, 0.08);
    const { input } = player;
    const breathing = 0.012 * Math.sin(time * 5.1) * Math.min(1, speed / 8);
    target.hipY += knees.step(Math.min(dt, LONGEST_SPRING_STEP), give + input.pump * 0.1) + breathing;
    target.hipY = Math.max(LOWEST_HIP, target.hipY);
    target.hipZ += input.trim * 0.13;
    target.spinePitch += input.trim * 0.1;
  }

  private swingArms(dt: number, board: BoardPhysics): void {
    const { target, swing } = this;
    const bodyYaw = (target.hipYaw + target.spineTwist) * target.handsFollowChest;
    swing.copy(this.acceleration).applyQuaternion(this.scratchRotation.copy(board.rotation).invert());
    swing.applyAxisAngle(UP, -bodyYaw).multiplyScalar(-ARM_SWING.perAcceleration);
    swing.clampLength(0, ARM_SWING.farthest);
    const isGrabbing = (this.weights.get('indy') ?? 0) + (this.weights.get('melon') ?? 0);
    const freedom = 1 - clamp01(isGrabbing);
    this.armSwing.forEach((spring, axis) => {
      const offset = spring.step(Math.min(dt, LONGEST_SPRING_STEP), swing.getComponent(axis)) * freedom;
      target.leftHand[axis] += offset;
      target.rightHand[axis] += offset;
    });
  }

  private settleBody(): void {
    this.lean = 0;
    this.turnLead = 0;
    this.wasAirborne = false;
    this.knees.reset();
    this.armSwing.forEach((spring) => spring.reset());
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

  private leanAwayFromWater(board: BoardPhysics, boardRotation: Quaternion): Vector3 {
    const head = this.leanAway.copy(UP).applyQuaternion(this.balance).applyQuaternion(boardRotation);
    head.multiplyScalar(HEAD_HEIGHT).add(board.position);
    const { dist, nx, ny, nz } = board.waterNear(head);
    const strength = Math.max(0, HEAD_CLEARANCE - dist) * LEAN_AWAY.gain;
    return this.leanAway.set(nx, ny, nz).multiplyScalar(Math.min(LEAN_AWAY.strongest, strength));
  }

  private updateBalance(dt: number, amount: number, board: BoardPhysics, boardRotation: Quaternion): void {
    const leanAway = amount > 0 ? this.leanAwayFromWater(board, boardRotation) : this.leanAway.set(0, 0, 0);
    const rate = leanAway.lengthSq() > 0 ? LEAN_AWAY.rate : BALANCE_RATE;
    this.balanceTarget.identity();
    if (amount > 0) {
      const { x, y, z } = this.acceleration;
      const up = this.scratch.set(x * 0.55, GRAVITY + Math.max(-6, y * 0.3), z * 0.55).normalize();
      up.add(leanAway);
      up.applyQuaternion(this.scratchRotation.copy(boardRotation).invert());
      up.z *= 0.45;
      this.balanceTarget.setFromUnitVectors(UP, up.normalize());
      const angle = 2 * Math.acos(Math.min(1, Math.abs(this.balanceTarget.w)));
      const limited = Math.min(1, 1 / Math.max(angle, 1e-3));
      this.balanceTarget.slerp(IDENTITY, 1 - amount * 0.85 * limited);
    }
    this.balance.slerp(this.balanceTarget, approach(rate, dt));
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
