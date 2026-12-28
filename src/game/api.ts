import type { AdminItem, Drawing, Post, Surface } from '../../server/shared.ts';
import type { Location } from '../engine/location.ts';

export class ApiError extends Error {
  override name = 'ApiError';
  /** 0 when the server could not be reached at all. */
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function call<T>(path: string, data?: unknown, init: RequestInit = {}): Promise<T> {
  let reply: Response;
  try {
    reply = await fetch(`/api${path}`, {
      ...init,
      method: data === undefined ? 'GET' : 'POST',
      headers: { ...(data !== undefined && { 'content-type': 'application/json' }), ...init.headers },
      ...(data !== undefined && { body: JSON.stringify(data) }),
    });
  } catch {
    throw new ApiError('The library cannot be reached. Check your connection.', 0);
  }
  const value = (await reply.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!reply.ok || !value) throw new ApiError(value?.error ?? 'The library is not answering. Try again soon.', reply.status);
  return value;
}

const secretly = (secret: string) => ({ headers: { authorization: `Bearer ${secret}` } });

export const api = {
  // Sorted, so everyone near the same rooms shares one saved copy.
  drawingsNear: (rooms: string[]) => call<{ complete: boolean; drawings: (Drawing & { room: string })[] }>(`/drawings?rooms=${[...rooms].sort().join()}`),
  /** One page of the same, oldest first. */
  drawingsAfter: (rooms: string[], after: number) => call<{ complete: boolean; drawings: (Drawing & { room: string })[] }>(`/drawings?rooms=${[...rooms].sort().join()}&after=${after}`),
  drawings: (room: string, after: number) => call<{ drawings: Drawing[]; more: boolean }>(`/rooms/${room}/drawings${after ? `?after=${after}` : ''}`),
  // keepalive lets a save finish even if the page is closing.
  draw: (drawing: { room: string; surface: Surface; strokes: number[][]; widths?: number[][] }) => call<{ id: number }>('/drawings', drawing, { keepalive: true }),
  posts: () => call<{ posts: Post[] }>('/posts'),
  post: (name: string, message: string) => call<{ post: Post }>('/posts', { name, message }),
  saveCode: (location: Location) => call<{ code: string }>('/codes', location),
  loadCode: (code: string) => call<{ location: Location }>(`/codes/${code}`),
  adminRecent: (secret: string, kind: AdminItem['kind'], options: { before?: number; room?: string } = {}) => {
    const query = new URLSearchParams({ kind });
    if (options.before !== undefined) query.set('before', String(options.before));
    if (options.room) query.set('room', options.room);
    return call<{ items: AdminItem[]; more: boolean }>(`/admin/recent?${query}`, undefined, secretly(secret));
  },
  adminHide: (secret: string, kind: AdminItem['kind'], id: number, hidden: boolean) => call('/admin/hide', { kind, id, hidden }, secretly(secret)),
};
