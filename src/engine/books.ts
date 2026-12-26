import { ALPHABET, BASE, BOOK_LENGTH, PAGE_LENGTH, PAGES, TITLE_LENGTH } from './constants.ts';
import { below, generator, type Seed } from './random.ts';
import { fromBookNumber, toBookNumber, type Room } from './rooms.ts';
import { scramble, TEXT_KEY, TITLE_KEY, unscramble } from './scramble.ts';

/** Book text as character codes 0 to 28. Use pageText to read it. */
export type BookText = Uint8Array<ArrayBuffer>;

const TITLE_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ ';
/** Each title letter is drawn from four digits, which makes all 27 near enough equally likely. */
const DIGITS_PER_LETTER = 4;
const LETTER_RANGE = BASE ** DIGITS_PER_LETTER;

export const openBook = (room: Room, slot: number): BookText =>
  scramble(toBookNumber(room, slot), TEXT_KEY);

/** Page counts from 1. */
export function pageText(book: BookText, page: number): string {
  let out = '';
  for (let i = (page - 1) * PAGE_LENGTH; i < page * PAGE_LENGTH; i++) out += ALPHABET[book[i]!];
  return out;
}

export function bookTitle(room: Room, slot: number): string {
  return readTitle(scramble(toBookNumber(room, slot), TITLE_KEY));
}

/** Reads a title from its first forty digits. */
export function readTitle(d: Uint8Array): string {
  let out = '';
  for (let i = 0; i < TITLE_LENGTH; i++) {
    let v = 0;
    for (let k = DIGITS_PER_LETTER - 1; k >= 0; k--) v = v * BASE + d[i * DIGITS_PER_LETTER + k]!;
    out += TITLE_LETTERS[v % TITLE_LETTERS.length];
  }
  return out.trim();
}

export class SearchError extends Error {
  override name = 'SearchError';
}

export function cleanPhrase(input: string): string {
  const phrase = input.toUpperCase();
  if (phrase.length === 0) throw new SearchError('Type something to search for.');
  if (phrase.length > PAGE_LENGTH) throw new SearchError('A phrase must fit on one page of 3,200 characters.');
  if (/[^A-Z .,]/.test(phrase)) throw new SearchError('Books contain only A to Z, space, period and comma.');
  return phrase;
}

export function cleanTitle(input: string): string {
  const title = input.toUpperCase().trim();
  if (title.length === 0) throw new SearchError('Type a title to search for.');
  if (title.length > TITLE_LENGTH) throw new SearchError('Titles have at most 10 characters.');
  if (/[^A-Z ]/.test(title)) throw new SearchError('Titles contain only A to Z and space.');
  return title;
}

function filler(next: () => number): BookText {
  const out = new Uint8Array(BOOK_LENGTH);
  for (let i = 0; i < BOOK_LENGTH; i += 4) {
    let t = next();
    for (let k = i; k < i + 4; k++) {
      out[k] = t % BASE;
      t = (t / BASE) | 0;
    }
  }
  return out;
}

export interface Found {
  room: Room;
  slot: number;
}
export interface FoundText extends Found {
  page: number;
  /** Where the phrase begins on its page, counting from 0. */
  offset: number;
}

/** Which page a search puts its phrase on, and where on that page. Quick: no book is built. */
export function phrasePosition(phrase: string, next: () => number) {
  return { page: below(next, PAGES) + 1, offset: below(next, PAGE_LENGTH - phrase.length + 1) };
}

/** The same phrase and seed always give the same book, so a short code can store just those. */
export function findText(input: string, seed: Seed): FoundText {
  const phrase = cleanPhrase(input);
  const next = generator(seed);
  const { page, offset } = phrasePosition(phrase, next);
  const book = filler(next);
  const start = (page - 1) * PAGE_LENGTH + offset;
  for (let i = 0; i < phrase.length; i++) book[start + i] = ALPHABET.indexOf(phrase[i]!);
  return { ...fromBookNumber(unscramble(book, TEXT_KEY)), page, offset };
}

/** Many books share each title. The seed decides which one is returned. */
export function findTitle(input: string, seed: Seed): Found {
  const title = cleanTitle(input).padEnd(TITLE_LENGTH);
  const next = generator(seed);
  const d = filler(next);
  for (let i = 0; i < TITLE_LENGTH; i++) {
    const letter = TITLE_LETTERS.indexOf(title[i]!);
    const choices = Math.ceil((LETTER_RANGE - letter) / TITLE_LETTERS.length);
    let v = letter + TITLE_LETTERS.length * below(next, choices);
    for (let k = 0; k < DIGITS_PER_LETTER; k++) {
      d[i * DIGITS_PER_LETTER + k] = v % BASE;
      v = Math.floor(v / BASE);
    }
  }
  return fromBookNumber(unscramble(d, TITLE_KEY));
}
