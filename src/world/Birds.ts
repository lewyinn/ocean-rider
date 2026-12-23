import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  InstancedMesh,
  MathUtils,
  Matrix4,
  MeshStandardMaterial,
  Vector3,
  type IUniform,
} from 'three';
import { createRandom } from '../core/random';

interface Flight {
  flock: { x: number; z: number };
  phase: number;
  speed: number;
  radius: number;
  altitude: number;
  wobble: number;
}

const BIRD_COUNT = 14;
const BIRD_SCALE = 1.35;
const BODY_SECTIONS = 14;
const BODY_SIDES = 10;
const WING_SECTIONS = 12;
const UP = new Vector3(0, 1, 0);
const FLOCKS = [
  { x: -160, z: -120 },
  { x: 90, z: -250 },
  { x: 260, z: -60 },
  { x: -20, z: -20 },
];
const WHITE = new Color(0.86, 0.87, 0.88);
const GREY = new Color(0.42, 0.45, 0.48);
const DARK = new Color(0.05, 0.05, 0.06);
const BEAK = new Color(0.75, 0.45, 0.06);

const WING_FLAP = `vec3 transformed = position;
{
  float id = float(gl_InstanceID);
  float gliding = smoothstep(-0.2, 0.5, sin(uFlapTime * 0.23 + id * 1.9));
  float beat = sin(uFlapTime * (6.5 + mod(id, 3.0)) + id * 2.4 - aWing * 0.9);
  float angle = beat * mix(0.62, 0.05, gliding) + 0.14;
  transformed.y += sin(angle) * abs(position.x) * (0.7 + 0.5 * aWing);
  transformed.x *= mix(1.0, cos(angle), 0.8);
}`;

class BirdGeometryBuilder {
  private readonly positions: number[] = [];
  private readonly wings: number[] = [];
  private readonly colors: number[] = [];
  private readonly indices: number[] = [];

  build(): BufferGeometry {
    this.addBody();
    this.addWing(-1);
    this.addWing(1);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('aWing', new BufferAttribute(new Float32Array(this.wings), 1));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.colors), 3));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    return geometry;
  }

  private addVertex(x: number, y: number, z: number, wing: number, color: Color): number {
    this.positions.push(x, y, z);
    this.wings.push(wing);
    this.colors.push(color.r, color.g, color.b);
    return this.positions.length / 3 - 1;
  }

  private addBody(): void {
    for (let section = 0; section <= BODY_SECTIONS; section++) {
      const t = section / BODY_SECTIONS;
      const taper = Math.pow(Math.sin(Math.PI * Math.min(1, 0.08 + t * 0.92)), 0.7) * (1 - 0.35 * t);
      const radius = 0.058 * taper * (t < 0.24 ? 0.72 : 1);
      for (let side = 0; side <= BODY_SIDES; side++) {
        const angle = (side / BODY_SIDES) * Math.PI * 2;
        const y = Math.sin(angle) * radius * 0.85 + (t < 0.2 ? 0.02 : 0);
        const vertex = this.addVertex(Math.cos(angle) * radius, y, 0.3 - t * 0.62, 0, t < 0.05 ? BEAK : WHITE);
        if (section < BODY_SECTIONS && side < BODY_SIDES) {
          const next = vertex + BODY_SIDES + 1;
          this.indices.push(vertex, next, vertex + 1, vertex + 1, next, next + 1);
        }
      }
    }
  }

  private addWing(side: number): void {
    for (let section = 0; section <= WING_SECTIONS; section++) {
      const t = section / WING_SECTIONS;
      const x = side * (0.03 + t * 0.66);
      const sweep = 0.06 + (t < 0.45 ? t * 0.14 : 0.063 - (t - 0.45) * 0.34);
      const chord = 0.15 * (1 - t * 0.72) * (t > 0.96 ? 0.35 : 1);
      const isTip = t > 0.86;
      const front = this.addVertex(x, 0.015, sweep + chord * 0.45, t, isTip ? DARK : GREY);
      const middle = this.addVertex(x, 0.03, sweep, t, isTip ? DARK : GREY);
      const back = this.addVertex(x, 0.012, sweep - chord * 0.8, t, isTip ? DARK : WHITE);
      if (section > 0) {
        this.indices.push(front - 3, middle - 3, front, front, middle - 3, middle);
        this.indices.push(middle - 3, back - 3, middle, middle, back - 3, back);
      }
    }
  }
}

function createFlights(): Flight[] {
  const random = createRandom(77);
  return Array.from({ length: BIRD_COUNT }, (_, index) => {
    const height = random();
    return {
      flock: FLOCKS[index % FLOCKS.length],
      phase: random() * Math.PI * 2,
      speed: (0.05 + 0.03 * random()) * (random() > 0.5 ? 1 : -1),
      radius: 50 + 90 * height,
      altitude: 13 + 26 * height,
      wobble: random() * 6,
    };
  });
}

export class Birds {
  readonly mesh: InstancedMesh<BufferGeometry, MeshStandardMaterial>;
  readonly leaderPosition = new Vector3(60, 25, -250);
  private readonly flapTime: IUniform = { value: 0 };
  private readonly flights = createFlights();
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly forward = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly scale = new Vector3().setScalar(BIRD_SCALE);

  constructor() {
    const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: DoubleSide });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uFlapTime = this.flapTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aWing;\nuniform float uFlapTime;')
        .replace('#include <begin_vertex>', WING_FLAP);
    };
    this.mesh = new InstancedMesh(new BirdGeometryBuilder().build(), material, BIRD_COUNT);
    this.mesh.frustumCulled = false;
  }

  update(time: number): void {
    this.flapTime.value = time;
    this.flights.forEach((flight, index) => {
      this.mesh.setMatrixAt(index, this.placeBird(flight, time));
      if (index === 0) {
        this.leaderPosition.copy(this.position);
      }
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  private placeBird(flight: Flight, time: number): Matrix4 {
    const direction = Math.sign(flight.speed);
    const angle = flight.phase + time * flight.speed;
    this.pointOnPath(flight, angle, this.position);
    this.pointOnPath(flight, angle + 0.02 * direction, this.forward).sub(this.position).normalize();
    this.right.crossVectors(UP, this.forward).normalize();
    this.up.crossVectors(this.forward, this.right).addScaledVector(this.right, direction * 0.35).normalize();
    this.right.crossVectors(this.up, this.forward).normalize();
    return this.matrix.makeBasis(this.right, this.up, this.forward).scale(this.scale).setPosition(this.position);
  }

  private pointOnPath(flight: Flight, angle: number, out: Vector3): Vector3 {
    const turn = MathUtils.euclideanModulo(angle, Math.PI * 20);
    return out.set(
      flight.flock.x + Math.cos(turn) * flight.radius * 1.4 + Math.sin(turn * 2.3) * 18,
      flight.altitude + 5 * Math.sin(turn * 3.1 + flight.wobble),
      flight.flock.z + Math.sin(turn) * flight.radius,
    );
  }
}
