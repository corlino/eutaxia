/** 128 bits of state. All arithmetic is 32-bit integer, so every browser agrees. */
export type Seed = readonly [number, number, number, number];

/** sfc32 generator returning unsigned 32-bit integers. */
export function generator(seed: Seed): () => number {
  let [a, b, c, d] = seed;
  const next = () => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return t >>> 0;
  };
  for (let i = 0; i < 12; i++) next();
  return next;
}

export function newSeed(): Seed {
  const s = crypto.getRandomValues(new Uint32Array(4));
  return [s[0]!, s[1]!, s[2]!, s[3]!];
}

/** Whole number from 0 to limit - 1. */
export const below = (next: () => number, limit: number) => next() % limit;
