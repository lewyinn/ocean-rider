import { SHIRT_IDS, SHIRTS, SHORTS, SHORTS_IDS, type ShirtId, type ShortsId } from '../core/gear';
import { clothColor, PATTERN_IDS, type PatternId } from './clothPatterns';

export type BodyId = 'surfer' | 'man1' | 'man2' | 'man3' | 'woman1' | 'woman2' | 'woman3';
export type PrintId = ShirtId | ShortsId | PatternId;
type GarmentName = 'Tee' | 'Tank' | 'Shorts' | 'Skirt';

type Shade = readonly [red: number, green: number, blue: number];

interface Garment {
  name: GarmentName;
  print: PrintId;
}

export interface Look {
  body: BodyId;
  hair: Shade;
  top: Garment | null;
  bottom: Garment;
  scale: number;
}

export const BODY_IDS: readonly BodyId[] = ['surfer', 'man1', 'man2', 'man3', 'woman1', 'woman2', 'woman3'];
export const PRINT_IDS: readonly PrintId[] = [...SHIRT_IDS, ...SHORTS_IDS, ...PATTERN_IDS];

const HAIR_SHADES: readonly Shade[] = [
  [1, 1, 1],
  [0.7, 0.68, 0.66],
  [1.35, 1.15, 0.95],
  [1.9, 1.5, 1.1],
];
const SKIN_COLORS: Record<BodyId, string> = {
  surfer: '#b98564',
  man1: '#a06f4e',
  man2: '#6a4530',
  man3: '#cf9d7e',
  woman1: '#c39272',
  woman2: '#d3a488',
  woman3: '#7d4a35',
};
const BARE_CHESTED_SHARE = 0.32;
const DRESS_SHARE = 0.45;
const SCALE: Record<'man' | 'woman', readonly [smallest: number, spread: number]> = {
  man: [0.95, 0.08],
  woman: [0.87, 0.06],
};

function pick<T>(options: readonly T[], random: () => number): T {
  return options[Math.floor(random() * options.length)];
}

export function isWoman(body: BodyId): boolean {
  return body.startsWith('woman');
}

function dressWoman(random: () => number): Pick<Look, 'top' | 'bottom'> {
  const print = pick(PATTERN_IDS, random);
  if (random() < DRESS_SHARE) {
    return { top: { name: 'Tank', print }, bottom: { name: 'Skirt', print } };
  }
  const bottom = random() < 0.5 ? 'Skirt' : 'Shorts';
  return {
    top: { name: random() < 0.65 ? 'Tank' : 'Tee', print },
    bottom: { name: bottom, print: pick(bottom === 'Skirt' ? PATTERN_IDS : SHORTS_IDS, random) },
  };
}

function dressMan(random: () => number): Pick<Look, 'top' | 'bottom'> {
  const isBareChested = random() < BARE_CHESTED_SHARE;
  const print = random() < 0.5 ? pick(SHIRT_IDS, random) : pick(PATTERN_IDS, random);
  return {
    top: isBareChested ? null : { name: 'Tee', print },
    bottom: { name: 'Shorts', print: pick(SHORTS_IDS, random) },
  };
}

export function randomLook(random: () => number, bodies = BODY_IDS): Look {
  const body = pick(bodies, random);
  const [smallest, spread] = SCALE[isWoman(body) ? 'woman' : 'man'];
  return {
    body,
    hair: pick(HAIR_SHADES, random),
    ...(isWoman(body) ? dressWoman(random) : dressMan(random)),
    scale: smallest + spread * random(),
  };
}

export function staffLook(random: () => number): Look {
  const look = randomLook(random);
  return {
    ...look,
    top: { name: 'Tee', print: 'white' },
    bottom: isWoman(look.body) ? { name: 'Skirt', print: 'batik' } : { name: 'Shorts', print: 'sand' },
  };
}

function printColor(print: PrintId): string {
  if (print in SHIRTS) return SHIRTS[print as ShirtId].cloth;
  if (print in SHORTS) return SHORTS[print as ShortsId].cloth;
  return clothColor(print as PatternId);
}

export function colorsOf({ body, bottom, top }: Look): { skin: string; top: string; bottom: string } {
  const skin = SKIN_COLORS[body];
  return { skin, top: top ? printColor(top.print) : skin, bottom: printColor(bottom.print) };
}
