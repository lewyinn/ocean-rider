import { Color, Vector3 } from 'three';
import { lerp } from '../core/math';
import { createRandom } from '../core/random';
import { LIGHT_POLE_HEIGHT, NET, SWING, type Prop, type PropKind } from './beachLayout';
import type { GroundPoint } from './places';
import { gridGeometry, PropBuilder, rgb, type Triple } from './PropBuilder';

type Random = () => number;
type BuildProp = (builder: PropBuilder, random: Random) => void;

const FULL_TURN = Math.PI * 2;
const BURIED = -0.4;

const BAMBOO = rgb(0xc9a45c);
const DARK_WOOD = rgb(0x6b4527);
const WARM_WOOD = rgb(0x9a6a3c);
const DRIFTWOOD = rgb(0xa88f72);
const ROPE = rgb(0xc8b68f);
const CREAM = rgb(0xf3e7cd);
const TERRACOTTA = rgb(0xc65a34);
const TEAL = rgb(0x1f7f86);
const SUNFLOWER = rgb(0xe9ad3d);
const NAVY = rgb(0x1d3f63);
const CORAL = rgb(0xe2725b);
const LEAF = rgb(0x5d7c33);
const STRAW = rgb(0xa98d58);
const STONE = rgb(0x6f6a64);
const EMBER = new Color(5, 1.2, 0.2);
const LAMP = new Color(7, 3.9, 1.5);
const LAMP_HALO = new Color(0.55, 0.28, 0.09);
const FIRE_HALO = new Color(0.9, 0.36, 0.08);
const FIRE_POOL = new Color(0.55, 0.22, 0.05);

const FABRICS = [TERRACOTTA, TEAL, SUNFLOWER, NAVY, CORAL] as const;

const pick = <T>(options: readonly T[], random: Random): T => options[Math.floor(random() * options.length)];
const mixed = (from: Color, to: Color, amount: number) => from.clone().lerp(to, amount);
const varied = (color: Color, random: Random, range = 0.2) =>
  color.clone().multiplyScalar(1 - range / 2 + random() * range);

interface Roof {
  halfWidth: number;
  halfDepth: number;
  eave: number;
  ridge: number;
  ridgeHalf: number;
}

const ROOF_TIERS = 7;
const STRANDS_PER_METRE = 13;

function roofSlope(roof: Roof, side: number): (across: number, up: number, out: Vector3) => void {
  const { halfWidth, halfDepth, eave, ridge, ridgeHalf } = roof;
  const isLongSide = side < 2;
  const sign = side % 2 === 0 ? 1 : -1;
  return (across, up, out) => {
    const height = eave + (ridge - eave) * Math.pow(up, 0.92);
    const width = sign * lerp(halfWidth, ridgeHalf, up);
    const depth = sign * halfDepth * (1 - up);
    if (isLongSide) out.set(across * width, height, depth);
    else out.set(width, height, -across * depth);
  };
}

function thatchRoof(builder: PropBuilder, roof: Roof, random: Random): void {
  const underside = mixed(STRAW, DARK_WOOD, 0.45);
  for (let side = 0; side < 4; side++) {
    const slope = roofSlope(roof, side);
    builder.add(
      gridGeometry(6, 4, (u, v, out) => slope(u * 2 - 1, v, out)),
      'thatch',
      underside,
    );
    const length = 2 * (side < 2 ? roof.halfWidth : roof.halfDepth);
    const strands = Math.round(length * STRANDS_PER_METRE);
    for (let tier = 0; tier < ROOF_TIERS; tier++) thatchTier(builder, slope, tier, strands, random);
  }
  builder.beam([-roof.ridgeHalf - 0.1, roof.ridge, 0], [roof.ridgeHalf + 0.1, roof.ridge, 0], 0.13, 'thatch', STRAW);
}

function thatchTier(
  builder: PropBuilder,
  slope: (across: number, up: number, out: Vector3) => void,
  tier: number,
  strands: number,
  random: Random,
): void {
  const low = tier / ROOF_TIERS;
  const high = Math.min(1, (tier + 1.5) / ROOF_TIERS);
  const drops = Array.from({ length: strands * 2 + 1 }, (_, index) => (index % 2 ? 0.02 : 0.1) + random() * 0.09);
  const tone = varied(STRAW, random, 0.3);
  const shadow = mixed(tone, DARK_WOOD, 0.55);
  const geometry = gridGeometry(strands * 2, 2, (u, v, out) => {
    slope(u * 2 - 1, low + (high - low) * v, out);
    const lift = 0.09 * (1 - v);
    out.y += lift;
    if (v === 0) out.y -= drops[Math.round(u * strands * 2)];
  });
  const position = geometry.getAttribute('position');
  let index = 0;
  builder.add(geometry, 'thatch', () => {
    const row = Math.floor(index / (position.count / 3));
    index++;
    return row === 0 ? shadow : tone;
  });
}

function bar(builder: PropBuilder, random: Random): void {
  builder.box([5.6, 0.5, 3.4], [0, 0, -0.2], 'wood', WARM_WOOD);
  for (const x of [-2.55, 0, 2.55]) {
    for (const z of [-1.65, 1.25]) {
      builder.beam([x, BURIED, z], [x, 2.75, z], 0.075, 'wood', BAMBOO);
    }
  }
  for (const z of [-1.65, 1.25]) builder.beam([-2.8, 2.68, z], [2.8, 2.68, z], 0.06, 'wood', BAMBOO);
  thatchRoof(builder, { halfWidth: 3.5, halfDepth: 2.5, eave: 2.5, ridge: 4.35, ridgeHalf: 1.25 }, random);
  barCounter(builder, random);
  barShelves(builder, random);
  for (const x of [-1.5, 0, 1.5]) hangingLamp(builder, [x, 2.15, 0.9]);
  for (const x of [-1.8, -0.6, 0.6, 1.8]) stool(builder, x, 1.95, random);
  builder.box([2.3, 0.52, 0.06], [0, 2.52, 2.62], 'sign', new Color(1, 1, 1), [-0.12, 0, 0]);
  builder.pool([0, 0.29, 1], 5.5, FIRE_POOL);
}

function barCounter(builder: PropBuilder, random: Random): void {
  for (let i = 0; i <= 44; i++) {
    const x = -2.2 + i * 0.1;
    builder.beam([x, 0.24, 1.02], [x, 1.2, 1.02], 0.048, 'wood', varied(BAMBOO, random, 0.35), 6);
  }
  builder.box([4.7, 0.07, 0.62], [0, 1.24, 0.98], 'wood', DARK_WOOD);
  coconutDrink(builder, [-1.2, 1.28, 1.05], random);
  coconutDrink(builder, [0.9, 1.28, 0.98], random);
  for (let i = 0; i < 3; i++) builder.ball([1.7 + i * 0.13, 1.35, 0.9], [0.07, 0.07, 0.07], 'plain', SUNFLOWER, 7);
}

function barShelves(builder: PropBuilder, random: Random): void {
  builder.box([5.1, 2, 0.05], [0, 1.25, -1.6], 'thatch', mixed(BAMBOO, DARK_WOOD, 0.35));
  for (const height of [1.15, 1.6, 2.05]) {
    builder.box([4.2, 0.045, 0.3], [0, height, -1.42], 'wood', DARK_WOOD);
    for (let i = 0; i < 17; i++) {
      if (random() < 0.18) continue;
      const x = -1.95 + i * 0.24 + random() * 0.06;
      bottle(builder, [x, height + 0.02, -1.42], random);
    }
  }
}

function bottle(builder: PropBuilder, [x, y, z]: Triple, random: Random): void {
  const color = varied(pick([LEAF, TEAL, TERRACOTTA, SUNFLOWER, CREAM], random), random, 0.4);
  const height = 0.16 + random() * 0.08;
  builder.beam([x, y, z], [x, y + height, z], 0.036, 'plain', color, 7);
  builder.beam([x, y + height, z], [x, y + height + 0.09, z], 0.03, 'plain', color, 7, 0.012);
}

function stool(builder: PropBuilder, x: number, z: number, random: Random): void {
  const wood = varied(WARM_WOOD, random);
  builder.beam([x, 0.72, z], [x, 0.78, z], 0.18, 'wood', wood, 14);
  for (let leg = 0; leg < 4; leg++) {
    const angle = FULL_TURN * (leg / 4 + 0.125);
    const outX = Math.cos(angle);
    const outZ = Math.sin(angle);
    const foot: Triple = [x + outX * 0.2, -0.1, z + outZ * 0.2];
    const top: Triple = [x + outX * 0.12, 0.72, z + outZ * 0.12];
    builder.beam(foot, top, 0.02, 'wood', wood, 6);
  }
}

function hangingLamp(builder: PropBuilder, [x, y, z]: Triple): void {
  builder.beam([x, y + 0.1, z], [x, y + 0.7, z], 0.006, 'plain', DARK_WOOD, 4);
  builder.add(
    gridGeometry(14, 5, (u, v, out) => {
      const radius = 0.05 + 0.17 * Math.sin(Math.min(1, 1.05 - v) * 1.4);
      out.set(x + Math.cos(u * FULL_TURN) * radius, y - 0.05 + v * 0.2, z - Math.sin(u * FULL_TURN) * radius);
    }),
    'thatch',
    BAMBOO,
  );
  builder.bulb([x, y, z], 0.055, LAMP);
  builder.halo([x, y, z], 1.5, LAMP_HALO);
}

function coconutDrink(builder: PropBuilder, [x, y, z]: Triple, random: Random): void {
  builder.ball([x, y + 0.08, z], [0.085, 0.09, 0.085], 'plain', varied(LEAF, random), 10);
  builder.beam([x, y + 0.13, z], [x, y + 0.165, z], 0.05, 'plain', CREAM, 10, 0.045);
  builder.beam([x + 0.01, y + 0.12, z], [x + 0.06, y + 0.29, z + 0.02], 0.005, 'plain', CORAL, 5);
}

const UMBRELLA = { rim: 2.12, top: 2.6, segments: 10, foldedDrop: 0.92, foldedWidth: 0.07 };

function umbrellaFlex(point: Vector3, foldedOffset: Vector3): number {
  const { foldedDrop, foldedWidth, rim, segments, top } = UMBRELLA;
  const radius = Math.hypot(point.x, point.z);
  if (point.y > rim - 0.25 && radius > 0.04) {
    const pleat = Math.abs(Math.sin((Math.atan2(point.z, point.x) * segments) / 2));
    const remaining = foldedWidth + 0.06 * pleat;
    const foldedHeight = top - radius * foldedDrop - Math.max(0, rim - point.y);
    foldedOffset.set(-point.x * (1 - remaining), foldedHeight - point.y, -point.z * (1 - remaining));
  }
  return 0.1 * (Math.max(0, point.y) / top) ** 2;
}

function umbrella(builder: PropBuilder, random: Random): void {
  const { segments } = UMBRELLA;
  builder.bendInWind(umbrellaFlex);
  const first = pick([TERRACOTTA, TEAL, SUNFLOWER, NAVY], random);
  const rim = (u: number) => 1 - 0.035 * Math.abs(Math.sin(u * segments * Math.PI));
  builder.beam([0, BURIED, 0], [0, 2.62, 0], 0.03, 'wood', WARM_WOOD);
  builder.ball([0, 2.66, 0], [0.05, 0.07, 0.05], 'wood', DARK_WOOD, 8);
  for (let segment = 0; segment < segments; segment++) {
    const at = (u: number) => (segment + u) / segments;
    const color = segment % 2 ? CREAM : first;
    const canopy = gridGeometry(4, 6, (u, v, out) => {
      const radius = 1.5 * (1 - v) * rim(at(u));
      const angle = at(u) * FULL_TURN;
      out.set(Math.cos(angle) * radius, 2.12 + 0.46 * Math.pow(v, 1.25), -Math.sin(angle) * radius);
    });
    const valance = gridGeometry(4, 1, (u, v, out) => {
      const radius = 1.5 * rim(at(u));
      const angle = at(u) * FULL_TURN;
      const drop = (0.1 + 0.07 * Math.sin(u * Math.PI)) * (1 - v);
      out.set(Math.cos(angle) * radius, 2.12 - drop, -Math.sin(angle) * radius);
    });
    builder.add(canopy, 'plain', color);
    builder.add(valance, 'plain', segment % 2 ? first : CREAM);
    const angle = at(0) * FULL_TURN;
    builder.beam([0, 2.3, 0], [Math.cos(angle) * 1.42, 2.13, -Math.sin(angle) * 1.42], 0.008, 'wood', WARM_WOOD, 4);
  }
}

function beanBag(builder: PropBuilder, random: Random): void {
  const color = pick(FABRICS, random);
  const back = (depth: number) => 0.24 + 0.68 * Math.pow(Math.min(1, Math.max(0, (0.12 - depth) / 0.62)), 1.3);
  const geometry = gridGeometry(26, 14, (u, v, out) => {
    const angle = u * FULL_TURN;
    const polar = v * Math.PI;
    const ring = Math.pow(Math.sin(polar), 0.7);
    const z = -Math.sin(angle) * ring * 0.56 - 0.04;
    const rise = -Math.cos(polar);
    const top = Math.pow(Math.max(0, rise), 0.55) * back(z);
    const crease = 0.012 * Math.sin(angle * 7);
    out.set(Math.cos(angle) * ring * (0.5 + crease), rise > 0 ? 0.1 + top : 0.1 + rise * 0.14, z);
  });
  builder.add(geometry, 'plain', (point) => mixed(color, DARK_WOOD, 0.45 * Math.max(0, 1 - point.y / 0.22)));
  builder.ball([0.05, 0.74, -0.36], [0.21, 0.13, 0.08], 'plain', CREAM, 12);
}

function table(builder: PropBuilder, random: Random): void {
  builder.beam([0, 0.36, 0], [0, 0.41, 0], 0.32, 'wood', DARK_WOOD, 20);
  for (let leg = 0; leg < 3; leg++) {
    const angle = (leg / 3) * FULL_TURN;
    const foot: Triple = [Math.cos(angle) * 0.24, -0.05, Math.sin(angle) * 0.24];
    builder.beam(foot, [Math.cos(angle) * 0.12, 0.37, Math.sin(angle) * 0.12], 0.02, 'wood', DARK_WOOD, 6);
  }
  coconutDrink(builder, [-0.13, 0.41, 0.06], random);
  coconutDrink(builder, [0.15, 0.41, -0.05], random);
  builder.beam([0.02, 0.41, 0.16], [0.02, 0.5, 0.16], 0.035, 'plain', CREAM, 8);
  builder.bulb([0.02, 0.52, 0.16], 0.018, LAMP);
  builder.halo([0.02, 0.53, 0.16], 0.7, LAMP_HALO);
}

function sunbed(builder: PropBuilder, random: Random): void {
  const color = pick(FABRICS, random);
  for (const x of [-0.31, 0.31]) {
    builder.box([0.05, 0.07, 1.95], [x, 0.27, 0.13], 'wood', WARM_WOOD);
    for (const z of [-0.7, 0.95]) builder.box([0.06, 0.45, 0.06], [x, 0.06, z], 'wood', WARM_WOOD);
    builder.beam([x, 0.3, -0.12], [x, 0.76, -0.78], 0.02, 'wood', WARM_WOOD, 6);
    builder.beam([x, 0.27, -0.72], [x, 0.66, -0.66], 0.018, 'wood', WARM_WOOD, 6);
  }
  for (let slat = 0; slat < 8; slat++) {
    builder.box([0.62, 0.02, 0.09], [0, 0.31, -0.05 + slat * 0.15], 'wood', varied(WARM_WOOD, random));
  }
  builder.box([0.58, 0.08, 1.22], [0, 0.355, 0.47], 'plain', color);
  builder.box([0.58, 0.08, 0.84], [0, 0.585, -0.43], 'plain', color, [0.61, 0, 0]);
  builder.box([0.4, 0.08, 0.2], [0, 0.82, -0.66], 'plain', CREAM, [0.61, 0, 0]);
}

function rack(builder: PropBuilder, random: Random): void {
  for (const x of [-1.35, 1.35]) {
    builder.beam([x, BURIED, 0.32], [x, 1.35, -0.1], 0.045, 'wood', DRIFTWOOD);
    builder.beam([x, BURIED, -0.5], [x, 1.35, -0.1], 0.045, 'wood', DRIFTWOOD);
  }
  builder.beam([-1.5, 1.3, -0.1], [1.5, 1.3, -0.1], 0.04, 'wood', DRIFTWOOD);
  builder.beam([-1.45, 0.32, 0.16], [1.45, 0.32, 0.16], 0.035, 'wood', DRIFTWOOD);
  const palettes = [
    [CREAM, TERRACOTTA],
    [TEAL, CREAM],
    [SUNFLOWER, NAVY],
    [CORAL, CREAM],
    [CREAM, TEAL],
  ] as const;
  palettes.forEach(([base, band], index) => {
    leaningBoard(builder, -1.05 + index * 0.52, 0.94 + random() * 0.22, base, band);
  });
}

function leaningBoard(builder: PropBuilder, x: number, half: number, base: Color, band: Color): void {
  const geometry = gridGeometry(20, 22, (u, v, out) => {
    const angle = u * FULL_TURN;
    const along = -Math.cos(v * Math.PI);
    const towardNose = Math.max(0, along);
    const width = 0.25 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(along), 2.6)), 0.6) * (1 - 0.18 * towardNose);
    const thick = 0.032 * Math.pow(Math.max(0, 1 - along ** 4), 0.5);
    const across = Math.cos(angle);
    out.set(Math.sign(across) * Math.pow(Math.abs(across), 0.7) * width, along * half, -Math.sin(angle) * thick);
  });
  const paint = (point: Vector3) => {
    const along = point.y / half;
    const isBand = along > 0.55 || (along > 0.42 && along < 0.48) || along < -0.82;
    return isBand ? band : base;
  };
  const colored = paintedCopy(geometry, paint);
  geometry.rotateX(-0.2).translate(x, half - 0.02, 0.23);
  builder.add(geometry, 'plain', colored);
}

function paintedCopy(geometry: ReturnType<typeof gridGeometry>, paint: (point: Vector3) => Color): () => Color {
  const position = geometry.getAttribute('position');
  const colors = Array.from({ length: position.count }, (_, index) =>
    paint(new Vector3().fromBufferAttribute(position, index)),
  );
  let index = 0;
  return () => colors[index++];
}

function campfire(builder: PropBuilder, random: Random): void {
  for (let stone = 0; stone < 11; stone++) {
    const angle = (stone / 11) * FULL_TURN + random() * 0.2;
    const size = 0.11 + random() * 0.05;
    const at: Triple = [Math.cos(angle) * 0.56, 0.04, Math.sin(angle) * 0.56];
    builder.ball(at, [size * 1.2, size * 0.85, size], 'plain', varied(STONE, random, 0.5), 7);
  }
  for (let log = 0; log < 6; log++) {
    const angle = (log / 6) * FULL_TURN + random() * 0.4;
    const foot: Triple = [Math.cos(angle) * 0.4, 0.03, Math.sin(angle) * 0.4];
    const top: Triple = [Math.cos(angle) * -0.05, 0.42 + random() * 0.12, Math.sin(angle) * -0.05];
    builder.beam(foot, top, 0.045, 'wood', mixed(DARK_WOOD, rgb(0x120c08), 0.6), 7, 0.035);
  }
  builder.ball([0, 0, 0], [0.42, 0.05, 0.42], 'plain', rgb(0x1c1613), 10);
  for (let ember = 0; ember < 9; ember++) {
    const angle = random() * FULL_TURN;
    const distance = random() * 0.28;
    builder.bulb([Math.cos(angle) * distance, 0.05, Math.sin(angle) * distance], 0.03, EMBER);
  }
  builder.flame([0, 0.06, 0], 0.85, 1.15);
  builder.flame([0.14, 0.05, 0.08], 0.55, 0.8);
  builder.flame([-0.13, 0.05, -0.06], 0.5, 0.72);
  builder.halo([0, 0.5, 0], 3.6, FIRE_HALO, 'fire');
  builder.pool([0, 0.12, 0], 7, FIRE_POOL, 'fire');
}

function log(builder: PropBuilder, random: Random): void {
  const bark = varied(DRIFTWOOD, random, 0.3);
  builder.beam([-0.95, 0.2, 0], [0.95, 0.21, 0], 0.22, 'wood', bark, 12, 0.19);
  builder.beam([0.5, 0.3, -0.1], [0.72, 0.48, -0.2], 0.05, 'wood', bark, 7, 0.035);
}

const HULL_HALF = 2.6;

function hullPoint(u: number, along: number, scale: number, out: Vector3): void {
  const end = Math.abs(along);
  const width = 0.36 * Math.pow(Math.max(0, 1 - Math.pow(end, 2.8)), 0.75) * scale;
  const keel = 0.06 + 0.85 * Math.pow(end, 4) + (1 - scale) * 0.5;
  const rail = 0.62 + 0.62 * Math.pow(end, 3.4);
  const angle = (u - 0.5) * Math.PI;
  const height = 1 - Math.pow(Math.cos(angle), 0.8);
  out.set(Math.sin(angle) * width, keel + Math.max(0, rail - keel) * height, along * HULL_HALF);
}

function jukung(builder: PropBuilder, random: Random, isUnderSail = false): void {
  const main = pick([TEAL, NAVY, TERRACOTTA], random);
  const railHeight = (point: Vector3) => 0.62 + 0.62 * Math.pow(Math.abs(point.z) / HULL_HALF, 3.4);
  builder.add(
    gridGeometry(18, 30, (u, v, out) => hullPoint(u, v * 2 - 1, 1, out)),
    'plain',
    (point) => {
      const below = railHeight(point) - point.y;
      if (below < 0.07) return TERRACOTTA;
      if (below < 0.15) return SUNFLOWER;
      return below < 0.34 ? main : CREAM;
    },
  );
  builder.add(
    gridGeometry(12, 24, (u, v, out) => hullPoint(1 - u, (v * 2 - 1) * 0.96, 0.9, out)),
    'wood',
    WARM_WOOD,
  );
  for (const z of [-0.9, 0.1, 1.1]) builder.box([0.62, 0.04, 0.22], [0, 0.52, z], 'wood', WARM_WOOD);
  builder.box([0.46, 0.05, 0.26], [0, 0.65, -1.8], 'wood', WARM_WOOD);
  builder.box([0.44, 0.03, 2.5], [0, 0.2, 0], 'wood', DARK_WOOD);
  outriggers(builder);
  builder.beam([0, 0.1, 1.35], [0, 3.1, 1.15], 0.035, 'wood', BAMBOO);
  if (isUnderSail) raisedSail(builder);
  else furledSail(builder, random);
}

function outriggers(builder: PropBuilder): void {
  for (const x of [-1.35, 1.35]) {
    const float: Triple[] = [
      [x, 0.34, -2.2],
      [x, 0.12, -1.5],
      [x, 0.1, 1.4],
      [x, 0.36, 2.2],
    ];
    builder.tube(float, 0.06, 'wood', BAMBOO, 18, 8);
  }
  for (const z of [-0.78, 0.78]) {
    const arm: Triple[] = [
      [-1.35, 0.14, z],
      [-0.95, 0.66, z],
      [0, 0.86, z],
      [0.95, 0.66, z],
      [1.35, 0.14, z],
    ];
    builder.tube(arm, 0.04, 'wood', DARK_WOOD, 20, 7);
  }
}

function furledSail(builder: PropBuilder, random: Random): void {
  builder.beam([0.05, 0.75, 2.1], [0.05, 2.7, -0.6], 0.028, 'wood', BAMBOO);
  builder.beam([0.05, 0.95, 1.8], [0.05, 2.5, -0.35], 0.09, 'plain', pick([CREAM, SUNFLOWER], random), 9, 0.06);
}

const SAIL = {
  foot: [0.06, 1.5, 2.1],
  tip: [0.06, 4.3, 0.2],
  clew: [0.45, 1.75, -0.9],
  stripes: 7,
  belly: 0.4,
} as const;

function raisedSail(builder: PropBuilder): void {
  const { belly, clew, foot, stripes, tip } = SAIL;
  builder.beam(foot, tip, 0.028, 'wood', BAMBOO);
  builder.beam(foot, clew, 0.024, 'wood', BAMBOO);
  builder.beam([0, 0.6, -1.2], clew, 0.006, 'plain', ROPE, 4);
  for (let stripe = 0; stripe < stripes; stripe++) {
    const cloth = gridGeometry(6, 14, (u, v, out) => {
      const along = (stripe + u) / stripes;
      const at = (axis: 0 | 1 | 2) => {
        const upper = lerp(foot[axis], tip[axis], v);
        const lower = lerp(foot[axis], clew[axis], v);
        return lerp(upper, lower, along);
      };
      out.set(at(0) + belly * Math.sin(along * Math.PI) * v, at(1), at(2));
    });
    builder.add(cloth, 'plain', stripe % 2 ? TERRACOTTA : CREAM);
  }
}

export function sailingJukung(builder: PropBuilder): void {
  jukung(builder, createRandom(3), true);
}

function penjor(builder: PropBuilder, random: Random): void {
  const spine: Triple[] = [
    [0, BURIED, 0],
    [0.03, 2.4, 0],
    [0.22, 4.4, 0],
    [0.85, 5.8, 0],
    [1.75, 6.05, 0],
    [2.35, 5.45, 0],
  ];
  builder.bendInWind((point) => 0.55 * (Math.max(0, point.y) / 6) ** 2);
  builder.tube(spine, 0.035, 'wood', BAMBOO, 34, 7);
  const leaves = 30;
  for (let leaf = 0; leaf < leaves; leaf++) {
    const t = 0.36 + 0.62 * (leaf / (leaves - 1));
    const at = curvePoint(spine, t);
    hangingLeaf(builder, at, 0.34 + random() * 0.28, varied(pick([STRAW, SUNFLOWER, LEAF], random), random), random);
  }
  const tip = spine[spine.length - 1];
  builder.beam(tip, [tip[0], 4.7, 0], 0.008, 'plain', ROPE, 4);
  builder.ball([tip[0], 4.6, 0], [0.13, 0.16, 0.13], 'thatch', SUNFLOWER, 9);
  for (let tassel = 0; tassel < 7; tassel++) {
    const angle = (tassel / 7) * FULL_TURN;
    const at: Triple = [tip[0] + Math.cos(angle) * 0.09, 4.5, Math.sin(angle) * 0.09];
    hangingLeaf(builder, at, 0.6, varied(STRAW, random), random);
  }
}

function curvePoint(points: readonly Triple[], t: number): Triple {
  const position = Math.min(0.999, t) * (points.length - 1);
  const index = Math.floor(position);
  const between = (axis: 0 | 1 | 2) => lerp(points[index][axis], points[index + 1][axis], position - index);
  return [between(0), between(1), between(2)];
}

function hangingLeaf(builder: PropBuilder, [x, y, z]: Triple, length: number, color: Color, random: Random): void {
  const angle = random() * Math.PI;
  const curl = 0.08 + random() * 0.1;
  const geometry = gridGeometry(2, 4, (u, v, out) => {
    const width = 0.045 * Math.sin(Math.PI * (0.12 + 0.88 * v)) * (u - 0.5) * 2;
    const swing = curl * (1 - v) ** 2;
    out.set(x + Math.cos(angle) * width + Math.sin(angle) * swing, y - length * (1 - v), z + Math.sin(angle) * width);
  });
  builder.add(geometry, 'plain', color);
}

function torch(builder: PropBuilder): void {
  builder.beam([0, BURIED, 0], [0, 1.55, 0], 0.032, 'wood', BAMBOO);
  builder.beam([0, 1.5, 0], [0, 1.68, 0], 0.04, 'thatch', DARK_WOOD, 9, 0.075);
  builder.flame([0, 1.64, 0], 0.26, 0.5);
  builder.halo([0, 1.82, 0], 1.5, LAMP_HALO, 'fire');
  builder.pool([0, 0.06, 0], 2.6, FIRE_POOL.clone().multiplyScalar(0.45), 'fire');
}

function lightPole(builder: PropBuilder): void {
  builder.beam([0, BURIED, 0], [0, LIGHT_POLE_HEIGHT + 0.12, 0], 0.045, 'wood', BAMBOO, 8, 0.035);
}

function swingFrame(builder: PropBuilder, random: Random): void {
  const { beam, halfWidth } = SWING;
  for (const side of [-1, 1]) {
    const x = side * halfWidth;
    builder.beam([x, -0.7, 0], [x * 0.94, beam + 0.12, 0], 0.095, 'wood', DRIFTWOOD, 10, 0.08);
    builder.tube(
      [
        [x * 0.95, beam - 0.5, 0],
        [x * 0.8, beam - 0.2, 0],
        [x * 0.6, beam, 0],
      ],
      0.035,
      'wood',
      DRIFTWOOD,
    );
  }
  builder.beam([-halfWidth - 0.3, beam, 0], [halfWidth + 0.3, beam, 0], 0.085, 'wood', DRIFTWOOD, 10);
  swingCloth(builder);
  for (let flower = 0; flower < 26; flower++) {
    const x = -halfWidth + (flower / 25) * halfWidth * 2;
    const at: Triple = [x, beam + 0.09 + random() * 0.05, (random() - 0.5) * 0.14];
    builder.ball(at, [0.055, 0.04, 0.055], 'plain', pick([CREAM, CORAL, SUNFLOWER, LEAF], random), 6);
  }
}

function swingCloth(builder: PropBuilder): void {
  const { beam, halfWidth } = SWING;
  builder.bendInWind((point) => 0.4 * Math.max(0, beam - point.y));
  for (const side of [-1, 1]) {
    const drape = gridGeometry(10, 8, (u, v, out) => {
      const drop = (1 - v) * (0.35 + 1.25 * u * u);
      const fold = 0.035 * Math.sin(u * 22) * (1 - v * 0.5);
      out.set(side * halfWidth * (0.25 + 0.68 * u), beam - 0.05 - drop, 0.06 + fold);
    });
    builder.add(drape, 'plain', CREAM);
  }
  builder.bendInWind(null);
}

export function swingSeat(builder: PropBuilder): void {
  const length = SWING.beam - SWING.seat;
  for (const x of [-0.29, 0.29]) builder.beam([x, 0, 0], [x, -length, 0], 0.013, 'plain', ROPE, 6);
  builder.box([0.68, 0.045, 0.27], [0, -length + 0.02, 0], 'wood', WARM_WOOD);
}

function volleyballNet(builder: PropBuilder): void {
  const { halfWidth, height } = NET;
  for (const x of [-halfWidth, halfWidth]) {
    builder.beam([x, BURIED, 0], [x, height + 0.12, 0], 0.045, 'wood', WARM_WOOD, 10);
    builder.beam([x, height, 0], [x * 1.22, 0, 0], 0.008, 'plain', ROPE, 4);
  }
  for (const y of [height, height - 0.9]) builder.box([2 * halfWidth, 0.06, 0.012], [0, y, 0], 'plain', CREAM);
  for (let row = 1; row < 8; row++) {
    const y = height - row * 0.112;
    builder.beam([-halfWidth, y, 0], [halfWidth, y, 0], 0.008, 'plain', ROPE, 3);
  }
  for (let column = 1; column < 60; column++) {
    const x = -halfWidth + (column / 60) * 2 * halfWidth;
    builder.beam([x, height, 0], [x, height - 0.9, 0], 0.008, 'plain', ROPE, 3);
  }
  const line = { side: halfWidth - 0.2, end: 7 };
  for (const x of [-line.side, line.side]) builder.box([0.05, 0.02, 2 * line.end], [x, 0.03, 0], 'plain', TEAL);
}

const BUILDERS: Record<PropKind, BuildProp> = {
  bar,
  umbrella,
  beanBag,
  table,
  sunbed,
  rack,
  campfire,
  log,
  jukung,
  penjor,
  torch,
  lightPole,
  swing: swingFrame,
  volleyballNet,
};

export function buildProp(builder: PropBuilder, prop: Prop): void {
  builder.moveTo(prop.x, prop.y, prop.z, prop.yaw);
  BUILDERS[prop.kind](builder, createRandom(Math.floor(prop.variation * 1e6)));
}

const BULB_SPACING = 0.62;
const CHAIN_SAG = 0.055;

export function buildLightChain(builder: PropBuilder, points: readonly GroundPoint[]): void {
  builder.moveTo(0, 0, 0, 0);
  for (let i = 1; i < points.length; i++) hangChain(builder, points[i - 1], points[i]);
}

function hangChain(builder: PropBuilder, from: GroundPoint, to: GroundPoint): void {
  const length = Math.hypot(to.x - from.x, to.z - from.z);
  const count = Math.round(length / BULB_SPACING);
  const at = (t: number): Triple => [
    from.x + (to.x - from.x) * t,
    from.y + (to.y - from.y) * t - 4 * CHAIN_SAG * length * t * (1 - t),
    from.z + (to.z - from.z) * t,
  ];
  const cable = Array.from({ length: 11 }, (_, index) => at(index / 10));
  builder.tube(cable, 0.009, 'plain', DARK_WOOD, 20, 4);
  for (let bulb = 1; bulb < count; bulb++) {
    const [x, y, z] = at(bulb / count);
    builder.bulb([x, y - 0.06, z], 0.036, LAMP);
    builder.halo([x, y - 0.06, z], 0.42, LAMP_HALO);
  }
}
