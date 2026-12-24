import { clamp01 } from '../core/math';

const DRAIN_PER_SECOND = 0.2;
const RECOVERY_PER_SECOND = 0.14;
const RESTART_LEVEL = 0.25;

export class Stamina {
  level = 1;
  private isExhausted = false;

  reset(): void {
    this.level = 1;
    this.isExhausted = false;
  }

  step(dt: number, wantsSprint: boolean): boolean {
    const isSprinting = wantsSprint && !this.isExhausted;
    const change = isSprinting ? -DRAIN_PER_SECOND : RECOVERY_PER_SECOND;
    this.level = clamp01(this.level + change * dt);
    if (this.level === 0) this.isExhausted = true;
    else if (this.level > RESTART_LEVEL) this.isExhausted = false;
    return isSprinting;
  }
}
