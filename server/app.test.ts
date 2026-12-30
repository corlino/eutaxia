import { beforeAll, describe, expect, it } from 'vitest';
import { localApp } from './local.js';
import { LIMITS } from './shared.js';

let app: Awaited<ReturnType<typeof localApp>>['app'];
let visitor = 0;
beforeAll(async () => {
  ({ app } = await localApp());
});

/** Every call comes from a new connection unless `ip` is given. */
const send = (path: string, data?: unknown, { ip = `10.0.0.${visitor++}`, secret = '' } = {}) =>
  app.request(`/api${path}`, {
    method: data === undefined ? 'GET' : 'POST',
    headers: { 'x-real-ip': ip, 'content-type': 'application/json', ...(secret && { authorization: `Bearer ${secret}` }) },
    ...(data !== undefined && { body: JSON.stringify(data) }),
  });
const room = (n: number) => n.toString(16).padStart(64, '0');
const mark = (n: number) => ({ room: room(n), surface: 'floor', strokes: [[0, 0, 10, 10]] });

describe('drawings', () => {
  it('are shared by room, in order, and cached for five minutes', async () => {
    await send('/drawings', mark(1));
    await send('/drawings', { ...mark(1), surface: 'wall-3', strokes: [[1, 2, 3, 4], [-5, 6]] });
    await send('/drawings', mark(2));
    const reply = await send(`/rooms/${room(1)}/drawings`);
    expect(reply.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=300');
    const { drawings, more } = await reply.json();
    expect(more).toBe(false);
    expect(drawings.map((d: { surface: string }) => d.surface)).toEqual(['floor', 'wall-3']);
    expect(drawings[1].strokes).toEqual([[1, 2, 3, 4], [-5, 6]]);
    const later = await (await send(`/rooms/${room(1)}/drawings?after=${drawings[0].id}`)).json();
    expect(later.drawings).toEqual([drawings[1]]);
  });
  it('keep a width for each point, and do without in older drawings', async () => {
    await send('/drawings', { ...mark(7), widths: [[30, 80]] });
    await send('/drawings', mark(7));
    const { drawings } = await (await send(`/rooms/${room(7)}/drawings`)).json();
    expect(drawings[0].widths).toEqual([[30, 80]]);
    expect(drawings[1]).not.toHaveProperty('widths');
    expect((await (await send(`/drawings?rooms=${room(7)}`)).json()).drawings[0].widths).toEqual([[30, 80]]);
    for (const widths of [[], [[30]], [[30, 80, 30]], [[30, 80], [30]], [[30, 101]], [[9, 30]], [[30.5, 30]]]) {
      expect((await send('/drawings', { ...mark(8), widths })).status).toBe(400);
    }
  });
  it('refuse anything malformed or oversized', async () => {
    const long = Array.from({ length: LIMITS.points + 1 }, () => [1, 1]);
    for (const bad of [
      { ...mark(3), room: 'F0 R0,0' }, { ...mark(3), surface: 'roof' }, { ...mark(3), strokes: [] }, { ...mark(3), strokes: [[1, 2, 3]] },
      { ...mark(3), strokes: [[0.5, 1]] }, { ...mark(3), strokes: [[0, 99999]] }, { ...mark(3), strokes: [long.flat()] }, { ...mark(3), extra: 1 }, 'text', null,
    ]) expect((await send('/drawings', bad)).status).toBe(400);
    expect((await send('/drawings', { ...mark(3), strokes: [['x'.repeat(70_000)]] })).status).toBe(400);
    expect((await (await send(`/rooms/${room(3)}/drawings`)).json()).drawings).toEqual([]);
  });
  it('come for several rooms at once, unless there are too many', async () => {
    const near = async (...rooms: string[]) => send(`/drawings?rooms=${rooms.join()}`);
    await send('/drawings', mark(20));
    await send('/drawings', { ...mark(21), surface: 'ceiling' });
    const reply = await near(room(20), room(21), room(22));
    expect(reply.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=300');
    const { complete, drawings } = await reply.json();
    expect([complete, ...drawings.map((d: { room: string; surface: string }) => [d.room, d.surface])]).toEqual([true, [room(20), 'floor'], [room(21), 'ceiling']]);
    for (let i = 0; i < LIMITS.drawingsPerPage; i++) await send('/drawings', mark(23), { ip: `10.2.0.${i}` });
    expect(await (await near(room(23))).json()).toMatchObject({ complete: true });
    expect(await (await near(room(20), room(23))).json()).toEqual({ complete: false, drawings: [] });
    for (const bad of ['', 'F0', Array.from({ length: LIMITS.roomsAtOnce + 1 }, (_, i) => room(i)).join()]) expect((await send(`/drawings?rooms=${bad}`)).status).toBe(400);
    expect((await send('/drawings')).status).toBe(400);
  });
  it('come in pages', async () => {
    for (let i = 0; i < LIMITS.drawingsPerPage + 1; i++) await send('/drawings', mark(4), { ip: `10.1.0.${i}` });
    const first = await (await send(`/rooms/${room(4)}/drawings`)).json();
    expect([first.drawings.length, first.more]).toEqual([LIMITS.drawingsPerPage, true]);
    const second = await (await send(`/rooms/${room(4)}/drawings?after=${first.drawings.at(-1).id}`)).json();
    expect([second.drawings.length, second.more]).toEqual([1, false]);
  });
  it('are limited per connection, even all at once, without affecting others', async () => {
    const replies = await Promise.all(Array.from({ length: LIMITS.rate.drawing.most + 5 }, () => send('/drawings', mark(5), { ip: 'busy' })));
    expect(replies.filter((r) => r.status === 201)).toHaveLength(LIMITS.rate.drawing.most);
    expect(replies.filter((r) => r.status === 429)).toHaveLength(5);
    expect((await send('/drawings', mark(5))).status).toBe(201);
  });
});

describe('drawings seen from afar', () => {
  it('come a page at a time from many rooms at once', async () => {
    const rooms = Array.from({ length: LIMITS.roomsAtOnce }, (_, i) => room(5000 + i));
    for (let i = 0; i < 105; i++) await send('/drawings', mark(5000 + (i % 3)));
    const page = async (after: number) => (await send(`/drawings?rooms=${rooms.join()}&after=${after}`)).json();
    const first = await page(0);
    expect([first.complete, first.drawings.length]).toEqual([false, LIMITS.drawingsPerPage]);
    const second = await page(first.drawings.at(-1).id);
    expect([second.complete, second.drawings.length]).toEqual([true, 5]);
    expect(new Set([...first.drawings, ...second.drawings].map((d: { id: number }) => d.id)).size).toBe(105);
    expect((await send(`/drawings?rooms=${[...rooms, room(1)].join()}&after=0`)).status).toBe(400);
  });
});

describe('drawings around a player', () => {
  const around = async (rooms: string[], after = 0) => (await send(`/around?rooms=${rooms.join()}&after=${after}`)).json();
  it('come many at a time, and later only what is new', async () => {
    const rooms = [room(6000), room(6001)];
    expect(await around(rooms)).toMatchObject({ complete: true, drawings: [] });
    for (let i = 0; i < 130; i++) await send('/drawings', mark(6000 + (i % 2)), { ip: `10.3.0.${i}` });
    const first = await around(rooms);
    expect([first.complete, first.drawings.length]).toEqual([true, 130]);
    await send('/drawings', mark(6001), { ip: '10.3.1.1' });
    const later = await around(rooms, first.latest);
    expect(later.drawings.map((d: { room: string }) => d.room)).toEqual([room(6001)]);
    expect(later.latest).toBeGreaterThan(first.latest);
  });
  it('are cut into replies Vercel can carry, losing nothing', async () => {
    const line = () => Array.from({ length: LIMITS.points * 2 }, () => Math.round(Math.random() * 14000 - 7000));
    for (let i = 0; i < 90; i++) expect((await send('/drawings', { ...mark(6100), strokes: [line()], widths: [Array.from({ length: LIMITS.points }, () => 10 + Math.round(Math.random() * 90))] }, { ip: `10.4.0.${i}` })).status).toBe(201);
    let after = 0;
    const seen: number[] = [];
    let replies = 0;
    for (let complete = false; !complete; replies++) {
      const text = await (await send(`/around?rooms=${room(6100)}&after=${after}`)).text();
      expect(text.length).toBeLessThan(4_000_000);
      const reply = JSON.parse(text);
      expect(reply.drawings.length).toBeGreaterThan(0);
      seen.push(...reply.drawings.map((d: { id: number }) => d.id));
      [after, complete] = [seen.at(-1)!, reply.complete];
    }
    expect(replies).toBeGreaterThan(1);
    expect(new Set(seen).size).toBe(90);
  });
  it('leave out inner walls and desks from afar', async () => {
    for (const surface of ['wall-1', 'desk', 'desk-left', 'outer-2', 'frame-1', 'floor']) await send('/drawings', { ...mark(6200), surface });
    const surfaces = async (query: string) => (await (await send(`/around?${query}&after=0`)).json()).drawings.map((d: { surface: string }) => d.surface);
    expect(await surfaces(`outside=${room(6200)}`)).toEqual(['outer-2', 'frame-1', 'floor']);
    // Both kinds of room can share a request.
    await send('/drawings', { ...mark(6201), surface: 'wall-3' });
    expect(await surfaces(`rooms=${room(6201)}&outside=${room(6200)}`)).toEqual(['outer-2', 'frame-1', 'floor', 'wall-3']);
    const many = Array.from({ length: 60 }, (_, i) => room(i)).join();
    for (const bad of ['after=0', `rooms=${room(1)}`, `rooms=x&after=0`, `rooms=${many}&outside=${many}&after=0`]) expect((await send(`/around?${bad}`)).status).toBe(400);
  });
});

describe('forum', () => {
  it('keeps names and messages exactly, newest first, and never caches', async () => {
    const message = '<script>alert(1)</script>\nF12 · R408,-93 · W2 · S5 · V17';
    await send('/posts', { name: 'Ana', message: 'First' });
    const { post } = await (await send('/posts', { name: '  Ana ', message })).json();
    expect(post).toMatchObject({ name: 'Ana', message });
    const reply = await send('/posts');
    expect(reply.headers.get('cache-control')).toBe('no-store');
    expect((await reply.json()).posts.map((p: { message: string }) => p.message)).toEqual([message, 'First']);
  });
  it('gives only the latest 20', async () => {
    for (let i = 0; i < 25; i++) await send('/posts', { name: 'Many', message: `Number ${i}` });
    const { posts: shown } = await (await send('/posts')).json();
    expect(shown.map((p: { message: string }) => p.message)).toEqual(Array.from({ length: 20 }, (_, i) => `Number ${24 - i}`));
  });
  it('refuses empty, huge and unreadable posts', async () => {
    for (const bad of [{ name: '', message: 'x' }, { name: 'x', message: '   ' }, { name: 'x'.repeat(31), message: 'x' }, { name: 'x', message: 'x'.repeat(1001) }, { name: 'a\u202eb', message: 'x' }, { name: 'x', message: 'a\u0000b' }]) {
      expect((await send('/posts', bad)).status).toBe(400);
    }
  });
});

describe('short codes', () => {
  const location = { origin: { kind: 'text', phrase: 'HELLO.', seed: [1, 2, 3, 4294967295] }, steps: { floor: 1, q: 0, r: -2 }, slot: 5, page: 9 };
  it('return exactly what was saved, and never change', async () => {
    const { code } = await (await send('/codes', location)).json();
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    const reply = await send(`/codes/${code}`);
    expect((await reply.json()).location).toEqual(location);
    expect(reply.headers.get('cache-control')).toContain('immutable');
  });
  it('refuse bad locations, and unknown codes are not cached', async () => {
    for (const bad of [{ ...location, slot: 672 }, { ...location, page: 0 }, { ...location, origin: { ...location.origin, phrase: 'room 12' } }, { ...location, origin: { kind: 'place', floor: '1e5', q: '0', r: '0' } }]) {
      expect((await send('/codes', bad)).status).toBe(400);
    }
    const missing = await send('/codes/00000000');
    expect([missing.status, missing.headers.get('cache-control')]).toEqual([404, 'no-store']);
  });
});

describe('the private hide switch', () => {
  const secret = 'local';
  it('hides and restores both kinds, and only with the password', async () => {
    const { id } = await (await send('/drawings', mark(6))).json();
    const { post } = await (await send('/posts', { name: 'x', message: 'Hide me' })).json();
    const shown = async () => [
      (await (await send(`/rooms/${room(6)}/drawings`)).json()).drawings.length,
      (await (await send('/posts')).json()).posts.some((p: { id: number }) => p.id === post.id),
    ];
    expect((await send('/admin/hide', { kind: 'post', id: post.id, hidden: true })).status).toBe(401);
    expect(await shown()).toEqual([1, true]);
    for (const hidden of [true, false]) {
      await send('/admin/hide', { kind: 'drawing', id, hidden }, { secret });
      await send('/admin/hide', { kind: 'post', id: post.id, hidden }, { secret });
      expect(await shown()).toEqual(hidden ? [0, false] : [1, true]);
      expect((await (await send(`/drawings?rooms=${room(6)}`)).json()).drawings).toHaveLength(hidden ? 0 : 1);
    }
    const { items } = await (await send(`/admin/recent?kind=drawing&room=${room(6)}`, undefined, { secret })).json();
    expect(items).toMatchObject([{ kind: 'drawing', id, hidden: false }]);
  });
  it('locks out guessing, even once the right password is found', async () => {
    for (let i = 0; i < LIMITS.rate.admin.most; i++) expect((await send('/admin/recent', undefined, { ip: 'thief', secret: `guess${i}` })).status).toBe(401);
    expect((await send('/admin/recent', undefined, { ip: 'thief', secret })).status).toBe(429);
    expect((await send('/admin/recent', undefined, { secret })).status).toBe(200);
  });
});
