import { BOOKS_PER_ROOM } from './constants.ts';
import { generator, type Seed } from './random.ts';
import type { Room } from './rooms.ts';

export const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export const sha256 = async (bytes: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));

/** 256-bit name for a room. Drawings are saved under it, so it is part of the world freeze. */
export async function roomKey(room: Room): Promise<Uint8Array<ArrayBuffer>> {
  const parts = [room.floor, room.q, room.r];
  const out = new Uint8Array(parts.reduce((n, p) => n + 4 + p.length, 0));
  const view = new DataView(out.buffer);
  let at = 0;
  for (const part of parts) {
    view.setUint32(at, part.length);
    out.set(part, at + 4);
    at += 4 + part.length;
  }
  return sha256(out);
}

/** 256-bit seed for one book's inkblot. */
export function inkblotSeed(key: Uint8Array, slot: number): Promise<Uint8Array<ArrayBuffer>> {
  const out = new Uint8Array(key.length + 2);
  out.set(key);
  new DataView(out.buffer).setUint16(key.length, slot);
  return sha256(out);
}

export const CLOTHS = ['cream', 'ochre', 'brown'] as const;
export const CLOTH_COLOURS = { cream: '#E2DAC8', ochre: '#C9B086', brown: '#94806E' } as const;

/** Cloth of all 672 books, as indexes into CLOTHS: about 5 cream to 3 ochre to 2 brown. */
export function roomCloths(key: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const view = new DataView(key.buffer, key.byteOffset);
  const next = generator([0, 4, 8, 12].map((at) => view.getUint32(at)) as unknown as Seed);
  return Uint8Array.from({ length: BOOKS_PER_ROOM }, () => {
    const pick = next() % 10;
    return pick < 5 ? 0 : pick < 8 ? 1 : 2;
  });
}
