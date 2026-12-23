import { beforeAll, describe, expect, it } from 'vitest';
import { BoardPhysics, STEP } from '../src/physics/BoardPhysics';
import { Pump } from '../src/player/Pump';
import { Stamina } from '../src/player/Stamina';
import { PlayerBot, rideWave, steerTowards } from './playerBot';

beforeAll(() => BoardPhysics.init());

describe('sprint paddling', () => {
  const paddleSpeed = (shift: boolean) => {
    const bot = new PlayerBot(0.01);
    for (let t = 0; t < 4; t += STEP) bot.step({ forward: true, shift });
    return bot.board.velocity.z;
  };

  it('is clearly faster than normal paddling', () => {
    expect(paddleSpeed(true)).toBeGreaterThan(paddleSpeed(false) * 1.3);
  });

  it('runs out of stamina and needs a rest first', () => {
    const stamina = new Stamina();
    for (let t = 0; t < 5.1; t += STEP) stamina.step(STEP, true);
    expect(stamina.step(STEP, true)).toBe(false);
    for (let t = 0; t < 8; t += STEP) stamina.step(STEP, false);
    expect(stamina.level).toBe(1);
    expect(stamina.step(STEP, true)).toBe(true);
  });
});

describe('pumping', () => {
  const press = (seconds: number) => {
    const pump = new Pump();
    for (let t = 0; t < seconds; t += STEP) pump.step(STEP, true, true);
    return pump.step(STEP, false, true);
  };

  it('needs a short press and a release', () => {
    expect(press(0.05)).toBe(false);
    expect(press(0.35)).toBe(true);
    expect(press(2)).toBe(false);
  });

  it('is faster than riding without it or holding Shift', () => {
    const averageSpeed = (shift: (rideTime: number) => boolean) =>
      rideWave(4.5, 8, (view) => ({ steer: steerTowards(view, -1.1), shift: shift(view.rideTime) })).averageSpeed;
    const pumped = averageSpeed((rideTime) => rideTime > 1 && rideTime % 0.8 < 0.35);
    expect(pumped).toBeGreaterThan(averageSpeed(() => false) + 0.3);
    expect(pumped).toBeGreaterThan(averageSpeed((rideTime) => rideTime > 1) + 0.3);
  }, 30000);
});
