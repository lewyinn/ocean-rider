import type { BoardTelemetry } from '../physics/BoardPhysics';
import type { Grab, Landing } from '../player/AirTrick';

export type ManeuverName =
  | 'Bottom turn'
  | 'Top turn'
  | 'Snap'
  | 'Cutback'
  | 'Carve'
  | 'Floater'
  | 'Barrel'
  | 'Aerial'
  | 'Indy air'
  | 'Melon air'
  | 'Air 360'
  | 'Indy 360'
  | 'Melon 360';

export interface Maneuver {
  name: ManeuverName;
  quality: number;
  points: number;
  detail: string;
}

export interface MotionSample {
  tel: BoardTelemetry;
  heading: number;
  vx: number;
  balance: number;
  inBarrel: boolean;
  barrelDepth: number;
  onLip: boolean;
  airborne: boolean;
  spin: number;
  grab: Grab | null;
}

const BASE_POINTS: Record<ManeuverName, number> = {
  'Bottom turn': 120,
  'Top turn': 180,
  Carve: 160,
  Snap: 320,
  Cutback: 380,
  Floater: 300,
  Barrel: 700,
  Aerial: 600,
  'Indy air': 800,
  'Melon air': 800,
  'Air 360': 1000,
  'Indy 360': 1300,
  'Melon 360': 1300,
};

const FULL_SPIN = 5.2;

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

const toDegrees = (radians: number) => (radians * 180) / Math.PI;

const roundedDegrees = (radians: number) => Math.round(toDegrees(radians) / 10) * 10;

function airName(spin: number, grab: Grab | null): ManeuverName {
  const isFullSpin = spin >= FULL_SPIN;
  if (grab === 'indy') return isFullSpin ? 'Indy 360' : 'Indy air';
  if (grab === 'melon') return isFullSpin ? 'Melon 360' : 'Melon air';
  return isFullSpin ? 'Air 360' : 'Aerial';
}

export class ManeuverDetector {
  current: string | null = null;

  private turnArc = 0;
  private turnTime = 0;
  private peakRate = 0;
  private lowestRel = 1;
  private highestRel = 0;
  private speedSum = 0;
  private turnSamples = 0;
  private rideDirection = 1;
  private startHeading = 0;
  private lipTime = 0;
  private lipDistance = 0;
  private tubeTime = 0;
  private tubeGap = 0;
  private tubeDepth = 0;

  constructor(private readonly emit: (m: Maneuver) => void) {}

  step(dt: number, s: MotionSample): void {
    this.current = null;
    this.trackBarrel(dt, s);
    this.trackFloater(dt, s);
    if (s.airborne) {
      this.clearTurn();
      const degrees = roundedDegrees(s.spin);
      this.current = degrees > 60 ? `${airName(0, s.grab)} ${degrees}°` : airName(0, s.grab);
      return;
    }
    this.trackTurn(dt, s);
  }

  landing({ air, spin, grab, clean }: Landing): void {
    if (!clean || air < 0.38) return;
    const degrees = roundedDegrees(spin);
    const rotation = degrees > 60 ? `, ${degrees}° rotation` : '';
    const quality = 0.1 + air * 0.3 + spin * 0.06;
    this.send(airName(spin, grab), quality, `${air.toFixed(1)} s of air${rotation}`, 0.5 + air * 0.35 + spin * 0.05);
  }

  end(completed: boolean, balance: number): void {
    if (completed) this.finishBarrel(balance);
    this.reset();
    this.tubeDepth = 0;
  }

  reset(): void {
    this.lipTime = 0;
    this.tubeTime = 0;
    this.tubeGap = 0;
    this.current = null;
    this.clearTurn();
  }

  private clearTurn(): void {
    this.turnArc = 0;
    this.turnTime = 0;
    this.peakRate = 0;
    this.highestRel = 0;
    this.speedSum = 0;
    this.turnSamples = 0;
    this.lowestRel = 1;
  }

  private send(name: ManeuverName, rawQuality: number, detail: string, scale = 1): void {
    const quality = clamp01(rawQuality);
    const points = Math.round(BASE_POINTS[name] * (0.4 + 0.9 * quality) * scale);
    this.emit({ name, quality, points, detail });
  }

  private trackBarrel(dt: number, s: MotionSample): void {
    if (s.inBarrel) {
      this.tubeTime += dt;
      this.tubeGap = 0;
      this.tubeDepth = Math.max(this.tubeDepth, s.barrelDepth);
      if (this.tubeTime > 0.25) this.current = `Barrel ${this.tubeTime.toFixed(1)} s`;
    } else if (this.tubeTime > 0) {
      this.tubeGap += dt;
      if (this.tubeGap > 0.45) this.finishBarrel(s.balance);
    }
  }

  private finishBarrel(balance: number): void {
    if (this.tubeTime > 0.45) {
      const quality = 0.25 + this.tubeTime * 0.22 + this.tubeDepth * 0.08 + balance * 0.1;
      const scale = Math.min(4, 0.5 + this.tubeTime * 0.55);
      this.send('Barrel', quality, `${this.tubeTime.toFixed(1)} s in the tube`, scale);
    }
    this.tubeTime = 0;
    this.tubeGap = 0;
    this.tubeDepth = 0;
  }

  private trackFloater(dt: number, s: MotionSample): void {
    if (s.onLip && !s.inBarrel && !s.airborne && s.tel.speed > 4) {
      this.lipTime += dt;
      this.lipDistance += s.tel.speed * dt;
      if (this.lipTime > 0.35) this.current = 'Floater';
      return;
    }
    if (this.lipTime > 0.55) {
      const quality = 0.25 + this.lipTime * 0.35 + s.balance * 0.2;
      const scale = Math.min(2, 0.7 + this.lipTime * 0.4);
      this.send('Floater', quality, `${this.lipDistance.toFixed(0)} m along the lip`, scale);
    }
    this.lipTime = 0;
    this.lipDistance = 0;
  }

  private trackTurn(dt: number, s: MotionSample): void {
    const rate = s.tel.yawRate;
    const isTurning = Math.abs(rate) > 0.75;
    const isSameTurn = this.turnSamples === 0 || Math.sign(rate) === Math.sign(this.turnArc);
    if (isTurning && isSameTurn) {
      this.extendTurn(dt, s);
      if (Math.abs(this.turnArc) > 0.45 && !this.current) this.current = this.turnLabel();
    } else if (this.turnSamples > 0 && (isTurning || Math.abs(rate) < 0.45)) {
      this.finishTurn(s);
      this.clearTurn();
    }
  }

  private extendTurn(dt: number, s: MotionSample): void {
    const { yawRate, rel, speed } = s.tel;
    if (this.turnSamples === 0) {
      this.rideDirection = Math.sign(s.vx) || Math.sign(Math.sin(s.heading)) || 1;
      this.startHeading = s.heading;
    }
    this.turnArc += yawRate * dt;
    this.turnTime += dt;
    this.peakRate = Math.max(this.peakRate, Math.abs(yawRate));
    this.lowestRel = Math.min(this.lowestRel, rel);
    this.highestRel = Math.max(this.highestRel, rel);
    this.speedSum += speed;
    this.turnSamples++;
  }

  private isTurningDown(): boolean {
    return Math.sign(this.turnArc) !== this.rideDirection;
  }

  private turnLabel(): ManeuverName {
    if (!this.isTurningDown()) return this.lowestRel < 0.35 ? 'Bottom turn' : 'Carve';
    if (Math.abs(this.turnArc) > 1.5) return 'Cutback';
    if (this.highestRel <= 0.6) return 'Carve';
    return this.peakRate > 2.5 ? 'Snap' : 'Top turn';
  }

  private finishTurn(s: MotionSample): void {
    const arc = Math.abs(this.turnArc);
    const speed = this.speedSum / this.turnSamples;
    if (speed < 4.2 || arc < 0.55 || this.turnTime < 0.15) return;
    const speedQuality = clamp01((speed - 5) / 10);
    const arcQuality = clamp01((arc - 0.5) / 1.6);
    const quality = speedQuality * 0.45 + arcQuality * 0.35 + s.balance * 0.2;
    const detail = `${Math.round(toDegrees(arc))}° at ${(speed * 3.6).toFixed(0)} km/h`;
    if (this.isTurningDown()) this.sendDownTurn(arc, quality, detail, s.heading);
    else if (this.lowestRel < 0.34 && arc > 0.6) this.send('Bottom turn', quality, detail);
    else if (arc > 0.9) this.send('Carve', quality, detail);
  }

  private sendDownTurn(arc: number, quality: number, detail: string, heading: number): void {
    const startAcross = Math.sin(this.startHeading);
    const hasReversed = Math.sin(heading) * startAcross < 0 && Math.abs(startAcross) > 0.45;
    if (arc > 1.55 && hasReversed) this.send('Cutback', quality, detail);
    else if (this.highestRel > 0.58 && this.peakRate > 2.5 && arc > 0.85) this.send('Snap', quality + 0.1, detail);
    else if (this.highestRel > 0.62) this.send('Top turn', quality, detail);
    else if (arc > 0.9) this.send('Carve', quality, detail);
  }
}
