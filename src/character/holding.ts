import { easeInOut, lerp, smooth } from '../core/math';
import type { Pose } from './poses';

interface ArmPlace {
  hand: readonly number[];
  elbow: readonly number[];
  palm: readonly number[];
}

const AT_CHEST: ArmPlace = { hand: [0.17, -0.13, 0.33], elbow: [0.5, -0.8, -0.1], palm: [-1, 0.1, 0.1] };
const AT_MOUTH: ArmPlace = { hand: [0.075, 0.2, 0.25], elbow: [0.8, -0.5, 0.1], palm: [-0.8, 0.1, -0.5] };
const UNDER_TRAY: ArmPlace = { hand: [0.24, -0.02, 0.3], elbow: [0.5, -0.9, -0.2], palm: [0, 1, 0.1] };
const SIP = { headBack: 0.12, every: 7.5, lasts: 2.6 };

function placeLeftArm(target: Pose, from: ArmPlace, to: ArmPlace, share: number): void {
  for (let axis = 0; axis < 3; axis++) {
    target.leftHand[axis] = lerp(from.hand[axis], to.hand[axis], share);
    target.leftElbow[axis] = lerp(from.elbow[axis], to.elbow[axis], share);
    target.leftPalm[axis] = lerp(from.palm[axis], to.palm[axis], share);
  }
  target.holding = 1;
}

export function holdCup(target: Pose, sip: number): void {
  const raised = easeInOut(sip);
  placeLeftArm(target, AT_CHEST, AT_MOUTH, raised);
  target.headPitch -= SIP.headBack * raised;
  target.fingerCurl = 0.5;
}

export function carryTray(target: Pose): void {
  placeLeftArm(target, UNDER_TRAY, UNDER_TRAY, 0);
  target.fingerCurl = 0.12;
}

export function sipAt(time: number): number {
  const moment = ((time % SIP.every) + SIP.every) % SIP.every;
  const edge = SIP.lasts * 0.3;
  return smooth(0, edge, moment) * smooth(SIP.lasts, SIP.lasts - edge, moment);
}
