import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  DoubleSide,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  TubeGeometry,
  Vector3,
} from 'three';
import { rocker } from '../physics/BoardPhysics';

const HALF_LENGTH = 0.93;
const MAX_HALF_WIDTH = 0.252;
const WIDE_POINT = 0.46;

const HULL_SECTIONS = 84;
const HULL_SEGMENTS = 40;
const PAD_COLUMNS = 26;
const PAD_ROWS = 40;
const FIN_SECTIONS = 14;
const FIN_SEGMENTS = 14;

const PAINT_WIDTH = 512;
const PAINT_HEIGHT = 2048;
const PAD_TEXTURE_SIZE = 64;
const WAX_BEADS = 26000;
const DEEP_TEAL = '#123d4a';
const RUST = '#b5532f';

interface FinPlacement {
  x: number;
  z: number;
  scale: number;
  cant: number;
}

const FINS: readonly FinPlacement[] = [
  { x: 0, z: -0.8, scale: 0.9, cant: 0 },
  { x: 0.135, z: -0.6, scale: 1, cant: 0.12 },
  { x: -0.135, z: -0.6, scale: 1, cant: -0.12 },
];

function halfWidth(z: number): number {
  const tailToNose = (z + HALF_LENGTH) / (2 * HALF_LENGTH);
  const towardNose = Math.max(0, (tailToNose - WIDE_POINT) / 0.54);
  const towardTail = Math.max(0, (WIDE_POINT - tailToNose) / WIDE_POINT);
  const nose = Math.pow(Math.max(0, 1 - Math.pow(towardNose, 2.25)), 0.62);
  const tail = Math.pow(Math.max(0, 1 - Math.pow(towardTail, 2.5) * 0.66), 0.8);
  return MAX_HALF_WIDTH * nose * tail;
}

function thickness(z: number): number {
  return 0.064 * Math.pow(Math.max(0.03, 1 - Math.pow(Math.abs(z) / HALF_LENGTH, 2.6)), 0.55);
}

export class Surfboard {
  readonly group = new Group();
  readonly leashMesh: Mesh<TubeGeometry, MeshStandardMaterial>;

  constructor() {
    this.group.add(createHull(), createTractionPad());
    this.addFins();
    this.leashMesh = createLeash();
  }

  updateLeash(ankle: Vector3, time: number): void {
    const plug = new Vector3(0, 0.04, -0.86).applyMatrix4(this.group.matrixWorld);
    const slack = Math.max(0, 1.9 - plug.distanceTo(ankle)) * 0.28;
    const sway = Math.sin(time * 2.1) * 0.05 * slack * 4;
    const nearPlug = plug.clone().lerp(ankle, 0.33).add(new Vector3(sway, -slack * 0.55, -slack));
    const nearAnkle = plug.clone().lerp(ankle, 0.7).add(new Vector3(0.05 * slack, -slack * 0.35, -slack * 0.8));
    this.leashMesh.geometry.dispose();
    this.leashMesh.geometry = createLeashGeometry([plug, nearPlug, nearAnkle, ankle.clone()]);
  }

  dispose(): void {
    this.group.traverse((object) => {
      if (object instanceof Mesh) {
        object.geometry.dispose();
      }
    });
    this.leashMesh.geometry.dispose();
  }

  private addFins(): void {
    const material = new MeshPhysicalMaterial({ color: 0x10171c, roughness: 0.3, clearcoat: 0.8 });
    for (const { x, z, scale, cant } of FINS) {
      const fin = new Mesh(createFinGeometry(), material);
      fin.position.set(x, rocker(z) + 0.012, z);
      fin.scale.setScalar(scale);
      fin.rotation.z = cant;
      fin.rotation.y = -Math.sign(x) * 0.05;
      fin.castShadow = true;
      this.group.add(fin);
    }
  }
}

function createGeometry(positions: number[], indices: number[], uvs?: number[]): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  if (uvs) {
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  }
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function pushLoftQuad(indices: number[], section: number, segment: number, segments: number): void {
  const first = section * (segments + 1) + segment;
  const next = first + segments + 1;
  indices.push(first, first + 1, next, first + 1, next + 1, next);
}

function createHull(): Mesh {
  const material = new MeshPhysicalMaterial({
    map: createPaintTexture(),
    roughness: 0.34,
    clearcoat: 1,
    clearcoatRoughness: 0.12,
    side: DoubleSide,
  });
  const hull = new Mesh(createHullGeometry(), material);
  hull.castShadow = true;
  hull.receiveShadow = true;
  return hull;
}

function createHullGeometry(): BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let section = 0; section <= HULL_SECTIONS; section++) {
    const progress = section / HULL_SECTIONS;
    const z = -HALF_LENGTH + 2 * HALF_LENGTH * (0.5 - 0.5 * Math.cos(Math.PI * progress));
    pushHullSection(positions, uvs, z);
    for (let segment = 0; section < HULL_SECTIONS && segment < HULL_SEGMENTS; segment++) {
      pushLoftQuad(indices, section, segment, HULL_SEGMENTS);
    }
  }
  return createGeometry(positions, indices, uvs);
}

function pushHullSection(positions: number[], uvs: number[], z: number): void {
  const width = Math.max(halfWidth(z), 0.001);
  const sectionThickness = thickness(z);
  const bottom = rocker(z);
  for (let segment = 0; segment <= HULL_SEGMENTS; segment++) {
    const angle = (segment / HULL_SEGMENTS) * Math.PI * 2;
    const across = Math.cos(angle);
    const vertical = Math.sin(angle);
    const isDeck = vertical > 0;
    const x = width * Math.sign(across) * Math.pow(Math.abs(across), 0.55);
    const dome = isDeck ? Math.pow(vertical, 0.75) : -Math.pow(-vertical, 0.55);
    const concave = vertical < 0 ? 0.004 * (1 - (x / width) ** 2) : 0;
    const y = bottom + sectionThickness * (0.42 + 0.58 * dome * (isDeck ? 1 : 0.72)) + concave;
    positions.push(x, y, z);
    uvs.push(0.5 + (x / (2 * MAX_HALF_WIDTH)) * 0.5, (z + HALF_LENGTH) / (2 * HALF_LENGTH));
  }
}

function createPaintTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = PAINT_WIDTH;
  canvas.height = PAINT_HEIGHT;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#efece2';
  context.fillRect(0, 0, PAINT_WIDTH, PAINT_HEIGHT);
  drawBand(context, -100, 420, DEEP_TEAL, 160);
  drawBand(context, 446, 470, RUST, 160);
  drawBand(context, 492, 502, DEEP_TEAL, 160);
  drawBand(context, 1880, 2150, DEEP_TEAL, -90);
  drawStringer(context);
  drawLogo(context);
  drawWax(context);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function drawBand(
  context: CanvasRenderingContext2D,
  top: number,
  bottom: number,
  color: string,
  curvature: number,
): void {
  context.fillStyle = color;
  context.beginPath();
  context.moveTo(0, top);
  context.quadraticCurveTo(256, top + curvature, 512, top);
  context.lineTo(512, bottom);
  context.quadraticCurveTo(256, bottom + curvature, 0, bottom);
  context.fill();
}

function drawStringer(context: CanvasRenderingContext2D): void {
  context.fillStyle = 'rgba(92,62,36,.9)';
  context.fillRect(254, 0, 4, PAINT_HEIGHT);
}

function drawLogo(context: CanvasRenderingContext2D): void {
  context.save();
  context.translate(256, 760);
  context.rotate(-Math.PI / 2);
  context.fillStyle = DEEP_TEAL;
  context.font = '600 58px Georgia, serif';
  context.textAlign = 'center';
  context.fillText('OCEAN RIDER', 0, 84);
  context.restore();
}

function drawWax(context: CanvasRenderingContext2D): void {
  for (let i = 0; i < WAX_BEADS; i++) {
    const x = 130 + Math.random() * 252;
    const y = 720 + Math.random() * 760;
    context.fillStyle = `rgba(255,253,244,${0.05 + Math.random() * 0.22})`;
    context.beginPath();
    context.arc(x, y, 0.8 + Math.random() * 1.8, 0, 6.3);
    context.fill();
  }
}

function createTractionPad(): Mesh {
  const material = new MeshStandardMaterial({ map: createPadTexture(), roughness: 0.85, side: DoubleSide });
  const pad = new Mesh(createPadGeometry(), material);
  pad.receiveShadow = true;
  return pad;
}

function createPadGeometry(): BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= PAD_ROWS; row++) {
    const along = row / PAD_ROWS;
    const z = -0.84 + along * 0.36;
    const kick = 0.022 * Math.max(0, 1 - along * 5);
    for (let column = 0; column <= PAD_COLUMNS; column++) {
      const across = (column / PAD_COLUMNS) * 2 - 1;
      const dome = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(across * 0.74), 3.6)), 0.375);
      const deckY = rocker(z) + thickness(z) * (0.42 + 0.58 * dome);
      positions.push(across * halfWidth(z) * 0.74, deckY + 0.004 + kick, z);
      uvs.push((column / PAD_COLUMNS) * 6, along * 9);
      if (column < PAD_COLUMNS && row < PAD_ROWS) {
        const first = row * (PAD_COLUMNS + 1) + column;
        const next = first + PAD_COLUMNS + 1;
        indices.push(first, next, first + 1, first + 1, next, next + 1);
      }
    }
  }
  return createGeometry(positions, indices, uvs);
}

function createPadTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = PAD_TEXTURE_SIZE;
  canvas.height = PAD_TEXTURE_SIZE;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#16191b';
  context.fillRect(0, 0, PAD_TEXTURE_SIZE, PAD_TEXTURE_SIZE);
  context.fillStyle = '#262b2e';
  context.beginPath();
  context.moveTo(32, 5);
  context.lineTo(59, 32);
  context.lineTo(32, 59);
  context.lineTo(5, 32);
  context.fill();
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function createFinGeometry(): BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let section = 0; section <= FIN_SECTIONS; section++) {
    const span = section / FIN_SECTIONS;
    const y = -0.115 * span;
    const chord = 0.112 * Math.pow(1 - span, 0.55) + 0.006;
    const sweep = -0.085 * Math.pow(span, 1.5) + 0.05;
    for (let segment = 0; segment <= FIN_SEGMENTS; segment++) {
      const angle = (segment / FIN_SEGMENTS) * Math.PI * 2;
      const alongChord = 0.5 + 0.5 * Math.cos(angle);
      positions.push(Math.sin(angle) * 0.0045 * (1 - span * 0.6), y, sweep - chord * (1 - alongChord));
      if (section < FIN_SECTIONS && segment < FIN_SEGMENTS) {
        pushLoftQuad(indices, section, segment, FIN_SEGMENTS);
      }
    }
  }
  return createGeometry(positions, indices);
}

function createLeash(): Mesh<TubeGeometry, MeshStandardMaterial> {
  const geometry = createLeashGeometry([new Vector3(), new Vector3(0, 0, 0.1), new Vector3(0, 0, 0.2)]);
  const leash = new Mesh(geometry, new MeshStandardMaterial({ color: 0x15181a, roughness: 0.45 }));
  leash.frustumCulled = false;
  return leash;
}

function createLeashGeometry(points: Vector3[]): TubeGeometry {
  return new TubeGeometry(new CatmullRomCurve3(points), 24, 0.0035, 6);
}
