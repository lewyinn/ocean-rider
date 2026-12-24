import {
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  CustomBlending,
  DataTexture,
  DataUtils,
  DoubleSide,
  FloatType,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  NearestFilter,
  OneMinusSrcAlphaFactor,
  RGBAFormat,
  RedFormat,
  ShaderMaterial,
  SrcAlphaFactor,
  UniformsLib,
  UniformsUtils,
  Vector2,
  Vector3,
  Vector4,
  type IUniform,
  type Texture,
} from 'three';
import { GERSTNER, NW, type Wave, type WaveField } from '../waves/WaveField';
import { BACK, FRONT, NK, NS, PROFILE } from '../waves/WaveProfile';
import { floorHeight } from '../world/terrainShape';
import { OCEAN_FRAG, OCEAN_VERT } from './oceanShaders';
import { makeDetailTexture, makeFoamTexture } from './oceanTextures';

const Z_FAR = -7000;
const Z_NEAR = 34;
const X_FAR = 7000;
const FLOOR = { x0: -3400, z0: -900, w: 6800, h: 980, nx: 1024, nz: 384 };
const REFERENCE_COLUMNS = 460;
const REFERENCE_ROWS = 760;
const FINEST_COLUMN_SPACING = 0.32;
const FINEST_ROW_SPACING = 0.35;
const ROW_SPACING_GROWTH = 0.03;
const OPEN_WATER = -1;
const GRAVITY = 9.81;

interface IndexedWave {
  wave: Wave;
  index: number;
}

type Interval = [start: number, end: number];

export class OceanRenderer {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly uniforms: Record<string, IUniform>;
  private columns = new Float32Array(0);
  private rows = new Float32Array(0);
  private columnTexture!: DataTexture;
  private rowTexture!: DataTexture;
  private columnCount = 0;
  private rowCount = 0;
  private rowCursor = 0;
  private solvedSinhRatio = 0;
  private solvedSinhRange = 0;

  constructor(private readonly waves: WaveField, skyUniforms: Record<string, IUniform>, sand: Texture) {
    this.uniforms = {
      ...UniformsUtils.clone(UniformsLib.lights),
      ...skyUniforms,
      ...createWaveUniforms(),
      ...createSurfaceUniforms(sand),
    };
    this.mesh = new Mesh(new BufferGeometry(), createOceanMaterial(this.uniforms));
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 1;
    this.setResolution(REFERENCE_COLUMNS, REFERENCE_ROWS);
  }

  setAnisotropy(anisotropy: number): void {
    for (const name of ['uDetail', 'uFoamTex', 'uSand']) {
      const texture = this.uniforms[name].value as Texture;
      if (texture.anisotropy !== anisotropy) {
        texture.anisotropy = anisotropy;
        texture.needsUpdate = true;
      }
    }
  }

  setResolution(columnCount: number, rowCount: number): void {
    if (columnCount === this.columnCount && rowCount === this.rowCount) {
      return;
    }
    this.columnCount = columnCount;
    this.rowCount = rowCount;
    this.mesh.geometry.dispose();
    this.mesh.geometry = createGridGeometry(columnCount, rowCount);
    this.columnTexture?.dispose();
    this.rowTexture?.dispose();
    this.columns = new Float32Array(columnCount * 4);
    this.rows = new Float32Array(rowCount * 4);
    this.columnTexture = createLookupTexture(this.columns, columnCount, 1);
    this.rowTexture = createLookupTexture(this.rows, rowCount, 1);
    this.uniforms.uCols.value = this.columnTexture;
    this.uniforms.uRows.value = this.rowTexture;
  }

  update(camera: Vector3, focusX: number): void {
    this.updateWaveUniforms();
    this.layoutColumns(focusX);
    this.layoutRows(camera.z);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.columnTexture.dispose();
    this.rowTexture.dispose();
    for (const name of ['uProfile', 'uDetail', 'uFoamTex', 'uFloor']) {
      (this.uniforms[name].value as Texture).dispose();
    }
  }

  private updateWaveUniforms(): void {
    const { uTime, uChop, uFocus, uWaveA, uWaveB } = this.uniforms;
    const field = this.waves;
    uTime.value = field.time;
    uChop.value = field.sea.chop;
    (uFocus.value as Vector2).set(field.focusX, field.focusZ);
    for (let i = 0; i < NW; i++) {
      const wave = field.waves[i];
      const shape = (uWaveA.value as Vector4[])[i];
      const motion = (uWaveB.value as Vector4[])[i];
      if (wave) {
        shape.set(wave.z, wave.H, wave.xPeak, wave.peel);
        motion.set(wave.c, wave.amp, wave.vp, wave.seed);
      } else {
        shape.set(1e5, 1, 0, -1e4);
        motion.set(6, 0, 5, 0);
      }
    }
  }

  private layoutColumns(centerX: number): void {
    const count = this.columnCount;
    const half = (count - 1) / 2;
    const finestSpacing = FINEST_COLUMN_SPACING * (REFERENCE_COLUMNS / count);
    const range = this.solveSinhRange(X_FAR / (finestSpacing * half));
    const scale = X_FAR / Math.sinh(range);
    for (let i = 0; i < count; i++) {
      this.columns[i * 4] = centerX + scale * Math.sinh(range * (i / half - 1));
    }
    this.columnTexture.needsUpdate = true;
  }

  private solveSinhRange(ratio: number): number {
    if (this.solvedSinhRatio === ratio) {
      return this.solvedSinhRange;
    }
    let low = 0.01;
    let high = 14;
    for (let i = 0; i < 50; i++) {
      const middle = (low + high) / 2;
      if (Math.sinh(middle) / middle < ratio) {
        low = middle;
      } else {
        high = middle;
      }
    }
    this.solvedSinhRatio = ratio;
    this.solvedSinhRange = low;
    return low;
  }

  private layoutRows(cameraZ: number): void {
    const orderedWaves = this.wavesFromHorizonToShore();
    const waveRowCounts = this.allocateWaveRows(orderedWaves, cameraZ);
    const openRowCount = waveRowCounts.reduce((remaining, count) => remaining - count, this.rowCount);
    const gaps = openWaterGaps(orderedWaves);
    const gapRowCounts = this.allocateGapRows(gaps, openRowCount, cameraZ);
    this.rowCursor = 0;
    for (let i = 0; i < gaps.length; i++) {
      this.pushOpenWaterRows(gaps[i], gapRowCounts[i], cameraZ);
      if (i < orderedWaves.length) {
        this.pushWaveRows(orderedWaves[i].index, waveRowCounts[i]);
      }
    }
    while (this.rowCursor < this.rowCount) {
      this.pushRow(OPEN_WATER, Z_NEAR);
    }
    this.rowTexture.needsUpdate = true;
  }

  private wavesFromHorizonToShore(): IndexedWave[] {
    return this.waves.waves.map((wave, index) => ({ wave, index })).sort((a, b) => a.wave.z - b.wave.z);
  }

  private allocateWaveRows(orderedWaves: IndexedWave[], cameraZ: number): number[] {
    let focusIndex = -1;
    let focusDistance = Infinity;
    for (const { wave, index } of orderedWaves) {
      const distance = Math.abs(wave.z + wave.H - this.waves.focusZ);
      if (distance < focusDistance) {
        focusDistance = distance;
        focusIndex = index;
      }
    }
    return orderedWaves.map(({ wave, index }) => {
      const isFocused = index === focusIndex && focusDistance < 60;
      const share = isFocused ? 0.3 : waveRowShare(Math.abs(wave.z - cameraZ));
      return Math.round(this.rowCount * share);
    });
  }

  private allocateGapRows(gaps: Interval[], openRowCount: number, cameraZ: number): number[] {
    const finestSpacing = this.finestRowSpacing();
    const weights = gaps.map(([start, end]) => {
      if (end <= start) {
        return 0;
      }
      return rowDensityAt(end, cameraZ, finestSpacing) - rowDensityAt(start, cameraZ, finestSpacing);
    });
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0) || 1;
    let remaining = openRowCount;
    return gaps.map(([start, end], i) => {
      if (end <= start) {
        return 0;
      }
      const isLast = i === gaps.length - 1;
      const reservedForLaterGaps = 2 * (gaps.length - i);
      const proportional = Math.round((openRowCount * weights[i]) / totalWeight);
      const count = isLast ? remaining : Math.max(2, Math.min(remaining - reservedForLaterGaps, proportional));
      remaining -= count;
      return count;
    });
  }

  private pushOpenWaterRows([start, end]: Interval, count: number, cameraZ: number): void {
    const finestSpacing = this.finestRowSpacing();
    const startDensity = rowDensityAt(start, cameraZ, finestSpacing);
    const endDensity = rowDensityAt(end, cameraZ, finestSpacing);
    for (let k = 0; k < count; k++) {
      if (k === 0) {
        this.pushRow(OPEN_WATER, start);
      } else if (k === count - 1) {
        this.pushRow(OPEN_WATER, end);
      } else {
        const density = startDensity + ((endDensity - startDensity) * k) / (count - 1);
        this.pushRow(OPEN_WATER, rowPositionAt(density, cameraZ, finestSpacing));
      }
    }
  }

  private pushWaveRows(waveIndex: number, count: number): void {
    for (let k = 0; k < count; k++) {
      this.pushRow(waveIndex, (k / (count - 1)) * (NS - 1));
    }
  }

  private pushRow(owner: number, position: number): void {
    if (this.rowCursor >= this.rowCount) {
      return;
    }
    this.rows[this.rowCursor * 4] = owner;
    this.rows[this.rowCursor * 4 + 1] = position;
    this.rowCursor++;
  }

  private finestRowSpacing(): number {
    return FINEST_ROW_SPACING * (REFERENCE_ROWS / this.rowCount);
  }
}

function waveRowShare(cameraDistance: number): number {
  if (cameraDistance < 90) {
    return 0.12;
  }
  return cameraDistance < 260 ? 0.07 : 0.035;
}

function openWaterGaps(orderedWaves: IndexedWave[]): Interval[] {
  const gaps: Interval[] = [];
  let start = Z_FAR;
  for (const { wave } of orderedWaves) {
    gaps.push([start, wave.z - BACK * wave.H]);
    start = wave.z + FRONT * wave.H;
  }
  gaps.push([start, Z_NEAR]);
  return gaps;
}

function rowDensityAt(z: number, cameraZ: number, finestSpacing: number): number {
  const offset = z - cameraZ;
  const growth = Math.log(1 + (ROW_SPACING_GROWTH * Math.abs(offset)) / finestSpacing);
  return (Math.sign(offset) * growth) / ROW_SPACING_GROWTH;
}

function rowPositionAt(density: number, cameraZ: number, finestSpacing: number): number {
  const growth = Math.exp(Math.abs(density) * ROW_SPACING_GROWTH) - 1;
  return cameraZ + (Math.sign(density) * finestSpacing * growth) / ROW_SPACING_GROWTH;
}

function createWaveUniforms(): Record<string, IUniform> {
  return {
    uTime: { value: 0 },
    uChop: { value: 1 },
    uFocus: { value: new Vector2() },
    uWaveA: { value: Array.from({ length: NW }, () => new Vector4(1e5, 1, 0, -1e4)) },
    uWaveB: { value: Array.from({ length: NW }, () => new Vector4(6, 0, 5, 0)) },
    uGerstA: { value: GERSTNER.map(([angle, wavelength]) => gerstnerDirection(angle, wavelength)) },
    uGerstB: { value: GERSTNER.map(([, , amplitude, phase, steepness]) => new Vector3(amplitude, phase, steepness)) },
    uProfile: { value: createLookupTexture(PROFILE, NS, NK) },
    uRows: { value: null },
    uCols: { value: null },
  };
}

function createSurfaceUniforms(sand: Texture): Record<string, IUniform> {
  return {
    uDetail: { value: makeDetailTexture() },
    uFoamTex: { value: makeFoamTexture() },
    uFloor: { value: bakeFloorTexture() },
    uFloorRect: { value: new Vector4(FLOOR.x0, FLOOR.z0, 1 / FLOOR.w, 1 / FLOOR.h) },
    uSand: { value: sand },
    uSunDir: { value: new Vector3(0, 1, 0) },
    uSunColor: { value: new Vector3(3, 3, 3) },
    uSkyLight: { value: new Vector3(0.5, 0.6, 0.7) },
    uScatter: { value: new Vector3(0.012, 0.09, 0.12) },
    uAbsorb: { value: new Vector3(0.45, 0.075, 0.06) },
    uRipple: { value: 1 },
    uWhitecaps: { value: 0.3 },
    uFogDensity: { value: 0.0003 },
    uWaveGlow: { value: 1 },
    uWind: { value: new Vector2(0.3, 1) },
    uCamUnder: { value: 0 },
    uBoardInv: { value: new Matrix4().makeTranslation(0, 1e4, 0) },
  };
}

function gerstnerDirection(angle: number, wavelength: number): Vector4 {
  const waveNumber = (2 * Math.PI) / wavelength;
  return new Vector4(Math.sin(angle), Math.cos(angle), waveNumber, Math.sqrt(GRAVITY * waveNumber));
}

function createOceanMaterial(uniforms: Record<string, IUniform>): ShaderMaterial {
  return new ShaderMaterial({
    uniforms,
    vertexShader: OCEAN_VERT,
    fragmentShader: OCEAN_FRAG,
    side: DoubleSide,
    lights: true,
    transparent: false,
    blending: CustomBlending,
    blendSrc: SrcAlphaFactor,
    blendDst: OneMinusSrcAlphaFactor,
  });
}

function createLookupTexture(data: Float32Array, width: number, height: number): DataTexture {
  const texture = new DataTexture(data as Float32Array<ArrayBuffer>, width, height, RGBAFormat, FloatType);
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

function bakeFloorTexture(): DataTexture {
  const heights = new Uint16Array(FLOOR.nx * FLOOR.nz);
  for (let row = 0; row < FLOOR.nz; row++) {
    const z = FLOOR.z0 + ((row + 0.5) / FLOOR.nz) * FLOOR.h;
    for (let column = 0; column < FLOOR.nx; column++) {
      const x = FLOOR.x0 + ((column + 0.5) / FLOOR.nx) * FLOOR.w;
      heights[row * FLOOR.nx + column] = DataUtils.toHalfFloat(floorHeight(x, z));
    }
  }
  const texture = new DataTexture(heights, FLOOR.nx, FLOOR.nz, RedFormat, HalfFloatType);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

function createGridGeometry(columnCount: number, rowCount: number): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(createGridPositions(columnCount, rowCount), 3));
  geometry.setIndex(new BufferAttribute(createGridIndices(columnCount, rowCount), 1));
  return geometry;
}

function createGridPositions(columnCount: number, rowCount: number): Float32Array {
  const positions = new Float32Array(columnCount * rowCount * 3);
  let cursor = 0;
  for (let row = 0; row < rowCount; row++) {
    for (let column = 0; column < columnCount; column++) {
      positions[cursor] = column;
      positions[cursor + 1] = row;
      cursor += 3;
    }
  }
  return positions;
}

function createGridIndices(columnCount: number, rowCount: number): Uint32Array {
  const indices = new Uint32Array((columnCount - 1) * (rowCount - 1) * 6);
  let cursor = 0;
  for (let row = 0; row < rowCount - 1; row++) {
    for (let column = 0; column < columnCount - 1; column++) {
      const current = row * columnCount + column;
      const next = current + columnCount;
      indices[cursor] = current;
      indices[cursor + 1] = next;
      indices[cursor + 2] = current + 1;
      indices[cursor + 3] = current + 1;
      indices[cursor + 4] = next;
      indices[cursor + 5] = next + 1;
      cursor += 6;
    }
  }
  return indices;
}
