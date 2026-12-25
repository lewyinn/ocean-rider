import type { BufferGeometry } from 'three';
import { floorHeight, shoreline } from '../terrainShape';
import { FRONT_LINE, LANE_END, LANE_HALF_WIDTH, LANES, PROMENADE, TOWN_END } from '../townLayout';
import { FINISH } from './finishes';
import { MasonryBuilder, type Finish } from './MasonryBuilder';

const STEP = 6;
const STRETCH = 480;
const RISE = 0.03;
const CURB = { width: 0.32, rise: 0.07 };

interface Strip {
  from: number;
  to: number;
  rise: number;
  finish: Finish;
}

const STRIPS: readonly Strip[] = [
  { from: PROMENADE.from, to: FRONT_LINE + 0.3, rise: RISE, finish: FINISH.floorTiles },
  { from: PROMENADE.from - CURB.width, to: PROMENADE.from, rise: CURB.rise, finish: FINISH.stone },
  { from: PROMENADE.to, to: PROMENADE.to + CURB.width / 2, rise: CURB.rise, finish: FINISH.stone },
];

function layAlongShore(builder: MasonryBuilder, start: number, { finish, from, rise, to }: Strip): void {
  builder.sheet(
    STRETCH / STEP,
    1,
    [STRETCH, to - from],
    (u, v, out) => {
      const x = Math.min(TOWN_END, start + u * STRETCH);
      const z = shoreline(x) + to + (from - to) * v;
      out.set(x, floorHeight(x, z) + rise, z);
    },
    finish,
  );
}

function layLane(builder: MasonryBuilder, lane: number): void {
  const length = LANE_END - FRONT_LINE;
  builder.sheet(
    1,
    Math.round(length / STEP),
    [LANE_HALF_WIDTH * 2, length],
    (u, v, out) => {
      const x = lane + (u * 2 - 1) * LANE_HALF_WIDTH;
      const z = shoreline(lane) + LANE_END - v * length;
      out.set(x, floorHeight(x, z) + RISE, z);
    },
    FINISH.stone,
  );
}

export function buildPaving(): BufferGeometry[] {
  const count = Math.ceil((TOWN_END * 2) / STRETCH);
  return Array.from({ length: count }, (_, index) => {
    const start = -TOWN_END + index * STRETCH;
    const builder = new MasonryBuilder();
    for (const strip of STRIPS) layAlongShore(builder, start, strip);
    for (const lane of LANES) {
      if (lane >= start && lane < start + STRETCH) layLane(builder, lane);
    }
    return builder.build();
  });
}
