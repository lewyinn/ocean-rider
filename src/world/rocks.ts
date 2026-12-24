import {
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
  type BufferGeometry,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRandom } from '../core/random';
import { BOULDERS } from './beachLayout';
import { gridGeometry } from './PropBuilder';
import { createRockMaterial } from './rockMaterial';
import { noise } from './terrainShape';

interface SeaStack {
  x: number;
  z: number;
  height: number;
  radius: number;
}

type StackGroup = readonly [x: number, z: number, height: number, count: number];

const BOULDER_VARIANTS = 4;
const BOULDER_DETAIL = 5;
const BOULDER_CUTS = 13;
const BOULDER_FLATNESS = 0.78;
const BOULDER_LOOK = { grain: 2.4, tide: 0.7 };
const STACK_LOOK = { grain: 0.16, tide: 5 };
const STACK_SHAPE = { around: 44, up: 26, foot: -8, shoulder: 0.8 };
const UP = new Vector3(0, 1, 0);

const STACK_GROUPS: readonly StackGroup[] = [
  [-2720, -330, 46, 3],
  [-2150, -1180, 62, 3],
  [-1420, -1020, 40, 2],
  [-560, -1320, 74, 4],
  [640, -1010, 38, 2],
  [1360, -1090, 70, 4],
  [2260, -1220, 54, 3],
  [2740, -290, 50, 3],
];

function cutBoulder(seed: number): BufferGeometry {
  const random = createRandom(seed);
  const cuts = Array.from({ length: BOULDER_CUTS }, () => ({
    facing: new Vector3(random() - 0.5, random() - 0.4, random() - 0.5).normalize(),
    depth: 0.52 + random() * 0.3,
  }));
  const ball = new IcosahedronGeometry(1, BOULDER_DETAIL);
  ball.deleteAttribute('normal');
  ball.deleteAttribute('uv');
  const geometry = mergeVertices(ball);
  const position = geometry.getAttribute('position');
  const point = new Vector3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    for (const { facing, depth } of cuts) {
      point.addScaledVector(facing, -Math.max(0, point.dot(facing) - depth) * 0.92);
    }
    point.multiplyScalar(1.12 + 0.06 * (noise(point.x * 2.6 + seed, point.z * 2.6 + point.y * 1.9) - 0.5));
    position.setXYZ(i, point.x, point.y * BOULDER_FLATNESS, point.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function createBoulders(): InstancedMesh[] {
  const material = createRockMaterial(BOULDER_LOOK.grain, BOULDER_LOOK.tide);
  const turn = new Quaternion();
  const matrix = new Matrix4();
  return Array.from({ length: BOULDER_VARIANTS }, (_, variant) => {
    const boulders = BOULDERS.filter(({ variation }) => Math.floor(variation * BOULDER_VARIANTS) === variant);
    const mesh = new InstancedMesh(cutBoulder(variant + 11), material, boulders.length);
    boulders.forEach(({ x, y, z, yaw, radius }, index) => {
      turn.setFromAxisAngle(UP, yaw);
      mesh.setMatrixAt(index, matrix.compose(new Vector3(x, y, z), turn, new Vector3(radius, radius, radius)));
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    return mesh;
  });
}

function planStacks(): SeaStack[] {
  const random = createRandom(64);
  return STACK_GROUPS.flatMap(([x, z, height, count]) =>
    Array.from({ length: count }, (_, index) => {
      const share = index === 0 ? 1 : 0.24 + random() * 0.42;
      const distance = index === 0 ? 0 : height * (0.7 + random() * 0.9);
      const angle = random() * Math.PI * 2;
      return {
        x: x + Math.cos(angle) * distance * 1.5,
        z: z + Math.sin(angle) * distance,
        height: height * share,
        radius: height * share * (0.34 + random() * 0.2),
      };
    }),
  );
}

function carveStack({ x, z, height, radius }: SeaStack): BufferGeometry {
  const { around, foot, shoulder, up } = STACK_SHAPE;
  return gridGeometry(around, up, (u, v, out) => {
    const angle = -u * Math.PI * 2;
    const rise = Math.min(1, v / shoulder);
    const closing = Math.max(0, (v - shoulder) / (1 - shoulder));
    const towardX = Math.cos(angle);
    const towardZ = Math.sin(angle);
    const buttress = noise(towardX * 2.2 + x, towardZ * 2.2 + z);
    const ledge = noise(rise * 9 + x, buttress * 3);
    const chip = noise(towardX * 6 + rise * 7 + z, towardZ * 6 - rise * 5);
    const waist = 1.12 - 0.42 * rise + 0.2 * (1 - rise) ** 4;
    const reach = radius * waist * (0.62 + 0.62 * buttress + 0.16 * ledge + 0.16 * chip) * Math.sqrt(1 - closing ** 2);
    const top = height * (0.84 + 0.16 * buttress + 0.12 * closing);
    out.set(x + towardX * reach, foot + rise * (top - foot), z + towardZ * reach);
  });
}

function createStacks(): Mesh {
  const geometry = mergeGeometries(planStacks().map(carveStack));
  const mesh = new Mesh(geometry, createRockMaterial(STACK_LOOK.grain, STACK_LOOK.tide));
  mesh.frustumCulled = false;
  return mesh;
}

export function createRocks(): Group {
  const group = new Group();
  group.add(createStacks(), ...createBoulders());
  return group;
}
