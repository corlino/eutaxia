import { expect, it } from 'vitest';
import { BOOKS_PER_ROOM } from '../engine/constants.ts';
import { CLOTH_COLOURS, CLOTHS, inkblotSeed, roomKey } from '../engine/fingerprints.ts';
import { fromBigInt } from '../engine/digits.ts';
import { BINDINGS, bindingOf, paintBinding } from './binding.ts';

const room = { floor: fromBigInt(12n), q: fromBigInt(408n), r: fromBigInt(-93n) };
const seeds = await roomKey(room).then((key) => Promise.all(Array.from({ length: BOOKS_PER_ROOM }, (_, slot) => inkblotSeed(key, slot))));

it('shares the bindings out evenly', () => {
  for (const kind of BINDINGS) {
    const share = seeds.filter((seed) => bindingOf(seed) === kind).length / BOOKS_PER_ROOM;
    expect(share).toBeGreaterThan(0.15);
    expect(share).toBeLessThan(0.25);
  }
});

it.each(BINDINGS)('%s is the same each time, differs between books, and keeps the cloth colour with a readable title', (kind) => {
  const [one, two] = seeds.filter((seed) => bindingOf(seed) === kind);
  const cover = paintBinding(one!, 'brown');
  expect(paintBinding(one!, 'brown')).toEqual(cover);
  expect(paintBinding(two!, 'brown')).not.toEqual(cover);
  for (const cloth of CLOTHS) {
    const paint = paintBinding(one!, cloth);
    const [red, green, blue] = [0, 1, 2].map((c) => paint.reduce((sum, v, i) => (i % 4 === c ? sum + v : sum), 0) / (paint.length / 4)) as [number, number, number];
    [red, green, blue].forEach((mean, c) => expect(Math.abs(mean - parseInt(CLOTH_COLOURS[cloth].slice(1 + c * 2, 3 + c * 2), 16))).toBeLessThan(32));
    const linear = (v: number) => (v / 255) ** 2.2;
    const brightness = 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
    expect((brightness + 0.05) / 0.05).toBeGreaterThan(4.5); // the usual measure for black writing
  }
});
