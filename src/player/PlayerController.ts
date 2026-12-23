import { Vector3 } from 'three';
import { BoardPhysics, neutralInput, type BoardInput } from '../physics/BoardPhysics';
import { WaveField, type Wave } from '../waves/WaveField';
import { AirTrick, type Grab, type Landing } from './AirTrick';
import { Pump } from './Pump';
import { Stamina } from './Stamina';

export type PlayerState = 'READY' | 'PADDLING' | 'POPUP' | 'RIDING' | 'AIRBORNE' | 'WIPEOUT' | 'SWIMMING';

const FLOW: Record<PlayerState, PlayerState[]> = {
  READY: ['PADDLING'],
  PADDLING: ['POPUP', 'WIPEOUT', 'READY'],
  POPUP: ['RIDING', 'WIPEOUT', 'READY'],
  RIDING: ['AIRBORNE', 'WIPEOUT', 'PADDLING', 'READY'],
  AIRBORNE: ['RIDING', 'WIPEOUT', 'READY'],
  WIPEOUT: ['SWIMMING', 'READY'],
  SWIMMING: ['PADDLING', 'READY'],
};

const HARD_IMPACT = 4.5;
const LOOSE_RAIL_SLIP = 4;
const LANDING_RECOVERY_SECONDS = 1;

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
  hint(text: string): void;
}

interface IncomingWave {
  distance: number;
  height: number;
  eta: number;
}

function ease(dt: number, current: number, target: number, riseRate: number, fallRate = riseRate): number {
  const rate = Math.abs(target) > Math.abs(current) ? riseRate : fallRate;
  return current + (target - current) * (1 - Math.exp(-rate * dt));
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

  private readonly pump = new Pump();
  private maneuverTimeLeft = 0;
  private maneuverDirection = 0;
  private maneuverDuration = 1;
  private maneuverCooldown = 0;
  private lostTime = 0;
  private recoveryTimeLeft = 0;
  private tippedTime = 0;
  private idleTime = 0;
  private strokeTime = 0;
  private standHintCooldown = 0;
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

  reset(x: number, z = -330): void {
    if (this.isRiding) this.ev.rideEnd(false);
    this.board.setMode('prone');
    this.board.place(x, z, 0);
    Object.assign(this.input, neutralInput());
    this.balance = 1;
    this.popup = 0;
    this.lostTime = 0;
    this.idleTime = 0;
    this.stamina.reset();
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
    }
  }

  wipeout(reason: string, energy: number): void {
    if (this.state === 'WIPEOUT' || this.state === 'SWIMMING') return;
    const wasRiding = this.isRiding;
    const v = this.board.velocity;
    const kick = this.tmp.set(v.x * 0.15 + (Math.random() - 0.5) * 2, 1.6 * energy, 1.2 * energy).clone();
    this.board.eject(kick);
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
    const isCarried = !!wave && forwardSpeed > wave.c * 0.62 && tel.rel > 0.08;
    this.canStand = isCarried && tel.k < 6 && this.fwd.z > 0.2;
    this.updateWaiting(dt, it, forwardSpeed, wave);
    this.updatePaddleStroke(dt);
    if (it.space) this.tryStandUp(wave);
    this.standHintCooldown -= dt;
    if (this.up.y < 0.25 && wave && tel.k > 0) this.wipeout('Caught by the lip', 0.8);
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

  private tryStandUp(wave: Wave | null): void {
    if (wave && this.canStand) {
      this.popup = 0;
      this.balance = 0.8;
      this.rideTime = 0;
      this.lostTime = 0;
      this.board.setMode('stand');
      this.waves.riding = true;
      this.go('POPUP');
      this.ev.rideStart(WaveField.heightAt(wave, this.board.position.x));
    } else if (this.standHintCooldown <= 0) {
      this.standHintCooldown = 2.5;
      this.ev.hint(
        wave
          ? 'Not fast enough yet. Hold W and Shift to sprint'
          : 'Wait for a wave, then paddle with W until it lifts you',
      );
    }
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
    input.steer = ease(dt, input.steer, steer, 7 + 5 * input.drive, 9);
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
    if (this.board.tel.speed < 5) this.balance -= 0.22 * this.difficulty;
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
    return Math.max(-1, Math.min(1, steer * 0.4 + this.maneuverDirection * strength));
  }

  private stepRiding(dt: number, it: Intent, wave: Wave | null): void {
    const { tel } = this.board;
    this.stepPump(dt, it, wave);
    if (it.space && tel.wet > 0.1 && !this.board.isLaunching) this.jump();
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
    this.ev.splash(0.5 + 0.35 * lipBoost, 'launch');
    this.balance -= 0.05;
  }

  private stepPump(dt: number, it: Intent, wave: Wave | null): void {
    const { tel } = this.board;
    const isOnFace = !!wave && tel.wet > 0.15 && tel.k < 6 && !this.inBarrel;
    if (this.pump.step(dt, it.shift, isOnFace)) this.ev.splash(0.4, 'turn');
    this.input.pump = this.pump.push;
  }

  private stepAirborne(dt: number, it: Intent): void {
    const { tel } = this.board;
    this.trick.step(dt, tel.yawRate, it.grab);
    this.input.spinRate = this.trick.spinRate(it.steer, this.angleOffTravel());
    if (tel.airTime === 0) this.land();
    else if (this.stateTime > 3) this.wipeout('Lost in the air', 1);
  }

  private angleOffTravel(): number {
    const { velocity } = this.board;
    const difference = Math.atan2(this.fwd.x, this.fwd.z) - Math.atan2(velocity.x, velocity.z);
    return Math.atan2(Math.sin(difference), Math.cos(difference));
  }

  private land(): void {
    const { tel } = this.board;
    const { trick } = this;
    const air = this.stateTime + 0.1;
    const isSideways = trick.landsSideways(this.angleOffTravel());
    const isSoft = tel.align > 0.35 && tel.impact < 14 + 3 * this.input.crouch;
    const isClean = isSoft && !isSideways;
    const isRealJump = air > 0.28;
    if (isRealJump) {
      this.ev.landing({ air, spin: trick.spin, grab: trick.completedGrab, clean: isClean });
      this.ev.splash(Math.min(2.2, 0.4 + tel.impact * 0.18), 'land');
    }
    if (trick.grab) this.balance -= 0.25 * this.difficulty;
    trick.reset();
    this.input.spinRate = 0;
    tel.impact = 0;
    this.recoveryTimeLeft = isClean ? LANDING_RECOVERY_SECONDS : 0;
    this.go('RIDING');
    if (isClean || !isRealJump) return;
    if (air < 0.6) this.balance -= 0.3;
    else this.wipeout(isSideways ? 'Landed sideways' : 'Missed the landing', 1);
  }

  private stepWipeout(): void {
    const { board, waves } = this;
    Object.assign(this.input, neutralInput());
    if (this.stateTime <= 1.9) return;
    const depth = waves.height(board.swimmer.x, board.swimmer.z) - board.swimmer.y;
    if (depth < 0.75 || this.stateTime > 5) this.go('SWIMMING');
  }

  private stepSwimming(wave: Wave | null): void {
    const { board } = this;
    Object.assign(this.input, neutralInput());
    const toBoard = this.tmp.copy(board.position).sub(board.swimmer);
    toBoard.y = 0;
    const distance = toBoard.length();
    if (this.stateTime > 0.7) board.swim(toBoard.normalize());
    const hasReachedBoard = distance < 1.25 && this.stateTime > 1.2;
    if (!hasReachedBoard && this.stateTime <= 9) return;
    const isInWhitewater = wave && board.tel.k > 6;
    if (isInWhitewater && this.stateTime < 9) return;
    board.setMode('prone');
    board.place(board.swimmer.x, Math.min(board.swimmer.z, -14), 0);
    this.balance = 1;
    this.idleTime = 0;
    this.go('PADDLING');
  }

  private updateBalance(dt: number, it: Intent): void {
    const { tel } = this.board;
    const { crouch } = this.input;
    this.recoveryTimeLeft = Math.max(0, this.recoveryTimeLeft - dt);
    const isRecovering = this.recoveryTimeLeft > 0;
    if (tel.impact > HARD_IMPACT && !isRecovering) {
      this.balance -= (tel.impact - HARD_IMPACT) * 3 * dt * this.difficulty * (1 - 0.55 * crouch);
    }
    tel.impact = 0;
    const regain = 0.3 + 0.24 * crouch + 0.1 * Math.min(1, tel.speed / 8);
    const recoveryRelief = isRecovering ? 0.2 : 1;
    const drain = this.balanceDrain(it) * this.difficulty * (1 - 0.42 * crouch) * recoveryRelief;
    this.balance = Math.min(1, this.balance + (regain - drain) * dt);
    if (this.balance <= 0) this.wipeout(this.fallReason(), 0.8);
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

  private fallReason(): string {
    const { tel } = this.board;
    if (tel.noseDepth > 0.26) return 'Nose dive';
    if (tel.k > 6) return 'Swallowed by whitewater';
    if (tel.speed < 3.5) return 'Stalled and sank';
    if (tel.slip > LOOSE_RAIL_SLIP) return 'Rail slipped out';
    return 'Lost balance';
  }

  private checkFall(dt: number, wave: Wave | null): void {
    const { tel } = this.board;
    this.updateHead();
    const lip = this.waves.lipQuery(this.head.x, this.head.y, this.head.z);
    this.inBarrel = lip.covered && lip.k > 1.2 && lip.k < 8.5;
    this.barrelDepth = this.inBarrel ? Math.max(0, lip.k - 1.2) : 0;
    this.onLip = !!wave && tel.rel > 0.8 && tel.k > -0.6 && tel.k < 9 && tel.wet > 0.05;
    if (lip.hit && lip.k > 1.4) {
      this.balance -= dt * 2.6 * this.difficulty * (1 - 0.5 * this.input.crouch);
      if (this.balance <= 0) {
        this.wipeout('Hit by the lip', 1.2);
        return;
      }
    }
    this.checkTipped(dt);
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
    const isTipped = this.up.y < -0.15 || (tel.align < 0.2 && tel.wet > 0.4);
    this.tippedTime = isTipped ? this.tippedTime + dt : Math.max(0, this.tippedTime - dt * 2);
    if (this.tippedTime > 0.4) {
      this.tippedTime = 0;
      this.wipeout('Lost control of the board', 1);
    }
  }

  private checkEnd(dt: number, wave: Wave | null): void {
    const { tel, position } = this.board;
    const isBehindWave = wave && position.z < wave.z - 0.6 * wave.H && tel.k < 6;
    const isRideOver = !wave || isBehindWave || tel.speed < 1.9 || position.z > -26;
    this.lostTime = isRideOver ? this.lostTime + dt : Math.max(0, this.lostTime - dt * 2);
    if (this.lostTime > 1.6) {
      this.ev.rideEnd(true);
      this.clearRideState();
      this.board.setMode('prone');
      this.go('PADDLING');
    }
  }
}
