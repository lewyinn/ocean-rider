import { Quaternion, Vector3 } from 'three';
import { Gait, gaitAtRest, gaitOf } from '../character/Gait';
import { FREE_HANDS, type Pose } from '../character/poses';
import { restPose } from '../character/restPose';
import { clamp, wrapAngle } from '../core/math';
import { createRandom } from '../core/random';
import { BeachWalk, type WalkIntent } from '../player/BeachWalk';
import type { BoatTrip } from '../player/BoatTrip';
import { PROPS, SEATS, SPOTS, STANDING_PLACES, type GroundPoint, type Seat } from '../world/beachLayout';
import { shoreline } from '../world/terrainShape';
import { randomLook } from './looks';
import type { Look, Role, Surroundings } from './Role';

interface StrollPlan {
  centre: number;
  inland: number;
  reach: number;
  isJogging: boolean;
}

const UP = new Vector3(0, 1, 0);
const BEHIND_COUNTER = new Vector3(0.5, 0.25, 0.28);
const RAIN = { dislikes: 0.2, minds: 0.7, never: 2 };
const TALKING = { seconds: 5.2, handLift: 0.34, handReach: 0.2 };
const STROLLS = [
  { inland: 7.5, reach: 62, isJogging: false },
  { inland: 10.5, reach: 130, isJogging: true },
];
const STEERING = { towardsLine: 0.22, sharpest: 0.7, gain: 1.6 };
const PERSONAL_SPACE = 1.9;
const PATIENCE_SECONDS = 2.5;

class Guest implements Role {
  readonly position: Vector3;
  readonly rotation: Quaternion;
  readonly rainTolerance = RAIN.dislikes;

  constructor(
    readonly seat: Seat,
    readonly look: Look,
    private readonly timeOffset: number,
  ) {
    this.position = new Vector3(seat.x, seat.y, seat.z);
    this.rotation = new Quaternion().setFromAxisAngle(UP, seat.yaw);
  }

  animate(target: Pose, time: number): void {
    restPose(target, this.seat.posture, time + this.timeOffset);
  }
}

class Stander implements Role {
  readonly position: Vector3;
  readonly rotation: Quaternion;
  readonly isSolid = true;
  private readonly gait = new Gait(FREE_HANDS, ['left', 'right']);

  constructor(
    place: GroundPoint,
    yaw: number,
    readonly look: Look,
    readonly rainTolerance: number,
    private readonly timeOffset: number,
  ) {
    this.position = new Vector3(place.x, place.y, place.z);
    this.rotation = new Quaternion().setFromAxisAngle(UP, yaw);
  }

  animate(target: Pose, time: number): void {
    this.gait.apply(target, gaitAtRest(time + this.timeOffset));
    this.talkWithHands(target, time + this.timeOffset);
  }

  private talkWithHands(target: Pose, time: number): void {
    const turn = Math.sin((time * Math.PI * 2) / TALKING.seconds);
    const lift = Math.max(0, turn) ** 0.6 * (0.8 + 0.2 * Math.sin(time * 4.1));
    target.rightHand[1] += TALKING.handLift * lift;
    target.rightHand[2] += TALKING.handReach * lift;
    target.headPitch += 0.06 * Math.max(0, Math.sin(time * 3.1)) * Math.max(0, -turn);
  }
}

class Stroller implements Role {
  readonly rainTolerance: number;
  readonly isSolid = true;
  private readonly walk = new BeachWalk();
  private readonly gait = new Gait(FREE_HANDS, ['left', 'right']);
  private direction = 1;
  private waited = 0;

  constructor(
    private readonly plan: StrollPlan,
    readonly look: Look,
  ) {
    this.rainTolerance = plan.isJogging ? RAIN.minds : RAIN.dislikes;
    this.walk.carryNothing();
    this.walk.begin(plan.centre, shoreline(plan.centre) + plan.inland, Math.PI / 2);
  }

  get position(): Vector3 {
    return this.walk.position;
  }

  get rotation(): Quaternion {
    return this.walk.rotation;
  }

  update(dt: number, around: Surroundings): void {
    const { walk } = this;
    const stepsTaken = Math.floor(walk.stride * 2);
    walk.step(dt, this.chooseWay(dt, around.player), around.time);
    if (Math.floor(walk.stride * 2) !== stepsTaken) around.footstep(walk.footfall);
  }

  animate(target: Pose, time: number): void {
    this.gait.apply(target, gaitOf(this.walk, time));
  }

  private chooseWay(dt: number, player: Vector3): WalkIntent {
    const { centre, inland, isJogging, reach } = this.plan;
    const { heading, position } = this.walk;
    if ((position.x - centre) * this.direction > reach) this.direction *= -1;
    const offLine = shoreline(position.x) + inland - position.z;
    const towardsLine = clamp(offLine * STEERING.towardsLine, -STEERING.sharpest, STEERING.sharpest);
    const wanted = Math.atan2(this.direction, towardsLine);
    const steer = clamp(-wrapAngle(wanted - heading) * STEERING.gain, -1, 1);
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

class Boatman implements Role {
  readonly rainTolerance = RAIN.never;

  constructor(
    private readonly boat: BoatTrip,
    readonly look: Look,
  ) {}

  get position(): Vector3 {
    return this.boat.helm;
  }

  get rotation(): Quaternion {
    return this.boat.rotation;
  }

  get isAway(): boolean {
    return !this.boat.isAfloat;
  }

  animate(target: Pose, time: number): void {
    restPose(target, 'log', time + 7);
  }
}

function behindCounters(): { place: GroundPoint; yaw: number }[] {
  return PROPS.filter((prop) => prop.kind === 'bar').map(({ x, y, yaw, z }) => {
    const place = BEHIND_COUNTER.clone().applyAxisAngle(UP, yaw);
    return { place: place.add(new Vector3(x, y, z)), yaw };
  });
}

export function createBeachRoles(boat: BoatTrip): Role[] {
  const random = createRandom(311);
  const someTime = () => random() * 60;
  const guests = SEATS.filter((seat) => seat.hasGuest).map((seat) => new Guest(seat, randomLook(random), someTime()));
  const talkers = STANDING_PLACES.map(
    (place) => new Stander(place, place.yaw, randomLook(random), RAIN.dislikes, someTime()),
  );
  const barkeepers = behindCounters().map(
    ({ place, yaw }) => new Stander(place, yaw, randomLook(random), RAIN.minds, someTime()),
  );
  const strollers = SPOTS.flatMap(({ x }) =>
    STROLLS.map((stroll) => new Stroller({ ...stroll, centre: x }, randomLook(random))),
  );
  return [...guests, ...talkers, ...barkeepers, ...strollers, new Boatman(boat, randomLook(random))];
}
