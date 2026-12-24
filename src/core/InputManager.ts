const KEYS_THAT_SCROLL_OR_TRIGGER_BROWSER = [
  'Space',
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ShiftLeft',
  'ShiftRight',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
];

const LARGEST_LOOK_STEP = 160;

function clampLook(pixels: number): number {
  return Math.max(-LARGEST_LOOK_STEP, Math.min(LARGEST_LOOK_STEP, pixels));
}

export class InputManager {
  wheel = 0;
  onEscape: () => void = () => {};
  onFocusLost: () => void = () => {};
  private enabled = false;
  private lookX = 0;
  private lookY = 0;
  private readonly heldKeys = new Set<string>();
  private readonly pressedKeys = new Set<string>();
  private readonly listeners = new AbortController();

  constructor(private readonly element: HTMLElement) {
    this.bindKeyboard();
    this.bindMouse();
  }

  held(...codes: string[]): boolean {
    return codes.some((code) => this.heldKeys.has(code));
  }

  axis(negative: string[], positive: string[]): number {
    return (this.held(...positive) ? 1 : 0) - (this.held(...negative) ? 1 : 0);
  }

  take(code: string): boolean {
    return this.pressedKeys.delete(code);
  }

  consumeLook(): [number, number] {
    const look: [number, number] = [this.lookX, this.lookY];
    this.clearLook();
    return look;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.heldKeys.clear();
    this.pressedKeys.clear();
    this.clearLook();
    if (!enabled && this.isPointerLocked()) document.exitPointerLock();
  }

  capturePointer(): void {
    if (this.isPointerLocked()) return;
    try {
      const request = this.element.requestPointerLock() as unknown as Promise<void> | undefined;
      request?.catch?.(() => {});
    } catch {
      return;
    }
  }

  dispose(): void {
    this.listeners.abort();
  }

  private bindKeyboard(): void {
    const options = { signal: this.listeners.signal };
    window.addEventListener('keydown', (event) => this.handleKeyDown(event), options);
    window.addEventListener('keyup', (event) => this.heldKeys.delete(event.code), options);
    window.addEventListener('blur', () => this.handleBlur(), options);
  }

  private bindMouse(): void {
    const options = { signal: this.listeners.signal };
    this.element.addEventListener('mousedown', () => this.handleMouseDown(), options);
    window.addEventListener('mousemove', (event) => this.handleMouseMove(event), options);
    window.addEventListener('wheel', (event) => this.handleWheel(event), { ...options, passive: true });
    document.addEventListener('pointerlockchange', () => this.handlePointerLockChange(), options);
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (event.code === 'Escape') {
      if (!event.repeat) this.onEscape();
      return;
    }
    if (!this.enabled) return;
    if (KEYS_THAT_SCROLL_OR_TRIGGER_BROWSER.includes(event.code)) event.preventDefault();
    if (!event.repeat) this.pressedKeys.add(event.code);
    this.heldKeys.add(event.code);
  }

  private handleBlur(): void {
    this.heldKeys.clear();
    if (this.enabled) this.onFocusLost();
  }

  private handleMouseDown(): void {
    if (this.enabled) this.capturePointer();
  }

  private handleMouseMove(event: MouseEvent): void {
    if (!this.enabled) return;
    this.lookX += clampLook(event.movementX);
    this.lookY += clampLook(event.movementY);
  }

  private handleWheel(event: WheelEvent): void {
    if (this.enabled) this.wheel += event.deltaY;
  }

  private handlePointerLockChange(): void {
    if (!this.isPointerLocked() && this.enabled) this.onFocusLost();
  }

  private isPointerLocked(): boolean {
    return document.pointerLockElement === this.element;
  }

  private clearLook(): void {
    this.lookX = 0;
    this.lookY = 0;
  }
}
