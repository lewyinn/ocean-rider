import { Frustum, Group, Matrix4, Mesh, Sphere, type Object3D, type PerspectiveCamera } from 'three';
import { createShirtPrint } from '../character/shirtPrint';
import { createShortsTexture } from '../character/shortsTexture';
import { Surfboard } from '../character/Surfboard';
import { preparePerson } from '../character/surferMaterials';
import { BOARD_IDS, BOARDS, SHIRT_IDS, SHIRTS, SHORTS, SHORTS_IDS, type BoardId } from '../core/gear';
import type { WakeHull } from '../effects/Wake';
import type { BoatTrip } from '../player/BoatTrip';
import type { Seat, Solid } from '../world/places';
import type { Attraction } from './Attraction';
import { BodyModel } from './BodyModel';
import { createPattern, PATTERN_IDS } from './clothPatterns';
import { createAttractions, createCoastRoles } from './coastRoles';
import { DistantCrowd } from './DistantCrowd';
import { createLineupSurfers } from './LineupSurfer';
import { BODY_IDS, PRINT_IDS, type BodyId } from './looks';
import { Person, type Wardrobe } from './Person';
import type { Role, Surroundings } from './Role';

export interface Crowd {
  size: number;
  distance: number;
  farthest: number;
}

export interface CoastMoment extends Surroundings {
  wind: number;
}

const SECONDS_BETWEEN_CASTINGS = 0.4;
const ACTIVE_MARGIN = 20;
const MOST_DISTANT_FIGURES = 160;
const ATTRACTION_DISTANCE = 420;
const PERSON_RADIUS = 0.3;
const VIEW_RADIUS = 4;
const SHADOW_DISTANCE = 24;
const LOYALTY = 0.85;
const LIVELY_BONUS = 0.75;
const BEHIND_CAMERA = 1.6;

export class People {
  readonly group = new Group();
  readonly takenSeats = new Set<Seat>();
  readonly bystanders: Solid[] = [];
  wake: WakeHull | null = null;
  private readonly roles: Role[];
  private readonly attractions: Attraction[] = createAttractions();
  private readonly models: Record<BodyId, BodyModel>;
  private readonly persons: Person[] = [];
  private readonly boards: Record<BoardId, Surfboard>;
  private readonly wardrobe: Wardrobe;
  private readonly distantCrowd: DistantCrowd;
  private nearby: Role[] = [];
  private readonly frustum = new Frustum();
  private readonly viewMatrix = new Matrix4();
  private readonly bounds = new Sphere(undefined, VIEW_RADIUS);
  private crowd: Crowd = { size: 0, distance: 0, farthest: 0 };
  private untilCasting = 0;

  constructor(scenes: Record<BodyId, Object3D>, boat: BoatTrip) {
    const performers = this.attractions.flatMap(({ roles }) => roles);
    this.roles = [...createCoastRoles(boat), ...performers, ...createLineupSurfers()];
    this.models = createRecord(BODY_IDS, (id) => {
      preparePerson(scenes[id]);
      return new BodyModel(id, scenes[id]);
    });
    this.boards = createRecord(BOARD_IDS, (id) => {
      const board = new Surfboard();
      board.reshape(BOARDS[id]);
      return board;
    });
    this.wardrobe = {
      ...createRecord(SHORTS_IDS, (id) => createShortsTexture(SHORTS[id])),
      ...createRecord(SHIRT_IDS, (id) => createShirtPrint(SHIRTS[id])),
      ...createRecord(PATTERN_IDS, createPattern),
    };
    this.distantCrowd = new DistantCrowd({ man: this.models.man1, woman: this.models.woman1 }, MOST_DISTANT_FIGURES);
    this.group.add(this.distantCrowd.group, ...this.attractions.map(({ object }) => object));
  }

  gather(crowd: Crowd): void {
    this.crowd = crowd;
    while (this.persons.length > crowd.size) this.removePerson(this.persons[this.persons.length - 1]);
    this.untilCasting = 0;
  }

  update(dt: number, camera: PerspectiveCamera, around: CoastMoment): void {
    this.untilCasting -= dt;
    this.showAttractions(camera, around);
    for (const role of this.nearby) role.update?.(dt, around);
    if (this.untilCasting <= 0) this.cast(camera, around.rain);
    this.frustum.setFromProjectionMatrix(
      this.viewMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    this.bystanders.length = 0;
    this.wake = null;
    const cast = new Set<Role>();
    for (const person of this.persons) {
      if (person.role) cast.add(person.role);
      this.show(person, dt, camera, around.time);
    }
    this.distantCrowd.show(this.nearby.filter((role) => !cast.has(role) && isPresent(role, around.rain)));
  }

  nearestSpeaker(x: number, z: number, reach: number): Role | null {
    let nearest: Role | null = null;
    let nearestDistance = reach;
    for (const { role } of this.persons) {
      if (!role?.voice || !role.attention) continue;
      const distance = Math.hypot(role.position.x - x, role.position.z - z);
      if (distance >= nearestDistance) continue;
      nearest = role;
      nearestDistance = distance;
    }
    return nearest;
  }

  recast(): void {
    this.untilCasting = 0;
  }

  dispose(): void {
    while (this.persons.length > 0) this.removePerson(this.persons[0]);
    for (const id of BODY_IDS) this.models[id].dispose();
    for (const id of BOARD_IDS) this.boards[id].dispose();
    for (const id of PRINT_IDS) this.wardrobe[id].dispose();
    for (const { object } of this.attractions) {
      object.traverse((part) => {
        if (part instanceof Mesh) part.geometry.dispose();
      });
    }
    this.distantCrowd.dispose();
  }

  private addPerson(body: BodyId): Person {
    const person = new Person(this.models[body], this.wardrobe);
    this.persons.push(person);
    this.group.add(person.group);
    return person;
  }

  private removePerson(person: Person): void {
    this.persons.splice(this.persons.indexOf(person), 1);
    person.leave();
    person.group.removeFromParent();
    person.dispose();
  }

  private showAttractions(camera: PerspectiveCamera, moment: CoastMoment): void {
    for (const attraction of this.attractions) {
      const isNear = attraction.roles[0].position.distanceTo(camera.position) < ATTRACTION_DISTANCE;
      attraction.object.visible = isNear;
      if (isNear) attraction.update(moment);
    }
  }

  private findNearby(camera: PerspectiveCamera): void {
    const reach = this.crowd.farthest + ACTIVE_MARGIN;
    this.nearby = this.roles.filter((role) => role.isBusy || role.position.distanceTo(camera.position) < reach);
  }

  private findTakenSeats(rain: number): void {
    this.takenSeats.clear();
    for (const { rainTolerance, seat } of this.nearby) {
      if (seat && rain <= rainTolerance) this.takenSeats.add(seat);
    }
  }

  private cast(camera: PerspectiveCamera, rain: number): void {
    this.untilCasting = SECONDS_BETWEEN_CASTINGS;
    this.findNearby(camera);
    this.findTakenSeats(rain);
    const chosen = this.chooseRoles(camera, rain);
    for (const person of this.persons) {
      if (person.role && !chosen.delete(person.role)) person.leave();
    }
    for (const role of chosen) this.personFor(role.look.body).take(role, this.boardFor(role));
  }

  private boardFor({ board }: Role): Group | null {
    return board ? this.boards[board].group.clone() : null;
  }

  private personFor(body: BodyId): Person {
    const free = this.persons.filter((person) => !person.role);
    const match = free.find((person) => person.model.id === body);
    if (match) return match;
    if (this.persons.length >= this.crowd.size) this.removePerson(free[0]);
    return this.addPerson(body);
  }

  private chooseRoles(camera: PerspectiveCamera, rain: number): Set<Role> {
    const cast = new Set(this.persons.map((person) => person.role));
    const ahead = camera.getWorldDirection(this.bounds.center).clone();
    const candidates: { role: Role; distance: number }[] = [];
    for (const role of this.nearby) {
      const offset = this.bounds.center.copy(role.position).sub(camera.position);
      const distance = offset.length();
      if (distance > this.crowd.distance || !isPresent(role, rain)) continue;
      const loyalty = cast.has(role) ? LOYALTY : 1;
      const interest = role.isLively ? LIVELY_BONUS : 1;
      const placement = offset.dot(ahead) < 0 ? BEHIND_CAMERA : 1;
      candidates.push({ role, distance: distance * loyalty * interest * placement });
    }
    candidates.sort((a, b) => a.distance - b.distance);
    return new Set(candidates.slice(0, this.crowd.size).map(({ role }) => role));
  }

  private show(person: Person, dt: number, camera: PerspectiveCamera, time: number): void {
    const { role } = person;
    if (!role) return;
    this.bounds.center.copy(role.position);
    const distance = role.position.distanceTo(camera.position);
    person.update(dt, time, distance, this.frustum.intersectsSphere(this.bounds), distance < SHADOW_DISTANCE);
    if (role.isSolid) this.bystanders.push({ x: role.position.x, z: role.position.z, radius: PERSON_RADIUS });
    this.wake ??= role.wake ?? null;
  }
}

function isPresent({ isAway, rainTolerance }: Role, rain: number): boolean {
  return !isAway && rain <= rainTolerance;
}

function createRecord<K extends string, V>(ids: readonly K[], create: (id: K) => V): Record<K, V> {
  return Object.fromEntries(ids.map((id) => [id, create(id)])) as Record<K, V>;
}
