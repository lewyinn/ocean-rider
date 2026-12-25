import { Quaternion, Vector3 } from 'three';
import { holdCup, sipAt } from '../character/holding';
import type { Pose } from '../character/poses';
import { restPose } from '../character/restPose';
import type { Posture, Seat, Treat } from '../world/places';
import { Attention } from './Attention';
import { randomLook, type Look } from './looks';
import { RAIN_TOLERANCE, type Role } from './Role';
import { createVoice, type Voice } from './voices';

const UP = new Vector3(0, 1, 0);
const TREATS: Record<Posture, readonly Treat[]> = {
  chair: ['coconut', 'coffee', 'juice'],
  beanBag: ['coconut', 'juice'],
  log: ['coffee', 'gelato'],
  sunbed: [],
  swing: [],
};
const THIRSTY_SHARE = 0.6;

export class Guest implements Role {
  readonly position: Vector3;
  readonly rotation: Quaternion;
  readonly rainTolerance: number;
  readonly figure: Posture;
  readonly look: Look;
  readonly voice: Voice;
  readonly attention = new Attention();
  readonly carries?: Treat;
  private readonly timeOffset: number;

  constructor(
    readonly seat: Seat,
    random: () => number,
  ) {
    const isAtTable = seat.posture === 'chair';
    const treats = TREATS[seat.posture];
    this.position = new Vector3(seat.x, seat.y, seat.z);
    this.rotation = new Quaternion().setFromAxisAngle(UP, seat.yaw);
    this.rainTolerance = isAtTable ? RAIN_TOLERANCE.sheltered : RAIN_TOLERANCE.sunbather;
    this.figure = seat.posture;
    this.look = randomLook(random);
    this.voice = createVoice(isAtTable ? 'dining' : 'beach', this.look.body, random);
    if (random() < THIRSTY_SHARE) this.carries = treats[Math.floor(random() * treats.length)];
    this.timeOffset = random() * 60;
  }

  animate(target: Pose, time: number): void {
    const now = time + this.timeOffset;
    restPose(target, this.seat.posture, now);
    if (this.carries) holdCup(target, sipAt(now));
    this.attention.express(target, this.position, this.seat.yaw, time);
  }
}
