export class Spring {
  value = 0;
  private velocity = 0;

  constructor(
    private readonly stiffness: number,
    private readonly damping: number,
  ) {}

  step(dt: number, target: number): number {
    const pull = (target - this.value) * this.stiffness - this.velocity * this.damping;
    this.velocity += pull * dt;
    this.value += this.velocity * dt;
    return this.value;
  }

  kick(speed: number): void {
    this.velocity += speed;
  }

  reset(): void {
    this.value = 0;
    this.velocity = 0;
  }
}
