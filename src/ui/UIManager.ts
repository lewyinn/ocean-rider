import { CAMERA_LABEL, type CameraMode } from '../camera/CameraController';
import { BOARD_IDS, BOARDS, SHIRT_CHOICES, shirtDesign, SHORTS, SHORTS_IDS } from '../core/gear';
import { QUALITY, saveSettings, type QualityId, type Settings } from '../core/Settings';
import type { GameMode, HighScore, RideSummary, ScoreManager } from '../scoring/ScoreManager';
import { WEATHER, type WeatherId } from '../world/WeatherSystem';

type RangeKey = 'master' | 'ocean' | 'effects' | 'ambience' | 'assist' | 'sensitivity' | 'shake';
type ToggleKey = 'adaptive' | 'shadows' | 'fps';

interface UIActions {
  start(mode: GameMode): void;
  resume(): void;
  quit(): void;
  restart(): void;
  settings(settings: Settings, changed: keyof Settings): void;
}

interface HudFrame {
  score: number;
  multiplier: number;
  comboLeft: number;
  speed: number;
  balance: number;
  standing: boolean;
  stamina: number;
  paddling: boolean;
  waveHeight: number;
  rideTime: number;
  maneuver: string | null;
  prompt: string;
  status: string;
  statusSub: string;
  fps: number;
  resolution: string;
}

interface RadioGroupOptions<T extends string> {
  className: string;
  label: string;
  ids: T[];
  selected: T;
  text: (id: T) => string;
  swatch?: (id: T) => string[];
  onSelect: (id: T) => void;
}

const MODES: Record<GameMode, { title: string; blurb: string }> = {
  free: { title: 'Free Surf', blurb: 'Roam the coast. No clock, no wave limit.' },
  session: { title: 'Five-Wave Heat', blurb: 'Five waves. Your best two rides count.' },
  time: { title: 'Time Attack', blurb: 'Three minutes. Every ride adds to the total.' },
};

const CONTROLS: [string, string][] = [
  ['W', 'Paddle, faster when you head out to sea. Standing: weight forward'],
  ['S', 'Slow down. Standing: weight back'],
  ['A / D', 'Lean and steer'],
  ['Space', 'Stand up. Off the lip: launch'],
  ['W + Shift', 'Sprint paddle, uses stamina'],
  ['Shift', 'Standing: hold to crouch and tuck into the barrel. Press and release in rhythm to pump for speed'],
  ['Q', 'Commit to a cutback. In the air: hold for an indy grab'],
  ['E', 'Commit to a snap. In the air: hold for a melon grab'],
  ['A / D in the air', 'Spin. Let go to line up the landing'],
  ['On the beach', 'W and S walk, A and D turn, Shift runs, E sits down or boards a jukung. Run into the sea to surf'],
  ['C', 'Change camera'],
  ['R', 'Go to the nearest line-up'],
  ['Mouse', 'Look around. The view drifts back behind you when the mouse rests'],
  ['Wheel', 'Camera distance'],
  ['Esc', 'Pause'],
];

const KEY_HINTS: [keys: string[], action: string][] = [
  [['W'], 'paddle'],
  [['Space'], 'stand up, launch'],
  [['A', 'D'], 'turn, spin'],
  [['Shift'], 'pump'],
  [['Q', 'E'], 'cutback, snap'],
  [['Mouse'], 'look'],
  [['R'], 'line-up'],
];
const KEY_HINT_SECONDS = 11;
const BARE_SKIN = '#b98a68';

const CATCH_A_WAVE_HELP =
  'Catching a wave: wait for the swell to come up behind you, hold W when the prompt appears, ' +
  'and press Space as the wave lifts you. A little early is fine. ' +
  'Then turn along the face with A or D and stay ahead of the breaking section.';

const MAX_FEED_ITEMS = 2;

function createElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    applyProp(element, name, value);
  }
  element.append(...children.filter((child) => !!child));
  return element;
}

function applyProp(element: HTMLElement, name: string, value: unknown): void {
  if (name.startsWith('on')) element.addEventListener(name.slice(2), value as EventListener);
  else if (name === 'class') element.className = value as string;
  else if (value !== false && value !== undefined) element.setAttribute(name, String(value));
}

function formatNumber(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

function formatPercent(value: number): string {
  return `${Math.round(value * 100)}`;
}

function createWordmark(tag: 'div' | 'h1'): HTMLElement {
  return createElement(tag, { class: 'wordmark' }, 'Ocean', createElement('br'), 'Rider');
}

function createNote(text: string): HTMLElement {
  return createElement('p', { class: 'note' }, text);
}

function createSection(title: string, ...children: Node[]): HTMLElement {
  return createElement('section', {}, createElement('h3', {}, title), ...children);
}

function createRadioGroup<T extends string>(options: RadioGroupOptions<T>): HTMLElement {
  const { className, label, ids, selected, text, swatch, onSelect } = options;
  const group = createElement('div', { class: className, role: 'radiogroup', 'aria-label': label });
  const select = (event: Event, id: T): void => {
    group.querySelectorAll('button').forEach((button) => {
      button.setAttribute('aria-checked', String(button === event.currentTarget));
    });
    onSelect(id);
  };
  for (const id of ids) {
    const props = {
      role: 'radio',
      'aria-checked': selected === id,
      onclick: (event: Event) => select(event, id),
    };
    const button = createElement('button', props, text(id));
    if (swatch) button.prepend(createSwatch(swatch(id)));
    group.append(button);
  }
  return group;
}

function createSwatch(colors: string[]): HTMLElement {
  const bars = colors.map((color) => {
    const bar = createElement('i');
    bar.style.background = color;
    return bar;
  });
  return createElement('span', { class: 'swatch', 'aria-hidden': 'true' }, ...bars);
}

function createScoreTable(title: string, scores: HighScore[]): HTMLElement {
  if (!scores.length) return createSection(title, createNote('Nothing here yet.'));
  const rows = scores.map((entry) =>
    createElement(
      'li',
      {},
      createElement('b', {}, formatNumber(entry.score)),
      createElement('span', {}, entry.detail),
      createElement('time', {}, entry.date),
    ),
  );
  return createSection(title, createElement('ol', { class: 'scores' }, ...rows));
}

function createKeyHints(): HTMLElement {
  const hints = KEY_HINTS.map(([keys, action]) => {
    const caps = keys.map((key) => createElement('kbd', {}, key));
    return createElement('span', {}, ...caps, action);
  });
  return createElement('div', { class: 'hints' }, ...hints);
}

function describeRide(ride: RideSummary): string {
  if (ride.maneuvers.length) return [...new Set(ride.maneuvers)].join(', ');
  return ride.completed ? 'Clean ride' : 'Wiped out';
}

function createRideRow(ride: RideSummary, index: number, counts: boolean): HTMLElement {
  const durationAndSpeed = `${ride.duration.toFixed(0)} s, ${(ride.topSpeed * 3.6).toFixed(0)} km/h`;
  return createElement(
    'li',
    { class: counts ? 'counts' : '' },
    createElement('span', {}, `Wave ${index + 1}`),
    createElement('b', {}, formatNumber(ride.score)),
    createElement('span', {}, durationAndSpeed),
    createElement('span', {}, describeRide(ride)),
  );
}

function createRideList(mode: GameMode, rides: RideSummary[]): HTMLElement {
  if (!rides.length) return createNote('No waves ridden this time.');
  const best = [...rides].sort((a, b) => b.score - a.score);
  const rows = rides.map((ride, index) => {
    const counts = mode === 'session' && best.indexOf(ride) < 2;
    return createRideRow(ride, index, counts);
  });
  return createElement('ol', { class: 'rides' }, ...rows);
}

export class UIManager {
  private readonly screen = createElement('div', { class: 'screen' });
  private readonly hud = createElement('div', { class: 'hud', hidden: true, 'aria-hidden': 'true' });
  private readonly loader: HTMLElement;
  private readonly loadBar = createElement('i');
  private readonly loadText = createElement('p', {}, 'Reading the swell');
  private readonly feed = createElement('div', { class: 'feed' });
  private readonly liveRegion = createElement('div', { class: 'sr', role: 'status', 'aria-live': 'polite' });
  private readonly comboBar = createElement('i');
  private readonly balanceBar = createElement('i');
  private readonly balance = createElement('div', { class: 'meter' }, this.balanceBar);
  private readonly staminaBar = createElement('i');
  private readonly stamina = createElement('div', { class: 'meter stamina' }, this.staminaBar);
  private readonly hudFields: Record<string, HTMLElement> = {};
  private shownText: Record<string, string> = {};
  private readonly keyHints = createKeyHints();
  private keyHintTimer = 0;
  private toastTimer = 0;
  private loaderTimer = 0;

  constructor(
    root: HTMLElement,
    private readonly settings: Settings,
    private readonly scores: ScoreManager,
    private readonly actions: UIActions,
  ) {
    this.loader = this.createLoader();
    this.buildHud();
    root.append(this.hud, this.screen, this.loader, this.liveRegion);
    this.screen.hidden = true;
  }

  static time(seconds: number): string {
    const minutes = Math.floor(seconds / 60);
    return `${minutes}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  }

  progress(fraction: number): void {
    this.loadBar.style.transform = `scaleX(${fraction})`;
  }

  loadLabel(text: string): void {
    this.loadText.textContent = text;
  }

  fail(message: string): void {
    clearTimeout(this.loaderTimer);
    this.loader.classList.remove('done');
    this.loader.hidden = false;
    this.loadText.textContent = message;
    this.loadText.classList.add('error');
  }

  ready(): void {
    this.loader.classList.add('done');
    this.loaderTimer = window.setTimeout(() => {
      this.loader.hidden = true;
    }, 900);
  }

  hideScreen(): void {
    this.screen.hidden = true;
    this.screen.replaceChildren();
    (document.activeElement as HTMLElement | null)?.blur();
  }

  showHud(visible: boolean): void {
    this.hud.hidden = !visible;
    if (visible) {
      this.feed.replaceChildren();
      this.shownText = {};
    }
  }

  menu(): void {
    this.show('menu', createWordmark('h1'), this.createMainNavigation(), this.createForecast());
  }

  pause(): void {
    const reopenPause = () => this.pause();
    this.show(
      'pause',
      createElement('h2', {}, 'Paused'),
      createElement(
        'nav',
        { class: 'list' },
        this.createPauseItem('Resume', this.actions.resume, true),
        this.createPauseItem('Board & Clothes', () => this.gearScreen(reopenPause)),
        this.createPauseItem('Settings', () => this.settingsScreen(reopenPause)),
        this.createPauseItem('Controls', () => this.controls(reopenPause)),
        this.createPauseItem('Restart', this.actions.restart),
        this.createPauseItem('Leave the water', this.actions.quit),
      ),
    );
  }

  results(mode: GameMode, total: number, rides: RideSummary[], rank: number): void {
    this.show(
      'results',
      createElement('p', { class: 'kicker' }, rank === 1 ? 'New personal best' : MODES[mode].title),
      createElement('h2', { class: 'total' }, formatNumber(total)),
      createRideList(mode, rides),
      createElement(
        'nav',
        { class: 'minor' },
        createElement('button', { onclick: this.actions.restart, 'data-focus': '' }, 'Surf again'),
        createElement('button', { onclick: this.actions.quit }, 'Main menu'),
      ),
    );
  }

  frame(data: HudFrame): void {
    this.setText('score', formatNumber(data.score));
    this.setText('mult', data.multiplier > 1 ? `×${data.multiplier.toFixed(1)}` : '');
    this.comboBar.style.transform = `scaleX(${Math.max(0, data.comboLeft / 5).toFixed(3)})`;
    this.setText('speed', (data.speed * 3.6).toFixed(0));
    this.setText('height', data.waveHeight > 0 ? `${data.waveHeight.toFixed(1)} m` : 'flat');
    this.setText('ride', `${data.rideTime.toFixed(1)} s`);
    this.setText('man', data.maneuver ?? '');
    this.setText('prompt', data.prompt);
    this.setText('status', data.status);
    this.setText('statusSub', data.statusSub);
    this.balance.classList.toggle('on', data.standing);
    this.balance.classList.toggle('low', data.balance < 0.35);
    this.balanceBar.style.transform = `scaleX(${data.balance.toFixed(3)})`;
    this.stamina.classList.toggle('on', data.paddling && data.stamina < 0.995);
    this.stamina.classList.toggle('low', data.stamina < 0.25);
    this.staminaBar.style.transform = `scaleX(${data.stamina.toFixed(3)})`;
    this.setText('fps', this.settings.fps ? `${data.fps.toFixed(0)} FPS ${data.resolution}` : '');
  }

  maneuver(name: string, points: number, detail: string): void {
    const trick = createElement(
      'div',
      { class: 'trick' },
      createElement('b', {}, name),
      createElement('span', {}, `+${formatNumber(points)}`),
      createElement('small', {}, detail),
    );
    this.feed.append(trick);
    while (this.feed.children.length > MAX_FEED_ITEMS) {
      this.feed.firstChild!.remove();
    }
    setTimeout(() => trick.remove(), 2600);
    this.liveRegion.textContent = `${name}, ${points} points`;
  }

  toast(text: string, durationMs = 2600): void {
    this.setText('toast', text);
    this.hudFields.toast.classList.add('on');
    this.liveRegion.textContent = text;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.hideToast(), durationMs);
  }

  showKeyHints(): void {
    this.keyHints.classList.add('on');
    clearTimeout(this.keyHintTimer);
    this.keyHintTimer = window.setTimeout(() => this.keyHints.classList.remove('on'), KEY_HINT_SECONDS * 1000);
  }

  camera(mode: CameraMode): void {
    this.toast(CAMERA_LABEL[mode], 1100);
  }

  private createLoader(): HTMLElement {
    return createElement(
      'div',
      { class: 'loader' },
      createWordmark('div'),
      createElement('div', { class: 'track' }, this.loadBar),
      this.loadText,
    );
  }

  private buildHud(): void {
    this.hud.append(
      this.keyHints,
      this.createSpeedPanel(),
      this.createScorePanel(),
      createElement(
        'div',
        { class: 'tr' },
        this.createHudField('status', 'mid'),
        this.createHudField('statusSub', 'small'),
      ),
      createElement(
        'div',
        { class: 'bc' },
        this.feed,
        this.createHudField('man', 'man'),
        createElement('div', { class: 'meters' }, this.balance, this.stamina),
        this.createHudField('prompt', 'prompt'),
      ),
      this.createHudField('fps', 'fps'),
      this.createHudField('toast', 'toast'),
    );
  }

  private createSpeedPanel(): HTMLElement {
    return createElement(
      'div',
      { class: 'bl' },
      createElement(
        'div',
        { class: 'facts' },
        this.createLabelledField('Wave', 'height'),
        this.createLabelledField('Ride', 'ride'),
      ),
      this.createHudField('speed', 'big'),
      createElement('span', { class: 'unit' }, 'km/h'),
    );
  }

  private createScorePanel(): HTMLElement {
    const comboTrack = createElement('div', { class: 'thin' }, this.comboBar);
    return createElement(
      'div',
      { class: 'br' },
      createElement('div', { class: 'combo' }, comboTrack, this.createHudField('mult', 'mult')),
      this.createHudField('score', 'big'),
    );
  }

  private createHudField(name: string, className: string): HTMLElement {
    const field = createElement('span', { class: className });
    this.hudFields[name] = field;
    return field;
  }

  private createLabelledField(label: string, name: string): HTMLElement {
    return createElement(
      'div',
      {},
      createElement('span', { class: 'small' }, `${label} `),
      this.createHudField(name, 'fact'),
    );
  }

  private show(className: string, ...children: Node[]): void {
    this.screen.className = `screen ${className}`;
    this.screen.replaceChildren(...children);
    this.screen.hidden = false;
    this.screen.querySelector<HTMLElement>('[data-focus]')?.focus({ preventScroll: true });
  }

  private createMainNavigation(): HTMLElement {
    const reopenMenu = () => this.menu();
    const modeButtons = (Object.keys(MODES) as GameMode[]).map((mode, index) =>
      this.createModeButton(mode, index === 0),
    );
    return createElement(
      'nav',
      { class: 'list' },
      ...modeButtons,
      createElement(
        'div',
        { class: 'minor' },
        createElement('button', { onclick: () => this.gearScreen(reopenMenu) }, 'Board & Clothes'),
        createElement('button', { onclick: () => this.scoresScreen() }, 'High Scores'),
        createElement('button', { onclick: () => this.controls(reopenMenu) }, 'Controls'),
        createElement('button', { onclick: () => this.settingsScreen(reopenMenu) }, 'Settings'),
      ),
    );
  }

  private createModeButton(mode: GameMode, focused: boolean): HTMLElement {
    const { title, blurb } = MODES[mode];
    return createElement(
      'button',
      { class: 'item', onclick: () => this.actions.start(mode), 'data-focus': focused ? '' : undefined },
      createElement('b', {}, title),
      createElement('span', {}, blurb),
    );
  }

  private createForecast(): HTMLElement {
    const note = createNote(WEATHER[this.settings.weather].blurb);
    const conditions = createRadioGroup({
      className: 'conditions',
      label: 'Conditions',
      ids: Object.keys(WEATHER) as WeatherId[],
      selected: this.settings.weather,
      text: (id) => WEATHER[id].label,
      onSelect: (id) => {
        note.textContent = WEATHER[id].blurb;
        this.changeSetting('weather', id);
      },
    });
    return createElement('div', { class: 'forecast' }, conditions, note);
  }

  private createPauseItem(label: string, onClick: () => void, focused = false): HTMLElement {
    return createElement(
      'button',
      { class: 'item', onclick: onClick, 'data-focus': focused ? '' : undefined },
      createElement('b', {}, label),
    );
  }

  private createBackButton(onClick: () => void): HTMLElement {
    return createElement('button', { class: 'back', onclick: onClick, 'data-focus': '' }, 'Back');
  }

  private controls(back: () => void): void {
    const rows = CONTROLS.flatMap(([key, description]) => [
      createElement('dt', {}, key),
      createElement('dd', {}, description),
    ]);
    this.show(
      'sheet',
      createElement('h2', {}, 'Controls'),
      createElement('dl', { class: 'keys' }, ...rows),
      createElement('p', { class: 'note wide' }, CATCH_A_WAVE_HELP),
      this.createBackButton(back),
    );
  }

  private gearScreen(back: () => void): void {
    this.show(
      'sheet',
      createElement('h2', {}, 'Board & Clothes'),
      this.createBoardSection(),
      this.createShirtSection(),
      this.createShortsSection(),
      this.createBackButton(back),
    );
  }

  private createBoardSection(): HTMLElement {
    const note = createNote(BOARDS[this.settings.board].blurb);
    const boards = createRadioGroup({
      className: 'gear',
      label: 'Board',
      ids: BOARD_IDS,
      selected: this.settings.board,
      text: (id) => BOARDS[id].label,
      swatch: (id) => [BOARDS[id].paint.band, BOARDS[id].paint.accent, BOARDS[id].paint.base],
      onSelect: (id) => {
        note.textContent = BOARDS[id].blurb;
        this.changeSetting('board', id);
      },
    });
    return createSection('Board', boards, note);
  }

  private createShirtSection(): HTMLElement {
    const shirts = createRadioGroup({
      className: 'gear',
      label: 'Shirt',
      ids: SHIRT_CHOICES,
      selected: this.settings.shirt,
      text: (id) => shirtDesign(id)?.label ?? 'No shirt',
      swatch: (id) => {
        const design = shirtDesign(id);
        return design ? [design.cloth, design.sun, design.sea] : [BARE_SKIN, BARE_SKIN, BARE_SKIN];
      },
      onSelect: (id) => this.changeSetting('shirt', id),
    });
    return createSection('Shirt', shirts);
  }

  private createShortsSection(): HTMLElement {
    const shorts = createRadioGroup({
      className: 'gear',
      label: 'Shorts',
      ids: SHORTS_IDS,
      selected: this.settings.shorts,
      text: (id) => SHORTS[id].label,
      swatch: (id) => [SHORTS[id].cloth, SHORTS[id].accent, SHORTS[id].stripe],
      onSelect: (id) => this.changeSetting('shorts', id),
    });
    return createSection('Shorts', shorts);
  }

  private settingsScreen(back: () => void): void {
    this.show(
      'sheet',
      createElement('h2', {}, 'Settings'),
      this.createGraphicsSection(),
      createSection(
        'Sound',
        this.createRange('Master', 'master'),
        this.createRange('Waves', 'ocean'),
        this.createRange('Board and splashes', 'effects'),
        this.createRange('Wind and birds', 'ambience'),
      ),
      createSection(
        'Riding',
        this.createRange('Line assist', 'assist'),
        this.createRange('Mouse sensitivity', 'sensitivity', 3),
        this.createRange('Camera shake', 'shake'),
      ),
      this.createBackButton(back),
    );
  }

  private createGraphicsSection(): HTMLElement {
    const qualityChoices = createRadioGroup({
      className: 'choices',
      label: 'Graphics quality',
      ids: Object.keys(QUALITY) as QualityId[],
      selected: this.settings.quality,
      text: (id) => QUALITY[id].label,
      onSelect: (id) => this.changeSetting('quality', id),
    });
    return createSection(
      'Graphics',
      createElement('div', { class: 'row' }, createElement('span', {}, 'Quality'), qualityChoices),
      this.createToggle('Shadows', 'shadows'),
      this.createToggle('Lower resolution to hold 60 FPS', 'adaptive'),
      this.createToggle('Show FPS', 'fps'),
    );
  }

  private createRange(label: string, key: RangeKey, max = 1): HTMLElement {
    const output = createElement('output', {}, formatPercent(this.settings[key]));
    const handleInput = (event: Event): void => {
      const value = Number((event.target as HTMLInputElement).value);
      output.textContent = formatPercent(value);
      this.changeSetting(key, value);
    };
    const input = createElement('input', {
      type: 'range',
      min: 0,
      max,
      step: 0.05,
      value: this.settings[key],
      oninput: handleInput,
    });
    return createElement('label', { class: 'row' }, createElement('span', {}, label), input, output);
  }

  private createToggle(label: string, key: ToggleKey): HTMLElement {
    const handleChange = (event: Event): void => {
      this.changeSetting(key, (event.target as HTMLInputElement).checked);
    };
    const input = createElement('input', { type: 'checkbox', role: 'switch', onchange: handleChange });
    input.checked = this.settings[key];
    return createElement('label', { class: 'row' }, createElement('span', {}, label), input);
  }

  private scoresScreen(): void {
    const { bests } = this.scores;
    this.show(
      'sheet',
      createElement('h2', {}, 'High Scores'),
      createScoreTable('Heat', bests.session),
      createScoreTable('Time Attack', bests.time),
      createScoreTable('Free Surf', bests.free),
      createScoreTable('Best single rides', bests.ride),
      this.createBackButton(() => this.menu()),
    );
  }

  private changeSetting<K extends keyof Settings>(key: K, value: Settings[K]): void {
    this.settings[key] = value;
    saveSettings(this.settings);
    this.actions.settings(this.settings, key);
  }

  private setText(name: string, text: string): void {
    if (this.shownText[name] === text) return;
    this.shownText[name] = text;
    this.hudFields[name].textContent = text;
  }

  private hideToast(): void {
    this.hudFields.toast.classList.remove('on');
    this.shownText.toast = '';
  }
}
