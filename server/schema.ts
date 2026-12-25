import { sql } from 'drizzle-orm';
import { bigint, boolean, index, integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

const id = () => bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity();
const at = () => timestamp({ withTimezone: true }).notNull().defaultNow();

export const drawings = pgTable('drawings', {
  id: id(),
  /** SHA-256 of the room's address, so a room with a 1.9-million-digit address costs no more than any other. */
  room: text().notNull(),
  surface: text().notNull(),
  strokes: jsonb().$type<number[][]>().notNull(),
  /** Drawings from before lines varied in width have none. */
  widths: jsonb().$type<number[][]>(),
  at: at(),
  hidden: boolean().notNull().default(false),
}, (t) => [index('drawings_room').on(t.room, t.id).where(sql`not ${t.hidden}`)]);

export const posts = pgTable('posts', {
  id: id(),
  name: text().notNull(),
  message: text().notNull(),
  at: at(),
  hidden: boolean().notNull().default(false),
});

export const shortCodes = pgTable('short_codes', {
  code: text().primaryKey(),
  location: jsonb().notNull(),
  at: at(),
});

/** Counts recent saves per connection. Holds a scrambled address, never the address itself. */
export const rateLimits = pgTable('rate_limits', {
  key: text().primaryKey(),
  count: integer().notNull(),
  resetsAt: timestamp({ withTimezone: true }).notNull(),
}, (t) => [index('rate_limits_resets_at').on(t.resetsAt)]);
