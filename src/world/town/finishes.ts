import { Color } from 'three';
import type { Finish } from './MasonryBuilder';
import type { SurfaceId } from './surfaces';

const finish = (surface: SurfaceId, hex: number, glow = 0): Finish => ({ surface, color: new Color(hex), glow });

export const FINISH = {
  wall: { surface: 'plaster', color: new Color(0xffffff), tint: 'wall' },
  accent: { surface: 'planks', color: new Color(0xffffff), tint: 'accent' },
  accentCloth: { surface: 'cloth', color: new Color(0xffffff), tint: 'accent' },
  whiteCloth: finish('cloth', 0xf6efe2),
  trim: finish('plaster', 0xf3ead8),
  darkWood: finish('planks', 0x6d452c),
  warmWood: finish('planks', 0xb98350),
  paleWood: finish('planks', 0xd9b98a),
  bamboo: finish('planks', 0xd8b877),
  clayTiles: finish('tiles', 0xc4775a),
  clayRidge: finish('plaster', 0x9c4a33),
  thatch: finish('thatch', 0xc9a56b),
  thatchRidge: finish('thatch', 0x8d6c42),
  stone: finish('stone', 0xa7a196),
  darkStone: finish('stone', 0x6f6c66),
  brick: finish('brick', 0xc06a48),
  floorTiles: finish('paving', 0xe4d3b8),
  leaves: finish('plaster', 0x6a9440),
  darkLeaves: finish('plaster', 0x44702f),
  shadedLeaves: finish('leaves', 0x35542a),
  pinkFlowers: finish('plaster', 0xe8488c),
  orangeFlowers: finish('plaster', 0xf79238),
  terracotta: finish('plaster', 0xc9774f),
  metal: finish('plaster', 0x4a4a4c),
  steel: finish('plaster', 0xb9bdc0),
  gold: finish('plaster', 0xe0aa44),
  glass: finish('plaster', 0x4a5a60, 0.05),
  litGlass: finish('plaster', 0x8a7a60, 0.55),
  lantern: finish('thatch', 0xffcf8c, 0.5),
  bulb: finish('cloth', 0xffe2b0, 2),
  chalkboard: finish('plaster', 0x2c332f),
  coconut: finish('plaster', 0x7fa348),
  cream: finish('plaster', 0xfff2d8),
} satisfies Record<string, Finish>;

export const colored = (hex: number): Finish => finish('plaster', hex);
