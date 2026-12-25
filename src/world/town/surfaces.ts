import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from 'three';
import { clamp01 } from '../../core/math';
import { createRandom } from '../../core/random';

export type SurfaceId = 'plaster' | 'tiles' | 'planks' | 'thatch' | 'stone' | 'brick' | 'paving' | 'cloth' | 'leaves';

type Random = () => number;
type Pen = CanvasRenderingContext2D;

interface SurfacePlan {
  metres: number;
  paint(pen: Pen, random: Random): void;
}

const SIZE = 512;

function grey(level: number, alpha = 1): string {
  const value = Math.round(clamp01(level) * 255);
  return `rgba(${value},${value},${value},${alpha})`;
}

function fill(pen: Pen, level: number): void {
  pen.fillStyle = grey(level);
  pen.fillRect(0, 0, SIZE, SIZE);
}

function speckle(pen: Pen, random: Random, count: number, largest: number, strength: number): void {
  for (let i = 0; i < count; i++) {
    pen.fillStyle = grey(random(), strength);
    const size = 1 + random() * largest;
    pen.fillRect(random() * SIZE, random() * SIZE, size, size * (0.5 + random()));
  }
}

function blotches(pen: Pen, random: Random, count: number, radius: number, strength: number): void {
  for (let i = 0; i < count; i++) {
    const x = random() * SIZE;
    const y = random() * SIZE;
    const reach = radius * (0.4 + random());
    const isDark = random() < 0.5;
    for (const offsetX of [-SIZE, 0, SIZE]) {
      for (const offsetY of [-SIZE, 0, SIZE]) {
        const glow = pen.createRadialGradient(x + offsetX, y + offsetY, 0, x + offsetX, y + offsetY, reach);
        glow.addColorStop(0, grey(isDark ? 0.3 : 1, strength));
        glow.addColorStop(1, grey(isDark ? 0.3 : 1, 0));
        pen.fillStyle = glow;
        pen.fillRect(x + offsetX - reach, y + offsetY - reach, reach * 2, reach * 2);
      }
    }
  }
}

function paintPlaster(pen: Pen, random: Random): void {
  fill(pen, 0.9);
  blotches(pen, random, 40, 110, 0.12);
  speckle(pen, random, 9000, 2.4, 0.07);
}

function paintTiles(pen: Pen, random: Random): void {
  const columns = 8;
  const rows = 6;
  const width = SIZE / columns;
  const height = SIZE / rows;
  fill(pen, 0.2);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const tone = 0.62 + random() * 0.34;
      const x = column * width;
      const y = row * height;
      const across = pen.createLinearGradient(x, 0, x + width, 0);
      across.addColorStop(0, grey(tone * 0.35));
      across.addColorStop(0.32, grey(tone));
      across.addColorStop(0.62, grey(tone * 0.86));
      across.addColorStop(1, grey(tone * 0.3));
      pen.fillStyle = across;
      pen.fillRect(x, y, width, height * 0.93);
      const down = pen.createLinearGradient(0, y, 0, y + height);
      down.addColorStop(0, grey(1, 0.2));
      down.addColorStop(0.12, grey(1, 0));
      down.addColorStop(0.6, grey(0, 0));
      down.addColorStop(1, grey(0, 0.7));
      pen.fillStyle = down;
      pen.fillRect(x, y, width, height);
    }
  }
  speckle(pen, random, 3000, 3, 0.09);
}

function paintPlanks(pen: Pen, random: Random): void {
  const boards = 8;
  const width = SIZE / boards;
  for (let board = 0; board < boards; board++) {
    pen.save();
    pen.beginPath();
    pen.rect(board * width, 0, width, SIZE);
    pen.clip();
    pen.fillStyle = grey(0.66 + random() * 0.26);
    pen.fillRect(board * width, 0, width, SIZE);
    for (let line = 0; line < 46; line++) {
      const x = (board + random()) * width;
      pen.strokeStyle = grey(0.25 + random() * 0.7, 0.2);
      pen.lineWidth = 0.6 + random() * 1.8;
      pen.beginPath();
      pen.moveTo(x, 0);
      pen.bezierCurveTo(x + 7 * random(), SIZE * 0.3, x - 7 * random(), SIZE * 0.7, x, SIZE);
      pen.stroke();
    }
    pen.restore();
    pen.fillStyle = grey(0.06, 0.85);
    pen.fillRect(board * width, 0, 3, SIZE);
  }
}

function paintThatch(pen: Pen, random: Random): void {
  fill(pen, 0.42);
  for (let i = 0; i < 9000; i++) {
    const x = random() * SIZE;
    const y = random() * SIZE;
    const lean = (random() - 0.5) * 14;
    const length = 40 + random() * 90;
    pen.strokeStyle = grey(0.2 + random() * 0.8, 0.5);
    pen.lineWidth = 0.8 + random() * 1.7;
    for (const offset of [0, -SIZE]) {
      pen.beginPath();
      pen.moveTo(x, y + offset);
      pen.lineTo(x + lean, y + length + offset);
      pen.stroke();
    }
  }
}

function paintMasonry(pen: Pen, random: Random, rows: number, columns: number, joint: number, spread: number): void {
  const height = SIZE / rows;
  const width = SIZE / columns;
  fill(pen, 0.34);
  for (let row = 0; row < rows; row++) {
    const shift = row % 2 ? width / 2 : 0;
    const tones = Array.from({ length: columns }, () => 0.92 - random() * spread);
    for (let column = -1; column < columns; column++) {
      pen.fillStyle = grey(tones[(column + columns) % columns]);
      pen.fillRect(column * width + shift + joint, row * height + joint, width - joint * 2, height - joint * 2);
    }
  }
}

function paintStone(pen: Pen, random: Random): void {
  paintMasonry(pen, random, 6, 4, 4, 0.3);
  blotches(pen, random, 60, 60, 0.16);
  speckle(pen, random, 12000, 4, 0.16);
}

function paintBrick(pen: Pen, random: Random): void {
  paintMasonry(pen, random, 16, 6, 2.4, 0.34);
  speckle(pen, random, 7000, 3, 0.12);
}

function paintPaving(pen: Pen, random: Random): void {
  paintMasonry(pen, random, 5, 5, 3, 0.2);
  blotches(pen, random, 50, 80, 0.1);
  speckle(pen, random, 12000, 2.6, 0.12);
}

function paintCloth(pen: Pen, random: Random): void {
  fill(pen, 0.92);
  for (let line = 0; line < SIZE; line += 4) {
    pen.fillStyle = grey(0.7 + random() * 0.3, 0.16);
    pen.fillRect(0, line, SIZE, 2);
    pen.fillRect(line, 0, 2, SIZE);
  }
}

function paintLeaves(pen: Pen, random: Random): void {
  fill(pen, 0.22);
  for (let i = 0; i < 3400; i++) {
    const x = random() * SIZE;
    const y = random() * SIZE;
    pen.fillStyle = grey(0.3 + (i / 3400) * 0.45 + random() * 0.25, 0.9);
    pen.beginPath();
    pen.ellipse(x, y, 5 + random() * 9, 2.5 + random() * 3.5, random() * Math.PI, 0, Math.PI * 2);
    pen.fill();
  }
}

const SURFACES: Record<SurfaceId, SurfacePlan> = {
  plaster: { metres: 3, paint: paintPlaster },
  tiles: { metres: 1.9, paint: paintTiles },
  planks: { metres: 1.3, paint: paintPlanks },
  thatch: { metres: 1.7, paint: paintThatch },
  stone: { metres: 1.7, paint: paintStone },
  brick: { metres: 1.5, paint: paintBrick },
  paving: { metres: 2.6, paint: paintPaving },
  cloth: { metres: 0.8, paint: paintCloth },
  leaves: { metres: 0.9, paint: paintLeaves },
};

const SURFACE_IDS = Object.keys(SURFACES) as SurfaceId[];

export const layerOf = (surface: SurfaceId): number => SURFACE_IDS.indexOf(surface);
export const metresOf = (surface: SurfaceId): number => SURFACES[surface].metres;

export function createSurfaceTexture(): DataArrayTexture {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const pen = canvas.getContext('2d', { willReadFrequently: true })!;
  const layerSize = SIZE * SIZE * 4;
  const pixels = new Uint8Array(layerSize * SURFACE_IDS.length);
  SURFACE_IDS.forEach((surface, layer) => {
    SURFACES[surface].paint(pen, createRandom(100 + layer));
    pixels.set(pen.getImageData(0, 0, SIZE, SIZE).data, layer * layerSize);
  });
  const texture = new DataArrayTexture(pixels, SIZE, SIZE, SURFACE_IDS.length);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
