import type { Quaternion, Vector3 } from 'three';
import type { Handheld } from '../character/handheld';
import type { Pose } from '../character/poses';
import type { BoardId } from '../core/gear';
import type { WakeHull } from '../effects/Wake';
import type { Footfall } from '../player/BeachWalk';
import type { WaveField } from '../waves/WaveField';
import type { Posture, Seat } from '../world/places';
import type { Attention } from './Attention';
import type { Look } from './looks';
import type { Voice } from './voices';

export interface Surroundings {
  time: number;
  rain: number;
  waves: WaveField;
  player: Vector3;
  isPlayerRiding: boolean;
  obstacles: readonly Vector3[];
  footstep(footfall: Footfall): void;
}

export type FigureKind = Posture | 'standing' | 'stepLeft' | 'stepRight' | 'onBoard' | 'surfing';

export interface Role {
  readonly look: Look;
  readonly position: Vector3;
  readonly rotation: Quaternion;
  readonly rainTolerance: number;
  readonly figure: FigureKind;
  readonly board?: BoardId;
  readonly seat?: Seat;
  readonly voice?: Voice;
  readonly attention?: Attention;
  readonly carries?: Handheld;
  readonly isSolid?: boolean;
  readonly isAway?: boolean;
  readonly isBusy?: boolean;
  readonly isLively?: boolean;
  readonly wake?: WakeHull | null;
  update?(dt: number, around: Surroundings): void;
  animate(target: Pose, time: number): void;
}

export const RAIN_TOLERANCE = { sunbather: 0.2, sheltered: 0.8, always: 2 };
