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
interface RoomMarks {
  drawings: Map<number, Drawing>;
  /** Newest drawing the server has sent, so a refresh asks only for later ones. */
  last: number;
  loading: boolean;
  loaded: boolean;
  /** When it was last fetched. */
  time: number;
  /** Goes up on every change, so the picture knows when to redraw. */
  version: number;
}

/** With Vercel's 5-minute copies, others' marks appear after about 5 minutes. */
export const REFRESH_SECONDS = 150;
const ROOMS_KEPT = 600;
/** Rooms seen from afar are looked at again this often. */
const FAR_REFRESH = 10 * 60 * 1000;
const PAGES_AT_ONCE = 20;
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

function roomMarks(room: string): RoomMarks {
  let marks = rooms.get(room);
  if (!marks) marks = { drawings: new Map(), last: 0, loading: false, loaded: false, time: 0, version: 0 };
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
  marks.last = Math.max(marks.last, drawing.id);
  if (marks.drawings.has(drawing.id)) return;
  marks.drawings.set(drawing.id, drawing);
  marks.version++;
}

/** Notes that these rooms are being fetched, and shows what this player drew there lately, which shared copies may not have yet. */
function begin(wanted: Map<string, RoomMarks>) {
  const mine = recentlyMine();
  for (const [room, marks] of wanted) {
    marks.loading = true;
    if (marks.loaded) continue;
    for (const { room: where, time: _, ...drawing } of mine) {
      if (where !== room || marks.drawings.has(drawing.id)) continue;
      marks.drawings.set(drawing.id, drawing);
      marks.version++;
    }
  }
}

/**
 * Fetches rooms not seen yet, nearest first and many at a time, for as long as `wanted` says so. With `again`, also the
 * ones seen longest ago, but only one request's worth.
 */
export async function survey(names: string[], again: boolean, wanted: () => boolean) {
  const all = names.map((room) => [room, roomMarks(room)] as const).filter(([, marks]) => !marks.loading);
  const missing = all.filter(([, marks]) => !marks.loaded);
  const old = again ? all.filter(([, marks]) => marks.loaded && Date.now() - marks.time > FAR_REFRESH).sort(([, a], [, b]) => a.time - b.time).slice(0, LIMITS.roomsAtOnce) : [];
  const batches = [old];
  for (let i = 0; i < missing.length; i += LIMITS.roomsAtOnce) batches.push(missing.slice(i, i + LIMITS.roomsAtOnce));
  for (const batch of batches.map((each) => new Map(each))) {
    if (!batch.size) continue;
    if (!wanted()) return;
    begin(batch);
    try {
      let after = 0;
      for (let page = 0; page < PAGES_AT_ONCE; page++) {
        const { complete, drawings } = await api.drawingsAfter([...batch.keys()], after);
        for (const { room, ...drawing } of drawings) receive(batch.get(room)!, drawing);
        if (complete || !drawings.length) break;
        after = drawings.at(-1)!.id;
      }
      for (const marks of batch.values()) Object.assign(marks, { loaded: true, time: Date.now() });
    } catch (error) {
      console.warn(error); // tried again at the next refresh
      return;
    } finally {
      for (const marks of batch.values()) marks.loading = false;
    }
  }
}

/** Fetches the drawings in these rooms, unless all of them have been seen. `again` looks for new ones. */
export async function refresh(names: string[], again: boolean) {
  const wanted = new Map(names.map((room) => [room, roomMarks(room)] as const).filter(([, marks]) => !marks.loading));
  if (![...wanted.values()].some((marks) => again || !marks.loaded)) return;
  begin(wanted);
  try {
    const { complete, drawings } = await api.drawingsNear([...wanted.keys()]);
    if (complete) {
      for (const { room, ...drawing } of drawings) receive(wanted.get(room)!, drawing);
      for (const marks of wanted.values()) Object.assign(marks, { loaded: true, time: Date.now() });
    } else await Promise.all([...wanted].map(([room, marks]) => refreshRoom(room, marks)));
  } catch (error) {
    // The next refresh tries again. Missing marks are not worth interrupting anyone for.
    console.warn(error);
  } finally {
    for (const marks of wanted.values()) marks.loading = false;
  }
}

/** For crowded places: one room at a time, asking only for drawings not seen yet. */
async function refreshRoom(room: string, marks: RoomMarks) {
  for (let page = 0; page < PAGES_AT_ONCE; page++) {
    const { drawings, more } = await api.drawings(room, marks.last);
    for (const drawing of drawings) receive(marks, drawing);
    if (!more) break;
  }
  Object.assign(marks, { loaded: true, time: Date.now() });
}

let unsentId = -1;
const unsent: (Drawing & { room: string })[] = [];
let sending = false;

/** Shows the player's strokes at once, and saves them in the background. */
export function addMine(room: string, surface: Surface, lines: Lines) {
  const marks = roomMarks(room);
  for (const part of inParts(lines)) {
    const drawing = { id: unsentId--, surface, ...part };
    marks.drawings.set(drawing.id, drawing);
    unsent.push({ ...drawing, room });
  }
  marks.version++;
  void send();
}

async function send() {
  if (sending) return;
  sending = true;
  const { setProblem } = useInterface.getState();
  while (unsent.length) {
    const { id, room, ...lines } = unsent[0]!;
    try {
      const saved = await api.draw({ room, ...lines });
      const drawing = { id: saved.id, ...lines };
      const marks = rooms.get(room);
      if (marks) {
        marks.drawings.delete(id);
        marks.drawings.set(saved.id, drawing);
      }
      rememberMine({ ...drawing, room, time: Date.now() });
      unsent.shift();
      setProblem('');
    } catch (error) {
      if (error instanceof ApiError && error.status === 400) {
        // It will never be accepted, so do not let it hold up the rest.
        console.error(error);
        unsent.shift();
        const marks = rooms.get(room);
        if (marks?.drawings.delete(id)) marks.version++;
        continue;
      }
      setProblem(`Your drawing is not saved yet. ${error instanceof ApiError ? error.message : ''} Keep this page open.`);
      await new Promise((done) => setTimeout(done, RETRY_SECONDS * 1000));
    }
  }
  sending = false;
}

window.addEventListener('beforeunload', (event) => {
  if (unsent.length) event.preventDefault(); // the browser asks before closing
});
