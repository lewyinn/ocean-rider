import { createElement } from './elements';

export type Surroundings = 'sea' | 'beach';

export interface Speech {
  name: string;
  text: string;
  left: number;
  top: number;
}

export interface HudFrame {
  surroundings: Surroundings;
  speed: number;
  waveHeight: number;
  balance: number;
  isStanding: boolean;
  stamina: number;
  isPaddling: boolean;
  prompt: string;
  speech: Speech | null;
  performance: string;
}

type FieldName = 'speed' | 'height' | 'prompt' | 'performance' | 'toast' | 'speaker' | 'words';
type KeyHint = readonly [keys: readonly string[], action: string];

const KEY_HINTS: Record<Surroundings, readonly KeyHint[]> = {
  beach: [
    [['W'], 'walk'],
    [['A', 'D'], 'turn'],
    [['Shift'], 'run'],
    [['E'], 'talk, sit, order'],
    [['F'], 'put down the board'],
    [['R'], 'go to the waves'],
    [['Mouse'], 'look'],
  ],
  sea: [
    [['W'], 'paddle'],
    [['Space'], 'stand up, launch'],
    [['A', 'D'], 'turn, spin'],
    [['Shift'], 'sprint, pump'],
    [['Q', 'E'], 'cutback, snap'],
    [['R'], 'line-up'],
    [['B'], 'back to the beach'],
  ],
};
const KEY_HINT_SECONDS = 11;
const LOW_LEVEL = { balance: 0.35, stamina: 0.25 };

function createKeyHint([keys, action]: KeyHint): HTMLElement {
  const caps = keys.map((key) => createElement('kbd', {}, key));
  return createElement('span', {}, ...caps, action);
}

export class Hud {
  readonly element = createElement('div', { class: 'hud', hidden: true, 'aria-hidden': 'true' });
  readonly liveRegion = createElement('div', { class: 'sr', role: 'status', 'aria-live': 'polite' });
  private readonly fields: Record<FieldName, HTMLElement> = {
    speed: createElement('span', { class: 'big' }),
    height: createElement('span', { class: 'fact' }),
    prompt: createElement('span', { class: 'prompt' }),
    performance: createElement('span', { class: 'fps' }),
    toast: createElement('span', { class: 'toast' }),
    speaker: createElement('b'),
    words: createElement('span'),
  };
  private readonly shownText: Partial<Record<FieldName, string>> = {};
  private readonly keyHints = createElement('div', { class: 'hints' });
  private readonly speedPanel = this.createSpeedPanel();
  private readonly speechBubble = createElement('p', { class: 'speech' }, this.fields.speaker, this.fields.words);
  private readonly balanceBar = createElement('i');
  private readonly balance = createElement('div', { class: 'meter' }, this.balanceBar);
  private readonly staminaBar = createElement('i');
  private readonly stamina = createElement('div', { class: 'meter stamina' }, this.staminaBar);
  private keyHintTimer = 0;
  private toastTimer = 0;

  constructor() {
    const { performance, prompt, toast } = this.fields;
    const meters = createElement('div', { class: 'meters' }, this.balance, this.stamina);
    const centre = createElement('div', { class: 'bc' }, meters, prompt);
    this.element.append(this.keyHints, this.speedPanel, centre, performance, toast, this.speechBubble);
  }

  show(isVisible: boolean): void {
    this.element.hidden = !isVisible;
  }

  update(frame: HudFrame): void {
    this.speedPanel.classList.toggle('on', frame.surroundings === 'sea');
    this.setText('speed', (frame.speed * 3.6).toFixed(0));
    this.setText('height', frame.waveHeight > 0 ? `${frame.waveHeight.toFixed(1)} m` : 'flat');
    this.setText('prompt', frame.prompt);
    this.setText('performance', frame.performance);
    this.fillMeters(frame);
    this.showSpeech(frame.speech);
  }

  toast(text: string, durationMs = 2600): void {
    this.setText('toast', text);
    this.fields.toast.classList.add('on');
    this.liveRegion.textContent = text;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.fields.toast.classList.remove('on'), durationMs);
  }

  showKeyHints(surroundings: Surroundings): void {
    this.keyHints.replaceChildren(...KEY_HINTS[surroundings].map(createKeyHint));
    this.keyHints.classList.add('on');
    clearTimeout(this.keyHintTimer);
    this.keyHintTimer = window.setTimeout(() => this.keyHints.classList.remove('on'), KEY_HINT_SECONDS * 1000);
  }

  private createSpeedPanel(): HTMLElement {
    const wave = createElement('div', { class: 'facts' }, 'Wave ', this.fields.height);
    const unit = createElement('span', { class: 'unit' }, 'km/h');
    return createElement('div', { class: 'bl' }, wave, this.fields.speed, unit);
  }

  private fillMeters({ balance, isPaddling, isStanding, stamina }: HudFrame): void {
    this.balance.classList.toggle('on', isStanding);
    this.balance.classList.toggle('low', balance < LOW_LEVEL.balance);
    this.balanceBar.style.transform = `scaleX(${balance.toFixed(3)})`;
    this.stamina.classList.toggle('on', isPaddling && stamina < 0.995);
    this.stamina.classList.toggle('low', stamina < LOW_LEVEL.stamina);
    this.staminaBar.style.transform = `scaleX(${stamina.toFixed(3)})`;
  }

  private showSpeech(speech: Speech | null): void {
    this.speechBubble.classList.toggle('on', speech !== null);
    if (!speech) return;
    const isNew = this.shownText.words !== speech.text;
    this.setText('speaker', speech.name);
    this.setText('words', speech.text);
    if (isNew) this.liveRegion.textContent = `${speech.name}: ${speech.text}`;
    this.speechBubble.style.left = `${speech.left.toFixed(1)}px`;
    this.speechBubble.style.top = `${speech.top.toFixed(1)}px`;
  }

  private setText(name: FieldName, text: string): void {
    if (this.shownText[name] === text) return;
    this.shownText[name] = text;
    this.fields[name].textContent = text;
  }
}
