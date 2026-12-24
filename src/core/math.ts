export const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

export const clamp01 = (value: number) => clamp(value, 0, 1);

export const lerp = (from: number, to: number, amount: number) => from + (to - from) * amount;

export const easeInOut = (progress: number) => progress * progress * (3 - 2 * progress);

export const smooth = (from: number, to: number, value: number) => easeInOut(clamp01((value - from) / (to - from)));

export const approach = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export const wrapAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
