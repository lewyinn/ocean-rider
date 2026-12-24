import { clamp01, lerp } from '../core/math';
import type { BeachWalk } from '../player/BeachWalk';
import { clonePose, copyPose, type Pose } from './poses';

interface GaitInput {
  phase: number;
  strideLength: number;
  moving: number;
  running: number;
  turnRate: number;
  speed: number;
  acceleration: number;
  slope: number;
  waterDepth: number;
  time: number;
}

type Arm = 'left' | 'right';

interface FootTracks {
  reach: readonly number[];
  lift: readonly number[];
  toes: readonly number[];
}

interface BodyMotion {
  hipDrop: number;
  bounce: number;
  lowestPhase: number;
  sway: number;
  hipTurn: number;
  chestTurn: number;
  hipTilt: number;
  lean: number;
  footSide: number;
  armSwing: number;
  armOffset: number;
  elbowBend: number;
  elbowPump: number;
  handInward: number;
}

const WALK_FEET: FootTracks = {
  reach: [0.28, 0.197, 0.113, 0.03, -0.053, -0.137, -0.22, -0.298, -0.29, -0.13, 0.1, 0.255],
  lift: [0.018, 0, 0, 0, 0, 0.01, 0.045, 0.1, 0.16, 0.14, 0.085, 0.045],
  toes: [-0.3, -0.06, 0, 0, 0, 0.1, 0.36, 0.8, 0.95, 0.5, 0.02, -0.24],
};

const RUN_FEET: FootTracks = {
  reach: [0.13, 0.047, -0.037, -0.12, -0.2, -0.25, -0.235, -0.15, -0.02, 0.11, 0.185, 0.185],
  lift: [0.01, 0, 0.005, 0.05, 0.15, 0.31, 0.43, 0.46, 0.38, 0.26, 0.14, 0.055],
  toes: [-0.08, 0, 0.06, 0.4, 0.9, 1.3, 1.5, 1.35, 0.95, 0.42, 0.02, -0.1],
};

const WALK_BODY: BodyMotion = {
  hipDrop: 0.03,
  bounce: 0.016,
  lowestPhase: 0.03,
  sway: 0.024,
  hipTurn: 0.12,
  chestTurn: 0.1,
  hipTilt: 0.045,
  lean: 0.03,
  footSide: 0.085,
  armSwing: 0.4,
  armOffset: 0.02,
  elbowBend: 0.3,
  elbowPump: 0.12,
  handInward: 0.05,
};

const RUN_BODY: BodyMotion = {
  hipDrop: 0.055,
  bounce: 0.04,
  lowestPhase: 0.15,
  sway: 0.012,
  hipTurn: 0.17,
  chestTurn: 0.15,
  hipTilt: 0.06,
  lean: 0.13,
  footSide: 0.06,
  armSwing: 0.72,
  armOffset: -0.18,
  elbowBend: 1.55,
  elbowPump: 0.22,
  handInward: 0.32,
};

const LEFT_SHOULDER = [0.213, 0.111, 0.068];
const UPPER_ARM = 0.258;
const FOREARM = 0.273;
const ELBOW_SPLAY = 0.28;
const FULL_TURN = Math.PI * 2;
const LEAN_PER_ACCELERATION = 0.022;
const BANK_PER_TURN = 0.028;
const WADING_LIFT = 0.7;
const FULL_STEP_SPEED = 0.7;
const RUNNING = { from: 2, to: 3.2 };

const AT_REST: Omit<GaitInput, 'time'> = {
  phase: 0,
  strideLength: 0,
  moving: 0,
  running: 0,
  turnRate: 0,
  speed: 0,
  acceleration: 0,
  slope: 0,
  waterDepth: 0,
};

export function gaitOf(walk: BeachWalk, time: number): GaitInput {
  const { acceleration, pace, slope, speed, stride, strideLength, turnRate, waterDepth } = walk;
  const moving = clamp01(pace / FULL_STEP_SPEED);
  const running = clamp01((pace - RUNNING.from) / (RUNNING.to - RUNNING.from));
  return { phase: stride, strideLength, moving, running, turnRate, speed, acceleration, slope, waterDepth, time };
}

export function gaitAtRest(time: number): GaitInput {
  return { ...AT_REST, time };
}

function sampleTrack(track: readonly number[], phase: number): number {
  const count = track.length;
  const position = (phase - Math.floor(phase)) * count;
  const index = Math.floor(position);
  const t = position - index;
  const at = (offset: number) => track[(index + offset + count) % count];
  const start = at(0);
  const end = at(1);
  const startSlope = (end - at(-1)) / 2;
  const endSlope = (at(2) - start) / 2;
  const curve = (2 * start - 2 * end + startSlope + endSlope) * t + (3 * end - 3 * start - 2 * startSlope - endSlope);
  return (curve * t + startSlope) * t + start;
}

function mixBody(running: number): BodyMotion {
  const body = { ...WALK_BODY };
  for (const key of Object.keys(body) as (keyof BodyMotion)[]) {
    body[key] = lerp(WALK_BODY[key], RUN_BODY[key], running);
  }
  return body;
}

export class Gait {
  private readonly standing: Pose;

  constructor(
    standing: Pose,
    private readonly freeArms: readonly Arm[],
  ) {
    this.standing = clonePose(standing);
  }

  apply(target: Pose, input: GaitInput): void {
    const body = mixBody(input.running);
    copyPose(target, this.standing);
    this.placeFoot(target.leftFoot, input.phase, 1, input, body);
    this.placeFoot(target.rightFoot, input.phase + 0.5, -1, input, body);
    this.moveHips(target, input, body);
    this.moveChestAndHead(target, input, body);
    for (const arm of this.freeArms) this.swingArm(target, arm, input, body);
    this.standAtEase(target, input);
  }

  private placeFoot(foot: number[], phase: number, side: number, input: GaitInput, body: BodyMotion): void {
    const { moving, running, strideLength, slope, turnRate, speed } = input;
    const track = (name: keyof FootTracks) =>
      lerp(sampleTrack(WALK_FEET[name], phase), sampleTrack(RUN_FEET[name], phase), running);
    const lift = track('lift') * (1 + WADING_LIFT * Math.min(1, input.waterDepth * 2));
    foot[0] = lerp(foot[0], side * body.footSide - turnRate * speed * BANK_PER_TURN * 0.6, moving);
    foot[2] = lerp(foot[2], track('reach') * strideLength, moving);
    foot[1] += moving * lift + foot[2] * slope;
    foot[3] *= 1 - 0.6 * moving;
    foot[4] += moving * track('toes');
  }

  private moveHips(target: Pose, input: GaitInput, body: BodyMotion): void {
    const { acceleration, moving, phase, speed, turnRate } = input;
    const cycle = phase * FULL_TURN;
    const bank = turnRate * speed * BANK_PER_TURN;
    const overStandingFoot = Math.cos(cycle - 0.3 * FULL_TURN);
    target.hipY -= moving * (body.hipDrop + body.bounce * Math.cos(2 * (cycle - body.lowestPhase * FULL_TURN)));
    target.hipX += moving * body.sway * overStandingFoot + bank * 0.4;
    target.hipYaw -= moving * body.hipTurn * Math.cos(cycle);
    target.hipRoll += moving * body.hipTilt * overStandingFoot - bank;
    target.hipPitch += moving * body.lean + acceleration * LEAN_PER_ACCELERATION;
  }

  private moveChestAndHead(target: Pose, input: GaitInput, body: BodyMotion): void {
    const { moving, phase, turnRate } = input;
    const chestYaw = moving * body.chestTurn * Math.cos(phase * FULL_TURN);
    target.spineTwist += chestYaw - target.hipYaw;
    target.spineSide -= target.hipRoll * 0.75;
    target.spinePitch += moving * body.lean * 0.5;
    target.headPitch -= (target.hipPitch + target.spinePitch) * 0.75;
    target.headYaw += turnRate * 0.22 - chestYaw;
    target.headRoll -= (target.hipRoll + target.spineSide) * 0.6;
  }

  private swingArm(target: Pose, arm: Arm, input: GaitInput, body: BodyMotion): void {
    const { moving, phase, running } = input;
    const side = arm === 'left' ? 1 : -1;
    const hand = target[`${arm}Hand`];
    const forward = -side * Math.cos(phase * FULL_TURN - 0.25 * running);
    const shoulder = moving * (body.armOffset + body.armSwing * forward) + (1 - moving) * 0.06;
    const elbow = shoulder + lerp(0.24, body.elbowBend + body.elbowPump * forward, moving);
    const inward = moving * body.handInward * (0.6 + 0.4 * forward);
    const elbowPoint = [
      side * UPPER_ARM * ELBOW_SPLAY,
      -UPPER_ARM * Math.cos(shoulder) * 0.96,
      UPPER_ARM * Math.sin(shoulder) * 0.96,
    ];
    hand[0] = side * (LEFT_SHOULDER[0] - FOREARM * inward) + elbowPoint[0];
    hand[1] = LEFT_SHOULDER[1] + elbowPoint[1] - FOREARM * Math.cos(elbow) * (1 - 0.3 * inward);
    hand[2] = LEFT_SHOULDER[2] + elbowPoint[2] + FOREARM * Math.sin(elbow) * (1 - 0.3 * inward);
    target[`${arm}Elbow`].splice(0, 3, ...elbowPoint);
    target[`${arm}Shrug`] += moving * running * 0.12 * forward;
  }

  private standAtEase(target: Pose, input: GaitInput): void {
    const { time } = input;
    const resting = 1 - input.moving;
    const shift = Math.sin(time * 0.42) * resting;
    target.hipX += 0.022 * shift;
    target.hipRoll += 0.03 * shift;
    target.spineSide -= 0.035 * shift;
    target.spinePitch += 0.014 * Math.sin(time * 1.5);
    target.leftShrug += 0.05 * Math.sin(time * 1.5 - 0.4) * resting;
    target.headYaw += (0.32 * Math.sin(time * 0.31) + 0.12 * Math.sin(time * 0.83)) * resting;
  }
}
