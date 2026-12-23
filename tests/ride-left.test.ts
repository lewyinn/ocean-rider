import { beforeAll, expect, it } from 'vitest';
import { BoardPhysics } from '../src/physics/BoardPhysics';
import { log, rideBot } from './rideBot';

beforeAll(() => BoardPhysics.init());

it.each([1.6, 2.4, 3.4])('bot catches and rides a %d m wave left', (waveHeight) => {
  const result = rideBot(-1, waveHeight, { trace: process.env.TRACE === `${waveHeight}-1` });
  if (log.length) console.log(log.join('\n'));
  expect(result.mode).toBe('stand');
  expect(result.ride).toBeGreaterThan(6);
  expect(result.maxSpeed).toBeLessThan(18);
}, 30000);
