import { createRandom } from '../core/random';
import { placeLocally, type Seat, type Service, type Solid, type StandingPlace, type Wall } from './places';
import { CHAIR, PLANS, TABLE, type StructureKind } from './structurePlans';
import { COAST_REACH, floorHeight, shoreline } from './terrainShape';

export interface Structure extends StandingPlace {
  kind: StructureKind;
  variation: number;
  name: string;
}

export interface Eatery {
  offer: Service['offer'];
  keeper: StandingPlace;
  pickUp: StandingPlace;
  tables: StandingPlace[];
}

type Random = () => number;

export const PROMENADE = { from: 60, to: 64.6 };
export const LANE_HALF_WIDTH = 2.2;

export const LANE_END = 142;
export const TOWN_END = COAST_REACH - 25;
export const FRONT_LINE = 67.6;

const TO_SEA = Math.PI;
const BUILDINGS_PER_LANE = 5;
const LANE_ROOM = 8.5;
const GATE_INLAND = 66.4;
const FRONTAGE: readonly StructureKind[] = [
  'restaurant',
  'surfShop',
  'house',
  'cafe',
  'beachClub',
  'gelateria',
  'villa',
  'restaurant',
  'cottage',
  'cafe',
  'surfShop',
  'beachClub',
  'house',
  'gelateria',
];
const BACK_ROWS = [
  { inland: 90, wander: 1.5, gap: 5, density: 0.92 },
  { inland: 108, wander: 2, gap: 7, density: 0.84 },
  { inland: 127, wander: 3.5, gap: 10, density: 0.72 },
];
const HOMES: readonly StructureKind[] = ['house', 'villa', 'cottage', 'house'];
const BACK_ROW_TURNS = [0, TO_SEA, Math.PI / 2, -Math.PI / 2];
const HILL_HOMES = { count: 150, nearest: 165, depth: 380, steepest: 1.6 };
const LAMPS = { inland: 65.1, gap: 19 };
const BENCHES = { inland: 59.4, gap: 38 };
const CARTS = { inland: 58.6, gap: 118 };
const GUEST_SHARE = 0.58;

const NAMES: Partial<Record<StructureKind, readonly string[]>> = {
  restaurant: ['Warung Bu Made', 'Ikan Bakar Segara', 'Warung Ombak', 'Dapur Pesisir'],
  beachClub: ['Sunset Point', 'Pondok Senja', 'Barrel Beach Club'],
  cafe: ['Kopi Pantai', 'Kopi Karang', 'Mentari Coffee'],
  surfShop: ['Ocean Rider Surf', 'Point Break Boards', 'Swell Surf Shop'],
  gelateria: ['Gelato Manis', 'Es Krim Kelapa'],
  cart: ['Kelapa Muda'],
};

function pick<T>(options: readonly T[], random: Random): T {
  return options[Math.floor(random() * options.length)];
}

function structureAt(kind: StructureKind, x: number, inland: number, yaw: number, random: Random): Structure {
  const z = shoreline(x) + inland;
  return { kind, x, y: floorHeight(x, z), z, yaw, variation: random(), name: pick(NAMES[kind] ?? [''], random) };
}

function buildFrontRow(random: Random): { structures: Structure[]; lanes: number[] } {
  const structures: Structure[] = [];
  const lanes: number[] = [];
  let edge = -TOWN_END;
  for (let index = 0; edge < TOWN_END; index++) {
    const kind = FRONTAGE[(index + Math.floor(index / FRONTAGE.length) * 3) % FRONTAGE.length];
    const { halfDepth, halfWidth } = PLANS[kind];
    structures.push(structureAt(kind, edge + halfWidth, FRONT_LINE + halfDepth, TO_SEA, random));
    edge += 2 * halfWidth + 1.8 + random() * 3;
    if (index % BUILDINGS_PER_LANE !== BUILDINGS_PER_LANE - 1) continue;
    const lane = edge + LANE_ROOM / 2 - 1;
    lanes.push(lane);
    structures.push(structureAt('gate', lane, GATE_INLAND, TO_SEA, random));
    edge += LANE_ROOM;
  }
  return { structures, lanes };
}

function halfWidthOnMap(kind: StructureKind, yaw: number): number {
  const { halfDepth, halfWidth } = PLANS[kind];
  return Math.abs(Math.cos(yaw)) > 0.5 ? halfWidth : halfDepth;
}

function buildBackRows(lanes: readonly number[], random: Random): Structure[] {
  return BACK_ROWS.flatMap(({ density, gap, inland, wander }) => {
    const row: Structure[] = [];
    let edge = -TOWN_END;
    while (edge < TOWN_END) {
      const kind = pick(HOMES, random);
      const yaw = pick(BACK_ROW_TURNS, random);
      const half = halfWidthOnMap(kind, yaw);
      const x = edge + half;
      const isInLane = lanes.some((lane) => Math.abs(lane - x) < half + LANE_HALF_WIDTH + 0.6);
      const isBuilt = !isInLane && random() < density;
      if (isBuilt) row.push(structureAt(kind, x, inland + (random() - 0.5) * 2 * wander, yaw, random));
      edge += isInLane ? 2 : 2 * half + gap * (0.5 + random());
    }
    return row;
  });
}

function buildHillHomes(random: Random): Structure[] {
  const homes: Structure[] = [];
  while (homes.length < HILL_HOMES.count) {
    const x = (random() - 0.5) * 2 * COAST_REACH;
    const inland = HILL_HOMES.nearest + HILL_HOMES.depth * random() ** 1.6;
    const home = structureAt(pick(HOMES, random), x, inland, pick(BACK_ROW_TURNS, random), random);
    const drop = home.y - floorHeight(x, home.z - PLANS[home.kind].halfDepth);
    if (Math.abs(drop) < HILL_HOMES.steepest) homes.push(home);
  }
  return homes;
}

function lineUp(kind: StructureKind, inland: number, gap: number, yaw: number, random: Random): Structure[] {
  const count = Math.floor((2 * TOWN_END) / gap);
  return Array.from({ length: count }, (_, index) => {
    return structureAt(kind, -TOWN_END + (index + 0.5) * gap, inland, yaw, random);
  });
}

function buildTown(): { structures: Structure[]; lanes: number[] } {
  const random = createRandom(2718);
  const front = buildFrontRow(random);
  const structures = [
    ...front.structures,
    ...buildBackRows(front.lanes, random),
    ...buildHillHomes(random),
    ...lineUp('lamp', LAMPS.inland, LAMPS.gap, TO_SEA, random),
    ...lineUp('bench', BENCHES.inland, BENCHES.gap, TO_SEA, random),
    ...lineUp('cart', CARTS.inland, CARTS.gap, 0, random),
  ];
  return { structures, lanes: front.lanes };
}

function wallsOf(structure: Structure): Wall[] {
  const isTurned = Math.abs(Math.sin(structure.yaw)) > 0.5;
  return PLANS[structure.kind].walls.map(([x, z, halfWidth, halfDepth]) => ({
    ...placeLocally(structure, x, z),
    halfWidth: isTurned ? halfDepth : halfWidth,
    halfDepth: isTurned ? halfWidth : halfDepth,
  }));
}

function chairsAround(structure: Structure, random: Random): Seat[] {
  return PLANS[structure.kind].tables.flatMap(([x, z, count, turn = 0]) => {
    const isOccupied = random() < GUEST_SHARE;
    return Array.from({ length: count }, (_, index) => {
      const side = turn + (index / count) * Math.PI * 2 + Math.PI / 2;
      const chairX = x + Math.sin(side) * CHAIR.distance;
      const chairZ = z + Math.cos(side) * CHAIR.distance;
      const at = placeLocally(structure, chairX, chairZ);
      const hasGuest = isOccupied && (index < 2 || random() < 0.4);
      return { ...at, y: structure.y, yaw: structure.yaw + side + Math.PI, posture: 'chair' as const, hasGuest };
    });
  });
}

function solidsOf(structure: Structure): Solid[] {
  const { posts, tables } = PLANS[structure.kind];
  const placed = [...posts, ...tables.map(([x, z]) => [x, z, TABLE.radius] as const)];
  return placed.map(([x, z, radius]) => ({ ...placeLocally(structure, x, z), radius }));
}

function serviceOf(structure: Structure): Service[] {
  const { service } = PLANS[structure.kind];
  if (!service) return [];
  const at = placeLocally(structure, service.x, service.z);
  return [{ ...at, y: structure.y, offer: service.offer, name: structure.name }];
}

function placeIn(structure: Structure, x: number, z: number, turn = 0): StandingPlace {
  return { ...placeLocally(structure, x, z), y: structure.y, yaw: structure.yaw + turn };
}

function eateryOf(structure: Structure): Eatery[] {
  const { keeper, service, tables } = PLANS[structure.kind];
  if (!keeper || !service) return [];
  return [
    {
      offer: service.offer,
      keeper: placeIn(structure, keeper[0], keeper[1]),
      pickUp: placeIn(structure, service.x - 1.3, service.z, Math.PI),
      tables: tables.map(([x, z]) => placeIn(structure, x, z)),
    },
  ];
}

const TOWN = buildTown();
const guestRandom = createRandom(905);

export const STRUCTURES: readonly Structure[] = TOWN.structures;
export const LANES: readonly number[] = TOWN.lanes;
export const TOWN_WALLS: readonly Wall[] = STRUCTURES.flatMap(wallsOf);
export const TOWN_SOLIDS: readonly Solid[] = STRUCTURES.flatMap(solidsOf);
export const SERVICES: readonly Service[] = STRUCTURES.flatMap(serviceOf);
export const EATERIES: readonly Eatery[] = STRUCTURES.flatMap(eateryOf);
export const TOWN_SEATS: readonly Seat[] = [
  ...STRUCTURES.flatMap((structure) => chairsAround(structure, guestRandom)),
  ...STRUCTURES.filter(({ kind }) => kind === 'bench').flatMap((bench) =>
    [-0.45, 0.45].map((side) => ({
      ...placeIn(bench, side, 0.05),
      posture: 'log' as const,
      hasGuest: guestRandom() < 0.3,
    })),
  ),
];

const FOOTPRINT_COLUMN = 40;
const footprints = new Map<number, Structure[]>();
for (const structure of STRUCTURES) {
  const column = Math.floor(structure.x / FOOTPRINT_COLUMN);
  footprints.set(column, [...(footprints.get(column) ?? []), structure]);
}

export function isBuiltOn(x: number, z: number, margin: number): boolean {
  const column = Math.floor(x / FOOTPRINT_COLUMN);
  const nearby = [-1, 0, 1].flatMap((offset) => footprints.get(column + offset) ?? []);
  return nearby.some(({ kind, x: centreX, yaw, z: centreZ }) => {
    const { halfDepth, halfWidth } = PLANS[kind];
    const isTurned = Math.abs(Math.sin(yaw)) > 0.5;
    const reachX = (isTurned ? halfDepth : halfWidth) + margin;
    const reachZ = (isTurned ? halfWidth : halfDepth) + margin;
    return Math.abs(centreX - x) < reachX && Math.abs(centreZ - z) < reachZ;
  });
}

export function isOnPavement(x: number, inland: number, margin: number): boolean {
  if (inland > PROMENADE.from - margin && inland < FRONT_LINE + margin) return true;
  const isBesideLanes = inland > PROMENADE.to && inland < LANE_END;
  return isBesideLanes && LANES.some((lane) => Math.abs(lane - x) < LANE_HALF_WIDTH + margin);
}
