import { beforeAll, describe, expect, it } from 'vitest';
import { BoardPhysics, STEP } from '../src/physics/BoardPhysics';
import { COAST_REACH } from '../src/world/terrainShape';
import { PlayerBot } from './playerBot';

const LINEUP_Z = -330;

beforeAll(() => BoardPhysics.init());

function botAt(x: number, z: number, heading: number, secondsToFirstWave: number): PlayerBot {
  const bot = new PlayerBot(4.5, secondsToFirstWave);
  bot.field.reset(x, LINEUP_Z, secondsToFirstWave);
  bot.player.reset(x, z);
  bot.board.place(x, z, heading);
  return bot;
}

describe('exploring the coast', () => {
  it.each([2000, -2000])('waves can be caught at x = %d', (x) => {
    const bot = botAt(x, LINEUP_Z, 0, 5);
    for (let t = 0; t < 20 && !bot.player.isRiding; t += STEP) bot.step(bot.catchWave());
    expect(bot.player.isRiding).toBe(true);
    expect(Math.abs(bot.board.position.x - x)).toBeLessThan(30);
  }, 30000);

  it('paddling out through the whitewater brings the surfer back to the line-up', () => {
    const bot = botAt(0, -80, Math.PI, 4);
    let seconds = 0;
    for (; seconds < 70 && bot.board.position.z > LINEUP_Z; seconds += STEP) bot.step({ forward: true });
    expect(bot.board.position.z).toBeLessThanOrEqual(LINEUP_Z);
    expect(bot.wipeouts).toEqual([]);
  }, 60000);

  it('the current turns the surfer around at the end of the coast without a jump', () => {
    const bot = botAt(COAST_REACH - 40, LINEUP_Z, Math.PI / 2, 60);
    let furthest = 0;
    let longestStep = 0;
    let previous = bot.board.position.x;
    for (let t = 0; t < 20; t += STEP) {
      bot.step({ forward: true });
      const { x } = bot.board.position;
      longestStep = Math.max(longestStep, Math.abs(x - previous));
      furthest = Math.max(furthest, x);
      previous = x;
    }
    expect(furthest).toBeLessThan(COAST_REACH + 40);
    expect(longestStep).toBeLessThan(0.3);
  }, 30000);
});
