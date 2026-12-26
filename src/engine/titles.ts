import { readTitle } from './books.ts';
import { BASE, BOOK_LENGTH, TITLE_LENGTH } from './constants.ts';
import { toBookNumber, type Room } from './rooms.ts';
import { finish, TITLE_KEY } from './scramble.ts';

/**
 * The same titles as bookTitle, many times faster, for reading a whole shelf at once. It works on four
 * digits at a time, and stops as soon as the title is known. titles.test.ts checks that the two agree.
 */
const WORDS = BOOK_LENGTH / 8; // in each half, at four digits a word
const FOUR = BASE ** 4;
const TITLE_WORDS = TITLE_LENGTH; // each letter is drawn from four digits

/** The last four base-29 digits of every number, one in each byte. */
let digits: Uint32Array | undefined;
function fourDigits() {
  if (digits) return digits;
  digits = new Uint32Array(FOUR);
  for (let n = 0; n < FOUR; n++) digits[n] = (n % 29) | (((n / 29) | 0) % 29) << 8 | (((n / 841) | 0) % 29) << 16 | ((n / 24389) | 0) << 24;
  return digits;
}

/** Adds each byte to its partner, wrapping at 29. */
const add = (a: number, b: number) => {
  const sum = (a + b) | 0;
  return (sum - Math.imul(((sum + 0x63636363) & 0x80808080) >>> 7, BASE)) | 0;
};

type State = [number, number, number, number];
const SPIN = 12;

/**
 * One round of the scramble: adds the stream begun by `seed` to `from`, keeps the result in `to`, and
 * returns the hash that begins the next round's stream. With no seed it only hashes.
 */
function round(from: Uint32Array, to: Uint32Array | null, seed: State | null, salt: number, table: Uint32Array): State {
  let [a, b, c, d] = seed ?? [0, 0, 0, 0];
  let e = 0x9e3779b9 ^ salt;
  let f = 0x243f6a88;
  let g = 0xb7e15162 | 0;
  let h = 0xdeadbeef ^ salt;
  for (let i = seed ? -SPIN : 0; i < WORDS; i++) {
    let w: number;
    if (seed) {
      const t = (((a + b) | 0) + d) | 0;
      d = (d + 1) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (((c << 21) | (c >>> 11)) + t) | 0;
      if (i < 0) continue;
      w = add(from[i]!, table[(t >>> 0) % FOUR]!);
      if (to) to[i] = w;
    } else w = from[i]! | 0;
    e = Math.imul(e ^ w, 0x85ebca6b);
    e ^= e >>> 13;
    f = Math.imul((f + e) | 0, 0xc2b2ae35);
    f ^= f >>> 16;
    g = Math.imul(g ^ f, 0x27d4eb2f);
    g ^= g >>> 15;
    h = Math.imul((h + g) ^ w, 0x165667b1);
    h ^= h >>> 14;
    e = (e + h) | 0;
  }
  e = finish(e);
  f = finish((f + e) | 0);
  g = finish((g + f) | 0);
  h = finish((h + g) | 0);
  return [(e + h) | 0, f, g, h];
}

/** Reads the titles of books in one room. */
export function titleReader(room: Room): (slot: number) => string {
  const table = fourDigits();
  const number = toBookNumber(room, 0);
  const first = new Uint32Array(number.buffer, 0, WORDS);
  const second = new Uint32Array(number.buffer, WORDS * 4, WORDS);
  const a = new Uint32Array(WORDS);
  const b = new Uint32Array(WORDS);
  const end = new Uint32Array(TITLE_WORDS);
  const salts = [0, 1, 2, 3].map((n) => finish(TITLE_KEY + n));
  return (slot) => {
    // Books in a room are numbered one after another, so only the first few digits differ.
    let carry = slot;
    for (let i = 0; carry; i++) {
      const v = number[i]! + carry;
      carry = (v / BASE) | 0;
      number[i] = v % BASE;
    }
    let seed = round(first, null, null, salts[0]!, table);
    seed = round(second, b, seed, salts[1]!, table);
    seed = round(first, a, seed, salts[2]!, table);
    seed = round(b, null, seed, salts[3]!, table);
    // The last round changes only the first half, and the title needs just its start.
    let [p, q, r, s] = seed;
    for (let n = -SPIN; n < TITLE_WORDS; n++) {
      const t = (((p + q) | 0) + s) | 0;
      s = (s + 1) | 0;
      p = q ^ (q >>> 9);
      q = (r + (r << 3)) | 0;
      r = (((r << 21) | (r >>> 11)) + t) | 0;
      if (n >= 0) end[n] = add(a[n]!, table[(t >>> 0) % FOUR]!);
    }
    // Take the slot off again, ready for the next book.
    let borrow = slot;
    for (let n = 0; borrow; n++) {
      const v = number[n]! - (borrow % BASE);
      borrow = Math.floor(borrow / BASE) + (v < 0 ? 1 : 0);
      number[n] = v < 0 ? v + BASE : v;
    }
    return readTitle(new Uint8Array(end.buffer));
  };
}
