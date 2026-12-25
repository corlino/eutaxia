import { SearchError } from '../engine/books.ts';
import type { LibraryApi, Reply, Request } from './library.worker.ts';

const worker = new Worker(new URL('./library.worker.ts', import.meta.url), { type: 'module' });
const waiting = new Map<number, { resolve: (value: never) => void; reject: (error: Error) => void }>();
let lastId = 0;

worker.onmessage = ({ data }: MessageEvent<Reply>) => {
  const caller = waiting.get(data.id);
  waiting.delete(data.id);
  if (data.ok) caller?.resolve(data.value as never);
  else caller?.reject(data.expected ? new SearchError(data.error) : new Error(data.error));
};
worker.onerror = (event) => {
  for (const { reject } of waiting.values()) reject(new Error(event.message || 'The library worker stopped.'));
  waiting.clear();
};

type Remote = {
  [K in keyof LibraryApi]: (...args: Parameters<LibraryApi[K]>) => Promise<Awaited<ReturnType<LibraryApi[K]>>>;
};

const call = (name: keyof LibraryApi) => (...args: unknown[]) =>
  new Promise((resolve, reject) => {
    const id = ++lastId;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, call: name, args } satisfies Request);
  });

/** The library's heavy maths, run off the main thread so the game never stutters. */
export const library = {
  describe: call('describe'),
  cover: call('cover'),
  binding: call('binding'),
  open: call('open'),
  cloths: call('cloths'),
  mark: call('mark'),
  apart: call('apart'),
  roomKeys: call('roomKeys'),
  fingerprint: call('fingerprint'),
  searchText: call('searchText'),
  searchTitle: call('searchTitle'),
} as Remote;
