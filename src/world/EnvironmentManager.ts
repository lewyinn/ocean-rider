import { Group, Mesh, Vector3, type IUniform, type Material, type WebGLRenderer } from 'three';
import type { AssetLoader } from '../core/AssetLoader';
import { createRandom } from '../core/random';
import { Birds } from './Birds';
import { createTerrain, type TerrainTextures } from './terrain';
import { floorHeight, noise, shoreline, smooth } from './terrainShape';
import { Vegetation, type Placement } from './Vegetation';

const PALM_COUNT = 240;
const TREE_COUNT = 9000;
const PLACEMENT_ATTEMPTS = 4;
const PALM_MIN_HEIGHT = 2.9;
const TREE_MIN_HEIGHT = 5.5;
const TREE_MAX_HEIGHT = 330;

async function loadTerrainTextures(assets: AssetLoader): Promise<TerrainTextures> {
  const [sand, sandNormal, wetSand, wetSandNormal, grass, grassNormal] = await Promise.all([
    assets.texture('sand_diff.webp', true),
    assets.texture('sand_nor.webp', false),
    assets.texture('wetsand_diff.webp', true),
    assets.texture('wetsand_nor.webp', false),
    assets.texture('grass_diff.webp', true),
    assets.texture('grass_nor.webp', false),
  ]);
  return { sand, sandNormal, wetSand, wetSandNormal, grass, grassNormal };
}

function placePalms(): Placement[] {
  const random = createRandom(23);
  const palms: Placement[] = [];
  for (let i = 0; i < PALM_COUNT * PLACEMENT_ATTEMPTS && palms.length < PALM_COUNT; i++) {
    const x = (random() - 0.5) * 1150;
    const z = shoreline(x) + 52 + Math.pow(random(), 1.8) * 130;
    const y = floorHeight(x, z);
    const isGrove = noise(x * 0.018, z * 0.018 + 9) > 0.36;
    if (y > PALM_MIN_HEIGHT && isGrove) {
      palms.push({
        position: new Vector3(x, y, z),
        yaw: Math.PI * 0.5 + (random() - 0.5) * 2.4,
        scale: 0.82 + random() * 0.42,
        variation: random(),
      });
    }
  }
  return palms;
}

function placeTrees(): Placement[] {
  const random = createRandom(41);
  const trees: Placement[] = [];
  for (let i = 0; i < TREE_COUNT * PLACEMENT_ATTEMPTS && trees.length < TREE_COUNT; i++) {
    const x = (random() - 0.5) * 3000;
    const inland = 150 + Math.pow(random(), 1.4) * 1150;
    const z = shoreline(x) + inland;
    const y = floorHeight(x, z);
    if (y > TREE_MIN_HEIGHT && y < TREE_MAX_HEIGHT) {
      const size = 0.62 + random() ** 2 * 0.8;
      trees.push({
        position: new Vector3(x, y - 0.8, z),
        yaw: 0,
        scale: size * (1.2 + smooth(150, 700, inland) * 1.8),
        variation: random(),
      });
    }
  }
  return trees;
}

export class EnvironmentManager {
  readonly group = new Group();
  vegetation!: Vegetation;
  private readonly birds = new Birds();
  private readonly swashTime: IUniform = { value: 0 };
  private seabed!: Mesh;

  get birdPosition(): Vector3 {
    return this.birds.leaderPosition;
  }

  async build(renderer: WebGLRenderer, assets: AssetLoader): Promise<void> {
    const [textures, bark] = await Promise.all([loadTerrainTextures(assets), assets.pbr('palmbark')]);
    const { land, seabed } = createTerrain(textures, this.swashTime);
    this.seabed = seabed;
    this.vegetation = new Vegetation(renderer, bark, placePalms(), placeTrees());
    this.group.add(land, seabed, this.vegetation.group, this.birds.mesh);
  }

  update(time: number, cam: Vector3, wind: number, underwater: boolean): void {
    this.seabed.visible = underwater;
    this.swashTime.value = time;
    this.vegetation.update(cam, time, wind);
    this.birds.update(time);
  }

  dispose(): void {
    this.group.traverse((object) => {
      if (object instanceof Mesh) {
        object.geometry.dispose();
        (object.material as Material).dispose();
      }
    });
  }
}
