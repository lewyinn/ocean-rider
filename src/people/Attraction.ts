import type { Object3D } from 'three';
import type { Role } from './Role';

export interface Moment {
  time: number;
  rain: number;
  wind: number;
}

export interface Attraction {
  readonly roles: readonly Role[];
  readonly object: Object3D;
  update(moment: Moment): void;
}
