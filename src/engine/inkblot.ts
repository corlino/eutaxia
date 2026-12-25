import { generator, type Seed } from './random.ts';

/** Size of a finished blot, in pixels. */
export const BLOT = { width: 256, height: 300 };

/** Smooth noise from 0 to 1. Only adds and multiplies, so every browser draws the same blot. */
function noise(x: number, y: number, salt: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const corner = (cx: number, cy: number) => {
    let h = (Math.imul(cx, 374761393) + Math.imul(cy, 668265263) + salt) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
  };
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const top = corner(ix, iy) + (corner(ix + 1, iy) - corner(ix, iy)) * sx;
  const bottom = corner(ix, iy + 1) + (corner(ix + 1, iy + 1) - corner(ix, iy + 1)) * sx;
  return top + (bottom - top) * sy;
}

/**
 * Draws one book's inkblot from its 256-bit seed: ink strength per pixel, 0 to 255.
 * Half is filled with layered noise, the densest part is kept as ink, and it is mirrored.
 */
export function drawInkblot(seed: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const words = new DataView(seed.buffer, seed.byteOffset);
  const read = (at: number) => [0, 4, 8, 12].map((i) => words.getUint32(at + i)) as unknown as Seed;
  const shape = generator(read(0));
  const grain = generator(read(16));
  const between = (low: number, high: number) => low + (shape() / 4294967296) * (high - low);
  const salts = Array.from({ length: 9 }, () => grain() | 0);

  const wide = between(0.55, 0.95);
  const tall = between(0.55, 0.95);
  const lift = between(-0.12, 0.12);
  const detail = between(1.6, 3.4);
  const bend = between(0.15, 0.6);
  const hold = between(0.45, 0.9);
  const cover = between(0.15, 0.3);

  const { width, height } = BLOT;
  const half = width / 2;
  const field = new Float64Array(half * height);
  const LEVELS = 2048;
  const histogram = new Uint32Array(LEVELS);
  const level = (v: number) => Math.min(LEVELS - 1, Math.max(0, Math.floor(((v + 2) / 4) * LEVELS)));
  for (let py = 0; py < height; py++) for (let px = 0; px < half; px++) {
    const x = (px + 0.5) / half;
    const y = ((py + 0.5) / height) * 2 - 1;
    const bx = x + bend * (noise(x * 2.3, y * 2.3, salts[0]!) - 0.5);
    const by = y + bend * (noise(x * 2.3, y * 2.3, salts[1]!) - 0.5);
    let value = 0;
    let size = 0.5;
    let scale = detail;
    for (let layer = 0; layer < 5; layer++) {
      value += size * noise(bx * scale, by * scale, salts[2 + layer]!);
      size *= 0.52;
      scale *= 2.1;
    }
    const ex = x / wide;
    const ey = (y - lift) / tall;
    value += hold * (0.5 - Math.min(2, ex * ex + ey * ey));
    // Never let ink run off the cover.
    const edge = Math.min(1 - x, 1 - Math.abs(y));
    if (edge < 0.1) value -= (0.1 - edge) * 12;
    field[py * half + px] = value;
    histogram[level(value)]!++;
  }

  let cut = LEVELS - 1;
  for (let kept = 0; cut > 0 && kept < cover * half * height; cut--) kept += histogram[cut]!;
  const threshold = (cut / LEVELS) * 4 - 2;

  const ink = new Uint8Array(width * height);
  for (let py = 0; py < height; py++) for (let px = 0; px < half; px++) {
    const over = Math.min(1, Math.max(0, (field[py * half + px]! - threshold) * 45));
    if (over === 0) continue;
    const pool = 0.66 + 0.5 * noise((px / half) * 5, (py / height) * 10, salts[7]!) - 0.12 * noise(px / 3, py / 3, salts[8]!);
    const strength = Math.floor(over * Math.min(1, pool) * 255);
    ink[py * width + half + px] = strength;
    ink[py * width + half - 1 - px] = strength;
  }
  return ink;
}
