import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  Euler,
  Matrix4,
  Quaternion,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FlameBuilder, type LightSource } from './flames';
import { SURFACE_TILE, type Surface } from './propTexture';

export type Triple = readonly [number, number, number];
type Paint = Color | ((point: Vector3) => Color);
type Flex = (point: Vector3, foldedOffset: Vector3) => number;

const UP = new Vector3(0, 1, 0);
const TILE_INSET = 0.02;
const POSITION_SIZE = 3;
const FLEX_SIZE = 4;

export const rgb = (hex: number) => new Color(hex);

function addTileUvs(geometry: BufferGeometry, surface: Surface): void {
  const uv = geometry.getAttribute('uv');
  const [column, row] = SURFACE_TILE[surface];
  const inTile = (value: number) => TILE_INSET + (1 - 2 * TILE_INSET) * Math.min(1, Math.max(0, value));
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (column + inTile(uv.getX(i))) / 2, (row + inTile(uv.getY(i))) / 2);
  }
}

function runGrainAcross(geometry: BufferGeometry): void {
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getY(i), uv.getX(i));
  }
}

function addColors(geometry: BufferGeometry, paint: Paint): void {
  const position = geometry.getAttribute('position');
  const colors = new Float32Array(position.count * POSITION_SIZE);
  const point = new Vector3();
  for (let i = 0; i < position.count; i++) {
    const color = paint instanceof Color ? paint : paint(point.fromBufferAttribute(position, i));
    color.toArray(colors, i * POSITION_SIZE);
  }
  geometry.setAttribute('color', new BufferAttribute(colors, POSITION_SIZE));
}

export function gridGeometry(
  columns: number,
  rows: number,
  place: (u: number, v: number, out: Vector3) => void,
): BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const point = new Vector3();
  for (let row = 0; row <= rows; row++) {
    for (let column = 0; column <= columns; column++) {
      const u = column / columns;
      const v = row / rows;
      place(u, v, point);
      positions.push(point.x, point.y, point.z);
      uvs.push(u, v);
      if (row === rows || column === columns) continue;
      const corner = row * (columns + 1) + column;
      const above = corner + columns + 1;
      indices.push(corner, corner + 1, above, corner + 1, above + 1, above);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), POSITION_SIZE));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export class PropBuilder {
  readonly flames = new FlameBuilder();
  private readonly solids: BufferGeometry[] = [];
  private readonly bulbs: BufferGeometry[] = [];
  private readonly base = new Matrix4();
  private readonly turn = new Quaternion();
  private flex: Flex | null = null;
  private readonly scratch = new Vector3();

  moveTo(x: number, y: number, z: number, yaw: number): void {
    this.turn.setFromAxisAngle(UP, yaw);
    this.base.compose(new Vector3(x, y, z), this.turn, new Vector3(1, 1, 1));
    this.flex = null;
  }

  add(geometry: BufferGeometry, surface: Surface, paint: Paint, transform?: Matrix4): void {
    addColors(geometry, paint);
    addTileUvs(geometry, surface);
    if (transform) geometry.applyMatrix4(transform);
    this.addFlex(geometry);
    this.solids.push(geometry.applyMatrix4(this.base));
  }

  bendInWind(flex: Flex | null): void {
    this.flex = flex;
  }

  box(size: Triple, at: Triple, surface: Surface, paint: Paint, turn: Triple = [0, 0, 0]): void {
    const rotation = new Quaternion().setFromEuler(new Euler(...turn));
    const transform = new Matrix4().compose(new Vector3(...at), rotation, new Vector3(1, 1, 1));
    const geometry = new BoxGeometry(...size);
    if (surface === 'wood' && size[0] > size[2]) runGrainAcross(geometry);
    this.add(geometry, surface, paint, transform);
  }

  beam(from: Triple, to: Triple, radius: number, surface: Surface, paint: Paint, sides = 8, endRadius = radius): void {
    const start = new Vector3(...from);
    const direction = new Vector3(...to).sub(start);
    const length = direction.length();
    const rotation = new Quaternion().setFromUnitVectors(UP, direction.normalize());
    const middle = start.addScaledVector(direction, length / 2);
    const transform = new Matrix4().compose(middle, rotation, new Vector3(1, 1, 1));
    this.add(new CylinderGeometry(endRadius, radius, length, sides), surface, paint, transform);
  }

  tube(points: readonly Triple[], radius: number, surface: Surface, paint: Paint, sections = 16, sides = 6): void {
    const curve = new CatmullRomCurve3(points.map((point) => new Vector3(...point)));
    this.add(new TubeGeometry(curve, sections, radius, sides), surface, paint);
  }

  ball(at: Triple, size: Triple, surface: Surface, paint: Paint, detail = 10): void {
    const transform = new Matrix4().makeScale(...size).setPosition(...at);
    this.add(new SphereGeometry(1, detail, Math.ceil(detail * 0.7)), surface, paint, transform);
  }

  bulb(at: Triple, radius: number, color: Color): void {
    const geometry = new SphereGeometry(radius, 7, 5).translate(...at);
    addColors(geometry, color);
    this.bulbs.push(geometry.applyMatrix4(this.base));
  }

  flame(at: Triple, width: number, height: number): void {
    this.flames.flame(this.toWorld(at), width, height);
  }

  halo(at: Triple, size: number, color: Color, source: LightSource = 'lamp'): void {
    this.flames.halo(this.toWorld(at), size, color, source);
  }

  pool(at: Triple, size: number, color: Color, source: LightSource = 'lamp'): void {
    this.flames.pool(this.toWorld(at), size, color, source);
  }

  buildSolids(): BufferGeometry {
    return mergeGeometries(this.solids);
  }

  buildBulbs(): BufferGeometry | null {
    return this.bulbs.length > 0 ? mergeGeometries(this.bulbs) : null;
  }

  private addFlex(geometry: BufferGeometry): void {
    const position = geometry.getAttribute('position');
    const values = new Float32Array(position.count * FLEX_SIZE);
    const fold = new Vector3();
    for (let i = 0; this.flex && i < position.count; i++) {
      this.scratch.fromBufferAttribute(position, i);
      const sway = this.flex(this.scratch, fold.set(0, 0, 0));
      fold.applyQuaternion(this.turn);
      values.set([fold.x, fold.y, fold.z, sway], i * FLEX_SIZE);
    }
    geometry.setAttribute('aFlex', new BufferAttribute(values, FLEX_SIZE));
  }

  private toWorld(at: Triple): Vector3 {
    return this.scratch.set(...at).applyMatrix4(this.base);
  }
}
