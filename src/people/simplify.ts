import { BufferAttribute, BufferGeometry } from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

const LARGEST_ERROR = { gentle: 0.012, rough: 0.4 };

export const simplifierReady = MeshoptSimplifier.ready;

function indicesOf(geometry: BufferGeometry): Uint32Array {
  return Uint32Array.from(geometry.getIndex()!.array);
}

function positionsOf(geometry: BufferGeometry): Float32Array {
  return Float32Array.from(geometry.getAttribute('position').array);
}

function targetCount(indexCount: number, share: number): number {
  return Math.max(3, Math.floor((indexCount * share) / 3) * 3);
}

export function simplified(geometry: BufferGeometry, share: number): BufferGeometry {
  const indices = indicesOf(geometry);
  const target = targetCount(indices.length, share);
  const [kept] = MeshoptSimplifier.simplify(indices, positionsOf(geometry), 3, target, LARGEST_ERROR.gentle);
  const copy = new BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) copy.setAttribute(name, attribute);
  copy.setIndex(new BufferAttribute(kept, 1));
  return copy;
}

export function roughTriangles(geometry: BufferGeometry, triangleCount: number): Uint32Array {
  const indices = indicesOf(geometry);
  const target = Math.min(indices.length, triangleCount * 3);
  return MeshoptSimplifier.simplifySloppy(
    indices,
    positionsOf(geometry),
    3,
    null,
    target,
    LARGEST_ERROR.rough,
  )[0];
}
