import type { Quaternion, Vector3 } from 'three';
import type { Pose } from '../character/poses';
import type { BoardId, ShirtChoice, ShortsId } from '../core/gear';
import type { WakeHull } from '../effects/Wake';
import type { Footfall } from '../player/BeachWalk';
import type { WaveField } from '../waves/WaveField';
import type { Seat } from '../world/beachLayout';

export interface Look {
  skin: readonly [red: number, green: number, blue: number];
  hair: readonly [red: number, green: number, blue: number];
  shorts: ShortsId;
  shirt: ShirtChoice;
  scale: number;
}

export interface Surroundings {
  time: number;
  rain: number;
  waves: WaveField;
  player: Vector3;
  isPlayerRiding: boolean;
  obstacles: readonly Vector3[];
  footstep(footfall: Footfall): void;
}

export interface Role {
  readonly look: Look;
  readonly position: Vector3;
  readonly rotation: Quaternion;
  readonly rainTolerance: number;
  readonly board?: BoardId;
  readonly seat?: Seat;
  readonly isSolid?: boolean;
  readonly isAway?: boolean;
  readonly isBusy?: boolean;
  readonly wake?: WakeHull | null;
  update?(dt: number, around: Surroundings): void;
  animate(target: Pose, time: number): void;
}
