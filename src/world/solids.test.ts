import { expect, it } from 'vitest';
import { LEVELS, PARTS } from './parts.ts';

it('every face of the building can be seen from its outside', () => {
  for (const { build } of PARTS) for (const level of LEVELS) {
    const { positions: p, normals, index } = build(level);
    let hidden = 0;
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [index[i]! * 3, index[i + 1]! * 3, index[i + 2]! * 3] as const;
      const u = [0, 1, 2].map((k) => p[b + k]! - p[a + k]!);
      const v = [0, 1, 2].map((k) => p[c + k]! - p[a + k]!);
      const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      if (n[0]! * normals[a]! + n[1]! * normals[a + 1]! + n[2]! * normals[a + 2]! < -1e-9) hidden++;
    }
    expect(hidden).toBe(0);
  }
});
