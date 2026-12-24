import { Quaternion, Vector3 } from 'three';
import { approach, clamp } from '../core/math';
import { SEATS, SOLIDS, SWING, swingAngle, type Posture, type Seat, type Solid } from '../world/beachLayout';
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
const WADE_DRAG = { from: 0.25, to: 1.1, slowest: 0.45 };
const BODY: BodyPart = { side: 0, forward: 0, radius: 0.3 };
const CARRIED_BOARD = { side: -0.3, forward: 0.08, radius: 0.17, along: [-0.85, -0.45, 0.45, 0.85] };
const NEARBY_SOLID = 3.5;
const HEAD_ON_SLOWDOWN = 0.12;
const SLOPE_REACH = 0.35;
const SEAT_REACH = 2.2;
const SECONDS_TO_SETTLE = 0.5;
const PLANTED_BOARD = { forward: -0.15, buried: 0.14, lean: 0.1 };

const STEP_AWAY: Record<Posture, number> = { beanBag: 1.5, sunbed: 1.9, log: 1.25, swing: 0.8 };
const BOARD_SIDE: Record<Posture, number> = { beanBag: -0.95, sunbed: -0.85, log: -1.35, swing: -2 };

const AXIS_X = new Vector3(1, 0, 0);
const AXIS_Y = new Vector3(0, 1, 0);

export function stillWaterDepth(x: number, z: number): number {
  return Math.max(0, -floorHeight(x, z));
}

function bodyWithBoard(boardHalfLength: number): BodyPart[] {
  const { along, side, forward, radius } = CARRIED_BOARD;
  return [BODY, ...along.map((share) => ({ side, forward: forward + share * boardHalfLength, radius }))];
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
  seat: Seat | null = null;
  takenSeats: ReadonlySet<Seat> = new Set();
  bystanders: readonly Solid[] = [];
  private seatedTime = 0;
  private boardHalfLength = 0.93;
  private bodyParts = bodyWithBoard(this.boardHalfLength);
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

  carryBoard(halfLength: number): void {
    this.boardHalfLength = halfLength;
    this.bodyParts = bodyWithBoard(halfLength);
    if (this.seat) this.plantBoard(this.seat);
  }

  carryNothing(): void {
    this.bodyParts = [BODY];
  }

  begin(x: number, z: number, heading: number, speed = 0): void {
    this.position.set(x, 0, z);
    this.heading = heading;
    this.speed = clamp(speed, 0, SPEED.run);
    this.turnRate = 0;
    this.acceleration = 0;
    this.seat = null;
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
    for (const seat of SEATS) {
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
    this.plantBoard(seat);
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

  private plantBoard(seat: Seat): void {
    const { plantedPosition, plantedRotation, tilt } = this;
    plantedRotation.setFromAxisAngle(AXIS_Y, seat.yaw);
    plantedPosition.set(BOARD_SIDE[seat.posture], 0, PLANTED_BOARD.forward).applyQuaternion(plantedRotation);
    plantedPosition.x += seat.x;
    plantedPosition.z += seat.z;
    const ground = floorHeight(plantedPosition.x, plantedPosition.z);
    plantedPosition.y = ground + this.boardHalfLength - PLANTED_BOARD.buried;
    plantedRotation.multiply(tilt.setFromAxisAngle(AXIS_X, -Math.PI / 2 - PLANTED_BOARD.lean));
  }

  private move(dt: number, intent: WalkIntent): void {
    this.turn(dt, intent);
    this.changeSpeed(dt, this.wantedSpeed(intent));
    this.velocity.set(Math.sin(this.heading), 0, Math.cos(this.heading)).multiplyScalar(this.speed);
    this.position.addScaledVector(this.velocity, dt);
    this.advanceStride(dt);
    this.stayOutsideSolids();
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

  private stayOutsideSolids(): void {
    for (const solid of SOLIDS) this.stayOutside(solid);
    for (const person of this.bystanders) this.stayOutside(person);
  }

  private stayOutside(solid: Solid): void {
    const { x, z } = this.position;
    if (Math.abs(solid.x - x) > NEARBY_SOLID || Math.abs(solid.z - z) > NEARBY_SOLID) return;
    for (const part of this.bodyParts) this.pushAwayFrom(solid, part);
  }

  private pushAwayFrom(solid: Solid, { side, forward, radius }: BodyPart): void {
    const { position } = this;
    const sin = Math.sin(this.heading);
    const cos = Math.cos(this.heading);
    const reach = solid.radius + radius;
    const offsetX = position.x + side * cos + forward * sin - solid.x;
    const offsetZ = position.z - side * sin + forward * cos - solid.z;
    const distance = Math.hypot(offsetX, offsetZ);
    if (distance >= reach || distance === 0) return;
    const outX = offsetX / distance;
    const outZ = offsetZ / distance;
    position.x += outX * (reach - distance);
    position.z += outZ * (reach - distance);
    this.slowAgainst(outX, outZ);
  }

  private slowAgainst(outX: number, outZ: number): void {
    const towards = -(outX * Math.sin(this.heading) + outZ * Math.cos(this.heading)) * Math.sign(this.speed);
    this.speed *= 1 - HEAD_ON_SLOWDOWN * Math.max(0, towards);
  }
}
