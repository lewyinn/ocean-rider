import {
  Matrix4,
  PCFShadowMap,
  PerspectiveCamera,
  Quaternion,
  Scene,
  Vector3,
  WebGLRenderer,
  type Object3D,
} from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { AudioManager } from '../audio/AudioManager';
import { CameraController, type CameraSubject } from '../camera/CameraController';
import { breeze } from '../character/clothMaterial';
import { FrameBlend } from '../character/FrameBlend';
import { HandheldMesh } from '../character/handheld';
import { Surfboard } from '../character/Surfboard';
import { SurferAnimator } from '../character/SurferAnimator';
import { prepareSurfer } from '../character/surferMaterials';
import { SurferRig } from '../character/SurferRig';
import { Footprints } from '../effects/Footprints';
import { ParticleSystem } from '../effects/ParticleSystem';
import { Wake, type WakeHull } from '../effects/Wake';
import { OceanRenderer } from '../ocean/OceanRenderer';
import { BODY_IDS, type BodyId } from '../people/looks';
import { People } from '../people/People';
import { simplifierReady } from '../people/simplify';
import { BoardPhysics, STEP } from '../physics/BoardPhysics';
import type { Landing } from '../player/AirTrick';
import type { Footfall } from '../player/BeachWalk';
import { TRIP_SECONDS } from '../player/BoatTrip';
import { Interactions } from '../player/Interactions';
import {
  noIntent,
  PlayerController,
  type Intent,
  type PlayerEvents,
  type PlayerState,
  type SplashKind,
} from '../player/PlayerController';
import { seaPrompt } from '../player/seaPrompt';
import { PostProcessing } from '../rendering/PostProcessing';
import type { Speech } from '../ui/Hud';
import { UIManager } from '../ui/UIManager';
import { LINEUP_Z, WaveField } from '../waves/WaveField';
import { EnvironmentManager } from '../world/EnvironmentManager';
import { COAST_REACH, shoreline } from '../world/terrainShape';
import { WeatherSystem } from '../world/WeatherSystem';
import { AssetLoader } from './AssetLoader';
import { FrameRate } from './FrameRate';
import { GameStateManager } from './GameStateManager';
import { BOARD_IDS, BOARDS, shirtDesign, SHORTS, type BoardDesign } from './gear';
import { InputManager } from './InputManager';
import { clamp } from './math';
import { loadSettings, QUALITY, saveSettings, type Settings } from './Settings';

type BoardPlace = 'water' | 'arm' | 'sand' | 'boat';

const BEACH_START = { x: 3, inland: 24, heading: Math.PI / 2 };
const BEACH_END = COAST_REACH - 40;
const SECONDS_TO_FIRST_WAVE = 4.2;
const SECONDS_TO_SETTLE_IN = 9;
const LINEUP_REACH = COAST_REACH - 200;
const FADE_SECONDS = 0.55;
const BLUR_START_SPEED = 9;
const MAX_FRAME_SECONDS = 1 / 20;
const MENU_WARMUP_SECONDS = 20;
const MENU_WARMUP_RATE = 30;
const HULL_FAR_ABOVE_WATER = 1e4;
const UNDERWATER_VIEW_DEPTH = 0.6;
const BOARD_BLEND_SECONDS: Record<BoardPlace, number> = { water: 0.28, arm: 0.6, sand: 0.7, boat: 0.01 };
const BOW_SPRAY = { slowest: 5, perSecond: 9, strength: 0.16, bow: 2.3 };
const SPLASHING_DEPTH = 0.03;
const SLOWEST_PRINT = 0.3;
const STEP_BACK: Partial<Record<PlayerState, number>> = { BOATING: 1.8, WIPEOUT: 2.1, SWIMMING: 1.6 };
const FOAM_SUN_TINT = 0.5;
const SHADOW_EXTENT = { sea: 11, beach: 26 };
const SECONDS_WITHOUT_PROMPT = 1;

function readGpuName(): string {
  const gl = document.createElement('canvas').getContext('webgl2');
  const debugInfo = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = gl && debugInfo ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)) : '';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return name;
}

export class GameEngine {
  readonly settings: Settings = loadSettings(readGpuName());
  readonly state = new GameStateManager();
  readonly waves = new WaveField();
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(58, 1, 0.15, 9000);
  readonly cameraCtl = new CameraController(this.camera, this.waves);
  readonly input: InputManager;
  readonly ui: UIManager;
  readonly assets = new AssetLoader();
  readonly audio = new AudioManager(this.assets);
  readonly env = new EnvironmentManager();
  player!: PlayerController;
  board!: BoardPhysics;
  weather!: WeatherSystem;
  ocean!: OceanRenderer;
  people!: People;

  private readonly post: PostProcessing;
  private readonly boatMesh = this.env.spots.createBoat();
  private readonly boardMesh = new Surfboard();
  private readonly treat = new HandheldMesh();
  private readonly hullMaskScale = new Matrix4();
  private readonly boardBlend = new FrameBlend();
  private boardPlace: BoardPlace = 'water';
  private readonly boardPosition = new Vector3();
  private readonly boardRotation = new Quaternion();
  private readonly footprints = new Footprints();
  private readonly waterLevel = (x: number, z: number) => this.waves.height(x, z);
  private particles!: ParticleSystem;
  private wake!: Wake;
  private localWake!: Wake;
  private rig!: SurferRig;
  private animator!: SurferAnimator;
  private interactions!: Interactions;

  private hasSeenSeaHints = false;
  private fadeLeft = -1;
  private afterFade: () => void = () => {};
  private fade = 0;
  private fadeTarget = 0;

  private clock = 0;
  private lastFrameTime = 0;
  private animationFrame = 0;
  private readonly frameRate = new FrameRate();

  private readonly headRotation = new Quaternion();
  private readonly sunColor = new Vector3();
  private readonly foamLight = new Vector3();
  private readonly skyLight = new Vector3();
  private readonly scratch = new Vector3();

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.assets.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.post = new PostProcessing(this.renderer);
    this.input = new InputManager(canvas);
    this.ui = new UIManager(uiRoot, this.settings, {
      start: () => this.start(),
      resume: () => this.resume(),
      quit: () => this.quit(),
      settings: (settings, changed) => this.applySettings(settings, changed),
    });
    this.bindInput();
    this.bindStateChanges();
    this.assets.onProgress = (fraction) => this.ui.progress(fraction * 0.92);
    this.bindWindow(canvas);
  }

  async init(): Promise<void> {
    const bodies = await this.loadWorld();
    this.board = new BoardPhysics(this.waves);
    this.player = new PlayerController(this.board, this.waves, this.createPlayerEvents());
    this.inviteLocals(bodies);
    this.applySettings(this.settings);
    this.waves.reset(0, LINEUP_Z, 3);
    this.player.reset(0, LINEUP_Z);
    this.showRider(false);
    this.warmUpMenuWaves();
    this.resize();
    await this.compileShadersBehindLoader();
    this.ui.progress(1);
    this.ui.ready();
    this.state.to('menu');
  }

  run(): void {
    this.lastFrameTime = performance.now();
    const loop = (now: number): void => {
      this.animationFrame = requestAnimationFrame(loop);
      this.frame(now);
    };
    this.animationFrame = requestAnimationFrame(loop);
  }

  dispose(): void {
    cancelAnimationFrame(this.animationFrame);
    window.removeEventListener('resize', this.resize);
    this.input.dispose();
    this.audio.dispose();
    this.particles.dispose();
    this.wake.dispose();
    this.localWake.dispose();
    this.people.dispose();
    this.footprints.dispose();
    this.boardMesh.dispose();
    this.rig.dispose();
    this.env.dispose();
    this.weather.dispose();
    this.ocean.dispose();
    this.post.dispose();
    this.board.dispose();
    this.renderer.dispose();
  }

  private bindInput(): void {
    this.input.onEscape = () => {
      if (this.state.is('playing')) this.state.to('paused');
      else if (this.state.is('paused')) this.state.to('playing');
    };
    this.input.onFocusLost = () => {
      this.state.to('paused');
    };
  }

  private bindStateChanges(): void {
    this.state.on((to, from) => {
      this.input.setEnabled(to === 'playing');
      this.audio.suspend(to === 'paused');
      this.ui.hud.show(to === 'playing');
      if (to === 'playing') this.ui.hideScreen();
      else if (to === 'paused') this.ui.pause();
      else if (to === 'menu') this.ui.menu();
      if (from === 'paused' && to === 'playing') this.lastFrameTime = performance.now();
    });
  }

  private bindWindow(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      cancelAnimationFrame(this.animationFrame);
      this.ui.fail('The graphics driver reset. Reload the page to continue.');
    });
    window.addEventListener('resize', this.resize);
  }

  private inviteLocals(bodies: Record<BodyId, Object3D>): void {
    const { player, scene } = this;
    this.people = new People(bodies, player.boat);
    player.walk.takenSeats = this.people.takenSeats;
    player.walk.bystanders = this.people.bystanders;
    this.interactions = new Interactions(player, this.people, {
      sail: (x) => this.boardBoat(x),
      nextBoard: () => this.tryNextBoard(),
      tell: (text) => this.ui.hud.toast(text),
    });
    scene.add(this.people.group);
  }

  private async loadWorld(): Promise<Record<BodyId, Object3D>> {
    const { assets, scene } = this;
    this.weather = new WeatherSystem(this.renderer, scene, assets);
    const [models, sand] = await Promise.all([
      Promise.all(BODY_IDS.map((id) => assets.model(id))),
      assets.texture('seabed_diff.webp', true),
      BoardPhysics.init(),
      simplifierReady,
      this.weather.set(this.settings.weather, this.waves, 0),
      this.env.build(this.renderer, assets),
    ]);
    this.ui.loadLabel('Waking up the town');
    this.ocean = new OceanRenderer(this.waves, this.weather.skyUniforms, sand);
    this.particles = new ParticleSystem(this.weather.sunDirection, this.foamLight, this.skyLight);
    this.createWakes();
    const bodies = {} as Record<BodyId, Object3D>;
    BODY_IDS.forEach((id, index) => (bodies[id] = models[index].scene));
    this.createRider(bodies.surfer);
    this.fillScene();
    return bodies;
  }

  private createRider(body: Object3D): void {
    const ownBody = clone(body);
    prepareSurfer(ownBody);
    this.rig = new SurferRig(ownBody);
    this.rig.group.add(this.treat);
    this.animator = new SurferAnimator(this.rig);
  }

  private createWakes(): void {
    const light = {
      uFoamLight: { value: this.foamLight },
      uSky: { value: this.skyLight },
      uFoam: this.ocean.uniforms.uFoamTex,
    };
    this.wake = new Wake(light);
    this.localWake = new Wake(light);
  }

  private fillScene(): void {
    this.scene.add(
      this.ocean.mesh,
      this.env.group,
      this.particles.group,
      this.footprints.mesh,
      this.wake.mesh,
      this.localWake.mesh,
      this.rig.group,
      this.boardMesh.group,
      this.boardMesh.leashMesh,
      this.boatMesh,
    );
  }

  private createPlayerEvents(): PlayerEvents {
    return {
      state: (from, to) => this.handlePlayerState(from, to),
      hint: (text) => this.ui.hud.toast(text),
      wipeout: (reason, energy) => this.handleWipeout(reason, energy),
      landing: (landing) => this.handleLanding(landing),
      splash: (strength, kind) => this.handleSplash(strength, kind),
      footstep: (footfall) => this.handleFootstep(footfall),
    };
  }

  private handlePlayerState(from: PlayerState, to: PlayerState): void {
    if (from === 'WALKING' || to === 'WALKING') this.updateShadowArea();
    if (to !== 'PADDLING' || from === 'READY' || this.hasSeenSeaHints) return;
    this.showSeaHints();
  }

  private showSeaHints(): void {
    this.hasSeenSeaHints = true;
    this.ui.hud.showKeyHints('sea');
  }

  private handleFootstep({ x, z, heading, foot, pace, waterDepth }: Footfall): void {
    if (waterDepth < SPLASHING_DEPTH) {
      this.audio.coast.footstep(pace);
      if (pace > SLOWEST_PRINT) this.leaveFootprint(x, z, heading, foot);
      return;
    }
    const { position, velocity } = this.player.walk;
    const strength = Math.min(0.4, 0.05 + pace * 0.06);
    this.particles.burst(this.scratch.copy(position).setY(0), strength, velocity);
    this.audio.play('small', strength * 0.8, 1.25);
  }

  private leaveFootprint(x: number, z: number, heading: number, foot: 1 | -1): void {
    this.footprints.add(x, z, heading, foot);
  }

  private handleWipeout(reason: string, energy: number): void {
    this.ui.hud.toast(reason);
    this.cameraCtl.addShake(1.1 * energy);
    this.audio.play('big', 0.9);
    this.particles.burst(this.board.position, 1.6 * energy, this.board.velocity);
  }

  private handleLanding({ strength }: Landing): void {
    const { board } = this;
    this.particles.burst(board.position, strength, board.velocity);
    this.audio.play('big', Math.min(1, strength));
    this.cameraCtl.addShake(strength * 0.7);
  }

  private handleSplash(strength: number, kind: SplashKind): void {
    const { board } = this;
    if (kind === 'paddle') {
      const handEntry = this.scratch.set(0, -0.05, 0.7).applyQuaternion(board.rotation).add(board.position);
      this.particles.burst(handEntry, strength * 0.35, board.velocity);
    } else if (kind === 'launch') {
      this.particles.burst(board.position, strength, board.velocity);
    }
    if (Math.random() < 0.5) this.audio.play('small', Math.min(0.7, strength * 0.5));
  }

  private warmUpMenuWaves(): void {
    for (let i = 0; i < MENU_WARMUP_SECONDS * MENU_WARMUP_RATE; i++) {
      this.waves.update(1 / MENU_WARMUP_RATE, 0, LINEUP_Z);
    }
  }

  private async compileShadersBehindLoader(): Promise<void> {
    this.frame(performance.now());
    await this.renderer.compileAsync(this.scene, this.camera);
  }

  private showRider(visible: boolean): void {
    this.rig.group.visible = visible;
    this.boardMesh.group.visible = visible;
    this.boardMesh.leashMesh.visible = visible;
  }

  private applySettings(settings: Settings, changed?: keyof Settings): void {
    const qualityChanged = changed === undefined || changed === 'quality';
    if (qualityChanged) this.applyQuality(settings);
    if (qualityChanged || changed === 'shadows') this.updateShadowArea();
    if (changed === 'adaptive') this.frameRate.reset();
    if (changed === 'weather') this.changeWeather(settings);
    if (changed === undefined || changed === 'board') this.takeBoard(BOARDS[settings.board]);
    if (changed === undefined || changed === 'shorts' || changed === 'shirt') {
      this.rig.dress(SHORTS[settings.shorts], shirtDesign(settings.shirt));
    }
    this.audio.setVolumes(settings);
    this.board.assist = settings.assist;
    this.waves.pacing = 0.4 + settings.assist;
    this.cameraCtl.sensitivity = settings.sensitivity;
    this.cameraCtl.shakeScale = settings.shake;
    this.resize();
  }

  private takeBoard(design: BoardDesign): void {
    const { halfLength, halfWidth } = design.shape;
    const standard = BOARDS.allround.shape;
    this.boardMesh.reshape(design);
    this.board.useBoard(design);
    this.player.walk.useBoard(halfLength);
    this.hullMaskScale.makeScale(standard.halfWidth / halfWidth, 1, standard.halfLength / halfLength);
  }

  private tryNextBoard(): void {
    const { settings } = this;
    settings.board = BOARD_IDS[(BOARD_IDS.indexOf(settings.board) + 1) % BOARD_IDS.length];
    this.applySettings(settings, 'board');
    saveSettings(settings);
    const { blurb, label } = BOARDS[settings.board];
    this.ui.hud.toast(`${label}. ${blurb}`, 4200);
  }

  private updateShadowArea(): void {
    const { quality, shadows } = this.settings;
    const extent = this.player.state === 'WALKING' ? SHADOW_EXTENT.beach : SHADOW_EXTENT.sea;
    this.weather.setShadow(shadows ? QUALITY[quality].shadow : 0, extent);
  }

  private applyQuality(settings: Settings): void {
    const quality = QUALITY[settings.quality];
    this.ocean.setResolution(...quality.ocean);
    this.ocean.setAnisotropy(quality.aniso);
    this.post.configure(quality.ssao, quality.bloom, quality.speedBlur);
    this.particles.setCapacity(quality.particles);
    this.env.vegetation.midDistance = quality.foliage;
    this.env.town.setDetailDistance(quality.foliage);
    this.env.grass.setPatchCount(quality.grassPatches);
    this.people.gather(quality.crowd);
    this.frameRate.reset();
  }

  private changeWeather(settings: Settings): void {
    void this.weather
      .set(settings.weather, this.waves, 4)
      .catch(() => this.ui.hud.toast('Those conditions could not be loaded'));
  }

  private readonly resize = (): void => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    if (!width || !height) return;
    const qualityRatio = QUALITY[this.settings.quality].pixelRatio;
    const deviceRatio = Math.max(1, window.devicePixelRatio);
    const wantedRatio = Math.min(qualityRatio, deviceRatio * Math.min(1, qualityRatio));
    const pixelRatio = wantedRatio * this.frameRate.resolutionScale;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.post.setSize(width * pixelRatio, height * pixelRatio);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  };

  private start(): void {
    this.input.capturePointer();
    void this.audio.start();
    this.fadeLeft = -1;
    this.hasSeenSeaHints = false;
    this.fadeInFromBlack();
    this.footprints.clear();
    this.showRider(true);
    this.standOnBeach(BEACH_START.x, BEACH_START.heading);
    this.state.to('playing');
    this.ui.hud.toast('The whole coast is yours');
    this.ui.hud.showKeyHints('beach');
  }

  private resume(): void {
    this.input.capturePointer();
    this.state.to('playing');
  }

  private quit(): void {
    this.state.to('menu');
    this.showRider(false);
    this.interactions.stop();
    this.waves.riding = false;
    this.clearWater();
    this.removeHullFromOcean();
    this.fadeInFromBlack();
  }

  private standOnBeach(x: number, heading: number): void {
    this.settle(x);
    this.player.standOnBeach(x, shoreline(x) + BEACH_START.inland, heading);
    this.arrive();
  }

  private lineUp(x: number): void {
    this.settle(x);
    this.player.reset(x, LINEUP_Z);
    this.arrive();
    if (!this.hasSeenSeaHints) this.showSeaHints();
  }

  private settle(x: number): void {
    this.interactions.stop();
    this.waves.riding = false;
    this.waves.reset(x, LINEUP_Z, SECONDS_TO_FIRST_WAVE);
    this.player.difficulty = 0.55 + 0.45 * this.weather.preset.difficulty;
    this.clearWater();
  }

  private arrive(): void {
    this.people.recast();
    this.animateRider(0);
    this.cameraCtl.snap(this.cameraSubject());
  }

  private clearWater(): void {
    this.particles.clear();
    this.wake.clear();
    this.localWake.clear();
  }

  private removeHullFromOcean(): void {
    const boardInverse = this.ocean.uniforms.uBoardInv.value as Matrix4;
    boardInverse.makeTranslation(0, HULL_FAR_ABOVE_WATER, 0);
  }

  private fadeInFromBlack(): void {
    this.fade = 1;
    this.fadeTarget = 0;
  }

  private goToWaves(): void {
    this.fadeOutThen(() => this.lineUp(clamp(this.bodyMotion().position.x, -LINEUP_REACH, LINEUP_REACH)));
  }

  private goToBeach(): void {
    if (this.player.state === 'WALKING') return;
    this.fadeOutThen(() => this.standOnBeach(clamp(this.bodyMotion().position.x, -BEACH_END, BEACH_END), 0));
  }

  private boardBoat(x: number): void {
    this.ui.hud.toast('The jukung takes you out to the waves', 2200);
    this.fadeOutThen(() => this.setSail(x));
  }

  private setSail(x: number): void {
    this.interactions.stop();
    this.waves.reset(x, LINEUP_Z, TRIP_SECONDS + SECONDS_TO_SETTLE_IN);
    this.player.setSail(x);
    this.wake.clear();
    this.arrive();
  }

  private fadeOutThen(action: () => void): void {
    if (this.isFading()) return;
    this.fadeLeft = FADE_SECONDS;
    this.fadeTarget = 1;
    this.afterFade = action;
  }

  private isFading(): boolean {
    return this.fadeLeft >= 0;
  }

  private advanceFade(dt: number): void {
    if (!this.isFading()) return;
    this.fadeLeft -= dt;
    if (this.isFading()) return;
    this.fadeLeft = -1;
    this.fadeTarget = 0;
    this.afterFade();
  }

  private isSurferOffBoard(): boolean {
    return this.player.state === 'WIPEOUT' || this.player.state === 'SWIMMING';
  }

  private boardHeading(): number {
    this.scratch.set(0, 0, 1).applyQuaternion(this.board.rotation);
    return Math.atan2(this.scratch.x, this.scratch.z);
  }

  private cameraSubject(): CameraSubject {
    const { player, board, rig } = this;
    const offBoard = this.isSurferOffBoard();
    const walking = player.state === 'WALKING';
    return {
      ...this.bodyMotion(),
      heading: walking ? player.walk.heading : this.boardHeading(),
      head: rig.headWorld,
      headRot: rig.headRotation(this.headRotation),
      riding: player.isRiding,
      inBarrel: player.inBarrel,
      underwater: offBoard && board.swimmerDepth() > UNDERWATER_VIEW_DEPTH,
      speed: offBoard ? 0 : board.tel.speed,
      intensity: this.rideIntensity(),
      seaward: this.isWaitingForWave() ? 1 : 0,
      stepBack: STEP_BACK[player.state],
      looseBoard: offBoard ? board.position : undefined,
    };
  }

  private bodyMotion(): { position: Vector3; velocity: Vector3 } {
    const { board, player } = this;
    if (player.state === 'WALKING') return player.walk;
    if (player.state === 'BOATING') return { position: player.boat.passenger, velocity: player.boat.velocity };
    if (this.isSurferOffBoard()) return { position: board.swimmer, velocity: board.swimmerVelocity };
    return board;
  }

  private rideIntensity(): number {
    if (!this.player.isRiding) return 0;
    const { speed, k } = this.board.tel;
    return Math.min(1, speed / 24 + (k > 5 ? 0.4 : 0));
  }

  private isWaitingForWave(): boolean {
    const { player } = this;
    const resting = player.state === 'PADDLING' && player.input.paddle < 0.15 && player.stateTime > 0.8;
    if (!resting) return false;
    const incoming = player.incoming();
    return !!incoming && incoming.distance > 14;
  }

  private readIntent(): Intent {
    const { input } = this;
    return {
      steer: input.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']),
      forward: input.held('KeyW', 'ArrowUp'),
      back: input.held('KeyS', 'ArrowDown'),
      shift: input.held('ShiftLeft', 'ShiftRight'),
      space: input.take('Space'),
      cutback: input.take('KeyQ'),
      snap: input.take('KeyE'),
      grab: this.heldGrab(),
    };
  }

  private heldGrab(): Intent['grab'] {
    if (this.input.held('KeyQ')) return 'indy';
    return this.input.held('KeyE') ? 'melon' : null;
  }

  private frame(now: number): void {
    const elapsed = Math.max(0, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;
    const dt = Math.min(elapsed, MAX_FRAME_SECONDS);
    const playing = this.state.is('playing');
    const inMenu = this.state.is('menu', 'loading');
    if (this.frameRate.measure(elapsed, this.settings.adaptive)) this.resize();
    if (this.state.is('paused')) {
      this.render(0);
      return;
    }
    this.clock += dt;
    if (inMenu) this.simulateMenu(dt);
    else if (dt > 0) this.simulate(dt, playing);
    if (inMenu) this.cameraCtl.updateMenu(dt, this.clock);
    else this.animateRider(dt);
    this.updateEffects(dt, inMenu);
    this.updateAudio(dt, inMenu);
    this.render(dt);
    if (playing) this.updateHud();
  }

  private simulateMenu(dt: number): void {
    this.waves.focusX = this.camera.position.x;
    this.waves.focusZ = this.camera.position.z;
    this.waves.update(dt, 0, LINEUP_Z);
  }

  private simulate(dt: number, playing: boolean): void {
    const isInControl = playing && !this.isFading();
    if (isInControl) this.handleShortcuts();
    this.interact(dt, isInControl);
    const intent = isInControl ? this.readIntent() : noIntent();
    const heldIntent: Intent = { ...intent, space: false, cutback: false, snap: false };
    const stepCount = Math.max(1, Math.ceil(dt / STEP - 1e-6));
    const stepSeconds = dt / stepCount;
    for (let i = 0; i < stepCount; i++) {
      this.stepSimulation(stepSeconds, i === 0 ? intent : heldIntent);
    }
    this.advanceFade(dt);
  }

  private handleShortcuts(): void {
    if (this.input.take('KeyC')) {
      this.ui.camera(this.cameraCtl.cycle());
      this.rig.setVisibleHead(this.cameraCtl.mode !== 'first');
    }
    if (this.input.take('KeyR')) this.goToWaves();
    if (this.input.take('KeyB')) this.goToBeach();
  }

  private interact(dt: number, isInControl: boolean): void {
    const isWalking = isInControl && this.player.state === 'WALKING';
    const wantsToMoveBoard = this.input.take('KeyF') && isWalking;
    this.interactions.update(dt, isWalking && this.input.take('KeyE'), wantsToMoveBoard);
  }

  private stepSimulation(dt: number, intent: Intent): void {
    const { board, player, waves } = this;
    const focus = this.isSurferOffBoard() ? board.swimmer : board.position;
    waves.focusX = focus.x;
    waves.focusZ = focus.z;
    waves.update(dt, focus.x, focus.z);
    player.step(dt, intent);
    board.step(player.input, dt);
  }

  private animateRider(dt: number): void {
    const { animator, board, boardMesh, interactions, rig, treat } = this;
    breeze.value.set(this.clock, Math.min(1, 0.15 + this.travelSpeed() / 14 + this.weather.wind / 40));
    animator.isHoldingCup = interactions.treat !== null;
    animator.update(dt, this.clock, this.player, board, board.position, board.rotation, board.swimmer);
    treat.show(interactions.treat);
    rig.holdInLeftHand(treat);
    this.placeBoardMesh(dt);
    rig.group.updateMatrixWorld(true);
    boardMesh.group.updateMatrixWorld(true);
    boardMesh.updateLeash(rig.ankleWorld, this.clock);
    const hullMask = this.ocean.uniforms.uBoardInv.value as Matrix4;
    hullMask.copy(boardMesh.group.matrixWorld).invert().premultiply(this.hullMaskScale);
    this.cameraCtl.update(dt, this.clock, this.cameraSubject(), this.input.consumeLook(), this.input.wheel);
    this.input.wheel = 0;
  }

  private placeBoardMesh(dt: number): void {
    const { boardBlend, boardMesh, boardPosition, boardRotation } = this;
    const place = this.findBoardPlace();
    if (place !== this.boardPlace) boardBlend.start(boardMesh.group, BOARD_BLEND_SECONDS[place]);
    this.boardPlace = place;
    this.locateBoard(place);
    boardBlend.apply(boardMesh.group, boardPosition, boardRotation, dt);
    boardMesh.leashMesh.visible = place === 'water';
  }

  private findBoardPlace(): BoardPlace {
    const { state, walk } = this.player;
    if (state === 'BOATING') return 'boat';
    if (state !== 'WALKING') return 'water';
    return walk.isBoardPlanted ? 'sand' : 'arm';
  }

  private locateBoard(place: BoardPlace): void {
    const { board, boardPosition, boardRotation, player } = this;
    if (place === 'arm') {
      this.rig.placeCarriedBoard(boardPosition, boardRotation, BOARDS[this.settings.board].shape.halfWidth);
      return;
    }
    const spots = {
      water: [board.position, board.rotation],
      sand: [player.walk.plantedPosition, player.walk.plantedRotation],
      boat: [player.boat.stowedBoard, player.boat.stowedRotation],
    } as const;
    const [position, rotation] = spots[place];
    boardPosition.copy(position);
    boardRotation.copy(rotation);
  }

  private placeBoat(dt: number, inMenu: boolean): void {
    const { boat } = this.player;
    this.boatMesh.visible = boat.isAfloat && !inMenu;
    if (!this.boatMesh.visible) return;
    this.boatMesh.position.copy(boat.position);
    this.boatMesh.quaternion.copy(boat.rotation);
    if (boat.speed < BOW_SPRAY.slowest || Math.random() > dt * BOW_SPRAY.perSecond) return;
    const bow = this.scratch.set(0, 0.1, BOW_SPRAY.bow).applyQuaternion(boat.rotation).add(boat.position);
    this.particles.burst(bow, BOW_SPRAY.strength, boat.velocity);
  }

  private wakeSource(): WakeHull | null {
    const { player } = this;
    if (player.state === 'BOATING') return player.boat;
    const isOnBoard = !this.isSurferOffBoard() && player.state !== 'WALKING';
    return isOnBoard ? this.board : null;
  }

  private updateEffects(dt: number, inMenu: boolean): void {
    const { board, camera, cameraCtl, particles, player, waves, weather } = this;
    this.placeBoat(dt, inMenu);
    this.wake.update(dt, waves, inMenu ? null : this.wakeSource());
    this.people.group.visible = !inMenu;
    if (!inMenu) this.updatePeople(dt);
    particles.wind = weather.wind;
    particles.rainAmount = cameraCtl.underwater < 0.5 ? weather.rain : 0;
    particles.update(dt, this.clock, camera.position, waves, inMenu ? null : board, player.isRiding);
    this.fade = this.fadeTarget + (this.fade - this.fadeTarget) * Math.exp(-dt * 7);
    this.footprints.update(dt, weather.rain, this.waterLevel);
    this.env.update(waves.time, camera.position, weather, cameraCtl.underwater > 0.02);
  }

  private updatePeople(dt: number): void {
    const { board, camera, people, player, waves, weather } = this;
    const { position } = this.bodyMotion();
    camera.updateMatrixWorld();
    people.update(dt, camera, {
      time: waves.time,
      rain: weather.rain,
      wind: weather.wind,
      waves,
      player: position,
      isPlayerRiding: player.isRiding,
      obstacles: player.boat.isAfloat ? [board.position, player.boat.position] : [board.position],
      footstep: ({ x, z, heading, foot, waterDepth }) => {
        if (waterDepth < SPLASHING_DEPTH) this.leaveFootprint(x, z, heading, foot);
      },
    });
    this.localWake.update(dt, waves, people.wake);
  }

  private updateAudio(dt: number, inMenu: boolean): void {
    const { player } = this;
    const { tel } = this.board;
    this.audio.update(this.camera, this.waves, {
      dt,
      speed: this.travelSpeed(),
      wet: tel.wet > 0.05 || player.state === 'BOATING',
      turn: Math.min(1, Math.abs(tel.yawRate) * 0.35),
      riding: player.isRiding,
      inBarrel: player.inBarrel,
      underwater: this.cameraCtl.underwater,
      wind: this.weather.wind,
      rain: this.weather.rain,
      bird: this.env.birdPosition,
      quiet: inMenu,
    });
  }

  private render(dt: number): void {
    const { camera, ocean, weather } = this;
    const { uniforms } = ocean;
    const focus = this.state.is('menu', 'loading') ? camera.position : this.board.position;
    weather.update(dt, this.clock, focus, camera.getWorldDirection(this.scratch), this.waves, ocean);
    this.sunColor.copy(uniforms.uSunColor.value as Vector3);
    this.whitenFoamLight();
    this.skyLight.copy(uniforms.uSkyLight.value as Vector3);
    uniforms.uCamUnder.value = this.cameraCtl.underwater > 0.3 ? 1 : 0;
    ocean.update(camera.position, camera.position.x);
    camera.updateMatrixWorld();
    this.post.render(this.scene, camera, {
      look: weather.look,
      sunDirection: weather.sunDirection,
      subject: this.rig.headWorld,
      underwater: this.cameraCtl.underwater,
      time: this.clock,
      water: this.underwaterColor(),
      fade: this.fade,
      speedBlur: this.speedBlur(),
    });
  }

  private whitenFoamLight(): void {
    const { foamLight, sunColor } = this;
    const brightness = (sunColor.x + sunColor.y + sunColor.z) / 3;
    foamLight.setScalar(brightness).lerp(sunColor, FOAM_SUN_TINT);
  }

  private speedBlur(): number {
    if (!this.player.isRiding) return 0;
    return Math.min(1, Math.max(0, this.board.tel.speed - BLUR_START_SPEED) / 9);
  }

  private underwaterColor(): Vector3 {
    const { skyLight, sunColor } = this;
    const scatter = this.ocean.uniforms.uScatter.value as Vector3;
    return this.scratch
      .set(
        scatter.x * (skyLight.x + sunColor.x * 0.6),
        scatter.y * (skyLight.y + sunColor.y * 0.6),
        scatter.z * (skyLight.z + sunColor.z * 0.6),
      )
      .multiplyScalar(1.6);
  }

  private updateHud(): void {
    const { player } = this;
    this.ui.hud.update({
      surroundings: player.state === 'WALKING' ? 'beach' : 'sea',
      speed: this.travelSpeed(),
      waveHeight: this.currentWaveHeight(),
      balance: player.balance,
      isStanding: player.isRiding,
      stamina: player.stamina.level,
      isPaddling: player.state === 'PADDLING',
      prompt: this.promptText(),
      speech: this.speech(),
      performance: this.performanceText(),
    });
  }

  private performanceText(): string {
    if (!this.settings.fps) return '';
    const { height, width } = this.renderer.domElement;
    return `${this.frameRate.fps.toFixed(0)} fps, ${width}×${height}`;
  }

  private speech(): Speech | null {
    const { speaker } = this.interactions;
    if (!speaker) return null;
    const { head, name, text } = speaker;
    const onScreen = this.scratch.copy(head).project(this.camera);
    if (onScreen.z > 1) return null;
    return {
      name,
      text,
      left: (onScreen.x * 0.5 + 0.5) * window.innerWidth,
      top: (0.5 - onScreen.y * 0.5) * window.innerHeight,
    };
  }

  private travelSpeed(): number {
    const { player } = this;
    if (player.state === 'BOATING') return player.boat.speed;
    return player.state === 'WALKING' ? Math.abs(player.walk.speed) : this.board.tel.speed;
  }

  private currentWaveHeight(): number {
    const { x, z } = this.board.position;
    const wave = this.waves.waveAt(x, z);
    if (wave) return WaveField.heightAt(wave, x);
    return this.player.incoming()?.height ?? 0;
  }

  private promptText(): string {
    const { board, player, waves } = this;
    if (this.isFading()) return '';
    if (player.state !== 'WALKING') return seaPrompt(player, board, waves);
    if (player.stateTime < SECONDS_WITHOUT_PROMPT) return '';
    if (this.interactions.prompt) return this.interactions.prompt;
    const isInSea = player.walk.hasBoard && player.walk.waterDepth > 0.2;
    return isInSea ? 'Run into the sea with Shift, or press Space, to jump on your board' : '';
  }
}
