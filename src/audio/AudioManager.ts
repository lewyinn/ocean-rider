import { Vector3, type PerspectiveCamera } from 'three';
import type { AssetLoader } from '../core/AssetLoader';
import type { WaveField } from '../waves/WaveField';
import { CoastSounds, type CoastAudioFrame } from './CoastSounds';

type BusName = 'ocean' | 'effects' | 'ambience';
type Volumes = Record<'master' | BusName, number>;

interface Loop {
  gain: GainNode;
  panner?: PannerNode;
}

interface NearestSurf {
  distance: number;
  x: number;
  z: number;
  height: number;
}

interface AudioFrame extends CoastAudioFrame {
  dt: number;
  speed: number;
  wet: boolean;
  turn: number;
  riding: boolean;
  inBarrel: boolean;
  underwater: number;
  wind: number;
  bird: Vector3;
}

const BUS_NAMES: readonly BusName[] = ['ocean', 'effects', 'ambience'];
const SPLASH_CLIPS = [
  'splash_big1',
  'splash_big2',
  'splash_big3',
  'splash_small1',
  'splash_small2',
  'splash_small3',
];
const LOOP_START_PADDING = 0.08;
const LOOP_END_PADDING = 0.12;
const OPEN_AIR_CUTOFF = 20000;
const BARREL_CUTOFF = 5200;
const UNDERWATER_CUTOFF = 420;

export class AudioManager {
  readonly coast = new CoastSounds();
  private context: AudioContext | null = null;
  private master!: GainNode;
  private lowpass!: BiquadFilterNode;
  private buses = {} as Record<BusName, GainNode>;
  private loops = new Map<string, Loop>();
  private splashes = new Map<string, AudioBuffer>();
  private hiss!: GainNode;
  private hissFilter!: BiquadFilterNode;
  private volumes: Volumes = { master: 0.8, ocean: 0.8, effects: 0.8, ambience: 0.6 };
  private forward = new Vector3();
  private up = new Vector3();
  private nearestSurf: NearestSurf = { distance: Infinity, x: 0, z: 0, height: 2 };
  private starting: Promise<void> | null = null;

  constructor(private readonly assets: AssetLoader) {}

  start(): Promise<void> {
    void this.context?.resume();
    this.starting ??= this.build();
    return this.starting;
  }

  setVolumes(volumes: Volumes): void {
    this.volumes = {
      master: volumes.master,
      ocean: volumes.ocean,
      effects: volumes.effects,
      ambience: volumes.ambience,
    };
    if (!this.context) {
      return;
    }
    const now = this.context.currentTime;
    this.master.gain.setTargetAtTime(volumes.master, now, 0.05);
    for (const name of BUS_NAMES) {
      this.buses[name].gain.setTargetAtTime(volumes[name], now, 0.05);
    }
  }

  play(kind: 'big' | 'small', volume = 1, rate = 1): void {
    const buffer = this.splashes.get(`splash_${kind}${1 + Math.floor(Math.random() * 3)}`);
    if (!buffer || !this.context) {
      return;
    }
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate * (0.92 + Math.random() * 0.16);
    const gain = this.context.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(this.buses.effects);
    source.start();
  }

  update(camera: PerspectiveCamera, waves: WaveField, frame: AudioFrame): void {
    const context = this.context;
    if (!context || context.state !== 'running') {
      return;
    }
    const now = context.currentTime;
    this.updateListener(context.listener, camera);
    this.findNearestSurf(camera.position, waves);
    this.updateSpatialLoops(frame.bird, now);
    this.updateLoopVolumes(waves, frame, now);
    this.updateHiss(frame, now);
    this.updateLowpass(frame, now);
    this.coast.update(camera.position, frame);
  }

  suspend(paused: boolean): void {
    if (!this.context) {
      return;
    }
    const volume = paused ? this.volumes.master * 0.25 : this.volumes.master;
    this.master.gain.setTargetAtTime(volume, this.context.currentTime, 0.15);
  }

  dispose(): void {
    void this.context?.close();
    this.context = null;
  }

  private async build(): Promise<void> {
    const context = new AudioContext();
    this.context = context;
    this.createMixer(context);
    this.setVolumes(this.volumes);
    this.createPlaningHiss(context);
    this.coast.connect(context, this.buses.effects, this.buses.ambience);
    const results = await Promise.allSettled([
      this.startLoop(context, 'ocean', this.buses.ocean, false),
      this.startLoop(context, 'surf', this.buses.ocean, true),
      this.startLoop(context, 'wind', this.buses.ambience, false),
      this.startLoop(context, 'gulls', this.buses.ambience, true),
      this.startLoop(context, 'bubbles', this.buses.effects, false),
      ...SPLASH_CLIPS.map((name) => this.loadSplash(context, name)),
    ]);
    for (const result of results) {
      if (result.status === 'rejected') {
        console.warn('Audio clip unavailable:', result.reason);
      }
    }
  }

  private createMixer(context: AudioContext): void {
    this.master = context.createGain();
    this.lowpass = context.createBiquadFilter();
    this.lowpass.type = 'lowpass';
    this.lowpass.frequency.value = OPEN_AIR_CUTOFF;
    this.lowpass.Q.value = 0.4;
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.ratio.value = 4;
    this.lowpass.connect(compressor).connect(this.master).connect(context.destination);
    for (const name of BUS_NAMES) {
      this.buses[name] = context.createGain();
      this.buses[name].connect(this.lowpass);
    }
  }

  private createPlaningHiss(context: AudioContext): void {
    const noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      samples[i] = Math.random() * 2 - 1;
    }
    const source = context.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    this.hissFilter = context.createBiquadFilter();
    this.hissFilter.type = 'bandpass';
    this.hissFilter.Q.value = 0.6;
    this.hissFilter.frequency.value = 900;
    this.hiss = context.createGain();
    this.hiss.gain.value = 0;
    source.connect(this.hissFilter).connect(this.hiss).connect(this.buses.effects);
    source.start();
  }

  private async loadClip(context: AudioContext, name: string): Promise<AudioBuffer> {
    const encoded = await this.assets.audio(name);
    return context.decodeAudioData(encoded.slice(0));
  }

  private async loadSplash(context: AudioContext, name: string): Promise<void> {
    this.splashes.set(name, await this.loadClip(context, name));
  }

  private async startLoop(context: AudioContext, name: string, bus: GainNode, spatial: boolean): Promise<void> {
    const buffer = await this.loadClip(context, name);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = LOOP_START_PADDING;
    source.loopEnd = buffer.duration - LOOP_END_PADDING;
    const gain = context.createGain();
    gain.gain.value = 0;
    source.connect(gain);
    const panner = spatial ? this.createPanner(context) : undefined;
    if (panner) {
      gain.connect(panner).connect(bus);
    } else {
      gain.connect(bus);
    }
    source.start(0, Math.random() * buffer.duration * 0.8);
    this.loops.set(name, { gain, panner });
  }

  private createPanner(context: AudioContext): PannerNode {
    const panner = context.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 16;
    panner.rolloffFactor = 1.1;
    return panner;
  }

  private updateListener(listener: AudioListener, camera: PerspectiveCamera): void {
    camera.getWorldDirection(this.forward);
    this.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    if (!listener.positionX) {
      return;
    }
    listener.positionX.value = camera.position.x;
    listener.positionY.value = camera.position.y;
    listener.positionZ.value = camera.position.z;
    listener.forwardX.value = this.forward.x;
    listener.forwardY.value = this.forward.y;
    listener.forwardZ.value = this.forward.z;
    listener.upX.value = this.up.x;
    listener.upY.value = this.up.y;
    listener.upZ.value = this.up.z;
  }

  private findNearestSurf(listenerPosition: Vector3, waves: WaveField): void {
    const nearest = this.nearestSurf;
    nearest.distance = Infinity;
    for (const wave of waves.waves) {
      if (wave.peel <= 0) {
        continue;
      }
      const offsetFromPeak = Math.max(-wave.peel, Math.min(wave.peel, listenerPosition.x - wave.xPeak));
      const x = wave.xPeak + offsetFromPeak;
      const distance = Math.hypot(x - listenerPosition.x, wave.z - listenerPosition.z);
      if (distance < nearest.distance) {
        nearest.distance = distance;
        nearest.x = x;
        nearest.z = wave.z;
        nearest.height = wave.H * wave.amp;
      }
    }
  }

  private updateSpatialLoops(bird: Vector3, now: number): void {
    if (this.nearestSurf.distance < Infinity) {
      this.moveLoop('surf', this.nearestSurf.x, 1, this.nearestSurf.z, now, 0.1);
    }
    this.moveLoop('gulls', bird.x, bird.y, bird.z, now, 0.2);
  }

  private moveLoop(name: string, x: number, y: number, z: number, now: number, timeConstant: number): void {
    const panner = this.loops.get(name)?.panner;
    if (!panner) {
      return;
    }
    panner.positionX.setTargetAtTime(x, now, timeConstant);
    panner.positionY.setTargetAtTime(y, now, timeConstant);
    panner.positionZ.setTargetAtTime(z, now, timeConstant);
  }

  private updateLoopVolumes(waves: WaveField, frame: AudioFrame, now: number): void {
    const duck = frame.quiet ? 0.5 : 1;
    const barrelBoost = frame.inBarrel ? 1.5 : 1;
    const hasSurf = this.nearestSurf.distance < Infinity;
    const surfVolume = hasSurf ? (0.4 + 0.17 * this.nearestSurf.height) * barrelBoost * duck : 0;
    const speedWind = Math.min(0.85, Math.max(0, frame.speed - 5) * 0.06);
    this.fadeLoop('ocean', (0.28 + 0.03 * waves.sea.waveHeight) * duck, now);
    this.fadeLoop('surf', surfVolume, now, 0.4);
    this.fadeLoop('wind', (Math.min(1, frame.wind * 0.03) + speedWind) * duck, now);
    this.fadeLoop('gulls', frame.wind > 12 ? 0.05 : 0.55, now);
    this.fadeLoop('bubbles', frame.underwater * 0.9, now, 0.08);
  }

  private fadeLoop(name: string, volume: number, now: number, timeConstant = 0.25): void {
    this.loops.get(name)?.gain.gain.setTargetAtTime(volume, now, timeConstant);
  }

  private updateHiss(frame: AudioFrame, now: number): void {
    const isAudible = frame.wet && !frame.quiet;
    const planingVolume = Math.min(0.42, Math.max(0, frame.speed - 1.5) * 0.016 * (1 + 1.6 * frame.turn));
    this.hiss.gain.setTargetAtTime(isAudible ? planingVolume : 0, now, 0.05);
    this.hissFilter.frequency.setTargetAtTime(500 + frame.speed * 190 + frame.turn * 900, now, 0.06);
  }

  private updateLowpass(frame: AudioFrame, now: number): void {
    if (frame.underwater > 0.5) {
      this.lowpass.frequency.setTargetAtTime(UNDERWATER_CUTOFF, now, 0.03);
      return;
    }
    this.lowpass.frequency.setTargetAtTime(frame.inBarrel ? BARREL_CUTOFF : OPEN_AIR_CUTOFF, now, 0.18);
  }
}
