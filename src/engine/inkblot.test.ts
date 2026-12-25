import { expect, it } from 'vitest';
import { hex, sha256 } from './fingerprints.ts';
import { BLOT, drawInkblot } from './inkblot.ts';

const seedFor = (n: number) => sha256(Uint8Array.of(n, n >> 8));

it('blots are mirrored, stay on the cover, and are neither empty nor solid', async () => {
  const seen = new Set<string>();
  for (let n = 0; n < 60; n++) {
    const ink = drawInkblot(await seedFor(n));
    let inked = 0;
    for (let y = 0; y < BLOT.height; y++) for (let x = 0; x < BLOT.width; x++) {
      const v = ink[y * BLOT.width + x]!;
      if (v > 60) inked++;
      expect(v === ink[y * BLOT.width + BLOT.width - 1 - x]).toBe(true);
      if (v && (x < 2 || y < 2 || y > BLOT.height - 3)) throw new Error('ink touches the edge');
    }
    const share = inked / ink.length;
    expect(share).toBeGreaterThan(0.1);
    expect(share).toBeLessThan(0.35);
    seen.add(hex(await sha256(ink)));
  }
  expect(seen.size).toBe(60);
});

it('world freeze: a known blot', async () => {
  expect(hex(await sha256(drawInkblot(await seedFor(1))))).toMatchInlineSnapshot(`"f61798ddcfbe04d15808a536b171f5642037a37f865079d9edb036833a3bfe8e"`);
});
