import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { locationSchema, SURFACES } from '../../server/shared.ts';
import { SAVED, worldShape } from './freeze.ts';
import { isDeskSide, onSurface } from './surfaces.ts';
import frozen from './frozen.json' with { type: 'json' };

/** World freeze. If one of these fails, undo the change that caused it, never the known answers. */
it('saved drawings, shelves, rooms and codes stay where they are', async () => {
  expect(JSON.parse(JSON.stringify(await worldShape()))).toEqual(frozen);
});

it('drawings on the sides of desks, which came later, stay where they are', () => {
  const places = SURFACES.filter(isDeskSide).map((name) => [name, onSurface(name, 0.25, 0.5).map((n) => Math.round(n * 1000))]);
  expect(Object.fromEntries(places)).toEqual({
    'desk-right': [804, 500, 250], 'desk-left': [-804, 500, 250], 'desk-front': [250, 500, 404], 'desk-back': [250, 500, -404],
    'desk-leg-front': [250, 500, 374], 'desk-leg-back': [250, 500, -374], 'desk-inner-right': [696, 500, 250], 'desk-inner-left': [-696, 500, 250],
  });
});

it('drawings on the front of arches, which came later too, stay where they are', () => {
  const places = SURFACES.filter((name) => name.startsWith('frame')).map((name) => onSurface(name, 1.45, 1).map((n) => Math.round(n * 1000)));
  expect(places).toEqual([[4781, 1000, 1450], [1135, 1000, 4865], [-3646, 1000, 3415], [-4781, 1000, -1450], [-1135, 1000, -4865], [3646, 1000, -3415]]);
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
