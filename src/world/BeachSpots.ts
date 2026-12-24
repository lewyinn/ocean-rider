import { Group, Mesh, MeshBasicMaterial, Vector2, type BufferGeometry, type Vector3 } from 'three';
import { smooth } from '../core/math';
import { SPOTS, SWING, swingAngle, type Prop, type Spot } from './beachLayout';
import { buildLightChain, buildProp, sailingJukung, swingSeat } from './beachProps';
import { createFlameMaterial, fireStrength } from './flames';
import { PropBuilder } from './PropBuilder';
import { createPropMaterial } from './propMaterial';

export interface BeachWeather {
  wind: number;
  rain: number;
}

const VISIBLE_DISTANCE = 620;
const FLAME_RENDER_ORDER = 3.5;
const STORM_WIND = 16;
const FOLDING_WIND = { from: 10, to: 15 };
const WIND_DIRECTION = new Vector2(0.9, 0.44);
const DRY = { roughness: 0.78 };
const WET = { gloss: 0.38, darkening: 0.28 };

export class BeachSpots {
  readonly group = new Group();
  private readonly uniforms = {
    uTime: { value: 0 },
    uFire: { value: 1 },
    uFold: { value: 0 },
    uGust: { value: new Vector2() },
  };
  private readonly swings: Group[] = [];
  private readonly spots: { spot: Spot; group: Group }[] = [];
  private readonly solidMaterial = createPropMaterial(this.uniforms);
  private readonly bulbMaterial = new MeshBasicMaterial({ vertexColors: true });
  private readonly flameMaterial = createFlameMaterial(this.uniforms);

  constructor() {
    for (const spot of SPOTS) {
      const group = this.buildSpot(spot);
      this.spots.push({ spot, group });
      this.group.add(group);
    }
  }

  update(camera: Vector3, time: number, { wind, rain }: BeachWeather): void {
    const { uFire, uFold, uGust, uTime } = this.uniforms;
    uTime.value = time;
    uFire.value = fireStrength(rain);
    uFold.value = smooth(FOLDING_WIND.from, FOLDING_WIND.to, wind);
    uGust.value.copy(WIND_DIRECTION).multiplyScalar(wind / STORM_WIND);
    this.solidMaterial.roughness = DRY.roughness - WET.gloss * rain;
    this.solidMaterial.color.setScalar(1 - WET.darkening * rain);
    for (const { spot, group } of this.spots) {
      group.visible = Math.abs(camera.x - spot.x) < VISIBLE_DISTANCE;
    }
    const angle = -swingAngle(time);
    for (const swing of this.swings) swing.rotation.x = angle;
  }

  createBoat(): Mesh {
    const builder = new PropBuilder();
    sailingJukung(builder);
    const boat = this.createSolid(builder.buildSolids());
    boat.visible = false;
    boat.frustumCulled = false;
    return boat;
  }

  private buildSpot(spot: Spot): Group {
    const builder = new PropBuilder();
    const group = new Group();
    for (const prop of spot.props) {
      buildProp(builder, prop);
      if (prop.kind === 'swing') group.add(this.hangSwing(prop));
    }
    for (const chain of spot.lightChains) buildLightChain(builder, chain);
    group.add(this.createSolid(builder.buildSolids()));
    this.addGlow(group, builder.buildBulbs(), this.bulbMaterial);
    this.addGlow(group, builder.flames.build(), this.flameMaterial);
    return group;
  }

  private createSolid(geometry: BufferGeometry): Mesh {
    const mesh = new Mesh(geometry, this.solidMaterial);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  private addGlow(group: Group, geometry: BufferGeometry | null, material: Mesh['material']): void {
    if (!geometry) return;
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = FLAME_RENDER_ORDER;
    group.add(mesh);
  }

  private hangSwing(prop: Prop): Group {
    const builder = new PropBuilder();
    swingSeat(builder);
    const pivot = new Group();
    pivot.add(this.createSolid(builder.buildSolids()));
    const stand = new Group();
    stand.position.set(prop.x, prop.y + SWING.beam, prop.z);
    stand.rotation.y = prop.yaw;
    stand.add(pivot);
    this.swings.push(pivot);
    return stand;
  }
}
