import type { BoardPhysics } from '../physics/BoardPhysics';
import { LINEUP_Z, type WaveField } from '../waves/WaveField';
import type { PlayerController } from './PlayerController';

const FAR_INSIDE_LINEUP = 110;
const SECONDS_TO_START_PADDLING = 5.2;

function paddlingPrompt(player: PlayerController, board: BoardPhysics, waves: WaveField): string {
  if (player.canStand) return 'Space to stand up';
  const { x, z } = board.position;
  if (waves.waveAt(x, z) && board.tel.rel > 0.05) return 'Keep paddling, hold Shift to sprint';
  if (z > LINEUP_Z + FAR_INSIDE_LINEUP) return 'W to paddle. R for the line-up, B for the beach';
  const incoming = player.incoming();
  if (!incoming) return 'Wait for the next set';
  if (incoming.eta < SECONDS_TO_START_PADDLING) return 'Hold W to paddle';
  return `Wave coming, ${incoming.eta.toFixed(0)} seconds`;
}

export function seaPrompt(player: PlayerController, board: BoardPhysics, waves: WaveField): string {
  switch (player.state) {
    case 'WIPEOUT':
      return 'Held under by the wave';
    case 'SWIMMING':
      return 'Swimming back to the board';
    case 'BOATING':
      return player.boat.canJumpOff ? 'Space to jump in here' : 'Sailing out to the waves';
    case 'AIRBORNE':
      return 'A / D to spin, hold Q or E to grab';
    case 'PADDLING':
      return paddlingPrompt(player, board, waves);
    case 'RIDING':
      if (player.isInWhitewater) return 'Hold Shift to stay up in the whitewater';
      return player.onLip && !player.inBarrel ? 'Space to launch' : '';
    default:
      return '';
  }
}
