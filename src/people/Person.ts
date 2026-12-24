import { MeshStandardMaterial, Quaternion, SkinnedMesh, type CanvasTexture, type Group, type Object3D } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { blendPose, clonePose, FREE_HANDS } from '../character/poses';
import { createShortsMaterial, ShirtMaterial } from '../character/clothMaterial';
import { createHairMaterial, createSkinMaterial } from '../character/surferMaterials';
import { SurferRig } from '../character/SurferRig';
import type { ShirtId, ShortsId } from '../core/gear';
import { approach } from '../core/math';
import type { Look, Role } from './Role';

export interface Wardrobe {
  shorts: Record<ShortsId, CanvasTexture>;
  shirts: Record<ShirtId, CanvasTexture>;
}

const TOO_SMALL_TO_SEE = ['Eyebrows', 'Eyelashes'];
const POSE_RATE = 10;
const NO_LEAN = new Quaternion();

export class Person {
  role: Role | null = null;
  private readonly rig: SurferRig;
  private readonly meshes = new Map<string, SkinnedMesh>();
  private readonly skin: MeshStandardMaterial;
  private readonly hair: MeshStandardMaterial;
  private readonly shorts: MeshStandardMaterial;
  private readonly shirt = new ShirtMaterial();
  private readonly pose = clonePose(FREE_HANDS);
  private readonly goal = clonePose(FREE_HANDS);
  private board: Group | null = null;

  constructor(
    model: Object3D,
    private readonly wardrobe: Wardrobe,
  ) {
    this.rig = new SurferRig(this.createBody(model));
    this.skin = this.replaceMaterial('Body', createSkinMaterial);
    this.hair = this.replaceMaterial('Hair', createHairMaterial);
    this.shorts = this.replaceMaterial('Boardshorts', createShortsMaterial);
    this.replaceMaterial('Shirt', () => this.shirt);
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

  update(dt: number, time: number, isInView: boolean, castsShadow: boolean): void {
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
    for (const mesh of this.meshes.values()) mesh.castShadow = castsShadow && mesh.name !== 'Eyes';
    board?.position.copy(role.position);
    board?.quaternion.copy(role.rotation);
  }

  dispose(): void {
    this.skin.dispose();
    this.hair.dispose();
    this.shorts.dispose();
    this.shirt.dispose();
  }

  private createBody(model: Object3D): Object3D {
    const body = clone(model);
    const hidden: Object3D[] = [];
    body.traverse((object) => {
      if (!(object instanceof SkinnedMesh)) return;
      if (TOO_SMALL_TO_SEE.includes(object.name)) hidden.push(object);
      else this.meshes.set(object.name, object);
    });
    for (const mesh of hidden) mesh.removeFromParent();
    return body;
  }

  private replaceMaterial(
    name: string,
    create: (source: MeshStandardMaterial) => MeshStandardMaterial,
  ): MeshStandardMaterial {
    const mesh = this.meshes.get(name)!;
    mesh.material = create(mesh.material as MeshStandardMaterial);
    return mesh.material as MeshStandardMaterial;
  }

  private wear({ hair, scale, shirt, shorts, skin }: Look): void {
    this.skin.color.setRGB(...skin);
    this.hair.color.setRGB(...hair);
    this.shorts.map = this.wardrobe.shorts[shorts];
    this.meshes.get('Shirt')!.visible = shirt !== 'none';
    if (shirt !== 'none') this.shirt.print.value = this.wardrobe.shirts[shirt];
    this.group.scale.setScalar(scale);
  }
}
