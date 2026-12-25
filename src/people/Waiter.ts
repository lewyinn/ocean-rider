import type { Handheld } from '../character/handheld';
import { carryTray } from '../character/holding';
import type { Pose } from '../character/poses';
import type { WalkIntent } from '../player/BeachWalk';
import type { GroundPoint } from '../world/places';
import type { Eatery } from '../world/townLayout';
import { staffLook } from './looks';
import { Pedestrian } from './Pedestrian';
import { RAIN_TOLERANCE } from './Role';
import { createVoice } from './voices';

const ARRIVAL = { counter: 0.5, table: 1.35 };
const SECONDS = { serving: 3.2, waitingAtCounter: 5, longestWalk: 12 };

export class Waiter extends Pedestrian {
  readonly isLively = true;
  private goal: GroundPoint;
  private isServing = false;
  private walkedFor = 0;
  private restLeft: number;

  constructor(
    private readonly eatery: Eatery,
    private readonly random: () => number,
  ) {
    const look = staffLook(random);
    super(look, createVoice('staff', look.body, random), RAIN_TOLERANCE.sheltered);
    const { pickUp } = eatery;
    this.goal = pickUp;
    this.restLeft = random() * SECONDS.waitingAtCounter;
    this.startAt(pickUp.x, pickUp.z, pickUp.yaw);
  }

  get carries(): Handheld | undefined {
    return this.isServing ? 'tray' : undefined;
  }

  override animate(target: Pose, time: number): void {
    super.animate(target, time);
    if (this.isServing) carryTray(target);
  }

  protected chooseWay(dt: number): WalkIntent {
    const { position } = this.walk;
    const heading = Math.atan2(this.goal.x - position.x, this.goal.z - position.z);
    if (this.restLeft > 0) {
      this.restLeft -= dt;
      if (this.restLeft <= 0) this.chooseGoal();
      return this.turnTo(this.isServing ? heading : this.eatery.pickUp.yaw);
    }
    this.walkedFor += dt;
    const distance = Math.hypot(this.goal.x - position.x, this.goal.z - position.z);
    const hasArrived = distance < (this.isServing ? ARRIVAL.table : ARRIVAL.counter);
    if (hasArrived || this.walkedFor > SECONDS.longestWalk) this.rest();
    return { steer: this.steerTo(heading), forward: true, back: false, shift: false };
  }

  private rest(): void {
    this.restLeft = this.isServing ? SECONDS.serving : SECONDS.waitingAtCounter;
  }

  private chooseGoal(): void {
    const { pickUp, tables } = this.eatery;
    this.walkedFor = 0;
    this.isServing = !this.isServing;
    this.goal = this.isServing ? tables[Math.floor(this.random() * tables.length)] : pickUp;
  }
}
