const BEACH_WIDTH = 62;
const BEACH_SLOPE = 0.056;
const VOLCANO = { x: -1050, z: 2350, radius: 1350, height: 430 };

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const lerp = (from: number, to: number, amount: number) => from + (to - from) * amount;
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

export function smooth(from: number, to: number, value: number): number {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}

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

export function shoreline(x: number): number {
  return 5 * Math.sin(x * 0.006 + 1) - 70 * smooth(420, 1500, Math.abs(x));
}

function seabedHeight(x: number, z: number, offshore: number): number {
  const shelf = -2.5 * Math.pow(Math.min(offshore, 130) / 130, 0.72);
  const slope = -7.5 * smooth(120, 330, offshore) - 26 * smooth(340, 1000, offshore);
  const bumps = (layeredNoise(x * 0.03, z * 0.03, 3) - 0.45) * 0.7 * smooth(6, 60, offshore);
  return shelf + slope + bumps;
}

function volcanoHeight(x: number, z: number): number {
  const distance = Math.hypot(x - VOLCANO.x, z - VOLCANO.z) / VOLCANO.radius;
  return VOLCANO.height * Math.pow(clamp(1 - distance, 0, 1), 1.7);
}

function landHeight(x: number, z: number, inland: number): number {
  const beach = BEACH_SLOPE * Math.min(inland, BEACH_WIDTH);
  const dune = smooth(BEACH_WIDTH * 0.75, BEACH_WIDTH * 1.3, inland) * (0.6 + 0.8 * noise(x * 0.03, z * 0.03));
  const meadow = smooth(BEACH_WIDTH, BEACH_WIDTH + 160, inland) * 4 * layeredNoise(x * 0.008, z * 0.008, 3);
  const hills = smooth(150, 1100, inland) * (24 + 150 * layeredNoise(x * 0.0019 + 3.1, z * 0.0019 + 1.7, 4));
  return beach + dune + meadow + hills + volcanoHeight(x, z);
}

export function floorHeight(x: number, z: number): number {
  const inland = z - shoreline(x);
  return inland < 0 ? seabedHeight(x, z, -inland) : landHeight(x, z, inland);
}
