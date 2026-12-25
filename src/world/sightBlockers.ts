import type { Vector3 } from 'three';
import { BOULDERS, PALMS, PROPS, type PropKind } from './beachLayout';
import { PLANS, type StructureKind } from './structurePlans';
import { STRUCTURES } from './townLayout';

interface Box {
  x: number;
  y: number;
  z: number;
  halfWidth: number;
  halfHeight: number;
  halfDepth: number;
}

interface Blocker extends Box {
  cos: number;
  sin: number;
}

const NEARBY = 30;
const LENS_MARGIN = 0.35;
const PALM_TRUNK = { halfWidth: 0.24, halfHeight: 2 };
const WALL_HEIGHT = 2.75;
const ROOF_FILL = 0.8;
const ROOFED: readonly StructureKind[] = [
  'restaurant',
  'beachClub',
  'cafe',
  'surfShop',
  'gelateria',
  'house',
  'villa',
  'cottage',
];

const BOXES: Partial<Record<PropKind, readonly Box[]>> = {
  bar: [
    { x: 0, y: 2.85, z: 0, halfWidth: 3.6, halfHeight: 0.5, halfDepth: 2.6 },
    { x: 0, y: 3.8, z: 0, halfWidth: 2.2, halfHeight: 0.6, halfDepth: 1.1 },
    { x: 0, y: 1.2, z: -1.55, halfWidth: 2.6, halfHeight: 1.2, halfDepth: 0.2 },
    { x: 0, y: 0.6, z: 1, halfWidth: 2.4, halfHeight: 0.72, halfDepth: 0.35 },
  ],
  umbrella: [{ x: 0, y: 2.32, z: 0, halfWidth: 1.4, halfHeight: 0.36, halfDepth: 1.4 }],
  rack: [{ x: 0, y: 0.95, z: 0.05, halfWidth: 1.45, halfHeight: 1, halfDepth: 0.35 }],
  jukung: [{ x: 0, y: 0.4, z: 0, halfWidth: 0.4, halfHeight: 0.5, halfDepth: 2.5 }],
};

function placeBox(box: Box, x: number, y: number, z: number, yaw: number): Blocker {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return {
    ...box,
    x: x + box.x * cos + box.z * sin,
    y: y + box.y,
    z: z - box.x * sin + box.z * cos,
    cos,
    sin,
  };
}

const PROP_BLOCKERS = PROPS.flatMap(({ kind, x, y, z, yaw }) =>
  (BOXES[kind] ?? []).map((box) => placeBox(box, x, y, z, yaw)),
);

const TRUNK_BLOCKERS = PALMS.map(({ x, y, z, yaw, scale }) => {
  const halfWidth = PALM_TRUNK.halfWidth * scale;
  const { halfHeight } = PALM_TRUNK;
  return placeBox({ x: 0, y: halfHeight, z: 0, halfWidth, halfHeight, halfDepth: halfWidth }, x, y, z, yaw);
});

const BOULDER_BLOCKERS = BOULDERS.map(({ x, y, z, yaw, radius }) => {
  const halfWidth = radius * 0.8;
  const halfHeight = radius * 0.65;
  return placeBox({ x: 0, y: 0, z: 0, halfWidth, halfHeight, halfDepth: halfWidth }, x, y, z, yaw);
});

function boxesOfBuilding(kind: StructureKind): Box[] {
  const { halfDepth, halfWidth, height, walls } = PLANS[kind];
  const wallTop = Math.min(height, WALL_HEIGHT);
  const sides = walls.map(([x, z, wallHalfWidth, wallHalfDepth]) => {
    return { x, y: wallTop / 2, z, halfWidth: wallHalfWidth, halfHeight: wallTop / 2, halfDepth: wallHalfDepth };
  });
  if (height < WALL_HEIGHT || !ROOFED.includes(kind)) return sides;
  const halfHeight = ((height - WALL_HEIGHT) / 2) * ROOF_FILL;
  const roof = { x: 0, y: WALL_HEIGHT + halfHeight, z: 0, halfWidth: halfWidth * ROOF_FILL, halfHeight };
  return [...sides, { ...roof, halfDepth: halfDepth * ROOF_FILL }];
}

const BUILDING_BLOCKERS = STRUCTURES.flatMap(({ kind, x, y, yaw, z }) =>
  boxesOfBuilding(kind).map((box) => placeBox(box, x, y, z, yaw)),
);

const columns = new Map<number, Blocker[]>();
for (const blocker of [...PROP_BLOCKERS, ...TRUNK_BLOCKERS, ...BOULDER_BLOCKERS, ...BUILDING_BLOCKERS]) {
  const column = Math.floor(blocker.x / NEARBY);
  const blockers = columns.get(column) ?? [];
  blockers.push(blocker);
  columns.set(column, blockers);
}

function blockersNear(x: number): Blocker[] {
  const column = Math.floor(x / NEARBY);
  return [column - 1, column, column + 1].flatMap((near) => columns.get(near) ?? []);
}

function entryShare(blocker: Blocker, from: Vector3, to: Vector3): number {
  const { cos, sin } = blocker;
  const startX = from.x - blocker.x;
  const startZ = from.z - blocker.z;
  const alongX = to.x - from.x;
  const alongZ = to.z - from.z;
  const slabs = [
    [startX * cos - startZ * sin, alongX * cos - alongZ * sin, blocker.halfWidth],
    [from.y - blocker.y, to.y - from.y, blocker.halfHeight],
    [startX * sin + startZ * cos, alongX * sin + alongZ * cos, blocker.halfDepth],
  ];
  let enter = 0;
  let leave = 1;
  for (const [start, along, half] of slabs) {
    const speed = Math.abs(along) < 1e-6 ? 1e-6 : along;
    const near = (-Math.sign(speed) * half - start) / speed;
    const far = (Math.sign(speed) * half - start) / speed;
    enter = Math.max(enter, near);
    leave = Math.min(leave, far);
  }
  return enter > 0 && enter < leave ? enter : Infinity;
}

export function distanceToBlocker(from: Vector3, to: Vector3): number {
  let share = Infinity;
  for (const blocker of blockersNear(from.x)) {
    if (Math.abs(blocker.z - from.z) < NEARBY) share = Math.min(share, entryShare(blocker, from, to));
  }
  return share === Infinity ? Infinity : share * from.distanceTo(to) - LENS_MARGIN;
}
