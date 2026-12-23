export const NS = 192;
export const NK = 96;
export const BACK = 9;
export const FRONT = 7;
export const K_MIN = -8;
export const K_MAX = 50;
export const SEG = { crest: 56, tip: 86, roof: 112, bottom: 156 } as const;

type Point = [z: number, y: number];

interface BreakShape {
  k: number;
  steepness: number;
  lipFlightTime: number;
  hollowness: number;
  collapse: number;
  crestY: number;
  boreY: number;
  lipThickness: number;
}

interface SurfacePoint {
  z: number;
  y: number;
  foam: number;
  translucency: number;
  boreZ: number;
  boreY: number;
  boreFoam: number;
}

const TROUGH: Point = [1.2, -0.1];
const LIP_THROW_SPEED = 1.02;

const clamp = (x: number, min = 0, max = 1) => (x < min ? min : x > max ? max : x);

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const smooth = (from: number, to: number, x: number) => {
  const t = clamp((x - from) / (to - from));
  return t * t * (3 - 2 * t);
};

const swellFront = (z: number) => Math.pow(0.5 + 0.5 * Math.cos(Math.PI * clamp(z / FRONT)), 1.7);

const swellBack = (z: number) => Math.pow(0.5 + 0.5 * Math.cos(Math.PI * clamp(-z / BACK)), 1.5);

export function kToRow(k: number): number {
  let u: number;
  if (k < 0) u = 0.3 * (1 + Math.max(k, K_MIN) / 8);
  else if (k < 10) u = 0.3 + 0.05 * k;
  else u = 0.8 + 0.2 * Math.min((k - 10) / 40, 1);
  return u * (NK - 1);
}

function rowToK(row: number): number {
  const u = row / (NK - 1);
  if (u < 0.3) return (u / 0.3 - 1) * 8;
  if (u < 0.8) return (u - 0.3) / 0.05;
  return 10 + ((u - 0.8) / 0.2) * 40;
}

function bezier(a: Point, b: Point, c: Point, d: Point, t: number): Point {
  const u = 1 - t;
  const w0 = u * u * u;
  const w1 = 3 * u * u * t;
  const w2 = 3 * u * t * t;
  const w3 = t * t * t;
  return [w0 * a[0] + w1 * b[0] + w2 * c[0] + w3 * d[0], w0 * a[1] + w1 * b[1] + w2 * c[1] + w3 * d[1]];
}

function breakShape(k: number): BreakShape {
  const lipFlightTime = 1.52 * smooth(-0.5, 3.0, k) ** 0.8;
  return {
    k,
    steepness: smooth(-7, -0.4, k),
    lipFlightTime,
    hollowness: smooth(-0.6, 2.0, k),
    collapse: smooth(6.2, 9.6, k),
    crestY: 1 + 0.07 * smooth(-3, 0.5, k) - 0.07 * smooth(1.5, 4, k),
    boreY: lerp(0.78, 0.36, smooth(9, 42, k)),
    lipThickness: 0.17 * Math.min(1, lipFlightTime),
  };
}

function backPoint(column: number, shape: BreakShape): SurfacePoint {
  const q = column / SEG.crest;
  const z = -BACK * Math.pow(1 - q, 1.8);
  const cusp = Math.exp(z * 0.42) * swellBack(z) ** 0.35;
  return {
    z,
    y: shape.crestY * lerp(swellBack(z), cusp, 0.75 * shape.steepness),
    foam: 0.45 * smooth(-0.35, 0, z) * smooth(0.2, 1.2, shape.lipFlightTime),
    translucency: 0,
    boreZ: z,
    boreY: shape.boreY * Math.exp(z * 0.35) * swellBack(z) ** 0.4,
    boreFoam: smooth(-5.5, -0.6, z),
  };
}

function lipOutsidePoint(column: number, shape: BreakShape): SurfacePoint {
  const lip = shape.lipFlightTime;
  const q = (column - SEG.crest) / (SEG.tip - SEG.crest);
  const flightTime = q * lip;
  const angle = q * Math.PI * 0.5;
  return {
    z: flightTime * LIP_THROW_SPEED,
    y: shape.crestY + 0.06 * flightTime - 0.5 * flightTime * flightTime,
    foam: smooth(0.25, 1.1, lip) * (0.18 + 0.75 * q * q),
    translucency: smooth(0.05, 0.6, lip) * (0.45 + 0.55 * q),
    boreZ: 0.75 * Math.sin(angle),
    boreY: shape.boreY * Math.pow(Math.cos(angle), 0.8),
    boreFoam: 1,
  };
}

function lipUndersidePoint(column: number, shape: BreakShape): SurfacePoint {
  const lip = shape.lipFlightTime;
  const q = 1 - (column - SEG.tip) / (SEG.roof - SEG.tip);
  const flightTime = q * lip;
  const speed = Math.hypot(LIP_THROW_SPEED, flightTime);
  const thickness = shape.lipThickness * (1 - 0.78 * q);
  const outsideY = shape.crestY + 0.06 * flightTime - 0.5 * flightTime * flightTime;
  return {
    z: flightTime * LIP_THROW_SPEED - (flightTime / speed) * thickness,
    y: outsideY - (LIP_THROW_SPEED / speed) * thickness,
    foam: smooth(0.5, 1.2, lip) * 0.6 * q * q * q,
    translucency: smooth(0.05, 0.6, lip) * (0.5 + 0.5 * q),
    boreZ: lerp(0.85, 0.75, q),
    boreY: -0.02 * (1 - q),
    boreFoam: 1,
  };
}

function hollowFaceCurve(q: number, shape: BreakShape): Point {
  const cut = shape.hollowness;
  const roof: Point = [0, shape.crestY - shape.lipThickness];
  const middle: Point = [lerp(0.34, -0.34, cut), 0.52];
  const tangent: Point = [lerp(0.16, 0, cut), -lerp(0.2, 0.24, cut)];
  if (q < 0.45) {
    const roofHandle: Point = [roof[0] + lerp(0.12, -0.24, cut), roof[1] - lerp(0.12, 0.0, cut)];
    const middleHandle: Point = [middle[0] - tangent[0] * 0.9, middle[1] - tangent[1] * 0.9];
    return bezier(roof, roofHandle, middleHandle, middle, q / 0.45);
  }
  const middleHandle: Point = [middle[0] + tangent[0] * 1.3, middle[1] + tangent[1] * 1.3];
  const troughHandle: Point = [TROUGH[0] - 0.55, TROUGH[1]];
  return bezier(middle, middleHandle, troughHandle, TROUGH, (q - 0.45) / 0.55);
}

function facePoint(column: number, shape: BreakShape): SurfacePoint {
  const q = (column - SEG.roof) / (SEG.bottom - SEG.roof);
  const hollow = hollowFaceCurve(q, shape);
  const swellZ = 3 * q;
  return {
    z: lerp(swellZ, hollow[0], shape.steepness),
    y: lerp(shape.crestY * swellFront(swellZ), hollow[1], shape.steepness),
    foam: 0.35 * smooth(4.6, 6.6, shape.k),
    translucency: 0.35 * smooth(0.45, 0, q) * shape.steepness,
    boreZ: lerp(0.85, 1.35, q),
    boreY: -0.03 * q,
    boreFoam: 1 - 0.35 * q,
  };
}

function flatWaterPoint(column: number, shape: BreakShape): SurfacePoint {
  const q = (column - SEG.bottom) / (NS - 1 - SEG.bottom);
  const swellZ = lerp(3, FRONT, q);
  const troughZ = TROUGH[0] + (FRONT - TROUGH[0]) * Math.pow(q, 1.35);
  const boreZ = 1.35 + (FRONT - 1.35) * Math.pow(q, 1.35);
  return {
    z: lerp(swellZ, troughZ, shape.steepness),
    y: lerp(shape.crestY * swellFront(swellZ), TROUGH[1] * Math.pow(1 - q, 2.2), shape.steepness),
    foam: 0,
    translucency: 0,
    boreZ,
    boreY: -0.03 * (1 - q),
    boreFoam: 0.65 * smooth(2.6, 1.3, boreZ),
  };
}

function addLipSplash(point: SurfacePoint, shape: BreakShape): void {
  const splash = smooth(2.1, 3.0, shape.k) * Math.exp(-(((point.z - 1.55) / 0.42) ** 2));
  point.foam = Math.max(point.foam, splash);
  point.y += 0.1 * splash * (1 - shape.collapse);
}

function surfacePoint(column: number, shape: BreakShape): SurfacePoint {
  if (column <= SEG.crest) return backPoint(column, shape);
  if (column <= SEG.tip) return lipOutsidePoint(column, shape);
  if (column <= SEG.roof) return lipUndersidePoint(column, shape);
  const point = column <= SEG.bottom ? facePoint(column, shape) : flatWaterPoint(column, shape);
  addLipSplash(point, shape);
  return point;
}

function collapseIntoBore(point: SurfacePoint, shape: BreakShape): void {
  const { k, collapse } = shape;
  const boreFoam = collapse * point.boreFoam * lerp(1, 0.55, smooth(10, 45, k));
  point.z = lerp(point.z, point.boreZ, collapse);
  point.y = lerp(point.y, point.boreY, collapse);
  point.foam = Math.max(point.foam * (1 - collapse), boreFoam);
  point.translucency *= 1 - collapse;
}

function pinToFlatWater(point: SurfacePoint, z: number): void {
  point.z = z;
  point.y = 0;
  point.foam = 0;
}

function writeProfilePoint(column: number, shape: BreakShape, table: Float32Array, offset: number): void {
  const point = surfacePoint(column, shape);
  collapseIntoBore(point, shape);
  if (column === 0) pinToFlatWater(point, -BACK);
  if (column === NS - 1) pinToFlatWater(point, FRONT);
  table[offset] = point.z;
  table[offset + 1] = point.y;
  table[offset + 2] = point.foam;
  table[offset + 3] = point.translucency;
}

function buildProfileTable(): Float32Array {
  const table = new Float32Array(NS * NK * 4);
  for (let row = 0; row < NK; row++) {
    const shape = breakShape(rowToK(row));
    for (let column = 0; column < NS; column++) {
      writeProfilePoint(column, shape, table, (row * NS + column) * 4);
    }
  }
  return table;
}

export const PROFILE = buildProfileTable();
