import {
  Color,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  Quaternion,
  Vector2,
  Vector3,
} from 'three';
import type { BeachWeather } from '../BeachSpots';
import { createFlameMaterial, FlameBuilder } from '../flames';
import { placeLocally } from '../places';
import { PLANS, type StructureKind } from '../structurePlans';
import { STRUCTURES, type Structure } from '../townLayout';
import { buildPaving } from './paving';
import { createSigns } from './signs';
import { buildStructure, type Detail } from './structureModels';
import { createTownMaterial } from './townMaterial';

interface Building {
  structure: Structure;
  matrix: Matrix4;
  wall: Color;
  accent: Color;
}

interface Row {
  mesh: InstancedMesh;
  walls: InstancedBufferAttribute;
  accents: InstancedBufferAttribute;
}

const UP = new Vector3(0, 1, 0);
const REFRESH_DISTANCE = 8;
const DETAILS: readonly Detail[] = ['near', 'middle', 'far'];
const GLOW_RENDER_ORDER = 3.5;
const LAMP_LIGHT = { height: 3.42, reach: 0.52, halo: 1.9, pool: 7.5 };
const LAMP_COLOR = new Color(0.62, 0.34, 0.12);
const POOL_COLOR = new Color(0.2, 0.11, 0.04);
const LAMPS = { dusk: 0.6, rain: 0.4 };
const DRY_ROUGHNESS = 0.86;
const WET_GLOSS = 0.36;
const WALL_COLORS = [0xfdf1da, 0xf7dfb8, 0xffffff, 0xf2c9a0, 0xe9a27c, 0xd9e3cd, 0xcfe3e6, 0xf6d6c9].map(toColor);
const ACCENT_COLORS = [0x2f8f94, 0xc8503c, 0x35629b, 0x4f8f5c, 0xe3a53a, 0x9a5a34, 0xd9738a].map(toColor);

function toColor(hex: number): Color {
  return new Color(hex);
}

function pickBy<T>(options: readonly T[], share: number): T {
  return options[Math.floor((share % 1) * options.length)];
}

function toBuilding(structure: Structure): Building {
  const { variation, x, y, yaw, z } = structure;
  const turn = new Quaternion().setFromAxisAngle(UP, yaw);
  return {
    structure,
    matrix: new Matrix4().compose(new Vector3(x, y, z), turn, new Vector3(1, 1, 1)),
    wall: pickBy(WALL_COLORS, variation),
    accent: pickBy(ACCENT_COLORS, variation * 7.3),
  };
}

export class Town {
  readonly group = new Group();
  private readonly buildings = new Map<StructureKind, Building[]>();
  private readonly rows = new Map<string, Row>();
  private readonly lastCamera = new Vector3(1e9, 0, 0);
  private readonly light = { uLamps: { value: 1 }, uRain: { value: 0 } };
  private readonly glow = { uTime: { value: 0 }, uFire: { value: 1 }, uGust: { value: new Vector2() } };
  private readonly material = createTownMaterial(this.light);
  private nearest = 60;
  private middle = 260;

  constructor() {
    for (const structure of STRUCTURES) {
      const { kind } = structure;
      this.buildings.set(kind, [...(this.buildings.get(kind) ?? []), toBuilding(structure)]);
    }
    for (const kind of this.buildings.keys()) this.createRows(kind);
    this.addPaving();
    this.group.add(createSigns(), this.createLampGlow());
  }

  setDetailDistance(middle: number): void {
    this.middle = middle;
    this.nearest = 30 + middle * 0.1;
    this.lastCamera.setX(1e9);
  }

  update(camera: Vector3, time: number, { rain }: BeachWeather): void {
    this.glow.uTime.value = time;
    this.light.uRain.value = rain;
    this.light.uLamps.value = LAMPS.dusk + LAMPS.rain * rain;
    this.material.roughness = DRY_ROUGHNESS - WET_GLOSS * rain;
    if (camera.distanceTo(this.lastCamera) < REFRESH_DISTANCE) return;
    this.lastCamera.copy(camera);
    for (const kind of this.buildings.keys()) this.assignDetails(kind, camera);
  }

  private createRows(kind: StructureKind): void {
    const capacity = this.buildings.get(kind)!.length;
    for (const detail of DETAILS) {
      const geometry = buildStructure(kind, detail);
      const walls = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
      const accents = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
      geometry.setAttribute('aWall', walls);
      geometry.setAttribute('aAccent', accents);
      const mesh = new InstancedMesh(geometry, this.material, capacity);
      for (const attribute of [mesh.instanceMatrix, walls, accents]) attribute.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = detail === 'near';
      mesh.receiveShadow = detail !== 'far';
      this.rows.set(`${kind}-${detail}`, { mesh, walls, accents });
      this.group.add(mesh);
    }
  }

  private assignDetails(kind: StructureKind, camera: Vector3): void {
    const rows = DETAILS.map((detail) => this.rows.get(`${kind}-${detail}`)!);
    const counts = rows.map(() => 0);
    const reach = PLANS[kind].halfWidth;
    for (const { accent, matrix, structure, wall } of this.buildings.get(kind)!) {
      const distance = Math.hypot(structure.x - camera.x, structure.y - camera.y, structure.z - camera.z) - reach;
      const level = distance < this.nearest ? 0 : distance < this.middle ? 1 : 2;
      const { accents, mesh, walls } = rows[level];
      const index = counts[level]++;
      mesh.setMatrixAt(index, matrix);
      walls.setXYZ(index, wall.r, wall.g, wall.b);
      accents.setXYZ(index, accent.r, accent.g, accent.b);
    }
    rows.forEach(({ accents, mesh, walls }, level) => {
      mesh.count = counts[level];
      mesh.visible = counts[level] > 0;
      for (const attribute of [mesh.instanceMatrix, walls, accents]) attribute.needsUpdate = true;
    });
  }

  private addPaving(): void {
    const material = createTownMaterial(this.light);
    material.polygonOffset = true;
    material.polygonOffsetFactor = -1;
    material.polygonOffsetUnits = -4;
    for (const geometry of buildPaving()) {
      const mesh = new Mesh(geometry, material);
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  private createLampGlow(): Mesh {
    const builder = new FlameBuilder();
    const { halo, height, pool, reach } = LAMP_LIGHT;
    const at = new Vector3();
    for (const lamp of STRUCTURES.filter(({ kind }) => kind === 'lamp')) {
      const { x, z } = placeLocally(lamp, 0, reach);
      builder.halo(at.set(x, lamp.y + height, z), halo, LAMP_COLOR, 'lamp');
      builder.pool(at.set(x, lamp.y + 0.09, z), pool, POOL_COLOR, 'lamp');
    }
    const mesh = new Mesh(builder.build()!, createFlameMaterial(this.glow));
    mesh.renderOrder = GLOW_RENDER_ORDER;
    mesh.frustumCulled = false;
    return mesh;
  }
}
