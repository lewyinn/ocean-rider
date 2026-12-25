import type { Triple } from '../PropBuilder';
import { FINISH } from './finishes';
import type { Finish, MasonryBuilder } from './MasonryBuilder';

export type RoofLevel = readonly [halfWidth: number, y: number, halfDepth: number];

interface Awning {
  halfWidth: number;
  top: readonly [y: number, z: number];
  low: readonly [y: number, z: number];
  stripes: number;
}

const CORNERS = [
  [-1, 1],
  [1, 1],
  [1, -1],
  [-1, -1],
] as const;
const VALANCE = 0.2;

function cornerOf([halfWidth, y, halfDepth]: RoofLevel, corner: number): Triple {
  const [sideX, sideZ] = CORNERS[corner % CORNERS.length];
  return [sideX * halfWidth, y, sideZ * halfDepth];
}

export function hipRoof(builder: MasonryBuilder, levels: readonly RoofLevel[], finish: Finish): void {
  levels.slice(1).forEach((upper, index) => {
    const lower = levels[index];
    for (let side = 0; side < CORNERS.length; side++) {
      const eave = [cornerOf(lower, side), cornerOf(lower, side + 1)];
      const crest = [cornerOf(upper, side + 1), cornerOf(upper, side)];
      builder.polygon([...eave, ...crest], finish);
    }
  });
}

function eaves(builder: MasonryBuilder, [halfWidth, y, halfDepth]: RoofLevel, thickness: number, finish: Finish): void {
  for (const side of [-1, 1]) {
    builder.box([halfWidth * 2 + thickness, thickness, 0.08], [0, y - thickness / 2, side * halfDepth], finish);
    builder.box([0.08, thickness, halfDepth * 2], [side * halfWidth, y - thickness / 2, 0], finish);
  }
}

export function roofTrim(
  builder: MasonryBuilder,
  levels: readonly RoofLevel[],
  ridge: Finish,
  board: Finish,
  thickness = 0.16,
): void {
  const top = levels[levels.length - 1];
  eaves(builder, levels[0], thickness, board);
  levels.slice(1).forEach((upper, index) => {
    for (let corner = 0; corner < CORNERS.length; corner++) {
      builder.beam(cornerOf(levels[index], corner), cornerOf(upper, corner), 0.09, ridge, 6);
    }
  });
  builder.beam([-top[0] - 0.12, top[1] + 0.04, 0], [top[0] + 0.12, top[1] + 0.04, 0], 0.13, ridge, 6);
  for (const side of [-1, 1]) {
    builder.beam([side * top[0], top[1], 0], [side * (top[0] + 0.3), top[1] + 0.5, 0], 0.11, ridge, 6, 0.03);
  }
  for (let corner = 0; corner < CORNERS.length; corner++) {
    const [x, y, z] = cornerOf(levels[0], corner);
    builder.beam([x, y, z], [x * 1.025, y + 0.28, z * 1.03], 0.08, ridge, 5, 0.02);
  }
}

export function awning(builder: MasonryBuilder, { halfWidth, low, stripes, top }: Awning): void {
  const width = (halfWidth * 2) / stripes;
  for (let stripe = 0; stripe < stripes; stripe++) {
    const finish = stripe % 2 ? FINISH.whiteCloth : FINISH.accentCloth;
    const left = -halfWidth + stripe * width;
    const right = left + width;
    builder.polygon(
      [
        [left, low[0], low[1]],
        [right, low[0], low[1]],
        [right, top[0], top[1]],
        [left, top[0], top[1]],
      ],
      finish,
    );
    builder.polygon(
      [
        [left, low[0] - VALANCE, low[1]],
        [right, low[0] - VALANCE, low[1]],
        [right, low[0], low[1]],
        [left, low[0], low[1]],
      ],
      finish,
    );
  }
}

export function parasol(builder: MasonryBuilder, x: number, z: number, height: number, halfWidth: number): void {
  builder.within([x, 0, z], 0, () => {
    builder.beam([0, 0, 0], [0, height + 0.1, 0], 0.03, FINISH.paleWood, 6);
    const rim: RoofLevel = [halfWidth, height - 0.55, halfWidth];
    hipRoof(builder, [rim, [0.02, height, 0.02]], FINISH.accentCloth);
    hipRoof(builder, [[halfWidth, height - 0.72, halfWidth], rim], FINISH.whiteCloth);
  });
}
