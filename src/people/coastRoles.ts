import { Vector3, type Quaternion } from 'three';
import type { Pose } from '../character/poses';
import { restPose } from '../character/restPose';
import { createRandom } from '../core/random';
import type { BoatTrip } from '../player/BoatTrip';
import { PROPS, SEATS, SPOTS, STANDING_PLACES } from '../world/beachLayout';
import type { StandingPlace } from '../world/places';
import { placeLocally } from '../world/places';
import { COAST_REACH, floorHeight, shoreline } from '../world/terrainShape';
import { EATERIES } from '../world/townLayout';
import type { Attraction } from './Attraction';
import { Guest } from './Guest';
import { Kite } from './kites';
import { randomLook, staffLook, type Look } from './looks';
import { RAIN_TOLERANCE, type Role } from './Role';
import { Stander } from './Stander';
import { Stroller, type StrollPlan } from './Stroller';
import { createVoice, type Topic, type Voice } from './voices';
import { VolleyballMatch } from './volleyball';
import { Waiter } from './Waiter';

type Random = () => number;

const BEHIND_COUNTER = { x: 0.5, z: 0.28, rise: 0.25 };
const FEWEST_TABLES_FOR_WAITER = 4;
const COAST_WALKS = { gap: 46, reach: 60, end: COAST_REACH - 60 };
const PATHS = [
  { inland: 61.4, share: 0.85, joggers: 0.1 },
  { inland: 63.2, share: 0.75, joggers: 0.2 },
  { inland: 10.5, share: 0.4, joggers: 0.6 },
  { inland: 7, share: 0.35, joggers: 0 },
  { inland: -1.6, share: 0.3, joggers: 0 },
];
const COMPANIONS = { share: 0.35, gap: 0.85 };
const KITE = { along: 52, inland: 14, every: 3 };

class Boatman implements Role {
  readonly rainTolerance = RAIN_TOLERANCE.always;
  readonly figure = 'log';
  readonly voice: Voice;

  constructor(
    private readonly boat: BoatTrip,
    readonly look: Look,
    random: Random,
  ) {
    this.voice = createVoice('boat', look.body, random);
  }

  get position(): Vector3 {
    return this.boat.helm;
  }

  get rotation(): Quaternion {
    return this.boat.rotation;
  }

  get isAway(): boolean {
    return !this.boat.isAfloat;
  }

  animate(target: Pose, time: number): void {
    restPose(target, 'log', time + 7);
  }
}

function standerAt(place: StandingPlace, look: Look, topic: Topic, rainTolerance: number, random: Random): Stander {
  return new Stander(place, look, createVoice(topic, look.body, random), rainTolerance, random() * 60);
}

function createTalkers(random: Random): Stander[] {
  return STANDING_PLACES.map((place) =>
    standerAt(place, randomLook(random), 'beach', RAIN_TOLERANCE.sunbather, random),
  );
}

function createBarkeepers(random: Random): Stander[] {
  return PROPS.filter(({ kind }) => kind === 'bar').map((bar) => {
    const at = placeLocally(bar, BEHIND_COUNTER.x, BEHIND_COUNTER.z);
    const place = { ...at, y: bar.y + BEHIND_COUNTER.rise, yaw: bar.yaw };
    return standerAt(place, staffLook(random), 'staff', RAIN_TOLERANCE.sheltered, random);
  });
}

function createKeepers(random: Random): Stander[] {
  return EATERIES.map(({ keeper, offer, tables }) => {
    const topic = offer === 'board' ? 'shop' : tables.length > 0 ? 'staff' : 'vendor';
    return standerAt(keeper, staffLook(random), topic, RAIN_TOLERANCE.sheltered, random);
  });
}

function strollAlong(plan: StrollPlan, random: Random): Stroller[] {
  const walker = new Stroller(plan, random);
  if (plan.isJogging || random() > COMPANIONS.share) return [walker];
  const beside = { ...plan, inland: plan.inland + COMPANIONS.gap };
  return [walker, new Stroller(beside, random)];
}

function createStrollers(random: Random): Stroller[] {
  const strollers: Stroller[] = [];
  for (let x = -COAST_WALKS.end; x < COAST_WALKS.end; x += COAST_WALKS.gap) {
    for (const { inland, joggers, share } of PATHS) {
      if (random() > share) continue;
      const centre = x + random() * COAST_WALKS.gap;
      const plan = { centre, inland, reach: COAST_WALKS.reach, isJogging: random() < joggers };
      strollers.push(...strollAlong(plan, random));
    }
  }
  return strollers;
}

export function createAttractions(): Attraction[] {
  const random = createRandom(733);
  const nets = PROPS.filter(({ kind }) => kind === 'volleyballNet');
  const kites = SPOTS.filter((_, index) => index % KITE.every === KITE.every - 1).map(({ x: centre }) => {
    const x = centre + KITE.along;
    const z = shoreline(x) + KITE.inland;
    return new Kite({ x, y: floorHeight(x, z), z, yaw: 0.5 }, random);
  });
  return [...nets.map((net) => new VolleyballMatch(net, random)), ...kites];
}

export function createCoastRoles(boat: BoatTrip): Role[] {
  const random = createRandom(311);
  return [
    ...SEATS.filter((seat) => seat.hasGuest).map((seat) => new Guest(seat, random)),
    ...createTalkers(random),
    ...createBarkeepers(random),
    ...createKeepers(random),
    ...EATERIES.filter(({ tables }) => tables.length >= FEWEST_TABLES_FOR_WAITER).map(
      (eatery) => new Waiter(eatery, random),
    ),
    ...createStrollers(random),
    new Boatman(boat, randomLook(random), random),
  ];
}
