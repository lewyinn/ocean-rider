import { beforeAll, describe, expect, it } from 'vitest';
import { BoardPhysics } from '../src/physics/BoardPhysics';
import { rideUpAndLaunch, rideWave, steerTowards } from './playerBot';

const SETTLED_SECONDS = 3;
const TURN_SECONDS = 0.6;
const SIDEWAYS = 1.9;

beforeAll(() => BoardPhysics.init());

describe('turning', () => {
  it.each([1, -1])('answers quickly to steer %d', (steer) => {
    let turned = 0;
    let fastest = 0;
    rideWave(4.5, SETTLED_SECONDS + TURN_SECONDS, (view) => {
      if (view.rideTime < SETTLED_SECONDS) return { steer: steerTowards(view, 0.9 * steer) };
      const rate = -view.board.tel.yawRate * steer;
      turned += rate / 120;
      fastest = Math.max(fastest, rate);
      return { steer };
    });
    expect(turned).toBeGreaterThan(0.8);
    expect(fastest).toBeLessThan(5.5);
  }, 30000);
});

describe('falling', () => {
  it('small airs with a spin never throw the surfer', () => {
    const { landings, wipeouts } = rideWave(4.5, 12, (view) => {
      if (view.player.state === 'AIRBORNE') return { steer: 1 };
      return { steer: steerTowards(view, 0.9), space: view.rideTime % 2 > 1.95 };
    });
    expect(landings.length).toBeGreaterThan(2);
    expect(wipeouts).toEqual([]);
  }, 30000);

  it('a big air landed sideways still ends in a fall', () => {
    const { wipeouts } = rideWave(4.5, 12, (view) => {
      const { player, board, rideTime } = view;
      if (player.state !== 'AIRBORNE') return rideUpAndLaunch(view, rideTime > 1.5);
      return { steer: Math.max(-1, Math.min(1, board.angleOffTravel() - SIDEWAYS)) || 0.01 };
    });
    expect(wipeouts).toContain('Landed sideways');
  }, 30000);
});
