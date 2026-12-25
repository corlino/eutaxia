import { describe, expect, it } from 'vitest';
import { bookTitle, cleanPhrase, cleanTitle, findText, findTitle, openBook, pageText } from './books.ts';
import { BOOK_LENGTH, PAGE_LENGTH } from './constants.ts';
import { hex, inkblotSeed, roomCloths, roomKey, sha256 } from './fingerprints.ts';
import { applySteps, originRoom, parseAddress, type Location } from './location.ts';
import type { Seed } from './random.ts';
import { fromBookNumber, toBookNumber } from './rooms.ts';
import { TEXT_KEY, unscramble } from './scramble.ts';
import golden from './golden.json' with { type: 'json' };

const seed: Seed = [1, 2, 3, 4];
const at = (address: string) => {
  const location = parseAddress(address)!;
  return { room: originRoom(location.origin), slot: location.slot! };
};

describe('books', () => {
  it('turn back into their address', () => {
    for (const address of ['F0 R0,0 W1 S1 V1', 'F12 R408,-93 W2 S5 V17', 'F-20 R-200,200 W3 S7 V32']) {
      const { room, slot } = at(address);
      const book = openBook(room, slot);
      expect(book.length).toBe(BOOK_LENGTH);
      expect(fromBookNumber(unscramble(book, TEXT_KEY))).toEqual({ room, slot });
    }
  });
  it('look unrelated to the book beside them, and use every letter evenly', () => {
    const a = openBook(at('F0 R0,0 W1 S1 V1').room, 0);
    const b = openBook(at('F0 R0,0 W1 S1 V1').room, 1);
    let same = 0;
    const counts = new Array<number>(29).fill(0);
    for (let i = 0; i < BOOK_LENGTH; i++) {
      if (a[i] === b[i]) same++;
      counts[a[i]!]!++;
    }
    expect(same / BOOK_LENGTH).toBeCloseTo(1 / 29, 2);
    for (const count of counts) expect(count / (BOOK_LENGTH / 29)).toBeCloseTo(1, 1);
  });
});

describe('search', () => {
  it('finds the exact phrase, including one that fills a page', () => {
    for (const phrase of ['HELLO, STRANGER.', 'A', ' ', 'Q'.repeat(PAGE_LENGTH)]) {
      const found = findText(phrase, seed);
      const page = pageText(openBook(found.room, found.slot), found.page);
      expect(page.slice(found.offset, found.offset + phrase.length)).toBe(phrase);
    }
  });
  it('gives different books for different seeds, and the same book for the same seed', () => {
    expect(findText('HELLO', seed)).toEqual(findText('HELLO', seed));
    expect(findText('HELLO', seed)).not.toEqual(findText('HELLO', [1, 2, 3, 5]));
  });
  it('finds a book with the exact title', () => {
    for (const title of ['BABEL', 'TEN LETTER', 'X']) {
      const found = findTitle(title, seed);
      expect(bookTitle(found.room, found.slot)).toBe(title);
    }
  });
  it('rejects characters that books do not contain', () => {
    for (const bad of ['', 'ROOM 12', 'WHY?', 'CAFÉ', 'TWO\nLINES', 'A'.repeat(3201)]) expect(() => cleanPhrase(bad)).toThrow();
    for (const bad of ['', '  ', 'A.B', 'ELEVEN CHARS']) expect(() => cleanTitle(bad)).toThrow();
    expect(cleanPhrase('hello')).toBe('HELLO');
  });
  it('keeps working after walking away from a search result', () => {
    const location: Location = { origin: { kind: 'text', phrase: 'HELLO', seed }, steps: { floor: 2, q: -1, r: 1 }, slot: 40 };
    const saved = JSON.parse(JSON.stringify(location)) as Location;
    expect(JSON.stringify(location).length).toBeLessThan(200);
    const room = applySteps(originRoom(saved.origin), saved.steps);
    expect(fromBookNumber(toBookNumber(room, 40))).toEqual({ room, slot: 40 });
    expect(applySteps(room, { floor: -2, q: 1, r: -1 })).toEqual(findText('HELLO', seed).room);
  });
});

/**
 * World freeze, locked on 24 December 2026. A failure here means every saved drawing and location
 * is about to break: undo the change that caused it, never the known answers.
 */
describe('world freeze', () => {
  it.each(golden.books)('$address', async (want) => {
    const { room, slot } = at(want.address);
    const key = await roomKey(room);
    const book = openBook(room, slot);
    expect({
      address: want.address,
      title: bookTitle(room, slot),
      opening: pageText(book, 1).slice(0, 40),
      text: hex(await sha256(book)),
      room: hex(key),
      inkblot: hex(await inkblotSeed(key, slot)),
      cloths: hex(await sha256(roomCloths(key))),
    }).toEqual(want);
  });
  it('search results', async () => {
    const text = findText(golden.search.phrase, seed);
    const title = findTitle(golden.search.title, seed);
    expect({
      phrase: golden.search.phrase, page: text.page, offset: text.offset, slot: text.slot, room: hex(await roomKey(text.room)),
      title: golden.search.title, titleSlot: title.slot, titleRoom: hex(await roomKey(title.room)),
    }).toEqual(golden.search);
  });
  it('covers come in roughly 5 cream to 3 ochre to 2 brown', async () => {
    const counts = [0, 0, 0];
    for (let q = 0; q < 20; q++) for (const c of roomCloths(await roomKey(at(`F0 R${q},0 W1 S1 V1`).room))) counts[c]!++;
    const total = 20 * 672;
    expect(counts.map((n) => Math.round((n / total) * 10))).toEqual([5, 3, 2]);
  });
});
