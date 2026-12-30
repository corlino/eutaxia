import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, desc, eq, gt, inArray, lt, lte, notLike, or, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import type { z } from 'zod';
import * as schema from './schema.js';
import {
  aroundSchema, CODE_LETTERS, codeSchema, drawingSchema, hideSchema, idSchema, LIMITS, locationSchema, postSchema, roomKeySchema, roomKeysSchema,
  type AdminItem, type Post, type Surface,
} from './shared.js';

const { drawings, posts, shortCodes, rateLimits } = schema;
export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface Settings {
  db: Database;
  /** Scrambles network addresses before they are counted. */
  rateSecret: string;
  /** Opens the private hide page. Without one, that page does not exist. */
  adminSecret?: string | undefined;
}

/** Vercel keeps drawings for the 5-minute world refresh. Browsers always ask Vercel. */
const WORLD_REFRESH = 'public, max-age=0, s-maxage=300';

const refuse = (status: 400 | 401 | 404 | 429, message: string) => new HTTPException(status, { message });

function check<T extends z.ZodType>(rules: T, value: unknown): z.output<T> {
  const result = rules.safeParse(value);
  if (!result.success) throw refuse(400, 'That could not be saved. Something in it is not allowed.');
  return result.data;
}

const body = async (c: Context) => {
  if (!c.req.header('content-type')?.startsWith('application/json')) throw refuse(400, 'Expected JSON.');
  return c.req.json().catch(() => {
    throw refuse(400, 'Expected JSON.');
  }) as Promise<unknown>;
};

/** Vercel sets x-real-ip itself, so players cannot forge it. One home usually shares an IPv6 /64. */
function connection(c: Context): string {
  const ip = c.req.header('x-real-ip') ?? 'local';
  return ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip;
}

const sameSecret = (a: string, b: string) =>
  timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

export function createApp({ db, rateSecret, adminSecret }: Settings) {
  const app = new Hono().basePath('/api');

  app.use(bodyLimit({ maxSize: 64 * 1024, onError: () => { throw refuse(400, 'That is too big to save.'); } }));
  app.use(async (c, next) => {
    await next();
    // Anything not deliberately cached must never be.
    if (!c.res.headers.has('cache-control')) c.header('cache-control', 'no-store');
    c.header('x-content-type-options', 'nosniff');
  });
  app.onError((error, c) => {
    c.header('cache-control', 'no-store');
    if (error instanceof HTTPException) return c.json({ error: error.message }, error.status);
    console.error(error);
    return c.json({ error: 'The library is not answering. Try again soon.' }, 500);
  });
  app.notFound((c) => c.json({ error: 'Not found.' }, 404, { 'cache-control': 'no-store' }));

  const rateKey = (c: Context, action: keyof typeof LIMITS.rate) =>
    createHmac('sha256', rateSecret).update(`${action} ${connection(c)}`).digest('base64url');

  /** Counts one attempt, in a single statement so simultaneous ones cannot slip past. */
  async function count(c: Context, action: keyof typeof LIMITS.rate) {
    const { most, minutes } = LIMITS.rate[action];
    const resetsAt = sql`now() + ${`${minutes} minutes`}::interval`;
    const [row] = await db.insert(rateLimits).values({ key: rateKey(c, action), count: 1, resetsAt })
      .onConflictDoUpdate({
        target: rateLimits.key,
        set: {
          count: sql`case when ${rateLimits.resetsAt} < now() then 1 else ${rateLimits.count} + 1 end`,
          resetsAt: sql`case when ${rateLimits.resetsAt} < now() then excluded.resets_at else ${rateLimits.resetsAt} end`,
        },
      }).returning({ count: rateLimits.count });
    // Clearing up must never be the reason a save fails.
    if (Math.random() < 0.02) await db.delete(rateLimits).where(lt(rateLimits.resetsAt, sql`now()`)).catch(console.error);
    if (row!.count > most) throw refuse(429, 'You have done that a lot. Wait a few minutes and try again.');
  }

  /** Leaves out widths where there are none. */
  const showDrawing = <T extends { surface: string; widths: number[][] | null }>({ widths, ...row }: T) => ({ ...row, surface: row.surface as Surface, ...(widths && { widths }) });

  /**
   * What is new in many rooms at once, oldest first. Each reply holds as much as is sensible, and `complete` says whether
   * that was all. Asking again after `latest` finds only what has been drawn since.
   */
  app.get('/around', async (c) => {
    const listed = (name: string) => c.req.query(name)?.split(',') ?? [];
    const { rooms, outside } = check(aroundSchema, { rooms: listed('rooms'), outside: listed('outside') });
    const after = check(idSchema, c.req.query('after'));
    const next = db.select({ id: drawings.id, size: sql<number>`pg_column_size(${drawings.strokes}) + coalesce(pg_column_size(${drawings.widths}), 0)`.as('size') }).from(drawings)
      .where(and(eq(drawings.hidden, false), gt(drawings.id, after), inArray(drawings.room, [...rooms, ...outside]),
        ...(outside.length ? [or(and(notLike(drawings.surface, 'wall%'), notLike(drawings.surface, 'desk%')), ...(rooms.length ? [inArray(drawings.room, rooms)] : []))] : [])))
      .orderBy(drawings.id).limit(LIMITS.together.drawings + 1).as('next');
    const summed = db.select({
      id: next.id,
      total: sql<number>`sum(${next.size}) over (order by ${next.id})`.as('total'),
      place: sql<number>`row_number() over (order by ${next.id})`.as('place'),
      found: sql<number>`count(*) over ()`.as('found'),
    }).from(next).as('summed');
    const [rows, [newest]] = await Promise.all([
      db.select({ id: drawings.id, room: drawings.room, surface: drawings.surface, strokes: drawings.strokes, widths: drawings.widths, found: summed.found })
        .from(summed).innerJoin(drawings, eq(drawings.id, summed.id))
        .where(and(lte(summed.total, LIMITS.together.bytes), lte(summed.place, LIMITS.together.drawings))).orderBy(drawings.id),
      db.select({ id: drawings.id }).from(drawings).orderBy(desc(drawings.id)).limit(1),
    ]);
    c.header('cache-control', WORLD_REFRESH);
    return c.json({
      complete: rows.length === Number(rows[0]?.found ?? 0),
      latest: newest?.id ?? 0,
      drawings: rows.map(({ found: _, ...row }) => showDrawing(row)),
    });
  });

  // The next two serve games opened before `/around` existed.
  /**
   * Everything in the rooms around a player, in one request. If there is too much for one reply it says so,
   * and the game asks room by room instead. With `after`, it gives a page at a time, for rooms seen from afar.
   */
  app.get('/drawings', async (c) => {
    const rooms = check(roomKeysSchema, c.req.query('rooms')?.split(','));
    const after = c.req.query('after');
    const later = after === undefined ? undefined : gt(drawings.id, check(idSchema, after));
    const rows = await db.select({ id: drawings.id, room: drawings.room, surface: drawings.surface, strokes: drawings.strokes, widths: drawings.widths }).from(drawings)
      .where(and(inArray(drawings.room, rooms), eq(drawings.hidden, false), later))
      .orderBy(drawings.id).limit(LIMITS.drawingsPerPage + 1);
    const complete = rows.length <= LIMITS.drawingsPerPage;
    c.header('cache-control', WORLD_REFRESH);
    return c.json({ complete, drawings: complete || later ? rows.slice(0, LIMITS.drawingsPerPage).map(showDrawing) : [] });
  });

  app.get('/rooms/:room/drawings', async (c) => {
    const room = check(roomKeySchema, c.req.param('room'));
    const after = check(idSchema, c.req.query('after') ?? 0);
    const rows = await db.select({ id: drawings.id, surface: drawings.surface, strokes: drawings.strokes, widths: drawings.widths }).from(drawings)
      .where(and(eq(drawings.room, room), gt(drawings.id, after), eq(drawings.hidden, false)))
      .orderBy(drawings.id).limit(LIMITS.drawingsPerPage);
    c.header('cache-control', WORLD_REFRESH);
    return c.json({ drawings: rows.map(showDrawing), more: rows.length === LIMITS.drawingsPerPage });
  });

  app.post('/drawings', async (c) => {
    const drawing = check(drawingSchema, await body(c));
    await count(c, 'drawing');
    const [row] = await db.insert(drawings).values(drawing).returning({ id: drawings.id });
    return c.json({ id: row!.id }, 201);
  });

  const postColumns = { id: posts.id, name: posts.name, message: posts.message, at: posts.at };
  const showPost = (row: { id: number; name: string; message: string; at: Date }): Post => ({ ...row, at: row.at.toISOString() });

  app.get('/posts', async (c) => {
    const rows = await db.select(postColumns).from(posts).where(eq(posts.hidden, false)).orderBy(desc(posts.id)).limit(LIMITS.postsShown);
    return c.json({ posts: rows.map(showPost) });
  });

  app.post('/posts', async (c) => {
    const post = check(postSchema, await body(c));
    await count(c, 'post');
    const [row] = await db.insert(posts).values(post).returning(postColumns);
    return c.json({ post: showPost(row!) }, 201);
  });

  app.post('/codes', async (c) => {
    const location = check(locationSchema, await body(c));
    await count(c, 'code');
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = Array.from(randomBytes(8), (b) => CODE_LETTERS[b % 32]).join('');
      const saved = await db.insert(shortCodes).values({ code, location }).onConflictDoNothing().returning({ code: shortCodes.code });
      if (saved.length) return c.json({ code }, 201);
    }
    throw new Error('Could not find an unused code.');
  });

  app.get('/codes/:code', async (c) => {
    const code = check(codeSchema, c.req.param('code'));
    const [row] = await db.select({ location: shortCodes.location }).from(shortCodes).where(eq(shortCodes.code, code));
    if (!row) throw refuse(404, 'No location has that code.');
    c.header('cache-control', 'public, max-age=31536000, immutable');
    return c.json({ location: row.location });
  });

  // The private hide switch. Nothing here is linked from the game.
  app.use('/admin/*', async (c, next) => {
    if (!adminSecret) throw refuse(404, 'Not found.');
    const key = rateKey(c, 'admin');
    const [failures] = await db.select().from(rateLimits).where(and(eq(rateLimits.key, key), gt(rateLimits.resetsAt, sql`now()`)));
    if (failures && failures.count >= LIMITS.rate.admin.most) throw refuse(429, 'Too many wrong passwords. Wait 15 minutes.');
    if (!sameSecret(c.req.header('authorization') ?? '', `Bearer ${adminSecret}`)) {
      await count(c, 'admin');
      throw refuse(401, 'Wrong password.');
    }
    await next();
  });

  app.get('/admin/recent', async (c) => {
    const before = check(idSchema, c.req.query('before') ?? Number.MAX_SAFE_INTEGER);
    const room = c.req.query('room');
    let items: AdminItem[];
    if (c.req.query('kind') === 'drawing') {
      const inRoom = room === undefined ? undefined : eq(drawings.room, check(roomKeySchema, room));
      const rows = await db.select().from(drawings).where(and(lt(drawings.id, before), inRoom)).orderBy(desc(drawings.id)).limit(30);
      items = rows.map((row) => ({ ...showDrawing(row), kind: 'drawing', at: row.at.toISOString() }));
    } else {
      const rows = await db.select().from(posts).where(lt(posts.id, before)).orderBy(desc(posts.id)).limit(30);
      items = rows.map((row) => ({ ...row, kind: 'post', at: row.at.toISOString() }));
    }
    return c.json({ items, more: items.length === 30 });
  });

  app.post('/admin/hide', async (c) => {
    const { kind, id, hidden } = check(hideSchema, await body(c));
    const table = kind === 'drawing' ? drawings : posts;
    const rows = await db.update(table).set({ hidden }).where(eq(table.id, id)).returning({ id: table.id });
    if (!rows.length) throw refuse(404, 'Not found.');
    return c.json({ id, hidden });
  });

  return app;
}
