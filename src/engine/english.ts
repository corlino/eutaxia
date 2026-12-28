import { COLUMNS } from './constants.ts';
import { SHORT, TINY } from './words/short.ts';

/** English words hidden among the letters of a page. */
export interface Found {
  offset: number;
  length: number;
}

/** Longer words also count with an ending, such as TABLES and WALKED, which the dictionary leaves out. */
const LONGEST = 15;
const ENDINGS: [ending: string, instead: string[]][] = [['S', ['']], ['IES', ['Y']], ['ED', ['', 'E']], ['IED', ['Y']], ['ING', ['', 'E']]];

export function dictionary(long: string): (word: string) => boolean {
  const words = new Set([...SHORT.map((word) => word.toUpperCase()), ...long.toUpperCase().trim().split('\n')]);
  const stem = (word: string) => word.length >= 4 && words.has(word);
  return (word) => {
    if (words.has(word)) return true;
    if (word.length < 5) return false;
    return ENDINGS.some(([ending, instead]) => {
      if (!word.endsWith(ending)) return false;
      const start = word.slice(0, -ending.length);
      // BOXES and WISHES, but no other word gains an E.
      if (ending === 'S' && /(?:[SXZO]|[CS]H)E$/.test(start) && words.has(start.slice(0, -1))) return true;
      // STOPPED comes from STOP.
      const doubled = ending !== 'S' && start.at(-1) === start.at(-2) && stem(start.slice(0, -1));
      return doubled || (!(ending === 'S' && start.endsWith('S')) && instead.some((each) => stem(start + each)));
    });
  };
}

const tiny = new Set(TINY.map((word) => word.toUpperCase()));
const isLetter = (character: string | undefined) => character !== undefined && character >= 'A' && character <= 'Z';

/**
 * Every word on a page, in order. Longer ones are taken first and none overlap. Words of one or two
 * letters only count standing alone. A word broken by the end of a line is not one.
 */
export function wordsIn(text: string, isWord: (word: string) => boolean): Found[] {
  const found: Found[] = [];
  for (let from = 0; from < text.length; from += COLUMNS) {
    const line = text.slice(from, from + COLUMNS);
    const here: Found[] = [];
    for (const run of line.matchAll(/[A-Z]+/g)) {
      const letters = run[0];
      if (letters.length < 3) {
        if (tiny.has(letters) && !(run.index === 0 && isLetter(text[from - 1])) && !(run.index + letters.length === line.length && isLetter(text[from + COLUMNS]))) here.push({ offset: from + run.index, length: letters.length });
        continue;
      }
      for (let start = 0; start < letters.length - 2; start++) for (let length = 3; length <= Math.min(LONGEST, letters.length - start); length++) {
        if (isWord(letters.slice(start, start + length))) here.push({ offset: from + run.index + start, length });
      }
    }
    here.sort((a, b) => b.length - a.length || a.offset - b.offset);
    const taken = new Uint8Array(COLUMNS);
    for (const { offset, length } of here) {
      const at = offset - from;
      if (taken.subarray(at, at + length).some(Boolean)) continue;
      taken.fill(1, at, at + length);
      found.push({ offset, length });
    }
  }
  return found.sort((a, b) => a.offset - b.offset);
}
