import { BASE, BOOK_LENGTH } from './constants.ts';
import { generator, type Seed } from './random.ts';

/**
 * Reversible mixing of a whole book: a four-round Feistel network over base-29 digits.
 * Each round hashes one half and adds the resulting stream to the other half, so undoing it
 * means subtracting the same streams in the opposite order. Neighbouring books end up unrelated.
 */
const HALF = BOOK_LENGTH / 2;
const ROUNDS = 4;

/** One key per use, so a book's title says nothing about its text. */
export const TEXT_KEY = 0x54455854;
export const TITLE_KEY = 0x5449544c;

export function finish(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return h ^ (h >>> 16);
}

function hashHalf(d: Uint8Array, start: number, salt: number): Seed {
  let a = 0x9e3779b9 ^ salt;
  let b = 0x243f6a88;
  let c = 0xb7e15162;
  let e = 0xdeadbeef ^ salt;
  for (let i = start; i < start + HALF; i += 4) {
    const w = d[i]! | (d[i + 1]! << 8) | (d[i + 2]! << 16) | (d[i + 3]! << 24);
    a = Math.imul(a ^ w, 0x85ebca6b);
    a ^= a >>> 13;
    b = Math.imul((b + a) | 0, 0xc2b2ae35);
    b ^= b >>> 16;
    c = Math.imul(c ^ b, 0x27d4eb2f);
    c ^= c >>> 15;
    e = Math.imul((e + c) ^ w, 0x165667b1);
    e ^= e >>> 14;
    a = (a + e) | 0;
  }
  a = finish(a);
  b = finish((b + a) | 0);
  c = finish((c + b) | 0);
  e = finish((e + c) | 0);
  return [(a + e) | 0, b, c, e];
}

function round(d: Uint8Array, index: number, key: number, undo: boolean): void {
  const source = index % 2 === 0 ? 0 : HALF;
  const target = HALF - source;
  const next = generator(hashHalf(d, source, finish(key + index)));
  for (let i = target; i < target + HALF; i += 4) {
    let t = next();
    for (let k = i; k < i + 4; k++) {
      const g = t % BASE;
      t = (t / BASE) | 0;
      const v = d[k]! + (undo ? BASE - g : g);
      d[k] = v >= BASE ? v - BASE : v;
    }
  }
}

/** Changes the array in place and returns it. */
export function scramble<T extends Uint8Array>(d: T, key: number): T {
  for (let i = 0; i < ROUNDS; i++) round(d, i, key, false);
  return d;
}

export function unscramble<T extends Uint8Array>(d: T, key: number): T {
  for (let i = ROUNDS - 1; i >= 0; i--) round(d, i, key, true);
  return d;
}
