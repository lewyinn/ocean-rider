import { clamp } from '../core/math';
import { SOLIDS } from './beachLayout';
import type { Solid, Wall } from './places';
import { TOWN_SOLIDS, TOWN_WALLS } from './townLayout';

export interface Push {
  outX: number;
  outZ: number;
  distance: number;
}

interface Obstacles {
  solids: Solid[];
  walls: Wall[];
}

const COLUMN_WIDTH = 6;
const BODY_REACH = 1.9;
const NOTHING: Obstacles = { solids: [], walls: [] };

const columns = new Map<number, Obstacles>();

function register(x: number, reach: number, add: (obstacles: Obstacles) => void): void {
  const first = Math.floor((x - reach - BODY_REACH) / COLUMN_WIDTH);
  const last = Math.floor((x + reach + BODY_REACH) / COLUMN_WIDTH);
  for (let column = first; column <= last; column++) {
    const obstacles = columns.get(column) ?? { solids: [], walls: [] };
    add(obstacles);
    columns.set(column, obstacles);
  }
}

for (const solid of [...SOLIDS, ...TOWN_SOLIDS]) register(solid.x, solid.radius, ({ solids }) => solids.push(solid));
for (const wall of TOWN_WALLS) register(wall.x, wall.halfWidth, ({ walls }) => walls.push(wall));

export function obstaclesNear(x: number): Readonly<Obstacles> {
  return columns.get(Math.floor(x / COLUMN_WIDTH)) ?? NOTHING;
}

export function pushFromSolid(solid: Solid, x: number, z: number, radius: number): Push | null {
  const offsetX = x - solid.x;
  const offsetZ = z - solid.z;
  const distance = Math.hypot(offsetX, offsetZ);
  const reach = solid.radius + radius;
  if (distance >= reach || distance === 0) return null;
  return { outX: offsetX / distance, outZ: offsetZ / distance, distance: reach - distance };
}

export function pushFromWall(wall: Wall, x: number, z: number, radius: number): Push | null {
  const offsetX = x - wall.x;
  const offsetZ = z - wall.z;
  const roomX = wall.halfWidth + radius - Math.abs(offsetX);
  const roomZ = wall.halfDepth + radius - Math.abs(offsetZ);
  if (roomX <= 0 || roomZ <= 0) return null;
  const cornerX = offsetX - clamp(offsetX, -wall.halfWidth, wall.halfWidth);
  const cornerZ = offsetZ - clamp(offsetZ, -wall.halfDepth, wall.halfDepth);
  const corner = Math.hypot(cornerX, cornerZ);
  if (corner > radius) return null;
  if (cornerX !== 0 && cornerZ !== 0) {
    return { outX: cornerX / corner, outZ: cornerZ / corner, distance: radius - corner };
  }
  if (roomX < roomZ) return { outX: Math.sign(offsetX), outZ: 0, distance: roomX };
  return { outX: 0, outZ: Math.sign(offsetZ), distance: roomZ };
}
