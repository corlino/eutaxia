import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { COLUMNS } from './constants.ts';
import { dictionary, wordsIn } from './english.ts';
import { SHORT, TINY } from './words/short.ts';

const isWord = dictionary(readFileSync(new URL('./words/long.txt', import.meta.url), 'utf8'));
const read = (text: string) => wordsIn(text.padEnd(COLUMNS * Math.ceil(text.length / COLUMNS), '.'), isWord).map(({ offset, length }) => text.slice(offset, offset + length));

it('finds words among noise, longest first and without overlaps', () => {
  expect(read('QXZLANTERNQXZJ,VWCATVQZ')).toEqual(['LANTERN', 'CAT']);
  expect(read('SOMEONE WAS HERE BEFORE ME.')).toEqual(['SOMEONE', 'WAS', 'HERE', 'BEFORE', 'ME']);
  expect(read('QZXJVQKX')).toEqual([]);
});
it('knows common endings', () => {
  for (const word of ['TABLES', 'WALKED', 'STOPPED', 'MAKING', 'STORIES', 'CARRIED', 'BOXES', 'READING']) expect(isWord(word)).toBe(true);
  for (const word of ['GRASSS', 'QXED', 'ZZING']) expect(isWord(word)).toBe(false);
});
it('counts tiny words only when they stand alone, and nothing across the end of a line', () => {
  expect(read('XQI IS A ZXAMQ')).toEqual(['IS', 'A']);
  const line = 'Q'.repeat(COLUMNS - 3);
  expect(read(`${line}LANTERN`)).toEqual(['TERN'].filter((word) => isWord(word)));
  expect(read(`${'Q'.repeat(COLUMNS - 3)} IS`)).toEqual(['IS']);
  expect(read(`${'Q'.repeat(COLUMNS - 3)} ISQ`)).toEqual([]);
});
it('has short lists that are what they say', () => {
  expect(TINY.every((word) => /^[a-z]{1,2}$/.test(word))).toBe(true);
  expect(SHORT.filter((word) => !/^[a-z]{3,4}$/.test(word))).toEqual([]);
});
