import { clamp } from './math';

const SMALLEST_SCALE = 0.65;
const WARMUP_SECONDS = 4;
const LONGEST_FRAME = 0.5;
const SLOW = { fps: 52, seconds: 1, step: -0.1 };
const FAST = { fps: 58.5, seconds: 12, step: 0.05 };

export class FrameRate {
  fps = 60;
  resolutionScale = 1;
  private slowSeconds = 0;
  private fastSeconds = 0;
  private warmup = 0;

  reset(): void {
    this.resolutionScale = 1;
  }

  measure(elapsed: number, isAdaptive: boolean): boolean {
    if (elapsed <= 0 || elapsed > LONGEST_FRAME) return false;
    this.fps += (1 / elapsed - this.fps) * 0.06;
    this.warmup += elapsed;
    if (!isAdaptive || this.warmup < WARMUP_SECONDS) return false;
    this.slowSeconds = this.fps < SLOW.fps ? this.slowSeconds + elapsed : 0;
    this.fastSeconds = this.fps > FAST.fps ? this.fastSeconds + elapsed : 0;
    if (this.slowSeconds > SLOW.seconds) return this.changeScale(SLOW.step);
    return this.fastSeconds > FAST.seconds && this.changeScale(FAST.step);
  }

  private changeScale(step: number): boolean {
    const scale = clamp(this.resolutionScale + step, SMALLEST_SCALE, 1);
    if (scale === this.resolutionScale) return false;
    this.resolutionScale = scale;
    this.slowSeconds = 0;
    this.fastSeconds = 0;
    return true;
  }
}
