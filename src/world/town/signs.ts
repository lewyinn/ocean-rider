import {
  BufferGeometry,
  CanvasTexture,
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Triple } from '../PropBuilder';
import type { StructureKind } from '../structurePlans';
import { STRUCTURES, type Structure } from '../townLayout';

interface SignPlace {
  at: Triple;
  width: number;
}

const BOARD = { width: 512, height: 112 };
const COLUMNS = 2;
const SIGN_PLACES: Partial<Record<StructureKind, SignPlace>> = {
  restaurant: { at: [0, 3.3, 5.05], width: 4 },
  beachClub: { at: [0, 3.35, 5.4], width: 4.2 },
  cafe: { at: [0, 3.7, 4.02], width: 3 },
  surfShop: { at: [0, 4.05, 4.12], width: 4.3 },
  gelateria: { at: [0, 3.1, 2.82], width: 2.6 },
  cart: { at: [0, 0.68, 0.47], width: 1.5 },
};
const COLORS = [
  { board: '#f4e6c8', ink: '#a5402c' },
  { board: '#1f5a63', ink: '#fbeccb' },
  { board: '#5a3522', ink: '#f6cf7c' },
  { board: '#fdf6e8', ink: '#1d6f7c' },
];

function paintBoards(names: readonly string[], rows: number): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = BOARD.width * COLUMNS;
  canvas.height = BOARD.height * rows;
  const pen = canvas.getContext('2d')!;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  names.forEach((name, index) => {
    const { board, ink } = COLORS[index % COLORS.length];
    const x = (index % COLUMNS) * BOARD.width;
    const y = Math.floor(index / COLUMNS) * BOARD.height;
    pen.fillStyle = board;
    pen.fillRect(x, y, BOARD.width, BOARD.height);
    pen.strokeStyle = ink;
    pen.lineWidth = 5;
    pen.strokeRect(x + 9, y + 9, BOARD.width - 18, BOARD.height - 18);
    pen.fillStyle = ink;
    pen.font = 'italic 700 58px Georgia, serif';
    pen.fillText(name, x + BOARD.width / 2, y + BOARD.height / 2 + 3, BOARD.width - 56);
  });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 4;
  return texture;
}

function boardGeometry({ kind, x, y, yaw, z }: Structure, index: number, rows: number): BufferGeometry {
  const { at, width } = SIGN_PLACES[kind]!;
  const geometry = new PlaneGeometry(width, (width * BOARD.height) / BOARD.width);
  const uv = geometry.getAttribute('uv');
  const column = index % COLUMNS;
  const row = rows - 1 - Math.floor(index / COLUMNS);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (column + uv.getX(i)) / COLUMNS, (row + uv.getY(i)) / rows);
  return geometry
    .translate(...at)
    .rotateY(yaw)
    .translate(x, y, z);
}

export function createSigns(): Mesh {
  const named = STRUCTURES.filter(({ kind }) => SIGN_PLACES[kind]);
  const names = [...new Set(named.map(({ name }) => name))];
  const rows = Math.ceil(names.length / COLUMNS);
  const map = paintBoards(names, rows);
  const boards = named.map((structure) => boardGeometry(structure, names.indexOf(structure.name), rows));
  const material = new MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, roughness: 0.8 });
  material.emissiveIntensity = 0.22;
  return new Mesh(mergeGeometries(boards), material);
}
