import type { Vector3 } from 'three';
import { PROPS } from '../world/beachLayout';
import { fireStrength } from '../world/flames';
import type { GroundPoint } from '../world/places';
import { EATERIES } from '../world/townLayout';
import { campfire, rainfall, SAMPLE_RATE, sandStep, warungMusic } from './synthesis';

interface PlacedSound {
  places: readonly GroundPoint[];
  height: number;
  gain: GainNode;
  panner: PannerNode;
}

interface Equipment {
  context: AudioContext;
  effects: GainNode;
  steps: AudioBuffer[];
  fire: PlacedSound;
  music: PlacedSound;
  rain: GainNode;
}

export interface CoastAudioFrame {
  rain: number;
  quiet: boolean;
}

const STEP_VARIATIONS = 5;
const STEP_VOLUME = { base: 0.1, perPace: 0.045, loudest: 0.32 };
const VOLUME = { fire: 1.1, music: 0.75, rain: 0.34 };
const FADE_SECONDS = 0.6;
const REACH = { fire: 3, music: 5 };
const ROLLOFF = 1.7;

const CAMPFIRES = PROPS.filter(({ kind }) => kind === 'campfire');
const BARS = PROPS.filter(({ kind }) => kind === 'bar');
const RESTAURANTS = EATERIES.filter(({ tables }) => tables.length > 0).map(({ keeper }) => keeper);

function createBuffer(context: AudioContext, samples: Float32Array<ArrayBuffer>): AudioBuffer {
  const buffer = context.createBuffer(1, samples.length, SAMPLE_RATE);
  buffer.copyToChannel(samples, 0);
  return buffer;
}

function startLoop(context: AudioContext, samples: Float32Array<ArrayBuffer>): GainNode {
  const source = context.createBufferSource();
  source.buffer = createBuffer(context, samples);
  source.loop = true;
  const gain = context.createGain();
  gain.gain.value = 0;
  source.connect(gain);
  source.start();
  return gain;
}

function placeSound(
  gain: GainNode,
  bus: GainNode,
  places: readonly GroundPoint[],
  height: number,
  reach: number,
): PlacedSound {
  const panner = gain.context.createPanner();
  panner.panningModel = 'HRTF';
  panner.distanceModel = 'inverse';
  panner.refDistance = reach;
  panner.rolloffFactor = ROLLOFF;
  gain.connect(panner).connect(bus);
  return { places, height, gain, panner };
}

function nearestPlace(places: readonly GroundPoint[], { x, z }: Vector3): GroundPoint {
  const distance = (place: GroundPoint) => Math.hypot(place.x - x, place.z - z);
  return places.reduce((nearest, place) => (distance(place) < distance(nearest) ? place : nearest));
}

export class CoastSounds {
  private equipment: Equipment | null = null;

  connect(context: AudioContext, effects: GainNode, ambience: GainNode): void {
    const rain = startLoop(context, rainfall());
    rain.connect(ambience);
    this.equipment = {
      context,
      effects,
      steps: Array.from({ length: STEP_VARIATIONS }, (_, index) => createBuffer(context, sandStep(index + 1))),
      fire: placeSound(startLoop(context, campfire()), ambience, CAMPFIRES, 0.3, REACH.fire),
      music: placeSound(startLoop(context, warungMusic()), ambience, [...BARS, ...RESTAURANTS], 2.2, REACH.music),
      rain,
    };
  }

  footstep(pace: number): void {
    if (!this.equipment) return;
    const { context, effects, steps } = this.equipment;
    const source = context.createBufferSource();
    source.buffer = steps[Math.floor(Math.random() * steps.length)];
    source.playbackRate.value = 0.85 + Math.random() * 0.2 + pace * 0.03;
    const gain = context.createGain();
    gain.gain.value = Math.min(STEP_VOLUME.loudest, STEP_VOLUME.base + pace * STEP_VOLUME.perPace);
    source.connect(gain).connect(effects);
    source.start();
  }

  update(listener: Vector3, { rain, quiet }: CoastAudioFrame): void {
    if (!this.equipment) return;
    const { context, fire, music, rain: rainGain } = this.equipment;
    const now = context.currentTime;
    const loudness = quiet ? 0 : 1;
    this.play(fire, listener, VOLUME.fire * fireStrength(rain) * loudness, now);
    this.play(music, listener, VOLUME.music * (1 - 0.8 * rain * rain) * loudness, now);
    rainGain.gain.setTargetAtTime(VOLUME.rain * rain * (quiet ? 0.5 : 1), now, FADE_SECONDS);
  }

  private play(sound: PlacedSound, listener: Vector3, volume: number, now: number): void {
    const { gain, height, panner, places } = sound;
    const place = nearestPlace(places, listener);
    panner.positionX.value = place.x;
    panner.positionY.value = place.y + height;
    panner.positionZ.value = place.z;
    gain.gain.setTargetAtTime(volume, now, FADE_SECONDS);
  }
}
