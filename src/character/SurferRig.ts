import {
  Bone,
  Euler,
  Group,
  MathUtils,
  Matrix4,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  SkinnedMesh,
  Vector3,
} from 'three';
import type { ShirtDesign, ShortsDesign } from '../core/gear';
import { wrapAngle } from '../core/math';
import type { GarmentMaterial } from './clothMaterial';
import type { Pose } from './poses';
import { createShirtPrint } from './shirtPrint';
import { createShortsTexture } from './shortsTexture';

type Side = 'L' | 'R';

interface Limb {
  upper: string;
  upperTwist: string;
  lower: string;
  upperLength: number;
  lowerLength: number;
  shortest: number;
  upperAxis: Vector3;
  lowerAxis: Vector3;
  upperRestInverse: Matrix4;
  lowerRestInverse: Matrix4;
}

interface Hand {
  restInverse: Matrix4;
  joints: { bone: Bone; axis: Vector3; strength: number }[];
}

interface ArmGoal {
  hand: number[];
  elbow: number[];
  palm: number[];
  shrug: number;
}

const SPINE = ['spine05', 'spine04', 'spine03', 'spine02', 'spine01'];
const NECK = ['neck01', 'neck02', 'neck03', 'head'];
const HEAD_MESHES = ['Hair', 'HairEdges', 'Eyelashes', 'Eyebrows', 'Eyes'];
const FORWARD = new Vector3(0, 0, 1);
const IDENTITY = new Quaternion();

const SMALLEST_JOINT_ANGLE = 0.6;
const LONGEST_REACH = 0.985;
const MAX_FOREARM_TWIST = 1.45;
const MAX_WRIST_BEND = 1.35;
const ANKLE_HEIGHT = 0.073;
const BOARD_PIVOT_HEIGHT = 0.03;
const FINGER_CURL = [0.75, 0.9, 1.05, 1.2];
const THUMB_CURL = 0.7;
const CARRIED_BOARD_HALF_WIDTH = 0.252;
const CARRIED_BOARD_OFFSET = new Vector3(-0.247, -0.281, 0.13);
const CARRIED_BOARD_ROTATION = new Quaternion().setFromEuler(new Euler(-0.1, 0, -1.55, 'XYZ'));

function frameFrom(direction: Vector3, side: Vector3, out: Matrix4): Matrix4 {
  const x = direction.clone().normalize();
  const z = side.clone().addScaledVector(x, -side.dot(x));
  if (z.lengthSq() < 1e-6) {
    z.set(x.y, -x.x, 0.01);
  }
  z.normalize();
  return out.makeBasis(x, new Vector3().crossVectors(z, x), z);
}

function twistAngle(rotation: Quaternion, axis: Vector3): number {
  const along = rotation.x * axis.x + rotation.y * axis.y + rotation.z * axis.z;
  const angle = 2 * Math.atan2(along, rotation.w);
  return wrapAngle(angle);
}

function limitAngle(rotation: Quaternion, limit: number): Quaternion {
  const angle = 2 * Math.acos(Math.min(1, Math.abs(rotation.w)));
  return angle > limit ? rotation.slerp(IDENTITY, 1 - limit / angle) : rotation;
}

export class SurferRig {
  readonly group = new Group();
  readonly headWorld = new Vector3();
  readonly ankleWorld = new Vector3();

  private readonly bones = new Map<string, Bone>();
  private readonly rest = new Map<string, Vector3>();
  private readonly rotations = new Map<string, Quaternion>();
  private readonly meshes: SkinnedMesh[] = [];
  private readonly arms: Record<Side, Limb>;
  private readonly legs: Record<Side, Limb>;
  private readonly hands: Record<Side, Hand>;
  private readonly euler = new Euler(0, 0, 0, 'YXZ');
  private readonly rotation = new Quaternion();
  private readonly parentInverse = new Quaternion();
  private readonly twist = new Quaternion();
  private readonly matrix = new Matrix4();
  private readonly grip = new Vector3();

  constructor(scene: Object3D) {
    this.group.add(scene);
    this.collect(scene);
    this.arms = { L: this.createArm('L'), R: this.createArm('R') };
    this.legs = { L: this.createLeg('L'), R: this.createLeg('R') };
    this.hands = { L: this.createHand('L'), R: this.createHand('R') };
  }

  setVisibleHead(visible: boolean): void {
    for (const mesh of this.meshes) {
      if (HEAD_MESHES.includes(mesh.name)) {
        mesh.visible = visible;
      }
    }
    this.bone('neck03').scale.setScalar(visible ? 1 : 0.001);
  }

  apply(pose: Pose, balance: Quaternion): void {
    this.applyHips(pose, balance);
    this.applyChain(SPINE, pose.spinePitch, pose.spineTwist, pose.spineSide);
    this.applyChain(NECK, pose.headPitch, pose.headYaw, pose.headRoll);
    this.applyLeg('L', pose.leftFoot, pose.leftKnee);
    this.applyLeg('R', pose.rightFoot, pose.rightKnee);
    this.applyArm('L', pose, {
      hand: pose.leftHand,
      elbow: pose.leftElbow,
      palm: pose.leftPalm,
      shrug: pose.leftShrug,
    });
    this.applyArm('R', pose, {
      hand: pose.rightHand,
      elbow: pose.rightElbow,
      palm: pose.rightPalm,
      shrug: pose.rightShrug,
    });
    this.updateAnchors();
  }

  headRotation(out: Quaternion): Quaternion {
    return out.copy(this.group.quaternion).multiply(this.rotationOf('head'));
  }

  placeCarriedBoard(position: Vector3, rotation: Quaternion, boardHalfWidth: number): void {
    rotation.copy(this.group.quaternion).multiply(this.rotationOf('spine01'));
    this.positionOf('spine01', position).applyMatrix4(this.group.matrixWorld);
    position.add(CARRIED_BOARD_OFFSET.clone().applyQuaternion(rotation));
    rotation.multiply(CARRIED_BOARD_ROTATION);
    position.add(new Vector3(CARRIED_BOARD_HALF_WIDTH - boardHalfWidth, 0, 0).applyQuaternion(rotation));
  }

  dress(shorts: ShortsDesign, shirt: ShirtDesign | null): void {
    this.disposeClothPrints();
    this.garment('Shorts').print.value = createShortsTexture(shorts);
    this.garment('Tee').print.value = shirt && createShirtPrint(shirt);
    this.meshNamed('Tee').visible = shirt !== null;
    this.meshNamed('Chest').visible = shirt === null;
  }

  holdInLeftHand(object: Object3D): void {
    const thumb = this.positionOf('finger1_3_L', this.grip);
    this.positionOf('finger3_2_L', object.position).lerp(thumb, 0.5);
  }

  dispose(): void {
    this.disposeClothPrints();
    for (const mesh of this.meshes) {
      mesh.geometry.dispose();
      (mesh.material as MeshStandardMaterial).dispose();
    }
  }

  private garment(name: string): GarmentMaterial {
    return this.meshNamed(name).material as GarmentMaterial;
  }

  private disposeClothPrints(): void {
    this.garment('Shorts').print.value?.dispose();
    this.garment('Tee').print.value?.dispose();
  }

  private collect(scene: Object3D): void {
    scene.traverse((object) => {
      if (object instanceof Bone) {
        this.bones.set(object.name, object);
      }
      if (object instanceof SkinnedMesh) {
        this.meshes.push(object);
      }
    });
    scene.updateMatrixWorld(true);
    this.bones.forEach((bone, name) => {
      this.rest.set(name, bone.getWorldPosition(new Vector3()));
      this.rotations.set(name, new Quaternion());
    });
  }

  private meshNamed(name: string): SkinnedMesh {
    return this.meshes.find((mesh) => mesh.name === name)!;
  }

  private bone(name: string): Bone {
    return this.bones.get(name)!;
  }

  private restOf(name: string): Vector3 {
    return this.rest.get(name)!;
  }

  private rotationOf(name: string): Quaternion {
    return this.rotations.get(name)!;
  }

  private restDirection(from: string, to: string): Vector3 {
    return this.restOf(to).clone().sub(this.restOf(from)).normalize();
  }

  private createArm(side: Side): Limb {
    const names = [`upperarm01_${side}`, `upperarm02_${side}`, `lowerarm01_${side}`, `wrist_${side}`];
    const reach = this.restDirection(names[0], names[3]);
    const elbow = this.restOf(names[2]).clone().sub(this.restOf(names[0]));
    return this.createLimb(names, elbow.addScaledVector(reach, -elbow.dot(reach)).normalize());
  }

  private createLeg(side: Side): Limb {
    const names = [`upperleg01_${side}`, `upperleg02_${side}`, `lowerleg01_${side}`, `foot_${side}`];
    return this.createLimb(names, FORWARD);
  }

  private createLimb([upper, upperTwist, lower, end]: string[], bendSide: Vector3): Limb {
    const upperLength = this.restOf(upper).distanceTo(this.restOf(lower));
    const lowerLength = this.restOf(lower).distanceTo(this.restOf(end));
    const upperAxis = this.restDirection(upper, lower);
    const lowerAxis = this.restDirection(lower, end);
    const fold = 2 * upperLength * lowerLength * Math.cos(SMALLEST_JOINT_ANGLE);
    return {
      upper,
      upperTwist,
      lower,
      upperLength,
      lowerLength,
      shortest: Math.sqrt(upperLength ** 2 + lowerLength ** 2 - fold),
      upperAxis,
      lowerAxis,
      upperRestInverse: frameFrom(upperAxis, bendSide, new Matrix4()).transpose(),
      lowerRestInverse: frameFrom(lowerAxis, bendSide, new Matrix4()).transpose(),
    };
  }

  private createHand(side: Side): Hand {
    const direction = this.restDirection(`wrist_${side}`, `finger3_1_${side}`);
    const across = this.restDirection(`finger2_1_${side}`, `finger5_1_${side}`);
    const palm = new Vector3().crossVectors(across, direction).normalize();
    const thumbOffset = this.restOf(`finger1_3_${side}`).clone().sub(this.restOf(`finger3_1_${side}`));
    if (palm.dot(thumbOffset) < 0) {
      palm.negate();
    }
    const curlAxis = new Vector3().crossVectors(direction, palm).normalize();
    const joints: Hand['joints'] = [];
    FINGER_CURL.forEach((strength, index) => {
      for (let joint = 1; joint <= 3; joint++) {
        joints.push({ bone: this.bone(`finger${index + 2}_${joint}_${side}`), axis: curlAxis, strength });
      }
    });
    const thumbAxis = this.restDirection(`finger1_2_${side}`, `finger1_3_${side}`).cross(palm).normalize();
    for (let joint = 2; joint <= 3; joint++) {
      joints.push({ bone: this.bone(`finger1_${joint}_${side}`), axis: thumbAxis, strength: THUMB_CURL });
    }
    return { restInverse: frameFrom(direction, palm, new Matrix4()).transpose(), joints };
  }

  private setRotation(name: string, rotation: Quaternion): void {
    const bone = this.bone(name);
    this.rotationOf(name).copy(rotation);
    if (bone.parent instanceof Bone) {
      this.parentInverse.copy(this.rotationOf(bone.parent.name)).invert();
      bone.quaternion.copy(this.parentInverse).multiply(this.rotationOf(name));
    } else {
      bone.quaternion.copy(rotation);
    }
  }

  private setLocalRotation(name: string, x: number, y: number, z: number): void {
    const bone = this.bone(name);
    bone.quaternion.setFromEuler(this.euler.set(x, y, z));
    this.rotationOf(name).copy(this.rotationOf((bone.parent as Bone).name)).multiply(bone.quaternion);
  }

  private positionOf(name: string, out: Vector3): Vector3 {
    let current: Object3D | null = this.bone(name);
    out.set(0, 0, 0);
    while (current instanceof Bone) {
      out.applyQuaternion(current.quaternion).add(current.position);
      current = current.parent;
    }
    return out;
  }

  private applyHips(pose: Pose, balance: Quaternion): void {
    const pivot = new Vector3(0, BOARD_PIVOT_HEIGHT, pose.hipZ);
    this.bone('root').position.set(pose.hipX, pose.hipY, pose.hipZ).sub(pivot).applyQuaternion(balance).add(pivot);
    this.rotation.setFromEuler(this.euler.set(pose.hipPitch, pose.hipYaw, pose.hipRoll)).premultiply(balance);
    this.setRotation('root', this.rotation);
  }

  private applyChain(names: string[], pitch: number, yaw: number, roll: number): void {
    const share = 1 / names.length;
    for (const name of names) {
      this.setLocalRotation(name, pitch * share, yaw * share, roll * share);
    }
  }

  private applyLeg(side: Side, foot: number[], knee: number[]): void {
    this.setLocalRotation(`pelvis_${side}`, 0, 0, 0);
    const ankle = new Vector3(foot[0], foot[1] + ANKLE_HEIGHT, foot[2]);
    this.solveLimb(this.legs[side], ankle, new Vector3().fromArray(knee));
    this.setLocalRotation(`lowerleg02_${side}`, 0, 0, 0);
    this.setRotation(`foot_${side}`, this.rotation.setFromEuler(this.euler.set(foot[4], foot[3], 0)));
  }

  private applyArm(side: Side, pose: Pose, goal: ArmGoal): void {
    const chest = this.rotationOf('spine01');
    const chestOrigin = this.positionOf('spine01', new Vector3());
    const follow = side === 'L' ? Math.max(pose.handsFollowChest, pose.holding) : pose.handsFollowChest;
    const target = new Vector3().fromArray(goal.hand);
    target.lerp(target.clone().applyQuaternion(chest).add(chestOrigin), follow);
    const elbow = this.followChest(goal.elbow, chest, follow);
    const palm = this.followChest(goal.palm, chest, follow).normalize();

    this.applyShoulder(side, target, chest, goal.shrug);
    this.solveLimb(this.arms[side], target, elbow);
    this.applyHand(side, palm, pose.palmFlat, pose.fingerCurl);
  }

  private followChest(direction: number[], chest: Quaternion, follow: number): Vector3 {
    const fixed = new Vector3().fromArray(direction);
    return fixed.lerp(fixed.clone().applyQuaternion(chest), follow);
  }

  private applyShoulder(side: Side, target: Vector3, chest: Quaternion, shrug: number): void {
    const sign = side === 'L' ? 1 : -1;
    this.setLocalRotation(`clavicle_${side}`, 0, 0, 0);
    this.setLocalRotation(`shoulder01_${side}`, 0, 0, 0);
    const reach = target.clone().sub(this.positionOf(`upperarm01_${side}`, new Vector3()));
    reach.applyQuaternion(this.parentInverse.copy(chest).invert()).normalize();
    const raise = MathUtils.clamp(reach.y * 0.35 + 0.05, 0, 0.35) + shrug * 0.45;
    const protract = MathUtils.clamp(reach.z * 0.18, -0.1, 0.18) + shrug * 0.35;
    this.setLocalRotation(`clavicle_${side}`, 0, -sign * protract, sign * raise);
    this.setLocalRotation(`shoulder01_${side}`, 0, 0, 0);
  }

  private solveLimb(limb: Limb, target: Vector3, bendSide: Vector3): void {
    const reach = target.clone().sub(this.positionOf(limb.upper, new Vector3()));
    const { upperLength, lowerLength } = limb;
    const longest = (upperLength + lowerLength) * LONGEST_REACH;
    const length = MathUtils.clamp(reach.length(), limb.shortest, longest);
    reach.normalize();

    const bend = bendSide.clone().addScaledVector(reach, -bendSide.dot(reach));
    if (bend.lengthSq() < 1e-6) {
      bend.copy(FORWARD).addScaledVector(reach, -reach.z);
    }
    bend.normalize();

    const cosine = (upperLength ** 2 + length ** 2 - lowerLength ** 2) / (2 * upperLength * length);
    const sine = Math.sqrt(Math.max(0, 1 - cosine * cosine));
    const upper = reach.clone().multiplyScalar(cosine * upperLength).addScaledVector(bend, sine * upperLength);
    const lower = reach.clone().multiplyScalar(length).sub(upper);

    this.applyUpperLimb(limb, frameFrom(upper, bend, this.matrix).multiply(limb.upperRestInverse));
    frameFrom(lower, bend, this.matrix).multiply(limb.lowerRestInverse);
    this.setRotation(limb.lower, this.rotation.setFromRotationMatrix(this.matrix));
  }

  private applyUpperLimb(limb: Limb, frame: Matrix4): void {
    const full = this.rotation.setFromRotationMatrix(frame);
    const parent = this.rotationOf((this.bone(limb.upper).parent as Bone).name);
    const relative = parent.clone().invert().multiply(full);
    this.twist.setFromAxisAngle(limb.upperAxis, -0.5 * twistAngle(relative, limb.upperAxis));
    this.setRotation(limb.upper, full.clone().multiply(this.twist));
    this.setRotation(limb.upperTwist, full);
  }

  private applyHand(side: Side, palm: Vector3, palmFlat: number, fingerCurl: number): void {
    const arm = this.arms[side];
    const hand = this.hands[side];
    const forearm = this.rotationOf(arm.lower);
    const axis = arm.lowerAxis;

    const wanted = this.handRotation(axis.clone().applyQuaternion(forearm), palm, palmFlat, hand);
    const relative = forearm.clone().invert().multiply(wanted);
    const angle = twistAngle(relative, axis);
    const bend = relative.multiply(this.twist.setFromAxisAngle(axis, -angle));
    limitAngle(bend, MAX_WRIST_BEND);

    const twist = MathUtils.clamp(angle, -MAX_FOREARM_TWIST, MAX_FOREARM_TWIST);
    this.twist.setFromAxisAngle(axis, twist * 0.5);
    this.setRotation(`lowerarm02_${side}`, forearm.clone().multiply(this.twist));
    this.twist.setFromAxisAngle(axis, twist);
    this.setRotation(`wrist_${side}`, forearm.clone().multiply(bend).multiply(this.twist));

    for (const joint of hand.joints) {
      joint.bone.quaternion.setFromAxisAngle(joint.axis, fingerCurl * joint.strength);
    }
  }

  private handRotation(forearm: Vector3, palm: Vector3, palmFlat: number, hand: Hand): Quaternion {
    const flat = forearm.clone().addScaledVector(palm, -forearm.dot(palm));
    flat.addScaledVector(FORWARD, 0.25).addScaledVector(palm, -0.25 * palm.z).normalize();
    const direction = forearm.clone().lerp(flat, palmFlat).normalize();
    frameFrom(direction, palm, this.matrix).multiply(hand.restInverse);
    return new Quaternion().setFromRotationMatrix(this.matrix);
  }

  private updateAnchors(): void {
    const head = this.rotationOf('head');
    this.positionOf('head', this.headWorld).add(new Vector3(0, 0.09, 0.02).applyQuaternion(head));
    this.group.updateMatrixWorld();
    this.headWorld.applyMatrix4(this.group.matrixWorld);
    this.positionOf('foot_R', this.ankleWorld).applyMatrix4(this.group.matrixWorld);
  }
}
