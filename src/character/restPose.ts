import type { Posture } from '../world/places';
import { AT_TABLE, BENCH, copyPose, LOUNGE, SUNBATHE, SWING_SEAT, type Pose } from './poses';

const RESTING: Record<Posture, Pose> = {
  beanBag: LOUNGE,
  sunbed: SUNBATHE,
  log: BENCH,
  swing: SWING_SEAT,
  chair: AT_TABLE,
};

export function restPose(target: Pose, posture: Posture, time: number): void {
  copyPose(target, RESTING[posture]);
  target.spinePitch += 0.018 * Math.sin(time * 1.3);
  target.headYaw += 0.3 * Math.sin(time * 0.27) + 0.1 * Math.sin(time * 0.71);
  target.headPitch += 0.05 * Math.sin(time * 0.43);
  target.leftFoot[4] += 0.1 * Math.max(0, Math.sin(time * 1.9)) * Math.max(0, Math.sin(time * 0.2));
}
