import { LIMITS, type Drawing, type Surface } from '../../server/shared.ts';
import type { Location } from '../engine/location.ts';
import { inParts, type Lines } from '../world/strokes.ts';
import { library } from '../worker/library.ts';
import { api, ApiError } from './api.ts';
import { useInterface } from './state.ts';

/**
 * Everyone's drawings in the rooms nearby. Others' marks arrive with the world refresh, and a
 * player's own show at once and stay in view while the shared copy catches up.
 */
export interface RoomMarks {
  drawings: Map<number, Drawing>;
  /** Everyone's, in the order they came, so a picture of the room can add just the new ones. */
  shared: Drawing[];
  /** What this player has drawn since opening the page, which must show at once. */
  mine: Drawing[];
  /** Goes up if a drawing is taken away, so pictures of the room must start again. */
  removed: number;
  /** How much of the room has been fetched, and how much is on its way. */
  known: 0 | Share;
  loading: 0 | Share;
  /** Newest drawing in the whole library when it was fetched, so a refresh asks only for later ones. */
  upTo: number;
  /** When it was last fetched. */
  time: number;
}
/** How much of a room matters: only its outside, or all of it. */
export type Share = 1 | 2;
/** Rooms, and how much of each is wanted. */
export type Wanted = (readonly [room: string, share: Share])[];

/** With Vercel's 5-minute copies, others' marks appear after about 5 minutes. */
export const REFRESH_SECONDS = 150;
const ROOMS_KEPT = 600;
/** Rooms seen from afar are looked at again this often. */
const FAR_REFRESH = 10 * 60 * 1000;
/** A drawing being saved while another is read can come out of order, so refreshes look back this many. */
const OVERLAP = 20;
const RETRY_SECONDS = 15;
const MINE = 'library.recent-drawings';
/** Longer than any cached copy can lag behind. */
const MINE_KEPT = 12 * 60 * 1000;

type Mine = Drawing & { room: string; time: number };
const rooms = new Map<string, RoomMarks>();
const names = new Map<string, string>();

function recentlyMine(): Mine[] {
  try {
    const all = JSON.parse(localStorage.getItem(MINE) ?? '[]') as Mine[];
    return all.filter((mark) => Date.now() - mark.time < MINE_KEPT);
  } catch {
    return [];
  }
}
function rememberMine(mark: Mine) {
  try {
    localStorage.setItem(MINE, JSON.stringify([...recentlyMine(), mark]));
  } catch {
    // Only means the mark may vanish for a few minutes after reloading the page.
  }
}

/** The names rooms are saved under. Worked out once each, since some addresses are huge. */
export async function roomNames(origin: Location['origin'], around: Location['steps'][]): Promise<string[]> {
  const prefix = JSON.stringify(origin);
  const id = (s: Location['steps']) => `${prefix} ${s.floor},${s.q},${s.r}`;
  const missing = around.filter((steps) => !names.has(id(steps)));
  if (missing.length) {
    const found = await library.roomKeys({ origin, steps: { floor: 0, q: 0, r: 0 } }, missing);
    if (names.size > 4000) names.clear();
    missing.forEach((steps, i) => names.set(id(steps), found[i]!));
    if (missing.length < around.length) return roomNames(origin, around);
  }
  return around.map((steps) => names.get(id(steps))!);
}

/** The names already worked out, at once. */
export function namesKnown(origin: Location['origin'], around: Location['steps'][]): (string | undefined)[] {
  const prefix = JSON.stringify(origin);
  return around.map((s) => names.get(`${prefix} ${s.floor},${s.q},${s.r}`));
}

function roomMarks(room: string): RoomMarks {
  let marks = rooms.get(room);
  if (!marks) marks = { drawings: new Map(), shared: [], mine: [], removed: 0, known: 0, loading: 0, upTo: 0, time: 0 };
  // Keep the most recently used rooms at the end.
  rooms.delete(room);
  rooms.set(room, marks);
  if (rooms.size > ROOMS_KEPT) rooms.delete(rooms.keys().next().value!);
  return marks;
}

export const marksIn = (room: string) => rooms.get(room);

/** How many saved drawings are in view, for the ?debug readout. */
export function countMarks(shown: Iterable<string>) {
  let count = 0;
  for (const room of shown) for (const id of rooms.get(room)?.drawings.keys() ?? []) if (id > 0) count++;
  return count;
}

function receive(marks: RoomMarks, drawing: Drawing) {
  if (marks.drawings.has(drawing.id)) return;
  marks.drawings.set(drawing.id, drawing);
  marks.shared.push(drawing);
}

/** Fetches what is new in these rooms, however many replies that takes. */
async function gather(wanted: Wanted, after: number) {
  if (!wanted.length) return;
  const batch = new Map(wanted.map(([room, share]) => [room, { share, marks: roomMarks(room) }]));
  const mine = recentlyMine();
  for (const [room, { share, marks }] of batch) {
    marks.loading = Math.max(marks.loading, share) as Share;
    // What this player drew there lately may not be in shared copies yet.
    if (!marks.known) for (const { room: where, time: _, ...drawing } of mine) if (where === room) receive(marks, drawing);
  }
  const named = (which: Share) => wanted.filter(([, share]) => share === which).map(([room]) => room);
  try {
    for (;;) {
      const { complete, latest, drawings } = await api.around(named(2), named(1), after);
      for (const { room, ...drawing } of drawings) {
        const marks = batch.get(room)?.marks;
        if (marks) receive(marks, drawing);
      }
      if (complete || !drawings.length) {
        for (const { share, marks } of batch.values()) Object.assign(marks, { known: Math.max(marks.known, share), upTo: latest, time: Date.now() });
        return;
      }
      after = drawings.at(-1)!.id;
    }
  } catch (error) {
    // The next refresh tries again. Missing marks are not worth interrupting anyone for.
    console.warn(error);
  } finally {
    for (const { share, marks } of batch.values()) if (marks.loading === share) marks.loading = 0;
  }
}

/** Fetches whichever of these rooms have not been seen yet, nearest first and many at a time. */
export async function fetchRooms(wanted: Wanted) {
  const missing = wanted.filter(([room, share]) => {
    const { known, loading } = roomMarks(room);
    return known < share && loading < share;
  });
  const batches: Promise<void>[] = [];
  for (let i = 0; i < missing.length; i += LIMITS.roomsAtOnce) batches.push(gather(missing.slice(i, i + LIMITS.roomsAtOnce), 0));
  await Promise.all(batches);
}

/** Looks for new drawings in all of `near`, and in whichever of the others have waited longest, with one request. */
export async function refreshRooms(near: string[], others: Wanted) {
  const ready = ([room, share]: Wanted[number]) => roomMarks(room).known >= share && !roomMarks(room).loading;
  const age = ([room]: Wanted[number]) => Date.now() - roomMarks(room).time;
  const old = others.filter((each) => ready(each) && age(each) > FAR_REFRESH).sort((a, b) => age(b) - age(a));
  const all = [...near.map((room) => [room, 2] as const).filter(ready), ...old].slice(0, LIMITS.roomsAtOnce);
  await gather(all, Math.max(0, Math.min(...all.map(([room]) => roomMarks(room).upTo)) - OVERLAP));
}

let unsentId = -1;
type Unsent = Drawing & { room: string };
const unsent: Unsent[] = [];
/** Those on their way to the server now. */
const leaving = new Set<Unsent>();
let sending = false;

/** Shows the player's strokes at once, and saves them in the background. */
export function addMine(room: string, surface: Surface, lines: Lines) {
  const marks = roomMarks(room);
  for (const part of inParts(lines)) {
    const drawing = { id: unsentId--, surface, ...part };
    marks.drawings.set(drawing.id, drawing);
    marks.mine.push(drawing);
    unsent.push({ ...drawing, room });
  }
  void send();
}

/** Saves one drawing. Fails only if it is worth trying again. */
async function save(item: Unsent) {
  const { id, room, ...lines } = item;
  leaving.add(item);
  try {
    const saved = await api.draw({ room, ...lines });
    const drawing = { id: saved.id, ...lines };
    const marks = rooms.get(room);
    if (marks) {
      marks.drawings.delete(id);
      marks.drawings.set(saved.id, drawing);
    }
    rememberMine({ ...drawing, room, time: Date.now() });
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 400)) throw error;
    // It will never be accepted, so do not let it hold up the rest.
    console.error(error);
    const marks = rooms.get(room);
    if (marks?.drawings.delete(id)) {
      marks.mine = marks.mine.filter((drawing) => drawing.id !== id);
      marks.removed++;
    }
  } finally {
    leaving.delete(item);
  }
  unsent.splice(unsent.indexOf(item), 1);
}

async function send() {
  if (sending) return;
  sending = true;
  const { setProblem } = useInterface.getState();
  for (let item; (item = unsent.find((each) => !leaving.has(each))); ) {
    try {
      await save(item);
      setProblem('');
    } catch (error) {
      setProblem(`Your drawing is not saved yet. ${error instanceof ApiError ? error.message : ''} Keep this page open.`);
      await new Promise((done) => setTimeout(done, RETRY_SECONDS * 1000));
    }
  }
  sending = false;
}

/** Sends everything now instead of one at a time, since the page may be about to close. */
export function sendAll() {
  for (const item of unsent) if (!leaving.has(item)) save(item).catch(() => void send());
}

window.addEventListener('beforeunload', (event) => {
  if (unsent.length) event.preventDefault(); // the browser asks before closing
});
