import { findText, findTitle } from './books.ts';
import { PAGES, SHELVES, VOLUMES, WALLS } from './constants.ts';
import { add, display, fromBigInt, MAX_TYPED_DIGITS, toBigInt } from './digits.ts';
import type { Seed } from './random.ts';
import { fromSlot, toSlot, type Room } from './rooms.ts';

/**
 * Where a journey began. Full search-result addresses are about 800 KB, so they are never
 * saved: they are rebuilt from the phrase and seed.
 */
export type Origin =
  | { kind: 'place'; floor: string; q: string; r: string }
  | { kind: 'text'; phrase: string; seed: Seed }
  | { kind: 'title'; title: string; seed: Seed };

/** Small enough to save as a short code, however long the real address is. */
export interface Location {
  origin: Origin;
  /** Floors climbed and rooms crossed since the origin. */
  steps: { floor: number; q: number; r: number };
  /** Book in the room, 0 to 671. Left out when the location is a room. */
  slot?: number;
  page?: number;
}

export const place = (floor: number | string, q: number | string, r: number | string): Location => ({
  origin: { kind: 'place', floor: String(floor), q: String(q), r: String(r) },
  steps: { floor: 0, q: 0, r: 0 },
});

/** Rebuilds the origin's room. Slow for searches (a full book), so callers should cache it. */
export function originRoom(origin: Origin): Room {
  if (origin.kind === 'text') return findText(origin.phrase, origin.seed).room;
  if (origin.kind === 'title') return findTitle(origin.title, origin.seed).room;
  return {
    floor: fromBigInt(BigInt(origin.floor)),
    q: fromBigInt(BigInt(origin.q)),
    r: fromBigInt(BigInt(origin.r)),
  };
}

export const applySteps = (room: Room, steps: Location['steps']): Room => ({
  floor: add(room.floor, steps.floor),
  q: add(room.q, steps.q),
  r: add(room.r, steps.r),
});

const bookSuffix = (slot?: number, page?: number) => {
  if (slot === undefined) return '';
  const { wall, shelf, volume } = fromSlot(slot);
  return ` · W${wall} · S${shelf} · V${volume}${page === undefined ? '' : ` · P${page}`}`;
};

/** For the screen. Long numbers are shortened. */
export const displayAddress = (room: Room, slot?: number, page?: number) =>
  `F${display(room.floor)} · R${display(room.q)},${display(room.r)}${bookSuffix(slot, page)}`;

/** The complete address if it is short enough to paste, otherwise null: it needs a short code. */
export function plainAddress(room: Room, slot?: number, page?: number): string | null {
  const numbers = [room.floor, room.q, room.r];
  if (numbers.some((n) => n.length > 20)) return null;
  const [floor, q, r] = numbers.map((n) => toBigInt(n).toString());
  return `F${floor} · R${q},${r}${bookSuffix(slot, page)}`;
}

const GAP = '[\\s·]*';
const ADDRESS = new RegExp(
  `^F${GAP}(-?\\d+)${GAP}R${GAP}(-?\\d+)\\s*,\\s*(-?\\d+)` +
    `(?:${GAP}W${GAP}(\\d+)${GAP}S${GAP}(\\d+)${GAP}V${GAP}(\\d+)(?:${GAP}P${GAP}(\\d+))?)?$`,
  'i',
);

/** Returns null for anything that is not a real address. */
export function parseAddress(input: string): Location | null {
  const match = ADDRESS.exec(input.trim().replaceAll('−', '-'));
  if (!match) return null;
  const numbers = match.slice(1, 4) as [string, string, string];
  if (numbers.some((n) => n.length > MAX_TYPED_DIGITS)) return null;
  const [floor, q, r] = numbers.map((n) => BigInt(n).toString()) as [string, string, string];
  const location = place(floor, q, r);
  if (match[4] === undefined) return location;
  const [wall, shelf, volume] = match.slice(4, 7).map(Number) as [number, number, number];
  const inRange = (n: number, max: number) => n >= 1 && n <= max;
  if (!inRange(wall, WALLS) || !inRange(shelf, SHELVES) || !inRange(volume, VOLUMES)) return null;
  location.slot = toSlot(wall, shelf, volume);
  if (match[7] !== undefined) {
    if (!inRange(Number(match[7]), PAGES)) return null;
    location.page = Number(match[7]);
  }
  return location;
}
