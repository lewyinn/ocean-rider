import { BufferAttribute, BufferGeometry, Quaternion, SkinnedMesh, SphereGeometry, Vector3 } from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Gait, gaitAtRest } from '../character/Gait';
import { clonePose, FREE_HANDS, SIT, STANCE, type Pose } from '../character/poses';
import { restPose } from '../character/restPose';
import { SurferRig } from '../character/SurferRig';
import type { Posture } from '../world/places';
import type { BodyModel } from './BodyModel';
import type { FigureKind } from './Role';
import { roughTriangles } from './simplify';

interface Part {
  mesh: string;
  region: number;
  triangles: number;
  swell: number;
}

const REGION = { skin: 0, top: 1, bottom: 2, hair: 3, board: 4 };
const PARTS: Record<'man' | 'woman', readonly Part[]> = {
  man: [
    { mesh: 'Body', region: REGION.skin, triangles: 620, swell: 0 },
    { mesh: 'Tee', region: REGION.top, triangles: 220, swell: 0.012 },
    { mesh: 'Shorts', region: REGION.bottom, triangles: 160, swell: 0.014 },
    { mesh: 'Hair', region: REGION.hair, triangles: 140, swell: 0.004 },
  ],
  woman: [
    { mesh: 'Body', region: REGION.skin, triangles: 620, swell: 0 },
    { mesh: 'Tank', region: REGION.top, triangles: 180, swell: 0.012 },
    { mesh: 'Skirt', region: REGION.bottom, triangles: 180, swell: 0.014 },
    { mesh: 'Hair', region: REGION.hair, triangles: 180, swell: 0.004 },
  ],
};
const BOARD = { halfWidth: 0.26, halfThickness: 0.035, halfLength: 0.93 };
const NO_LEAN = new Quaternion();

function steppingPose(phase: number): Pose {
  const pose = clonePose(FREE_HANDS);
  const stride = { ...gaitAtRest(0), phase, strideLength: 1.35, moving: 1, speed: 1.5 };
  new Gait(FREE_HANDS, ['left', 'right']).apply(pose, stride);
  return pose;
}

function restingPose(posture: Posture): Pose {
  const pose = clonePose(FREE_HANDS);
  restPose(pose, posture, 0);
  return pose;
}

function poseOf(kind: FigureKind): Pose {
  switch (kind) {
    case 'standing':
      return clonePose(FREE_HANDS);
    case 'stepLeft':
      return steppingPose(0);
    case 'stepRight':
      return steppingPose(0.5);
    case 'onBoard':
      return clonePose(SIT);
    case 'surfing':
      return clonePose(STANCE);
    default:
      return restingPose(kind);
  }
}

function withRegion(geometry: BufferGeometry, region: number): BufferGeometry {
  const regions = new Float32Array(geometry.getAttribute('position').count).fill(region);
  geometry.setAttribute('aRegion', new BufferAttribute(regions, 1));
  return geometry;
}

function bakePart(mesh: SkinnedMesh, { region, swell, triangles }: Part): BufferGeometry {
  const { geometry } = mesh;
  const hem = geometry.getAttribute('_hem');
  const normals = geometry.getAttribute('normal');
  const indices = roughTriangles(geometry, triangles);
  const positions: number[] = [];
  const vertex = new Vector3();
  const normal = new Vector3();
  for (let i = 0; i < indices.length; i += 3) {
    const corners = [indices[i], indices[i + 1], indices[i + 2]];
    if (hem && corners.every((corner) => hem.getX(corner) < 0)) continue;
    for (const corner of corners) {
      vertex.fromBufferAttribute(geometry.getAttribute('position'), corner);
      vertex.addScaledVector(normal.fromBufferAttribute(normals, corner), swell);
      mesh.applyBoneTransform(corner, vertex).applyMatrix4(mesh.matrixWorld);
      positions.push(vertex.x, vertex.y, vertex.z);
    }
  }
  const baked = new BufferGeometry();
  baked.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  const smooth = mergeVertices(baked, 1e-4);
  smooth.computeVertexNormals();
  return withRegion(smooth, region);
}

function bakeBoard(): BufferGeometry {
  const board = new SphereGeometry(1, 14, 8).scale(BOARD.halfWidth, BOARD.halfThickness, BOARD.halfLength);
  board.deleteAttribute('uv');
  return withRegion(board, REGION.board);
}

export function bakeFigure(model: BodyModel, sex: 'man' | 'woman', kind: FigureKind): BufferGeometry {
  const body = model.createBody();
  const rig = new SurferRig(body);
  rig.apply(poseOf(kind), NO_LEAN);
  rig.group.updateMatrixWorld(true);
  const parts = PARTS[sex].map((part) => bakePart(body.getObjectByName(part.mesh) as SkinnedMesh, part));
  if (kind === 'onBoard' || kind === 'surfing') parts.push(bakeBoard());
  return mergeGeometries(parts);
}
