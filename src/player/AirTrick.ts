export type Grab = 'indy' | 'melon';

export interface Landing {
  air: number;
  spin: number;
  grab: Grab | null;
  clean: boolean;
}

const SPIN_RATE = 9;
const SETTLE_GAIN = 7;
const SETTLE_RATE = 6;
const REENTRY_RATE = 2;
const LARGEST_SETTLE_ANGLE = 2.2;
const SMALLEST_SPIN = 1.2;
const SIDEWAYS_ANGLE = 1.4;
const SHORTEST_GRAB = 0.18;

export class AirTrick {
  grab: Grab | null = null;
  private turned = 0;
  private lastGrab: Grab | null = null;
  private grabTime = 0;

  get spin(): number {
    return Math.abs(this.turned);
  }

  get completedGrab(): Grab | null {
    return this.grabTime >= SHORTEST_GRAB ? this.lastGrab : null;
  }

  reset(): void {
    this.grab = null;
    this.turned = 0;
    this.lastGrab = null;
    this.grabTime = 0;
  }

  step(dt: number, yawRate: number, grab: Grab | null): void {
    this.turned += yawRate * dt;
    this.grab = grab;
    if (!grab) return;
    if (grab !== this.lastGrab) this.grabTime = 0;
    this.lastGrab = grab;
    this.grabTime += dt;
  }

  spinRate(steer: number, offTravel: number): number {
    if (steer !== 0) return -steer * SPIN_RATE;
    if (Math.abs(offTravel) > LARGEST_SETTLE_ANGLE) return 0;
    const settleRate = this.spin < SMALLEST_SPIN ? REENTRY_RATE : SETTLE_RATE;
    return Math.max(-settleRate, Math.min(settleRate, -offTravel * SETTLE_GAIN));
  }

  landsSideways(offTravel: number): boolean {
    return this.spin > SMALLEST_SPIN && Math.abs(offTravel) > SIDEWAYS_ANGLE;
  }
}
