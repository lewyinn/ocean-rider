import type { Vector3 } from 'three';
import { clamp } from '../core/math';
import type { WalkIntent } from '../player/BeachWalk';
import { shoreline } from '../world/terrainShape';
import { randomLook } from './looks';
import { Pedestrian } from './Pedestrian';
import { RAIN_TOLERANCE, type Surroundings } from './Role';
import { createVoice } from './voices';

export interface StrollPlan {
  centre: number;
  inland: number;
  reach: number;
  isJogging: boolean;
}

const STEERING = { towardsLine: 0.22, sharpest: 0.7 };
const PERSONAL_SPACE = 1.9;
const PATIENCE_SECONDS = 2.5;

export class Stroller extends Pedestrian {
  private direction: number;
  private waited = 0;

  constructor(
    private readonly plan: StrollPlan,
    random: () => number,
  ) {
    const look = randomLook(random);
    const voice = createVoice(plan.isJogging ? 'jogging' : 'walking', look.body, random);
    super(look, voice, plan.isJogging ? RAIN_TOLERANCE.sheltered : RAIN_TOLERANCE.sunbather);
    const { centre, inland } = plan;
    this.direction = Math.sin(centre + inland * 7) > 0 ? 1 : -1;
    this.startAt(centre, shoreline(centre) + inland, (this.direction * Math.PI) / 2);
  }

  protected chooseWay(dt: number, { player }: Surroundings): WalkIntent {
    const { centre, inland, isJogging, reach } = this.plan;
    const { position } = this.walk;
    if ((position.x - centre) * this.direction > reach) this.direction *= -1;
    const offLine = shoreline(position.x) + inland - position.z;
    const towardsLine = clamp(offLine * STEERING.towardsLine, -STEERING.sharpest, STEERING.sharpest);
    const steer = this.steerTo(Math.atan2(this.direction, towardsLine));
    const isBlocked = this.isBlockedBy(player);
    this.waitForWay(dt, isBlocked);
    return { steer: isBlocked ? 0 : steer, forward: !isBlocked, back: false, shift: isJogging };
  }

  private isBlockedBy(player: Vector3): boolean {
    const { position } = this.walk;
    const offsetX = player.x - position.x;
    const isAhead = offsetX * this.direction > -0.2;
    return isAhead && Math.hypot(offsetX, player.z - position.z) < PERSONAL_SPACE;
  }

  private waitForWay(dt: number, isBlocked: boolean): void {
    this.waited = isBlocked ? this.waited + dt : 0;
    if (this.waited < PATIENCE_SECONDS) return;
    this.waited = 0;
    this.direction *= -1;
  }
}
