import { applySteps, originRoom, type Location, type Origin } from '../engine/location.ts';
import type { Room } from '../engine/rooms.ts';
import { titleReader } from '../engine/titles.ts';

/** Kept apart from the main worker, so reading spines never holds up opening a book. */
export type TitlesRequest = { id: number; room: Location; slots: number[] };
export type TitlesReply = { id: number; titles: string[] };

let start: { id: string; room: Room } | undefined;
let reader: { id: string; read: (slot: number) => string } | undefined;

function readerFor({ origin, steps }: Location) {
  const id = JSON.stringify([origin, steps]);
  if (reader?.id === id) return reader.read;
  const from = JSON.stringify(origin satisfies Origin);
  if (start?.id !== from) start = { id: from, room: originRoom(origin) };
  reader = { id, read: titleReader(applySteps(start.room, steps)) };
  return reader.read;
}

self.onmessage = ({ data }: MessageEvent<TitlesRequest>) => {
  const read = readerFor(data.room);
  self.postMessage({ id: data.id, titles: data.slots.map(read) } satisfies TitlesReply);
};
