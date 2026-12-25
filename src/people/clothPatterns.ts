import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';
import { createRandom } from '../core/random';

export type PatternId = 'white' | 'mango' | 'rose' | 'jungle' | 'marine' | 'hibiscus' | 'batik' | 'lagoon';

type Paint = (context: CanvasRenderingContext2D, ink: string, random: () => number) => void;

interface PatternDesign {
  cloth: string;
  ink: string;
  paint: Paint;
}

const SIZE = 512;

function plain(context: CanvasRenderingContext2D, ink: string): void {
  context.fillStyle = ink;
  context.fillRect(0, SIZE * 0.97, SIZE, SIZE * 0.012);
}

function stripes(context: CanvasRenderingContext2D, ink: string): void {
  context.fillStyle = ink;
  for (let row = 0; row < 16; row++) context.fillRect(0, (row / 16) * SIZE, SIZE, SIZE / 44);
}

function flower(context: CanvasRenderingContext2D, x: number, y: number, radius: number, turn: number): void {
  for (let petal = 0; petal < 5; petal++) {
    const angle = turn + (petal / 5) * Math.PI * 2;
    context.beginPath();
    const petalX = x + Math.cos(angle) * radius * 0.55;
    const petalY = y + Math.sin(angle) * radius * 0.55;
    context.ellipse(petalX, petalY, radius * 0.5, radius * 0.32, angle, 0, Math.PI * 2);
    context.fill();
  }
}

function floral(context: CanvasRenderingContext2D, ink: string, random: () => number): void {
  for (let i = 0; i < 70; i++) {
    context.globalAlpha = 0.6 + random() * 0.4;
    context.fillStyle = ink;
    flower(context, random() * SIZE, random() * SIZE, 12 + random() * 16, random() * Math.PI);
  }
  context.globalAlpha = 1;
}

function kawung(context: CanvasRenderingContext2D, ink: string): void {
  const cells = 12;
  const cell = SIZE / cells;
  context.fillStyle = ink;
  for (let row = 0; row < cells; row++) {
    for (let column = 0; column < cells; column++) {
      for (let petal = 0; petal < 4; petal++) {
        const angle = (petal / 4) * Math.PI * 2 + Math.PI / 4;
        const x = (column + 0.5) * cell + Math.cos(angle) * cell * 0.3;
        const y = (row + 0.5) * cell + Math.sin(angle) * cell * 0.3;
        context.beginPath();
        context.ellipse(x, y, cell * 0.24, cell * 0.13, angle, 0, Math.PI * 2);
        context.fill();
      }
    }
  }
}

const DESIGNS: Record<PatternId, PatternDesign> = {
  white: { cloth: '#e9e3d6', ink: '#cfc4b0', paint: plain },
  mango: { cloth: '#d9962f', ink: '#b8741d', paint: plain },
  rose: { cloth: '#c96f6a', ink: '#f1d9cd', paint: floral },
  jungle: { cloth: '#2f5b46', ink: '#d8c68c', paint: floral },
  marine: { cloth: '#e6e0d2', ink: '#23415c', paint: stripes },
  hibiscus: { cloth: '#1f5a68', ink: '#ea8a5f', paint: floral },
  batik: { cloth: '#4b2c1c', ink: '#d3a65e', paint: kawung },
  lagoon: { cloth: '#3f93a0', ink: '#dfeadf', paint: kawung },
};

export const PATTERN_IDS = Object.keys(DESIGNS) as PatternId[];

export function createPattern(id: PatternId): CanvasTexture {
  const { cloth, ink, paint } = DESIGNS[id];
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext('2d')!;
  context.fillStyle = cloth;
  context.fillRect(0, 0, SIZE, SIZE);
  paint(context, ink, createRandom(61));
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function clothColor(id: PatternId): string {
  return DESIGNS[id].cloth;
}
