import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { CameraController, type CameraSubject } from '../src/camera/CameraController';
import { BoardPhysics, STEP } from '../src/physics/BoardPhysics';
import { WaveField } from '../src/waves/WaveField';
import { rideWave, steerTowards } from './playerBot';

const FRAME = 1 / 60;
const STEPS_PER_FRAME = 2;

beforeAll(() => BoardPhysics.init());

function restingSubject(): CameraSubject {
  return {
    position: new Vector3(0, 0, -330),
    velocity: new Vector3(),
    heading: 0,
    head: new Vector3(0, 0.4, -330),
    headRot: new Quaternion(),
    riding: false,
    inBarrel: false,
    underwater: false,
    speed: 0,
    intensity: 0,
    seaward: 0,
  };
}

function yawOf(camera: PerspectiveCamera): number {
  const view = camera.getWorldDirection(new Vector3());
  return Math.atan2(view.x, view.z);
}

function calmSea(): WaveField {
  const field = new WaveField();
  field.waves = [];
  field.sea.chop = 0;
  return field;
}

describe('chase camera', () => {
  it('stays low behind the surfer', () => {
    const subject = restingSubject();
    const controller = new CameraController(new PerspectiveCamera(), calmSea());
    controller.snap(subject);
    for (let t = 0; t < 2; t += FRAME) controller.update(FRAME, t, subject, [0, 0], 0);
    expect(controller.camera.position.y - subject.position.y).toBeLessThan(2);
    expect(controller.camera.position.z).toBeLessThan(subject.position.z);
  });

  it('keeps the direction chosen with the mouse', () => {
    const subject = { ...restingSubject(), riding: true };
    const controller = new CameraController(new PerspectiveCamera(), calmSea());
    controller.snap(subject);
    controller.shakeScale = 0;
    controller.update(FRAME, 0, subject, [-150, 0], 0);
    controller.update(FRAME, 0, subject, [-150, 0], 0);
    for (let t = 0; t < 3.5; t += FRAME) controller.update(FRAME, t, subject, [0, 0], 0);
    expect(yawOf(controller.camera)).toBeGreaterThan(0.6);
    for (let t = 0; t < 12; t += FRAME) controller.update(FRAME, t, subject, [0, 0], 0);
    expect(Math.abs(yawOf(controller.camera))).toBeLessThan(0.05);
  });

  it.each([1, -1])('never looks back at the surfer while riding towards side %d', (side) => {
    let controller: CameraController | null = null;
    let frames = 0;
    let steps = 0;
    let sameSide = 0;
    rideWave(4.5, 14, (view) => {
      const { board, field, player, rideTime } = view;
      const forward = new Vector3(0, 0, 1).applyQuaternion(board.rotation);
      const subject: CameraSubject = {
        ...restingSubject(),
        position: board.position,
        velocity: board.velocity,
        head: new Vector3(0, 1.4, 0).applyQuaternion(board.rotation).add(board.position),
        heading: Math.atan2(forward.x, forward.z),
        riding: true,
        inBarrel: player.inBarrel,
        speed: board.tel.speed,
      };
      if (!controller) {
        controller = new CameraController(new PerspectiveCamera(), field);
        controller.snap(subject);
      }
      steps++;
      if (steps % STEPS_PER_FRAME === 0) {
        controller.update(STEP * STEPS_PER_FRAME, rideTime, subject, [0, 0], 0);
        const view2d = controller.camera.getWorldDirection(new Vector3()).setY(0).normalize();
        const travel = board.velocity.clone().setY(0).normalize();
        frames++;
        if (view2d.dot(travel) > 0) sameSide++;
      }
      return { steer: steerTowards(view, (0.95 + 0.4 * Math.sin(rideTime * 2)) * side) };
    });
    expect(frames).toBeGreaterThan(200);
    expect(sameSide / frames).toBeGreaterThan(0.97);
  }, 30000);
});
