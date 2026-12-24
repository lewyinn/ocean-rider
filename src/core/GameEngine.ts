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
import { Surfboard } from '../character/Surfboard';
import { SurferAnimator } from '../character/SurferAnimator';
import { prepareSurfer } from '../character/surferMaterials';
import { SurferRig } from '../character/SurferRig';
import { Footprints } from '../effects/Footprints';
import { ParticleSystem } from '../effects/ParticleSystem';
import { Wake, type WakeHull } from '../effects/Wake';
import { OceanRenderer } from '../ocean/OceanRenderer';
import { People } from '../people/People';
import { BoardPhysics, STEP } from '../physics/BoardPhysics';
import type { Footfall } from '../player/BeachWalk';
import { TRIP_SECONDS } from '../player/BoatTrip';
import {
  noIntent,
  PlayerController,
  type Intent,
  type PlayerEvents,
  type PlayerState,
  type SplashKind,
} from '../player/PlayerController';
import { PostProcessing } from '../rendering/PostProcessing';
import { ManeuverDetector } from '../scoring/ManeuverDetector';
import { ScoreManager, type GameMode } from '../scoring/ScoreManager';
import { UIManager } from '../ui/UIManager';
import { LINEUP_Z, WaveField } from '../waves/WaveField';
import type { GroundPoint } from '../world/beachLayout';
import { EnvironmentManager } from '../world/EnvironmentManager';
import { COAST_REACH } from '../world/terrainShape';
import { WeatherSystem } from '../world/WeatherSystem';
import { AssetLoader } from './AssetLoader';
import { GameStateManager } from './GameStateManager';
import { BOARDS, shirtDesign, SHORTS, type BoardDesign } from './gear';
import { InputManager } from './InputManager';
import { loadSettings, QUALITY, type Settings } from './Settings';

type BoardPlace = 'water' | 'arm' | 'sand' | 'boat';

const SECONDS_TO_FIRST_WAVE = 4.2;
const SECONDS_TO_SETTLE_IN = 9;
const LINEUP_REACH = COAST_REACH - 200;
const FAR_INSIDE_LINEUP = 110;
const SECONDS_IN_WATER_AFTER_FALL = 0.4;
const SECONDS_AFTER_RIDE = 1.4;
const HEAT_WAVES = 5;
const TIME_LIMIT = 180;
const BLUR_START_SPEED = 9;
const MAX_FRAME_SECONDS = 1 / 20;
const MENU_WARMUP_SECONDS = 20;
const MENU_WARMUP_RATE = 30;
const MIN_RESOLUTION_SCALE = 0.65;
const HULL_FAR_ABOVE_WATER = 1e4;
const UNDERWATER_VIEW_DEPTH = 0.6;
const BOARD_BLEND_SECONDS: Record<BoardPlace, number> = { water: 0.28, arm: 0.6, sand: 0.7, boat: 0.01 };
const BOW_SPRAY = { slowest: 5, perSecond: 9, strength: 0.16, bow: 2.3 };
const SPLASHING_DEPTH = 0.03;
const SLOWEST_PRINT = 0.3;
const STEP_BACK: Partial<Record<PlayerState, number>> = { BOATING: 1.8, WIPEOUT: 2.1, SWIMMING: 1.6 };
const FOAM_SUN_TINT = 0.5;
const SHADOW_EXTENT = { sea: 11, beach: 26 };

const START_MESSAGE: Record<GameMode, string> = {
  time: 'Three minutes. Go',
  session: 'Five waves. Best two count',
  free: 'The whole coast is yours',
};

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
  readonly scores = new ScoreManager();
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

  private readonly post: PostProcessing;
  private readonly boatMesh = this.env.spots.createBoat();
  private readonly boardMesh = new Surfboard();
  private readonly hullMaskScale = new Matrix4();
  private readonly boardBlend = new FrameBlend();
  private boardPlace: BoardPlace = 'water';
  private readonly boardPosition = new Vector3();
  private readonly boardRotation = new Quaternion();
  private readonly detector = new ManeuverDetector((maneuver) => {
    const points = this.scores.add(maneuver);
    if (points) this.ui.maneuver(maneuver.name, points, maneuver.detail);
  });
  private readonly footprints = new Footprints();
  private readonly waterLevel = (x: number, z: number) => this.waves.height(x, z);
  private particles!: ParticleSystem;
  private wake!: Wake;
  private localWake!: Wake;
  private people!: People;
  private rig!: SurferRig;
  private animator!: SurferAnimator;

  private mode: GameMode = 'free';
  private timeLeft = TIME_LIMIT;
  private waveCount = 0;
  private runTotal = 0;
  private returnDelay = -1;
  private returnFadeLeft = -1;
  private afterFade: () => void = () => {};
  private pendingEnd = false;

  private clock = 0;
  private lastFrameTime = 0;
  private animationFrame = 0;
  private fade = 0;
  private fadeTarget = 0;

  private fps = 60;
  private resolutionScale = 1;
  private slowSeconds = 0;
  private fastSeconds = 0;
  private adaptWarmup = 0;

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
    this.ui = new UIManager(uiRoot, this.settings, this.scores, {
      start: (mode) => this.start(mode),
      resume: () => this.resume(),
      quit: () => this.quit(),
      restart: () => this.restart(),
      settings: (settings, changed) => this.applySettings(settings, changed),
    });
    this.bindInput();
    this.bindStateChanges();
    this.assets.onProgress = (fraction) => this.ui.progress(fraction * 0.92);
    this.bindWindow(canvas);
  }

  async init(): Promise<void> {
    const surferModel = await this.loadWorld();
    this.board = new BoardPhysics(this.waves);
    this.player = new PlayerController(this.board, this.waves, this.createPlayerEvents());
    this.inviteLocals(surferModel);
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
      this.ui.showHud(to === 'playing');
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

  private inviteLocals(surferModel: Object3D): void {
    const { player, scene } = this;
    this.people = new People(surferModel, player.boat);
    player.walk.takenSeats = this.people.takenSeats;
    player.walk.bystanders = this.people.bystanders;
    scene.add(this.people.group);
  }

  private async loadWorld(): Promise<Object3D> {
    const { assets, scene } = this;
    this.weather = new WeatherSystem(this.renderer, scene, assets);
    const [, surfer, sand] = await Promise.all([
      BoardPhysics.init(),
      assets.model('surfer'),
      assets.texture('seabed_diff.webp', true),
      this.weather.set(this.settings.weather, this.waves, 0),
      this.env.build(this.renderer, assets),
    ]);
    this.ui.loadLabel('Paddling out');
    this.ocean = new OceanRenderer(this.waves, this.weather.skyUniforms, sand);
    this.particles = new ParticleSystem(this.weather.sunDirection, this.foamLight, this.skyLight);
    this.createWakes();
    prepareSurfer(surfer.scene);
    this.rig = new SurferRig(clone(surfer.scene));
    this.animator = new SurferAnimator(this.rig);
    this.fillScene();
    return surfer.scene;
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
      state: (from, to) => {
        if (from === 'WALKING' || to === 'WALKING') this.updateShadowArea();
        if (to === 'SWIMMING' && this.mode !== 'free') this.ui.toast('Back to the line-up', 1500);
      },
      hint: (text) => this.ui.toast(text),
      wipeout: (reason, energy) => this.handleWipeout(reason, energy),
      rideStart: (waveHeight) => {
        this.scores.startRide(waveHeight, this.weather.preset.difficulty);
        this.detector.reset();
      },
      rideEnd: (completed) => this.endRide(completed),
      landing: (landing) => this.detector.landing(landing),
      splash: (strength, kind) => this.handleSplash(strength, kind),
      footstep: (footfall) => this.handleFootstep(footfall),
      boarding: (boat) => this.boardBoat(boat),
    };
  }

  private handleFootstep({ x, z, heading, foot, pace, waterDepth }: Footfall): void {
    if (waterDepth < SPLASHING_DEPTH) {
      this.audio.coast.footstep(pace);
      if (pace > SLOWEST_PRINT) this.footprints.add(x, z, heading, foot);
      return;
    }
    const { position, velocity } = this.player.walk;
    const strength = Math.min(0.4, 0.05 + pace * 0.06);
    this.particles.burst(this.scratch.copy(position).setY(0), strength, velocity);
    this.audio.play('small', strength * 0.8, 1.25);
  }

  private handleWipeout(reason: string, energy: number): void {
    this.ui.toast(reason);
    this.cameraCtl.addShake(1.1 * energy);
    this.audio.play('big', 0.9);
    this.particles.burst(this.board.position, 1.6 * energy, this.board.velocity);
  }

  private handleSplash(strength: number, kind: SplashKind): void {
    const { board } = this;
    if (kind === 'paddle') {
      const handEntry = this.scratch.set(0, -0.05, 0.7).applyQuaternion(board.rotation).add(board.position);
      this.particles.burst(handEntry, strength * 0.35, board.velocity);
    } else if (kind === 'land' || kind === 'launch') {
      this.particles.burst(board.position, strength, board.velocity);
    }
    if (kind === 'land') {
      this.audio.play('big', Math.min(1, strength));
      this.cameraCtl.addShake(strength * 0.7);
    } else if (Math.random() < 0.5) {
      this.audio.play('small', Math.min(0.7, strength * 0.5));
    }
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
    if (changed === 'adaptive') this.resolutionScale = 1;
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
    this.player.walk.carryBoard(halfLength);
    this.hullMaskScale.makeScale(standard.halfWidth / halfWidth, 1, standard.halfLength / halfLength);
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
    this.env.grass.setPatchCount(quality.grassPatches);
    this.people.gather(quality.crowd);
    this.resolutionScale = 1;
  }

  private changeWeather(settings: Settings): void {
    void this.weather
      .set(settings.weather, this.waves, 4)
      .catch(() => this.ui.toast('Those conditions could not be loaded'));
  }

  private readonly resize = (): void => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    if (!width || !height) return;
    const qualityRatio = QUALITY[this.settings.quality].pixelRatio;
    const deviceRatio = Math.max(1, window.devicePixelRatio);
    const pixelRatio = Math.min(qualityRatio, deviceRatio * Math.min(1, qualityRatio)) * this.resolutionScale;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.post.setSize(width * pixelRatio, height * pixelRatio);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  };

  private resume(): void {
    this.input.capturePointer();
    this.state.to('playing');
  }

  private restart(): void {
    if (this.mode === 'free') this.recordRun();
    this.start(this.mode);
  }

  private start(mode: GameMode): void {
    this.input.capturePointer();
    void this.audio.start();
    this.scores.startSession();
    this.mode = mode;
    this.waveCount = 0;
    this.timeLeft = TIME_LIMIT;
    this.runTotal = 0;
    this.pendingEnd = false;
    this.returnDelay = -1;
    this.returnFadeLeft = -1;
    this.fadeInFromBlack();
    this.footprints.clear();
    if (this.state.is('paused')) this.state.to('menu');
    this.showRider(true);
    this.lineUp(0);
    this.state.to('playing');
    this.ui.toast(START_MESSAGE[mode]);
    this.ui.showKeyHints();
  }

  private lineUp(x: number): void {
    this.waves.riding = false;
    this.waves.reset(x, LINEUP_Z, SECONDS_TO_FIRST_WAVE);
    this.player.difficulty = 0.55 + 0.45 * this.weather.preset.difficulty;
    this.player.reset(x, LINEUP_Z);
    this.particles.clear();
    this.wake.clear();
    this.localWake.clear();
    this.people.recast();
    this.cameraCtl.snap(this.cameraSubject());
  }

  private quit(): void {
    if (this.mode === 'free') this.recordRun();
    this.state.to('menu');
    this.showRider(false);
    this.waves.riding = false;
    this.wake.clear();
    this.localWake.clear();
    this.particles.clear();
    this.removeHullFromOcean();
    this.fadeInFromBlack();
  }

  private removeHullFromOcean(): void {
    const boardInverse = this.ocean.uniforms.uBoardInv.value as Matrix4;
    boardInverse.makeTranslation(0, HULL_FAR_ABOVE_WATER, 0);
  }

  private fadeInFromBlack(): void {
    this.fade = 1;
    this.fadeTarget = 0;
  }

  private recordRun(): number {
    const conditions = this.weather.preset.label.toLowerCase();
    return this.scores.record(this.mode, this.runTotal, `${this.scores.rides.length} waves, ${conditions}`);
  }

  private finish(): void {
    this.pendingEnd = false;
    const rank = this.recordRun();
    if (this.state.to('results')) {
      this.ui.results(this.mode, this.runTotal, this.scores.rides, rank);
    }
  }

  private endRide(completed: boolean): void {
    this.detector.end(completed, this.player.balance);
    const ride = this.scores.endRide(completed);
    if (!ride) return;
    this.waveCount++;
    this.runTotal = this.mode === 'session' ? this.bestTwoRidesTotal() : this.scores.total;
    if (completed) {
      this.ui.toast(`Ride complete, ${ride.score.toLocaleString('en-US')} points`, 3200);
      if (this.mode !== 'free') this.returnDelay = SECONDS_AFTER_RIDE;
    }
    if (this.mode === 'session' && this.waveCount >= HEAT_WAVES) this.pendingEnd = true;
  }

  private bestTwoRidesTotal(): number {
    const [best = 0, secondBest = 0] = this.scores.rides.map((ride) => ride.score).sort((a, b) => b - a);
    return best + secondBest;
  }

  private returnToLineUp(): void {
    this.fadeOutThen(() => this.lineUp(this.nearestLineUpX()));
  }

  private boardBoat(boat: GroundPoint): void {
    this.ui.toast('The jukung takes you out to the waves', 2200);
    this.fadeOutThen(() => this.setSail(boat.x));
  }

  private setSail(x: number): void {
    this.waves.reset(x, LINEUP_Z, TRIP_SECONDS + SECONDS_TO_SETTLE_IN);
    this.player.setSail(x);
    this.people.recast();
    this.wake.clear();
    this.animateRider(0);
    this.cameraCtl.snap(this.cameraSubject());
  }

  private fadeOutThen(action: () => void): void {
    if (this.returnFadeLeft >= 0) return;
    this.returnFadeLeft = 0.55;
    this.fadeTarget = 1;
    this.returnDelay = -1;
    this.afterFade = action;
  }

  private advanceSession(dt: number): void {
    if (this.finishWhenTimeIsUp(dt)) return;
    const returnsByItself = this.mode !== 'free';
    if (returnsByItself && this.finishOrReturnAfterRide(dt)) return;
    if (returnsByItself && this.finishOrReturnAfterSwim()) return;
    this.advanceReturnFade(dt);
  }

  private finishWhenTimeIsUp(dt: number): boolean {
    if (this.mode !== 'time') return false;
    this.timeLeft -= dt;
    if (this.timeLeft > 0) return false;
    this.timeLeft = 0;
    if (this.player.isRiding) return false;
    this.finish();
    return true;
  }

  private finishOrReturnAfterRide(dt: number): boolean {
    if (this.returnDelay <= 0) return false;
    this.returnDelay -= dt;
    if (this.returnDelay > 0) return false;
    return this.finishOrReturnFrom(45);
  }

  private finishOrReturnAfterSwim(): boolean {
    const { state, stateTime } = this.player;
    if (state === 'SWIMMING' && stateTime > SECONDS_IN_WATER_AFTER_FALL) return this.finishOrReturnFrom(-Infinity);
    const backOnBoard = state === 'PADDLING' && stateTime > 1.2;
    if (!backOnBoard || this.returnDelay >= 0 || this.returnFadeLeft >= 0) return false;
    return this.finishOrReturnFrom(FAR_INSIDE_LINEUP);
  }

  private finishOrReturnFrom(distanceInsideLineUp: number): boolean {
    if (this.pendingEnd) {
      this.finish();
      return true;
    }
    if (this.board.position.z > LINEUP_Z + distanceInsideLineUp) this.returnToLineUp();
    return false;
  }

  private advanceReturnFade(dt: number): void {
    if (this.returnFadeLeft <= 0) return;
    this.returnFadeLeft -= dt;
    if (this.returnFadeLeft > 0) return;
    this.returnFadeLeft = -1;
    this.fadeTarget = 0;
    if (this.pendingEnd) this.finish();
    else this.afterFade();
  }

  private nearestLineUpX(): number {
    if (this.mode !== 'free') return 0;
    const { x } = this.isSurferOffBoard() ? this.board.swimmer : this.board.position;
    return Math.max(-LINEUP_REACH, Math.min(LINEUP_REACH, x));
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
    this.adaptResolution(elapsed);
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
    const intent = playing && this.returnFadeLeft < 0 ? this.readIntent() : noIntent();
    const rideJustEnded = this.returnDelay > 0;
    if (rideJustEnded) intent.space = false;
    if (playing) this.handleShortcuts();
    const heldIntent: Intent = { ...intent, space: false, cutback: false, snap: false };
    const stepCount = Math.max(1, Math.ceil(dt / STEP - 1e-6));
    const stepSeconds = dt / stepCount;
    for (let i = 0; i < stepCount; i++) {
      this.stepSimulation(stepSeconds, i === 0 ? intent : heldIntent);
    }
    if (playing) this.advanceSession(dt);
  }

  private handleShortcuts(): void {
    if (this.input.take('KeyC')) {
      this.ui.camera(this.cameraCtl.cycle());
      this.rig.setVisibleHead(this.cameraCtl.mode !== 'first');
    }
    if (this.input.take('KeyR')) this.returnToLineUp();
  }

  private stepSimulation(dt: number, intent: Intent): void {
    const { board, player, waves } = this;
    const focus = this.isSurferOffBoard() ? board.swimmer : board.position;
    waves.focusX = focus.x;
    waves.focusZ = focus.z;
    waves.update(dt, focus.x, focus.z);
    player.step(dt, intent);
    board.step(player.input, dt);
    if (player.isRiding) this.scoreRideStep(dt);
  }

  private scoreRideStep(dt: number): void {
    const { board, player } = this;
    this.detector.step(dt, {
      tel: board.tel,
      heading: this.boardHeading(),
      vx: board.velocity.x,
      balance: player.balance,
      inBarrel: player.inBarrel,
      barrelDepth: player.barrelDepth,
      onLip: player.onLip,
      airborne: player.state === 'AIRBORNE',
      spin: player.trick.spin,
      grab: player.trick.grab,
    });
    this.scores.step(dt, board.tel.speed, player.balance, player.inBarrel);
  }

  private animateRider(dt: number): void {
    const { board, boardMesh, rig } = this;
    breeze.value.set(this.clock, Math.min(1, 0.15 + this.travelSpeed() / 14 + this.weather.wind / 40));
    this.animator.update(dt, this.clock, this.player, board, board.position, board.rotation, board.swimmer);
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
  }

  private findBoardPlace(): BoardPlace {
    const { state, walk } = this.player;
    if (state === 'BOATING') return 'boat';
    if (state !== 'WALKING') return 'water';
    return walk.seat ? 'sand' : 'arm';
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
      waves,
      player: position,
      isPlayerRiding: player.isRiding,
      obstacles: player.boat.isAfloat ? [board.position, player.boat.position] : [board.position],
      footstep: ({ x, z, heading, foot, waterDepth }) => {
        if (waterDepth < SPLASHING_DEPTH) this.footprints.add(x, z, heading, foot);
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
    const { player, scores } = this;
    const riding = player.isRiding;
    const { width, height } = this.renderer.domElement;
    this.ui.frame({
      score: riding ? scores.ride : this.runTotal,
      multiplier: scores.multiplier,
      comboLeft: scores.comboLeft,
      speed: this.travelSpeed(),
      balance: player.balance,
      standing: riding,
      stamina: player.stamina.level,
      paddling: player.state === 'PADDLING',
      waveHeight: this.currentWaveHeight(),
      rideTime: riding ? player.rideTime : 0,
      maneuver: riding ? this.detector.current : null,
      prompt: this.promptText(),
      status: this.statusText(),
      statusSub: `Total ${this.runTotal.toLocaleString('en-US')}`,
      fps: this.fps,
      resolution: `${width}×${height}`,
    });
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

  private statusText(): string {
    if (this.mode === 'time') return UIManager.time(this.timeLeft);
    if (this.mode === 'session') return `Wave ${Math.min(HEAT_WAVES, this.waveCount + 1)} of ${HEAT_WAVES}`;
    return `${this.waveCount} ${this.waveCount === 1 ? 'wave' : 'waves'}`;
  }

  private sailingPrompt(): string {
    return this.player.boat.canJumpOff ? 'Space to jump in here' : 'Sailing out to the waves';
  }

  private promptText(): string {
    const { board, player } = this;
    if (player.state === 'WIPEOUT') return 'Held under by the wave';
    if (player.state === 'SWIMMING') return 'Swimming back to the board';
    if (player.state === 'WALKING') return this.walkingPrompt();
    if (player.state === 'BOATING') return this.sailingPrompt();
    if (player.isInWhitewater) return 'Hold Shift to stay up in the whitewater';
    if (player.state === 'AIRBORNE') return 'A / D to spin, hold Q or E to grab';
    if (player.state === 'RIDING' && player.onLip && !player.inBarrel) return 'Space to launch';
    if (player.state !== 'PADDLING' || this.returnFadeLeft > 0 || this.returnDelay > 0) return '';
    if (player.canStand) return 'Space to stand up';
    const onWave = this.waves.waveAt(board.position.x, board.position.z);
    if (onWave && board.tel.rel > 0.05) return 'Keep paddling, hold Shift to sprint';
    if (board.position.z > LINEUP_Z + FAR_INSIDE_LINEUP) return 'Paddle back out to sea, or press R for the line-up';
    const incoming = player.incoming();
    if (!incoming) return 'Wait for the next set';
    if (incoming.eta < 5.2) return 'Hold W to paddle';
    return `Wave coming, ${incoming.eta.toFixed(0)} seconds`;
  }

  private walkingPrompt(): string {
    const { boat, walk } = this.player;
    if (walk.seat) return 'Enjoy the view. W to get up';
    if (walk.nearbySeat()) return 'E to sit down and relax';
    if (boat.nearbyBoat(walk.position)) return 'E to sail out to the waves';
    if (walk.waterDepth > 0.2) return 'Run into the sea with Shift, or press Space, to jump on your board';
    return this.player.stateTime < 8 ? 'W to walk, A / D to turn, Shift to run' : '';
  }

  private adaptResolution(elapsed: number): void {
    if (elapsed <= 0 || elapsed > 0.5) return;
    this.fps += (1 / elapsed - this.fps) * 0.06;
    if (!this.settings.adaptive) return;
    this.adaptWarmup += elapsed;
    if (this.adaptWarmup < 4) return;
    this.trackFrameRate(elapsed);
    if (this.slowSeconds > 1 && this.resolutionScale > MIN_RESOLUTION_SCALE) {
      this.resolutionScale = Math.max(MIN_RESOLUTION_SCALE, this.resolutionScale - 0.1);
      this.slowSeconds = 0;
      this.resize();
    } else if (this.fastSeconds > 12 && this.resolutionScale < 1) {
      this.resolutionScale = Math.min(1, this.resolutionScale + 0.05);
      this.fastSeconds = 0;
      this.resize();
    }
  }

  private trackFrameRate(elapsed: number): void {
    const slow = this.fps < 52;
    const fast = this.fps > 58.5;
    this.slowSeconds = slow ? this.slowSeconds + elapsed : 0;
    this.fastSeconds = fast ? this.fastSeconds + elapsed : 0;
  }
}
