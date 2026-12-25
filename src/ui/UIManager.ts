import { CAMERA_LABEL, type CameraMode } from '../camera/CameraController';
import { BOARD_IDS, BOARDS, SHIRT_CHOICES, shirtDesign, SHORTS, SHORTS_IDS } from '../core/gear';
import { QUALITY, saveSettings, type QualityId, type Settings } from '../core/Settings';
import { WEATHER, type WeatherId } from '../world/WeatherSystem';
import { createElement, createNote, createRadioGroup, createSection, createWordmark } from './elements';
import { Hud } from './Hud';

type RangeKey = 'master' | 'ocean' | 'effects' | 'ambience' | 'assist' | 'sensitivity' | 'shake';
type ToggleKey = 'adaptive' | 'shadows' | 'fps';

interface UIActions {
  start(): void;
  resume(): void;
  quit(): void;
  settings(settings: Settings, changed: keyof Settings): void;
}

const CONTROLS: Record<string, [key: string, action: string][]> = {
  'On the beach': [
    ['W / S', 'Walk forward, step back'],
    ['A / D', 'Turn'],
    ['Shift', 'Run'],
    ['E', 'Talk, sit down, order, try another board, or board a jukung'],
    ['F', 'Put the board down or pick it up'],
    ['R', 'Go straight to the waves. Or run into the sea with your board'],
  ],
  'In the water': [
    ['W', 'Paddle, faster when you head out to sea. Standing: weight forward'],
    ['S', 'Slow down. Standing: weight back'],
    ['A / D', 'Lean and steer. In the air: spin'],
    ['Space', 'Stand up. Off the lip: launch'],
    ['Shift', 'Sprint paddle. Standing: hold to crouch, or press in rhythm to pump for speed'],
    ['Q / E', 'Cutback and snap. In the air: hold to grab'],
    ['R', 'Go to the nearest line-up'],
    ['B', 'Go back to the beach'],
  ],
  Anywhere: [
    ['Mouse', 'Look around. The view drifts back behind you when the mouse rests'],
    ['Wheel', 'Camera distance'],
    ['C', 'Change camera'],
    ['Esc', 'Pause'],
  ],
};

const BARE_SKIN = '#b98a68';

const CATCH_A_WAVE_HELP =
  'Catching a wave: wait for the swell to come up behind you, hold W when the prompt appears, ' +
  'and press Space as the wave lifts you. A little early is fine. ' +
  'Then turn along the face with A or D and stay ahead of the breaking section.';

function formatPercent(value: number): string {
  return `${Math.round(value * 100)}`;
}

export class UIManager {
  readonly hud = new Hud();
  private readonly screen = createElement('div', { class: 'screen', hidden: true });
  private readonly loadBar = createElement('i');
  private readonly loadText = createElement('p', {}, 'Reading the swell');
  private readonly loader = this.createLoader();
  private loaderTimer = 0;

  constructor(
    root: HTMLElement,
    private readonly settings: Settings,
    private readonly actions: UIActions,
  ) {
    root.append(this.hud.element, this.screen, this.loader, this.hud.liveRegion);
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
        this.createItem('Resume', this.actions.resume, true),
        this.createItem('Board & Clothes', () => this.gearScreen(reopenPause)),
        this.createItem('Settings', () => this.settingsScreen(reopenPause)),
        this.createItem('Controls', () => this.controls(reopenPause)),
        this.createItem('Main menu', this.actions.quit),
      ),
    );
  }

  camera(mode: CameraMode): void {
    this.hud.toast(CAMERA_LABEL[mode], 1100);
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

  private show(className: string, ...children: Node[]): void {
    this.screen.className = `screen ${className}`;
    this.screen.replaceChildren(...children);
    this.screen.hidden = false;
    this.screen.querySelector<HTMLElement>('[data-focus]')?.focus({ preventScroll: true });
  }

  private createMainNavigation(): HTMLElement {
    const reopenMenu = () => this.menu();
    return createElement(
      'nav',
      { class: 'list' },
      this.createItem('Go to the beach', this.actions.start, true),
      createElement(
        'div',
        { class: 'minor' },
        createElement('button', { onclick: () => this.gearScreen(reopenMenu) }, 'Board & Clothes'),
        createElement('button', { onclick: () => this.controls(reopenMenu) }, 'Controls'),
        createElement('button', { onclick: () => this.settingsScreen(reopenMenu) }, 'Settings'),
      ),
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

  private createItem(label: string, onClick: () => void, focused = false): HTMLElement {
    const props = { class: 'item', onclick: onClick, 'data-focus': focused ? '' : undefined };
    return createElement('button', props, label);
  }

  private createBackButton(onClick: () => void): HTMLElement {
    return createElement('button', { class: 'back', onclick: onClick, 'data-focus': '' }, 'Back');
  }

  private controls(back: () => void): void {
    const sections = Object.entries(CONTROLS).map(([title, rows]) => {
      const terms = rows.flatMap(([key, action]) => [createElement('dt', {}, key), createElement('dd', {}, action)]);
      return createSection(title, createElement('dl', { class: 'keys' }, ...terms));
    });
    this.show(
      'sheet',
      createElement('h2', {}, 'Controls'),
      ...sections,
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
        this.createRange('Wind, birds and people', 'ambience'),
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

  private changeSetting<K extends keyof Settings>(key: K, value: Settings[K]): void {
    this.settings[key] = value;
    saveSettings(this.settings);
    this.actions.settings(this.settings, key);
  }
}
