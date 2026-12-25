import type { Service } from './places';

export type StructureKind =
  | 'restaurant'
  | 'beachClub'
  | 'cafe'
  | 'surfShop'
  | 'gelateria'
  | 'house'
  | 'villa'
  | 'cottage'
  | 'gate'
  | 'cart'
  | 'lamp'
  | 'bench';

export type TablePlan = readonly [x: number, z: number, chairs: 2 | 4, turn?: number];
type WallPlan = readonly [x: number, z: number, halfWidth: number, halfDepth: number];
type PostPlan = readonly [x: number, z: number, radius: number];

interface StructurePlan {
  halfWidth: number;
  halfDepth: number;
  height: number;
  walls: readonly WallPlan[];
  posts: readonly PostPlan[];
  tables: readonly TablePlan[];
  service?: { x: number; z: number; offer: Service['offer'] };
  keeper?: readonly [x: number, z: number];
}

export const TABLE = { radius: 0.42, height: 0.74 };
export const CHAIR = { distance: 0.74, seat: 0.45 };

const DOOR_SIDE = Math.PI / 4;

export const PLANS: Record<StructureKind, StructurePlan> = {
  restaurant: {
    halfWidth: 6,
    halfDepth: 4.5,
    height: 5.8,
    walls: [
      [0, -4.35, 6, 0.15],
      [-5.85, -2.1, 0.15, 2.4],
      [5.85, -2.1, 0.15, 2.4],
      [0, -2.2, 2.6, 0.35],
    ],
    posts: [
      [-5.75, 4.2, 0.17],
      [-2, 4.2, 0.17],
      [2, 4.2, 0.17],
      [5.75, 4.2, 0.17],
    ],
    tables: [
      [-4.1, -1, 4],
      [-3.9, 2.1, 4, DOOR_SIDE],
      [0, 1.3, 4],
      [3.9, 2.1, 4, DOOR_SIDE],
      [4.1, -1, 4],
      [-4.2, 6, 2],
      [0, 6.1, 2],
      [4.2, 6, 2],
    ],
    service: { x: 0, z: -1.35, offer: 'coconut' },
    keeper: [0, -3.05],
  },
  beachClub: {
    halfWidth: 6.5,
    halfDepth: 5,
    height: 6.4,
    walls: [
      [0, -4.85, 4, 0.12],
      [0, -3.3, 3.2, 0.35],
    ],
    posts: [
      [-6, -4.5, 0.17],
      [6, -4.5, 0.17],
      [-6, 0, 0.17],
      [6, 0, 0.17],
      [-6, 4.5, 0.17],
      [6, 4.5, 0.17],
      [-2, 4.5, 0.17],
      [2, 4.5, 0.17],
    ],
    tables: [
      [-4.7, -2.2, 2, DOOR_SIDE],
      [4.7, -2.2, 2, DOOR_SIDE],
      [-4.1, 1.3, 4],
      [0, 0.8, 4, DOOR_SIDE],
      [4.1, 1.3, 4],
      [-4.4, 6.4, 2],
      [0, 6.5, 2],
      [4.4, 6.4, 2],
    ],
    service: { x: 0, z: -2.45, offer: 'juice' },
    keeper: [0, -4.15],
  },
  cafe: {
    halfWidth: 4.5,
    halfDepth: 4,
    height: 7.4,
    walls: [
      [0, -3.85, 4.5, 0.15],
      [-4.35, -0.5, 0.15, 3.4],
      [4.35, -0.5, 0.15, 3.4],
      [-1.2, -1.9, 2.1, 0.35],
    ],
    posts: [
      [-4.2, 3.7, 0.2],
      [0, 3.7, 0.2],
      [4.2, 3.7, 0.2],
    ],
    tables: [
      [2.7, -1.6, 2, Math.PI / 2],
      [-2.5, 1.4, 2],
      [2.4, 1.5, 2],
      [-2.9, 5.6, 2],
      [0, 5.7, 2],
      [2.9, 5.6, 2],
    ],
    service: { x: -1.2, z: -1.05, offer: 'coffee' },
    keeper: [-1.2, -2.8],
  },
  surfShop: {
    halfWidth: 4.5,
    halfDepth: 4,
    height: 4.6,
    walls: [
      [0, -3.85, 4.5, 0.15],
      [-4.35, 0, 0.15, 3.9],
      [4.35, 0, 0.15, 3.9],
      [-3.1, 3.85, 1.4, 0.15],
      [3.1, 3.85, 1.4, 0.15],
      [2.3, -1.7, 1.5, 0.35],
      [-3.75, -0.6, 0.45, 2.4],
    ],
    posts: [],
    tables: [],
    service: { x: 2.1, z: -0.85, offer: 'board' },
    keeper: [2.1, -2.6],
  },
  gelateria: {
    halfWidth: 3,
    halfDepth: 2.8,
    height: 4,
    walls: [
      [0, -1.6, 3, 1.2],
      [0, 1.2, 2.3, 0.32],
    ],
    posts: [
      [-2.8, 2.5, 0.09],
      [2.8, 2.5, 0.09],
    ],
    tables: [
      [-2, 4.3, 2],
      [2, 4.3, 2],
    ],
    service: { x: 0, z: 2.05, offer: 'gelato' },
    keeper: [0, 0.35],
  },
  house: {
    halfWidth: 5,
    halfDepth: 4.5,
    height: 5.6,
    walls: [[0, -0.7, 4.6, 3.7]],
    posts: [
      [-4.4, 4.2, 0.16],
      [-1.5, 4.2, 0.16],
      [1.5, 4.2, 0.16],
      [4.4, 4.2, 0.16],
    ],
    tables: [],
  },
  villa: {
    halfWidth: 5.6,
    halfDepth: 4.6,
    height: 8.2,
    walls: [[0, -0.5, 5.2, 3.9]],
    posts: [
      [-5, 4.3, 0.18],
      [0, 4.3, 0.18],
      [5, 4.3, 0.18],
    ],
    tables: [],
  },
  cottage: {
    halfWidth: 3.6,
    halfDepth: 3.7,
    height: 5,
    walls: [[0, -0.6, 3.2, 2.9]],
    posts: [
      [-3, 3.4, 0.13],
      [3, 3.4, 0.13],
    ],
    tables: [],
  },
  gate: {
    halfWidth: 3.6,
    halfDepth: 0.8,
    height: 5,
    walls: [
      [-2.45, 0, 0.85, 0.55],
      [2.45, 0, 0.85, 0.55],
    ],
    posts: [],
    tables: [],
  },
  cart: {
    halfWidth: 1.2,
    halfDepth: 0.7,
    height: 2.6,
    walls: [[0, 0, 1, 0.45]],
    posts: [],
    tables: [],
    service: { x: 0, z: 1.1, offer: 'coconut' },
    keeper: [0, -0.85],
  },
  lamp: { halfWidth: 0.25, halfDepth: 0.25, height: 4, walls: [], posts: [[0, 0, 0.12]], tables: [] },
  bench: { halfWidth: 1, halfDepth: 0.35, height: 0.9, walls: [[0, -0.14, 0.95, 0.12]], posts: [], tables: [] },
};
