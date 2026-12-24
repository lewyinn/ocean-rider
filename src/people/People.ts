import { Frustum, Group, Matrix4, Sphere, type Object3D, type PerspectiveCamera } from 'three';
import { createShirtPrint } from '../character/shirtPrint';
import { createShortsTexture } from '../character/shortsTexture';
import { Surfboard } from '../character/Surfboard';
import { BOARD_IDS, BOARDS, SHIRT_IDS, SHIRTS, SHORTS, SHORTS_IDS, type BoardId } from '../core/gear';
import type { WakeHull } from '../effects/Wake';
import type { BoatTrip } from '../player/BoatTrip';
import type { Seat, Solid } from '../world/beachLayout';
import { createBeachRoles } from './beachRoles';
import { createLineupSurfers } from './LineupSurfer';
import { Person, type Wardrobe } from './Person';
import type { Role, Surroundings } from './Role';

export interface Crowd {
  size: number;
  distance: number;
}

const SECONDS_BETWEEN_CASTINGS = 0.5;
const ACTIVE_MARGIN = 40;
const PERSON_RADIUS = 0.3;
const VIEW_RADIUS = 4;
const SHADOW_DISTANCE = 24;
const LOYALTY = 0.85;

export class People {
  readonly group = new Group();
  readonly takenSeats = new Set<Seat>();
  readonly bystanders: Solid[] = [];
  wake: WakeHull | null = null;
  private readonly roles: Role[];
  private readonly persons: Person[] = [];
  private readonly boards: Record<BoardId, Surfboard>;
  private readonly wardrobe: Wardrobe;
  private readonly frustum = new Frustum();
  private readonly viewMatrix = new Matrix4();
  private readonly bounds = new Sphere(undefined, VIEW_RADIUS);
  private crowd: Crowd = { size: 0, distance: 0 };
  private untilCasting = 0;

  constructor(
    private readonly model: Object3D,
    boat: BoatTrip,
  ) {
    this.roles = [...createBeachRoles(boat), ...createLineupSurfers()];
    this.boards = createRecord(BOARD_IDS, (id) => {
      const board = new Surfboard();
      board.reshape(BOARDS[id]);
      return board;
    });
    this.wardrobe = {
      shorts: createRecord(SHORTS_IDS, (id) => createShortsTexture(SHORTS[id])),
      shirts: createRecord(SHIRT_IDS, (id) => createShirtPrint(SHIRTS[id])),
    };
  }

  gather(crowd: Crowd): void {
    this.crowd = crowd;
    while (this.persons.length < crowd.size) this.addPerson();
    while (this.persons.length > crowd.size) this.removePerson();
    this.untilCasting = 0;
  }

  update(dt: number, camera: PerspectiveCamera, around: Surroundings): void {
    this.untilCasting -= dt;
    this.findTakenSeats(around.rain);
    this.moveNearby(dt, camera, around);
    if (this.untilCasting <= 0) this.cast(camera, around.rain);
    this.frustum.setFromProjectionMatrix(
      this.viewMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    this.bystanders.length = 0;
    this.wake = null;
    for (const person of this.persons) this.show(person, dt, camera, around.time);
  }

  recast(): void {
    this.untilCasting = 0;
  }

  dispose(): void {
    while (this.persons.length > 0) this.removePerson();
    for (const id of BOARD_IDS) this.boards[id].dispose();
    for (const id of SHORTS_IDS) this.wardrobe.shorts[id].dispose();
    for (const id of SHIRT_IDS) this.wardrobe.shirts[id].dispose();
  }

  private addPerson(): void {
    const person = new Person(this.model, this.wardrobe);
    this.persons.push(person);
    this.group.add(person.group);
  }

  private removePerson(): void {
    const person = this.persons.pop()!;
    person.leave();
    person.group.removeFromParent();
    person.dispose();
  }

  private findTakenSeats(rain: number): void {
    this.takenSeats.clear();
    for (const { rainTolerance, seat } of this.roles) {
      if (seat && rain <= rainTolerance) this.takenSeats.add(seat);
    }
  }

  private moveNearby(dt: number, camera: PerspectiveCamera, around: Surroundings): void {
    const reach = this.crowd.distance + ACTIVE_MARGIN;
    for (const role of this.roles) {
      if (role.isBusy || role.position.distanceTo(camera.position) < reach) role.update?.(dt, around);
    }
  }

  private cast(camera: PerspectiveCamera, rain: number): void {
    this.untilCasting = SECONDS_BETWEEN_CASTINGS;
    const chosen = this.nearestRoles(camera, rain);
    for (const person of this.persons) {
      if (person.role && !chosen.delete(person.role)) person.leave();
    }
    const free = this.persons.filter((person) => !person.role);
    for (const role of chosen) {
      const board = role.board ? this.boards[role.board].group.clone() : null;
      free.pop()?.take(role, board);
    }
  }

  private nearestRoles(camera: PerspectiveCamera, rain: number): Set<Role> {
    const cast = new Set(this.persons.map((person) => person.role));
    const candidates: { role: Role; distance: number }[] = [];
    for (const role of this.roles) {
      const distance = role.position.distanceTo(camera.position);
      if (distance > this.crowd.distance || rain > role.rainTolerance || role.isAway) continue;
      candidates.push({ role, distance: cast.has(role) ? distance * LOYALTY : distance });
    }
    candidates.sort((a, b) => a.distance - b.distance);
    return new Set(candidates.slice(0, this.crowd.size).map(({ role }) => role));
  }

  private show(person: Person, dt: number, camera: PerspectiveCamera, time: number): void {
    const { role } = person;
    if (!role) return;
    this.bounds.center.copy(role.position);
    const castsShadow = role.position.distanceTo(camera.position) < SHADOW_DISTANCE;
    person.update(dt, time, this.frustum.intersectsSphere(this.bounds), castsShadow);
    if (role.isSolid) this.bystanders.push({ x: role.position.x, z: role.position.z, radius: PERSON_RADIUS });
    this.wake ??= role.wake ?? null;
  }
}

function createRecord<K extends string, V>(ids: readonly K[], create: (id: K) => V): Record<K, V> {
  return Object.fromEntries(ids.map((id) => [id, create(id)])) as Record<K, V>;
}
