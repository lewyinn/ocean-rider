import { FINISH } from './finishes';
import type { MasonryBuilder } from './MasonryBuilder';

interface Opening {
  x: number;
  y: number;
  z: number;
  yaw?: number;
  isLit?: boolean;
}

const WINDOW = { width: 1.1, height: 1.25, shutter: 0.52 };
const DOOR = { width: 1.5, height: 2.25 };

export function shutteredWindow(builder: MasonryBuilder, { isLit = false, x, y, yaw = 0, z }: Opening): void {
  const { height, shutter, width } = WINDOW;
  builder.within([x, y, z], yaw, () => {
    builder.box([width + 0.2, height + 0.2, 0.1], [0, 0, 0], FINISH.darkWood);
    builder.box([width, height, 0.12], [0, 0, 0.01], isLit ? FINISH.litGlass : FINISH.glass);
    builder.box([0.06, height, 0.15], [0, 0, 0.01], FINISH.darkWood);
    builder.box([width, 0.05, 0.15], [0, 0.12, 0.01], FINISH.darkWood);
    builder.box([width + 0.36, 0.08, 0.24], [0, -height / 2 - 0.12, 0.08], FINISH.trim);
    for (const side of [-1, 1]) {
      const reach = side * (width / 2 + shutter / 2 + 0.08);
      builder.box([shutter, height + 0.1, 0.05], [reach, 0, 0.07], FINISH.accent, [0, side * -0.12, 0]);
    }
  });
}

export function carvedDoor(builder: MasonryBuilder, { x, y, yaw = 0, z }: Opening): void {
  const { height, width } = DOOR;
  builder.within([x, y, z], yaw, () => {
    builder.box([width + 0.5, height + 0.3, 0.14], [0, height / 2 + 0.12, 0], FINISH.darkStone);
    builder.box([width + 0.22, height + 0.12, 0.2], [0, height / 2 + 0.05, 0], FINISH.darkWood);
    for (const side of [-1, 1]) {
      builder.box([width / 2 - 0.03, height, 0.08], [(side * width) / 4, height / 2, 0.09], FINISH.accent);
      builder.box([width / 2 - 0.24, height * 0.34, 0.03], [(side * width) / 4, height * 0.7, 0.14], FINISH.darkWood);
      builder.box([width / 2 - 0.24, height * 0.3, 0.03], [(side * width) / 4, height * 0.28, 0.14], FINISH.darkWood);
      builder.ball([side * 0.08, height * 0.48, 0.16], [0.04, 0.04, 0.04], FINISH.gold, 6);
    }
    builder.box([width + 0.9, 0.16, 0.18], [0, height + 0.32, 0.04], FINISH.gold);
    builder.box([width + 0.5, 0.18, 0.7], [0, 0.03, 0.4], FINISH.stone);
  });
}

export function glassFront(builder: MasonryBuilder, x: number, z: number, width: number): void {
  builder.box([width, 1.9, 0.06], [x, 1.5, z], FINISH.litGlass);
  builder.box([width + 0.12, 0.1, 0.14], [x, 2.48, z], FINISH.darkWood);
  builder.box([width + 0.12, 0.1, 0.14], [x, 0.52, z], FINISH.darkWood);
  for (const side of [-0.5, 0, 0.5]) builder.box([0.07, 1.96, 0.12], [x + side * width, 1.5, z], FINISH.darkWood);
}
