import { SHIRT_IDS, SHORTS_IDS } from '../core/gear';
import type { Look } from './Role';

const SKINS: readonly Look['skin'][] = [
  [0.84, 0.93, 0.98],
  [0.62, 0.64, 0.66],
  [1, 1.02, 1],
  [0.72, 0.77, 0.8],
  [0.42, 0.42, 0.44],
];

const HAIR: readonly Look['hair'][] = [
  [0.62, 0.62, 0.62],
  [0.4, 0.4, 0.42],
  [2.6, 1.9, 1.05],
  [1.5, 1.05, 0.72],
  [1.9, 1.95, 2.05],
];

const BARE_SHARE = 0.4;
const SCALE = { smallest: 0.95, spread: 0.08 };

function pick<T>(options: readonly T[], random: () => number): T {
  return options[Math.floor(random() * options.length)];
}

export function randomLook(random: () => number): Look {
  return {
    skin: pick(SKINS, random),
    hair: pick(HAIR, random),
    shorts: pick(SHORTS_IDS, random),
    shirt: random() < BARE_SHARE ? 'none' : pick(SHIRT_IDS, random),
    scale: SCALE.smallest + SCALE.spread * random(),
  };
}
