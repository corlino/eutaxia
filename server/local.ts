import { mkdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { createApp } from './app.js';
import * as schema from './schema.js';

/**
 * The same API on this computer, using real Postgres that runs inside Node.
 * Saves to .data/library, or keeps nothing when `folder` is left out.
 */
export async function localApp(folder?: string) {
  if (folder) mkdirSync(folder, { recursive: true });
  const db = drizzle(new PGlite(folder), { schema, casing: 'snake_case' });
  await migrate(db, { migrationsFolder: 'drizzle' });
  // This password only ever opens a database on your own machine.
  return { db, app: createApp({ db, rateSecret: 'local', adminSecret: process.env.ADMIN_SECRET ?? 'local' }) };
}
