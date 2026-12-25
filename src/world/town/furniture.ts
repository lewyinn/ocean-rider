import { createRandom } from '../../core/random';
import type { Triple } from '../PropBuilder';
import { CHAIR, TABLE, type TablePlan } from '../structurePlans';
import { colored, FINISH } from './finishes';
import type { Finish, MasonryBuilder } from './MasonryBuilder';

const BOTTLES = [0x3f7f55, 0xb5432f, 0xe2b04a, 0x7a4a2a, 0x4f8fa8, 0xf0e6d2].map(colored);
const BOARD_COLORS = [0xf2684a, 0x2f9fb0, 0xf6c64f, 0xf4efe4, 0x5a7fd0, 0x58b07c].map(colored);
const LEAF_COUNT = 19;
const SPRIG_COUNT = 240;
const FLOWER_SHARE = 0.4;

function chair(builder: MasonryBuilder): void {
  const { seat } = CHAIR;
  builder.box([0.44, 0.05, 0.42], [0, seat - 0.03, 0], FINISH.accent);
  builder.box([0.42, 0.13, 0.03], [0, seat + 0.42, -0.24], FINISH.accent, [-0.14, 0, 0]);
  builder.box([0.42, 0.09, 0.03], [0, seat + 0.22, -0.215], FINISH.accent, [-0.14, 0, 0]);
  for (const side of [-0.19, 0.19]) {
    builder.box([0.04, seat, 0.04], [side, seat / 2, 0.18], FINISH.darkWood);
    builder.box([0.04, seat + 0.52, 0.04], [side, seat / 2 + 0.26, -0.2], FINISH.darkWood, [-0.06, 0, 0]);
  }
}

export function tableSet(builder: MasonryBuilder, [x, z, chairs, turn = 0]: TablePlan): void {
  builder.within([x, 0, z], 0, () => {
    const { height, radius } = TABLE;
    builder.beam([0, height - 0.04, 0], [0, height, 0], radius, FINISH.warmWood, 16);
    builder.beam([0, 0.03, 0], [0, height - 0.04, 0], 0.045, FINISH.darkWood, 6);
    builder.beam([0, 0.02, 0], [0, 0.06, 0], 0.24, FINISH.darkWood, 10);
    builder.beam([0.06, height, 0.05], [0.06, height + 0.12, 0.05], 0.04, FINISH.bulb, 6);
    builder.beam([-0.12, height, -0.06], [-0.12, height + 0.02, -0.06], 0.1, FINISH.cream, 10);
    for (let index = 0; index < chairs; index++) {
      const side = turn + (index / chairs) * Math.PI * 2 + Math.PI / 2;
      const at = [Math.sin(side) * CHAIR.distance, 0, Math.cos(side) * CHAIR.distance] as const;
      builder.within(at, side + Math.PI, () => chair(builder));
    }
  });
}

export function counter(
  builder: MasonryBuilder,
  x: number,
  z: number,
  halfWidth: number,
  halfDepth: number,
  front: Finish,
): void {
  builder.box([halfWidth * 2, 1, halfDepth * 2], [x, 0.5, z], front);
  builder.box([halfWidth * 2 + 0.16, 0.06, halfDepth * 2 + 0.16], [x, 1.03, z], FINISH.warmWood);
}

export function shelves(builder: MasonryBuilder, x: number, z: number, width: number): void {
  const random = createRandom(Math.round(width * 100));
  for (const y of [1.35, 1.8, 2.25]) {
    builder.box([width, 0.04, 0.26], [x, y, z], FINISH.darkWood);
    for (let along = -width / 2 + 0.12; along < width / 2 - 0.1; along += 0.16 + random() * 0.14) {
      const height = 0.14 + random() * 0.18;
      const radius = 0.03 + random() * 0.025;
      const finish = BOTTLES[Math.floor(random() * BOTTLES.length)];
      builder.beam([x + along, y + 0.02, z], [x + along, y + 0.02 + height, z], radius, finish, 6, radius * 0.6);
    }
  }
}

export function menuBoard(builder: MasonryBuilder, x: number, y: number, z: number): void {
  builder.box([1.1, 0.72, 0.05], [x, y, z], FINISH.warmWood);
  builder.box([1, 0.62, 0.06], [x, y, z + 0.01], FINISH.chalkboard);
  for (let line = 0; line < 4; line++) {
    builder.box([0.5 + 0.1 * (line % 3), 0.025, 0.07], [x - 0.12, y + 0.2 - line * 0.13, z + 0.01], FINISH.cream);
  }
}

export function hangingLantern(builder: MasonryBuilder, x: number, y: number, z: number, drop: number): void {
  builder.beam([x, y, z], [x, y + drop, z], 0.008, FINISH.metal, 4);
  builder.ball([x, y - 0.12, z], [0.19, 0.17, 0.19], FINISH.lantern, 9);
}

function leaf(builder: MasonryBuilder, angle: number, size: number, base: number, finish: Finish): void {
  const width = size * 0.075;
  const [outX, outZ] = [Math.cos(angle), Math.sin(angle)];
  builder.sheet(
    2,
    4,
    [width * 2, size],
    (u, v, out) => {
      const reach = size * (0.12 + 0.62 * v * v);
      const across = (u - 0.5) * 2 * width * Math.sin(Math.PI * (0.14 + 0.84 * v));
      const y = base + size * (v * 1.05 - 0.5 * v * v * v) - Math.abs(u - 0.5) * width * 0.6;
      out.set(outX * reach - outZ * across, y, outZ * reach + outX * across);
    },
    finish,
  );
}

export function pottedPlant(builder: MasonryBuilder, x: number, z: number, size: number): void {
  const pot = 0.42 * size;
  builder.within([x, 0, z], x + z, () => {
    builder.beam([0, 0, 0], [0, pot, 0], pot * 0.42, FINISH.terracotta, 10, pot * 0.6);
    for (let index = 0; index < LEAF_COUNT; index++) {
      const length = size * (0.8 + 0.3 * ((index * 7) % 5) * 0.25);
      leaf(builder, index * 2.4, length, pot, index % 3 ? FINISH.leaves : FINISH.darkLeaves);
    }
  });
}

function sprig(random: () => number, size: number): Triple[] {
  const angle = random() * Math.PI * 2;
  const rise = random();
  const reach = size * (0.22 + 0.36 * Math.sqrt(random())) * Math.sqrt(1 - 0.75 * rise * rise);
  const [x, y, z] = [Math.cos(angle) * reach, size * (0.08 + 0.95 * rise), Math.sin(angle) * reach];
  const length = size * (0.12 + 0.08 * random());
  const lift = length * (0.2 + 0.7 * random());
  const turn = angle + (random() - 0.5) * 1.6;
  const [outX, outZ] = [Math.cos(turn) * length, Math.sin(turn) * length];
  return [
    [x, y, z],
    [x + outX * 0.5 - outZ * 0.45, y + lift * 0.6, z + outZ * 0.5 + outX * 0.45],
    [x + outX, y + lift * 0.8, z + outZ],
    [x + outX * 0.5 + outZ * 0.45, y + lift * 0.6, z + outZ * 0.5 - outX * 0.45],
  ];
}

export function flowerBush(builder: MasonryBuilder, x: number, z: number, size: number, flowers: Finish): void {
  const random = createRandom(Math.round(Math.abs(x * 31 + z * 17)) + 3);
  builder.within([x, 0, z], 0, () => {
    builder.ball([0, size * 0.45, 0], [size * 0.32, size * 0.4, size * 0.32], FINISH.shadedLeaves, 8);
    for (let index = 0; index < SPRIG_COUNT; index++) {
      const isFlower = random() < FLOWER_SHARE;
      const finish = isFlower ? flowers : index % 2 ? FINISH.leaves : FINISH.darkLeaves;
      builder.polygon(sprig(random, size), finish);
    }
  });
}

export function surfboard(builder: MasonryBuilder, x: number, z: number, lean: number, color: number): void {
  const finish = BOARD_COLORS[color % BOARD_COLORS.length];
  const height = 0.98;
  builder.within([x, 0, z], 0, () => {
    const geometryLean = Math.sin(lean) * height;
    builder.sheet(
      6,
      10,
      [0.5, 2],
      (u, v, out) => {
        const along = v * 2 - 1;
        const halfWidth = 0.27 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(along), 2.6)), 0.62);
        const rocker = 0.07 * along * along;
        const across = (u - 0.5) * 2;
        out.set(across * halfWidth, height * (1 + along) + 0.02, -geometryLean * along + rocker);
        out.z += 0.035 * (1 - across * across);
      },
      finish,
    );
  });
}
