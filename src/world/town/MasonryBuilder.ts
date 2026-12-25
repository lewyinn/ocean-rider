import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Euler,
  Matrix4,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { gridGeometry, type Triple } from '../PropBuilder';
import { layerOf, metresOf, type SurfaceId } from './surfaces';

type Tint = 'none' | 'wall' | 'accent';

export interface Finish {
  surface: SurfaceId;
  color: Color;
  tint?: Tint;
  glow?: number;
}

const UP = new Vector3(0, 1, 0);
const TINTS: readonly Tint[] = ['none', 'wall', 'accent'];

function spreadUvs(geometry: BufferGeometry, metres: number): void {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uvs = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    const sideways = Math.abs(normal.getX(i));
    const upwards = Math.abs(normal.getY(i));
    const isFlat = upwards > 0.7;
    const isSide = !isFlat && sideways > Math.abs(normal.getZ(i));
    uvs[i * 2] = (isSide ? z : x) / metres;
    uvs[i * 2 + 1] = (isFlat ? z : y) / metres;
  }
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
}

function scaleUvs(geometry: BufferGeometry, across: number, up: number): void {
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * across, uv.getY(i) * up);
}

export class MasonryBuilder {
  private readonly parts: BufferGeometry[] = [];
  private base = new Matrix4();

  within(at: Triple, yaw: number, draw: () => void): void {
    const outer = this.base;
    this.base = outer.clone().multiply(new Matrix4().makeRotationY(yaw).setPosition(...at));
    draw();
    this.base = outer;
  }

  add(geometry: BufferGeometry, { color, glow = 0, surface, tint = 'none' }: Finish): void {
    const { count } = geometry.getAttribute('position');
    const colors = new Float32Array(count * 3);
    const finishes = new Float32Array(count * 3);
    const tintIndex = TINTS.indexOf(tint);
    for (let i = 0; i < count; i++) {
      color.toArray(colors, i * 3);
      finishes.set([layerOf(surface), tintIndex, glow], i * 3);
    }
    geometry.setAttribute('color', new BufferAttribute(colors, 3));
    geometry.setAttribute('aFinish', new BufferAttribute(finishes, 3));
    this.parts.push(geometry.applyMatrix4(this.base));
  }

  polygon(corners: readonly Triple[], finish: Finish): void {
    const points = corners.map((corner) => new Vector3(...corner));
    const along = points[1].clone().sub(points[0]).normalize();
    const normal = new Vector3().crossVectors(along, points[points.length - 1].clone().sub(points[0])).normalize();
    const upwards = new Vector3().crossVectors(normal, along);
    const metres = metresOf(finish.surface);
    const geometry = new BufferGeometry();
    const attribute = (values: number[], size: number) => new BufferAttribute(new Float32Array(values), size);
    const uvs = points.flatMap((point) => [point.dot(along) / metres, -point.dot(upwards) / metres]);
    const normals = points.flatMap(() => normal.toArray());
    geometry.setAttribute('position', attribute(corners.flat(), 3));
    geometry.setAttribute('normal', attribute(normals, 3));
    geometry.setAttribute('uv', attribute(uvs, 2));
    geometry.setIndex(points.slice(2).flatMap((_, index) => [0, index + 1, index + 2]));
    this.add(geometry, finish);
  }

  box(size: Triple, at: Triple, finish: Finish, turn: Triple = [0, 0, 0]): void {
    const geometry = new BoxGeometry(...size);
    spreadUvs(geometry, metresOf(finish.surface));
    if (finish.surface === 'planks' && size[0] > size[1] && size[0] > size[2]) this.layGrainAcross(geometry);
    const rotation = new Quaternion().setFromEuler(new Euler(...turn));
    this.add(geometry.applyMatrix4(new Matrix4().compose(new Vector3(...at), rotation, new Vector3(1, 1, 1))), finish);
  }

  beam(from: Triple, to: Triple, radius: number, finish: Finish, sides = 8, endRadius = radius): void {
    const start = new Vector3(...from);
    const direction = new Vector3(...to).sub(start);
    const length = direction.length();
    const geometry = new CylinderGeometry(endRadius, radius, length, sides);
    const metres = metresOf(finish.surface);
    scaleUvs(geometry, (Math.PI * 2 * radius) / metres, length / metres);
    const rotation = new Quaternion().setFromUnitVectors(UP, direction.normalize());
    const middle = start.addScaledVector(direction, length / 2);
    this.add(geometry.applyMatrix4(new Matrix4().compose(middle, rotation, new Vector3(1, 1, 1))), finish);
  }

  ball(at: Triple, size: Triple, finish: Finish, detail = 10): void {
    const geometry = new SphereGeometry(1, detail, Math.ceil(detail * 0.7));
    geometry.applyMatrix4(new Matrix4().makeScale(...size).setPosition(...at));
    spreadUvs(geometry, metresOf(finish.surface));
    this.add(geometry, finish);
  }

  sheet(
    columns: number,
    rows: number,
    size: readonly [width: number, length: number],
    place: (u: number, v: number, out: Vector3) => void,
    finish: Finish,
  ): void {
    const geometry = gridGeometry(columns, rows, place);
    const metres = metresOf(finish.surface);
    scaleUvs(geometry, size[0] / metres, size[1] / metres);
    this.add(geometry, finish);
  }

  build(): BufferGeometry {
    return mergeGeometries(this.parts);
  }

  private layGrainAcross(geometry: BufferGeometry): void {
    const uv = geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i));
  }
}
