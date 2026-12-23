import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
} from 'three';
import { createRandom } from '../core/random';

const SIZE = 512;
const ANISOTROPY = 8;
const SLOPE_CONTRAST = 0.125;
const HEIGHT_CONTRAST = 0.17;

type CellDistances = readonly [number, number];
type CellLayer = (u: number, v: number) => CellDistances;

const toByte = (value: number) => Math.max(0, Math.min(255, Math.round(value * 255)));

function createTexture(data: Uint8Array<ArrayBuffer>): DataTexture {
  const texture = new DataTexture(data, SIZE, SIZE, RGBAFormat, UnsignedByteType);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = ANISOTROPY;
  texture.needsUpdate = true;
  return texture;
}

function reverseBits(real: Float32Array, imaginary: Float32Array, offset: number, stride: number): void {
  for (let i = 1, j = 0; i < SIZE; i++) {
    let bit = SIZE >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const a = offset + i * stride;
      const b = offset + j * stride;
      [real[a], real[b]] = [real[b], real[a]];
      [imaginary[a], imaginary[b]] = [imaginary[b], imaginary[a]];
    }
  }
}

function transformLine(real: Float32Array, imaginary: Float32Array, offset: number, stride: number): void {
  reverseBits(real, imaginary, offset, stride);
  for (let length = 2; length <= SIZE; length <<= 1) {
    const angle = (2 * Math.PI) / length;
    const half = length >> 1;
    for (let k = 0; k < half; k++) {
      const cosine = Math.cos(angle * k);
      const sine = Math.sin(angle * k);
      for (let i = k; i < SIZE; i += length) {
        const a = offset + i * stride;
        const b = offset + (i + half) * stride;
        const x = real[b] * cosine - imaginary[b] * sine;
        const y = real[b] * sine + imaginary[b] * cosine;
        real[b] = real[a] - x;
        imaginary[b] = imaginary[a] - y;
        real[a] += x;
        imaginary[a] += y;
      }
    }
  }
}

function synthesiseWindSea(): Float32Array {
  const random = createRandom(7);
  const gaussian = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const real = new Float32Array(SIZE * SIZE);
  const imaginary = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const kx = x < SIZE / 2 ? x : x - SIZE;
      const ky = y < SIZE / 2 ? y : y - SIZE;
      const k = Math.hypot(kx, ky);
      if (k < 2.5 || k > SIZE * 0.42) {
        continue;
      }
      const alignment = 0.35 + 0.65 * ((kx * 0.45 + ky * 0.89) / k) ** 2;
      const amplitude = Math.exp(-9 / k) * Math.pow(k, -2.6) * alignment;
      real[y * SIZE + x] = gaussian() * amplitude;
      imaginary[y * SIZE + x] = gaussian() * amplitude;
    }
  }
  for (let y = 0; y < SIZE; y++) {
    transformLine(real, imaginary, y * SIZE, 1);
  }
  for (let x = 0; x < SIZE; x++) {
    transformLine(real, imaginary, x, SIZE);
  }
  return real;
}

export function makeDetailTexture(): DataTexture {
  const height = synthesiseWindSea();
  const heightAt = (x: number, y: number) => height[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)];
  const slopeX = new Float32Array(SIZE * SIZE);
  const slopeY = new Float32Array(SIZE * SIZE);
  let slopeSum = 0;
  let heightSum = 0;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      slopeX[i] = heightAt(x + 1, y) - heightAt(x - 1, y);
      slopeY[i] = heightAt(x, y + 1) - heightAt(x, y - 1);
      slopeSum += slopeX[i] ** 2 + slopeY[i] ** 2;
      heightSum += height[i] ** 2;
    }
  }
  const slopeScale = SLOPE_CONTRAST / Math.sqrt(slopeSum / (2 * SIZE * SIZE));
  const heightScale = HEIGHT_CONTRAST / Math.sqrt(heightSum / (SIZE * SIZE));
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE * SIZE; i++) {
    data[i * 4] = toByte(0.5 + slopeX[i] * slopeScale);
    data[i * 4 + 1] = toByte(0.5 + slopeY[i] * slopeScale);
    data[i * 4 + 2] = toByte(0.5 + height[i] * heightScale);
    data[i * 4 + 3] = 255;
  }
  return createTexture(data);
}

function createCellLayer(cells: number, seed: number): CellLayer {
  const random = createRandom(seed);
  const pointX = new Float32Array(cells * cells);
  const pointY = new Float32Array(cells * cells);
  for (let i = 0; i < cells * cells; i++) {
    pointX[i] = random();
    pointY[i] = random();
  }
  const wrap = (value: number) => ((value % 1) + 1) % 1;
  return (u, v) => {
    const x = wrap(u) * cells;
    const y = wrap(v) * cells;
    let nearest = 9;
    let second = 9;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const cellX = Math.floor(x) + i;
        const cellY = Math.floor(y) + j;
        const id = ((cellY + cells) % cells) * cells + ((cellX + cells) % cells);
        const distance = (cellX + pointX[id] - x) ** 2 + (cellY + pointY[id] - y) ** 2;
        if (distance < nearest) {
          second = nearest;
          nearest = distance;
        } else if (distance < second) {
          second = distance;
        }
      }
    }
    return [Math.sqrt(nearest), Math.sqrt(second)];
  };
}

const cellWall = ([nearest, second]: CellDistances, width: number) =>
  Math.exp(-(((second - nearest) / width) ** 2));

export function makeFoamTexture(): DataTexture {
  const largeCells = createCellLayer(7, 3);
  const mediumCells = createCellLayer(17, 11);
  const smallCells = createCellLayer(41, 23);
  const patches = createCellLayer(5, 31);
  const turn = 2 * Math.PI;
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const v = y / SIZE;
      const warpX = 0.024 * Math.sin(turn * (v * 3 + 0.3 * Math.sin(turn * u * 2)));
      const warpY = 0.024 * Math.sin(turn * (u * 2 + 0.3 * Math.sin(turn * v * 3)));
      const small = smallCells(u, v);
      const patch = 1 - Math.min(1, patches(u - warpY, v + warpX)[0] * 0.95);
      const web = Math.max(
        cellWall(largeCells(u + warpX, v + warpY), 0.24) * 0.95,
        cellWall(mediumCells(u + warpY, v + warpX), 0.28) * 0.75,
        cellWall(small, 0.32) * 0.5,
      );
      const bubbles = 0.55 * cellWall(small, 0.4) + 0.55 * (1 - Math.min(1, small[0] * 1.3));
      const i = (y * SIZE + x) * 4;
      data[i] = toByte(web * (0.45 + 0.75 * patch));
      data[i + 1] = toByte(bubbles);
      data[i + 2] = toByte(patch);
      data[i + 3] = 255;
    }
  }
  return createTexture(data);
}
