import { FINISH } from './finishes';
import { counter, flowerBush, hangingLantern, menuBoard, pottedPlant, surfboard } from './furniture';
import type { MasonryBuilder } from './MasonryBuilder';
import { glassFront } from './openings';
import { floorSlab, standingWalls, type StructureParts } from './StructureParts';

const GATE_TIERS = [
  { reach: 1.7, top: 1, depth: 1.1 },
  { reach: 1.42, top: 1.9, depth: 0.98 },
  { reach: 1.14, top: 2.75, depth: 0.86 },
  { reach: 0.86, top: 3.55, depth: 0.74 },
  { reach: 0.58, top: 4.3, depth: 0.6 },
  { reach: 0.32, top: 5, depth: 0.44 },
];
const GATE_OPENING = 1.6;

function gateTower(builder: MasonryBuilder, side: number): void {
  let bottom = 0;
  for (const { depth, reach, top } of GATE_TIERS) {
    const centre = side * (GATE_OPENING + reach / 2);
    builder.box([reach, top - bottom, depth], [centre, (bottom + top) / 2, 0], FINISH.brick);
    bottom = top;
  }
}

function gateLedges(builder: MasonryBuilder, side: number): void {
  for (const { depth, reach, top } of GATE_TIERS) {
    const centre = side * (GATE_OPENING + reach / 2 + 0.05);
    builder.box([reach + 0.1, 0.12, depth + 0.14], [centre, top - 0.06, 0], FINISH.stone);
  }
}

export const gate: StructureParts = {
  shell(builder) {
    for (const side of [-1, 1]) gateTower(builder, side);
  },
  trim(builder) {
    for (const side of [-1, 1]) {
      gateLedges(builder, side);
      builder.box([0.7, 0.8, 0.06], [side * 2.45, 1.45, 0.52], FINISH.stone);
      builder.box([0.44, 0.52, 0.06], [side * 2.45, 1.45, 0.56], FINISH.gold);
    }
  },
  furnishing(builder) {
    for (const side of [-1, 1]) flowerBush(builder, side * 3.5, 0.6, 0.7, FINISH.orangeFlowers);
  },
};

export const surfShop: StructureParts = {
  shell(builder) {
    floorSlab(builder, 4.5, 4, FINISH.paleWood);
    standingWalls(builder, 'surfShop', 5, 3.3);
    builder.box([9.2, 0.24, 8.2], [0, 3.4, 0], FINISH.trim);
    builder.box([9.2, 1.05, 0.24], [0, 4.05, 3.98], FINISH.accent);
  },
  trim(builder) {
    for (const side of [-1, 1]) {
      builder.box([0.2, 0.7, 8], [side * 4.5, 3.85, 0], FINISH.trim);
      glassFront(builder, side * 3.05, 4.02, 2.2);
    }
    builder.box([3.5, 0.9, 0.3], [0, 2.95, 3.85], FINISH.wall);
    builder.box([9.4, 0.1, 0.4], [0, 4.6, 3.98], FINISH.warmWood);
    counter(builder, 2.3, -1.7, 1.5, 0.35, FINISH.accent);
  },
  furnishing(builder) {
    for (let board = 0; board < 6; board++) {
      builder.within([-3.95, 0, -2.6 + board * 0.8], Math.PI / 2, () => surfboard(builder, 0, 0, 0.12, board));
    }
    builder.beam([-4.1, 1.1, -3], [-4.1, 1.1, 1.8], 0.04, FINISH.warmWood, 6);
    for (const [x, color] of [
      [-4, 2],
      [-3.35, 0],
      [3.35, 1],
      [4, 4],
    ]) {
      surfboard(builder, x, 4.45, 0.16, color);
    }
    menuBoard(builder, 2.3, 1.95, -3.66);
    hangingLantern(builder, 0, 2.7, 0.8, 0.6);
    hangingLantern(builder, 2.3, 2.6, -1.7, 0.7);
    pottedPlant(builder, -1.9, 4.35, 1);
    pottedPlant(builder, 1.9, 4.35, 1.1);
  },
};

export const lamp: StructureParts = {
  shell(builder) {
    builder.beam([0, 0, 0], [0, 3.6, 0], 0.06, FINISH.metal, 7, 0.04);
    builder.box([0.2, 0.34, 0.2], [0, 3.42, 0.52], FINISH.bulb);
  },
  trim(builder) {
    builder.beam([0, 0, 0], [0, 0.5, 0], 0.13, FINISH.metal, 8, 0.08);
    builder.beam([0, 3.55, 0], [0, 3.72, 0.52], 0.03, FINISH.metal, 6);
    builder.box([0.28, 0.05, 0.28], [0, 3.62, 0.52], FINISH.metal);
    builder.box([0.24, 0.04, 0.24], [0, 3.24, 0.52], FINISH.metal);
  },
};

export const bench: StructureParts = {
  shell(builder) {
    for (const z of [-0.02, 0.12, 0.26]) builder.box([1.9, 0.05, 0.12], [0, 0.44, z], FINISH.warmWood);
    for (const y of [0.62, 0.78]) builder.box([1.9, 0.11, 0.04], [0, y, -0.17], FINISH.warmWood, [-0.16, 0, 0]);
  },
  trim(builder) {
    for (const side of [-0.75, 0.75]) {
      builder.box([0.1, 0.43, 0.4], [side, 0.21, 0.1], FINISH.stone);
      builder.box([0.06, 0.5, 0.05], [side, 0.64, -0.15], FINISH.darkWood, [-0.16, 0, 0]);
    }
  },
};
