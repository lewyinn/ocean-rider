import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, Vector3 } from 'three';

export interface PalmGeometry {
  trunk: BufferGeometry;
  crown: BufferGeometry;
}

interface Frond {
  origin: Vector3;
  forward: Vector3;
  side: Vector3;
  pitch: number;
  length: number;
  droop: number;
  age: number;
  dryness: number;
}

const FRONDS = 23;
const COCONUTS = 7;
const COCONUT_RADIUS = 0.12;
const COCONUT_SECTIONS = 6;
const STEM_SECTIONS = 7;
const GOLDEN_ANGLE = 2.39996;
const DETAILED_LEAFLETS = 20;
const UP = new Vector3(0, 1, 0);
const WHITE = new Color(1, 1, 1);
const STEM_GREEN = new Color(0.3, 0.34, 0.1);
const STEM_DRY = new Color(0.36, 0.25, 0.12);
const COCONUT_GREEN = new Color(0.16, 0.17, 0.05);

class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly colors: number[] = [];
  private readonly flexes: number[] = [];
  private readonly indices: number[] = [];

  vertex(position: Vector3, normal: Vector3, color: Color, flex: number, u = 0, v = 0): number {
    this.positions.push(position.x, position.y, position.z);
    this.normals.push(normal.x, normal.y, normal.z);
    this.uvs.push(u, v);
    this.colors.push(color.r, color.g, color.b);
    this.flexes.push(flex);
    return this.positions.length / 3 - 1;
  }

  triangles(...indices: number[]): void {
    this.indices.push(...indices);
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(this.uvs), 2));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.colors), 3));
    geometry.setAttribute('aFlex', new BufferAttribute(new Float32Array(this.flexes), 1));
    geometry.setIndex(this.indices);
    return geometry;
  }
}

function createSequence(seed: number): () => number {
  let state = seed * 7919;
  return () => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
}

function buildTrunk(curve: CatmullRomCurve3, height: number, isDetailed: boolean): BufferGeometry {
  const builder = new MeshBuilder();
  const sections = isDetailed ? 34 : 14;
  const sides = isDetailed ? 14 : 8;
  const normal = new Vector3();
  const binormal = new Vector3();
  for (let section = 0; section <= sections; section++) {
    const t = section / sections;
    const centre = curve.getPoint(t);
    const tangent = curve.getTangent(t);
    normal.set(0, 0, 1).cross(tangent).normalize();
    binormal.crossVectors(tangent, normal);
    const ring = 1 + 0.035 * Math.sin(section * 2.4);
    const radius = (0.125 + 0.17 * Math.exp(-t * 11) + 0.03 * (1 - t)) * ring;
    for (let side = 0; side <= sides; side++) {
      const angle = (side / sides) * Math.PI * 2;
      const outward = normal.clone().multiplyScalar(Math.cos(angle)).addScaledVector(binormal, Math.sin(angle));
      const position = centre.clone().addScaledVector(outward, radius);
      const vertex = builder.vertex(position, outward, WHITE, 0, side / sides, t * height * 0.55);
      if (section < sections && side < sides) {
        const above = vertex + sides + 1;
        builder.triangles(vertex, vertex + 1, above, above, vertex + 1, above + 1);
      }
    }
  }
  return builder.build();
}

function createFrond(index: number, origin: Vector3, random: () => number): Frond {
  const age = index / FRONDS;
  const yaw = index * GOLDEN_ANGLE + random() * 0.3;
  const pitch = 1.15 - age * 1.75 + random() * 0.2;
  const length = 3.6 + random() * 1.1 - Math.abs(age - 0.4) * 0.6;
  const droop = 0.55 + age * 0.55 + random() * 0.2;
  let dryness = 0;
  if (age > 0.88) {
    dryness = 0.75;
  } else if (age > 0.75) {
    dryness = 0.25 * random();
  }
  return {
    origin,
    forward: new Vector3(Math.cos(yaw), 0, Math.sin(yaw)),
    side: new Vector3(-Math.sin(yaw), 0, Math.cos(yaw)),
    pitch,
    length,
    droop,
    age,
    dryness,
  };
}

function frondPoint(frond: Frond, t: number): Vector3 {
  const reach = frond.length * t * Math.cos(frond.pitch - frond.droop * 0.55 * t);
  const rise = frond.length * (Math.sin(frond.pitch) * t - frond.droop * 0.62 * t * t);
  return frond.origin.clone().addScaledVector(frond.forward, reach).addScaledVector(UP, rise + 0.1);
}

function addStem(builder: MeshBuilder, frond: Frond): void {
  const color = STEM_GREEN.clone().lerp(STEM_DRY, frond.dryness);
  for (let section = 0; section <= STEM_SECTIONS; section++) {
    const t = section / STEM_SECTIONS;
    const centre = frondPoint(frond, t);
    const width = 0.035 * (1 - t * 0.8);
    const left = builder.vertex(centre.clone().addScaledVector(frond.side, width), UP, color, t * t);
    const right = builder.vertex(centre.clone().addScaledVector(frond.side, -width), UP, color, t * t);
    if (section > 0) {
      builder.triangles(left - 2, right - 2, left, left, right - 2, right);
    }
  }
}

function leafletColor(t: number, dryness: number, random: () => number): Color {
  const shade = 0.75 + random() * 0.5;
  const green = new Color(0.066 * shade + 0.02 * t, 0.112 * shade + 0.02 * t, 0.024 * shade);
  return green.lerp(new Color(0.34 * shade, 0.23 * shade, 0.11 * shade), dryness);
}

function addLeaflets(builder: MeshBuilder, frond: Frond, count: number, random: () => number): void {
  const baseWidth = count > DETAILED_LEAFLETS ? 0.036 : 0.075;
  for (let index = 0; index < count; index++) {
    const t = 0.12 + 0.88 * (index / (count - 1));
    const base = frondPoint(frond, t);
    const tangent = frondPoint(frond, t + 0.02).sub(frondPoint(frond, t - 0.02)).normalize();
    const normal = new Vector3().crossVectors(frond.side, tangent).normalize();
    if (normal.y < 0) {
      normal.negate();
    }
    const profile = 0.34 + 0.62 * Math.sin(Math.PI * Math.min(1, 0.16 + t * 0.86));
    const length = profile * (0.9 + random() * 0.2);
    const width = baseWidth * (1.1 - t * 0.4);
    for (const side of [-1, 1]) {
      const outward = frond.side
        .clone()
        .multiplyScalar(side * 0.86)
        .addScaledVector(tangent, 0.5 + t * 0.35)
        .addScaledVector(normal, 0.1 - random() * 0.12)
        .normalize();
      addLeaflet(builder, { base, tangent, normal, outward, length, width, t, frond }, random);
    }
  }
}

interface Leaflet {
  base: Vector3;
  tangent: Vector3;
  normal: Vector3;
  outward: Vector3;
  length: number;
  width: number;
  t: number;
  frond: Frond;
}

function addLeaflet(builder: MeshBuilder, leaflet: Leaflet, random: () => number): void {
  const { base, tangent, outward, length, width, t, frond } = leaflet;
  const sag = 0.25 + 0.3 * frond.age + random() * 0.12;
  const middle = base.clone().addScaledVector(outward, length * 0.5);
  middle.y -= sag * length * 0.18;
  const tip = base.clone().addScaledVector(outward, length);
  tip.y -= sag * length * 0.85;
  const normal = new Vector3().crossVectors(outward, tangent).normalize();
  if (normal.y < 0) {
    normal.negate();
  }
  normal.lerp(leaflet.normal, 0.4).normalize();

  const color = leafletColor(t, frond.dryness, random);
  const flex = t * t * 0.8 + 0.2;
  const first = builder.vertex(base.clone().addScaledVector(tangent, width * 0.6), normal, color, t * t);
  builder.vertex(base.clone().addScaledVector(tangent, -width * 0.6), normal, color, t * t);
  builder.vertex(middle.clone().addScaledVector(tangent, width), normal, color, flex);
  builder.vertex(middle.clone().addScaledVector(tangent, -width), normal, color, flex);
  builder.vertex(tip, normal, color, flex * 1.5);
  builder.triangles(first, first + 1, first + 2, first + 2, first + 1, first + 3, first + 2, first + 3, first + 4);
}

function addCoconut(builder: MeshBuilder, centre: Vector3): void {
  for (let row = 0; row <= COCONUT_SECTIONS; row++) {
    const polar = (row / COCONUT_SECTIONS) * Math.PI;
    for (let column = 0; column <= COCONUT_SECTIONS; column++) {
      const azimuth = (column / COCONUT_SECTIONS) * Math.PI * 2;
      const outward = new Vector3().setFromSphericalCoords(1, polar, azimuth);
      const position = centre.clone().addScaledVector(outward, COCONUT_RADIUS);
      const vertex = builder.vertex(position, outward, COCONUT_GREEN, 0);
      if (row < COCONUT_SECTIONS && column < COCONUT_SECTIONS) {
        const below = vertex + COCONUT_SECTIONS + 1;
        builder.triangles(vertex, below, vertex + 1, below, below + 1, vertex + 1);
      }
    }
  }
}

function buildCrown(top: Vector3, leaflets: number, random: () => number): BufferGeometry {
  const builder = new MeshBuilder();
  for (let index = 0; index < FRONDS; index++) {
    const frond = createFrond(index, top, random);
    addStem(builder, frond);
    addLeaflets(builder, frond, leaflets, random);
  }
  for (let index = 0; index < COCONUTS; index++) {
    const angle = index * 0.9 + random();
    const offset = new Vector3(Math.cos(angle) * 0.24, -0.12 - random() * 0.16, Math.sin(angle) * 0.24);
    addCoconut(builder, top.clone().add(offset));
  }
  return builder.build();
}

export function buildPalm(seed: number, leaflets: number): PalmGeometry {
  const random = createSequence(seed);
  const height = 8.5 + random() * 4.5;
  const lean = 1.2 + random() * 2.4;
  const curve = new CatmullRomCurve3([
    new Vector3(0, -0.6, 0),
    new Vector3(lean * 0.16, height * 0.22, 0),
    new Vector3(lean * 0.5, height * 0.58, lean * 0.08),
    new Vector3(lean, height, lean * 0.12),
  ]);
  return {
    trunk: buildTrunk(curve, height, leaflets > DETAILED_LEAFLETS),
    crown: buildCrown(curve.getPoint(1), leaflets, random),
  };
}
