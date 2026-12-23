import { Vector3 } from 'three';
import { BoardPhysics, STEP, neutralInput } from '../src/physics/BoardPhysics';
import { WaveField, type Wave } from '../src/waves/WaveField';

const MAX_SECONDS = 40;

export const log: string[] = [];

interface RideResult {
  mode: 'prone' | 'stand';
  ride: number;
  maxSpeed: number;
}

export function rideBot(steer: 1 | -1, waveHeight: number, opts: { trace?: boolean } = {}): RideResult {
  const field = new WaveField();
  field.sea = { waveHeight, chop: 1, peel: 0.85, period: 17 };
  const board = new BoardPhysics(field);
  field.reset(0, -330, 14);
  board.place(0, -330, 0);
  const input = neutralInput();
  const forward = new Vector3();
  let mode: RideResult['mode'] = 'prone';
  let caughtTime = 0;
  let standTime = 0;
  let rideTime = 0;
  let maxSpeed = 0;

  for (let t = 0; t < MAX_SECONDS; t += STEP) {
    field.focusX = board.position.x;
    field.focusZ = board.position.z;
    field.update(STEP, board.position.x, board.position.z);
    const wave = field.waveAt(board.position.x, board.position.z);
    const nextWave = field.waves[0];
    input.paddle = mode === 'prone' && nextWave && nextWave.z > board.position.z - 32 ? 1 : 0;
    forward.set(0, 0, 1).applyQuaternion(board.rotation);
    if (mode === 'prone') {
      const isCarried = wave && board.velocity.z > wave.c * 0.75 && board.tel.rel > 0.12;
      caughtTime = isCarried ? caughtTime + STEP : 0;
      input.steer = 0;
      if (nextWave.z > board.position.z + 6) break;
      if (caughtTime > 0.25) {
        mode = 'stand';
        field.riding = true;
        board.setMode('stand');
        standTime = t;
      }
    } else {
      const sinceStanding = t - standTime;
      if (process.env.VP && wave) wave.vp = wave.c * +process.env.VP;
      const isTurning = sinceStanding > 0.7 && sinceStanding < 3 && Math.abs(forward.x) < 0.75;
      input.steer = isTurning ? steer * 0.8 : 0;
      rideTime += STEP;
      maxSpeed = Math.max(maxSpeed, board.tel.speed);
      if (!wave || board.tel.speed < 2 || board.tel.k > 9.5) break;
    }
    board.step(input);
    if (opts.trace && t > 14 && Math.round(t / STEP) % 90 === 0) {
      log.push(describeRide(t, mode, board, forward, wave, field.waves[0]));
    }
  }
  return { mode, ride: +rideTime.toFixed(1), maxSpeed: +maxSpeed.toFixed(1) };
}

function describeRide(
  t: number,
  mode: string,
  board: BoardPhysics,
  forward: Vector3,
  wave: Wave | null,
  nextWave: Wave | undefined,
): string {
  const { position, velocity, tel } = board;
  return [
    `${t.toFixed(1)} ${mode}`,
    `x=${position.x.toFixed(1)}`,
    `y=${position.y.toFixed(2)}`,
    `z=${position.z.toFixed(1)}`,
    `v=${velocity.toArray().map((n) => n.toFixed(1))}`,
    `rel=${tel.rel.toFixed(2)}`,
    `k=${tel.k.toFixed(1)}`,
    `wet=${tel.wet.toFixed(2)}`,
    `al=${tel.align.toFixed(2)}`,
    `slip=${tel.slip.toFixed(1)}`,
    `fx=${forward.x.toFixed(2)}`,
    `wz=${wave ? (position.z - wave.z).toFixed(1) : '-'}`,
    `pk=${nextWave?.xPeak.toFixed(0)}`,
  ].join(' ');
}
