import RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { BOARDS, type BoardDesign, type BoardShape, type RideFeel } from '../core/gear';
import { clamp, wrapAngle } from '../core/math';
import { LINEUP_Z, SurfaceSample, WaveField } from '../waves/WaveField';
import { COAST_REACH, floorHeight } from '../world/terrainShape';

export const STEP = 1 / 120;

const GRAVITY = 9.81;
const WATER_DENSITY = 1025;
const BOARD = { halfThickness: 0.03, area: 0.62, mass: 3.4 };
const LOOSE_BOARD_INERTIA = { x: 1.1, y: 1.2, z: 0.12 };
const RIDDEN_BOARD_INERTIA = { x: 13, y: 9, z: 3.2 };
const RIDER_MASS = 72;
const PADDLE = { thrust: 165, topSpeed: 3.6, sprintThrust: 0.6, sprintTopSpeed: 1.4 };
const CRUISE = { thrust: 1.8, topSpeed: 7.4 };
const DIVE = { calmFlow: 0.9, flatFace: 0.85 };
const SEA_LIMIT = { x: COAST_REACH + 150, z: -760 };
const CURRENT = { along: COAST_REACH - 100, seaward: -560, width: 100, acceleration: 9, speed: 3 };
const RIDE = {
  topSpeed: 19,
  airDrag: 0.2,
  drive: 520,
  cruise: 1.5,
  forwardLean: 0.15,
  drop: 420,
  carve: 260,
  pump: 1300,
};
const TURN = { radius: 3.3, slowest: 1.6, fastest: 3.8 };
const PUMP_CONTACT = 12;
const YAW_GRIP = 220;
const ESCAPE = { depth: 0.12, gain: 9, fastest: 9 };
const SWIMMER_RISE = { depth: 0.2, gain: 4, fastest: 2.4 };
const HELD_UNDER = { depth: 1.8, gain: 4, fastest: 3.2 };
const CEILING_NORMAL = -0.15;
const STEEPEST_DECK = 0.45;
const RIGHTING = 3;
const WHITEWATER = {
  start: 5.5,
  ramp: 2,
  level: 0.85,
  lead: 1.55,
  wall: 0.7,
  back: -0.4,
  lowestTop: 0.62,
  gain: 1.5,
  response: 5,
  push: 28,
};
const REALIGN = { gain: 6, fastest: 7, smallestAngle: 0.5 };
const HANDS_OFF_STEER = 0.15;
const WAVE_PICKUP = { force: 420, speed: 1.15, turnRate: 1.6, widestHeading: 1.8 };
const AIR_LEVEL = { amount: 0.8, landingDistance: 1.4, gain: 5, stiffness: 6 };
const AIR_SPIN_STIFFNESS = 150;
const CARVE_RESPONSE = 0.75;
const AIR_CARRY = { speed: 1.3, gain: 6, acceleration: 30 };
const LEASH_PLUG_FROM_TAIL = 0.08;
const LAUNCH_SECONDS = 0.15;
const LAUNCH_AWAY_FROM_FACE = 0.8;
const ORIGIN = { x: 0, y: 0, z: 0 };
const NO_ROTATION = { x: 0, y: 0, z: 0, w: 1 };
const HULL_SECTIONS = [
  { along: -0.925, across: 0.516 },
  { along: -0.484, across: 0.873 },
  { along: 0, across: 0.992 },
  { along: 0.484, across: 0.833 },
  { along: 0.903, across: 0.317 },
];
const POINT_COUNT = HULL_SECTIONS.length * 3;
const NOSE_SECTION = 0.86;
const TAIL_SECTION = -0.43;

type RideMode = 'prone' | 'stand' | 'free' | 'carried';

export interface BoardInput {
  steer: number;
  trim: number;
  paddle: number;
  brake: number;
  crouch: number;
  drive: number;
  release: number;
  sprint: number;
  pump: number;
  spinRate: number;
  realign: boolean;
}

export const neutralInput = (): BoardInput => ({
  steer: 0,
  trim: 0,
  paddle: 0,
  brake: 0,
  crouch: 0,
  drive: 0,
  release: 0,
  sprint: 0,
  pump: 0,
  spinRate: 0,
  realign: false,
});

export interface BoardTelemetry {
  speed: number;
  slip: number;
  wet: number;
  airTime: number;
  noseDepth: number;
  align: number;
  k: number;
  rel: number;
  foam: number;
  impact: number;
  yawRate: number;
  lean: number;
}

const CARRIED_TELEMETRY: Partial<BoardTelemetry> = {
  speed: 0,
  slip: 0,
  wet: 0,
  airTime: 0,
  k: -8,
  rel: 0,
  foam: 0,
  impact: 0,
  yawRate: 0,
  lean: 0,
};

export function rocker(z: number, halfLength: number): number {
  const nose = Math.max(0, z / halfLength);
  const tail = Math.max(0, -z / halfLength);
  return 0.125 * nose * nose * nose + 0.045 * tail * tail * tail - 0.03;
}

function createHullPoints({ halfLength, halfWidth }: BoardShape): Vector3[] {
  return HULL_SECTIONS.flatMap(({ along, across }) => {
    const z = along * halfLength;
    return [-1, 0, 1].map((side) => new Vector3(side * across * halfWidth, rocker(z, halfLength), z));
  });
}

function resist(force: Vector3, axisX: number, axisY: number, axisZ: number, speed: number, damping: number): void {
  force.x -= axisX * speed * damping;
  force.y -= axisY * speed * damping;
  force.z -= axisZ * speed * damping;
}

export class BoardPhysics {
  readonly position = new Vector3();
  readonly rotation = new Quaternion();
  readonly velocity = new Vector3();
  readonly angular = new Vector3();
  readonly normal = new Vector3(0, 1, 0);
  readonly swimmer = new Vector3();
  readonly swimmerVelocity = new Vector3();
  readonly tel: BoardTelemetry = {
    speed: 0,
    slip: 0,
    wet: 1,
    airTime: 0,
    noseDepth: 0,
    align: 1,
    k: -8,
    rel: 0,
    foam: 0,
    impact: 0,
    yawRate: 0,
    lean: 0,
  };
  assist = 0.6;
  feel: RideFeel = BOARDS.allround.feel;

  private shape: BoardShape = BOARDS.allround.shape;
  private hullPoints = createHullPoints(this.shape);
  private readonly world: RAPIER.World;
  private readonly board: RAPIER.RigidBody;
  private readonly boardCollider: RAPIER.Collider;
  private readonly body: RAPIER.RigidBody;
  private leash: RAPIER.ImpulseJoint | null = null;
  private mode: RideMode = 'prone';
  private heading = 0;
  private launchTimeLeft = 0;
  private secondsUnder = 0;
  private carveRate = 0;
  private diveAmount = 0;

  private readonly surface = new SurfaceSample();
  private readonly hull = { wet: 0, slip: 0, impact: 0, noseDepth: 0, k: 0, rel: 0, foam: 0 };
  private readonly force = new Vector3();
  private readonly torque = new Vector3();
  private readonly pointForce = new Vector3();
  private readonly pointPosition = new Vector3();
  private readonly pointOffset = new Vector3();
  private readonly pointVelocity = new Vector3();
  private readonly flow = new Vector3();
  private readonly fwd = new Vector3();
  private readonly up = new Vector3();
  private readonly side = new Vector3();
  private readonly averageNormal = new Vector3();
  private readonly targetUp = new Vector3();
  private readonly scratch = new Vector3();

  static init(): Promise<void> {
    return RAPIER.init();
  }

  constructor(private readonly waves: WaveField) {
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = STEP;
    this.board = this.createBoard();
    this.boardCollider = this.createBoardCollider();
    this.body = this.createRiderBody();
    this.createSeabed();
    this.setMode('prone');
  }

  get isLaunching(): boolean {
    return this.launchTimeLeft > 0;
  }

  get isHeldUnder(): boolean {
    return this.secondsUnder > 0;
  }

  angleOffTravel(): number {
    this.scratch.set(0, 0, 1).applyQuaternion(this.rotation);
    return wrapAngle(Math.atan2(this.scratch.x, this.scratch.z) - Math.atan2(this.velocity.x, this.velocity.z));
  }

  setMode(mode: RideMode): void {
    if (this.leash) {
      this.world.removeImpulseJoint(this.leash, true);
      this.leash = null;
    }
    this.mode = mode;
    this.carveRate = 0;
    const free = mode === 'free';
    this.board.setAdditionalMassProperties(this.totalMass(), ORIGIN, this.inertia(), NO_ROTATION, true);
    this.board.setLinearDamping(free ? 0.6 : 0);
    this.board.setAngularDamping(free ? 2.5 : 0.4);
    this.body.setEnabled(free);
    if (free) {
      const plug = { x: 0, y: 0.05, z: LEASH_PLUG_FROM_TAIL - this.shape.halfLength };
      const rope = RAPIER.JointData.rope(2.1, plug, { x: 0, y: -0.7, z: 0 });
      this.leash = this.world.createImpulseJoint(rope, this.board, this.body, true);
    }
  }

  useBoard({ feel, shape }: BoardDesign): void {
    this.feel = feel;
    this.shape = shape;
    this.hullPoints = createHullPoints(shape);
    this.boardCollider.setHalfExtents({ x: shape.halfWidth, y: BOARD.halfThickness, z: shape.halfLength });
    this.board.setAdditionalMassProperties(this.totalMass(), ORIGIN, this.inertia(), NO_ROTATION, true);
  }

  carry(position: Vector3, rotation: Quaternion): void {
    this.board.setTranslation(position, true);
    this.board.setRotation(rotation, true);
    this.board.setLinvel(ORIGIN, true);
    this.board.setAngvel(ORIGIN, true);
    Object.assign(this.tel, CARRIED_TELEMETRY);
    this.sync();
  }

  eject(impulse: Vector3, secondsUnder: number): void {
    this.secondsUnder = secondsUnder;
    this.scratch.set(0, 1, 0).applyQuaternion(this.rotation);
    const bodyPosition = this.position.clone().addScaledVector(this.scratch, 0.95);
    this.setMode('free');
    this.body.setTranslation(bodyPosition, true);
    this.body.setRotation(this.rotation, true);
    this.body.setLinvel(this.velocity.clone().multiplyScalar(0.85).add(impulse), true);
    this.body.setAngvel({ x: impulse.z * 1.2, y: 1.5, z: -impulse.x * 1.2 }, true);
    this.swimmer.copy(bodyPosition);
  }

  place(x: number, z: number, yaw: number, speed = 0): void {
    const y = this.waves.height(x, z) + 0.05;
    this.board.setTranslation({ x, y, z }, true);
    this.rotation.setFromAxisAngle(this.scratch.set(0, 1, 0), yaw);
    this.board.setRotation(this.rotation, true);
    this.board.setLinvel({ x: Math.sin(yaw) * speed, y: 0, z: Math.cos(yaw) * speed }, true);
    this.board.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.tel.airTime = 0;
    this.tel.impact = 0;
    this.launchTimeLeft = 0;
    this.heading = yaw;
    this.normal.set(0, 1, 0);
    this.sync();
  }

  pop(strength: number): void {
    const impulse = this.totalMass() * strength * Math.min(1, 0.7 + this.tel.wet * 2);
    const awayFromFace = impulse * LAUNCH_AWAY_FROM_FACE;
    this.launchTimeLeft = LAUNCH_SECONDS;
    this.board.applyImpulse({ x: this.normal.x * awayFromFace, y: impulse, z: this.normal.z * awayFromFace }, true);
  }

  waterNear(point: Vector3): Readonly<SurfaceSample> {
    return this.waves.sample(point.x, point.y, point.z, this.surface);
  }

  step(input: BoardInput, h = STEP): void {
    if (this.mode === 'carried') return;
    this.sync();
    this.updateAxes();
    this.force.set(0, 0, 0);
    this.torque.set(0, 0, 0);
    this.applyHydrodynamics(input);
    const speed = this.velocity.length();
    if (this.mode !== 'free') this.applyRider(input, speed);
    this.applyCoastalCurrent();

    this.board.resetForces(false);
    this.board.resetTorques(false);
    this.board.addForce(this.force, true);
    this.board.addTorque(this.torque, true);
    if (this.mode === 'free') this.stepSwimmer(h);
    this.world.timestep = h;
    this.world.step();
    this.sync();
    this.keepInBounds();
    this.launchTimeLeft = Math.max(0, this.launchTimeLeft - h);
    this.updateTelemetry(speed, h);
  }

  swimmerRotation(q: Quaternion): Quaternion {
    return q.copy(this.body.rotation() as Quaternion);
  }

  swimmerDepth(): number {
    return -this.waves.sample(this.swimmer.x, this.swimmer.y, this.swimmer.z, this.surface).dist;
  }

  swim(dir: Vector3): void {
    const velocity = this.body.linvel();
    const impulse = {
      x: (dir.x * 1.7 - velocity.x) * RIDER_MASS * 0.03,
      y: 0,
      z: (dir.z * 1.7 - velocity.z) * RIDER_MASS * 0.03,
    };
    this.body.applyImpulse(impulse, true);
  }

  dispose(): void {
    this.world.free();
  }

  private createBoard(): RAPIER.RigidBody {
    return this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCanSleep(false).setCcdEnabled(true));
  }

  private createBoardCollider(): RAPIER.Collider {
    const { halfLength, halfWidth } = this.shape;
    const description = RAPIER.ColliderDesc.cuboid(halfWidth, BOARD.halfThickness, halfLength);
    return this.world.createCollider(description.setDensity(0).setFriction(0.4), this.board);
  }

  private createRiderBody(): RAPIER.RigidBody {
    const description = RAPIER.RigidBodyDesc.dynamic().setCanSleep(false).setLinearDamping(0.1).setAngularDamping(1.5);
    const body = this.world.createRigidBody(description);
    this.world.createCollider(RAPIER.ColliderDesc.capsule(0.5, 0.2).setDensity(0).setFriction(0.3), body);
    body.setAdditionalMassProperties(RIDER_MASS, ORIGIN, { x: 9, y: 2, z: 9 }, NO_ROTATION, true);
    return body;
  }

  private createSeabed(): void {
    const columns = 110;
    const rows = 48;
    const width = 2 * SEA_LIMIT.x + 200;
    const vertices = new Float32Array(columns * rows * 3);
    const indices: number[] = [];
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < columns; i++) {
        const x = (i / (columns - 1) - 0.5) * width;
        const z = -470 + (j / (rows - 1)) * 520;
        const vertex = j * columns + i;
        vertices.set([x, floorHeight(x, z), z], vertex * 3);
        if (i < columns - 1 && j < rows - 1) {
          const below = vertex + columns;
          indices.push(vertex, below, vertex + 1, vertex + 1, below, below + 1);
        }
      }
    }
    this.world.createCollider(RAPIER.ColliderDesc.trimesh(vertices, new Uint32Array(indices)).setFriction(0.8));
  }

  private totalMass(): number {
    return this.mode === 'free' ? BOARD.mass : BOARD.mass + RIDER_MASS;
  }

  private inertia(): { x: number; y: number; z: number } {
    const { x, y, z } = this.mode === 'free' ? LOOSE_BOARD_INERTIA : RIDDEN_BOARD_INERTIA;
    const lengthening = (this.shape.halfLength / BOARDS.allround.shape.halfLength) ** 2;
    return { x: x * lengthening, y: y * lengthening, z };
  }

  private sync(): void {
    this.position.copy(this.board.translation() as Vector3);
    this.rotation.copy(this.board.rotation() as Quaternion);
    this.velocity.copy(this.board.linvel() as Vector3);
    this.angular.copy(this.board.angvel() as Vector3);
  }

  private updateAxes(): void {
    this.fwd.set(0, 0, 1).applyQuaternion(this.rotation);
    this.up.set(0, 1, 0).applyQuaternion(this.rotation);
    this.side.set(1, 0, 0).applyQuaternion(this.rotation);
  }

  private applyHydrodynamics(input: BoardInput): void {
    const { hull, averageNormal } = this;
    const mass = this.totalMass();
    const maxDamping = (mass * 0.42) / (STEP * POINT_COUNT);
    hull.wet = 0;
    hull.slip = 0;
    hull.impact = 0;
    hull.noseDepth = 0;
    hull.k = 0;
    hull.rel = 0;
    hull.foam = 0;
    averageNormal.set(0, 0, 0);
    this.diveAmount = this.mode === 'prone' ? this.headingOut() * input.paddle : 0;
    for (let i = 0; i < POINT_COUNT; i++) this.applyHullPoint(this.hullPoints[i], input, mass, maxDamping);
    hull.wet /= POINT_COUNT;
    hull.slip /= Math.max(1, hull.wet * POINT_COUNT);
    hull.k /= POINT_COUNT;
    hull.rel /= POINT_COUNT;
    hull.foam /= POINT_COUNT;
    averageNormal.normalize();
    this.normal.lerp(averageNormal, 0.12).normalize();
  }

  private applyHullPoint(point: Vector3, input: BoardInput, mass: number, maxDamping: number): void {
    const { surface, hull, averageNormal, pointPosition, pointOffset, pointVelocity, flow } = this;
    pointOffset.copy(point).applyQuaternion(this.rotation);
    pointPosition.copy(this.position).add(pointOffset);
    this.waves.sample(pointPosition.x, pointPosition.y, pointPosition.z, surface);
    if (this.diveAmount > 0) this.diveUnderWave(surface);
    hull.k += surface.k;
    hull.rel += surface.rel;
    hull.foam += surface.foam;
    if (surface.ny < CEILING_NORMAL) return;
    averageNormal.x += surface.nx;
    averageNormal.y += surface.ny;
    averageNormal.z += surface.nz;
    const depth = -surface.dist;
    if (point.z > NOSE_SECTION * this.shape.halfLength && point.x === 0) hull.noseDepth = depth;
    if (depth <= -0.01) return;

    const wetness = Math.min(1, (depth + 0.01) / 0.05);
    hull.wet += wetness;
    pointVelocity.copy(this.angular).cross(pointOffset).add(this.velocity);
    flow.set(pointVelocity.x - surface.vx, pointVelocity.y - surface.vy, pointVelocity.z - surface.vz);
    const flowSpeed = flow.length();
    this.setBuoyancy(depth, mass);
    this.addSlamming(wetness, maxDamping, this.escapeSpeed(depth));
    this.addPlaningLift(flowSpeed, wetness, maxDamping);
    this.addSideResistance(point, input, flowSpeed, wetness, maxDamping);
    this.addForwardDrag(input, wetness);
    this.accumulatePointForce();
  }

  private diveUnderWave(surface: SurfaceSample): void {
    if (!surface.wave) return;
    const calm = 1 - DIVE.calmFlow * this.diveAmount;
    surface.vx *= calm;
    surface.vy *= calm;
    surface.vz *= calm;
    surface.nx *= 1 - DIVE.flatFace * this.diveAmount;
    surface.nz *= 1 - DIVE.flatFace * this.diveAmount;
    const length = Math.hypot(surface.nx, surface.ny, surface.nz) || 1;
    surface.nx /= length;
    surface.ny = Math.abs(surface.ny) / length;
    surface.nz /= length;
  }

  private setBuoyancy(depth: number, mass: number): void {
    const { surface } = this;
    const buoyancy = this.mode === 'free' ? 2.6 : this.mode === 'prone' ? 2.2 : 1.5;
    const lift = (buoyancy * mass * GRAVITY * Math.min(1.6, Math.max(0, depth) / 0.085)) / POINT_COUNT;
    const deep = Math.min(1, Math.max(0, depth - 0.2) / 0.5);
    this.pointForce.set(
      surface.nx * lift * (1 - deep),
      (surface.ny + (1 - surface.ny) * deep) * lift,
      surface.nz * lift * (1 - deep),
    );
  }

  private escapeSpeed(depth: number): number {
    if (this.mode === 'free' || this.diveAmount > 0) return 0;
    return clamp((depth - ESCAPE.depth) * ESCAPE.gain, 0, ESCAPE.fastest);
  }

  private addSlamming(wetness: number, maxDamping: number, escapeSpeed: number): void {
    const { surface, hull, flow } = this;
    const normalSpeed = flow.x * surface.nx + flow.y * surface.ny + flow.z * surface.nz;
    if (normalSpeed < 0) hull.impact = Math.max(hull.impact, -normalSpeed);
    else if (this.isLaunching) return;
    const excessSpeed = normalSpeed - escapeSpeed;
    const pressure = 0.5 * WATER_DENSITY * (BOARD.area / POINT_COUNT) * (2.2 + Math.abs(excessSpeed)) * 1.5;
    const damping = Math.min(maxDamping, pressure) * wetness;
    resist(this.pointForce, surface.nx, surface.ny, surface.nz, excessSpeed, damping);
  }

  private addPlaningLift(flowSpeed: number, wetness: number, maxDamping: number): void {
    const { up } = this;
    const verticalSpeed = this.flow.dot(up);
    if (verticalSpeed >= 0) return;
    const pressure = 0.5 * WATER_DENSITY * (BOARD.area / POINT_COUNT) * flowSpeed * 2.3;
    const damping = Math.min(maxDamping, pressure) * wetness;
    resist(this.pointForce, up.x, up.y, up.z, verticalSpeed, damping);
  }

  private addSideResistance(
    point: Vector3,
    input: BoardInput,
    flowSpeed: number,
    wetness: number,
    maxDamping: number,
  ): void {
    const { side } = this;
    const free = this.mode === 'free';
    const sideSpeed = this.flow.dot(side) - this.carveRate * point.z;
    this.hull.slip += Math.abs(sideSpeed) * wetness;
    const finGrip = point.z < TAIL_SECTION * this.shape.halfLength ? 1.9 * (1 - 0.8 * input.release) : 0.75;
    const railGrip = free ? 3 : 14 + 26 * flowSpeed;
    const damping = Math.min(maxDamping, railGrip * finGrip * (free ? 0.4 : 1)) * wetness;
    resist(this.pointForce, side.x, side.y, side.z, sideSpeed, damping);
  }

  private addForwardDrag(input: BoardInput, wetness: number): void {
    const { fwd } = this;
    const prone = this.mode === 'prone';
    const forwardSpeed = this.flow.dot(fwd);
    const planing = Math.min(1, Math.abs(forwardSpeed) / 4);
    const linearDrag = prone ? 26 * (1 - planing) + 8 : 4;
    const quadraticDrag = prone ? 2.1 : 0.8 + 24 * input.brake + 1.1 * Math.max(0, -input.trim);
    const damping = ((linearDrag + quadraticDrag * Math.abs(forwardSpeed)) / POINT_COUNT) * wetness;
    resist(this.pointForce, fwd.x, fwd.y, fwd.z, forwardSpeed, damping);
  }

  private accumulatePointForce(): void {
    const { force, torque, pointForce, pointOffset } = this;
    force.x += pointForce.x;
    force.y += pointForce.y;
    force.z += pointForce.z;
    torque.x += pointOffset.y * pointForce.z - pointOffset.z * pointForce.y;
    torque.y += pointOffset.z * pointForce.x - pointOffset.x * pointForce.z;
    torque.z += pointOffset.x * pointForce.y - pointOffset.y * pointForce.x;
  }

  private applyRider(input: BoardInput, speed: number): void {
    this.waves.sample(this.position.x, this.position.y, this.position.z, this.surface);
    const forwardSpeed = this.velocity.dot(this.fwd);
    if (this.mode === 'prone') this.applyPaddling(input, forwardSpeed);
    else this.applyStanding(input, speed);
    this.applyRiderBalance(input, this.assistedSteer(input.steer, speed), speed, forwardSpeed);
    if (input.spinRate !== 0) this.applyAirSpin(input.spinRate);
    if (this.mode !== 'stand') return;
    if (this.tel.airTime > 0) this.carryWithWave();
    else this.pushAheadOfWhitewater();
  }

  private whitewaterShare(): number {
    return clamp((this.surface.k - WHITEWATER.start) / WHITEWATER.ramp, 0, 1);
  }

  private pushAheadOfWhitewater(): void {
    const { wave } = this.surface;
    const share = this.whitewaterShare();
    if (!wave || share <= 0) return;
    const metresAhead = WaveField.metresAhead(wave, this.position.x, this.position.z);
    const metresShort = WHITEWATER.lead * wave.H - metresAhead;
    const isOnTop = metresAhead < WHITEWATER.wall * wave.H && this.surface.rel > WHITEWATER.lowestTop;
    if (metresShort < 0 || metresAhead < WHITEWATER.back * wave.H || isOnTop) return;
    const speedShortfall = wave.c + metresShort * WHITEWATER.gain - this.velocity.z;
    this.force.z += share * this.totalMass() * clamp(speedShortfall * WHITEWATER.response, 0, WHITEWATER.push);
  }

  private carryWithWave(): void {
    const { wave } = this.surface;
    if (!wave) return;
    const speedShortfall = wave.c * AIR_CARRY.speed - this.velocity.z;
    this.force.z += this.totalMass() * clamp(speedShortfall * AIR_CARRY.gain, 0, AIR_CARRY.acceleration);
  }

  private applyStanding(input: BoardInput, speed: number): void {
    this.force.addScaledVector(this.velocity, -RIDE.airDrag * speed * (1 - 0.35 * input.crouch));
    const { wet } = this.hull;
    const glide = (this.waveDrive(input, speed) + this.speedBoost(input, speed)) * Math.min(1, wet * 2);
    const push = this.pumpDrive(input, speed) * Math.min(1, wet * PUMP_CONTACT);
    this.force.addScaledVector(this.fwd, glide + push);
  }

  private pumpDrive(input: BoardInput, speed: number): number {
    return RIDE.pump * input.pump * Math.max(0, 1 - speed / this.topSpeed());
  }

  private topSpeed(): number {
    return RIDE.topSpeed * this.feel.speed;
  }

  private waveDrive(input: BoardInput, speed: number): number {
    const { wave, k } = this.surface;
    if (!wave || k > 9) return 0;
    const cruiseSpeed = wave.c * (RIDE.cruise + RIDE.forwardLean * input.trim);
    const headroom = Math.max(0, 1 - speed / cruiseSpeed);
    const metresAhead = WaveField.metresAhead(wave, this.position.x, this.position.z);
    const isOutrunning = this.fwd.z > 0.3 ? clamp(metresAhead / (2.5 * wave.H) - 1, 0, 1) : 0;
    return RIDE.drive * headroom * (1 - input.brake) * (1 - isOutrunning);
  }

  private speedBoost(input: BoardInput, speed: number): number {
    const headroom = Math.max(0, 1 - speed / this.topSpeed());
    const descent = clamp(-this.velocity.y / 5, 0, 1);
    const drop = RIDE.drop * descent * (1 - input.brake);
    return (drop + RIDE.carve * Math.abs(input.steer)) * headroom;
  }

  private applyAirSpin(spinRate: number): void {
    const air = 1 - Math.min(1, this.hull.wet * 2.2);
    const rateError = spinRate - this.angular.dot(this.up);
    this.torque.addScaledVector(this.up, rateError * AIR_SPIN_STIFFNESS * air);
  }

  private applyPaddling(input: BoardInput, forwardSpeed: number): void {
    const { wet } = this.hull;
    if (wet <= 0.2) return;
    const cruise = this.headingOut();
    const { paddling } = this.feel;
    const topSpeed = (PADDLE.topSpeed + PADDLE.sprintTopSpeed * input.sprint + CRUISE.topSpeed * cruise) * paddling;
    const reach = Math.max(0, 1 - Math.max(0, forwardSpeed) / topSpeed);
    const effort = 1 + PADDLE.sprintThrust * input.sprint + CRUISE.thrust * cruise;
    const strength = PADDLE.thrust * paddling * input.paddle * effort;
    const thrust = (strength * reach + this.wavePickup(input, forwardSpeed)) * Math.min(1, wet * 2);
    this.force.addScaledVector(this.fwd, thrust - input.brake * Math.max(0, forwardSpeed) * 30);
  }

  private headingOut(): number {
    return clamp((0.35 - this.fwd.z) / 0.45, 0, 1);
  }

  private wavePickup(input: BoardInput, forwardSpeed: number): number {
    const { wave, k, rel } = this.surface;
    if (!wave || k > 6 || this.fwd.z < 0.3) return 0;
    const lift = clamp((rel - 0.02) / 0.1, 0, 1);
    const headroom = clamp(1 - forwardSpeed / (wave.c * WAVE_PICKUP.speed), 0, 1);
    return WAVE_PICKUP.force * this.feel.catching * input.paddle * lift * headroom;
  }

  private headingTowardsBeach(input: BoardInput): number {
    const isCatching = !!this.surface.wave && input.paddle > 0.3;
    if (!isCatching || Math.abs(this.heading) > WAVE_PICKUP.widestHeading) return this.heading;
    return this.heading * Math.exp(-WAVE_PICKUP.turnRate * STEP);
  }

  private assistedSteer(steer: number, speed: number): number {
    const { surface } = this;
    const handsOff = 1 - Math.abs(steer) / HANDS_OFF_STEER;
    const canAssist = this.mode !== 'prone' && this.assist > 0 && this.hull.wet > 0.3 && handsOff > 0;
    if (!canAssist || !surface.wave || surface.k <= -5 || surface.k >= 9) return clamp(steer, -1, 1);
    const assisted = steer + this.lineAssist(surface.wave.c, speed) * handsOff;
    return clamp(assisted, -1, 1);
  }

  private lineAssist(waveSpeed: number, speed: number): number {
    const shorewardSpeed = waveSpeed * (0.97 + 0.62 * (this.surface.rel - 0.42));
    const targetSpeed = Math.max(speed, waveSpeed * 1.05);
    const direction = Math.sign(this.velocity.x) || 1;
    const alongSpeed =
      direction * Math.sqrt(Math.max(targetSpeed * targetSpeed - shorewardSpeed * shorewardSpeed, 1));
    const heading = Math.atan2(this.fwd.x, this.fwd.z);
    if (Math.abs(heading) < 0.3) return 0;
    const error = wrapAngle(Math.atan2(alongSpeed, shorewardSpeed) - heading);
    return clamp(-error * 1.5, -0.55, 0.55) * this.assist;
  }

  private applyRiderBalance(input: BoardInput, steer: number, speed: number, forwardSpeed: number): void {
    const { up, angular, torque } = this;
    const prone = this.mode === 'prone';
    const grip = Math.min(1, this.hull.wet * 2.2);
    const air = 1 - grip;
    const maxLean = prone ? 0.12 : 0.3 + 0.32 * Math.min(1, speed / 7);
    const lean = steer * maxLean * (1 + 0.25 * input.drive);
    const pitch = input.trim * 0.09 + (input.brake > 0 ? -0.08 * input.brake : 0);
    const target = this.levelDeck(air).applyAxisAngle(this.fwd, lean).applyAxisAngle(this.side, pitch);
    const errorX = up.y * target.z - up.z * target.y;
    const errorY = up.z * target.x - up.x * target.z;
    const errorZ = up.x * target.y - up.y * target.x;
    const gain = (prone ? 5 : 8.5) * grip + AIR_LEVEL.gain * air;
    const yaw = this.targetYawRate(input, steer, grip, forwardSpeed);
    this.carveRate = prone ? 0 : yaw * CARVE_RESPONSE;
    const righting = prone ? 1 : 1 + RIGHTING * (1 - up.dot(target));
    const stiffness = (11 * grip + AIR_LEVEL.stiffness * air) * (prone ? 22 : 10) * righting;
    torque.x += (errorX * gain + up.x * yaw - angular.x) * stiffness;
    torque.y += (errorY * gain + up.y * yaw - angular.y) * stiffness;
    torque.z += (errorZ * gain + up.z * yaw - angular.z) * stiffness;
    if (!prone) torque.addScaledVector(up, (yaw - angular.dot(up)) * YAW_GRIP * grip);
    this.tel.yawRate = angular.dot(up);
    this.tel.lean = lean;
  }

  private levelDeck(air: number): Vector3 {
    const heightShare = clamp(this.surface.dist / AIR_LEVEL.landingDistance, 0, 1);
    const airLevel = AIR_LEVEL.amount * air * heightShare;
    const level = this.mode === 'stand' ? Math.max(airLevel, WHITEWATER.level * this.whitewaterShare()) : 0;
    this.targetUp.copy(this.normal).multiplyScalar(1 - level);
    this.targetUp.y += level;
    this.targetUp.y = Math.max(this.targetUp.y, STEEPEST_DECK * Math.hypot(this.targetUp.x, this.targetUp.z));
    return this.targetUp.normalize();
  }

  private targetYawRate(input: BoardInput, steer: number, grip: number, forwardSpeed: number): number {
    const air = 1 - grip;
    if (this.mode !== 'prone') {
      const offTravel = this.angleOffTravel();
      if (input.realign && Math.abs(offTravel) > REALIGN.smallestAngle) {
        return clamp(-offTravel * REALIGN.gain, -REALIGN.fastest, REALIGN.fastest);
      }
      const tailTightening = Math.max(0, -input.trim);
      const noseWidening = 0.8 * Math.max(0, input.trim);
      const radius = TURN.radius - tailTightening + noseWidening - 1.2 * input.drive - 0.4 * input.crouch;
      const carveRate = clamp(Math.abs(forwardSpeed) / Math.max(1.6, radius), TURN.slowest, TURN.fastest);
      return -steer * (carveRate * this.feel.turning * grip + 3.4 * air);
    }
    const currentHeading = Math.atan2(this.fwd.x, this.fwd.z);
    if (Math.abs(steer) <= 0.04) {
      this.heading = this.headingTowardsBeach(input);
      return 4.5 * wrapAngle(this.heading - currentHeading);
    }
    this.heading = currentHeading;
    return -steer * ((1.5 + 0.12 * Math.abs(forwardSpeed)) * grip);
  }

  private swimmerRiseSpeed(depth: number): number {
    if (!this.isHeldUnder) {
      return clamp((depth - SWIMMER_RISE.depth) * SWIMMER_RISE.gain, 0, SWIMMER_RISE.fastest);
    }
    return clamp((depth - HELD_UNDER.depth) * HELD_UNDER.gain, -HELD_UNDER.fastest, HELD_UNDER.fastest);
  }

  private stepSwimmer(h: number): void {
    const { body, surface } = this;
    this.secondsUnder = Math.max(0, this.secondsUnder - h);
    const position = body.translation();
    const velocity = body.linvel();
    const time = this.waves.time;
    this.waves.sample(position.x, position.y, position.z, surface);
    const submerged = clamp((-surface.dist + 0.35) / 0.6, 0, 1);
    const turbulence = surface.foam * Math.max(0, surface.k) * 0.35;
    const drag = 190 * submerged;
    const buoyancy = RIDER_MASS * GRAVITY * (this.isHeldUnder ? 1 : 1.13) * submerged;
    const riseSpeed = this.swimmerRiseSpeed(-surface.dist);
    const force = {
      x: -(velocity.x - surface.vx + Math.sin(time * 7.1) * turbulence) * drag,
      y: buoyancy - (velocity.y - riseSpeed - surface.vy * 0.6 + Math.sin(time * 5.3 + 1) * turbulence) * drag,
      z: -(velocity.z - surface.vz * 0.8 + Math.cos(time * 6.2) * turbulence) * drag,
    };
    const torque = {
      x: Math.sin(time * 4.4) * turbulence * 26,
      y: Math.cos(time * 3.7) * turbulence * 20,
      z: Math.sin(time * 5.9) * turbulence * 26,
    };
    body.resetForces(false);
    body.resetTorques(false);
    body.addForce(force, true);
    body.addTorque(torque, true);
    this.swimmer.set(position.x, position.y, position.z);
    this.swimmerVelocity.set(velocity.x, velocity.y, velocity.z);
  }

  private keepInBounds(): void {
    const { x, y, z } = this.position;
    const isInside = Number.isFinite(x + y + z) && y > -40 && Math.abs(x) < SEA_LIMIT.x && z > SEA_LIMIT.z && z < 30;
    if (isInside) return;
    this.place(clamp(x || 0, -COAST_REACH, COAST_REACH), clamp(z || LINEUP_Z, CURRENT.seaward, -12), 0);
  }

  private applyCoastalCurrent(): void {
    const { x, z } = this.position;
    const alongPush = clamp((Math.abs(x) - CURRENT.along) / CURRENT.width, 0, 1);
    const shorePush = clamp((CURRENT.seaward - z) / CURRENT.width, 0, 1);
    const strength = this.totalMass() * CURRENT.acceleration;
    const movesOut = this.velocity.x * Math.sign(x) > -CURRENT.speed;
    if (movesOut) this.force.x -= Math.sign(x) * alongPush * strength;
    if (this.velocity.z < CURRENT.speed) this.force.z += shorePush * strength;
  }

  private updateTelemetry(speed: number, h: number): void {
    const { tel, hull } = this;
    tel.speed = speed;
    tel.slip = hull.slip;
    tel.wet = hull.wet;
    tel.airTime = hull.wet > 0.02 ? 0 : tel.airTime + h;
    tel.noseDepth = hull.noseDepth;
    tel.align = this.up.dot(this.targetUp);
    tel.k = hull.k;
    tel.rel = hull.rel;
    tel.foam = hull.foam;
    tel.impact = Math.max(tel.impact, hull.impact);
  }
}
