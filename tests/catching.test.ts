import { beforeAll, describe, expect, it } from 'vitest';
import { BoardPhysics, STEP } from '../src/physics/BoardPhysics';
import { PlayerBot } from './playerBot';

const PRESS_INTERVAL = 0.5;
const PADDLE_LIMIT_SECONDS = 30;
const RIDE_SECONDS = 3;

beforeAll(() => BoardPhysics.init());

function isPressing(time: number): boolean {
  return time % PRESS_INTERVAL < STEP;
}

describe('catching waves', () => {
  it.each([4.5, 5, 6.5])('holding W and pressing Space early is enough at %d m', (waveHeight) => {
    const bot = new PlayerBot(waveHeight, 6);
    const { player } = bot;
    for (let t = 0; t < PADDLE_LIMIT_SECONDS && !player.isRiding; t += STEP) {
      const incoming = player.incoming();
      const isClose = !!incoming && incoming.distance < 20;
      bot.step({ forward: true, space: isClose && isPressing(t) });
    }
    expect(player.isRiding).toBe(true);
    for (let t = 0; t < RIDE_SECONDS; t += STEP) bot.step({});
    expect(player.isRiding).toBe(true);
    expect(bot.wipeouts).toEqual([]);
  }, 30000);
});
