import type { Maneuver } from './ManeuverDetector';

export type GameMode = 'session' | 'free' | 'time';

export interface RideSummary {
  score: number;
  duration: number;
  topSpeed: number;
  maneuvers: string[];
  completed: boolean;
}

export interface HighScore {
  score: number;
  detail: string;
  date: string;
}

type ScoreCategory = GameMode | 'ride';
type HighScoreTable = Record<ScoreCategory, HighScore[]>;

const STORAGE_KEY = 'ocean-rider.scores.v2';
const COMBO_WINDOW = 6.5;
const MAX_ENTRIES = 5;

export class ScoreManager {
  total = 0;
  ride = 0;
  multiplier = 1;
  comboLeft = 0;
  duration = 0;
  topSpeed = 0;
  rides: RideSummary[] = [];
  bests: HighScoreTable = loadHighScores();

  private combo = 0;
  private maneuverNames: string[] = [];
  private lastManeuver = '';
  private waveFactor = 1;
  private active = false;
  private flow = 0;

  startSession(): void {
    this.total = 0;
    this.rides = [];
    this.clearRide();
  }

  startRide(waveHeight: number, difficulty: number): void {
    this.clearRide();
    this.active = true;
    this.waveFactor = (0.55 + 0.1 * waveHeight) * difficulty;
  }

  step(dt: number, speed: number, balance: number, inBarrel: boolean): void {
    if (!this.active) return;
    this.duration += dt;
    this.topSpeed = Math.max(this.topSpeed, speed);
    this.flow += dt * (4 + Math.max(0, speed - 8) * 4) * (0.45 + 0.55 * balance) * this.waveFactor;
    if (inBarrel) this.flow += dt * 160 * this.waveFactor * this.multiplier;
    const wholePoints = Math.floor(this.flow);
    this.ride += wholePoints;
    this.flow -= wholePoints;
    if (this.comboLeft > 0 && !inBarrel) this.runDownCombo(dt);
  }

  add(m: Maneuver): number {
    if (!this.active) return 0;
    const isRepeat = m.name === this.lastManeuver;
    this.combo += isRepeat ? 0.4 : 1;
    this.lastManeuver = m.name;
    this.maneuverNames.push(m.name);
    this.multiplier = Math.min(5, 1 + 0.5 * Math.max(0, Math.floor(this.combo) - 1));
    this.comboLeft = COMBO_WINDOW;
    const points = Math.round(m.points * this.multiplier * this.waveFactor * (isRepeat ? 0.6 : 1));
    this.ride += points;
    return points;
  }

  endRide(completed: boolean): RideSummary | null {
    if (!this.active) return null;
    const score = Math.round(completed ? this.ride * 1.15 : this.ride * 0.6);
    const summary: RideSummary = {
      score,
      duration: this.duration,
      topSpeed: this.topSpeed,
      maneuvers: this.maneuverNames,
      completed,
    };
    this.total += score;
    this.rides.push(summary);
    const duration = `${summary.duration.toFixed(0)} s`;
    const topSpeed = `${(summary.topSpeed * 3.6).toFixed(0)} km/h`;
    this.record('ride', score, `${duration}, ${topSpeed}, ${summary.maneuvers.length} moves`);
    this.clearRide();
    return summary;
  }

  record(mode: ScoreCategory, score: number, detail: string): number {
    if (score <= 0) return 0;
    const list = this.bests[mode];
    const entry: HighScore = { score, detail, date: new Date().toISOString().slice(0, 10) };
    list.push(entry);
    list.sort((a, b) => b.score - a.score);
    list.length = Math.min(list.length, MAX_ENTRIES);
    saveHighScores(this.bests);
    return list.indexOf(entry) + 1;
  }

  private runDownCombo(dt: number): void {
    this.comboLeft -= dt;
    if (this.comboLeft <= 0) {
      this.combo = 0;
      this.multiplier = 1;
    }
  }

  private clearRide(): void {
    this.ride = 0;
    this.multiplier = 1;
    this.combo = 0;
    this.comboLeft = 0;
    this.duration = 0;
    this.topSpeed = 0;
    this.maneuverNames = [];
    this.lastManeuver = '';
    this.active = false;
    this.flow = 0;
  }
}

function saveHighScores(table: HighScoreTable): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(table));
  } catch {
    return;
  }
}

function loadHighScores(): HighScoreTable {
  const table: HighScoreTable = { session: [], free: [], time: [], ride: [] };
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<HighScoreTable>;
    for (const category of Object.keys(table) as ScoreCategory[]) {
      const entries = stored[category];
      if (!Array.isArray(entries)) continue;
      table[category] = entries.filter((entry) => typeof entry?.score === 'number').slice(0, MAX_ENTRIES);
    }
  } catch {
    return table;
  }
  return table;
}
