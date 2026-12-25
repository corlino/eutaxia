import { bookTitle, findText, findTitle, openBook, phrasePosition, SearchError, type BookText } from '../engine/books.ts';
import { CLOTHS, hex, inkblotSeed, roomCloths, roomKey, sha256 } from '../engine/fingerprints.ts';
import { gap } from '../engine/digits.ts';
import { drawInkblot } from '../engine/inkblot.ts';
import { applySteps, displayAddress, originRoom, plainAddress, type Location, type Origin } from '../engine/location.ts';
import { generator, newSeed } from '../engine/random.ts';
import { classify, kindOf, type Room } from '../engine/rooms.ts';
import { paintBinding } from './binding.ts';

/** Rebuilding a search result takes a whole book's work, so keep the last few. */
const origins = new Map<string, Room>();
const ORIGINS_KEPT = 4;

function remember(origin: Origin, room: Room): Room {
  const id = JSON.stringify(origin);
  origins.delete(id);
  origins.set(id, room);
  if (origins.size > ORIGINS_KEPT) origins.delete(origins.keys().next().value!);
  return room;
}

const resolve = ({ origin, steps }: Location): Room =>
  applySteps(remember(origin, origins.get(JSON.stringify(origin)) ?? originRoom(origin)), steps);

const slotOf = (location: Location) => {
  if (location.slot === undefined) throw new Error('This location is a room, not a book.');
  return location.slot;
};

const stay = { floor: 0, q: 0, r: 0 };

const api = {
  async describe(location: Location) {
    const room = resolve(location);
    const key = await roomKey(room);
    return {
      address: displayAddress(room, location.slot, location.page),
      /** Null means the address is too long to paste and needs a short code. */
      plain: plainAddress(room, location.slot, location.page),
      ...classify(room),
      kind: kindOf(room),
      roomKey: hex(key),
    };
  },

  /** Floors and rooms from one location to another, or null if they are more than `most` apart. */
  apart(from: Location, to: Location, most: number): Location['steps'] | null {
    const a = resolve(from);
    const b = resolve(to);
    const floor = gap(a.floor, b.floor, most);
    const q = gap(a.q, b.q, most);
    const r = gap(a.r, b.r, most);
    return floor === null || q === null || r === null ? null : { floor, q, r };
  },

  async cover(location: Location) {
    const room = resolve(location);
    const slot = slotOf(location);
    const key = await roomKey(room);
    return { title: bookTitle(room, slot), inkblot: drawInkblot(await inkblotSeed(key, slot)), cloth: CLOTHS[roomCloths(key)[slot]!]! };
  },

  /** The texture behind a cover's title and inkblot. See BINDING for its size. */
  async binding(location: Location) {
    const slot = slotOf(location);
    const key = await roomKey(resolve(location));
    return paintBinding(await inkblotSeed(key, slot), CLOTHS[roomCloths(key)[slot]!]!);
  },

  /** Cloth of every book in rooms around a location, for drawing shelves. */
  async cloths(location: Location, around: Location['steps'][]) {
    const here = resolve(location);
    return Promise.all(around.map(async (steps) => roomCloths(await roomKey(applySteps(here, steps)))));
  },

  /** Names of rooms around a location, which drawings are saved under. */
  async roomKeys(location: Location, around: Location['steps'][]) {
    const here = resolve(location);
    return Promise.all(around.map(async (steps) => hex(await roomKey(applySteps(here, steps)))));
  },

  /** Where the searched phrase is, if this is the very book that search found. */
  mark(location: Location) {
    const { origin, steps, slot } = location;
    if (origin.kind !== 'text' || steps.floor || steps.q || steps.r) return null;
    const found = findText(origin.phrase, origin.seed);
    if (found.slot !== slot) return null;
    return { ...phrasePosition(origin.phrase, generator(origin.seed)), length: origin.phrase.length };
  },

  open(location: Location): BookText {
    return openBook(resolve(location), slotOf(location));
  },

  fingerprint: async (book: BookText) => hex(await sha256(book)),

  searchText(phrase: string) {
    const origin: Origin = { kind: 'text', phrase: phrase.toUpperCase(), seed: newSeed() };
    const { room, slot, page, offset } = findText(phrase, origin.seed);
    remember(origin, room);
    return { location: { origin, steps: stay, slot, page } satisfies Location, offset };
  },

  searchTitle(title: string) {
    const origin: Origin = { kind: 'title', title: title.toUpperCase().trim(), seed: newSeed() };
    const { room, slot } = findTitle(title, origin.seed);
    remember(origin, room);
    return { location: { origin, steps: stay, slot } satisfies Location };
  },
};

export type LibraryApi = typeof api;
export type Request = { id: number; call: keyof LibraryApi; args: unknown[] };
export type Reply = { id: number; ok: true; value: unknown } | { id: number; ok: false; error: string; expected: boolean };

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  let reply: Reply;
  try {
    const run = api[data.call] as (...args: unknown[]) => unknown;
    reply = { id: data.id, ok: true, value: await run(...data.args) };
  } catch (error) {
    reply = { id: data.id, ok: false, error: error instanceof Error ? error.message : String(error), expected: error instanceof SearchError };
  }
  const moved = reply.ok && reply.value instanceof Uint8Array ? [reply.value.buffer as ArrayBuffer] : [];
  self.postMessage(reply, { transfer: moved });
};
