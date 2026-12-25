interface RadioGroupOptions<T extends string> {
  className: string;
  label: string;
  ids: T[];
  selected: T;
  text: (id: T) => string;
  swatch?: (id: T) => string[];
  onSelect: (id: T) => void;
}

export function createElement<K extends keyof HTMLElementTagNameMap>(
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

export function createWordmark(tag: 'div' | 'h1'): HTMLElement {
  return createElement(tag, { class: 'wordmark' }, 'Ocean', createElement('br'), 'Rider');
}

export function createNote(text: string): HTMLElement {
  return createElement('p', { class: 'note' }, text);
}

export function createSection(title: string, ...children: Node[]): HTMLElement {
  return createElement('section', {}, createElement('h3', {}, title), ...children);
}

export function createRadioGroup<T extends string>(options: RadioGroupOptions<T>): HTMLElement {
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
