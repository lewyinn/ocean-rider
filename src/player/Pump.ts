const SHORTEST_PRESS = 0.12;
const FULL_PRESS = 0.32;
const LONGEST_PRESS = 1.1;
const SHORTEST_INTERVAL = 0.45;
const PUSH_SECONDS = 0.32;

export class Pump {
  private pressedTime = 0;
  private sinceLastPump = SHORTEST_INTERVAL;
  private pushTimeLeft = 0;
  private strength = 0;

  reset(): void {
    this.pressedTime = 0;
    this.sinceLastPump = SHORTEST_INTERVAL;
    this.pushTimeLeft = 0;
    this.strength = 0;
  }

  step(dt: number, isPressed: boolean, canPump: boolean): boolean {
    this.sinceLastPump += dt;
    this.pushTimeLeft = Math.max(0, this.pushTimeLeft - dt);
    if (isPressed) {
      this.pressedTime += dt;
      return false;
    }
    const hasStarted = canPump && this.isRhythmic();
    if (hasStarted) {
      this.strength = Math.min(1, this.pressedTime / FULL_PRESS);
      this.pushTimeLeft = PUSH_SECONDS;
      this.sinceLastPump = 0;
    }
    this.pressedTime = 0;
    return hasStarted;
  }

  get push(): number {
    return this.pushTimeLeft > 0 ? this.strength : 0;
  }

  private isRhythmic(): boolean {
    const isPumpPress = this.pressedTime >= SHORTEST_PRESS && this.pressedTime <= LONGEST_PRESS;
    return isPumpPress && this.sinceLastPump >= SHORTEST_INTERVAL;
  }
}
