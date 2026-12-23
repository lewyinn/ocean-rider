import { BufferAttribute, BufferGeometry, Mesh, MeshStandardMaterial, type IUniform, type Texture } from 'three';
import { floorHeight, shoreline, smooth } from './terrainShape';

export interface TerrainTextures {
  sand: Texture;
  sandNormal: Texture;
  wetSand: Texture;
  wetSandNormal: Texture;
  grass: Texture;
  grassNormal: Texture;
}

const COLUMNS = 420;
const ROWS = 300;
const NEAR_ROWS = 0.42;
const SEABED_LIMIT = -1.6;
const TERRAIN_RENDER_ORDER = 0.5;

const FRAGMENT_COMMON = `#include <common>
varying vec3 vWp;
varying vec3 vWn;
uniform float uSwashTime;
uniform sampler2D tSand;
uniform sampler2D tWet;
uniform sampler2D tGrass;
uniform sampler2D nSand;
uniform sampler2D nWet;
uniform sampler2D nGrass;
float gWet;
float gGrass;

vec3 untiled(sampler2D map, vec2 p, float scale) {
  return mix(texture2D(map, p * scale).rgb, texture2D(map, p.yx * scale * 0.27 + 0.37).rgb, 0.45);
}

float grassNoise(vec2 p) {
  return texture2D(tGrass, p).g;
}`;

const FRAGMENT_COLOR = `
float variation = grassNoise(vWp.xz * 0.013) - 0.25 + (grassNoise(vWp.xz * 0.0031) - 0.25) * 1.4;
float wave = sin(uSwashTime * 0.55 + vWp.x * 0.011) + 0.45 * sin(uSwashTime * 0.93 + vWp.x * 0.027 + 1.3);
gWet = smoothstep(0.95, 0.42, vWp.y - 0.156 * wave + variation * 0.25);
gGrass = smoothstep(3.7, 4.7, vWp.y + variation * 3.0);

vec3 dry = untiled(tSand, vWp.xz, 0.21) * vec3(1.26, 1.16, 1.0);
vec3 wet = untiled(tWet, vWp.xz, 0.24) * vec3(0.98, 0.92, 0.84);
vec3 meadow = untiled(tGrass, vWp.xz, 0.055) * vec3(0.66, 0.96, 0.42);

float canopy = 0.4 * grassNoise(vWp.xz * 0.0053);
canopy += 0.35 * grassNoise(vWp.xz * 0.021);
canopy += 0.25 * grassNoise(vWp.xz * 0.077);
vec3 forest = mix(vec3(0.03, 0.055, 0.016), vec3(0.15, 0.23, 0.065), smoothstep(0.1, 0.34, canopy));
meadow = mix(meadow, forest, smoothstep(8.0, 20.0, vWp.y + variation * 4.0));

diffuseColor.rgb = mix(mix(dry, wet, gWet), meadow, gGrass);
gWet *= 1.0 - gGrass;`;

const FRAGMENT_NORMAL = `{
  vec3 tangentNormal = mix(texture2D(nSand, vWp.xz * 0.21).xyz, texture2D(nWet, vWp.xz * 0.24).xyz, gWet);
  tangentNormal = mix(tangentNormal, texture2D(nGrass, vWp.xz * 0.055).xyz, gGrass) * 2.0 - 1.0;
  tangentNormal.xy *= mix(0.8, 0.25, gWet);
  float upright = vWn.y * max(tangentNormal.z, 0.2);
  vec3 worldNormal = normalize(vec3(vWn.x + tangentNormal.x, upright, vWn.z - tangentNormal.y));
  normal = normalize((viewMatrix * vec4(worldNormal, 0.0)).xyz);
}`;

function createMaterial(textures: TerrainTextures, swashTime: IUniform): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ map: textures.sand, normalMap: textures.sandNormal, roughness: 1 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uSwashTime: swashTime,
      tSand: { value: textures.sand },
      tWet: { value: textures.wetSand },
      tGrass: { value: textures.grass },
      nSand: { value: textures.sandNormal },
      nWet: { value: textures.wetSandNormal },
      nGrass: { value: textures.grassNormal },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp;\nvarying vec3 vWn;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vWn = normalize(mat3(modelMatrix) * objectNormal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', FRAGMENT_COMMON)
      .replace('#include <map_fragment>', FRAGMENT_COLOR)
      .replace(
        '#include <roughnessmap_fragment>',
        'float roughnessFactor = mix(0.95, 0.16, smoothstep(0.45, 1.0, gWet));',
      )
      .replace('#include <normal_fragment_maps>', FRAGMENT_NORMAL);
  };
  return material;
}

function columnX(column: number): number {
  const side = (column / (COLUMNS - 1)) * 2 - 1;
  const distance = Math.abs(side);
  return Math.sign(side) * (distance * 700 + Math.pow(distance, 3.2) * 2600);
}

function rowZ(row: number): number {
  const progress = row / (ROWS - 1);
  if (progress < NEAR_ROWS) {
    return -420 + 480 * (progress / NEAR_ROWS);
  }
  return 60 + 2900 * Math.pow((progress - NEAR_ROWS) / (1 - NEAR_ROWS), 2.1);
}

function createPositions(): Float32Array<ArrayBuffer> {
  const positions = new Float32Array(COLUMNS * ROWS * 3);
  for (let row = 0; row < ROWS; row++) {
    const baseZ = rowZ(row);
    const followShore = smooth(-420, -200, baseZ);
    for (let column = 0; column < COLUMNS; column++) {
      const x = columnX(column);
      const z = baseZ + shoreline(x) * followShore;
      positions.set([x, floorHeight(x, z), z], (row * COLUMNS + column) * 3);
    }
  }
  return positions;
}

function createTriangles(positions: Float32Array): { land: number[]; seabed: number[] } {
  const land: number[] = [];
  const seabed: number[] = [];
  const add = (a: number, b: number, c: number) => {
    const highest = Math.max(positions[a * 3 + 1], positions[b * 3 + 1], positions[c * 3 + 1]);
    (highest < SEABED_LIMIT ? seabed : land).push(a, b, c);
  };
  for (let row = 0; row < ROWS - 1; row++) {
    for (let column = 0; column < COLUMNS - 1; column++) {
      const corner = row * COLUMNS + column;
      add(corner, corner + COLUMNS, corner + 1);
      add(corner + 1, corner + COLUMNS, corner + COLUMNS + 1);
    }
  }
  return { land, seabed };
}

function createUvs(positions: Float32Array): Float32Array<ArrayBuffer> {
  const uvs = new Float32Array((positions.length / 3) * 2);
  for (let i = 0; i < positions.length / 3; i++) {
    uvs[i * 2] = positions[i * 3] * 0.2;
    uvs[i * 2 + 1] = positions[i * 3 + 2] * 0.2;
  }
  return uvs;
}

export function createTerrain(textures: TerrainTextures, swashTime: IUniform): { land: Mesh; seabed: Mesh } {
  const material = createMaterial(textures, swashTime);
  const positions = createPositions();
  const triangles = createTriangles(positions);
  const surface = new BufferGeometry();
  surface.setAttribute('position', new BufferAttribute(positions, 3));
  surface.setAttribute('uv', new BufferAttribute(createUvs(positions), 2));
  surface.setIndex([...triangles.land.values(), ...triangles.seabed.values()]);
  surface.computeVertexNormals();

  const createMesh = (indices: number[]) => {
    const geometry = new BufferGeometry();
    for (const name of ['position', 'uv', 'normal']) {
      geometry.setAttribute(name, surface.getAttribute(name));
    }
    geometry.setIndex(indices);
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = TERRAIN_RENDER_ORDER;
    return mesh;
  };
  const land = createMesh(triangles.land);
  land.receiveShadow = true;
  return { land, seabed: createMesh(triangles.seabed) };
}
