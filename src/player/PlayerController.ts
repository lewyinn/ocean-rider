import { Vector3 } from 'three';
import { approach, clamp } from '../core/math';
import { BoardPhysics, neutralInput, type BoardInput } from '../physics/BoardPhysics';
import { WaveField, type Wave } from '../waves/WaveField';
import type { GroundPoint } from '../world/beachLayout';
import { AirTrick, type Grab, type Landing } from './AirTrick';
import { BeachWalk, stillWaterDepth, type Footfall } from './BeachWalk';
import { BoatTrip } from './BoatTrip';
import { Pump } from './Pump';
import { Stamina } from './Stamina';

export type PlayerState =
  | 'READY'
  | 'PADDLING'
  | 'POPUP'
  | 'RIDING'
  | 'AIRBORNE'
  | 'WIPEOUT'
  | 'SWIMMING'
  | 'WALKING'
  | 'BOATING';

const FLOW: Record<PlayerState, PlayerState[]> = {
  READY: ['PADDLING'],
  PADDLING: ['POPUP', 'WIPEOUT', 'WALKING', 'READY'],
  POPUP: ['RIDING', 'WIPEOUT', 'READY'],
  RIDING: ['AIRBORNE', 'WIPEOUT', 'PADDLING', 'WALKING', 'READY'],
  AIRBORNE: ['RIDING', 'WIPEOUT', 'READY'],
  WIPEOUT: ['SWIMMING', 'READY'],
  SWIMMING: ['PADDLING', 'WALKING', 'READY'],
  WALKING: ['PADDLING', 'BOATING', 'READY'],
  BOATING: ['PADDLING', 'READY'],
};

const HARD_IMPACT = 4.5;
const LOOSE_RAIL_SLIP = 4;
const LANDING_RECOVERY_SECONDS = 1;
const REALIGN_SECONDS = 0.5;
const TIPPED_SECONDS = 0.6;
const LOWEST_BALANCE = 0.12;
const BIG_AIR_SECONDS = 0.9;
const TAKEOFF_SECONDS = 0.4;
const STAND_UP_MEMORY_SECONDS = 0.6;
const SECONDS_UNDER_WATER = 1.7;
const LONGEST_WIPEOUT_SECONDS = 5;
const SURFACED_DEPTH = 0.4;
const REMOUNT_SECONDS = 0.9;
const LIP_HIT_DRAIN = 3;
const WHITEWATER_DRAIN = { start: 6, thinnestFoam: 0.3, perSecond: 1.05, crouchRelief: 0.7 };
const STRUCK = { start: 3, end: 14, foam: 0.5, reach: 1.2, smallestWave: 1.2, seconds: 0.25, graceSeconds: 3 };
const WADING = {
  standUp: 0.65,
  aground: 0.35,
  launch: 0.3,
  afloat: 1,
  launchSeconds: 3,
  runningSpeed: 2.4,
  runningDepth: 0.36,
  jumpSeconds: 0.22,
};

const JUMP_OFF_SPEED_SHARE = 0.3;
const TOWARDS_BEACH = 0;

export interface Intent {
  steer: number;
  forward: boolean;
  back: boolean;
  shift: boolean;
  space: boolean;
  cutback: boolean;
  snap: boolean;
  grab: Grab | null;
}

export const noIntent = (): Intent => ({
  steer: 0,
  forward: false,
  back: false,
  shift: false,
  space: false,
  cutback: false,
  snap: false,
  grab: null,
});

export type SplashKind = 'paddle' | 'launch' | 'land' | 'turn';

export interface PlayerEvents {
  state(from: PlayerState, to: PlayerState): void;
  wipeout(reason: string, energy: number): void;
  rideStart(waveHeight: number): void;
  rideEnd(completed: boolean): void;
  landing(landing: Landing): void;
  splash(strength: number, kind: SplashKind): void;
  footstep(footfall: Footfall): void;
  boarding(boat: GroundPoint): void;
  hint(text: string): void;
}

interface IncomingWave {
  distance: number;
  height: number;
  eta: number;
}

function ease(dt: number, current: number, target: number, riseRate: number, fallRate = riseRate): number {
  const rate = Math.abs(target) > Math.abs(current) ? riseRate : fallRate;
  return current + (target - current) * approach(rate, dt);
}

export class PlayerController {
  state: PlayerState = 'READY';
  stateTime = 0;
  readonly input: BoardInput = neutralInput();
  balance = 1;
  popup = 0;
  sitting = false;
  inBarrel = false;
  barrelDepth = 0;
  onLip = false;
  canStand = false;
  maneuverPose: 'cutback' | 'snap' | null = null;
  rideTime = 0;
  lookBack = 0;
  difficulty = 1;
  readonly stamina = new Stamina();
  readonly trick = new AirTrick();
  readonly walk = new BeachWalk();
  readonly boat = new BoatTrip();

  private readonly pump = new Pump();
  private maneuverTimeLeft = 0;
  private maneuverDirection = 0;
  private maneuverDuration = 1;
  private maneuverCooldown = 0;
  private lostTime = 0;
  private recoveryTimeLeft = 0;
  private tippedTime = 0;
  private struckTime = 0;
  private idleTime = 0;
  private strokeTime = 0;
  private standHintCooldown = 0;
  private standUpRequestLeft = 0;
  private lastJumpTime = -Infinity;
  private readonly head = new Vector3();
  private readonly fwd = new Vector3();
  private readonly up = new Vector3();
  private readonly tmp = new Vector3();

  constructor(
    private readonly board: BoardPhysics,
    private readonly waves: WaveField,
    private readonly ev: PlayerEvents,
  ) {}

  get isRiding(): boolean {
    return this.state === 'RIDING' || this.state === 'AIRBORNE' || this.state === 'POPUP';
  }

  get isInWhitewater(): boolean {
    return this.state === 'RIDING' && this.whitewaterDrain() > 0;
  }

  reset(x: number, z: number): void {
    if (this.isRiding) this.ev.rideEnd(false);
    this.board.setMode('prone');
    this.board.place(x, z, 0);
    Object.assign(this.input, neutralInput());
    this.balance = 1;
    this.popup = 0;
    this.lostTime = 0;
    this.idleTime = 0;
    this.standUpRequestLeft = 0;
    this.stamina.reset();
    this.boat.beach();
    this.clearRideState();
    if (this.state !== 'READY') {
      const from = this.state;
      this.state = 'READY';
      this.stateTime = 0;
      this.ev.state(from, 'READY');
    }
    this.go('PADDLING');
  }

  incoming(): IncomingWave | null {
    let nearest: IncomingWave | null = null;
    for (const w of this.waves.waves) {
      const distance = this.board.position.z - w.z;
      if (distance > 0 && (!nearest || distance < nearest.distance)) {
        const closingSpeed = Math.max(1, w.c - Math.max(0, this.board.velocity.z));
        nearest = { distance, height: w.H, eta: distance / closingSpeed };
      }
    }
    return nearest;
  }

  step(dt: number, it: Intent): void {
    const { board } = this;
    this.stateTime += dt;
    this.boat.step(dt, this.waves);
    this.fwd.set(0, 0, 1).applyQuaternion(board.rotation);
    this.up.set(0, 1, 0).applyQuaternion(board.rotation);
    const wave = this.waves.waveAt(board.position.x, board.position.z);
    const wantsSprint = this.state === 'PADDLING' && it.forward && it.shift;
    const isSprinting = this.stamina.step(dt, wantsSprint);
    this.input.sprint = ease(dt, this.input.sprint, isSprinting ? 1 : 0, 5);

    switch (this.state) {
      case 'READY':
        this.go('PADDLING');
        break;
      case 'PADDLING':
        this.stepPaddling(dt, it, wave);
        break;
      case 'POPUP':
        this.stepPopup(dt, it, wave);
        break;
      case 'RIDING':
      case 'AIRBORNE':
        this.stepStanding(dt, it, wave);
        break;
      case 'WIPEOUT':
        this.stepWipeout();
        break;
      case 'SWIMMING':
        this.stepSwimming(wave);
        break;
      case 'WALKING':
        this.stepWalking(dt, it);
        break;
      case 'BOATING':
        this.stepBoating(it);
        break;
    }
  }

  setSail(x: number): void {
    this.walk.seat = null;
    this.boat.setSail(x, this.waves);
    this.board.carry(this.boat.position, this.boat.rotation);
    this.go('BOATING');
  }

  wipeout(reason: string, energy: number): void {
    if (this.state === 'WIPEOUT' || this.state === 'SWIMMING') return;
    const wasRiding = this.isRiding;
    const v = this.board.velocity;
    const kick = this.tmp.set(v.x * 0.15 + (Math.random() - 0.5) * 2, 1.6 * energy, 1.2 * energy).clone();
    this.board.eject(kick, SECONDS_UNDER_WATER * energy);
    this.clearRideState();
    this.balance = 0;
    this.go('WIPEOUT');
    this.ev.wipeout(reason, energy);
    if (wasRiding) this.ev.rideEnd(false);
  }

  private go(to: PlayerState): void {
    if (this.state === to || !FLOW[this.state].includes(to)) return;
    const from = this.state;
    this.state = to;
    this.stateTime = 0;
    this.ev.state(from, to);
  }

  private clearRideState(): void {
    this.waves.riding = false;
    this.inBarrel = false;
    this.maneuverPose = null;
    this.maneuverTimeLeft = 0;
    this.recoveryTimeLeft = 0;
    this.input.pump = 0;
    this.input.spinRate = 0;
    this.input.realign = false;
    this.pump.reset();
    this.trick.reset();
  }

  private stepPaddling(dt: number, it: Intent, wave: Wave | null): void {
    const { board, input } = this;
    const { tel } = board;
    input.steer = ease(dt, input.steer, it.steer, 5, 8);
    input.paddle = ease(dt, input.paddle, it.forward ? 1 : 0, 4, 5);
    input.brake = ease(dt, input.brake, it.back ? 1 : 0, 6);
    input.crouch = 0;
    input.trim = it.forward ? 0.25 : 0;
    input.drive = 0;
    input.release = 0;

    const forwardSpeed = board.velocity.dot(this.fwd);
    const isCarried = !!wave && forwardSpeed > wave.c * 0.5 && tel.rel > 0.05;
    this.canStand = isCarried && tel.k < 6 && this.fwd.z > 0.1;
    this.updateWaiting(dt, it, forwardSpeed, wave);
    this.updatePaddleStroke(dt);
    this.standHintCooldown -= dt;
    this.updateStandUpRequest(dt, it, wave);
    if (this.up.y < 0.25 && wave && tel.k > 0 && tel.k < 6) this.wipeout('Caught by the lip', 0.8);
    this.checkStruckByWave(dt, it, wave);
    if (this.state === 'PADDLING' && this.isAshore()) this.startWalking(board.position, this.headingOfBoard());
  }

  private checkStruckByWave(dt: number, it: Intent, wave: Wave | null): void {
    const isStruck = !!wave && this.stateTime > STRUCK.graceSeconds && this.isUnderBreakingWave(it, wave);
    this.struckTime = isStruck ? this.struckTime + dt : 0;
    if (this.struckTime > STRUCK.seconds) this.wipeout('Hit by the breaking wave', 1);
  }

  private isUnderBreakingWave(it: Intent, wave: Wave): boolean {
    const { tel, position, velocity } = this.board;
    const isDivingThrough = it.forward && this.fwd.z < 0.35;
    const isCarriedAlong = velocity.z > wave.c * 0.5;
    if (isDivingThrough || isCarriedAlong || tel.foam < STRUCK.foam) return false;
    const isBroken = tel.k > STRUCK.start && tel.k < STRUCK.end;
    const isTall = WaveField.heightAt(wave, position.x) > STRUCK.smallestWave;
    return isBroken && isTall && WaveField.metresAhead(wave, position.x, position.z) < STRUCK.reach * wave.H;
  }

  private headingOfBoard(): number {
    return Math.atan2(this.fwd.x, this.fwd.z);
  }

  private isAshore(): boolean {
    const { x, z } = this.board.position;
    const depth = stillWaterDepth(x, z);
    const isHeadingIn = this.fwd.z > 0;
    if (isHeadingIn) return depth < WADING.standUp;
    return depth < WADING.aground && this.stateTime > WADING.launchSeconds;
  }

  private startWalking(from: Vector3, heading: number, speed = 0): void {
    this.board.setMode('carried');
    this.walk.begin(from.x, from.z, heading, speed);
    this.board.carry(this.walk.position, this.walk.rotation);
    Object.assign(this.input, neutralInput());
    this.balance = 1;
    this.canStand = false;
    this.sitting = false;
    this.standUpRequestLeft = 0;
    this.go('WALKING');
  }

  private stepWalking(dt: number, it: Intent): void {
    const { walk } = this;
    const stepsTaken = Math.floor(walk.stride * 2);
    walk.step(dt, it, this.waves.time);
    this.board.carry(walk.position, walk.rotation);
    this.standHintCooldown -= dt;
    if (walk.seat) return;
    if (Math.floor(walk.stride * 2) !== stepsTaken) this.ev.footstep(walk.footfall);
    const seat = it.snap ? walk.nearbySeat() : null;
    const boat = it.snap ? this.boat.nearbyBoat(walk.position) : null;
    if (seat) walk.sit(seat);
    else if (boat) this.ev.boarding(boat);
    else if (this.wantsToLaunch(it)) this.launchFromBeach();
    else if (it.space) this.hint('Run into the sea to jump on your board');
  }

  private wantsToLaunch(it: Intent): boolean {
    const { walk } = this;
    if (walk.waterDepth > WADING.afloat) return true;
    if (!walk.isFacingSea) return false;
    const isRunningIn = walk.speed > WADING.runningSpeed && walk.waterDepth > WADING.runningDepth;
    return isRunningIn || (it.space && walk.waterDepth > WADING.launch);
  }

  private launchFromBeach(): void {
    const { position, heading, speed } = this.walk;
    const reach = speed * WADING.jumpSeconds;
    const x = position.x + Math.sin(heading) * reach;
    const z = position.z + Math.cos(heading) * reach;
    this.board.setMode('prone');
    this.board.place(x, z, heading, speed);
    this.idleTime = 0;
    this.go('PADDLING');
    if (speed > WADING.runningSpeed) this.ev.splash(0.7, 'launch');
  }

  private stepBoating(it: Intent): void {
    const { board, boat } = this;
    board.carry(boat.position, boat.rotation);
    if (!boat.hasArrived && !(it.space && boat.canJumpOff)) return;
    const { x, z } = boat.dropPassenger();
    board.setMode('prone');
    if (boat.hasArrived) board.place(x, z, TOWARDS_BEACH);
    else board.place(x, z, boat.heading, boat.speed * JUMP_OFF_SPEED_SHARE);
    this.idleTime = 0;
    this.go('PADDLING');
    this.ev.splash(0.8, 'launch');
  }

  private updateStandUpRequest(dt: number, it: Intent, wave: Wave | null): void {
    if (it.space) this.standUpRequestLeft = STAND_UP_MEMORY_SECONDS;
    if (this.standUpRequestLeft <= 0) return;
    if (wave && this.canStand) {
      this.standUp(wave);
      return;
    }
    this.standUpRequestLeft -= dt;
    if (this.standUpRequestLeft <= 0) this.hintAboutStandingUp(wave);
  }

  private updateWaiting(dt: number, it: Intent, forwardSpeed: number, wave: Wave | null): void {
    const isActive = it.forward || Math.abs(it.steer) > 0 || forwardSpeed > 2;
    this.idleTime = isActive ? 0 : this.idleTime + dt;
    const incoming = this.incoming();
    this.sitting = this.idleTime > 2.2 && (!incoming || incoming.distance > 22) && !wave;
    const isWaveApproaching = incoming && incoming.distance < 45 && incoming.distance > 10;
    this.lookBack = ease(dt, this.lookBack, isWaveApproaching ? 1 : 0, 2);
  }

  private updatePaddleStroke(dt: number): void {
    if (this.input.paddle <= 0.5) return;
    this.strokeTime += dt * (1 + 0.6 * this.input.sprint);
    if (this.strokeTime > 0.62) {
      this.strokeTime = 0;
      this.ev.splash(0.25, 'paddle');
    }
  }

  private standUp(wave: Wave): void {
    this.popup = 0;
    this.balance = 0.9;
    this.rideTime = 0;
    this.lostTime = 0;
    this.standUpRequestLeft = 0;
    this.board.setMode('stand');
    this.waves.riding = true;
    this.go('POPUP');
    this.ev.rideStart(WaveField.heightAt(wave, this.board.position.x));
  }

  private hintAboutStandingUp(wave: Wave | null): void {
    if (wave) this.hint('Not fast enough yet. Hold W and Shift to sprint');
    else this.hint('Wait for a wave, then paddle with W until it lifts you');
  }

  private hint(text: string): void {
    if (this.standHintCooldown > 0) return;
    this.standHintCooldown = 2.5;
    this.ev.hint(text);
  }

  private loseBalance(amount: number): void {
    const floor = Math.min(this.balance, LOWEST_BALANCE);
    this.balance = Math.max(floor, this.balance - (amount * this.difficulty) / this.board.feel.steadiness);
  }

  private stepPopup(dt: number, it: Intent, wave: Wave | null): void {
    const { input } = this;
    this.popup = Math.min(1, this.popup + dt / 0.4);
    input.paddle = 0;
    input.brake = 0;
    input.crouch = 0.4;
    input.steer = ease(dt, input.steer, it.steer * 0.35, 5);
    input.trim = ease(dt, input.trim, 0, 6);
    this.rideTime += dt;
    if (this.popup >= 1) this.go('RIDING');
    this.checkFall(dt, wave);
  }

  private stepStanding(dt: number, it: Intent, wave: Wave | null): void {
    const { input } = this;
    this.rideTime += dt;
    this.maneuverCooldown -= dt;
    this.tryStartManeuver(it);
    const steer = this.advanceManeuver(dt, it.steer);
    input.steer = ease(dt, input.steer, steer, 14, 16);
    input.trim = ease(dt, input.trim, (it.forward ? 1 : 0) - (it.back ? 1 : 0), 5);
    input.crouch = ease(dt, input.crouch, it.shift ? 1 : 0, 8);
    input.paddle = 0;
    input.brake = ease(dt, input.brake, it.back ? 1 : 0, 4);

    if (this.state === 'RIDING') this.stepRiding(dt, it, wave);
    else this.stepAirborne(dt, it);
    if (this.state === 'RIDING' || this.state === 'AIRBORNE') this.checkFall(dt, wave);
  }

  private tryStartManeuver(it: Intent): void {
    const isReady = this.state === 'RIDING' && this.maneuverTimeLeft <= 0 && this.maneuverCooldown <= 0;
    if (!isReady || (!it.cutback && !it.snap)) return;
    this.maneuverPose = it.cutback ? 'cutback' : 'snap';
    this.maneuverDirection = Math.sign(this.fwd.x) || 1;
    this.maneuverDuration = it.cutback ? 1.35 : 0.6;
    this.maneuverTimeLeft = this.maneuverDuration;
    this.maneuverCooldown = 2;
    if (this.board.tel.speed < 5) this.loseBalance(0.15);
  }

  private advanceManeuver(dt: number, steer: number): number {
    const { input } = this;
    const { speed } = this.board.tel;
    input.drive = 0;
    input.release = 0;
    if (this.maneuverTimeLeft <= 0) return steer;

    this.maneuverTimeLeft -= dt;
    const fadeIn = Math.min(1, (this.maneuverDuration - this.maneuverTimeLeft) / 0.15);
    const strength = fadeIn * Math.min(1, this.maneuverTimeLeft / 0.15);
    input.drive = strength;
    input.release = this.maneuverPose === 'snap' ? strength : 0;
    const hasReversed = this.fwd.x * this.maneuverDirection < -0.72;
    if (this.maneuverPose === 'cutback' && hasReversed) this.maneuverTimeLeft = 0;
    if (strength > 0.8 && speed > 5 && Math.random() < dt * 14) this.ev.splash(0.5 + speed * 0.05, 'turn');
    if (this.maneuverTimeLeft <= 0) {
      this.maneuverPose = null;
      this.maneuverCooldown = 0.35;
    }
    return clamp(steer * 0.4 + this.maneuverDirection * strength, -1, 1);
  }

  private stepRiding(dt: number, it: Intent, wave: Wave | null): void {
    const { tel } = this.board;
    this.stepPump(dt, it, wave);
    if (it.space && tel.airTime < 0.1 && !this.board.isLaunching) this.jump();
    if (tel.airTime > 0.1) {
      this.input.pump = 0;
      this.pump.reset();
      this.trick.reset();
      this.go('AIRBORNE');
    }
    this.waves.pocket = it.back ? 3 : this.inBarrel && !it.forward ? 1.6 : -1;
    this.updateBalance(dt, it);
    if (this.isRiding) this.checkEnd(dt, wave);
  }

  private jump(): void {
    const { board } = this;
    const lipBoost = Math.min(2.8, Math.max(0, board.tel.rel - 0.35) * 7);
    const launchSpeed = 1.6 + lipBoost + 0.7 * this.input.crouch;
    const climbSpeed = Math.max(0, board.velocity.y);
    board.pop(Math.max(1.6, launchSpeed - 0.5 * climbSpeed));
    this.lastJumpTime = this.waves.time;
    this.ev.splash(0.5 + 0.35 * lipBoost, 'launch');
  }

  private stepPump(dt: number, it: Intent, wave: Wave | null): void {
    const { tel } = this.board;
    const isOnFace = !!wave && tel.airTime < 0.1 && tel.k < 6 && !this.inBarrel;
    if (this.pump.step(dt, it.shift, isOnFace)) this.ev.splash(0.4, 'turn');
    this.input.pump = this.pump.push;
  }

  private stepAirborne(dt: number, it: Intent): void {
    const { tel } = this.board;
    this.trick.step(dt, tel.yawRate, it.grab);
    this.input.spinRate = this.trick.spinRate(it.steer, this.board.angleOffTravel(), this.stateTime);
    if (tel.airTime === 0) this.land();
    else if (this.stateTime > 4) this.wipeout('Lost in the air', 1);
  }

  private land(): void {
    const { tel } = this.board;
    const { trick } = this;
    const air = this.stateTime + 0.1;
    const isSideways = trick.landsSideways(this.board.angleOffTravel());
    const isSoft = tel.align > 0.35 && tel.impact < 14 + 3 * this.input.crouch;
    const isClean = isSoft && !isSideways;
    const isRealJump = air > 0.28;
    const secondsSinceJump = this.waves.time - this.lastJumpTime;
    const isBigJump = air > BIG_AIR_SECONDS && secondsSinceJump < air + TAKEOFF_SECONDS;
    if (isRealJump) {
      this.ev.landing({ air, spin: trick.spin, grab: trick.completedGrab, clean: isClean });
      this.ev.splash(Math.min(2.2, 0.4 + tel.impact * 0.18), 'land');
    }
    if (trick.grab) this.loseBalance(0.2);
    trick.reset();
    this.input.spinRate = 0;
    tel.impact = 0;
    this.recoveryTimeLeft = LANDING_RECOVERY_SECONDS;
    this.go('RIDING');
    if (isClean || !isRealJump) return;
    if (isSideways && isBigJump) this.wipeout('Landed sideways', 1);
    else this.loseBalance(0.3);
  }

  private stepWipeout(): void {
    Object.assign(this.input, neutralInput());
    if (this.board.isHeldUnder) return;
    if (this.board.swimmerDepth() < SURFACED_DEPTH || this.stateTime > LONGEST_WIPEOUT_SECONDS) this.go('SWIMMING');
  }

  private stepSwimming(wave: Wave | null): void {
    const { board } = this;
    Object.assign(this.input, neutralInput());
    const toBoard = this.tmp.copy(board.position).sub(board.swimmer);
    toBoard.y = 0;
    board.swim(toBoard.normalize());
    if (this.stateTime < REMOUNT_SECONDS) return;
    const isInWhitewater = wave && board.tel.k > 6;
    if (isInWhitewater && this.stateTime < 3) return;
    if (stillWaterDepth(board.swimmer.x, board.swimmer.z) < WADING.standUp) {
      this.startWalking(board.swimmer, 0);
      return;
    }
    board.setMode('prone');
    board.place(board.swimmer.x, board.swimmer.z, 0);
    this.balance = 1;
    this.idleTime = 0;
    this.go('PADDLING');
  }

  private updateBalance(dt: number, it: Intent): void {
    const { tel } = this.board;
    const { crouch } = this.input;
    this.recoveryTimeLeft = Math.max(0, this.recoveryTimeLeft - dt);
    const isRecovering = this.recoveryTimeLeft > 0;
    this.input.realign = isRecovering && this.recoveryTimeLeft > LANDING_RECOVERY_SECONDS - REALIGN_SECONDS;
    if (tel.impact > HARD_IMPACT && !isRecovering) {
      this.loseBalance((tel.impact - HARD_IMPACT) * 1.5 * dt * (1 - 0.55 * crouch));
    }
    tel.impact = 0;
    const regain = 0.4 + 0.24 * crouch + 0.1 * Math.min(1, tel.speed / 8);
    const recoveryRelief = isRecovering ? 0.2 : 1;
    this.loseBalance(this.balanceDrain(it) * 0.6 * (1 - 0.42 * crouch) * recoveryRelief * dt);
    this.balance = Math.min(1, this.balance + regain * dt);
  }

  private balanceDrain(it: Intent): number {
    const { tel } = this.board;
    const { steer, trim } = this.input;
    const stalling = Math.max(0, 3.6 - tel.speed) * 0.22;
    const overLeaning = Math.abs(steer) * Math.max(0, 5.2 - tel.speed) * 0.26;
    const railSliding = Math.max(0, tel.slip - LOOSE_RAIL_SLIP) * 0.12;
    const deckMismatch = Math.max(0, 0.86 - tel.align) * 2.2;
    const whitewater = tel.k > 6 ? tel.foam * 0.62 : 0;
    const pearling = Math.max(0, tel.noseDepth - 0.22) * (it.forward ? 5 : 2.8) * Math.min(1, tel.speed / 6);
    const noseHeavy = trim > 0.7 && tel.speed > 8 ? 0.12 : 0;
    return stalling + overLeaning + railSliding + deckMismatch + whitewater + pearling + noseHeavy;
  }

  private checkFall(dt: number, wave: Wave | null): void {
    const { tel } = this.board;
    this.updateHead();
    const lip = this.waves.lipQuery(this.head.x, this.head.y, this.head.z);
    this.inBarrel = lip.covered && lip.k > 1.2 && lip.k < 8.5;
    this.barrelDepth = this.inBarrel ? Math.max(0, lip.k - 1.2) : 0;
    this.onLip = !!wave && tel.rel > 0.8 && tel.k > -0.6 && tel.k < 9 && tel.wet > 0.05;
    if (lip.hit && lip.k > 1.4) {
      const drain = LIP_HIT_DRAIN * (1 - 0.5 * this.input.crouch);
      if (this.isKnockedOff(drain * dt, 'Hit by the lip', 1.2)) return;
    }
    if (this.isKnockedOff(this.whitewaterDrain() * dt, 'Swallowed by the whitewater', 1)) return;
    this.checkTipped(dt);
  }

  private isKnockedOff(drain: number, reason: string, energy: number): boolean {
    if (drain <= 0) return false;
    this.balance -= (drain * this.difficulty) / this.board.feel.steadiness;
    if (this.balance > 0) return false;
    this.wipeout(reason, energy);
    return true;
  }

  private whitewaterDrain(): number {
    const { tel } = this.board;
    const { start, thinnestFoam, perSecond, crouchRelief } = WHITEWATER_DRAIN;
    const isInFoam = !this.inBarrel && tel.k > start && tel.foam > thinnestFoam && tel.airTime === 0;
    return isInFoam ? tel.foam * perSecond * (1 - crouchRelief * this.input.crouch) : 0;
  }

  private updateHead(): void {
    const { up } = this;
    const crouch = Math.max(this.input.crouch, this.inBarrel ? 0.85 : 0);
    const headHeight = this.state === 'POPUP' ? 0.7 : 1.45 - 0.55 * crouch;
    const bodyDirection = this.tmp.set(up.x * 0.55, up.y * 0.55 + 0.45, up.z * 0.55);
    this.head.copy(this.board.position).addScaledVector(bodyDirection, headHeight);
  }

  private checkTipped(dt: number): void {
    const { tel } = this.board;
    const isTipped = this.recoveryTimeLeft <= 0 && (this.up.y < -0.15 || (tel.align < 0.2 && tel.wet > 0.4));
    this.tippedTime = isTipped ? this.tippedTime + dt : Math.max(0, this.tippedTime - dt * 2);
    if (this.tippedTime > TIPPED_SECONDS) {
      this.tippedTime = 0;
      this.wipeout('Lost control of the board', 1);
    }
  }

  private checkEnd(dt: number, wave: Wave | null): void {
    const { tel, position } = this.board;
    const metresAhead = wave ? WaveField.metresAhead(wave, position.x, position.z) : 0;
    const isBehindWave = wave && metresAhead < -0.6 * wave.H && tel.k < 6;
    const isRideOver = !wave || isBehindWave || tel.speed < 1.9 || position.z > -26;
    this.lostTime = isRideOver ? this.lostTime + dt : Math.max(0, this.lostTime - dt * 2);
    const isAshore = this.isAshore();
    if (this.lostTime <= 1.6 && !isAshore) return;
    this.ev.rideEnd(true);
    this.clearRideState();
    if (isAshore) {
      this.startWalking(position, this.headingOfBoard(), tel.speed);
      return;
    }
    this.board.setMode('prone');
    this.go('PADDLING');
  }
}
