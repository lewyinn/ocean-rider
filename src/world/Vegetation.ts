import {
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Vector2,
  Vector3,
  type IUniform,
  type Texture,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from 'three';
import type { PbrSet } from '../core/AssetLoader';
import { buildPalm } from './palmGeometry';
import { bakeImpostor, createBroadleafAtlas } from './treeTextures';

export interface Placement {
  position: Vector3;
  yaw: number;
  scale: number;
  variation: number;
}

interface PalmDetail {
  meshes: InstancedMesh[];
  count: number;
}

const PALM_VARIANTS = 3;
const LEAFLETS_NEAR = 44;
const LEAFLETS_MIDDLE = 15;
const NEAR_DISTANCE = 70;
const PALM_IMPOSTOR = { width: 13, height: 15 };
const TREE_SIZE = 12.5;
const REFRESH_DISTANCE_SQUARED = 64;
const UP = new Vector3(0, 1, 0);

const PALM_SWAY = `vec3 transformed = position;
{
  vec3 origin = instanceMatrix[3].xyz;
  float phase = origin.x * 0.13 + origin.z * 0.17;
  float height = position.y * 0.1;
  float bend = uWind.x * height * height;
  transformed.x += bend * (0.3 + 0.16 * sin(uWind.y * 0.9 + phase));
  transformed.z += bend * 0.1 * sin(uWind.y * 1.3 + phase * 1.7);
  float flex = aFlex * uWind.x;
  float slow = 0.22 * sin(uWind.y * 2.1 + phase + position.x * 0.8);
  float fast = 0.07 * sin(uWind.y * 7.0 + position.z * 3.0 + position.x * 2.0);
  transformed.y += flex * (slow + fast);
  transformed.x += flex * 0.35 * (0.5 + 0.5 * sin(uWind.y * 1.6 + phase));
}`;

const BILLBOARD_VERTEX = `vec3 transformed;
{
  vec3 origin = instanceMatrix[3].xyz;
  vec3 toCamera = cameraPosition - origin;
  vec2 right = normalize(vec2(toCamera.z, -toCamera.x));
  float width = length(instanceMatrix[0].xyz);
  float height = length(instanceMatrix[1].xyz);
  float gust = sin(uWind.y * 1.3 + origin.x * 0.05 + origin.z * 0.03) * uWind.x * 0.03 * position.y;
  vec3 offset = vec3(right.x, 0.0, right.y) * (position.x * width + gust * height);
  offset.y = position.y * height;
  transformed = inverse(mat3(instanceMatrix)) * offset;
}`;

const BILLBOARD_NORMAL = 'vec3 objectNormal = normalize(vec3(position.x * 0.07, 0.85, 0.0));';

const ATLAS_UV = `#include <uv_vertex>
{
  float cell = floor(fract(instanceMatrix[3].x * 0.731 + instanceMatrix[3].z * 0.377) * 4.0);
  vMapUv = vMapUv * 0.5 + 0.5 * vec2(mod(cell, 2.0), floor(cell * 0.5));
}`;

const LEAF_BACKLIGHT = `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
  float backlight = max(0.0, dot(-normal, directionalLights[0].direction));
  vec3 leafTint = diffuseColor.rgb * vec3(0.264, 0.286, 0.11);
  reflectedLight.directDiffuse += directionalLights[0].color * leafTint * backlight;
#endif`;

export class Vegetation {
  readonly group = new Group();
  midDistance = 420;

  private readonly wind: IUniform<Vector2> = { value: new Vector2(0.3, 0) };
  private readonly palmDetails: PalmDetail[] = [];
  private readonly distantPalms: InstancedMesh;
  private readonly lastCamera = new Vector3(1e9, 0, 0);
  private readonly matrix = new Matrix4();
  private readonly rotation = new Quaternion();
  private readonly scale = new Vector3();

  constructor(
    renderer: WebGLRenderer,
    bark: PbrSet,
    private readonly palms: Placement[],
    trees: Placement[],
  ) {
    this.createPalms(bark);
    this.distantPalms = this.createDistantPalms(renderer);
    this.group.add(this.distantPalms, this.createForest(trees));
  }

  update(camera: Vector3, time: number, wind: number): void {
    this.wind.value.set(Math.min(1.6, 0.12 + wind * 0.075), time);
    if (camera.distanceToSquared(this.lastCamera) < REFRESH_DISTANCE_SQUARED) {
      return;
    }
    this.lastCamera.copy(camera);
    this.assignPalmDetails(camera);
  }

  private createPalms(bark: PbrSet): void {
    const trunkMaterial = new MeshStandardMaterial({
      map: bark.map,
      normalMap: bark.normalMap,
      roughnessMap: bark.arm,
      roughness: 1,
      vertexColors: true,
    });
    const leafMaterial = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.48 });
    trunkMaterial.onBeforeCompile = (shader) => this.addSway(shader);
    leafMaterial.onBeforeCompile = (shader) => {
      this.addSway(shader);
      shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', LEAF_BACKLIGHT);
    };
    for (let variant = 0; variant < PALM_VARIANTS; variant++) {
      for (const leaflets of [LEAFLETS_NEAR, LEAFLETS_MIDDLE]) {
        const { trunk, crown } = buildPalm(variant + 1, leaflets);
        const meshes = [
          new InstancedMesh(trunk, trunkMaterial, this.palms.length),
          new InstancedMesh(crown, leafMaterial, this.palms.length),
        ];
        for (const mesh of meshes) {
          mesh.instanceMatrix.setUsage(DynamicDrawUsage);
          mesh.count = 0;
          mesh.frustumCulled = false;
          this.group.add(mesh);
        }
        this.palmDetails.push({ meshes, count: 0 });
      }
    }
  }

  private createDistantPalms(renderer: WebGLRenderer): InstancedMesh {
    const { trunk, crown } = buildPalm(2, LEAFLETS_MIDDLE);
    const palm = new Group();
    palm.add(
      new Mesh(trunk, new MeshBasicMaterial({ color: 0x5a4c3c })),
      new Mesh(crown, new MeshBasicMaterial({ vertexColors: true, side: DoubleSide })),
    );
    const { width, height } = PALM_IMPOSTOR;
    const mesh = this.createBillboards(bakeImpostor(renderer, palm, width, height), width, height, this.palms.length);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.count = 0;
    return mesh;
  }

  private createForest(trees: Placement[]): InstancedMesh {
    const mesh = this.createBillboards(createBroadleafAtlas(), TREE_SIZE, TREE_SIZE, trees.length, true);
    const color = new Color();
    trees.forEach((tree, index) => {
      const shade = 0.7 + tree.variation * 0.5;
      mesh.setMatrixAt(index, this.compose(tree));
      mesh.setColorAt(index, color.setRGB(shade * (0.88 + tree.variation * 0.2), shade, shade * 0.84));
    });
    return mesh;
  }

  private createBillboards(
    map: Texture,
    width: number,
    height: number,
    count: number,
    isAtlas = false,
  ): InstancedMesh {
    const geometry = new PlaneGeometry(width, height);
    geometry.translate(0, height / 2 - 0.4, 0);
    const material = new MeshStandardMaterial({ map, alphaTest: 0.42, roughness: 0.85, side: DoubleSide });
    material.onBeforeCompile = (shader) => this.addBillboard(shader, isAtlas);
    material.customProgramCacheKey = () => `billboard-${isAtlas}`;
    const mesh = new InstancedMesh(geometry, material, count);
    mesh.frustumCulled = false;
    return mesh;
  }

  private addSway(shader: WebGLProgramParametersWithUniforms): void {
    shader.uniforms.uWind = this.wind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uWind;\nattribute float aFlex;')
      .replace('#include <begin_vertex>', PALM_SWAY);
  }

  private addBillboard(shader: WebGLProgramParametersWithUniforms, isAtlas: boolean): void {
    shader.uniforms.uWind = this.wind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uWind;')
      .replace('#include <begin_vertex>', BILLBOARD_VERTEX)
      .replace('#include <beginnormal_vertex>', BILLBOARD_NORMAL);
    if (isAtlas) {
      shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', ATLAS_UV);
    }
  }

  private compose(placement: Placement): Matrix4 {
    this.rotation.setFromAxisAngle(UP, placement.yaw);
    this.scale.setScalar(placement.scale);
    return this.matrix.compose(placement.position, this.rotation, this.scale);
  }

  private assignPalmDetails(camera: Vector3): void {
    for (const detail of this.palmDetails) {
      detail.count = 0;
    }
    let distant = 0;
    for (const palm of this.palms) {
      const distance = palm.position.distanceTo(camera);
      const matrix = this.compose(palm);
      if (distance > this.midDistance) {
        this.distantPalms.setMatrixAt(distant, matrix);
        distant++;
        continue;
      }
      const variant = Math.floor(palm.variation * PALM_VARIANTS);
      const detail = this.palmDetails[variant * 2 + (distance < NEAR_DISTANCE ? 0 : 1)];
      for (const mesh of detail.meshes) {
        mesh.setMatrixAt(detail.count, matrix);
      }
      detail.count++;
    }
    for (const { meshes, count } of this.palmDetails) {
      for (const mesh of meshes) {
        mesh.count = count;
        mesh.visible = count > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
    this.distantPalms.count = distant;
    this.distantPalms.instanceMatrix.needsUpdate = true;
  }
}
