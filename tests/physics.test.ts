import { beforeAll, describe, expect, it } from 'vitest';
import { BoardPhysics, STEP, neutralInput } from '../src/physics/BoardPhysics';
import { SurfaceSample, WaveField } from '../src/waves/WaveField';

beforeAll(() => BoardPhysics.init());

describe('surfing physics', () => {
  it('floats level on calm water', () => {
    const field = new WaveField();
    field.waves = [];
    field.sea.chop = 0;
    const board = new BoardPhysics(field);
    board.place(0, -330, 0);
    for (let i = 0; i < 600; i++) board.step(neutralInput());
    expect(Math.abs(board.position.y)).toBeLessThan(0.35);
    expect(board.tel.align).toBeGreaterThan(0.99);
    expect(board.velocity.length()).toBeLessThan(0.3);
  });

  it('paddles at a realistic speed', () => {
    const field = new WaveField();
    field.waves = [];
    const board = new BoardPhysics(field);
    board.place(0, -330, 0);
    const input = neutralInput();
    input.paddle = 1;
    for (let i = 0; i < 1200; i++) board.step(input);
    expect(board.velocity.z).toBeGreaterThan(1.4);
    expect(board.velocity.z).toBeLessThan(3.2);
  });

  it('nearest-point sampling lies on the surface', () => {
    const field = new WaveField();
    field.reset(0, -330, 0);
    for (let i = 0; i < 120 * 2; i++) field.update(STEP, 0, -330);
    const surface = new SurfaceSample();
    for (let x = -30; x <= 30; x += 7) {
      for (let z = -350; z < -300; z += 3.1) {
        const y = field.height(x, z);
        expect(Math.abs(field.sample(x, y, z, surface).dist)).toBeLessThan(0.12);
      }
    }
  });
});
