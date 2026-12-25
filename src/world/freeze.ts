import { CODE_LETTERS, SURFACES } from '../../server/shared.ts';
import { BOOKS_PER_ROOM, SHELVES, VOLUMES } from '../engine/constants.ts';
import { hex, roomKey, sha256 } from '../engine/fingerprints.ts';
import { applySteps, displayAddress, originRoom, place, type Location } from '../engine/location.ts';
import { classify, DOORWAYS } from '../engine/rooms.ts';
import { bookPlace, SPACING, STOREY } from './plan.ts';
import { toUnits } from './strokes.ts';
import { isDeskSide, onSurface } from './surfaces.ts';

/**
 * Everything saved marks and codes rely on besides the book formula: where a saved drawing appears,
 * where each book stands, how rooms join, and what a saved code leads to. Kept in frozen.json.
 */
const mm = (values: readonly number[]) => values.map((n) => Math.round(n * 1000) || 0);

/** Codes exactly as they are saved. Never edit these: real ones look the same and must keep working. */
export const SAVED: Location[] = [
  { origin: { kind: 'place', floor: '-7', q: '200', r: '-199' }, steps: { floor: 3, q: -2, r: 1 }, slot: 671, page: 410 },
  { origin: { kind: 'text', phrase: 'MEET ME HERE, ONCE.', seed: [1, 2, 3, 4294967295] }, steps: { floor: 1, q: 0, r: -2 }, slot: 5, page: 9 },
  { origin: { kind: 'text', phrase: 'A', seed: [4000000000, 0, 7, 9] }, steps: { floor: 0, q: 0, r: 0 } },
  { origin: { kind: 'title', title: 'TEN LETTER', seed: [5, 6, 7, 8] }, steps: { floor: -40, q: 1000000, r: 0 }, slot: 0 },
];

export async function worldShape() {
  const shelves = Array.from({ length: BOOKS_PER_ROOM }, (_, slot) => {
    const { angle, along, bottom } = bookPlace(slot);
    return [angle, ...mm([along, bottom])];
  });
  const kinds = [];
  for (let floor = -3; floor <= 3; floor++) for (let q = -3; q <= 3; q++) for (let r = -3; r <= 3; r++) {
    const { type, facing } = classify(originRoom(place(floor, q, r).origin));
    kinds.push(`${type[0]}${facing}`);
  }
  const fingerprint = async (value: unknown) => hex(await sha256(new TextEncoder().encode(JSON.stringify(value))));
  return {
    letters: CODE_LETTERS,
    apart: mm([SPACING, STOREY]),
    doorways: DOORWAYS,
    /** Saved numbers in one metre. */
    unitsPerMetre: toUnits(1),
    /** Middle and one corner of each surface, in millimetres, for the first surfaces. Later ones are checked in freeze.test.ts. */
    surfaces: Object.fromEntries(SURFACES.filter((name) => !isDeskSide(name)).map((name) => [name, [mm(onSurface(name, 0, 0)), mm(onSurface(name, 0.5, 1.5))]])),
    /** The first and last books, then all of them. */
    books: { first: shelves[0], endOfShelf: shelves[VOLUMES - 1], bottomLeft: shelves[(SHELVES - 1) * VOLUMES], last: shelves.at(-1), all: await fingerprint(shelves) },
    rooms: await fingerprint(kinds),
    codes: await Promise.all(SAVED.map(async (saved) => {
      const room = applySteps(originRoom(saved.origin), saved.steps);
      return { address: displayAddress(room, saved.slot, saved.page), room: hex(await roomKey(room)) };
    })),
  };
}
