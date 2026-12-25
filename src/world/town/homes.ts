import { FINISH } from './finishes';
import { flowerBush, hangingLantern, pottedPlant } from './furniture';
import { carvedDoor, shutteredWindow } from './openings';
import { hipRoof, roofTrim, type RoofLevel } from './roofs';
import { bambooPosts, carvedPosts, columns, floorSlab, railing, type StructureParts } from './StructureParts';

const FOUNDATION = 2.7;
const HOUSE_ROOF: readonly RoofLevel[] = [
  [5.6, 2.7, 5.1],
  [3.9, 3.6, 3.4],
  [2.2, 5.5, 0],
];
const VILLA_ROOF: readonly RoofLevel[] = [
  [6, 5.85, 4.9],
  [2.6, 8, 0],
];
const COTTAGE_ROOF: readonly RoofLevel[] = [
  [4.1, 2.45, 4.2],
  [2.7, 3.5, 2.4],
  [1.5, 5, 0],
];

export const house: StructureParts = {
  shell(builder) {
    floorSlab(builder, 5, 4.6, FINISH.stone, FOUNDATION);
    builder.box([9.2, 2.75, 7.4], [0, 1.37, -0.7], FINISH.wall);
    hipRoof(builder, HOUSE_ROOF, FINISH.clayTiles);
  },
  trim(builder) {
    roofTrim(builder, HOUSE_ROOF, FINISH.clayRidge, FINISH.darkWood);
    builder.box([9.3, 0.5, 7.5], [0, 0.25, -0.7], FINISH.brick);
    carvedPosts(builder, 'house', 2.75);
    carvedDoor(builder, { x: 0, y: 0.03, z: 3.02 });
    shutteredWindow(builder, { x: -2.9, y: 1.65, z: 3.02, isLit: true });
    shutteredWindow(builder, { x: 2.9, y: 1.65, z: 3.02 });
    for (const side of [-1, 1]) {
      shutteredWindow(builder, { x: side * 4.62, y: 1.65, z: -2, yaw: (side * Math.PI) / 2, isLit: side < 0 });
    }
  },
  furnishing(builder) {
    hangingLantern(builder, 0, 2.35, 3.7, 0.4);
    pottedPlant(builder, -1.5, 3.55, 0.8);
    pottedPlant(builder, 1.5, 3.55, 0.9);
    flowerBush(builder, -4.6, 5, 1, FINISH.pinkFlowers);
    flowerBush(builder, 4.6, 5, 0.9, FINISH.orangeFlowers);
    builder.box([1.5, 0.07, 0.5], [-3, 0.45, 3.5], FINISH.warmWood);
    for (const x of [-3.6, -2.4]) builder.box([0.08, 0.42, 0.4], [x, 0.21, 3.5], FINISH.darkWood);
  },
};

export const villa: StructureParts = {
  shell(builder) {
    floorSlab(builder, 5.6, 4.7, FINISH.stone, FOUNDATION);
    builder.box([10.4, 3, 7.8], [0, 1.5, -0.5], FINISH.wall);
    builder.box([10.9, 0.24, 9.1], [0, 3.05, 0.1], FINISH.trim);
    builder.box([10.4, 2.75, 7], [0, 4.5, -0.9], FINISH.wall);
    hipRoof(builder, VILLA_ROOF, FINISH.clayTiles);
  },
  trim(builder) {
    roofTrim(builder, VILLA_ROOF, FINISH.clayRidge, FINISH.trim);
    columns(builder, 'villa', 2.95, FINISH.trim);
    railing(builder, [-5.3, 4.5], [5.3, 4.5], 3.17, FINISH.trim);
    for (const side of [-1, 1]) railing(builder, [side * 5.3, 4.5], [side * 5.3, 2.7], 3.17, FINISH.trim);
    carvedDoor(builder, { x: 0, y: 0.03, z: 3.42 });
    carvedDoor(builder, { x: 0, y: 3.17, z: 2.62 });
    for (const side of [-1, 1]) {
      shutteredWindow(builder, { x: side * 3.2, y: 1.65, z: 3.42, isLit: side > 0 });
      shutteredWindow(builder, { x: side * 3.2, y: 4.5, z: 2.62, isLit: true });
      shutteredWindow(builder, { x: side * 5.22, y: 1.65, z: -1, yaw: (side * Math.PI) / 2 });
      shutteredWindow(builder, { x: side * 5.22, y: 4.5, z: -1, yaw: (side * Math.PI) / 2, isLit: side > 0 });
    }
  },
  furnishing(builder) {
    hangingLantern(builder, -2.4, 2.4, 3.9, 0.5);
    hangingLantern(builder, 2.4, 2.4, 3.9, 0.5);
    pottedPlant(builder, -1.6, 3.9, 1);
    pottedPlant(builder, 1.6, 3.9, 1.1);
    flowerBush(builder, -4.8, 5.1, 1.1, FINISH.pinkFlowers);
    flowerBush(builder, 4.8, 5.1, 1, FINISH.pinkFlowers);
    for (const x of [-4.4, 4.4]) {
      builder.within([x, 3.17, 4], 0, () => flowerBush(builder, 0, 0, 0.6, FINISH.orangeFlowers));
    }
  },
};

export const cottage: StructureParts = {
  shell(builder) {
    floorSlab(builder, 3.6, 3.8, FINISH.darkStone, FOUNDATION);
    builder.box([6.4, 2.5, 5.8], [0, 1.25, -0.6], FINISH.warmWood);
    hipRoof(builder, COTTAGE_ROOF, FINISH.thatch);
  },
  trim(builder) {
    roofTrim(builder, COTTAGE_ROOF, FINISH.thatchRidge, FINISH.thatchRidge, 0.24);
    bambooPosts(builder, 'cottage', 2.6);
    builder.box([6.5, 0.4, 5.9], [0, 0.2, -0.6], FINISH.stone);
    carvedDoor(builder, { x: 0, y: 0.03, z: 2.33 });
    for (const side of [-1, 1]) {
      shutteredWindow(builder, { x: side * 2.05, y: 1.5, z: 2.32, isLit: side > 0 });
      shutteredWindow(builder, { x: side * 3.22, y: 1.5, z: -0.9, yaw: (side * Math.PI) / 2 });
    }
  },
  furnishing(builder) {
    hangingLantern(builder, 0, 2.2, 3.1, 0.4);
    pottedPlant(builder, -1.5, 2.9, 0.8);
    flowerBush(builder, 3.4, 4, 0.9, FINISH.orangeFlowers);
    flowerBush(builder, -3.4, 4, 0.8, FINISH.pinkFlowers);
  },
};
