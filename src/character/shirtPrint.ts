import { CanvasTexture, SRGBColorSpace } from 'three';
import type { ShirtDesign } from '../core/gear';

export const PRINT_AREA = { width: 0.52, height: 0.58, top: 1.5 };

const SIZE = 1024;
const SUN_BANDS = [0.3, 0.52, 0.72];
const BACK = { x: 0, y: 1.29, scale: 1 };
const CHEST = { x: 0.072, y: 1.345, scale: 0.27 };
const LETTERING = { font: '800 48px "Archivo Variable", sans-serif', width: 0.205, baseline: 0.138 };

function drawSun(context: CanvasRenderingContext2D, { cloth, sun }: ShirtDesign): void {
  const radius = 0.094;
  context.fillStyle = sun;
  context.beginPath();
  context.arc(0, 0, radius, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = cloth;
  SUN_BANDS.forEach((share, index) => {
    context.fillRect(-radius, share * radius, 2 * radius, 0.004 + index * 0.0022);
  });
}

function drawWave(context: CanvasRenderingContext2D, { cloth, sea }: ShirtDesign): void {
  context.beginPath();
  context.moveTo(-0.118, 0.098);
  context.bezierCurveTo(-0.075, 0.09, -0.05, 0.05, -0.022, 0.006);
  context.bezierCurveTo(0, -0.028, 0.052, -0.036, 0.078, 0.004);
  context.bezierCurveTo(0.056, -0.012, 0.028, -0.004, 0.026, 0.026);
  context.bezierCurveTo(0.024, 0.066, 0.066, 0.09, 0.118, 0.098);
  context.closePath();
  context.lineWidth = 0.009;
  context.lineJoin = 'round';
  context.strokeStyle = cloth;
  context.stroke();
  context.fillStyle = sea;
  context.fill();
  drawWaterLines(context, cloth);
}

function drawWaterLines(context: CanvasRenderingContext2D, color: string): void {
  context.strokeStyle = color;
  context.lineWidth = 0.0032;
  context.lineCap = 'round';
  for (const offset of [0, 1, 2]) {
    const inset = offset * 0.014;
    context.beginPath();
    context.moveTo(-0.066 + inset, 0.088);
    context.quadraticCurveTo(-0.03 + inset, 0.06, -0.006 + inset * 0.8, 0.014 + inset * 0.5);
    context.stroke();
  }
}

function drawLettering(context: CanvasRenderingContext2D, { ink }: ShirtDesign): void {
  context.save();
  context.font = LETTERING.font;
  context.textAlign = 'center';
  context.fillStyle = ink;
  const scale = LETTERING.width / context.measureText('OCEAN RIDER').width;
  context.translate(0, LETTERING.baseline);
  context.scale(scale, scale);
  context.fillText('OCEAN RIDER', 0, 0);
  context.restore();
}

function drawBadge(
  context: CanvasRenderingContext2D,
  design: ShirtDesign,
  centre: number,
  { scale, x, y }: typeof BACK,
): void {
  const across = SIZE / 2 / PRINT_AREA.width;
  const down = SIZE / PRINT_AREA.height;
  context.save();
  context.translate(centre + x * across, (PRINT_AREA.top - y) * down);
  context.scale(across * scale, down * scale);
  drawSun(context, design);
  drawWave(context, design);
  if (scale === 1) drawLettering(context, design);
  context.restore();
}

export function createShirtPrint(design: ShirtDesign): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext('2d')!;
  context.fillStyle = design.cloth;
  context.fillRect(0, 0, SIZE, SIZE);
  drawBadge(context, design, SIZE * 0.25, BACK);
  drawBadge(context, design, SIZE * 0.75, CHEST);
  const texture = new CanvasTexture(canvas);
  texture.flipY = false;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
