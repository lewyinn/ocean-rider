const NUMBER_KEYS = [
  'hipX',
  'hipY',
  'hipZ',
  'hipYaw',
  'hipPitch',
  'hipRoll',
  'spinePitch',
  'spineTwist',
  'spineSide',
  'headYaw',
  'headPitch',
  'headRoll',
  'leftShrug',
  'rightShrug',
  'handsFollowChest',
  'holding',
  'palmFlat',
  'fingerCurl',
] as const;

const VECTOR_KEYS = [
  'leftFoot',
  'rightFoot',
  'leftKnee',
  'rightKnee',
  'leftHand',
  'rightHand',
  'leftElbow',
  'rightElbow',
  'leftPalm',
  'rightPalm',
] as const;

export type Pose = Record<(typeof NUMBER_KEYS)[number], number> & Record<(typeof VECTOR_KEYS)[number], number[]>;

const QUARTER_TURN = Math.PI / 2;
const DECK = 0.035;
const WRIST_ON_DECK = 0.075;

export const STANCE: Pose = {
  hipX: 0.05,
  hipY: 0.7,
  hipZ: -0.08,
  hipYaw: -QUARTER_TURN + 0.32,
  hipPitch: 0.2,
  hipRoll: 0,
  spinePitch: 0.34,
  spineTwist: 0.34,
  spineSide: 0,
  headYaw: 0.72,
  headPitch: -0.22,
  headRoll: 0,
  leftShrug: 0,
  rightShrug: 0,
  handsFollowChest: 1,
  holding: 0,
  palmFlat: 0,
  fingerCurl: 0.2,
  leftFoot: [0.02, DECK, 0.27, -1.0, 0],
  rightFoot: [0.03, DECK, -0.46, -1.62, 0],
  leftKnee: [-0.75, 0.1, 0.62],
  rightKnee: [-0.95, 0.1, -0.1],
  leftHand: [0.56, -0.06, 0.28],
  rightHand: [-0.46, -0.06, 0.3],
  leftElbow: [0.2, -0.9, -0.5],
  rightElbow: [-0.3, -0.9, -0.5],
  leftPalm: [-0.2, -1, 0.1],
  rightPalm: [0.2, -1, 0.1],
};

export const CROUCH: Pose = {
  ...STANCE,
  hipX: 0.1,
  hipY: 0.47,
  hipPitch: 0.42,
  spinePitch: 0.58,
  headYaw: 0.85,
  headPitch: -0.6,
  leftKnee: [-0.8, 0.15, 0.7],
  rightKnee: [-0.8, 0.1, 0.35],
  leftHand: [0.5, -0.1, 0.36],
  rightHand: [-0.42, -0.08, 0.34],
};

export const TUBE: Pose = {
  ...CROUCH,
  hipY: 0.42,
  spineTwist: 0.55,
  leftHand: [0.46, -0.14, 0.38],
  rightHand: [-0.54, 0.1, 0.24],
};

export const LEAN_LEFT: Pose = {
  ...STANCE,
  hipX: 0.17,
  hipY: 0.6,
  hipPitch: 0.02,
  spinePitch: 0.18,
  spineSide: -0.1,
  leftHand: [0.54, 0.02, 0.26],
  rightHand: [-0.52, 0.06, 0.22],
};

export const LEAN_RIGHT: Pose = {
  ...STANCE,
  hipX: -0.06,
  hipY: 0.54,
  hipPitch: 0.42,
  spinePitch: 0.52,
  leftHand: [0.54, -0.08, 0.3],
  rightHand: [-0.4, -0.24, 0.34],
};

export const CARVE_LEFT: Pose = {
  ...LEAN_LEFT,
  hipX: 0.3,
  hipY: 0.42,
  hipPitch: -0.12,
  spinePitch: 0.12,
  spineSide: -0.22,
  headPitch: -0.12,
  handsFollowChest: 0,
  leftHand: [0.72, 0.34, 0.24],
  rightHand: [-0.28, 1.02, -0.34],
  leftElbow: [0.3, 0.5, -0.7],
  rightElbow: [0.1, -0.8, -0.6],
  leftPalm: [0.1, -1, 0.1],
  rightPalm: [-0.2, -1, 0],
};

export const CARVE_RIGHT: Pose = {
  ...LEAN_RIGHT,
  hipX: -0.02,
  hipY: 0.43,
  hipPitch: 0.6,
  spinePitch: 0.62,
  spineSide: 0.12,
  headPitch: -0.55,
  handsFollowChest: 0,
  leftHand: [-0.38, 0.96, 0.66],
  rightHand: [-0.76, 0.3, -0.16],
  leftElbow: [0.4, -0.8, 0.1],
  rightElbow: [0.1, 0.4, -0.9],
  leftPalm: [0, -1, 0.1],
  rightPalm: [-0.1, -1, 0.1],
};

export const CUTBACK: Pose = {
  ...LEAN_LEFT,
  hipY: 0.52,
  spineTwist: -0.25,
  headYaw: 0.35,
  leftHand: [0.42, 0.06, 0.38],
  rightHand: [-0.54, 0.1, 0.14],
};

export const SNAP: Pose = {
  ...LEAN_RIGHT,
  hipY: 0.46,
  hipZ: -0.18,
  spineTwist: 0.85,
  headYaw: 0.9,
  leftHand: [0.36, 0, 0.42],
  rightHand: [-0.54, 0.08, 0.16],
};

export const AIR: Pose = {
  ...CROUCH,
  hipY: 0.4,
  spinePitch: 0.7,
  leftHand: [0.56, 0.1, 0.22],
  rightHand: [-0.3, -0.32, 0.34],
};

export const INDY: Pose = {
  ...AIR,
  hipX: 0.14,
  hipY: 0.38,
  hipPitch: 0.55,
  spinePitch: 0.75,
  spineSide: 0.1,
  handsFollowChest: 0,
  fingerCurl: 0.75,
  leftHand: [0.32, 0.98, 0.5],
  rightHand: [-0.27, 0.05, -0.02],
  leftElbow: [0.5, -0.6, 0.1],
  rightElbow: [-0.8, 0.2, -0.5],
  leftPalm: [0, -1, 0.3],
  rightPalm: [1, 0.2, 0],
};

export const MELON: Pose = {
  ...AIR,
  hipX: 0.02,
  hipY: 0.36,
  hipPitch: 0.35,
  spinePitch: 0.55,
  spineTwist: 0.5,
  spineSide: -0.15,
  handsFollowChest: 0,
  fingerCurl: 0.75,
  leftHand: [0.27, 0.05, 0.12],
  rightHand: [-0.5, 0.95, -0.35],
  leftElbow: [0.9, 0.3, 0.2],
  rightElbow: [-0.3, -0.7, -0.5],
  leftPalm: [-1, 0.2, 0],
  rightPalm: [0, -1, -0.3],
};

export const WOBBLE: Pose = {
  ...STANCE,
  hipY: 0.62,
  spineSide: 0.18,
  leftHand: [0.62, 0.14, 0.14],
  rightHand: [-0.62, 0.16, 0.12],
};

export const PRONE: Pose = {
  hipX: 0,
  hipY: 0.155,
  hipZ: -0.3,
  hipYaw: 0,
  hipPitch: QUARTER_TURN - 0.03,
  hipRoll: 0,
  spinePitch: -0.42,
  spineTwist: 0,
  spineSide: 0,
  headYaw: 0,
  headPitch: -0.72,
  headRoll: 0,
  leftShrug: 0,
  rightShrug: 0,
  handsFollowChest: 0,
  holding: 0,
  palmFlat: 1,
  fingerCurl: 0.06,
  leftFoot: [0.1, 0.03, -1.18, 0.1, 2.7],
  rightFoot: [-0.1, 0.03, -1.18, -0.1, 2.7],
  leftKnee: [0.15, -1, 0],
  rightKnee: [-0.15, -1, 0],
  leftHand: [0.2, WRIST_ON_DECK, 0.32],
  rightHand: [-0.2, WRIST_ON_DECK, 0.32],
  leftElbow: [0.8, 0.3, -0.6],
  rightElbow: [-0.8, 0.3, -0.6],
  leftPalm: [0, -1, 0],
  rightPalm: [0, -1, 0],
};

export const SIT: Pose = {
  ...PRONE,
  hipY: 0.16,
  hipZ: -0.28,
  hipPitch: 0.08,
  spinePitch: 0.18,
  headPitch: -0.12,
  palmFlat: 0.6,
  fingerCurl: 0.2,
  leftFoot: [0.34, -0.52, -0.02, 0.2, 0.3],
  rightFoot: [-0.34, -0.52, -0.02, -0.2, 0.3],
  leftKnee: [0.5, 0.2, 1],
  rightKnee: [-0.5, 0.2, 1],
  leftHand: [0.25, 0.21, 0.02],
  rightHand: [-0.25, 0.21, 0.02],
  leftElbow: [0.7, -0.1, -0.8],
  rightElbow: [-0.7, -0.1, -0.8],
};

export const PUSH: Pose = {
  ...PRONE,
  hipY: 0.3,
  hipZ: -0.34,
  hipPitch: QUARTER_TURN - 0.35,
  spinePitch: -0.75,
  headPitch: -0.6,
  leftHand: [0.2, WRIST_ON_DECK, 0.14],
  rightHand: [-0.2, WRIST_ON_DECK, 0.14],
  leftElbow: [0.5, 0.3, -0.9],
  rightElbow: [-0.5, 0.3, -0.9],
  leftFoot: [0.1, 0.04, -1.2, 0, 2.5],
  rightFoot: [-0.1, 0.04, -1.2, 0, 2.5],
};

export const TUCK: Pose = {
  ...STANCE,
  hipY: 0.52,
  hipZ: -0.2,
  hipYaw: -0.75,
  hipPitch: 0.85,
  spinePitch: 0.35,
  spineTwist: 0.2,
  headYaw: 0.4,
  headPitch: -0.7,
  handsFollowChest: 0,
  palmFlat: 1,
  fingerCurl: 0.08,
  leftFoot: [0, 0.05, 0.14, -0.8, 0.2],
  rightFoot: [0.02, 0.08, -0.44, -1.3, 0.5],
  leftKnee: [-0.35, 0.3, 1],
  rightKnee: [-0.8, 0.1, 0.5],
  leftHand: [0.2, WRIST_ON_DECK, 0.4],
  rightHand: [-0.2, WRIST_ON_DECK, 0.34],
  leftElbow: [0.8, 0.2, -0.5],
  rightElbow: [-0.8, 0.2, -0.5],
  leftPalm: [0, -1, 0],
  rightPalm: [0, -1, 0],
};

export const SWIM: Pose = {
  ...PRONE,
  hipY: 0,
  hipZ: 0,
  hipPitch: 1.25,
  spinePitch: -0.25,
  headPitch: -0.75,
  handsFollowChest: 1,
  palmFlat: 0,
  fingerCurl: 0.12,
  leftFoot: [0.13, -0.3, -0.8, 0, 2.6],
  rightFoot: [-0.13, -0.42, -0.8, 0, 2.6],
  leftKnee: [0.1, -1, 0.3],
  rightKnee: [-0.1, -1, 0.3],
  leftHand: [0.28, 0.3, 0.3],
  rightHand: [-0.32, -0.26, 0.24],
  leftElbow: [0.9, -0.1, -0.4],
  rightElbow: [-0.9, -0.1, -0.4],
  leftPalm: [0, -0.4, 1],
  rightPalm: [0, -0.4, 1],
};

export const TREAD: Pose = {
  ...SWIM,
  hipPitch: 0.22,
  spinePitch: 0.1,
  headPitch: -0.25,
  leftFoot: [0.24, -0.72, 0.1, 0.3, 0.7],
  rightFoot: [-0.24, -0.8, -0.12, -0.3, 0.9],
  leftKnee: [0.4, 0, 1],
  rightKnee: [-0.4, 0, 1],
  leftHand: [0.48, -0.14, 0.32],
  rightHand: [-0.48, -0.14, 0.32],
  leftElbow: [0.4, -0.8, -0.6],
  rightElbow: [-0.4, -0.8, -0.6],
  leftPalm: [-0.2, -1, 0],
  rightPalm: [0.2, -1, 0],
};

export const TUMBLE: Pose = {
  ...SWIM,
  hipPitch: 0.9,
  spinePitch: 0.75,
  spineSide: 0.3,
  headPitch: 0.35,
  fingerCurl: 0.35,
  leftFoot: [0.18, -0.58, 0.3, 0.3, 0.6],
  rightFoot: [-0.22, -0.6, -0.22, -0.3, 0.8],
  leftKnee: [0.3, 0.3, 1],
  rightKnee: [-0.4, 0.2, 1],
  leftHand: [0.44, 0.14, 0.32],
  rightHand: [-0.5, 0.04, 0.26],
  leftElbow: [0.6, -0.5, -0.6],
  rightElbow: [-0.6, -0.6, -0.5],
  leftPalm: [-0.2, -0.7, 0.6],
  rightPalm: [0.2, -0.7, 0.6],
};

export const CARRY_BOARD: Pose = {
  hipX: 0,
  hipY: 0.93,
  hipZ: -0.05,
  hipYaw: 0,
  hipPitch: 0.03,
  hipRoll: 0,
  spinePitch: 0.02,
  spineTwist: 0,
  spineSide: 0,
  headYaw: 0,
  headPitch: 0,
  headRoll: 0,
  leftShrug: 0,
  rightShrug: 0.2,
  handsFollowChest: 1,
  holding: 0,
  palmFlat: 0,
  fingerCurl: 0.34,
  leftFoot: [0.11, 0, 0.04, 0.16, 0],
  rightFoot: [-0.11, 0, -0.04, -0.16, 0],
  leftKnee: [0.12, 0, 1],
  rightKnee: [-0.12, 0, 1],
  leftHand: [0.28, -0.4, 0.13],
  rightHand: [-0.385, -0.33, 0.11],
  leftElbow: [0.35, -0.5, -0.2],
  rightElbow: [-1, 0.1, -0.15],
  leftPalm: [-1, 0, -0.15],
  rightPalm: [1, 0.05, 0],
};

export const FREE_HANDS: Pose = {
  ...CARRY_BOARD,
  rightShrug: 0,
  rightHand: [-0.28, -0.4, 0.13],
  rightElbow: [-0.35, -0.5, -0.2],
  rightPalm: [1, 0, -0.15],
};

export const LOUNGE: Pose = {
  ...CARRY_BOARD,
  hipY: 0.42,
  hipZ: -0.12,
  hipPitch: -0.72,
  spinePitch: 0.34,
  headPitch: 0.24,
  rightShrug: 0,
  handsFollowChest: 0,
  fingerCurl: 0.24,
  leftFoot: [0.15, 0, 0.66, 0.24, -0.1],
  rightFoot: [-0.13, 0, 0.5, -0.2, 0],
  leftKnee: [0.35, 1, 0.4],
  rightKnee: [-0.3, 1, 0.4],
  leftHand: [0.36, 0.53, 0.02],
  rightHand: [-0.1, 0.62, 0.16],
  leftElbow: [0.8, -0.3, -0.5],
  rightElbow: [-0.9, -0.2, -0.3],
  leftPalm: [0, -1, 0],
  rightPalm: [0.2, -0.9, -0.3],
};

export const SUNBATHE: Pose = {
  ...LOUNGE,
  hipY: 0.49,
  hipZ: -0.05,
  hipPitch: -0.95,
  spinePitch: 0.12,
  headPitch: 0.3,
  leftFoot: [0.12, 0.37, 0.8, 0.25, -1.1],
  rightFoot: [-0.11, 0.37, 0.76, -0.25, -1.1],
  leftKnee: [0.2, 1, 0.1],
  rightKnee: [-0.2, 1, 0.1],
  leftHand: [0.33, 0.47, 0.02],
  rightHand: [-0.14, 0.64, -0.06],
};

export const BENCH: Pose = {
  ...CARRY_BOARD,
  hipY: 0.52,
  hipZ: -0.05,
  hipPitch: 0.1,
  spinePitch: 0.42,
  headPitch: -0.36,
  rightShrug: 0,
  handsFollowChest: 0,
  fingerCurl: 0.3,
  leftFoot: [0.19, 0, 0.4, 0.2, 0],
  rightFoot: [-0.18, 0, 0.33, -0.18, 0],
  leftKnee: [0.35, 0.6, 1],
  rightKnee: [-0.32, 0.6, 1],
  leftHand: [0.12, 0.62, 0.42],
  rightHand: [-0.1, 0.62, 0.4],
  leftElbow: [0.9, -0.3, -0.4],
  rightElbow: [-0.9, -0.3, -0.4],
  leftPalm: [-0.4, -0.9, 0],
  rightPalm: [0.4, -0.9, 0],
};

export const AT_TABLE: Pose = {
  ...BENCH,
  hipY: 0.55,
  hipZ: -0.02,
  hipPitch: 0.02,
  spinePitch: 0.2,
  headPitch: -0.1,
  leftFoot: [0.13, 0, 0.42, 0.12, 0],
  rightFoot: [-0.13, 0, 0.36, -0.12, 0],
  leftHand: [0.19, 0.79, 0.38],
  rightHand: [-0.17, 0.79, 0.36],
  leftElbow: [0.8, -0.5, -0.3],
  rightElbow: [-0.8, -0.5, -0.3],
  leftPalm: [-0.5, -0.85, 0],
  rightPalm: [0.5, -0.85, 0],
};

export const SWING_SEAT: Pose = {
  ...BENCH,
  hipY: 0.6,
  hipZ: -0.1,
  hipPitch: -0.1,
  spinePitch: 0.1,
  headPitch: -0.02,
  palmFlat: 0.6,
  fingerCurl: 1.15,
  leftFoot: [0.1, 0.12, 0.42, 0.1, 0.35],
  rightFoot: [-0.1, 0.14, 0.38, -0.1, 0.4],
  leftHand: [0.33, 0.98, -0.06],
  rightHand: [-0.33, 0.98, -0.06],
  leftElbow: [0.5, -1, -0.7],
  rightElbow: [-0.5, -1, -0.7],
  leftPalm: [-1, 0, 0],
  rightPalm: [1, 0, 0],
};

export function clonePose(source: Pose): Pose {
  const copy = { ...source };
  for (const key of VECTOR_KEYS) {
    copy[key] = [...source[key]];
  }
  return copy;
}

export function blendPose(pose: Pose, towards: Pose, amount: number): void {
  if (amount <= 0) {
    return;
  }
  for (const key of NUMBER_KEYS) {
    pose[key] += (towards[key] - pose[key]) * amount;
  }
  for (const key of VECTOR_KEYS) {
    const values = pose[key];
    const goal = towards[key];
    for (let i = 0; i < values.length; i++) {
      values[i] += (goal[i] - values[i]) * amount;
    }
  }
}

export function copyPose(pose: Pose, source: Pose): void {
  blendPose(pose, source, 1);
}
