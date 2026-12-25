import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshStandardMaterial,
  Vector3,
} from 'three';
import type { Pose } from '../character/poses';
import type { StandingPlace } from '../world/places';
import type { Attraction, Moment } from './Attraction';
import { randomLook } from './looks';
import { RAIN_TOLERANCE } from './Role';
import { Stander } from './Stander';
import { createVoice } from './voices';

type Corner = readonly [x: number, y: number, z: number];

const FLIGHT = { side: 13, height: 24, away: 26, drift: 3.4, bob: 1.8 };
const STRING = { points: 14, sag: 2.6 };
const HAND = new Vector3(-0.2, 1.25, 0.42);
const TAIL = { pieces: 9, length: 0.42, width: 0.09 };
const PALETTES = [
  [0xd9483b, 0xf3c14b],
  [0x1f7a8c, 0xf2e8cf],
  [0xe07a5f, 0x3d405b],
  [0x7a3b69, 0xf4a259],
];
const HOLDING_STRING = { left: [0.12, -0.12, 0.4], right: [-0.12, -0.04, 0.42], tug: 0.06, lookUp: 0.5 };

const stringMaterial = new LineBasicMaterial({ color: 0xe8e2d4, transparent: true, opacity: 0.55 });
const kiteMaterial = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.7 });

class KiteFlyer extends Stander {
  protected override act(target: Pose, time: number): void {
    const tug = HOLDING_STRING.tug * Math.sin(time * 1.7);
    const { left, lookUp, right } = HOLDING_STRING;
    target.leftHand.splice(0, 3, left[0], left[1] + tug, left[2]);
    target.rightHand.splice(0, 3, right[0], right[1] - tug, right[2]);
    target.headPitch -= lookUp;
  }
}

function createKiteGeometry([main, accent]: readonly number[]): BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const triangle = (corners: readonly Corner[], color: Color): void => {
    for (const corner of corners) {
      positions.push(...corner);
      colors.push(color.r, color.g, color.b);
    }
  };
  const top: Corner = [0, 1.1, 0];
  const left: Corner = [0.95, 0.25, -0.16];
  const right: Corner = [-0.95, 0.25, -0.16];
  const bottom: Corner = [0, -1.15, 0];
  const mainColor = new Color(main);
  const accentColor = new Color(accent);
  triangle([top, left, bottom], mainColor);
  triangle([top, bottom, right], accentColor);
  for (let piece = 0; piece < TAIL.pieces; piece++) {
    const from = -1.15 - piece * TAIL.length;
    const bend = (index: number) => 0.16 * Math.sin(index * 1.3);
    const start: Corner = [bend(piece) - TAIL.width, from, 0];
    const end: Corner = [bend(piece) + TAIL.width, from, 0];
    const tip: Corner = [bend(piece + 1), from - TAIL.length, 0.05 * piece];
    triangle([start, end, tip], piece % 2 === 0 ? accentColor : mainColor);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  geometry.computeVertexNormals();
  return geometry;
}

export class Kite implements Attraction {
  readonly roles: readonly KiteFlyer[];
  readonly object = new Group();
  private readonly kite: Mesh;
  private readonly string: Line;
  private readonly hand: Vector3;
  private readonly timeOffset: number;

  constructor(place: StandingPlace, random: () => number) {
    const look = randomLook(random);
    this.timeOffset = random() * 60;
    this.roles = [
      new KiteFlyer(place, look, createVoice('kite', look.body, random), RAIN_TOLERANCE.sunbather, this.timeOffset),
    ];
    const [{ position, rotation }] = this.roles;
    this.hand = HAND.clone().applyQuaternion(rotation).add(position);
    this.kite = new Mesh(createKiteGeometry(PALETTES[Math.floor(random() * PALETTES.length)]), kiteMaterial);
    const points = new BufferAttribute(new Float32Array(STRING.points * 3), 3);
    this.string = new Line(new BufferGeometry().setAttribute('position', points), stringMaterial);
    this.string.frustumCulled = false;
    this.object.add(this.kite, this.string);
  }

  update({ rain, time, wind }: Moment): void {
    this.object.visible = rain <= RAIN_TOLERANCE.sunbather;
    if (!this.object.visible) return;
    const now = time * (0.6 + wind * 0.05) + this.timeOffset;
    const { position, rotation } = this.kite;
    position.set(FLIGHT.side, FLIGHT.height, FLIGHT.away).add(this.hand);
    position.x += FLIGHT.drift * Math.sin(now * 0.55);
    position.y += FLIGHT.bob * Math.sin(now * 0.9 + 1);
    rotation.set(-0.7, 0.3, -0.35 * Math.cos(now * 0.55) + 0.06 * Math.sin(now * 5));
    this.stretchString(position);
  }

  private stretchString(kite: Vector3): void {
    const points = this.string.geometry.getAttribute('position');
    const { hand } = this;
    for (let i = 0; i < points.count; i++) {
      const share = i / (points.count - 1);
      const sag = 4 * STRING.sag * share * (1 - share);
      points.setXYZ(
        i,
        hand.x + (kite.x - hand.x) * share,
        hand.y + (kite.y - hand.y) * share - sag,
        hand.z + (kite.z - hand.z) * share,
      );
    }
    points.needsUpdate = true;
  }
}
