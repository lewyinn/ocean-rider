import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector2,
  Vector3,
} from 'three';
import { lerp } from '../core/math';
import { createRandom } from '../core/random';
import { isInsideSpot } from './beachLayout';
import { COAST_REACH, floorHeight, noise, shoreline } from './terrainShape';
import { isBuiltOn } from './townLayout';

interface Tuft {
  positions: number[];
  normals: number[];
  colors: number[];
  indices: number[];
}

interface Patch {
  mesh: InstancedMesh;
  column: number;
}

const PATCH_WIDTH = 22;
const TUFTS_PER_PATCH = 1000;
const BLADES_PER_TUFT = 15;
const BLADE = { height: 0.6, width: 0.012, lean: 0.36 };
const BLADE_SECTIONS = [
  { rise: 0, share: 0 },
  { rise: 0.55, share: 0.5 },
];
const BLADE_TRIANGLES = [0, 1, 2, 1, 3, 2, 2, 3, 4];
const INLAND = { from: 47, depth: 12, towardSea: 0.85 };
const GROWS_ABOVE = 2.6;
const BARE_PATCHES = 0.46;
const FURTHEST_VIEW = 260;
const UP = new Vector3(0, 1, 0);
const ROOT_COLOR = [0.03, 0.04, 0.014];
const TIP_COLOR = [0.2, 0.19, 0.07];

const VERTEX_SWAY = `#include <begin_vertex>
{
  vec2 root = instanceMatrix[3].xz;
  float bend = transformed.y * transformed.y * uWind.x;
  float gust = sin(uWind.y * 1.9 + root.x * 0.21 + root.y * 0.17);
  float flutter = sin(uWind.y * 6.3 + root.x * 1.7 + transformed.x * 9.0);
  transformed.x += bend * (0.55 + 0.4 * gust + 0.12 * flutter);
  transformed.z += bend * 0.2 * gust;
}`;

const BACKLIGHT = `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
  float throughBlade = pow(max(0.0, dot(-geometryViewDir, directionalLights[0].direction)), 3.0);
  reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * (0.1 + 0.55 * throughBlade);
#endif`;

function addPoint(tuft: Tuft, x: number, y: number, z: number, share: number): void {
  tuft.positions.push(x, y, z);
  tuft.normals.push(0, 1, 0);
  tuft.colors.push(...ROOT_COLOR.map((root, channel) => lerp(root, TIP_COLOR[channel], share)));
}

function addBlade(tuft: Tuft, random: () => number): void {
  const angle = random() * Math.PI * 2;
  const height = BLADE.height * (0.55 + random() * 0.6);
  const lean = BLADE.lean * (0.3 + random());
  const outX = Math.cos(angle);
  const outZ = Math.sin(angle);
  const rootX = outX * random() * 0.12;
  const rootZ = outZ * random() * 0.12;
  const first = tuft.positions.length / 3;
  for (const { rise, share } of BLADE_SECTIONS) {
    const reach = lean * rise * rise;
    const halfWidth = BLADE.width * (1 - 0.35 * rise);
    const x = rootX + outX * reach;
    const z = rootZ + outZ * reach;
    addPoint(tuft, x - outZ * halfWidth, height * rise, z + outX * halfWidth, share);
    addPoint(tuft, x + outZ * halfWidth, height * rise, z - outX * halfWidth, share);
  }
  addPoint(tuft, rootX + outX * lean, height * 0.94, rootZ + outZ * lean, 1);
  tuft.indices.push(...BLADE_TRIANGLES.map((corner) => first + corner));
}

function buildTuft(): BufferGeometry {
  const random = createRandom(19);
  const tuft: Tuft = { positions: [], normals: [], colors: [], indices: [] };
  for (let blade = 0; blade < BLADES_PER_TUFT; blade++) addBlade(tuft, random);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(tuft.positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(tuft.normals), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(tuft.colors), 3));
  geometry.setIndex(tuft.indices);
  return geometry;
}

export class BeachGrass {
  readonly group = new Group();
  private readonly wind = { value: new Vector2(0.3, 0) };
  private readonly geometry = buildTuft();
  private readonly material = this.createMaterial();
  private readonly patches: Patch[] = [];
  private readonly matrix = new Matrix4();
  private readonly turn = new Quaternion();
  private readonly size = new Vector3();
  private readonly root = new Vector3();

  setPatchCount(count: number): void {
    while (this.patches.length > count) {
      const { mesh } = this.patches.pop()!;
      this.group.remove(mesh);
      mesh.dispose();
    }
    while (this.patches.length < count) {
      this.patches.push(this.createPatch());
    }
  }

  update(camera: Vector3, time: number, wind: number): void {
    this.group.visible = camera.z > shoreline(camera.x) - FURTHEST_VIEW;
    if (!this.group.visible) return;
    this.wind.value.set(Math.min(1.5, 0.15 + wind * 0.07), time);
    const reach = (this.patches.length - 1) / 2;
    const centre = Math.round(camera.x / PATCH_WIDTH);
    for (let offset = -reach; offset <= reach; offset++) {
      this.growAt(centre + offset);
    }
  }

  private growAt(column: number): void {
    const count = this.patches.length;
    const patch = this.patches[((column % count) + count) % count];
    if (patch.column === column) return;
    patch.column = column;
    this.plant(patch);
  }

  private plant({ column, mesh }: Patch): void {
    const random = createRandom(column + 4096);
    let planted = 0;
    for (let i = 0; i < TUFTS_PER_PATCH; i++) {
      const x = (column + random() - 0.5) * PATCH_WIDTH;
      const inland = INLAND.from + INLAND.depth * random() ** INLAND.towardSea;
      const yaw = random() * Math.PI * 2;
      const scale = 0.55 + random() * 0.75;
      const z = shoreline(x) + inland;
      const density = noise(x * 0.24 + 7, z * 0.24);
      const isTaken = isInsideSpot(x, inland) || isBuiltOn(x, z, 0.3);
      const isBare = density < BARE_PATCHES || Math.abs(x) > COAST_REACH || isTaken;
      if (isBare) continue;
      const y = floorHeight(x, z);
      if (y < GROWS_ABOVE) continue;
      this.turn.setFromAxisAngle(UP, yaw);
      this.size.set(scale, scale * (0.6 + density), scale);
      mesh.setMatrixAt(planted, this.matrix.compose(this.root.set(x, y - 0.03, z), this.turn, this.size));
      planted++;
    }
    mesh.count = planted;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }

  private createPatch(): Patch {
    const mesh = new InstancedMesh(this.geometry, this.material, TUFTS_PER_PATCH);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.count = 0;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return { mesh, column: Number.NaN };
  }

  private createMaterial(): MeshStandardMaterial {
    const material = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.7 });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uWind = this.wind;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec2 uWind;')
        .replace('#include <begin_vertex>', VERTEX_SWAY);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;')
        .replace('#include <lights_fragment_end>', BACKLIGHT);
    };
    return material;
  }
}
