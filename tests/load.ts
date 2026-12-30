/**
 * Load test.
 *   npm run load                 the API on this computer, with a big library already in its database
 *   npm run load -- https://...  a deployed site. Only reads, so it leaves nothing behind
 * Only point it at your own site: it counts toward the hosting plan's monthly allowance.
 */
import { randomBytes } from 'node:crypto';
import { serve } from '@hono/node-server';
import { sql } from 'drizzle-orm';
import { runnerImport } from 'vite';

const SECONDS = 8;
const target = process.argv[2]?.replace(/\/$/, '');
// Vercel takes 200 at once from one computer for an attack, and blocks that computer for a while.
const CROWDS = target ? [10, 50] : [10, 50, 200];
const roomName = () => randomBytes(32).toString('hex');
const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;

/** 200,000 drawings in 50,000 rooms, 20,000 posts and 20,000 codes, served over real connections. */
async function local() {
  const { module } = await runnerImport<typeof import('../server/local.ts')>('./server/local.ts');
  const { db, app } = await module.localApp();
  await db.execute(sql`insert into drawings (room, surface, strokes) select encode(sha256((n % 50000)::text::bytea), 'hex'), 'floor',
    (select jsonb_agg((select jsonb_agg((i * 37 + s * 11 + n) % 3000) from generate_series(1, 80) i)) from generate_series(1, 3) s) from generate_series(1, 200000) n`);
  await db.execute(sql`insert into posts (name, message) select 'Reader ' || n, repeat('I was here. ', 12) from generate_series(1, 20000) n`);
  await db.execute(sql`insert into short_codes (code, location) select upper(lpad(to_hex(n), 8, '0')), '{}'::jsonb from generate_series(1, 20000) n`);
  await db.execute(sql`analyze`);
  const rooms = (await db.execute<{ room: string }>(sql`select distinct room from drawings limit 5000`)).rows.map(({ room }) => room);
  const server = serve({ fetch: app.fetch, port: 0 });
  await new Promise((ready) => server.once('listening', ready));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('The test server did not start.');
  return { url: `http://localhost:${address.port}`, rooms, close: () => server.close() };
}

type Kind = 'room' | 'rooms' | 'posts' | 'draw' | 'post';
async function crowd(url: string, rooms: string[], people: number, choose: () => Kind) {
  const times: number[] = [];
  let failures = 0;
  const until = performance.now() + SECONDS * 1000;
  await Promise.all(Array.from({ length: people }, async () => {
    while (performance.now() < until) {
      const kind = choose();
      const near = Array.from({ length: 9 }, () => (rooms.length && Math.random() < 0.3 ? pick(rooms) : roomName()));
      const path = { room: `/rooms/${near[0]}/drawings`, rooms: `/around?rooms=${near.join()}&after=0`, posts: '/posts', draw: '/drawings', post: '/posts' }[kind];
      const data = kind === 'draw' ? { room: near[0], surface: 'floor', strokes: [Array.from({ length: 160 }, (_, i) => i * 9)] } : kind === 'post' ? { name: 'Load', message: 'A test post.' } : undefined;
      const from = performance.now();
      const reply = await fetch(`${url}/api${path}`, {
        method: data ? 'POST' : 'GET',
        // Every save comes from a different made-up address, so the limits on one person do not hide the cost.
        headers: { 'x-real-ip': randomBytes(6).toString('hex'), ...(data && { 'content-type': 'application/json' }) },
        ...(data && { body: JSON.stringify(data) }),
      }).then(async (r) => (await r.arrayBuffer(), r.ok), () => false);
      times.push(performance.now() - from);
      if (!reply) failures++;
    }
  }));
  times.sort((a, b) => a - b);
  const at = (share: number) => Math.round(times[Math.floor((times.length - 1) * share)]!);
  return { 'requests a second': Math.round(times.length / SECONDS), 'typical ms': at(0.5), 'slowest 5% ms': at(0.95), failures };
}

const place = target ? { url: target, rooms: [], close: () => {} } : await local();
// Out of 100 requests: 90 for rooms, 4 for the forum, and 6 that save something.
const mixed = (): Kind => { const n = Math.random(); return n < 0.9 || target ? 'rooms' : n < 0.94 ? 'posts' : n < 0.99 ? 'draw' : 'post'; };
const results: Record<string, unknown> = { 'one room, 50 at once': await crowd(place.url, place.rooms, 50, () => 'room') };
for (const people of CROWDS) results[`everything, ${people} at once`] = await crowd(place.url, place.rooms, people, mixed);
console.table(results);
place.close();
process.exit(Object.values(results).some((r) => (r as { failures: number }).failures) ? 1 : 0);
