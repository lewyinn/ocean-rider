import { SkinnedMesh, type BufferGeometry, type Object3D } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { BodyId } from './looks';
import { simplified } from './simplify';

export type DetailLevel = 0 | 1 | 2;

const DETAIL_SHARES: Record<string, readonly [middle: number, low: number]> = {
  Body: [0.42, 0.12],
  Chest: [0.42, 0.12],
  Hair: [1, 0.6],
  Eyes: [0.35, 0.2],
  Tee: [0.7, 0.35],
  Tank: [0.7, 0.35],
};

export class BodyModel {
  private readonly levels = new Map<string, readonly BufferGeometry[]>();

  constructor(
    readonly id: BodyId,
    private readonly scene: Object3D,
  ) {
    scene.traverse((object) => {
      if (object instanceof SkinnedMesh) this.levels.set(object.name, this.createLevels(object));
    });
  }

  createBody(): Object3D {
    return clone(this.scene);
  }

  geometryOf(meshName: string, level: DetailLevel): BufferGeometry {
    return this.levels.get(meshName)![level];
  }

  dispose(): void {
    for (const level of this.levels.values()) {
      for (const geometry of level) geometry.dispose();
    }
  }

  private createLevels({ geometry, name }: SkinnedMesh): readonly BufferGeometry[] {
    const shares = DETAIL_SHARES[name];
    if (!shares) return [geometry, geometry, geometry];
    return [geometry, ...shares.map((share) => simplified(geometry, share))];
  }
}
