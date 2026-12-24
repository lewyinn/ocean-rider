import {
  CanvasTexture,
  Color,
  HalfFloatType,
  LinearMipmapLinearFilter,
  OrthographicCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderTarget,
  type Object3D,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { clamp01 } from '../core/math';
import { createRandom } from '../core/random';

interface CrownShape {
  spread: number;
  tall: number;
  centre: number;
  clusters: number;
  tone: number;
}

interface LeafCluster {
  x: number;
  y: number;
  radius: number;
}

const CELL = 512;
const LEAVES_PER_CLUSTER = 520;
const FULL_TURN = Math.PI * 2;
const IMPOSTOR_WIDTH = 256;
const IMPOSTOR_BACKGROUND = 0x1c2a0c;
const CROWNS: readonly CrownShape[] = [
  { spread: 205, tall: 95, centre: 190, clusters: 34, tone: 1 },
  { spread: 150, tall: 150, centre: 210, clusters: 26, tone: 0.86 },
  { spread: 215, tall: 75, centre: 170, clusters: 30, tone: 1.12 },
  { spread: 120, tall: 185, centre: 215, clusters: 22, tone: 0.94 },
];

export function bakeImpostor(renderer: WebGLRenderer, object: Object3D, width: number, height: number): Texture {
  const target = new WebGLRenderTarget(IMPOSTOR_WIDTH, Math.round((IMPOSTOR_WIDTH * height) / width), {
    type: HalfFloatType,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    samples: 4,
  });
  const camera = new OrthographicCamera(-width / 2, width / 2, height, 0, 0.1, 100);
  camera.position.set(0, 0, 40);
  const scene = new Scene();
  scene.add(object);

  const previousAlpha = renderer.getClearAlpha();
  const previousColor = renderer.getClearColor(new Color()).clone();
  renderer.setClearColor(IMPOSTOR_BACKGROUND, 0);
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  renderer.setClearColor(previousColor, previousAlpha);
  return target.texture;
}

class CrownPainter {
  private readonly random = createRandom(5);

  constructor(private readonly context: CanvasRenderingContext2D) {}

  paint(shape: CrownShape, left: number, top: number): void {
    const { context } = this;
    context.save();
    context.beginPath();
    context.rect(left + 4, top + 4, CELL - 8, CELL - 8);
    context.clip();
    context.translate(left, top);
    this.paintBranches(shape);
    for (const cluster of this.createClusters(shape)) {
      this.paintLeaves(cluster, shape.tone);
    }
    context.restore();
  }

  private paintBranches(shape: CrownShape): void {
    const { context, random } = this;
    context.strokeStyle = '#2b251c';
    context.lineCap = 'round';
    for (let branch = 0; branch < 8; branch++) {
      const bendX = CELL / 2 + (random() - 0.5) * 70;
      const endX = CELL / 2 + (random() - 0.5) * shape.spread * 1.6;
      const endY = shape.centre + (random() - 0.3) * shape.tall;
      context.lineWidth = 11 - branch;
      context.beginPath();
      context.moveTo(CELL / 2, CELL);
      context.quadraticCurveTo(bendX, 370, endX, endY);
      context.stroke();
    }
  }

  private createClusters(shape: CrownShape): LeafCluster[] {
    const clusters = Array.from({ length: shape.clusters }, () => {
      const angle = this.random() * FULL_TURN;
      const distance = Math.sqrt(this.random());
      const sideways = Math.cos(angle) * distance;
      return {
        x: CELL / 2 + sideways * shape.spread,
        y: shape.centre + Math.sin(angle) * distance * shape.tall + Math.abs(sideways) * 45,
        radius: 22 + this.random() * 40,
      };
    });
    return clusters.sort((a, b) => a.y - b.y);
  }

  private paintLeaves(cluster: LeafCluster, tone: number): void {
    const { context, random } = this;
    for (let leaf = 0; leaf < LEAVES_PER_CLUSTER; leaf++) {
      const angle = random() * FULL_TURN;
      const outline = 0.85 + 0.35 * Math.sin(angle * 3 + cluster.x);
      const distance = Math.sqrt(random()) * cluster.radius * outline;
      const x = cluster.x + Math.cos(angle) * distance * 1.25;
      const y = cluster.y + Math.sin(angle) * distance * 0.72;
      const facing = 0.45 - ((y - cluster.y) / cluster.radius) * 0.5 + (random() - 0.5) * 0.45;
      const light = clamp01(facing) * (1.02 - (y / CELL) * 0.35);
      const red = (36 + light * 48) * tone;
      const green = (58 + light * 58) * tone;
      const blue = 22 + light * 22;
      context.fillStyle = `rgb(${red},${green},${blue})`;
      context.beginPath();
      context.ellipse(x, y, 1.6 + random() * 3.4, 1 + random() * 1.6, random() * Math.PI, 0, FULL_TURN);
      context.fill();
    }
  }
}

export function createBroadleafAtlas(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = CELL * 2;
  canvas.height = CELL * 2;
  const painter = new CrownPainter(canvas.getContext('2d')!);
  CROWNS.forEach((shape, index) => {
    painter.paint(shape, (index % 2) * CELL, Math.floor(index / 2) * CELL);
  });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
