import {
  Color,
  Mesh,
  MeshStandardMaterial,
  SkinnedMesh,
  Vector2,
  type Object3D,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { GarmentMaterial, SHORTS, SKIRT, TOP } from './clothMaterial';
import { RIM_LIGHT } from './rimLight';

const UNSHADED = ['Eyelashes', 'Eyebrows', 'HairEdges'];
const SKIN_RELIEF = new Vector2(0.55, 0.55);
const EDGE_ALPHA = 0.06;

const SKIN_LIGHT = `${RIM_LIGHT}
#if NUM_DIR_LIGHTS > 0
{
  vec3 sunward = directionalLights[0].direction;
  vec3 sunlight = mix(directLight.color, directionalLights[0].color, 0.35);
  float facing = dot(normal, sunward);
  vec3 spread = vec3(0.42, 0.16, 0.1);
  vec3 wrapped = max(vec3(0.0), (vec3(facing) + spread) / (1.0 + spread));
  vec3 scattered = wrapped * wrapped - vec3(max(0.0, facing) * max(0.0, facing));
  reflectedLight.directDiffuse += sunlight * diffuseColor.rgb * max(vec3(0.0), scattered) * 0.32;
  vec3 worldNormal = inverseTransformDirection(normal, viewMatrix);
  float fromSand = 0.5 - 0.5 * worldNormal.y;
  vec3 bounce = directionalLights[0].color * vec3(0.05, 0.038, 0.026) * fromSand;
  reflectedLight.indirectDiffuse += bounce * diffuseColor.rgb;
}
#endif`;

const HAIR_LIGHT = `${RIM_LIGHT}
#if NUM_DIR_LIGHTS > 0
{
  vec3 stepX = dFdx(-vViewPosition);
  vec3 stepY = dFdy(-vViewPosition);
  vec2 uvX = dFdx(vMapUv);
  vec2 uvY = dFdy(vMapUv);
  vec3 strand = normalize(stepY * uvX.x - stepX * uvY.x + vec3(1e-6));
  strand = normalize(strand + normal * (diffuseColor.g - 0.1) * 0.8);
  vec3 halfway = normalize(directionalLights[0].direction + geometryViewDir);
  float along = dot(strand, halfway);
  float across = sqrt(max(0.0, 1.0 - along * along));
  float reached = smoothstep(-0.2, 0.5, dot(normal, directionalLights[0].direction));
  vec3 gloss = 0.03 * pow(across, 70.0) + (0.012 + 0.6 * diffuseColor.rgb) * pow(across, 16.0) * 0.32;
  reflectedLight.directSpecular += directLight.color * gloss * reached;
}
#endif`;

function lightWith(code: string): (shader: WebGLProgramParametersWithUniforms) => void {
  return (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', code);
  };
}

function createSkinMaterial(source: MeshStandardMaterial): MeshStandardMaterial {
  const skin = source.clone();
  skin.normalScale = SKIN_RELIEF;
  skin.onBeforeCompile = lightWith(SKIN_LIGHT);
  skin.customProgramCacheKey = () => 'skin';
  return skin;
}

export function createHairMaterial(source: MeshStandardMaterial): MeshStandardMaterial {
  const hair = source.clone();
  hair.roughness = 0.7;
  hair.color = new Color(1, 1, 1);
  hair.onBeforeCompile = lightWith(HAIR_LIGHT);
  hair.customProgramCacheKey = () => 'hair';
  return hair;
}

function softenHairEdges(hair: SkinnedMesh): void {
  const material = (hair.material as MeshStandardMaterial).clone();
  material.onBeforeCompile = lightWith(HAIR_LIGHT);
  material.customProgramCacheKey = () => 'hair';
  material.alphaTest = EDGE_ALPHA;
  material.transparent = true;
  material.depthWrite = false;
  const edges = new SkinnedMesh(hair.geometry, material);
  edges.name = 'HairEdges';
  edges.frustumCulled = false;
  edges.bind(hair.skeleton, hair.bindMatrix);
  hair.parent!.add(edges);
}

function chooseMaterial(name: string, source: MeshStandardMaterial): MeshStandardMaterial {
  switch (name) {
    case 'Body':
    case 'Chest':
      return createSkinMaterial(source);
    case 'Hair':
      return createHairMaterial(source);
    case 'Tee':
    case 'Tank':
      return new GarmentMaterial(TOP);
    case 'Shorts':
      return new GarmentMaterial(SHORTS);
    case 'Skirt':
      return new GarmentMaterial(SKIRT);
    default:
      return source;
  }
}

export function preparePerson(model: Object3D): void {
  model.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const source = object.material as MeshStandardMaterial;
    if (source.map) source.map.anisotropy = 8;
    object.material = chooseMaterial(object.name, source);
    object.castShadow = !UNSHADED.includes(object.name);
    object.receiveShadow = true;
    object.frustumCulled = false;
  });
}

export function prepareSurfer(model: Object3D): void {
  preparePerson(model);
  const hair = model.getObjectByName('Hair');
  if (hair instanceof SkinnedMesh) softenHairEdges(hair);
}
