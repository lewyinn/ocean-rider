import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Treat } from '../world/places';

export type Handheld = Treat | 'tray';

type Place = readonly [x: number, y: number, z: number];

const LEAF = new Color(0x5d8c33);
const HUSK = new Color(0xe9dcb8);
const WHITE = new Color(0xf5efe4);
const COFFEE = new Color(0x4a2a17);
const STRAW = new Color(0xe2725b);
const JUICE = new Color(0xf0942b);
const MANGO = new Color(0xf6b63c);
const BERRY = new Color(0xd9607a);
const WAFER = new Color(0xcf9350);
const WOOD = new Color(0x7a4f2c);
const STEAM_LID = new Color(0x2b2320);

const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
const geometries = new Map<Handheld, BufferGeometry>();

function painted(geometry: BufferGeometry, color: Color, at: Place): BufferGeometry {
  const { count } = geometry.getAttribute('position');
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) color.toArray(colors, i * 3);
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  return geometry.applyMatrix4(new Matrix4().makeTranslation(...at));
}

function cup(top: number, bottom: number, height: number, color: Color, at: Place): BufferGeometry {
  return painted(new CylinderGeometry(top, bottom, height, 16), color, at);
}

function ball(radius: number, color: Color, at: Place): BufferGeometry {
  return painted(new SphereGeometry(radius, 14, 10), color, at);
}

function coconut([x, y, z]: Place): BufferGeometry[] {
  return [
    ball(0.075, LEAF, [x, y, z]),
    cup(0.042, 0.05, 0.03, HUSK, [x, y + 0.068, z]),
    cup(0.004, 0.004, 0.15, STRAW, [x - 0.012, y + 0.13, z]),
  ];
}

function juice([x, y, z]: Place): BufferGeometry[] {
  return [
    cup(0.036, 0.028, 0.12, JUICE, [x, y, z]),
    cup(0.038, 0.037, 0.018, WHITE, [x, y + 0.066, z]),
    cup(0.004, 0.004, 0.12, STRAW, [x - 0.01, y + 0.11, z]),
  ];
}

const PARTS: Record<Handheld, () => BufferGeometry[]> = {
  coconut: () => coconut([0, 0.01, 0]),
  juice: () => juice([0, 0.02, 0]),
  coffee: () => [
    cup(0.038, 0.029, 0.1, WHITE, [0, 0.015, 0]),
    cup(0.039, 0.037, 0.035, COFFEE, [0, 0.012, 0]),
    cup(0.036, 0.04, 0.012, STEAM_LID, [0, 0.071, 0]),
  ],
  gelato: () => [
    painted(new CylinderGeometry(0.03, 0.006, 0.12, 14), WAFER, [0, 0, 0]),
    ball(0.036, MANGO, [0, 0.078, 0]),
    ball(0.03, BERRY, [0, 0.118, 0]),
  ],
  tray: () => [
    cup(0.19, 0.18, 0.016, WOOD, [0.05, 0.05, 0.05]),
    ...coconut([0, 0.13, 0.09]),
    ...juice([0.12, 0.12, 0.02]),
  ],
};

function geometryOf(kind: Handheld): BufferGeometry {
  const known = geometries.get(kind);
  if (known) return known;
  const geometry = mergeGeometries(PARTS[kind]());
  geometries.set(kind, geometry);
  return geometry;
}

export class HandheldMesh extends Mesh<BufferGeometry, MeshStandardMaterial> {
  private kind: Handheld | null = null;

  constructor() {
    super(undefined, material);
    this.castShadow = true;
    this.visible = false;
  }

  show(kind: Handheld | null): void {
    this.visible = kind !== null;
    if (!kind || kind === this.kind) return;
    this.kind = kind;
    this.geometry = geometryOf(kind);
  }
}
