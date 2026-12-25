type AppState = 'loading' | 'menu' | 'playing' | 'paused';
type StateListener = (to: AppState, from: AppState) => void;

const ALLOWED_TRANSITIONS: Record<AppState, AppState[]> = {
  loading: ['menu'],
  menu: ['playing'],
  playing: ['paused'],
  paused: ['playing', 'menu'],
};

export class GameStateManager {
  current: AppState = 'loading';
  private listeners: StateListener[] = [];

  on(listener: StateListener): void {
    this.listeners.push(listener);
  }

  to(next: AppState): void {
    const from = this.current;
    if (!ALLOWED_TRANSITIONS[from].includes(next)) return;
    this.current = next;
    for (const listener of this.listeners) {
      listener(next, from);
    }
  }

  is(...states: AppState[]): boolean {
    return states.includes(this.current);
  }
}
