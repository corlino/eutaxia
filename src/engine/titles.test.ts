import { expect, it } from 'vitest';
import { bookTitle, findText } from './books.ts';
import { fromBigInt } from './digits.ts';
import golden from './golden.json' with { type: 'json' };
import { applySteps, originRoom, parseAddress } from './location.ts';
import { titleReader } from './titles.ts';

it('reads the known titles', () => {
  for (const { address, title } of golden.books) {
    const { origin, steps, slot } = parseAddress(address)!;
    expect(titleReader(applySteps(originRoom(origin), steps))(slot!)).toBe(title);
  }
});

it('agrees with the slow way, in any order, in rooms near and unimaginably far', () => {
  const far = findText('FAR AWAY', [1, 2, 3, 4]).room;
  for (const room of [{ floor: fromBigInt(0n), q: fromBigInt(0n), r: fromBigInt(0n) }, { floor: fromBigInt(-7n), q: fromBigInt(199n), r: fromBigInt(-3n) }, far, applySteps(far, { floor: -1, q: 2, r: 0 })]) {
    const read = titleReader(room);
    for (const slot of [671, 0, 28, 29, 400, 28, 671]) expect(read(slot)).toBe(bookTitle(room, slot));
  }
});
