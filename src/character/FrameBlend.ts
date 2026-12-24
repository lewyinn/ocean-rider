import { Quaternion, Vector3, type Object3D } from 'three';
import { easeInOut } from '../core/math';

const LONGEST_MOVE = 8;

export class FrameBlend {
  private readonly fromPosition = new Vector3();
  private readonly fromRotation = new Quaternion();
  private progress = 1;
  private seconds = 1;
  private hop = 0;

  start(object: Object3D, seconds: number, hop = 0): void {
    this.hop = hop;
    this.fromPosition.copy(object.position);
    this.fromRotation.copy(object.quaternion);
    this.progress = 0;
    this.seconds = seconds;
  }

  apply(object: Object3D, position: Vector3, rotation: Quaternion, dt: number): void {
    if (this.fromPosition.distanceTo(position) > LONGEST_MOVE) this.progress = 1;
    this.progress = Math.min(1, this.progress + dt / this.seconds);
    const amount = easeInOut(this.progress);
    object.position.lerpVectors(this.fromPosition, position, amount);
    object.position.y += 4 * this.hop * this.progress * (1 - this.progress);
    object.quaternion.slerpQuaternions(this.fromRotation, rotation, amount);
  }
}
