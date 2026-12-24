import { Vector3 } from 'three';
import { BoardPhysics, STEP } from '../src/physics/BoardPhysics';
import type { Landing } from '../src/player/AirTrick';
import { noIntent, PlayerController, type Intent } from '../src/player/PlayerController';
import { WaveField } from '../src/waves/WaveField';

interface BotView {
  player: PlayerController;
  board: BoardPhysics;
  field: WaveField;
  rideTime: number;
}

interface RideResult {
  landings: Landing[];
  wipeouts: string[];
  averageSpeed: number;
}

type RideStyle = (view: BotView) => Partial<Intent>;

export class PlayerBot {
  readonly field = new WaveField();
  readonly board = new BoardPhysics(this.field);
  readonly landings: Landing[] = [];
  readonly wipeouts: string[] = [];
  readonly player = new PlayerController(this.board, this.field, {
    state: () => {},
    hint: () => {},
    splash: () => {},
    footstep: () => {},
    boarding: () => {},
    rideStart: () => {},
    rideEnd: () => {},
    landing: (landing) => this.landings.push(landing),
    wipeout: (reason) => this.wipeouts.push(reason),
  });

  constructor(waveHeight: number, secondsToFirstWave = 5) {
    this.field.sea = { waveHeight, chop: 1, peel: 0.9, period: 16 };
    this.field.reset(0, -330, secondsToFirstWave);
    this.player.reset(0, -330);
  }

  step(intent: Partial<Intent>): void {
    const { field, board, player } = this;
    field.focusX = board.position.x;
    field.focusZ = board.position.z;
    field.update(STEP, board.position.x, board.position.z);
    player.step(STEP, { ...noIntent(), ...intent });
    board.step(player.input);
  }

  catchWave(): Partial<Intent> {
    const incoming = this.player.incoming();
    return { forward: !!incoming && incoming.distance < 32, space: this.player.canStand };
  }
}

export function rideWave(waveHeight: number, seconds: number, style: RideStyle): RideResult {
  const bot = new PlayerBot(waveHeight);
  const { board, field, player, landings, wipeouts } = bot;
  for (let t = 0; t < 20 && !player.isRiding; t += STEP) bot.step(bot.catchWave());
  let distance = 0;
  let rideTime = 0;
  for (; rideTime < seconds && player.isRiding; rideTime += STEP) {
    distance += board.tel.speed * STEP;
    bot.step(style({ player, board, field, rideTime }));
  }
  return { landings, wipeouts, averageSpeed: distance / rideTime };
}

export function steerTowards({ board }: BotView, targetHeading: number): number {
  const forward = new Vector3(0, 0, 1).applyQuaternion(board.rotation);
  const error = targetHeading - Math.atan2(forward.x, forward.z);
  const shortestError = Math.atan2(Math.sin(error), Math.cos(error));
  return Math.max(-1, Math.min(1, -2 * shortestError));
}

export function rideUpAndLaunch(view: BotView, isClimbing: boolean): Partial<Intent> {
  const { board, rideTime } = view;
  if (rideTime < 0.5) return {};
  const space = isClimbing && board.tel.rel > 0.72 && board.velocity.y > 0;
  return { steer: steerTowards(view, isClimbing ? -1.9 : -0.95), space };
}
