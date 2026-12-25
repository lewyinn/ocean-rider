import type { Quaternion, Vector3 } from 'three';
import { Gait, gaitOf } from '../character/Gait';
import { FREE_HANDS, type Pose } from '../character/poses';
import { clamp, wrapAngle } from '../core/math';
import { BeachWalk, type WalkIntent } from '../player/BeachWalk';
import { Attention } from './Attention';
import type { Look } from './looks';
import type { FigureKind, Role, Surroundings } from './Role';
import type { Voice } from './voices';

const TURN_GAIN = 1.6;
const FACING = 0.12;
const STANDING_SPEED = 0.3;

export abstract class Pedestrian implements Role {
  readonly isSolid = true;
  readonly attention = new Attention();
  protected readonly walk = new BeachWalk();
  private readonly gait = new Gait(FREE_HANDS, ['left', 'right']);

  constructor(
    readonly look: Look,
    readonly voice: Voice,
    readonly rainTolerance: number,
  ) {}

  get position(): Vector3 {
    return this.walk.position;
  }

  get rotation(): Quaternion {
    return this.walk.rotation;
  }

  get figure(): FigureKind {
    if (Math.abs(this.walk.speed) < STANDING_SPEED) return 'standing';
    return this.walk.stride % 1 < 0.5 ? 'stepLeft' : 'stepRight';
  }

  update(dt: number, around: Surroundings): void {
    const { attention, walk } = this;
    const stepsTaken = Math.floor(walk.stride * 2);
    const intent = attention.listener
      ? this.turnTo(attention.headingFrom(walk.position, walk.heading))
      : this.chooseWay(dt, around);
    walk.step(dt, intent, around.time);
    if (Math.floor(walk.stride * 2) !== stepsTaken) around.footstep(walk.footfall);
  }

  animate(target: Pose, time: number): void {
    const { heading, position } = this.walk;
    this.gait.apply(target, gaitOf(this.walk, time));
    this.attention.express(target, position, heading, time);
  }

  protected startAt(x: number, z: number, heading: number): void {
    this.walk.begin(x, z, heading);
    this.walk.hasBoard = false;
  }

  protected steerTo(heading: number): number {
    return clamp(-wrapAngle(heading - this.walk.heading) * TURN_GAIN, -1, 1);
  }

  protected turnTo(heading: number): WalkIntent {
    const isFacing = Math.abs(wrapAngle(heading - this.walk.heading)) < FACING;
    return { steer: isFacing ? 0 : this.steerTo(heading), forward: false, back: false, shift: false };
  }

  protected abstract chooseWay(dt: number, around: Surroundings): WalkIntent;
}
