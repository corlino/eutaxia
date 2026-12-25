import { defineConfig } from 'drizzle-kit';

// Vercel's Neon connection provides both. Changing tables needs the direct one.
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || '';
if (!url && process.env.VERCEL) throw new Error('Connect a Neon database to this project in Vercel, under Storage, then deploy again.');

export default defineConfig({
  dialect: 'postgresql',
  schema: './server/schema.ts',
  out: './drizzle',
  casing: 'snake_case',
  dbCredentials: { url: url },
});
