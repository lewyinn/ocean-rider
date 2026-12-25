import { Group, Mesh, Vector3, type Material, type WebGLRenderer } from 'three';
import type { AssetLoader } from '../core/AssetLoader';
import { smooth } from '../core/math';
import { createRandom } from '../core/random';
import { PALMS } from './beachLayout';
import { BeachGrass } from './BeachGrass';
import { BeachSpots, type BeachWeather } from './BeachSpots';
import { Birds } from './Birds';
import { createRocks } from './rocks';
import { createTerrain, type TerrainTextures, type TerrainWeather } from './terrain';
import { COAST_REACH, floorHeight, noise, shoreline } from './terrainShape';
import { Town } from './town/Town';
import { isBuiltOn, isOnPavement } from './townLayout';
import { Vegetation, type Placement } from './Vegetation';

const TREE_COUNT = 1900;
const TREE_SPREAD = 6200;
const PLACEMENT_ATTEMPTS = 12;
const TREE_MIN_HEIGHT = 3;
const TREE_MAX_HEIGHT = 330;
const TREE_SUNK_DEPTH = 3.4;
const TREE_ROOM = 2.6;
const GROVE = { size: 0.011, threshold: 0.56, loneTrees: 0.12 };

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
  return PALMS.map(({ x, y, z, yaw, scale, variation }) => ({
    position: new Vector3(x, y, z),
    yaw,
    scale,
    variation,
  }));
}

function placeTrees(): Placement[] {
  const random = createRandom(41);
  const trees: Placement[] = [];
  for (let i = 0; i < TREE_COUNT * PLACEMENT_ATTEMPTS && trees.length < TREE_COUNT; i++) {
    const x = (random() - 0.5) * TREE_SPREAD;
    const nearestInland = 84 - 44 * smooth(COAST_REACH + 200, COAST_REACH + 500, Math.abs(x));
    const inland = nearestInland + Math.pow(random(), 1.4) * 1150;
    const z = shoreline(x) + inland;
    const y = floorHeight(x, z);
    const isInGrove = noise(x * GROVE.size, z * GROVE.size) > GROVE.threshold || random() < GROVE.loneTrees;
    const hasRoom = !isBuiltOn(x, z, TREE_ROOM) && !isOnPavement(x, inland, TREE_ROOM);
    if (isInGrove && hasRoom && y > TREE_MIN_HEIGHT && y < TREE_MAX_HEIGHT) {
      const size = 0.62 + random() ** 2 * 0.8;
      const scale = size * (0.8 + smooth(150, 700, inland) * 1.6);
      trees.push({
        position: new Vector3(x, y - TREE_SUNK_DEPTH * scale, z),
        yaw: 0,
        scale,
        variation: random(),
      });
    }
  }
  return trees;
}

export class EnvironmentManager {
  readonly group = new Group();
  readonly spots = new BeachSpots();
  readonly grass = new BeachGrass();
  readonly town = new Town();
  vegetation!: Vegetation;
  private readonly birds = new Birds();
  private readonly terrainWeather: TerrainWeather = { swashTime: { value: 0 }, rain: { value: 0 } };
  private seabed!: Mesh;

  get birdPosition(): Vector3 {
    return this.birds.leaderPosition;
  }

  async build(renderer: WebGLRenderer, assets: AssetLoader): Promise<void> {
    const [textures, bark] = await Promise.all([loadTerrainTextures(assets), assets.pbr('palmbark')]);
    const { land, seabed } = createTerrain(textures, this.terrainWeather);
    this.seabed = seabed;
    this.vegetation = new Vegetation(renderer, bark, placePalms(), placeTrees());
    this.group.add(land, seabed, createRocks(), this.vegetation.group, this.grass.group);
    this.group.add(this.spots.group, this.town.group, this.birds.mesh);
  }

  update(time: number, cam: Vector3, weather: BeachWeather, underwater: boolean): void {
    this.seabed.visible = underwater;
    this.terrainWeather.swashTime.value = time;
    this.terrainWeather.rain.value = weather.rain;
    this.vegetation.update(cam, time, weather.wind);
    this.grass.update(cam, time, weather.wind);
    this.spots.update(cam, time, weather);
    this.town.update(cam, time, weather);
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
