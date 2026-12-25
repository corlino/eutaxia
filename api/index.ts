import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { createApp } from '../server/app.js';
import * as schema from '../server/schema.js';

/** The API on Vercel. vercel.json sends every /api address here. */
const need = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} in the Vercel project settings.`);
  return value;
};

const adminSecret = process.env.ADMIN_SECRET;
if (adminSecret && adminSecret.length < 20) throw new Error('ADMIN_SECRET must be at least 20 characters.');

const app = createApp({
  db: drizzle(neon(need('DATABASE_URL')), { schema, casing: 'snake_case' }),
  rateSecret: need('RATE_LIMIT_SECRET'),
  adminSecret,
});

const answer = (request: Request) => app.fetch(request);
export { answer as GET, answer as POST };
