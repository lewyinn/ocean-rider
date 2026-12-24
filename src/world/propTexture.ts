import { CanvasTexture, SRGBColorSpace } from 'three';
import { clamp01 } from '../core/math';
import { createRandom } from '../core/random';

export type Surface = 'plain' | 'wood' | 'thatch' | 'sign';

export const SURFACE_TILE: Record<Surface, readonly [column: number, row: number]> = {
  plain: [0, 0],
  wood: [1, 0],
  thatch: [0, 1],
  sign: [1, 1],
};

const TILE = 512;

type Random = () => number;

function shade(value: number, alpha = 1): string {
  const level = Math.round(clamp01(value) * 255);
  return `rgba(${level},${level},${level},${alpha})`;
}

function paintFabric(context: CanvasRenderingContext2D, random: Random): void {
  context.fillStyle = shade(0.93);
  context.fillRect(0, 0, TILE, TILE);
  for (let line = 0; line < TILE; line += 4) {
    context.fillStyle = shade(0.8 + random() * 0.2, 0.12);
    context.fillRect(0, line, TILE, 2);
    context.fillStyle = shade(0.75 + random() * 0.25, 0.1);
    context.fillRect(line, 0, 2, TILE);
  }
}

function paintWood(context: CanvasRenderingContext2D, random: Random): void {
  context.fillStyle = shade(0.82);
  context.fillRect(0, 0, TILE, TILE);
  for (let i = 0; i < 520; i++) {
    const x = random() * TILE;
    const bend = (random() - 0.5) * 26;
    context.strokeStyle = shade(0.35 + random() * 0.65, 0.1 + random() * 0.24);
    context.lineWidth = 0.6 + random() * 2.6;
    context.beginPath();
    context.moveTo(x, 0);
    context.bezierCurveTo(x + bend, TILE * 0.3, x - bend, TILE * 0.7, x + bend * 0.4, TILE);
    context.stroke();
  }
  for (let ring = 0; ring < 4; ring++) {
    context.fillStyle = shade(0.32, 0.4);
    context.fillRect(0, TILE * (0.12 + ring * 0.25), TILE, 3);
  }
}

function paintThatch(context: CanvasRenderingContext2D, random: Random): void {
  context.fillStyle = shade(0.5);
  context.fillRect(0, 0, TILE, TILE);
  for (let i = 0; i < 5200; i++) {
    const x = random() * TILE;
    const y = random() * TILE;
    const length = 40 + random() * 120;
    context.strokeStyle = shade(0.25 + random() * 0.75, 0.55);
    context.lineWidth = 0.8 + random() * 1.8;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + (random() - 0.5) * 12, y + length);
    context.stroke();
  }
}

function paintSign(context: CanvasRenderingContext2D, random: Random): void {
  paintWood(context, random);
  context.fillStyle = 'rgba(18,61,74,.88)';
  context.fillRect(0, 0, TILE, TILE);
  context.fillStyle = '#f7e7c4';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.save();
  context.scale(1, 4.2);
  context.font = '700 62px Georgia, serif';
  context.fillText('WARUNG OMBAK', TILE / 2, TILE / 8.4, TILE * 0.92);
  context.restore();
  context.strokeStyle = '#e0a24a';
  context.lineWidth = 10;
  context.strokeRect(14, 26, TILE - 28, TILE - 52);
}

const PAINTERS: Record<Surface, (context: CanvasRenderingContext2D, random: Random) => void> = {
  plain: paintFabric,
  wood: paintWood,
  thatch: paintThatch,
  sign: paintSign,
};

export function createPropTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = TILE * 2;
  canvas.height = TILE * 2;
  const context = canvas.getContext('2d')!;
  const random = createRandom(5);
  for (const surface of Object.keys(PAINTERS) as Surface[]) {
    const [column, row] = SURFACE_TILE[surface];
    context.save();
    context.beginPath();
    context.rect(column * TILE, (1 - row) * TILE, TILE, TILE);
    context.clip();
    context.translate(column * TILE, (1 - row) * TILE);
    PAINTERS[surface](context, random);
    context.restore();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
