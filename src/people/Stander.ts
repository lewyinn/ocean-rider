import { Quaternion, Vector3 } from 'three';
import { Gait, gaitAtRest } from '../character/Gait';
import { FREE_HANDS, type Pose } from '../character/poses';
import { approach, wrapAngle } from '../core/math';
import type { StandingPlace } from '../world/places';
import { Attention } from './Attention';
import type { Look } from './looks';
import type { FigureKind, Role } from './Role';
import type { Voice } from './voices';

const UP = new Vector3(0, 1, 0);
const TURN_RATE = 4;
const TALKING = { seconds: 5.2, handLift: 0.34, handReach: 0.2 };

export class Stander implements Role {
  readonly position: Vector3;
  readonly rotation = new Quaternion();
  readonly figure: FigureKind = 'standing';
  readonly isSolid = true;
  readonly attention = new Attention();
  protected yaw: number;
  private readonly gait = new Gait(FREE_HANDS, ['left', 'right']);

  constructor(
    protected readonly place: StandingPlace,
    readonly look: Look,
    readonly voice: Voice,
    readonly rainTolerance: number,
    private readonly timeOffset: number,
  ) {
    this.position = new Vector3(place.x, place.y, place.z);
    this.yaw = place.yaw;
    this.rotation.setFromAxisAngle(UP, this.yaw);
  }

  update(dt: number): void {
    const wanted = this.attention.headingFrom(this.position, this.place.yaw);
    this.yaw += wrapAngle(wanted - this.yaw) * approach(TURN_RATE, dt);
    this.rotation.setFromAxisAngle(UP, this.yaw);
  }

  animate(target: Pose, time: number): void {
    this.gait.apply(target, gaitAtRest(time + this.timeOffset));
    this.act(target, time);
    this.attention.express(target, this.position, this.yaw, time);
  }

  protected act(target: Pose, time: number): void {
    const now = time + this.timeOffset;
    const turn = Math.sin((now * Math.PI * 2) / TALKING.seconds);
    const lift = Math.max(0, turn) ** 0.6 * (0.8 + 0.2 * Math.sin(now * 4.1));
    target.rightHand[1] += TALKING.handLift * lift;
    target.rightHand[2] += TALKING.handReach * lift;
    target.headPitch += 0.06 * Math.max(0, Math.sin(now * 3.1)) * Math.max(0, -turn);
  }
}
