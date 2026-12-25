import { clamp01, lerp, smooth } from '../core/math';

export const COAST_REACH = 2400;

const HEADLAND = { start: 2560, end: 3000, reach: 300, height: 85 };
const BEACH_WIDTH = 60;
const BEACH_SLOPE = 0.056;
const DUNE = { from: 48, height: 0.5 };
const TOWN_INLAND_END = 145;
const VOLCANO = { x: -1050, z: 2350, radius: 1350, height: 430 };

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

function hash(x: number, y: number): number {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function noise(x: number, y: number): number {
  const cellX = Math.floor(x);
  const cellY = Math.floor(y);
  const u = fade(x - cellX);
  const v = fade(y - cellY);
  const near = lerp(hash(cellX, cellY), hash(cellX + 1, cellY), u);
  const far = lerp(hash(cellX, cellY + 1), hash(cellX + 1, cellY + 1), u);
  return lerp(near, far, v);
}

function layeredNoise(x: number, y: number, octaves: number): number {
  let amplitude = 0.5;
  let sum = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amplitude * noise(x, y);
    const rotatedX = x * 1.62 - y * 1.18 + 17.3;
    y = x * 1.18 + y * 1.62;
    x = rotatedX;
    amplitude *= 0.5;
  }
  return sum;
}

function headland(x: number): number {
  return smooth(HEADLAND.start, HEADLAND.end, Math.abs(x));
}

export function shoreline(x: number): number {
  return 5 * Math.sin(x * 0.006 + 1) - HEADLAND.reach * headland(x);
}

function seabedHeight(x: number, z: number, offshore: number): number {
  const shelf = -2.5 * Math.pow(Math.min(offshore, 130) / 130, 0.72);
  const slope = -7.5 * smooth(120, 330, offshore) - 26 * smooth(340, 1000, offshore);
  const bumps = (layeredNoise(x * 0.03, z * 0.03, 3) - 0.45) * 0.7 * smooth(6, 60, offshore);
  return shelf + slope + bumps;
}

function volcanoHeight(x: number, z: number): number {
  const distance = Math.hypot(x - VOLCANO.x, z - VOLCANO.z) / VOLCANO.radius;
  return VOLCANO.height * Math.pow(clamp01(1 - distance), 1.7);
}

function ridgeHeight(x: number, z: number, inland: number): number {
  const waviness = layeredNoise(x * 0.0015 + 5.3, z * 0.0015 + 2.9, 4) / 0.94;
  const crest = 1 - Math.abs(2 * waviness - 1);
  return smooth(420, 1500, inland) * 230 * crest * crest;
}

function landHeight(x: number, z: number, inland: number): number {
  const beach = BEACH_SLOPE * Math.min(inland, BEACH_WIDTH);
  const dune = smooth(DUNE.from, BEACH_WIDTH, inland) * DUNE.height;
  const meadow = smooth(TOWN_INLAND_END, TOWN_INLAND_END + 110, inland) * 5 * layeredNoise(x * 0.008, z * 0.008, 3);
  const hills = smooth(155, 1100, inland) * (24 + 150 * layeredNoise(x * 0.0019 + 3.1, z * 0.0019 + 1.7, 4));
  const cliffs = headland(x) * smooth(4, 85, inland) * HEADLAND.height * (0.55 + 0.9 * noise(x * 0.012, z * 0.012));
  return beach + dune + meadow + hills + ridgeHeight(x, z, inland) + cliffs + volcanoHeight(x, z);
}

export function floorHeight(x: number, z: number): number {
  const inland = z - shoreline(x);
  return inland < 0 ? seabedHeight(x, z, -inland) : landHeight(x, z, inland);
}
