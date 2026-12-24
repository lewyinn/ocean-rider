import { createRandom } from '../core/random';
import { COAST_REACH, floorHeight, noise, shoreline } from './terrainShape';

export type PropKind =
  | 'bar'
  | 'umbrella'
  | 'beanBag'
  | 'table'
  | 'sunbed'
  | 'rack'
  | 'campfire'
  | 'log'
  | 'jukung'
  | 'penjor'
  | 'torch'
  | 'lightPole'
  | 'swing';

export type Posture = 'beanBag' | 'sunbed' | 'log' | 'swing';

export interface GroundPoint {
  x: number;
  y: number;
  z: number;
}

export interface Prop extends GroundPoint {
  kind: PropKind;
  yaw: number;
  variation: number;
  hasGuest: boolean;
}

interface StandingPlace extends GroundPoint {
  yaw: number;
}

export interface Spot {
  x: number;
  z: number;
  props: Prop[];
  lightChains: GroundPoint[][];
}

export interface Seat extends GroundPoint {
  yaw: number;
  posture: Posture;
  hasGuest: boolean;
}

export interface Solid {
  x: number;
  z: number;
  radius: number;
}

interface Boulder extends GroundPoint {
  yaw: number;
  radius: number;
  variation: number;
}

export interface Palm extends GroundPoint {
  yaw: number;
  scale: number;
  variation: number;
}

type Placement = readonly [kind: PropKind, along: number, inland: number, yaw?: number, guest?: 'guest'];
type ChainPoint = readonly [along: number, inland: number, height: number];
type StandingPlan = readonly [along: number, inland: number, yaw: number];

interface SpotPlan {
  props: readonly Placement[];
  lightChains: readonly (readonly ChainPoint[])[];
  standing: readonly StandingPlan[];
}

export const SWING = { beam: 3.3, seat: 0.5, halfWidth: 1.5, angle: 0.15, seconds: 3.4 };
export const LIGHT_POLE_HEIGHT = 3.3;

const TO_SEA = Math.PI;
const PALM_COUNT = 900;
const PALM_SPREAD = 2 * COAST_REACH + 100;
const PALM_ATTEMPTS = 4;
const PALM_MIN_HEIGHT = 2.9;
const PALM_TRUNK_RADIUS = 0.32;
const SPOT_CLEARING = { along: 9, inland: 56 };
const BOULDER_GROUP = { gap: 82, jitter: 26, largest: 6, spread: 5.5, clearOfSpots: 48 };
const BOULDER_SINK = 0.24;

const VILLAGE: SpotPlan = {
  props: [
    ['bar', 0, 47, TO_SEA],
    ['penjor', -5.4, 43, 0],
    ['penjor', 5.4, 43, TO_SEA],
    ['rack', 8.6, 45.5, TO_SEA],
    ['torch', -2.4, 41],
    ['torch', 2.4, 41],
    ['torch', -2.4, 34],
    ['torch', 2.4, 34],
    ['torch', -2.4, 27],
    ['torch', 2.4, 27],
    ['lightPole', -9.5, 40.5],
    ['lightPole', -17, 35],
    ['lightPole', 9.5, 40.5],
    ['lightPole', 17, 35],
    ['umbrella', -7.6, 37.4],
    ['beanBag', -8.8, 36, TO_SEA - 0.12, 'guest'],
    ['beanBag', -6.3, 36, TO_SEA + 0.12, 'guest'],
    ['table', -7.55, 35.7],
    ['umbrella', -13.6, 32.6],
    ['beanBag', -14.8, 31.2, TO_SEA - 0.1],
    ['beanBag', -12.3, 31.2, TO_SEA + 0.14],
    ['table', -13.55, 30.9],
    ['umbrella', 7.6, 36.4],
    ['beanBag', 6.4, 35, TO_SEA - 0.1],
    ['beanBag', 8.9, 35, TO_SEA + 0.1],
    ['table', 7.65, 34.7],
    ['umbrella', 14.2, 33.4],
    ['sunbed', 12.9, 32, TO_SEA, 'guest'],
    ['sunbed', 15.5, 32, TO_SEA],
    ['table', 14.2, 31.8],
    ['campfire', -24, 32],
    ['log', -24, 34.6, TO_SEA],
    ['log', -26.5, 31.2, Math.PI / 2 - 0.3, 'guest'],
    ['log', -21.5, 31.2, -Math.PI / 2 + 0.3],
    ['jukung', 23, 25, TO_SEA - 0.35],
    ['jukung', 29.5, 27, TO_SEA - 0.2],
    ['swing', 38, -4.5, TO_SEA],
  ],
  lightChains: [
    [
      [-2.6, 44.6, 3],
      [-9.5, 40.5, LIGHT_POLE_HEIGHT],
      [-17, 35, LIGHT_POLE_HEIGHT],
    ],
    [
      [2.6, 44.6, 3],
      [9.5, 40.5, LIGHT_POLE_HEIGHT],
      [17, 35, LIGHT_POLE_HEIGHT],
    ],
  ],
  standing: [
    [4.2, 31.2, TO_SEA / 2 + 0.35],
    [5.3, 31, -TO_SEA / 2 - 0.2],
  ],
};

const CAMP: SpotPlan = {
  props: [
    ['campfire', 0, 31],
    ['log', 0, 33.6, TO_SEA],
    ['log', -2.5, 30.2, Math.PI / 2 - 0.3, 'guest'],
    ['log', 2.5, 30.2, -Math.PI / 2 + 0.3, 'guest'],
    ['rack', -7.5, 36, TO_SEA],
    ['umbrella', 8.2, 34.4],
    ['beanBag', 7, 33, TO_SEA - 0.1],
    ['beanBag', 9.5, 33, TO_SEA + 0.1],
    ['table', 8.25, 32.7],
    ['torch', -4.5, 34.5],
    ['torch', 4.5, 34.5],
    ['jukung', -15, 25, TO_SEA + 0.3],
  ],
  lightChains: [],
  standing: [],
};

const LOUNGE_BEACH: SpotPlan = {
  props: [
    ['penjor', -4, 40, 0],
    ['penjor', 4, 40, TO_SEA],
    ['umbrella', -4.6, 34.4],
    ['sunbed', -5.9, 33, TO_SEA, 'guest'],
    ['sunbed', -3.3, 33, TO_SEA, 'guest'],
    ['table', -4.6, 32.8],
    ['umbrella', 4.6, 34.4],
    ['sunbed', 3.3, 33, TO_SEA],
    ['sunbed', 5.9, 33, TO_SEA],
    ['table', 4.6, 32.8],
    ['lightPole', -8.5, 36.5],
    ['lightPole', 0, 37.5],
    ['lightPole', 8.5, 36.5],
    ['torch', -8.5, 29.5],
    ['torch', 8.5, 29.5],
    ['swing', 17, -4.5, TO_SEA],
    ['jukung', -16, 25, TO_SEA + 0.25],
  ],
  lightChains: [
    [
      [-8.5, 36.5, LIGHT_POLE_HEIGHT],
      [0, 37.5, LIGHT_POLE_HEIGHT],
      [8.5, 36.5, LIGHT_POLE_HEIGHT],
    ],
  ],
  standing: [
    [-10.8, 27.6, TO_SEA / 2 + 0.3],
    [-9.7, 27.3, -TO_SEA / 2 - 0.25],
  ],
};

const COAST: readonly (readonly [x: number, plan: SpotPlan])[] = [
  [-2050, LOUNGE_BEACH],
  [-1680, CAMP],
  [-1250, VILLAGE],
  [-860, LOUNGE_BEACH],
  [-420, CAMP],
  [0, VILLAGE],
  [390, LOUNGE_BEACH],
  [780, CAMP],
  [1240, VILLAGE],
  [1650, LOUNGE_BEACH],
  [2060, CAMP],
];

const SOLID_SHAPES: Partial<Record<PropKind, readonly (readonly [x: number, z: number, radius: number])[]>> = {
  bar: [
    [-2, 0.4, 1.5],
    [-0.7, 0.7, 1.5],
    [0.7, 0.7, 1.5],
    [2, 0.4, 1.5],
    [-1.6, -1, 1.5],
    [1.6, -1, 1.5],
  ],
  umbrella: [[0, 0, 0.1]],
  beanBag: [[0, 0, 0.5]],
  table: [[0, 0, 0.32]],
  sunbed: [
    [0, -0.6, 0.42],
    [0, 0, 0.42],
    [0, 0.6, 0.42],
  ],
  rack: [
    [-1, 0, 0.4],
    [0, 0, 0.4],
    [1, 0, 0.4],
  ],
  campfire: [[0, 0, 0.7]],
  log: [
    [-0.65, 0, 0.26],
    [0, 0, 0.26],
    [0.65, 0, 0.26],
  ],
  jukung: [
    [0, -1.8, 0.55],
    [0, -0.7, 0.7],
    [0, 0.7, 0.7],
    [0, 1.8, 0.55],
    [-1.35, 0, 0.3],
    [1.35, 0, 0.3],
    [-1.35, 1.1, 0.3],
    [1.35, 1.1, 0.3],
    [-1.35, -1.1, 0.3],
    [1.35, -1.1, 0.3],
  ],
  penjor: [[0, 0, 0.12]],
  torch: [[0, 0, 0.08]],
  lightPole: [[0, 0, 0.1]],
  swing: [
    [-SWING.halfWidth, 0, 0.16],
    [SWING.halfWidth, 0, 0.16],
  ],
};

const POSTURES: Partial<Record<PropKind, Posture>> = {
  beanBag: 'beanBag',
  sunbed: 'sunbed',
  log: 'log',
  swing: 'swing',
};

function groundAt(x: number, inland: number): GroundPoint {
  const z = shoreline(x) + inland;
  return { x, y: floorHeight(x, z), z };
}

function buildSpot(centre: number, plan: SpotPlan, random: () => number): Spot {
  const props = plan.props.map(([kind, along, inland, yaw = 0, guest]) => ({
    ...groundAt(centre + along, inland),
    kind,
    yaw,
    variation: random(),
    hasGuest: guest === 'guest',
  }));
  const lightChains = plan.lightChains.map((chain) =>
    chain.map(([along, inland, height]) => {
      const ground = groundAt(centre + along, inland);
      return { ...ground, y: ground.y + height };
    }),
  );
  return { x: centre, z: shoreline(centre) + 30, props, lightChains };
}

function isNearSpot(x: number, distance: number): boolean {
  return COAST.some(([centre]) => Math.abs(x - centre) < distance);
}

function placeBoulderGroup(centre: number, random: () => number): Boulder[] {
  const inland = random() < 0.4 ? 18.5 + random() * 10 : 46 + random() * 16;
  const count = 2 + Math.floor(random() * (BOULDER_GROUP.largest - 1));
  return Array.from({ length: count }, (_, index) => {
    const radius = index === 0 ? 1 + random() * 0.7 : 0.28 + random() * 0.6;
    const distance = index === 0 ? 0 : 1.3 + random() * BOULDER_GROUP.spread;
    const angle = random() * Math.PI * 2;
    const ground = groundAt(centre + Math.cos(angle) * distance, inland + Math.sin(angle) * distance * 0.6);
    return { ...ground, y: ground.y - radius * BOULDER_SINK, yaw: angle, radius, variation: random() };
  });
}

function placeBoulders(): Boulder[] {
  const random = createRandom(58);
  const boulders: Boulder[] = [];
  for (let x = -COAST_REACH; x < COAST_REACH; x += BOULDER_GROUP.gap) {
    const centre = x + random() * BOULDER_GROUP.jitter;
    if (!isNearSpot(centre, BOULDER_GROUP.clearOfSpots)) boulders.push(...placeBoulderGroup(centre, random));
  }
  return boulders;
}

export function isInsideSpot(x: number, inland: number): boolean {
  return inland < SPOT_CLEARING.inland && isNearSpot(x, SPOT_CLEARING.along);
}

function placePalms(): Palm[] {
  const random = createRandom(23);
  const palms: Palm[] = [];
  for (let i = 0; i < PALM_COUNT * PALM_ATTEMPTS && palms.length < PALM_COUNT; i++) {
    const x = (random() - 0.5) * PALM_SPREAD;
    const inland = 52 + Math.pow(random(), 1.8) * 130;
    const ground = groundAt(x, inland);
    const isGrove = noise(x * 0.018, ground.z * 0.018 + 9) > 0.36;
    if (ground.y > PALM_MIN_HEIGHT && isGrove && !isInsideSpot(x, inland)) {
      palms.push({
        ...ground,
        yaw: Math.PI * 0.5 + (random() - 0.5) * 2.4,
        scale: 0.82 + random() * 0.42,
        variation: random(),
      });
    }
  }
  return palms;
}

function solidsOf(prop: Prop): Solid[] {
  const cos = Math.cos(prop.yaw);
  const sin = Math.sin(prop.yaw);
  return (SOLID_SHAPES[prop.kind] ?? []).map(([x, z, radius]) => ({
    x: prop.x + x * cos + z * sin,
    z: prop.z - x * sin + z * cos,
    radius,
  }));
}

function buildSpots(): Spot[] {
  const random = createRandom(77);
  return COAST.map(([centre, plan]) => buildSpot(centre, plan, random));
}

export const SPOTS: readonly Spot[] = buildSpots();
export const PALMS: readonly Palm[] = placePalms();
export const BOULDERS: readonly Boulder[] = placeBoulders();

export const PROPS: readonly Prop[] = SPOTS.flatMap((spot) => spot.props);
export const BOATS: readonly GroundPoint[] = PROPS.filter((prop) => prop.kind === 'jukung');

export const SEATS: readonly Seat[] = PROPS.flatMap((prop) => {
  const posture = POSTURES[prop.kind];
  const { hasGuest, x, y, yaw, z } = prop;
  return posture ? [{ x, y, z, yaw, posture, hasGuest }] : [];
});

export const STANDING_PLACES: readonly StandingPlace[] = COAST.flatMap(([centre, plan]) =>
  plan.standing.map(([along, inland, yaw]) => ({ ...groundAt(centre + along, inland), yaw })),
);

export const SOLIDS: readonly Solid[] = [
  ...PROPS.flatMap(solidsOf),
  ...PALMS.map(({ x, z, scale }) => ({ x, z, radius: PALM_TRUNK_RADIUS * scale })),
  ...BOULDERS.map(({ x, z, radius }) => ({ x, z, radius: radius * 0.92 })),
];

export function swingAngle(time: number): number {
  return SWING.angle * Math.sin((time * Math.PI * 2) / SWING.seconds);
}
