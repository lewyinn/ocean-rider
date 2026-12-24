import {
  BufferGeometry,
  Color,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  SkinnedMesh,
  type Object3D,
} from 'three';
import { createShortsMaterial } from './clothMaterial';
import { RIM_LIGHT } from './rimLight';
import { createShirt } from './shirt';

const SHORTS_LOW = 0.74;
const SHORTS_HIGH = 0.99;
const SHORTS_HALF_WIDTH = 0.3;

const SUBSURFACE_LIGHT = `${RIM_LIGHT}
#if NUM_DIR_LIGHTS > 0
{
  float facing = dot(normal, directionalLights[0].direction);
  float terminator = smoothstep(-0.35, 0.1, facing) * smoothstep(0.5, 0.0, facing);
  vec3 bleed = vec3(0.09, 0.035, 0.02) * terminator;
  reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb * bleed;
}
#endif`;

export function createSkinMaterial(source: MeshStandardMaterial): MeshPhysicalMaterial {
  const skin = new MeshPhysicalMaterial({
    map: source.map,
    color: new Color(0.84, 0.93, 0.98),
    roughness: 0.55,
    clearcoat: 0.42,
    clearcoatRoughness: 0.3,
    specularIntensity: 0.6,
  });
  skin.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', SUBSURFACE_LIGHT);
  };
  return skin;
}

function removeSkinUnderShorts(geometry: BufferGeometry): void {
  const index = geometry.getIndex();
  if (!index) {
    return;
  }
  const position = geometry.getAttribute('position');
  const isCovered = (vertex: number) => {
    const height = position.getY(vertex);
    const isBetweenHands = Math.abs(position.getX(vertex)) < SHORTS_HALF_WIDTH;
    return isBetweenHands && height > SHORTS_LOW && height < SHORTS_HIGH;
  };
  const visible: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (!corners.every(isCovered)) {
      visible.push(...corners);
    }
  }
  geometry.setIndex(visible);
}

export function createHairMaterial(source: MeshStandardMaterial): MeshStandardMaterial {
  const hair = source.clone();
  hair.roughness = 0.62;
  hair.metalness = 0;
  hair.color.setScalar(0.62);
  hair.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', RIM_LIGHT);
  };
  return hair;
}

export function prepareSurfer(model: Object3D): void {
  const body = model.getObjectByName('Body') as SkinnedMesh;
  body.parent!.add(createShirt(body));
  model.traverse((object) => {
    if (object instanceof SkinnedMesh) prepareSurferMesh(object);
  });
}

function prepareSurferMesh(mesh: SkinnedMesh): void {
  const material = mesh.material as MeshStandardMaterial;
  mesh.castShadow = mesh.name !== 'Eyelashes' && mesh.name !== 'Eyebrows';
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  if (material.map) {
    material.map.anisotropy = 8;
  }
  if (mesh.name === 'Body') {
    mesh.material = createSkinMaterial(material);
    removeSkinUnderShorts(mesh.geometry);
  }
  if (mesh.name === 'Hair') mesh.material = createHairMaterial(material);
  if (mesh.name === 'Boardshorts') mesh.material = createShortsMaterial(material);
}
