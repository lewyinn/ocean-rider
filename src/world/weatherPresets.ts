export type WeatherId = 'perfect' | 'rain' | 'storm';
export type SkyId = 'sunny' | 'overcast' | 'storm';
export type Rgb = [number, number, number];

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
}

export const WEATHER: Record<WeatherId, WeatherPreset> = {
  perfect: {
    label: 'Perfect surf',
    blurb: 'Sunny, light offshore wind and big clean walls',
    difficulty: 1,
    sky: 'sunny',
    waveHeight: 4.5,
    chop: 0.6,
    peel: 0.86,
    period: 16,
    wind: 4,
    rain: 0,
    sun: [4.6, 4.3, 3.75],
    skyGain: 1,
    skyTint: [1, 1, 1],
    environmentIntensity: 1,
    exposure: 0.92,
    fog: 0.00016,
    scatter: [0.005, 0.046, 0.064],
    absorb: [0.4, 0.07, 0.05],
    ripple: 0.8,
    whitecaps: 0.08,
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
    skyGain: 0.8,
    skyTint: [0.96, 1, 1.03],
    environmentIntensity: 0.85,
    exposure: 0.95,
    fog: 0.0006,
    scatter: [0.01, 0.05, 0.058],
    absorb: [0.44, 0.1, 0.09],
    ripple: 0.95,
    whitecaps: 0.35,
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
  },
};

const lerp = (from: number, to: number, amount: number) => from + (to - from) * amount;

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
  };
}
