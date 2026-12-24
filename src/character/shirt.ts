import { BufferAttribute, BufferGeometry, SkinnedMesh, Vector3 } from 'three';
import { clamp01 } from '../core/math';
import { ShirtMaterial } from './clothMaterial';

const HEM_HEIGHT = 0.915;
const COLLAR = { x: 0, z: 0.008, radius: 0.08, highest: 1.5 };
const SLEEVE = { x: 0.213, y: 1.412, along: [0.65, -0.763], outward: [0.763, 0.65], inner: -0.085, length: 0.17 };
const SMOOTHING_PASSES = 7;
const CLEARANCE = 0.012;
const FIT = { shoulders: 0.01, hem: 0.026, sleeve: 0.013 };
const WAIST = { height: 1.09, spread: 0.12, fullness: 0.024 };

interface Cloth {
  sources: number[];
  triangles: number[];
}

function distanceDownSleeve(x: number, y: number): number | null {
  const outX = x - SLEEVE.x;
  const outY = y - SLEEVE.y;
  const outward = outX * SLEEVE.outward[0] + outY * SLEEVE.outward[1];
  const along = outX * SLEEVE.along[0] + outY * SLEEVE.along[1];
  return outward > SLEEVE.inner && along > 0 ? along : null;
}

function distanceToHem({ x, y, z }: Vector3): number {
  const down = distanceDownSleeve(Math.abs(x), y);
  if (down !== null) return SLEEVE.length - down;
  const collar = Math.hypot(x - COLLAR.x, z - COLLAR.z) - COLLAR.radius;
  const top = y > 1.4 ? Math.min(collar, COLLAR.highest - y) : 1;
  return Math.min(y - HEM_HEIGHT, top);
}

function cutCloth(body: BufferGeometry): Cloth {
  const position = body.getAttribute('position');
  const index = body.getIndex()!;
  const point = new Vector3();
  const welded = new Map<string, number>();
  const sources: number[] = [];
  const triangles: number[] = [];
  const weld = (vertex: number): number => {
    const key = point.fromBufferAttribute(position, vertex).toArray().map((value) => Math.round(value * 1e5)).join();
    const known = welded.get(key);
    if (known !== undefined) return known;
    welded.set(key, sources.length);
    return sources.push(vertex) - 1;
  };
  const isInside = (vertex: number) => distanceToHem(point.fromBufferAttribute(position, vertex)) > 0;
  for (let i = 0; i < index.count; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (corners.some(isInside)) triangles.push(...corners.map(weld));
  }
  return { sources, triangles };
}

function smoothOut(points: Vector3[], triangles: number[]): void {
  const neighbours = points.map(() => new Set<number>());
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = triangles.slice(i, i + 3);
    neighbours[a].add(b).add(c);
    neighbours[b].add(a).add(c);
    neighbours[c].add(a).add(b);
  }
  for (let pass = 0; pass < SMOOTHING_PASSES; pass++) {
    const before = points.map((point) => point.clone());
    points.forEach((point, vertex) => {
      const average = new Vector3();
      for (const neighbour of neighbours[vertex]) average.add(before[neighbour]);
      point.lerp(average.divideScalar(neighbours[vertex].size), 0.5);
    });
  }
}

function looseness({ x, y }: Vector3): number {
  if (distanceDownSleeve(Math.abs(x), y) !== null) return FIT.sleeve;
  const drop = clamp01((1.42 - y) / (1.42 - HEM_HEIGHT));
  const waist = WAIST.fullness * Math.exp(-(((y - WAIST.height) / WAIST.spread) ** 2));
  return FIT.shoulders + (FIT.hem - FIT.shoulders) * drop + waist;
}

function drape(points: Vector3[], skin: Vector3[], triangles: number[]): BufferGeometry {
  const geometry = new BufferGeometry().setFromPoints(points);
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal');
  const outward = new Vector3();
  points.forEach((point, vertex) => {
    outward.fromBufferAttribute(normals, vertex);
    const sunken = skin[vertex].clone().sub(point).dot(outward);
    point.addScaledVector(outward, Math.max(looseness(point), sunken + CLEARANCE));
  });
  geometry.setFromPoints(points);
  geometry.computeVertexNormals();
  return geometry;
}

function copyAttribute(from: BufferGeometry, name: string, vertices: number[]): BufferAttribute {
  const source = from.getAttribute(name);
  const { itemSize } = source;
  const count = vertices.length * itemSize;
  const values = name === 'skinIndex' ? new Uint16Array(count) : new Float32Array(count);
  vertices.forEach((vertex, index) => {
    for (let item = 0; item < itemSize; item++) values[index * itemSize + item] = source.getComponent(vertex, item);
  });
  return new BufferAttribute(values, itemSize);
}

export function createShirt(body: SkinnedMesh): SkinnedMesh {
  const { sources, triangles } = cutCloth(body.geometry);
  const position = body.geometry.getAttribute('position');
  const points = sources.map((vertex) => new Vector3().fromBufferAttribute(position, vertex));
  const hems = new Float32Array(points.map(distanceToHem));
  const skin = points.map((point) => point.clone());
  smoothOut(points, triangles);
  const geometry = drape(points, skin, triangles);
  geometry.setAttribute('aHem', new BufferAttribute(hems, 1));
  geometry.setAttribute('skinIndex', copyAttribute(body.geometry, 'skinIndex', sources));
  geometry.setAttribute('skinWeight', copyAttribute(body.geometry, 'skinWeight', sources));
  const shirt = new SkinnedMesh(geometry, new ShirtMaterial());
  shirt.name = 'Shirt';
  shirt.bind(body.skeleton, body.bindMatrix);
  return shirt;
}
