import { CanvasTexture, SRGBColorSpace } from 'three';
import type { ShortsDesign } from '../core/gear';

const SIZE = 256;
const WAISTBAND_HEIGHT = 0.068;
const STRIPES = [
  { top: 0.674, height: 0.026, color: 'stripe' },
  { top: 0.718, height: 0.06, color: 'accent' },
  { top: 0.8, height: 0.014, color: 'stripe' },
] as const;

export function createShortsTexture(design: ShortsDesign): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext('2d')!;
  const drawBand = (top: number, height: number, color: string): void => {
    context.fillStyle = color;
    context.fillRect(0, top * SIZE, SIZE, height * SIZE);
  };
  drawBand(0, 1, design.cloth);
  drawBand(0, WAISTBAND_HEIGHT, design.waistband);
  for (const { top, height, color } of STRIPES) drawBand(top, height, design[color]);
  const texture = new CanvasTexture(canvas);
  texture.flipY = false;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
