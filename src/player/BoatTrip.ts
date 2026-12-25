import { Euler, Quaternion, Vector3 } from 'three';
import { approach, clamp } from '../core/math';
import { LINEUP_Z, type WaveField } from '../waves/WaveField';
import { BOATS } from '../world/beachLayout';
import type { GroundPoint } from '../world/places';
import { floorHeight, shoreline } from '../world/terrainShape';

type Phase = 'ashore' | 'sailing' | 'leaving';

export const TRIP_SECONDS = 33;

const TO_SEA = Math.PI;
const BOARDING_REACH = 3.7;
const START_OFFSHORE = 14;
const CRUISE_SPEED = 12.5;
const ACCELERATION = 2.6;
const BRAKING_DISTANCE = 32;
const ARRIVAL_DISTANCE = 5;
const SLOWEST_APPROACH = 1.2;
const WAKE = { beam: 0.22, stern: -1.4, strength: 0.4 };
const DRAUGHT = 0.16;
const PLANING_LIFT = 0.03;
const HULL = { half: 2, side: 1.35 };
const BOW_LIFT = 0.05;
const FLOAT_RATE = 5;
const TILT_RATE = 4;
const DEEP_ENOUGH = 1.4;
const LEAVING = { turnRate: 0.22, heading: TO_SEA - 0.75, distance: 520 };
const JUMP_OFF_SIDE = -1.9;

const PASSENGER_SEAT = new Vector3(0, 0.17, -0.9);
const HELM_SEAT = new Vector3(0, 0.26, -1.8);
const STOWED_BOARD = new Vector3(-0.56, 0.9, 0);
const UPSIDE_DOWN = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI);

export class BoatTrip {
  readonly position = new Vector3();
  readonly rotation = new Quaternion();
  readonly velocity = new Vector3();
  readonly passenger = new Vector3();
  readonly helm = new Vector3();
  readonly stowedBoard = new Vector3();
  readonly stowedRotation = new Quaternion();
  heading = TO_SEA;
  speed = 0;
  phase: Phase = 'ashore';
  readonly beam = WAKE.beam;
  readonly stern = WAKE.stern;
  readonly tel = { speed: 0, wet: 1, yawRate: 0 };
  private pitch = 0;
  private roll = 0;
  private readonly tilt = new Euler(0, 0, 0, 'YXZ');

  get isAfloat(): boolean {
    return this.phase !== 'ashore';
  }

  get hasArrived(): boolean {
    return this.position.z <= LINEUP_Z + ARRIVAL_DISTANCE;
  }

  get canJumpOff(): boolean {
    return -floorHeight(this.position.x, this.position.z) > DEEP_ENOUGH;
  }

  nearbyBoat({ x, z }: Vector3): GroundPoint | null {
    return BOATS.find((boat) => Math.hypot(boat.x - x, boat.z - z) < BOARDING_REACH) ?? null;
  }

  setSail(x: number, waves: WaveField): void {
    this.phase = 'sailing';
    this.heading = TO_SEA;
    this.speed = 3;
    this.pitch = 0;
    this.roll = 0;
    this.position.set(x, 0, shoreline(x) - START_OFFSHORE);
    this.position.y = waves.height(x, this.position.z) - DRAUGHT;
    this.step(0, waves);
  }

  dropPassenger(): Vector3 {
    this.phase = 'leaving';
    return new Vector3(JUMP_OFF_SIDE, 0, 0).applyQuaternion(this.rotation).add(this.position);
  }

  beach(): void {
    this.phase = 'ashore';
    this.speed = 0;
    this.velocity.set(0, 0, 0);
  }

  step(dt: number, waves: WaveField): void {
    if (this.phase === 'ashore') return;
    if (this.phase === 'leaving') this.turnAway(dt);
    this.speed += clamp(this.wantedSpeed() - this.speed, -ACCELERATION * dt, ACCELERATION * dt);
    this.velocity.set(Math.sin(this.heading), 0, Math.cos(this.heading)).multiplyScalar(this.speed);
    this.position.addScaledVector(this.velocity, dt);
    this.tel.speed = this.speed * WAKE.strength;
    this.floatOn(waves, dt);
    this.placeLoad();
    if (this.position.z < LINEUP_Z - LEAVING.distance) this.beach();
  }

  private turnAway(dt: number): void {
    const remaining = LEAVING.heading - this.heading;
    this.heading += clamp(remaining, -LEAVING.turnRate * dt, LEAVING.turnRate * dt);
  }

  private wantedSpeed(): number {
    if (this.phase === 'leaving') return CRUISE_SPEED;
    const remaining = this.position.z - LINEUP_Z;
    return Math.max(SLOWEST_APPROACH, CRUISE_SPEED * Math.min(1, remaining / BRAKING_DISTANCE));
  }

  private floatOn(waves: WaveField, dt: number): void {
    const { heading, position } = this;
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    const heightAt = (side: number, along: number) =>
      waves.height(position.x + side * cos + along * sin, position.z - side * sin + along * cos);
    const bow = heightAt(0, HULL.half);
    const stern = heightAt(0, -HULL.half);
    const left = heightAt(HULL.side, 0);
    const right = heightAt(-HULL.side, 0);
    const pace = this.speed / CRUISE_SPEED;
    const level = (bow + stern + left + right) / 4 - DRAUGHT + PLANING_LIFT * pace;
    position.y += (level - position.y) * approach(FLOAT_RATE, dt);
    const wantedPitch = -Math.atan2(bow - stern, 2 * HULL.half) - BOW_LIFT * pace;
    const wantedRoll = Math.atan2(left - right, 2 * HULL.side);
    this.pitch += (wantedPitch - this.pitch) * approach(TILT_RATE, dt);
    this.roll += (wantedRoll - this.roll) * approach(TILT_RATE, dt);
    this.rotation.setFromEuler(this.tilt.set(this.pitch, heading, this.roll));
  }

  private placeLoad(): void {
    const { position, rotation } = this;
    this.passenger.copy(PASSENGER_SEAT).applyQuaternion(rotation).add(position);
    this.helm.copy(HELM_SEAT).applyQuaternion(rotation).add(position);
    this.stowedBoard.copy(STOWED_BOARD).applyQuaternion(rotation).add(position);
    this.stowedRotation.copy(rotation).multiply(UPSIDE_DOWN);
  }
}
