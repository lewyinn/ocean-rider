import { PLANS, type StructureKind } from '../structurePlans';
import { colored, FINISH } from './finishes';
import {
  counter,
  flowerBush,
  hangingLantern,
  menuBoard,
  pottedPlant,
  shelves,
  tableSet,
} from './furniture';
import type { Finish, MasonryBuilder } from './MasonryBuilder';
import { shutteredWindow } from './openings';
import { awning, hipRoof, parasol, roofTrim, type RoofLevel } from './roofs';
import {
  bambooPosts,
  carvedPosts,
  columns,
  floorSlab,
  lightString,
  railing,
  standingWalls,
  type StructureParts,
} from './StructureParts';

const RESTAURANT_ROOF: readonly RoofLevel[] = [
  [6.8, 2.75, 5.35],
  [4.5, 3.75, 3.1],
  [2.6, 5.7, 0],
];
const CLUB_ROOF: readonly RoofLevel[] = [
  [7.4, 2.6, 5.9],
  [4.6, 4.3, 3.1],
  [2, 6.4, 0],
];
const CAFE_ROOF: readonly RoofLevel[] = [
  [5.2, 5.75, 4.7],
  [2, 7.4, 0],
];
const ICE_CREAM = [0xff9fb8, 0xfff0d0, 0x8fd6b4].map(colored);

function furnishTables(builder: MasonryBuilder, kind: StructureKind): void {
  const { halfDepth, tables } = PLANS[kind];
  for (const table of tables) {
    tableSet(builder, table);
    if (table[1] > halfDepth) parasol(builder, table[0], table[1], 2.75, 1.15);
  }
}

function coconutPile(builder: MasonryBuilder, x: number, y: number, z: number): void {
  for (const [offsetX, offsetY, offsetZ] of [
    [-0.24, 0.12, 0],
    [0, 0.12, 0.05],
    [0.24, 0.12, -0.02],
    [-0.12, 0.31, 0.02],
    [0.12, 0.31, 0],
  ]) {
    builder.ball([x + offsetX, y + offsetY, z + offsetZ], [0.12, 0.13, 0.12], FINISH.coconut, 8);
  }
}

export const restaurant: StructureParts = {
  shell(builder) {
    floorSlab(builder, 6, 4.5, FINISH.floorTiles);
    standingWalls(builder, 'restaurant', 3, 2.75);
    hipRoof(builder, RESTAURANT_ROOF, FINISH.clayTiles);
  },
  trim(builder) {
    roofTrim(builder, RESTAURANT_ROOF, FINISH.clayRidge, FINISH.darkWood);
    carvedPosts(builder, 'restaurant', 2.75);
    counter(builder, 0, -2.2, 2.6, 0.35, FINISH.brick);
    for (const side of [-1, 1]) {
      builder.box([0.32, 0.7, 4.8], [side * 5.85, 0.35, -2.1], FINISH.darkStone);
      shutteredWindow(builder, { x: side * 6.02, y: 1.65, z: -2.1, yaw: (side * Math.PI) / 2, isLit: true });
    }
    builder.box([11.7, 0.14, 0.14], [0, 2.62, 0], FINISH.darkWood);
  },
  furnishing(builder) {
    furnishTables(builder, 'restaurant');
    shelves(builder, -1.5, -4.05, 2.6);
    menuBoard(builder, 1.5, 1.9, -4.16);
    coconutPile(builder, -2.05, 1.06, -2.2);
    for (const [x, z] of [
      [-3.9, 1.6],
      [0, 0.6],
      [3.9, 1.6],
      [0, -2.2],
    ]) {
      hangingLantern(builder, x, 2.25, z, 0.6);
    }
    pottedPlant(builder, -5.5, 5.1, 1.1);
    pottedPlant(builder, 5.5, 5.1, 1.2);
    pottedPlant(builder, 5.3, -3.8, 1);
    flowerBush(builder, -6.4, 3.4, 0.9, FINISH.pinkFlowers);
    lightString(builder, [-6.7, 5.3], [6.7, 5.3], 2.6, 22);
  },
};

export const beachClub: StructureParts = {
  shell(builder) {
    floorSlab(builder, 6.6, 5.1, FINISH.paleWood);
    standingWalls(builder, 'beachClub', 1, 2.6);
    hipRoof(builder, CLUB_ROOF, FINISH.thatch);
  },
  trim(builder) {
    roofTrim(builder, CLUB_ROOF, FINISH.thatchRidge, FINISH.thatchRidge, 0.26);
    bambooPosts(builder, 'beachClub', 2.85);
    counter(builder, 0, -3.3, 3.2, 0.35, FINISH.accent);
    for (const z of [-4.5, 0, 4.5]) builder.beam([-6.4, 2.75, z], [6.4, 2.75, z], 0.08, FINISH.bamboo, 7);
    for (const x of [-6, 6]) builder.beam([x, 2.68, -5], [x, 2.68, 5], 0.08, FINISH.bamboo, 7);
  },
  furnishing(builder) {
    furnishTables(builder, 'beachClub');
    shelves(builder, 0, -4.6, 5.4);
    for (const [x, z] of [
      [-4.1, 1.3],
      [0, 0.8],
      [4.1, 1.3],
      [-1.8, -3.1],
      [1.8, -3.1],
    ]) {
      hangingLantern(builder, x, 2.35, z, 1);
    }
    for (const x of [-2.4, -1.2, 1.2, 2.4]) builder.beam([x, 0, -2.6], [x, 0.72, -2.6], 0.17, FINISH.warmWood, 10);
    pottedPlant(builder, -6.4, 5.4, 1.4);
    pottedPlant(builder, 6.4, 5.4, 1.5);
    flowerBush(builder, -5.4, -4.7, 1, FINISH.orangeFlowers);
    flowerBush(builder, 5.4, -4.7, 1.1, FINISH.pinkFlowers);
    lightString(builder, [-7.2, 5.8], [7.2, 5.8], 2.4, 26);
  },
};

export const cafe: StructureParts = {
  shell(builder) {
    floorSlab(builder, 4.5, 4, FINISH.floorTiles);
    standingWalls(builder, 'cafe', 3, 3);
    builder.box([9.1, 0.24, 8.1], [0, 3.05, 0], FINISH.trim);
    builder.box([9, 2.6, 6.2], [0, 4.45, -0.9], FINISH.wall);
    hipRoof(builder, CAFE_ROOF, FINISH.clayTiles);
  },
  trim(builder) {
    roofTrim(builder, CAFE_ROOF, FINISH.clayRidge, FINISH.trim);
    columns(builder, 'cafe', 2.95, FINISH.trim);
    counter(builder, -1.2, -1.9, 2.1, 0.35, FINISH.accent);
    awning(builder, { halfWidth: 4.5, top: [2.95, 4.05], low: [2.45, 5.35], stripes: 11 });
    railing(builder, [-4.4, 3.9], [4.4, 3.9], 3.17, FINISH.darkWood);
    for (const side of [-1, 1]) railing(builder, [side * 4.4, 3.9], [side * 4.4, 2.3], 3.17, FINISH.darkWood);
    for (const x of [-2.7, 0, 2.7]) shutteredWindow(builder, { x, y: 4.5, z: 2.22, isLit: x !== 0 });
    for (const side of [-1, 1]) {
      shutteredWindow(builder, { x: side * 4.52, y: 1.7, z: -0.6, yaw: (side * Math.PI) / 2, isLit: true });
      shutteredWindow(builder, { x: side * 4.52, y: 4.5, z: -0.9, yaw: (side * Math.PI) / 2 });
    }
  },
  furnishing(builder) {
    furnishTables(builder, 'cafe');
    shelves(builder, -2.4, -3.55, 2.8);
    menuBoard(builder, 0.4, 1.95, -3.66);
    builder.box([0.7, 0.42, 0.44], [-2.4, 1.27, -1.9], FINISH.steel);
    builder.box([0.72, 0.06, 0.3], [-2.4, 1.5, -1.9], FINISH.metal);
    for (const [x, z] of [
      [-2.5, 1.4],
      [2.4, 1.5],
      [-1.2, -1.8],
    ]) {
      hangingLantern(builder, x, 2.4, z, 0.52);
    }
    pottedPlant(builder, -4.2, 4.6, 1.1);
    pottedPlant(builder, 4.2, 4.6, 1.2);
    for (const x of [-3.4, -1.1, 1.1, 3.4]) {
      builder.within([x, 3.17, 3.65], 0, () => flowerBush(builder, 0, 0, 0.42, FINISH.pinkFlowers));
    }
  },
};

function giantCone(builder: MasonryBuilder, y: number, z: number): void {
  builder.beam([0, y, z], [0, y + 1.05, z], 0.06, FINISH.warmWood, 12, 0.36);
  ICE_CREAM.forEach((finish, index) => {
    const angle = (index / ICE_CREAM.length) * Math.PI * 2;
    const at = [Math.cos(angle) * 0.2, y + 1.22, z + Math.sin(angle) * 0.2] as const;
    builder.ball(at, [0.28, 0.27, 0.28], finish, 12);
  });
  builder.ball([0, y + 1.52, z], [0.25, 0.24, 0.25], ICE_CREAM[0], 12);
}

function iceCreamTubs(builder: MasonryBuilder): void {
  for (let tub = 0; tub < 8; tub++) {
    const x = -1.92 + tub * 0.55;
    const finish = ICE_CREAM[tub % ICE_CREAM.length];
    builder.ball([x, 1.08, 1.2], [0.23, 0.13, 0.2], finish, 8);
  }
}

export const gelateria: StructureParts = {
  shell(builder) {
    floorSlab(builder, 3, 2.8, FINISH.floorTiles);
    standingWalls(builder, 'gelateria', 1, 2.75);
    builder.box([6.3, 0.2, 5.7], [0, 2.8, -0.05], FINISH.trim);
    builder.box([6.3, 0.62, 0.12], [0, 3.1, 2.74], FINISH.accent);
  },
  trim(builder) {
    columns(builder, 'gelateria', 2.72, FINISH.trim);
    counter(builder, 0, 1.2, 2.3, 0.32, FINISH.accent);
    awning(builder, { halfWidth: 3.1, top: [2.72, 2.8], low: [2.36, 3.7], stripes: 9 });
    giantCone(builder, 2.9, 0.6);
  },
  furnishing(builder) {
    furnishTables(builder, 'gelateria');
    iceCreamTubs(builder);
    menuBoard(builder, 0, 1.9, -0.36);
    hangingLantern(builder, -1.5, 2.4, 1.2, 0.3);
    hangingLantern(builder, 1.5, 2.4, 1.2, 0.3);
    pottedPlant(builder, -3.2, 3.1, 0.9);
    pottedPlant(builder, 3.2, 3.1, 1);
  },
};

function wheel(builder: MasonryBuilder, x: number, z: number, finish: Finish): void {
  builder.beam([x, 0.32, z - 0.04], [x, 0.32, z + 0.04], 0.32, finish, 14);
  builder.beam([x, 0.32, z - 0.06], [x, 0.32, z + 0.06], 0.09, FINISH.steel, 8);
}

export const cart: StructureParts = {
  shell(builder) {
    builder.box([2, 0.72, 0.9], [0, 0.66, 0], FINISH.accent);
    awning(builder, { halfWidth: 1.25, top: [2.6, 0], low: [2.25, 0.85], stripes: 7 });
    awning(builder, { halfWidth: 1.25, top: [2.6, 0], low: [2.25, -0.85], stripes: 7 });
  },
  trim(builder) {
    builder.box([2.12, 0.05, 1.02], [0, 1.04, 0], FINISH.warmWood);
    for (const side of [-1, 1]) {
      wheel(builder, side * 0.62, 0.48, FINISH.metal);
      wheel(builder, side * 0.62, -0.48, FINISH.metal);
      for (const z of [-0.4, 0.4]) builder.beam([side * 0.95, 1, z], [side * 0.95, 2.42, z], 0.025, FINISH.paleWood, 6);
    }
    coconutPile(builder, -0.45, 1.05, 0.05);
  },
  furnishing(builder) {
    coconutPile(builder, 0.35, 1.05, -0.1);
    builder.box([0.32, 0.03, 0.22], [0.7, 1.09, 0.28], FINISH.cream);
    hangingLantern(builder, 0, 2.1, 0, 0.42);
    flowerBush(builder, 1.35, 0.2, 0.4, FINISH.orangeFlowers);
  },
};
