import {
  Color,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  Vector3,
  type BufferGeometry,
} from 'three';
import type { BodyModel } from './BodyModel';
import { bakeFigure } from './bakeFigure';
import { colorsOf, isWoman, type Look } from './looks';
import type { FigureKind, Role } from './Role';

type Sex = 'man' | 'woman';
type Cloth = 'aSkin' | 'aTop' | 'aBottom';

const FIGURE_KINDS: readonly FigureKind[] = [
  'standing',
  'stepLeft',
  'stepRight',
  'beanBag',
  'sunbed',
  'log',
  'chair',
  'swing',
  'onBoard',
  'surfing',
];
const CLOTHS: readonly Cloth[] = ['aSkin', 'aTop', 'aBottom'];
const HAIR_COLOR = 'vec3(0.022, 0.014, 0.01)';
const BOARD_COLOR = 'vec3(0.82, 0.76, 0.64)';

const VERTEX_COMMON = `#include <common>
attribute float aRegion;
attribute vec3 aSkin;
attribute vec3 aTop;
attribute vec3 aBottom;
varying vec3 vPaint;`;

const VERTEX_PAINT = `#include <begin_vertex>
vPaint = aSkin;
if (aRegion > 0.5) vPaint = aTop;
if (aRegion > 1.5) vPaint = aBottom;
if (aRegion > 2.5) vPaint = ${HAIR_COLOR};
if (aRegion > 3.5) vPaint = ${BOARD_COLOR};`;

function createFigureMaterial(): MeshLambertMaterial {
  const material = new MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', VERTEX_COMMON)
      .replace('#include <begin_vertex>', VERTEX_PAINT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPaint;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= vPaint;');
  };
  return material;
}

class FigureBatch {
  readonly mesh: InstancedMesh;
  private readonly cloths: Record<Cloth, InstancedBufferAttribute>;
  private count = 0;

  constructor(
    geometry: BufferGeometry,
    material: MeshLambertMaterial,
    private readonly capacity: number,
  ) {
    this.mesh = new InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    const attribute = () => new InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(DynamicDrawUsage);
    this.cloths = { aSkin: attribute(), aTop: attribute(), aBottom: attribute() };
    for (const cloth of CLOTHS) geometry.setAttribute(cloth, this.cloths[cloth]);
  }

  clear(): void {
    this.count = 0;
  }

  add(matrix: Matrix4, colors: Record<Cloth, Color>): void {
    if (this.count >= this.capacity) return;
    this.mesh.setMatrixAt(this.count, matrix);
    for (const cloth of CLOTHS) colors[cloth].toArray(this.cloths[cloth].array, this.count * 3);
    this.count++;
  }

  finish(): void {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    if (this.count === 0) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    for (const cloth of CLOTHS) this.cloths[cloth].needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

export class DistantCrowd {
  readonly group = new Group();
  private readonly material = createFigureMaterial();
  private readonly batches = new Map<string, FigureBatch>();
  private readonly colors = new Map<Look, Record<Cloth, Color>>();
  private readonly matrix = new Matrix4();
  private readonly scale = new Vector3();

  constructor(bodies: Record<Sex, BodyModel>, capacity: number) {
    for (const sex of ['man', 'woman'] as const) {
      for (const kind of FIGURE_KINDS) {
        const batch = new FigureBatch(bakeFigure(bodies[sex], sex, kind), this.material, capacity);
        this.batches.set(`${sex}:${kind}`, batch);
        this.group.add(batch.mesh);
      }
    }
  }

  show(roles: Iterable<Role>): void {
    for (const batch of this.batches.values()) batch.clear();
    for (const { figure, look, position, rotation } of roles) {
      const sex = isWoman(look.body) ? 'woman' : 'man';
      this.matrix.compose(position, rotation, this.scale.setScalar(look.scale));
      this.batches.get(`${sex}:${figure}`)!.add(this.matrix, this.colorsFor(look));
    }
    for (const batch of this.batches.values()) batch.finish();
  }

  dispose(): void {
    for (const batch of this.batches.values()) batch.dispose();
    this.material.dispose();
  }

  private colorsFor(look: Look): Record<Cloth, Color> {
    const known = this.colors.get(look);
    if (known) return known;
    const { bottom, skin, top } = colorsOf(look);
    const colors = { aSkin: new Color(skin), aTop: new Color(top), aBottom: new Color(bottom) };
    this.colors.set(look, colors);
    return colors;
  }
}
