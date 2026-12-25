import { Quaternion, Vector3 } from 'three';
import { approach, clamp } from '../core/math';
import { SEATS, SWING, swingAngle } from '../world/beachLayout';
import { obstaclesNear, pushFromSolid, pushFromWall, type Push } from '../world/obstacles';
import type { Posture, Seat, Solid } from '../world/places';
import { COAST_REACH, floorHeight, shoreline } from '../world/terrainShape';

export interface WalkIntent {
  steer: number;
  forward: boolean;
  back: boolean;
  shift: boolean;
}

export interface Footfall {
  x: number;
  z: number;
  heading: number;
  foot: 1 | -1;
  pace: number;
  waterDepth: number;
}

interface BodyPart {
  side: number;
  forward: number;
  radius: number;
}

const SPEED = { walk: 1.6, run: 4.6, back: 0.9 };
const SPEED_CHANGE = { gain: 6, speedUp: 6.5, slowDown: 9 };
const ACCELERATION_RATE = 9;
const TURN_RATE = { walk: 2.4, run: 1.9 };
const TURN_RESPONSE = 8;
const TURN_STEP_SPEED = 0.2;
const CADENCE = { slowest: 0.6, perWalkSpeed: 0.35, perRunSpeed: 0.17, runsFrom: 2.2 };
const FOOT = { side: 0.08, length: 0.06, walkReach: 0.25, runReach: 0.11, splay: -0.12 };
const STANDING_STILL = 0.04;
const FURTHEST_INLAND = 140;
const DEEPEST_WADE = 0.95;
const WADE_DRAG = { from: 0.25, to: 1.1, slowest: 0.45 };
const BODY: BodyPart = { side: 0, forward: 0, radius: 0.3 };
const CARRIED_BOARD = { side: -0.3, forward: 0.08, radius: 0.17, along: [-0.85, -0.45, 0.45, 0.85] };
const HEAD_ON_SLOWDOWN = 0.12;
const SLOPE_REACH = 0.35;
const SEAT_REACH = 1.9;
const BOARD_REACH = 2.4;
const SECONDS_TO_SETTLE = 0.5;
const PLANTED_BOARD = { side: -0.75, forward: 0.5, behindSeat: -0.15, buried: 0.14, lean: 0.1 };

const STEP_AWAY: Record<Posture, number> = { beanBag: 1.5, sunbed: 1.9, log: 1.25, swing: 0.8, chair: -0.75 };
const BOARD_SIDE: Record<Posture, number> = { beanBag: -0.95, sunbed: -0.85, log: -1.35, swing: -2, chair: -0.8 };

const AXIS_X = new Vector3(1, 0, 0);
const AXIS_Y = new Vector3(0, 1, 0);

const SEATS_BY_POSITION = [...SEATS].sort((a, b) => a.x - b.x);

export function stillWaterDepth(x: number, z: number): number {
  return Math.max(0, -floorHeight(x, z));
}

function bodyWithBoard(boardHalfLength: number): BodyPart[] {
  const { along, side, forward, radius } = CARRIED_BOARD;
  return [BODY, ...along.map((share) => ({ side, forward: forward + share * boardHalfLength, radius }))];
}

function firstSeatFrom(x: number): number {
  let low = 0;
  let high = SEATS_BY_POSITION.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (SEATS_BY_POSITION[middle].x < x) low = middle + 1;
    else high = middle;
  }
  return low;
}

export class BeachWalk {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  readonly rotation = new Quaternion();
  readonly plantedPosition = new Vector3();
  readonly plantedRotation = new Quaternion();
  heading = 0;
  speed = 0;
  turnRate = 0;
  acceleration = 0;
  stride = 0;
  strideLength = 0;
  hasBoard = true;
  seat: Seat | null = null;
  takenSeats: ReadonlySet<Seat> = new Set();
  bystanders: readonly Solid[] = [];
  private seatedTime = 0;
  private boardHalfLength = 0.93;
  private carriedParts = bodyWithBoard(this.boardHalfLength);
  private readonly tilt = new Quaternion();

  get waterDepth(): number {
    return stillWaterDepth(this.position.x, this.position.z);
  }

  get pace(): number {
    return Math.abs(this.speed) + Math.abs(this.turnRate) * TURN_STEP_SPEED;
  }

  get slope(): number {
    const { x, z } = this.position;
    const forwardX = Math.sin(this.heading) * SLOPE_REACH;
    const forwardZ = Math.cos(this.heading) * SLOPE_REACH;
    const rise = floorHeight(x + forwardX, z + forwardZ) - floorHeight(x - forwardX, z - forwardZ);
    return rise / (2 * SLOPE_REACH);
  }

  get isFacingSea(): boolean {
    return Math.cos(this.heading) < -0.4;
  }

  get isBoardPlanted(): boolean {
    return this.seat !== null || !this.hasBoard;
  }

  get isNearPlantedBoard(): boolean {
    const { plantedPosition, position } = this;
    return !this.hasBoard && Math.hypot(plantedPosition.x - position.x, plantedPosition.z - position.z) < BOARD_REACH;
  }

  get footfall(): Footfall {
    const { heading, position } = this;
    const foot = Math.floor(this.stride * 2) % 2 === 0 ? 1 : -1;
    const isRunning = Math.abs(this.speed) > CADENCE.runsFrom;
    const ahead = FOOT.length + this.strideLength * (isRunning ? FOOT.runReach : FOOT.walkReach);
    const side = foot * FOOT.side;
    return {
      x: position.x + side * Math.cos(heading) + ahead * Math.sin(heading),
      z: position.z - side * Math.sin(heading) + ahead * Math.cos(heading),
      heading: heading - foot * FOOT.splay,
      foot,
      pace: this.pace,
      waterDepth: this.waterDepth,
    };
  }

  useBoard(halfLength: number): void {
    this.plantedPosition.y += halfLength - this.boardHalfLength;
    this.boardHalfLength = halfLength;
    this.carriedParts = bodyWithBoard(halfLength);
  }

  begin(x: number, z: number, heading: number, speed = 0): void {
    this.position.set(x, 0, z);
    this.heading = heading;
    this.speed = clamp(speed, 0, SPEED.run);
    this.turnRate = 0;
    this.acceleration = 0;
    this.seat = null;
    this.hasBoard = true;
    this.velocity.set(0, 0, 0);
    this.stayOnGround();
  }

  step(dt: number, intent: WalkIntent, time: number): void {
    if (this.seat) this.rest(dt, intent, this.seat, time);
    else this.move(dt, intent);
  }

  nearbySeat(): Seat | null {
    const { x, z } = this.position;
    let nearest: Seat | null = null;
    let nearestDistance = SEAT_REACH;
    for (let index = firstSeatFrom(x - SEAT_REACH); index < SEATS_BY_POSITION.length; index++) {
      const seat = SEATS_BY_POSITION[index];
      if (seat.x > x + SEAT_REACH) break;
      const distance = Math.hypot(seat.x - x, seat.z - z);
      if (distance < nearestDistance && !this.takenSeats.has(seat)) {
        nearest = seat;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  sit(seat: Seat): void {
    this.seat = seat;
    this.seatedTime = 0;
    this.speed = 0;
    this.turnRate = 0;
    this.acceleration = 0;
    this.strideLength = 0;
    this.velocity.set(0, 0, 0);
    this.heading = seat.yaw;
    if (this.hasBoard) this.plantBoard(BOARD_SIDE[seat.posture], PLANTED_BOARD.behindSeat, seat);
  }

  putDownBoard(): void {
    this.plantBoard(PLANTED_BOARD.side, PLANTED_BOARD.forward, this.position);
    this.hasBoard = false;
  }

  pickUpBoard(): void {
    this.hasBoard = true;
  }

  private rest(dt: number, intent: WalkIntent, seat: Seat, time: number): void {
    this.seatedTime += dt;
    this.position.set(seat.x, seat.y, seat.z);
    this.rotation.setFromAxisAngle(AXIS_Y, seat.yaw);
    if (seat.posture === 'swing') this.hangFromBeam(seat, swingAngle(time));
    const wantsToLeave = intent.forward || intent.back || intent.steer !== 0;
    if (wantsToLeave && this.seatedTime > SECONDS_TO_SETTLE) this.leaveSeat(seat);
  }

  private hangFromBeam(seat: Seat, angle: number): void {
    this.rotation.multiply(this.tilt.setFromAxisAngle(AXIS_X, -angle));
    this.position.set(0, -SWING.beam, 0).applyQuaternion(this.rotation);
    this.position.x += seat.x;
    this.position.y += seat.y + SWING.beam;
    this.position.z += seat.z;
  }

  private leaveSeat(seat: Seat): void {
    const distance = STEP_AWAY[seat.posture];
    this.position.x = seat.x + Math.sin(seat.yaw) * distance;
    this.position.z = seat.z + Math.cos(seat.yaw) * distance;
    this.seat = null;
    this.stayOnGround();
  }

  private plantBoard(side: number, forward: number, beside: { x: number; z: number }): void {
    const { heading, plantedPosition, plantedRotation, tilt } = this;
    plantedRotation.setFromAxisAngle(AXIS_Y, heading);
    plantedPosition.set(side, 0, forward).applyQuaternion(plantedRotation);
    plantedPosition.x += beside.x;
    plantedPosition.z += beside.z;
    const ground = floorHeight(plantedPosition.x, plantedPosition.z);
    plantedPosition.y = ground + this.boardHalfLength - PLANTED_BOARD.buried;
    plantedRotation.multiply(tilt.setFromAxisAngle(AXIS_X, -Math.PI / 2 - PLANTED_BOARD.lean));
  }

  private move(dt: number, intent: WalkIntent): void {
    const { position, velocity } = this;
    const { x, z } = position;
    this.turn(dt, intent);
    this.changeSpeed(dt, this.wantedSpeed(intent));
    velocity.set(Math.sin(this.heading), 0, Math.cos(this.heading)).multiplyScalar(this.speed);
    position.addScaledVector(velocity, dt);
    this.advanceStride(dt);
    this.stayOutsideObstacles();
    if (!this.hasBoard && this.waterDepth > DEEPEST_WADE) position.set(x, 0, z);
    this.stayOnGround();
  }

  private turn(dt: number, intent: WalkIntent): void {
    const rate = Math.abs(this.speed) > CADENCE.runsFrom ? TURN_RATE.run : TURN_RATE.walk;
    this.turnRate += (-intent.steer * rate - this.turnRate) * approach(TURN_RESPONSE, dt);
    this.heading += this.turnRate * dt;
  }

  private changeSpeed(dt: number, wanted: number): void {
    const change = clamp((wanted - this.speed) * SPEED_CHANGE.gain, -SPEED_CHANGE.slowDown, SPEED_CHANGE.speedUp);
    this.speed += change * dt;
    this.acceleration += (change - this.acceleration) * approach(ACCELERATION_RATE, dt);
  }

  private advanceStride(dt: number): void {
    const { pace } = this;
    const { slowest, perWalkSpeed, perRunSpeed, runsFrom } = CADENCE;
    const cadence = slowest + perWalkSpeed * Math.min(pace, runsFrom) + perRunSpeed * Math.max(0, pace - runsFrom);
    this.strideLength = Math.abs(this.speed) / cadence;
    if (pace > STANDING_STILL) this.stride += (this.speed < 0 ? -1 : 1) * cadence * dt;
  }

  private wantedSpeed(intent: WalkIntent): number {
    const wading = clamp((this.waterDepth - WADE_DRAG.from) / (WADE_DRAG.to - WADE_DRAG.from), 0, 1);
    const freedom = 1 - (1 - WADE_DRAG.slowest) * wading;
    if (intent.forward) return (intent.shift ? SPEED.run : SPEED.walk) * freedom;
    return intent.back ? -SPEED.back * freedom : 0;
  }

  private stayOnGround(): void {
    const { position } = this;
    position.x = clamp(position.x, -COAST_REACH, COAST_REACH);
    position.z = Math.min(position.z, shoreline(position.x) + FURTHEST_INLAND);
    position.y = floorHeight(position.x, position.z);
    this.rotation.setFromAxisAngle(AXIS_Y, this.heading);
  }

  private stayOutsideObstacles(): void {
    const { solids, walls } = obstaclesNear(this.position.x);
    const parts = this.hasBoard ? this.carriedParts : [BODY];
    for (const part of parts) {
      for (const solid of solids) this.keepOut(part, (x, z) => pushFromSolid(solid, x, z, part.radius));
      for (const wall of walls) this.keepOut(part, (x, z) => pushFromWall(wall, x, z, part.radius));
      for (const person of this.bystanders) this.keepOut(part, (x, z) => pushFromSolid(person, x, z, part.radius));
    }
  }

  private keepOut({ forward, side }: BodyPart, pushAt: (x: number, z: number) => Push | null): void {
    const { heading, position } = this;
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    const push = pushAt(position.x + side * cos + forward * sin, position.z - side * sin + forward * cos);
    if (!push) return;
    position.x += push.outX * push.distance;
    position.z += push.outZ * push.distance;
    this.slowAgainst(push);
  }

  private slowAgainst({ outX, outZ }: Push): void {
    const towards = -(outX * Math.sin(this.heading) + outZ * Math.cos(this.heading)) * Math.sign(this.speed);
    this.speed *= 1 - HEAD_ON_SLOWDOWN * Math.max(0, towards);
  }
}
