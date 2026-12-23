import { DataTexture, DataUtils, HalfFloatType, Vector3 } from 'three';

export const HORIZON_DIRECTIONS = 24;

const HORIZON_TOP = 0.465;
const HORIZON_BOTTOM = 0.495;
const MAX_HORIZON_RADIANCE = 3;

interface SkyPixels {
  width: number;
  height: number;
  read(column: number, rowFromZenith: number, channel: number): number;
}

function skyPixels(texture: DataTexture): SkyPixels {
  const { data, width, height } = texture.image as { data: Uint16Array | Float32Array; width: number; height: number };
  const isHalfFloat = texture.type === HalfFloatType;
  return {
    width,
    height,
    read(column, rowFromZenith, channel) {
      const row = texture.flipY ? rowFromZenith : height - 1 - rowFromZenith;
      const value = data[(row * width + column) * 4 + channel];
      return isHalfFloat ? DataUtils.fromHalfFloat(value) : value;
    },
  };
}

export function averageSkyLight(texture: DataTexture): Vector3 {
  const sky = skyPixels(texture);
  const sum = new Vector3();
  let totalWeight = 0;
  for (let row = 0; row < sky.height / 2; row += 2) {
    const zenithAngle = ((row + 0.5) / sky.height) * Math.PI;
    const weight = Math.sin(zenithAngle) * Math.cos(zenithAngle);
    for (let column = 0; column < sky.width; column += 4) {
      sum.x += sky.read(column, row, 0) * weight;
      sum.y += sky.read(column, row, 1) * weight;
      sum.z += sky.read(column, row, 2) * weight;
      totalWeight += weight;
    }
  }
  return sum.divideScalar(totalWeight);
}

export function horizonColors(texture: DataTexture): Float32Array {
  const sky = skyPixels(texture);
  const colors = new Float32Array(HORIZON_DIRECTIONS * 3);
  const spread = sky.width / HORIZON_DIRECTIONS;
  for (let direction = 0; direction < HORIZON_DIRECTIONS; direction++) {
    let samples = 0;
    for (let offset = -spread; offset <= spread; offset++) {
      const column = (Math.round(direction * spread + offset) + sky.width) % sky.width;
      for (let row = Math.floor(sky.height * HORIZON_TOP); row < sky.height * HORIZON_BOTTOM; row++) {
        for (let channel = 0; channel < 3; channel++) {
          colors[direction * 3 + channel] += Math.min(sky.read(column, row, channel), MAX_HORIZON_RADIANCE);
        }
        samples++;
      }
    }
    for (let channel = 0; channel < 3; channel++) {
      colors[direction * 3 + channel] /= samples;
    }
  }
  return colors;
}
