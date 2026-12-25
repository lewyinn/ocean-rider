import { MeshStandardMaterial, Quaternion, SkinnedMesh, type CanvasTexture, type Group } from 'three';
import { GarmentMaterial } from '../character/clothMaterial';
import { HandheldMesh } from '../character/handheld';
import { blendPose, clonePose, FREE_HANDS } from '../character/poses';
import { createHairMaterial } from '../character/surferMaterials';
import { SurferRig } from '../character/SurferRig';
import { approach } from '../core/math';
import type { BodyModel, DetailLevel } from './BodyModel';
import type { Look, PrintId } from './looks';
import type { Role } from './Role';

export type Wardrobe = Record<PrintId, CanvasTexture>;

const GARMENTS = ['Tee', 'Tank', 'Shorts', 'Skirt'];
const SMALL_FEATURES = ['Eyebrows', 'Eyelashes'];
const CASTS_NO_SHADOW = ['Eyes', ...SMALL_FEATURES];
const DETAIL_DISTANCE = { full: 4.5, middle: 16, features: 14 };
const POSE_RATE = 10;
const NO_LEAN = new Quaternion();

export class Person {
  role: Role | null = null;
  private readonly rig: SurferRig;
  private readonly meshes = new Map<string, SkinnedMesh>();
  private readonly hair: MeshStandardMaterial | null;
  private readonly handheld = new HandheldMesh();
  private readonly pose = clonePose(FREE_HANDS);
  private readonly goal = clonePose(FREE_HANDS);
  private board: Group | null = null;
  private level: DetailLevel = 0;

  constructor(
    readonly model: BodyModel,
    private readonly wardrobe: Wardrobe,
  ) {
    const body = model.createBody();
    body.traverse((object) => {
      if (object instanceof SkinnedMesh) this.meshes.set(object.name, object);
    });
    this.rig = new SurferRig(body);
    this.hair = this.ownHair();
    this.ownGarments();
    this.group.add(this.handheld);
    this.group.visible = false;
  }

  get group(): Group {
    return this.rig.group;
  }

  take(role: Role, board: Group | null): void {
    this.role = role;
    this.wear(role.look);
    this.board = board;
    if (board) this.group.parent?.add(board);
    role.animate(this.pose, 0);
  }

  leave(): void {
    this.board?.removeFromParent();
    this.board = null;
    this.role = null;
    this.group.visible = false;
  }

  update(dt: number, time: number, distance: number, isInView: boolean, castsShadow: boolean): void {
    const { board, goal, group, pose, rig, role } = this;
    if (!role) return;
    group.visible = isInView;
    if (board) board.visible = isInView;
    if (!isInView) return;
    group.position.copy(role.position);
    group.quaternion.copy(role.rotation);
    role.animate(goal, time);
    blendPose(pose, goal, approach(POSE_RATE, dt));
    rig.apply(pose, NO_LEAN);
    this.showDetail(distance);
    for (const mesh of this.meshes.values()) mesh.castShadow = castsShadow && !CASTS_NO_SHADOW.includes(mesh.name);
    this.carry(role);
    board?.position.copy(role.position);
    board?.quaternion.copy(role.rotation);
  }

  dispose(): void {
    this.hair?.dispose();
    for (const name of GARMENTS) (this.meshes.get(name)?.material as GarmentMaterial | undefined)?.dispose();
  }

  private ownHair(): MeshStandardMaterial | null {
    const mesh = this.meshes.get('Hair');
    if (!mesh) return null;
    mesh.material = createHairMaterial(mesh.material as MeshStandardMaterial);
    return mesh.material as MeshStandardMaterial;
  }

  private ownGarments(): void {
    for (const name of GARMENTS) {
      const mesh = this.meshes.get(name);
      if (mesh) mesh.material = (mesh.material as GarmentMaterial).another();
    }
  }

  private showDetail(distance: number): void {
    const { features, full, middle } = DETAIL_DISTANCE;
    for (const name of SMALL_FEATURES) this.meshes.get(name)!.visible = distance < features;
    const level = distance < full ? 0 : distance < middle ? 1 : 2;
    if (level === this.level) return;
    this.level = level;
    for (const [name, mesh] of this.meshes) mesh.geometry = this.model.geometryOf(name, level);
  }

  private carry(role: Role): void {
    this.handheld.show(role.carries ?? null);
    if (role.carries) this.rig.holdInLeftHand(this.handheld);
  }

  private wear({ bottom, hair, scale, top }: Look): void {
    this.hair?.color.setRGB(...hair);
    for (const name of GARMENTS) {
      const mesh = this.meshes.get(name);
      if (!mesh) continue;
      const garment = [top, bottom].find((worn) => worn?.name === name);
      mesh.visible = !!garment;
      if (garment) (mesh.material as GarmentMaterial).print.value = this.wardrobe[garment.print];
    }
    this.meshes.get('Chest')!.visible = top === null;
    this.group.scale.setScalar(scale);
  }
}
