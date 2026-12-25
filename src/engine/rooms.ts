import { BASE, BOOK_LENGTH, BOOKS_PER_ROOM, SHELVES, START_RANGE, VOLUMES } from './constants.ts';
import { signedModulo, trim, type Coord } from './digits.ts';

export interface Room {
  floor: Coord;
  q: Coord;
  r: Coord;
}

export type RoomType = 'bridged' | 'isolated';
/** Which way the three doorways point. Rooms above, below and across a bridge are the opposite. */
export type Facing = '+' | '-';

/** Room-number change through each doorway of a "+" room. A "-" room uses the negatives. */
export const DOORWAYS = [[1, 0], [0, -1], [-1, 1]] as const;

/** The two facts that settle a room's shape. Neighbours follow from them without big numbers. */
export interface RoomKind {
  /** First room number minus the second, divided by 3. */
  remainder: number;
  odd: boolean;
}

export const kindOf = (room: Room): RoomKind => ({
  remainder: (signedModulo(room.q, 3) - signedModulo(room.r, 3) + 3) % 3,
  odd: signedModulo(room.floor, 2) === 1,
});

export const kindAfter = (kind: RoomKind, floor: number, q: number, r: number): RoomKind => ({
  remainder: (((kind.remainder + q - r) % 3) + 3) % 3,
  odd: kind.odd !== (Math.abs(floor) % 2 === 1),
});

export const typeOf = (kind: RoomKind): RoomType => (kind.remainder === (kind.odd ? 2 : 0) ? 'isolated' : 'bridged');
export const facingOf = (kind: RoomKind): Facing => ((kind.remainder === 1) !== kind.odd ? '+' : '-');

export function classify(room: Room): { type: RoomType; facing: Facing } {
  const kind = kindOf(room);
  return { type: typeOf(kind), facing: facingOf(kind) };
}

/** A book's place in its room, 0 to 671. Wall, shelf and volume count from 1. */
export const toSlot = (wall: number, shelf: number, volume: number) =>
  ((wall - 1) * SHELVES + (shelf - 1)) * VOLUMES + (volume - 1);

export function fromSlot(slot: number) {
  return {
    wall: Math.floor(slot / (SHELVES * VOLUMES)) + 1,
    shelf: (Math.floor(slot / VOLUMES) % SHELVES) + 1,
    volume: (slot % VOLUMES) + 1,
  };
}

/**
 * Numbers every book: deal the digits of floor, q and r into one long number, times 672, plus slot.
 * Digits past the last unique book are dropped, so every address opens something.
 */
export function toBookNumber(room: Room, slot: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(BOOK_LENGTH);
  const { floor, q, r } = room;
  let carry = slot;
  for (let i = 0, j = 0; i < BOOK_LENGTH; j++) {
    for (let k = 0; k < 3 && i < BOOK_LENGTH; k++, i++) {
      const source = k === 0 ? floor : k === 1 ? q : r;
      const v = (j < source.length ? source[j]! : 0) * BOOKS_PER_ROOM + carry;
      carry = (v / BASE) | 0;
      out[i] = v - carry * BASE;
    }
  }
  return out;
}

export function fromBookNumber(number: Uint8Array): { room: Room; slot: number } {
  const size = Math.ceil(BOOK_LENGTH / 3);
  const parts = [new Uint8Array(size), new Uint8Array(size), new Uint8Array(size)] as const;
  let rest = 0;
  for (let i = BOOK_LENGTH - 1; i >= 0; i--) {
    const v = rest * BASE + number[i]!;
    const digit = (v / BOOKS_PER_ROOM) | 0;
    parts[(i % 3) as 0 | 1 | 2][(i / 3) | 0] = digit;
    rest = v - digit * BOOKS_PER_ROOM;
  }
  return { room: { floor: trim(parts[0]), q: trim(parts[1]), r: trim(parts[2]) }, slot: rest };
}

/** Where a player wakes. */
export function randomStart(random: () => number = Math.random) {
  const pick = (range: number) => Math.floor(random() * (2 * range + 1)) - range;
  return { floor: pick(START_RANGE.floor), q: pick(START_RANGE.room), r: pick(START_RANGE.room) };
}
