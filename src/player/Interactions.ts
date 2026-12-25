import { Vector3 } from 'three';
import type { People } from '../people/People';
import type { FigureKind, Role } from '../people/Role';
import type { Service, Treat } from '../world/places';
import { SERVICES } from '../world/townLayout';
import type { PlayerController } from './PlayerController';

export interface InteractionEvents {
  sail(x: number): void;
  nextBoard(): void;
  tell(text: string): void;
}

export interface Speaker {
  name: string;
  text: string;
  head: Vector3;
}

interface Option {
  distance: number;
  prompt: string;
  run(): void;
}

interface Conversation {
  role: Role;
  line: number;
  timeLeft: number;
}

const REACH = { service: 1.7, person: 2.4, tableService: 16, conversation: 4.5 };
const SERVICE_PRIORITY = 0.6;
const SECONDS_PER_LINE = 6;
const SECONDS_WITH_TREAT = 90;
const HEAD_HEIGHT: Partial<Record<FigureKind, number>> = {
  beanBag: 1.2,
  sunbed: 1.15,
  log: 1.45,
  chair: 1.5,
  swing: 1.5,
};
const STANDING_HEAD_HEIGHT = 1.92;
const TREAT_NAMES: Record<Treat, string> = {
  coconut: 'a young coconut',
  coffee: 'a coffee',
  juice: 'an orange juice',
  gelato: 'a gelato',
};

function nearestService(x: number, z: number, reach: number): { service: Service; distance: number } | null {
  let nearest: { service: Service; distance: number } | null = null;
  for (const service of SERVICES) {
    const distance = Math.hypot(service.x - x, service.z - z);
    if (distance < (nearest?.distance ?? reach)) nearest = { service, distance };
  }
  return nearest;
}

export class Interactions {
  treat: Treat | null = null;
  private treatTimeLeft = 0;
  private conversation: Conversation | null = null;
  private option: Option | null = null;
  private readonly head = new Vector3();

  constructor(
    private readonly player: PlayerController,
    private readonly people: People,
    private readonly events: InteractionEvents,
  ) {}

  get prompt(): string {
    const { walk } = this.player;
    if (this.option) return this.option.prompt;
    if (walk.seat) return 'Enjoy the view. W to get up';
    return walk.isNearPlantedBoard ? 'F to pick up your board' : '';
  }

  get speaker(): Speaker | null {
    if (!this.conversation) return null;
    const { line, role } = this.conversation;
    const { name, lines } = role.voice!;
    const height = (HEAD_HEIGHT[role.figure] ?? STANDING_HEAD_HEIGHT) * role.look.scale;
    this.head.copy(role.position);
    this.head.y += height;
    return { name, text: lines[line], head: this.head };
  }

  update(dt: number, wantsToInteract: boolean, wantsToMoveBoard: boolean): void {
    this.enjoyTreat(dt);
    this.continueConversation(dt);
    if (this.player.state !== 'WALKING') {
      this.option = null;
      return;
    }
    this.option = this.findOption();
    if (wantsToInteract) this.option?.run();
    if (wantsToMoveBoard) this.moveBoard();
  }

  stop(): void {
    this.treat = null;
    this.option = null;
    this.endConversation();
  }

  private enjoyTreat(dt: number): void {
    if (!this.treat) return;
    this.treatTimeLeft -= dt;
    if (this.treatTimeLeft <= 0 || this.player.state !== 'WALKING') this.treat = null;
  }

  private continueConversation(dt: number): void {
    if (!this.conversation) return;
    const { walk } = this.player;
    const { position } = this.conversation.role;
    this.conversation.timeLeft -= dt;
    const distance = Math.hypot(position.x - walk.position.x, position.z - walk.position.z);
    const hasLeft = distance > REACH.conversation || this.player.state !== 'WALKING';
    if (hasLeft || this.conversation.timeLeft <= 0) this.endConversation();
  }

  private endConversation(): void {
    if (this.conversation) this.conversation.role.attention!.listener = null;
    this.conversation = null;
  }

  private findOption(): Option | null {
    const { seat } = this.player.walk;
    const options = seat ? [this.orderAtTable(), this.talk()] : this.optionsOnFoot();
    const available = options.filter((option) => option !== null);
    available.sort((first, second) => first.distance - second.distance);
    return available[0] ?? null;
  }

  private optionsOnFoot(): (Option | null)[] {
    return [this.useService(), this.talk(), this.sitDown(), this.boardJukung()];
  }

  private useService(): Option | null {
    const { x, z } = this.player.walk.position;
    const found = nearestService(x, z, REACH.service);
    if (!found) return null;
    const { distance, service } = found;
    const { offer } = service;
    if (offer === 'board') {
      const prompt = 'E to try another surfboard';
      return { distance: distance * SERVICE_PRIORITY, prompt, run: () => this.events.nextBoard() };
    }
    if (this.treat === offer) return null;
    return { ...this.order(offer, service.name), distance: distance * SERVICE_PRIORITY };
  }

  private orderAtTable(): Option | null {
    const { seat } = this.player.walk;
    if (seat?.posture !== 'chair' || this.treat) return null;
    const found = nearestService(seat.x, seat.z, REACH.tableService);
    if (!found || found.service.offer === 'board') return null;
    return this.order(found.service.offer, found.service.name);
  }

  private order(treat: Treat, place: string): Option {
    return {
      distance: 0,
      prompt: `E to order ${TREAT_NAMES[treat]} at ${place}`,
      run: () => {
        this.treat = treat;
        this.treatTimeLeft = SECONDS_WITH_TREAT;
        this.events.tell(`Enjoy your ${TREAT_NAMES[treat].replace(/^an? /, '')}`);
      },
    };
  }

  private talk(): Option | null {
    const { x, z } = this.player.walk.position;
    const role = this.people.nearestSpeaker(x, z, REACH.person);
    if (!role) return null;
    const distance = Math.hypot(role.position.x - x, role.position.z - z);
    const isTalking = this.conversation?.role === role;
    const prompt = isTalking ? 'E to keep talking' : `E to talk to ${role.voice!.name}`;
    return { distance, prompt, run: () => this.speakWith(role) };
  }

  private speakWith(role: Role): void {
    const isTalking = this.conversation?.role === role;
    const line = isTalking ? (this.conversation!.line + 1) % role.voice!.lines.length : 0;
    if (!isTalking) this.endConversation();
    role.attention!.listener = this.player.walk.position;
    this.conversation = { role, line, timeLeft: SECONDS_PER_LINE };
  }

  private sitDown(): Option | null {
    const { walk } = this.player;
    const seat = walk.nearbySeat();
    if (!seat) return null;
    const distance = Math.hypot(seat.x - walk.position.x, seat.z - walk.position.z);
    return { distance, prompt: 'E to sit down and relax', run: () => walk.sit(seat) };
  }

  private boardJukung(): Option | null {
    const { boat, walk } = this.player;
    const jukung = boat.nearbyBoat(walk.position);
    if (!jukung) return null;
    const distance = Math.hypot(jukung.x - walk.position.x, jukung.z - walk.position.z);
    return { distance, prompt: 'E to sail out to the waves', run: () => this.events.sail(jukung.x) };
  }

  private moveBoard(): void {
    const { walk } = this.player;
    if (walk.seat) return;
    if (walk.hasBoard) walk.putDownBoard();
    else if (walk.isNearPlantedBoard) walk.pickUpBoard();
    else this.events.tell('Your board is where you left it. R takes you to the waves with it');
  }
}
