import { createRandom } from '../core/random';

export const SAMPLE_RATE = 24000;

type Samples = Float32Array<ArrayBuffer>;

const seconds = (duration: number): Samples => new Float32Array(Math.round(duration * SAMPLE_RATE));

const LOWEST_C = 65.406;
const pitch = (semitonesAboveLowC: number) => LOWEST_C * Math.pow(2, semitonesAboveLowC / 12);

function mixInto(target: Samples, source: Samples, start: number, volume: number): void {
  for (let i = 0; i < source.length; i++) target[(start + i) % target.length] += source[i] * volume;
}

function normalise(samples: Samples, peak: number): Samples {
  let loudest = 0;
  for (const sample of samples) loudest = Math.max(loudest, Math.abs(sample));
  const gain = peak / Math.max(loudest, 1e-6);
  return samples.map((sample) => sample * gain);
}

function softNoise(length: number, smoothing: number, random: () => number): Samples {
  const white = new Float32Array(length).map(() => random() * 2 - 1);
  const soft = new Float32Array(length);
  let level = 0;
  for (let i = 0; i < length * 2; i++) {
    level += (white[i % length] - level) * smoothing;
    soft[i % length] = level;
  }
  return soft;
}

export function sandStep(seed: number): Samples {
  const random = createRandom(seed);
  const samples = seconds(0.26);
  const body = softNoise(samples.length, 0.22, random);
  const roll = 0.075 + random() * 0.03;
  let grain = 0;
  for (let i = 0; i < samples.length; i++) {
    const time = i / SAMPLE_RATE;
    const heel = Math.min(1, time / 0.006) * Math.exp(-time / 0.03);
    const toes = 0.6 * Math.exp(-(((time - roll) / 0.032) ** 2));
    grain = random() < 0.05 ? random() * 2 - 1 : grain * 0.7;
    samples[i] = (heel + toes) * (body[i] * 1.6 + grain * 0.32);
  }
  return normalise(samples, 0.9);
}

export function rainfall(): Samples {
  const random = createRandom(31);
  const samples = softNoise(SAMPLE_RATE * 5, 0.55, random);
  const drops = 1500;
  for (let drop = 0; drop < drops; drop++) {
    const start = Math.floor(random() * samples.length);
    const loudness = 0.5 + random() * 1.5;
    const length = 40 + Math.floor(random() * 90);
    for (let i = 0; i < length; i++) {
      samples[(start + i) % samples.length] += (random() - 0.5) * loudness * Math.exp((-5 * i) / length);
    }
  }
  return normalise(samples, 0.8);
}

export function campfire(): Samples {
  const random = createRandom(12);
  const samples = softNoise(SAMPLE_RATE * 7, 0.02, random).map((sample) => sample * 0.9);
  const crackles = 150;
  for (let crackle = 0; crackle < crackles; crackle++) {
    const start = Math.floor(random() * samples.length);
    const loudness = 0.12 + 0.9 * random() ** 4;
    const length = Math.floor(SAMPLE_RATE * (0.002 + 0.012 * random()));
    let level = 0;
    for (let i = 0; i < length; i++) {
      level += ((random() * 2 - 1) * loudness - level) * 0.7;
      samples[(start + i) % samples.length] += level * Math.exp((-4 * i) / length);
    }
  }
  return normalise(samples, 0.9);
}

function pluckedString(semitones: number): Samples {
  const random = createRandom(semitones + 400);
  const samples = seconds(1.9);
  const period = Math.round(SAMPLE_RATE / pitch(semitones));
  const string = softNoise(period, 0.45, random);
  for (let i = 0; i < samples.length; i++) {
    const at = i % period;
    const next = (at + 1) % period;
    samples[i] = string[at];
    string[at] = 0.4975 * (string[at] + string[next]);
  }
  const fade = SAMPLE_RATE * 0.2;
  return normalise(samples, 1).map((sample, i) => sample * Math.min(1, (samples.length - i) / fade));
}

const BAMBOO_PARTIALS = [
  { ratio: 1, volume: 1, decay: 0.3 },
  { ratio: 2.76, volume: 0.28, decay: 0.08 },
  { ratio: 5.4, volume: 0.1, decay: 0.03 },
] as const;

function bambooBar(semitones: number): Samples {
  const samples = seconds(1.3);
  for (const { ratio, volume, decay } of BAMBOO_PARTIALS) {
    const step = (2 * Math.PI * pitch(semitones) * ratio) / SAMPLE_RATE;
    for (let i = 0; i < samples.length; i++) {
      const time = i / SAMPLE_RATE;
      samples[i] += Math.sin(step * i) * volume * Math.exp(-time / decay) * Math.min(1, time / 0.002);
    }
  }
  return samples;
}

const EIGHTH_SECONDS = 0.31;
const EIGHTHS_PER_BAR = 8;
const PENTATONIC = [24, 26, 28, 31, 33, 36, 38, 40, 43] as const;
const REST = -1;

const CHORDS = {
  C: [12, 19, 24, 28],
  Am: [9, 16, 21, 24],
  F: [5, 12, 17, 21],
  G: [7, 14, 19, 23],
} as const;

const PICKING = [0, 2, 3, 2, 1, 2, 3, 2] as const;

type Bar = readonly [chord: keyof typeof CHORDS, melody: readonly number[]];

const VERSE: readonly Bar[] = [
  ['C', [2, REST, 3, 4, REST, 3, 2, REST]],
  ['Am', [1, REST, 2, 3, REST, 2, 0, REST]],
  ['F', [2, REST, 3, 4, REST, 5, 4, REST]],
];
const OPEN_ENDING: Bar = ['G', [3, REST, 2, 1, REST, REST, REST, REST]];
const CLOSED_ENDING: Bar = ['G', [3, REST, 2, 1, REST, 0, REST, REST]];
const BRIDGE: readonly Bar[] = [
  ['F', [5, REST, 4, 5, REST, 6, 5, REST]],
  ['C', [4, REST, 3, 4, REST, 5, 3, REST]],
  ['Am', [5, REST, 6, 7, REST, 6, 5, REST]],
  ['G', [4, REST, 3, 1, REST, 2, REST, REST]],
];
const SONG: readonly Bar[] = [...VERSE, OPEN_ENDING, ...VERSE, CLOSED_ENDING, ...BRIDGE, ...VERSE, CLOSED_ENDING];

function remembered(createNote: (semitones: number) => Samples): (semitones: number) => Samples {
  const notes = new Map<number, Samples>();
  return (semitones) => {
    const note = notes.get(semitones) ?? createNote(semitones);
    notes.set(semitones, note);
    return note;
  };
}

export function warungMusic(): Samples {
  const random = createRandom(8);
  const string = remembered(pluckedString);
  const bamboo = remembered(bambooBar);
  const song = seconds(SONG.length * EIGHTHS_PER_BAR * EIGHTH_SECONDS);
  SONG.forEach(([chord, melody], bar) => {
    for (let eighth = 0; eighth < EIGHTHS_PER_BAR; eighth++) {
      const swing = eighth % 2 ? 0.035 : 0;
      const time = (bar * EIGHTHS_PER_BAR + eighth) * EIGHTH_SECONDS + swing + random() * 0.012;
      const start = Math.floor(time * SAMPLE_RATE);
      const accent = eighth === 0 ? 1 : 0.7 + random() * 0.15;
      mixInto(song, string(CHORDS[chord][PICKING[eighth]]), start, 0.42 * accent);
      if (melody[eighth] !== REST) mixInto(song, bamboo(PENTATONIC[melody[eighth]]), start, 0.5 * accent);
      if (eighth % 4 === 3) mixInto(song, bamboo(CHORDS[chord][3]), start, 0.16);
    }
  });
  return normalise(song, 0.85);
}
