import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { LEVELS, PARTS } from '../world/parts.ts';
import { shapeMark } from './mark.ts';

it('the saved light was made for the building as it is now', () => {
  const shapes = PARTS.flatMap(({ build }) => LEVELS.map((level) => build(level)));
  const saved = readFileSync(new URL('./corners.bin', import.meta.url));
  // If this fails, run: npm run light
  expect(saved.readUInt32LE(0)).toBe(shapeMark(shapes));
  expect(saved.length - 4).toBe(shapes.reduce((sum, shape) => sum + shape.corners * 3, 0));
});
