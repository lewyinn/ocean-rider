export type BoardId = 'allround' | 'shortboard' | 'longboard';
export type ShortsId = 'navy' | 'coral' | 'palm' | 'sand';
export type ShirtId = 'cream' | 'ocean' | 'sunset';
export type ShirtChoice = ShirtId | 'none';

export interface RideFeel {
  turning: number;
  paddling: number;
  catching: number;
  speed: number;
  steadiness: number;
}

export interface BoardShape {
  halfLength: number;
  halfWidth: number;
  noseCurve: number;
  noseFullness: number;
}

export interface BoardPaint {
  base: string;
  band: string;
  accent: string;
}

export interface BoardDesign {
  label: string;
  blurb: string;
  shape: BoardShape;
  paint: BoardPaint;
  feel: RideFeel;
}

export interface ShortsDesign {
  label: string;
  cloth: string;
  waistband: string;
  stripe: string;
  accent: string;
}

export interface ShirtDesign {
  label: string;
  cloth: string;
  sun: string;
  sea: string;
  ink: string;
}

export const BOARDS: Record<BoardId, BoardDesign> = {
  allround: {
    label: 'All-round',
    blurb: 'A bit of everything. A good first board.',
    shape: { halfLength: 0.93, halfWidth: 0.252, noseCurve: 2.25, noseFullness: 0.62 },
    paint: { base: '#efece2', band: '#123d4a', accent: '#b5532f' },
    feel: { turning: 1, paddling: 1, catching: 1, speed: 1, steadiness: 1 },
  },
  shortboard: {
    label: 'Shortboard',
    blurb: 'Fast and tight in the turns. Harder to catch waves on, and easier to fall off.',
    shape: { halfLength: 0.86, halfWidth: 0.236, noseCurve: 2, noseFullness: 0.72 },
    paint: { base: '#f3f1ea', band: '#c2452d', accent: '#22282c' },
    feel: { turning: 1.22, paddling: 0.93, catching: 0.8, speed: 1.05, steadiness: 0.82 },
  },
  longboard: {
    label: 'Longboard',
    blurb: 'Catches waves early and stays steady. Slow, wide turns.',
    shape: { halfLength: 1.22, halfWidth: 0.282, noseCurve: 3.2, noseFullness: 0.5 },
    paint: { base: '#f0d9a4', band: '#2f6a5a', accent: '#d98a2b' },
    feel: { turning: 0.74, paddling: 1.14, catching: 1.45, speed: 0.94, steadiness: 1.5 },
  },
};

export const SHORTS: Record<ShortsId, ShortsDesign> = {
  navy: { label: 'Navy', cloth: '#182c3a', waistband: '#12202b', stripe: '#c4baa4', accent: '#a14a30' },
  coral: { label: 'Coral', cloth: '#b4452f', waistband: '#8d3424', stripe: '#efe3c8', accent: '#1f4650' },
  palm: { label: 'Palm green', cloth: '#2c5a45', waistband: '#214534', stripe: '#e6d7a8', accent: '#d59a35' },
  sand: { label: 'Sand', cloth: '#c3ab80', waistband: '#a38d66', stripe: '#f1e8d2', accent: '#1f5f6b' },
};

export const SHIRTS: Record<ShirtId, ShirtDesign> = {
  cream: { label: 'Cream', cloth: '#c9bfa9', sun: '#e07b2a', sea: '#1f5f6b', ink: '#2a3136' },
  ocean: { label: 'Ocean blue', cloth: '#1f4252', sun: '#efa63f', sea: '#e6dcc6', ink: '#e6dcc6' },
  sunset: { label: 'Sunset', cloth: '#b34e34', sun: '#f3cf8e', sea: '#1d3a45', ink: '#f1e6cf' },
};

export const BOARD_IDS = Object.keys(BOARDS) as BoardId[];
export const SHORTS_IDS = Object.keys(SHORTS) as ShortsId[];
export const SHIRT_IDS = Object.keys(SHIRTS) as ShirtId[];
export const SHIRT_CHOICES: ShirtChoice[] = [...SHIRT_IDS, 'none'];

export function shirtDesign(choice: ShirtChoice): ShirtDesign | null {
  return choice === 'none' ? null : SHIRTS[choice];
}
