import { copyPose, PRONE, type Pose } from './poses';

function moveArm(hand: number[], palm: number[], side: number, phase: number, amount: number): void {
  const height = Math.sin(phase);
  const pull = Math.max(0, -height);
  const lift = height < 0 ? height * 0.4 : height * 0.2;
  hand[0] += (side * (0.35 + 0.08 * Math.abs(height)) - hand[0]) * amount;
  hand[1] += (lift + 0.06 - hand[1]) * amount;
  hand[2] += (0.38 + Math.cos(phase) * 0.42 - hand[2]) * amount;
  palm[2] -= pull * amount;
}

export function paddlePose(target: Pose, stroke: number, amount: number): void {
  copyPose(target, PRONE);
  moveArm(target.leftHand, target.leftPalm, 1, stroke, amount);
  moveArm(target.rightHand, target.rightPalm, -1, stroke + Math.PI, amount);
  target.palmFlat *= 1 - amount;

  const roll = Math.sin(stroke) * 0.1 * amount;
  target.hipRoll += roll;
  target.spineSide += roll;
  target.leftShrug = Math.cos(stroke) * 0.35 * amount;
  target.rightShrug = -target.leftShrug;
  const kick = Math.sin(stroke * 2) * 0.05 * amount;
  target.leftFoot[1] += kick;
  target.rightFoot[1] -= kick;
}
