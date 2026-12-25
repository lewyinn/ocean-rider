import type { Vector3 } from 'three';
import type { Pose } from '../character/poses';
import { clamp, lerp, smooth, wrapAngle } from '../core/math';

const NECK_REACH = 1.15;
const NOD = { size: 0.06, rate: 2.6 };
const WAVE = {
  seconds: 1.7,
  hand: [-0.36, 0.27, 0.2],
  elbow: [-0.9, -0.5, 0],
  palm: [0.1, 0, 1],
  swing: 0.09,
  rate: 11,
};

export class Attention {
  listener: Vector3 | null = null;
  private since: number | null = null;

  headingFrom({ x, z }: Vector3, otherwise: number): number {
    return this.listener ? Math.atan2(this.listener.x - x, this.listener.z - z) : otherwise;
  }

  express(target: Pose, position: Vector3, yaw: number, time: number): void {
    if (!this.listener) {
      this.since = null;
      return;
    }
    this.since ??= time;
    const angle = clamp(wrapAngle(this.headingFrom(position, yaw) - yaw), -NECK_REACH, NECK_REACH);
    target.headYaw = angle - target.hipYaw - target.spineTwist;
    target.headPitch += NOD.size * Math.sin(time * NOD.rate);
    this.waveHand(target, time - this.since);
  }

  private waveHand(target: Pose, elapsed: number): void {
    const { elbow, hand, palm, rate, seconds, swing } = WAVE;
    const raised = target.handsFollowChest * smooth(0, 0.35, elapsed) * smooth(seconds, seconds - 0.4, elapsed);
    if (raised <= 0) return;
    for (let axis = 0; axis < 3; axis++) {
      target.rightHand[axis] = lerp(target.rightHand[axis], hand[axis], raised);
      target.rightElbow[axis] = lerp(target.rightElbow[axis], elbow[axis], raised);
      target.rightPalm[axis] = lerp(target.rightPalm[axis], palm[axis], raised);
    }
    target.rightHand[0] += swing * Math.sin(elapsed * rate) * raised;
    target.fingerCurl *= 1 - 0.7 * raised;
  }
}
