import { PLANS, type StructureKind } from '../structurePlans';
import { FINISH } from './finishes';
import type { Finish, MasonryBuilder } from './MasonryBuilder';

type Draw = (builder: MasonryBuilder) => void;

export interface StructureParts {
  shell: Draw;
  trim?: Draw;
  furnishing?: Draw;
}

export function floorSlab(
  builder: MasonryBuilder,
  halfWidth: number,
  halfDepth: number,
  finish: Finish,
  depth = 0.3,
): void {
  builder.box([halfWidth * 2, depth, halfDepth * 2], [0, 0.025 - depth / 2, 0], finish);
}

export function standingWalls(builder: MasonryBuilder, kind: StructureKind, count: number, height: number): void {
  for (const [x, z, halfWidth, halfDepth] of PLANS[kind].walls.slice(0, count)) {
    builder.box([halfWidth * 2, height, halfDepth * 2], [x, height / 2, z], FINISH.wall);
  }
}

export function carvedPosts(builder: MasonryBuilder, kind: StructureKind, height: number): void {
  for (const [x, z] of PLANS[kind].posts) {
    builder.box([0.34, 0.36, 0.34], [x, 0.18, z], FINISH.stone);
    builder.box([0.17, height - 0.3, 0.17], [x, 0.3 + (height - 0.3) / 2, z], FINISH.darkWood);
    builder.box([0.26, 0.1, 0.26], [x, 0.42, z], FINISH.gold);
    builder.box([0.9, 0.14, 0.16], [x, height - 0.16, z], FINISH.darkWood);
  }
}

export function bambooPosts(builder: MasonryBuilder, kind: StructureKind, height: number): void {
  for (const [x, z] of PLANS[kind].posts) {
    for (const [side, along] of [
      [-0.07, 0],
      [0.07, 0.03],
      [0, -0.09],
    ]) {
      builder.beam([x + side, 0, z + along], [x + side, height, z + along], 0.065, FINISH.bamboo, 7, 0.055);
    }
    builder.beam([x, 0.02, z], [x, 0.24, z], 0.22, FINISH.stone, 8, 0.19);
    builder.beam([x, 1.2, z], [x, 1.3, z], 0.15, FINISH.thatchRidge, 8);
  }
}

export function columns(builder: MasonryBuilder, kind: StructureKind, height: number, finish: Finish): void {
  for (const [x, z, radius] of PLANS[kind].posts) {
    builder.beam([x, 0, z], [x, height, z], radius, finish, 12, radius * 0.88);
    builder.box([radius * 2.7, 0.24, radius * 2.7], [x, 0.12, z], FINISH.stone);
    builder.box([radius * 2.6, 0.14, radius * 2.6], [x, height - 0.07, z], FINISH.trim);
  }
}

export function railing(
  builder: MasonryBuilder,
  from: readonly [x: number, z: number],
  to: readonly [x: number, z: number],
  y: number,
  finish: Finish,
): void {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const steps = Math.max(2, Math.round(length / 0.34));
  builder.beam([from[0], y + 0.95, from[1]], [to[0], y + 0.95, to[1]], 0.05, finish, 6);
  builder.beam([from[0], y + 0.12, from[1]], [to[0], y + 0.12, to[1]], 0.035, finish, 5);
  for (let step = 0; step <= steps; step++) {
    const share = step / steps;
    const x = from[0] + (to[0] - from[0]) * share;
    const z = from[1] + (to[1] - from[1]) * share;
    builder.beam([x, y, z], [x, y + 0.95, z], 0.024, finish, 5);
  }
}

export function lightString(
  builder: MasonryBuilder,
  from: readonly [x: number, z: number],
  to: readonly [x: number, z: number],
  y: number,
  bulbs: number,
): void {
  for (let bulb = 0; bulb < bulbs; bulb++) {
    const share = (bulb + 0.5) / bulbs;
    const swag = 0.16 * Math.abs(Math.sin(share * Math.PI * 3));
    const x = from[0] + (to[0] - from[0]) * share;
    const z = from[1] + (to[1] - from[1]) * share;
    builder.ball([x, y - 0.1 - swag, z], [0.05, 0.065, 0.05], FINISH.bulb, 5);
  }
}
