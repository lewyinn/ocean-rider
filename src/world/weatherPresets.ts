import { lerp } from '../core/math';

export type WeatherId = 'perfect' | 'rain' | 'storm';
export type SkyId = 'sunset' | 'overcast' | 'storm';
type Rgb = [number, number, number];

export interface WeatherPreset {
  label: string;
  blurb: string;
  difficulty: number;
  sky: SkyId;
  waveHeight: number;
  chop: number;
  peel: number;
  period: number;
  wind: number;
  rain: number;
  sun: Rgb;
  skyGain: number;
  skyTint: Rgb;
  environmentIntensity: number;
  exposure: number;
  fog: number;
  scatter: Rgb;
  absorb: Rgb;
  ripple: number;
  whitecaps: number;
  glow: Rgb;
  waveGlow: number;
  sunShafts: number;
  contrast: number;
  highlights: Rgb;
  shadows: Rgb;
}

export const WEATHER: Record<WeatherId, WeatherPreset> = {
  perfect: {
    label: 'Perfect surf',
    blurb: 'Golden evening light, soft offshore wind and big clean walls',
    difficulty: 1,
    sky: 'sunset',
    waveHeight: 4.5,
    chop: 0.6,
    peel: 0.86,
    period: 16,
    wind: 4,
    rain: 0,
    sun: [10, 5.8, 2.7],
    skyGain: 0.23,
    skyTint: [1, 0.99, 1.04],
    environmentIntensity: 0.32,
    exposure: 0.95,
    fog: 0.00034,
    scatter: [0.006, 0.05, 0.062],
    absorb: [0.4, 0.07, 0.05],
    ripple: 0.8,
    whitecaps: 0.08,
    glow: [1.32, 0.84, 0.52],
    waveGlow: 1,
    sunShafts: 0.24,
    contrast: 0.6,
    highlights: [1.04, 1, 0.92],
    shadows: [0.88, 0.97, 1.12],
  },
  rain: {
    label: 'Rain',
    blurb: 'Steady rain, grey light and some bump on the face',
    difficulty: 1.15,
    sky: 'overcast',
    waveHeight: 5,
    chop: 1.2,
    peel: 0.94,
    period: 16,
    wind: 8,
    rain: 0.55,
    sun: [0.55, 0.56, 0.58],
    skyGain: 0.46,
    skyTint: [0.94, 1, 1.04],
    environmentIntensity: 0.7,
    exposure: 0.95,
    fog: 0.0006,
    scatter: [0.01, 0.05, 0.058],
    absorb: [0.44, 0.1, 0.09],
    ripple: 0.95,
    whitecaps: 0.35,
    glow: [1.04, 1, 0.94],
    waveGlow: 0.35,
    sunShafts: 0.12,
    contrast: 0.3,
    highlights: [1.01, 1, 0.98],
    shadows: [0.9, 1, 1.08],
  },
  storm: {
    label: 'Rain and storm',
    blurb: 'Heavy rain, strong wind and giant waves. Expect to swim',
    difficulty: 1.6,
    sky: 'storm',
    waveHeight: 6.5,
    chop: 2.2,
    peel: 1.06,
    period: 17,
    wind: 16,
    rain: 1,
    sun: [0.4, 0.42, 0.46],
    skyGain: 0.42,
    skyTint: [0.88, 0.97, 1.1],
    environmentIntensity: 0.5,
    exposure: 0.95,
    fog: 0.00095,
    scatter: [0.012, 0.046, 0.05],
    absorb: [0.5, 0.14, 0.13],
    ripple: 1.35,
    whitecaps: 0.8,
    glow: [1.06, 1, 0.9],
    waveGlow: 0.3,
    sunShafts: 0,
    contrast: 0.42,
    highlights: [1, 1.01, 0.99],
    shadows: [0.86, 1, 1.1],
  },
};

const lerpRgb = (from: Rgb, to: Rgb, amount: number): Rgb => [
  lerp(from[0], to[0], amount),
  lerp(from[1], to[1], amount),
  lerp(from[2], to[2], amount),
];

export function mixPresets(from: WeatherPreset, to: WeatherPreset, amount: number): WeatherPreset {
  return {
    ...to,
    chop: lerp(from.chop, to.chop, amount),
    wind: lerp(from.wind, to.wind, amount),
    rain: lerp(from.rain, to.rain, amount),
    sun: lerpRgb(from.sun, to.sun, amount),
    skyGain: lerp(from.skyGain, to.skyGain, amount),
    skyTint: lerpRgb(from.skyTint, to.skyTint, amount),
    environmentIntensity: lerp(from.environmentIntensity, to.environmentIntensity, amount),
    exposure: lerp(from.exposure, to.exposure, amount),
    fog: lerp(from.fog, to.fog, amount),
    scatter: lerpRgb(from.scatter, to.scatter, amount),
    absorb: lerpRgb(from.absorb, to.absorb, amount),
    ripple: lerp(from.ripple, to.ripple, amount),
    whitecaps: lerp(from.whitecaps, to.whitecaps, amount),
    glow: lerpRgb(from.glow, to.glow, amount),
    waveGlow: lerp(from.waveGlow, to.waveGlow, amount),
    sunShafts: lerp(from.sunShafts, to.sunShafts, amount),
    contrast: lerp(from.contrast, to.contrast, amount),
    highlights: lerpRgb(from.highlights, to.highlights, amount),
    shadows: lerpRgb(from.shadows, to.shadows, amount),
  };
}
