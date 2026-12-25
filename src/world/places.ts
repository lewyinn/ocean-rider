export type Posture = 'beanBag' | 'sunbed' | 'log' | 'swing' | 'chair';
export type Treat = 'coconut' | 'coffee' | 'juice' | 'gelato';

export interface GroundPoint {
  x: number;
  y: number;
  z: number;
}

export interface StandingPlace extends GroundPoint {
  yaw: number;
}

export interface Seat extends StandingPlace {
  posture: Posture;
  hasGuest: boolean;
}

export interface Solid {
  x: number;
  z: number;
  radius: number;
}

export interface Wall {
  x: number;
  z: number;
  halfWidth: number;
  halfDepth: number;
}

export interface Service extends GroundPoint {
  offer: Treat | 'board';
  name: string;
}

export function placeLocally(origin: StandingPlace, x: number, z: number): { x: number; z: number } {
  const cos = Math.cos(origin.yaw);
  const sin = Math.sin(origin.yaw);
  return { x: origin.x + x * cos + z * sin, z: origin.z - x * sin + z * cos };
}
