import { beforeAll, describe, expect, it } from 'vitest';
import { BoardPhysics, STEP } from '../src/physics/BoardPhysics';
import { AirTrick } from '../src/player/AirTrick';
import type { Intent, PlayerController } from '../src/player/PlayerController';
import { rideUpAndLaunch, rideWave } from './playerBot';

beforeAll(() => BoardPhysics.init());

type AirStyle = (player: PlayerController, climbSpeed: number) => Partial<Intent>;

function bigLandings(seconds: number, inAir: AirStyle) {
  let secondsOnWater = 0;
  const { landings } = rideWave(4.5, seconds, (view) => {
    const { player } = view;
    secondsOnWater = player.state === 'AIRBORNE' ? 0 : secondsOnWater + STEP;
    if (player.state === 'AIRBORNE') return inAir(player, view.board.velocity.y);
    return rideUpAndLaunch(view, secondsOnWater > 1);
  });
  return landings.filter((landing) => landing.air > 0.8);
}

describe('aerials', () => {
  it('launching off the lip leaves time for a grabbed 360', () => {
    const [landing] = bigLandings(8, (player, climbSpeed) => {
      const { spin } = player.trick;
      const isSpinning = spin < 4.9 && (climbSpeed > 2.5 || spin > 0.6);
      return { steer: isSpinning ? -1 : 0, grab: player.stateTime < 0.6 ? 'indy' : null };
    });
    expect(landing.spin).toBeGreaterThan(5.2);
    expect(landing.grab).toBe('indy');
    expect(landing.clean).toBe(true);
  }, 30000);

  it('one wave allows several clean airs in a row', () => {
    const landings = bigLandings(20, () => ({}));
    expect(landings.length).toBeGreaterThanOrEqual(2);
    expect(landings.every((landing) => landing.clean)).toBe(true);
  }, 30000);

  it('a half finished spin lands sideways', () => {
    const trick = new AirTrick();
    for (let t = 0; t < 0.4; t += STEP) trick.step(STEP, 5, null);
    expect(trick.landsSideways(2)).toBe(true);
    expect(trick.landsSideways(0.3)).toBe(false);
  });

  it('a grab must be held to count', () => {
    const trick = new AirTrick();
    trick.step(0.05, 0, 'melon');
    expect(trick.completedGrab).toBe(null);
    trick.step(0.2, 0, 'melon');
    expect(trick.completedGrab).toBe('melon');
  });
});
