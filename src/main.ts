import './ui/style.css';
import { GameEngine } from './core/GameEngine';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const uiRoot = document.querySelector<HTMLElement>('#ui')!;

const WEBGL_MISSING =
  'Ocean Rider needs WebGL 2. Turn on hardware acceleration ' +
  'or try a current version of Chrome, Edge, Firefox or Safari.';
const LOAD_FAILED = 'The game files could not be loaded. Check the connection and reload the page.';

function showFatalMessage(message: string): void {
  uiRoot.innerHTML = '';
  const paragraph = document.createElement('p');
  paragraph.className = 'loader error';
  paragraph.textContent = message;
  uiRoot.append(paragraph);
}

function supportsWebGl2(): boolean {
  return !!document.createElement('canvas').getContext('webgl2');
}

async function boot(): Promise<void> {
  if (!supportsWebGl2()) {
    showFatalMessage(WEBGL_MISSING);
    return;
  }
  const engine = new GameEngine(canvas, uiRoot);
  if (import.meta.env.DEV) {
    (window as unknown as { game: GameEngine }).game = engine;
  }
  try {
    await engine.init();
    engine.run();
  } catch (error) {
    console.error(error);
    engine.ui.fail(LOAD_FAILED);
  }
  import.meta.hot?.dispose(() => engine.dispose());
}

void boot();
