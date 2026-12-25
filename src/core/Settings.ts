import type { Crowd } from '../people/People';
import type { WeatherId } from '../world/WeatherSystem';
import { BOARD_IDS, SHIRT_CHOICES, SHORTS_IDS, type BoardId, type ShirtChoice, type ShortsId } from './gear';

export type QualityId = 'low' | 'medium' | 'high' | 'ultra';

interface Quality {
  label: string;
  pixelRatio: number;
  ocean: [number, number];
  shadow: number;
  ssao: boolean;
  bloom: boolean;
  speedBlur: boolean;
  particles: number;
  foliage: number;
  grassPatches: number;
  aniso: number;
  crowd: Crowd;
}

export const QUALITY: Record<QualityId, Quality> = {
  low: {
    label: 'Low',
    pixelRatio: 0.7,
    ocean: [240, 420],
    shadow: 1024,
    ssao: false,
    bloom: false,
    speedBlur: false,
    particles: 900,
    foliage: 180,
    grassPatches: 3,
    aniso: 1,
    crowd: { size: 8, distance: 40, farthest: 150 },
  },
  medium: {
    label: 'Medium',
    pixelRatio: 0.75,
    ocean: [340, 560],
    shadow: 1024,
    ssao: false,
    bloom: true,
    speedBlur: true,
    particles: 2200,
    foliage: 300,
    grassPatches: 5,
    aniso: 2,
    crowd: { size: 12, distance: 55, farthest: 210 },
  },
  high: {
    label: 'High',
    pixelRatio: 0.85,
    ocean: [460, 760],
    shadow: 2048,
    ssao: true,
    bloom: true,
    speedBlur: true,
    particles: 4500,
    foliage: 420,
    grassPatches: 7,
    aniso: 4,
    crowd: { size: 18, distance: 75, farthest: 280 },
  },
  ultra: {
    label: 'Ultra',
    pixelRatio: 2,
    ocean: [620, 1000],
    shadow: 4096,
    ssao: true,
    bloom: true,
    speedBlur: true,
    particles: 8000,
    foliage: 700,
    grassPatches: 11,
    aniso: 8,
    crowd: { size: 28, distance: 100, farthest: 380 },
  },
};

export interface Settings {
  quality: QualityId;
  adaptive: boolean;
  shadows: boolean;
  fps: boolean;
  master: number;
  ocean: number;
  effects: number;
  ambience: number;
  assist: number;
  sensitivity: number;
  shake: number;
  weather: WeatherId;
  board: BoardId;
  shorts: ShortsId;
  shirt: ShirtChoice;
}

const DEFAULTS: Settings = {
  quality: 'high',
  adaptive: true,
  shadows: true,
  fps: false,
  master: 0.8,
  ocean: 0.8,
  effects: 0.8,
  ambience: 0.6,
  assist: 0.6,
  sensitivity: 1,
  shake: 1,
  weather: 'perfect',
  board: 'allround',
  shorts: 'navy',
  shirt: 'cream',
};

const STORAGE_KEY = 'ocean-rider.settings.v1';
const WEATHER_IDS: WeatherId[] = ['perfect', 'rain', 'storm'];
const INTEGRATED_OR_MOBILE_GPU =
  /intel(?!.*arc)|radeon(\(tm\)| \(tm\))? graphics|vega \d|uhd|iris|mali|adreno|swiftshader|microsoft basic/i;

function suggestQuality(gpu: string): QualityId {
  return INTEGRATED_OR_MOBILE_GPU.test(gpu) ? 'low' : 'high';
}

function readStoredSettings(): Record<string, unknown> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

export function loadSettings(gpu = ''): Settings {
  const settings: Settings = { ...DEFAULTS, quality: suggestQuality(gpu) };
  const writable = settings as unknown as Record<string, unknown>;
  const stored = readStoredSettings();
  for (const key of Object.keys(settings)) {
    if (typeof stored[key] === typeof writable[key]) {
      writable[key] = stored[key];
    }
  }
  if (!(settings.quality in QUALITY)) settings.quality = DEFAULTS.quality;
  if (!WEATHER_IDS.includes(settings.weather)) settings.weather = DEFAULTS.weather;
  if (!BOARD_IDS.includes(settings.board)) settings.board = DEFAULTS.board;
  if (!SHORTS_IDS.includes(settings.shorts)) settings.shorts = DEFAULTS.shorts;
  if (!SHIRT_CHOICES.includes(settings.shirt)) settings.shirt = DEFAULTS.shirt;
  return settings;
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    return;
  }
}
