import { beforeEach, describe, expect, it } from 'vitest';
import { ManeuverDetector, type Maneuver, type MotionSample } from '../src/scoring/ManeuverDetector';
import { ScoreManager } from '../src/scoring/ScoreManager';

const DT = 1 / 60;

interface MotionOptions {
  yawRate?: number;
  rel?: number;
  speed?: number;
  heading?: number;
  barrel?: boolean;
  lip?: boolean;
}

function sample(o: MotionOptions = {}): MotionSample {
  return {
    tel: { yawRate: o.yawRate ?? 0, rel: o.rel ?? 0.4, speed: o.speed ?? 9 } as MotionSample['tel'],
    heading: o.heading ?? 1,
    vx: 5,
    balance: 1,
    inBarrel: !!o.barrel,
    barrelDepth: o.barrel ? 1 : 0,
    onLip: !!o.lip,
    airborne: false,
    spin: 0,
    grab: null,
  };
}

function turn(
  detector: ManeuverDetector,
  startHeading: number,
  yawRate: number,
  seconds: number,
  rel: number,
  speed = 9,
): void {
  let heading = startHeading;
  for (let t = 0; t < seconds; t += DT) {
    heading += yawRate * DT;
    detector.step(DT, sample({ yawRate, heading, rel, speed }));
  }
  for (let i = 0; i < 10; i++) detector.step(DT, sample({ heading, speed }));
}

describe('manoeuvre detection', () => {
  let detected: Maneuver[];
  let detector: ManeuverDetector;

  beforeEach(() => {
    detected = [];
    detector = new ManeuverDetector((m) => detected.push(m));
  });

  const names = () => detected.map((m) => m.name);

  const run = (steps: number, options: MotionOptions) => {
    for (let i = 0; i < steps; i++) detector.step(DT, sample(options));
  };

  it('bottom turn: up the face from the trough', () => {
    turn(detector, 0.3, 1.5, 0.8, 0.12);
    expect(names()).toEqual(['Bottom turn']);
  });

  it('snap: hard redirect at the lip', () => {
    turn(detector, 1.9, -3.2, 0.4, 0.8);
    expect(names()).toEqual(['Snap']);
  });

  it('cutback: reverses direction along the wave', () => {
    turn(detector, 1.3, -2, 1.3, 0.5);
    expect(names()).toEqual(['Cutback']);
  });

  it('riding straight scores nothing', () => {
    run(600, {});
    expect(detected).toEqual([]);
  });

  it('turning without speed scores nothing', () => {
    turn(detector, 0.3, 1.5, 0.8, 0.12, 3);
    expect(detected).toEqual([]);
  });

  it('floater needs time on the lip', () => {
    run(20, { lip: true });
    run(1, {});
    expect(detected).toEqual([]);
    run(60, { lip: true });
    run(1, {});
    expect(names()).toEqual(['Floater']);
  });

  it('barrel counts only when the surfer comes out', () => {
    run(90, { barrel: true });
    detector.end(false, 0);
    expect(detected).toEqual([]);
    run(90, { barrel: true });
    run(40, {});
    expect(names()).toEqual(['Barrel']);
  });

  it('aerial needs a clean landing', () => {
    detector.landing({ air: 0.8, spin: 1, grab: null, clean: false });
    expect(detected).toEqual([]);
    detector.landing({ air: 0.8, spin: 1, grab: null, clean: true });
    expect(names()).toEqual(['Aerial']);
  });

  it('grabs and full spins are named and pay more', () => {
    detector.landing({ air: 1, spin: 0, grab: null, clean: true });
    detector.landing({ air: 1, spin: 0, grab: 'melon', clean: true });
    detector.landing({ air: 1, spin: 6, grab: null, clean: true });
    detector.landing({ air: 1, spin: 6, grab: 'indy', clean: true });
    expect(names()).toEqual(['Aerial', 'Melon air', 'Air 360', 'Indy 360']);
    const points = detected.map((m) => m.points);
    expect(points).toEqual([...points].sort((a, b) => a - b));
  });
});

describe('scoring', () => {
  const maneuver = (name: Maneuver['name']): Maneuver => ({ name, points: 100, quality: 1, detail: '' });

  it('variety raises the multiplier, repetition is worth less, and the combo expires', () => {
    const waveHeightWithUnitFactor = 4.5;
    const scores = new ScoreManager();
    scores.startRide(waveHeightWithUnitFactor, 1);
    expect(scores.add(maneuver('Bottom turn'))).toBe(100);
    expect(scores.add(maneuver('Snap'))).toBe(150);
    expect(scores.add(maneuver('Snap'))).toBeLessThan(100);
    for (let t = 0; t < 6.6; t += DT) scores.step(DT, 6, 1, false);
    expect(scores.multiplier).toBe(1);
  });

  it('a finished ride beats the same ride ended by a wipeout', () => {
    const scoreRide = (completed: boolean) => {
      const scores = new ScoreManager();
      scores.startSession();
      scores.startRide(2, 1);
      scores.add(maneuver('Snap'));
      return scores.endRide(completed)!.score;
    };
    expect(scoreRide(true)).toBeGreaterThan(scoreRide(false));
  });

  it('bigger waves and time in the barrel pay more', () => {
    const scoreRide = (waveHeight: number, inBarrel: boolean) => {
      const scores = new ScoreManager();
      scores.startRide(waveHeight, 1);
      for (let i = 0; i < 180; i++) scores.step(DT, 8, 1, inBarrel);
      return scores.ride;
    };
    expect(scoreRide(3, false)).toBeGreaterThan(scoreRide(1.5, false));
    expect(scoreRide(2, true)).toBeGreaterThan(scoreRide(2, false) * 2);
  });

  it('ranks high scores and keeps five', () => {
    const scores = new ScoreManager();
    for (const score of [10, 50, 30, 20, 40, 5]) scores.record('time', score, '');
    expect(scores.bests.time.map((entry) => entry.score)).toEqual([50, 40, 30, 20, 10]);
    expect(scores.record('time', 60, '')).toBe(1);
    expect(scores.record('time', 0, '')).toBe(0);
  });
});
