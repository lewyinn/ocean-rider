import { createRandom } from '../core/random';
import { placeLocally, type GroundPoint, type Posture, type Seat, type Solid, type StandingPlace } from './places';
import { COAST_REACH, floorHeight, noise, shoreline } from './terrainShape';
import { isBuiltOn, isOnPavement, TOWN_SEATS } from './townLayout';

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
  | 'swing'
  | 'volleyballNet';

export interface Prop extends StandingPlace {
  kind: PropKind;
  variation: number;
  hasGuest: boolean;
}

export interface Spot {
  x: number;
  z: number;
  props: Prop[];
  lightChains: GroundPoint[][];
}

interface Boulder extends StandingPlace {
  radius: number;
  variation: number;
}

export interface Palm extends StandingPlace {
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
export const NET = { height: 2.35, halfWidth: 4.2 };

const TO_SEA = Math.PI;
const PALM_COUNT = 900;
const PALM_SPREAD = 2 * COAST_REACH + 100;
const PALM_ATTEMPTS = 5;
const PALM_MIN_HEIGHT = 2.6;
const PALM_TRUNK_RADIUS = 0.32;
const PALM_ROOM = { building: 0.7, pavement: 0.6 };
const PALM_BANDS = [
  { share: 0.34, from: 51, depth: 7.5 },
  { share: 0.54, from: 77, depth: 62 },
  { share: 0.12, from: 140, depth: 90 },
];
const SPOT_CLEARING = { along: 11, inland: 60 };
const BOULDER_GROUP = { gap: 118, jitter: 40, largest: 5, spread: 4.5, clearOfSpots: 48 };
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
    ['volleyballNet', -41, 30, Math.PI / 2],
    ['umbrella', 41.4, 24.4],
    ['sunbed', 40.1, 23, TO_SEA, 'guest'],
    ['sunbed', 42.7, 23, TO_SEA, 'guest'],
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
    ['volleyballNet', 27, 30, Math.PI / 2],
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

const NOOK_PLANS: readonly SpotPlan[] = [
  {
    props: [
      ['umbrella', 0, 29.4],
      ['sunbed', -1.3, 28, TO_SEA, 'guest'],
      ['sunbed', 1.3, 28, TO_SEA, 'guest'],
      ['table', 0, 27.8],
      ['umbrella', 6.2, 31.4],
      ['sunbed', 4.9, 30, TO_SEA],
      ['sunbed', 7.5, 30, TO_SEA, 'guest'],
      ['table', 6.2, 29.8],
    ],
    lightChains: [],
    standing: [],
  },
  {
    props: [
      ['jukung', -3, 26, TO_SEA + 0.2],
      ['jukung', 3.4, 27.5, TO_SEA - 0.15],
      ['rack', 10, 37, TO_SEA],
    ],
    lightChains: [],
    standing: [
      [0.2, 31.2, TO_SEA / 2 + 0.2],
      [1.3, 31, -TO_SEA / 2 - 0.2],
    ],
  },
  {
    props: [
      ['umbrella', 0, 33.4],
      ['beanBag', -1.2, 32, TO_SEA - 0.1, 'guest'],
      ['beanBag', 1.3, 32, TO_SEA + 0.12, 'guest'],
      ['table', 0.05, 31.7],
      ['beanBag', -4.4, 34, TO_SEA + 0.3, 'guest'],
      ['torch', -3, 30],
      ['torch', 3.4, 30],
    ],
    lightChains: [],
    standing: [],
  },
  {
    props: [
      ['volleyballNet', 0, 29, Math.PI / 2],
      ['umbrella', 9.4, 25.4],
      ['sunbed', 8.1, 24, TO_SEA, 'guest'],
      ['sunbed', 10.7, 24, TO_SEA],
      ['log', -8.4, 32, Math.PI / 2, 'guest'],
    ],
    lightChains: [],
    standing: [],
  },
];
const NOOK = { gap: 48, jitter: 10, clearOfSpots: 66, room: 20, end: COAST_REACH - 60 };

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
  volleyballNet: [
    [-NET.halfWidth, 0, 0.12],
    [NET.halfWidth, 0, 0.12],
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

function placeNooks(): [x: number, plan: SpotPlan][] {
  const random = createRandom(141);
  const nooks: [number, SpotPlan][] = [];
  for (let x = -NOOK.end; x < NOOK.end; x += NOOK.gap) {
    const centre = x + random() * NOOK.jitter;
    const plan = NOOK_PLANS[nooks.length % NOOK_PLANS.length];
    if (!isNearSpot(centre, NOOK.clearOfSpots)) nooks.push([centre, plan]);
  }
  return nooks;
}

const NOOKS = placeNooks();
const GATHERINGS = [...COAST, ...NOOKS];

function placeBoulderGroup(centre: number, random: () => number): Boulder[] {
  const inland = random() < 0.4 ? 18.5 + random() * 10 : 43 + random() * 10;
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
    const isByNook = NOOKS.some(([nook]) => Math.abs(nook - centre) < NOOK.room);
    if (isByNook || isNearSpot(centre, BOULDER_GROUP.clearOfSpots)) continue;
    boulders.push(...placeBoulderGroup(centre, random));
  }
  return boulders;
}

export function isInsideSpot(x: number, inland: number): boolean {
  return inland < SPOT_CLEARING.inland && isNearSpot(x, SPOT_CLEARING.along);
}

function randomPalmInland(random: () => number): number {
  let share = random();
  for (const { depth, from, share: bandShare } of PALM_BANDS) {
    if (share < bandShare) return from + random() * depth;
    share -= bandShare;
  }
  return PALM_BANDS[0].from;
}

function hasRoomForPalm(x: number, inland: number, z: number): boolean {
  if (isInsideSpot(x, inland) || isOnPavement(x, inland, PALM_ROOM.pavement)) return false;
  return !isBuiltOn(x, z, PALM_ROOM.building);
}

function placePalms(): Palm[] {
  const random = createRandom(23);
  const palms: Palm[] = [];
  for (let i = 0; i < PALM_COUNT * PALM_ATTEMPTS && palms.length < PALM_COUNT; i++) {
    const x = (random() - 0.5) * PALM_SPREAD;
    const inland = randomPalmInland(random);
    const ground = groundAt(x, inland);
    const isGrove = noise(x * 0.03, ground.z * 0.03 + 9) > 0.36;
    if (ground.y > PALM_MIN_HEIGHT && isGrove && hasRoomForPalm(x, inland, ground.z)) {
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
  return (SOLID_SHAPES[prop.kind] ?? []).map(([x, z, radius]) => ({ ...placeLocally(prop, x, z), radius }));
}

function buildSpots(): Spot[] {
  const random = createRandom(77);
  return GATHERINGS.map(([centre, plan]) => buildSpot(centre, plan, random));
}

export const SPOTS: readonly Spot[] = buildSpots();
export const PALMS: readonly Palm[] = placePalms();
export const BOULDERS: readonly Boulder[] = placeBoulders();

export const PROPS: readonly Prop[] = SPOTS.flatMap((spot) => spot.props);
export const BOATS: readonly GroundPoint[] = PROPS.filter((prop) => prop.kind === 'jukung');

const BEACH_SEATS: readonly Seat[] = PROPS.flatMap((prop) => {
  const posture = POSTURES[prop.kind];
  const { hasGuest, x, y, yaw, z } = prop;
  return posture ? [{ x, y, z, yaw, posture, hasGuest }] : [];
});

export const SEATS: readonly Seat[] = [...BEACH_SEATS, ...TOWN_SEATS];

export const STANDING_PLACES: readonly StandingPlace[] = GATHERINGS.flatMap(([centre, plan]) =>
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
