import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { locationSchema } from '../../server/shared.ts';
import { SAVED, worldShape } from './freeze.ts';
import frozen from './frozen.json' with { type: 'json' };

/** World freeze. If one of these fails, undo the change that caused it, never the known answers. */
it('saved drawings, shelves, rooms and codes stay where they are', async () => {
  expect(JSON.parse(JSON.stringify(await worldShape()))).toEqual(frozen);
});

it('codes already saved are still accepted', () => {
  for (const saved of SAVED) expect(locationSchema.parse(saved)).toEqual(saved);
});

it('the known answers themselves have not been rewritten', () => {
  const mark = (path: string) => createHash('sha256').update(readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n')).digest('hex');
  expect([mark('../engine/golden.json'), mark('./frozen.json')]).toEqual([
    'c981192c85e8e34bd174701435a1541797cee2c9bdeb0b170ff88bb9c80bdc90',
    '868665e65f1e127e1aef69e6de191d7194fa3a73d0c929c455f76354f708ff64',
  ]);
});
