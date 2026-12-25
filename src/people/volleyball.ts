import { Mesh, MeshStandardMaterial, SphereGeometry, Vector3 } from 'three';
import type { Pose } from '../character/poses';
import { lerp } from '../core/math';
import { placeLocally, type StandingPlace } from '../world/places';
import { floorHeight } from '../world/terrainShape';
import type { Attraction, Moment } from './Attraction';
import { randomLook } from './looks';
import { RAIN_TOLERANCE } from './Role';
import { Stander } from './Stander';
import { createVoice } from './voices';

const FLIGHT_SECONDS = 1.45;
const PLAYER_SPOTS: readonly (readonly [x: number, z: number])[] = [
  [1.4, -1.9],
  [-1.3, -3.7],
  [-1.4, 1.9],
  [1.3, 3.7],
];
const RALLY = [0, 2, 3, 1];
const BALL = { radius: 0.14, reach: 0.52, height: 1.12, peak: 2.5, spin: 5 };
const READY = { hipDrop: 0.15, hipBack: 0.08, lean: 0.38, hand: [0.06, -0.3, 0.42], elbow: [0.6, -0.7, -0.1] };
const BUMP = { lift: 0.24, rise: 0.12, seconds: 0.42 };
const LOOK_UP = 0.45;

class VolleyballPlayer extends Stander {
  readonly isLively = true;

  constructor(
    place: StandingPlace,
    private readonly turnInRally: number,
    random: () => number,
  ) {
    const look = randomLook(random);
    super(place, look, createVoice('game', look.body, random), RAIN_TOLERANCE.sunbather, 0);
  }

  protected override act(target: Pose, time: number): void {
    const swing = this.swingAt(time);
    const { elbow, hand, hipBack, hipDrop, lean } = READY;
    target.hipY += BUMP.rise * swing - hipDrop;
    target.hipZ -= hipBack * (1 - swing);
    target.spinePitch += lean * (1 - 0.7 * swing);
    target.headPitch -= lean * (1 - 0.7 * swing) + LOOK_UP * (0.6 + 0.4 * swing);
    for (const [handName, elbowName, side] of [
      ['leftHand', 'leftElbow', 1],
      ['rightHand', 'rightElbow', -1],
    ] as const) {
      target[handName].splice(0, 3, side * hand[0], hand[1] + BUMP.lift * swing, hand[2]);
      target[elbowName].splice(0, 3, side * elbow[0], elbow[1], elbow[2]);
    }
  }

  private swingAt(time: number): number {
    const rally = RALLY.length * FLIGHT_SECONDS;
    const sinceHit = (time - this.turnInRally * FLIGHT_SECONDS + rally * 1.5) % rally;
    const offset = sinceHit - rally / 2;
    return Math.max(0, 1 - (offset / BUMP.seconds) ** 2);
  }
}

export class VolleyballMatch implements Attraction {
  readonly roles: readonly VolleyballPlayer[];
  readonly object: Mesh;
  private readonly hits: Vector3[];

  constructor(net: StandingPlace, random: () => number) {
    this.roles = PLAYER_SPOTS.map(([x, z], index) => {
      const at = placeLocally(net, x, z);
      const yaw = net.yaw + (z > 0 ? Math.PI : 0);
      const place = { ...at, y: floorHeight(at.x, at.z), yaw };
      return new VolleyballPlayer(place, RALLY.indexOf(index), random);
    });
    this.hits = RALLY.map((index) => this.hitPoint(this.roles[index]));
    const material = new MeshStandardMaterial({ color: 0xffc928, roughness: 0.6 });
    this.object = new Mesh(new SphereGeometry(BALL.radius, 18, 12), material);
    this.object.castShadow = true;
  }

  update({ rain, time }: Moment): void {
    const { hits, object } = this;
    object.visible = rain <= RAIN_TOLERANCE.sunbather;
    const flight = time / FLIGHT_SECONDS;
    const index = Math.floor(flight);
    const share = flight - index;
    const from = hits[index % hits.length];
    const to = hits[(index + 1) % hits.length];
    object.position.lerpVectors(from, to, share);
    object.position.y = lerp(from.y, to.y, share) + 4 * BALL.peak * share * (1 - share);
    object.rotation.set(time * BALL.spin, 0, time * BALL.spin * 0.6);
  }

  private hitPoint({ position, rotation }: VolleyballPlayer): Vector3 {
    return new Vector3(0, BALL.height, BALL.reach).applyQuaternion(rotation).add(position);
  }
}
