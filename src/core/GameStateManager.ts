type AppState = 'loading' | 'menu' | 'playing' | 'paused' | 'results';
type StateListener = (to: AppState, from: AppState) => void;

const ALLOWED_TRANSITIONS: Record<AppState, AppState[]> = {
  loading: ['menu'],
  menu: ['playing'],
  playing: ['paused', 'results', 'menu'],
  paused: ['playing', 'menu'],
  results: ['playing', 'menu'],
};

export class GameStateManager {
  current: AppState = 'loading';
  private listeners: StateListener[] = [];

  on(listener: StateListener): void {
    this.listeners.push(listener);
  }

  to(next: AppState): boolean {
    const from = this.current;
    if (!ALLOWED_TRANSITIONS[from].includes(next)) return false;
    this.current = next;
    for (const listener of this.listeners) {
      listener(next, from);
    }
    return true;
  }

  is(...states: AppState[]): boolean {
    return states.includes(this.current);
  }
}
