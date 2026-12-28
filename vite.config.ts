import { getRequestListener } from '@hono/node-server';
import react from '@vitejs/plugin-react';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { runnerImport, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import vercel from './vercel.json' with { type: 'json' };

/** Runs the API beside the game on this computer. Vercel runs api/index.ts instead. */
function localApi(): Plugin {
  const start = async () => {
    const { module } = await runnerImport<typeof import('./server/local.ts')>('./server/local.ts');
    const { app } = await module.localApp(process.env.LIBRARY_DATA === 'memory' ? undefined : '.data/library');
    const listen = getRequestListener(app.fetch);
    return (request: IncomingMessage, response: ServerResponse, next: () => void) => {
      if (request.url?.startsWith('/api/')) void listen(request, response);
      else next();
    };
  };
  return {
    name: 'local-api',
    async configureServer(server) {
      if (!process.env.VITEST) server.middlewares.use(await start());
    },
    async configurePreviewServer(server) {
      // The same headers as online, so the browser tests notice anything the security policy blocks.
      server.middlewares.use((_request, response, next) => {
        for (const { key, value } of vercel.headers[0]!.headers) response.setHeader(key, value);
        next();
      });
      server.middlewares.use(await start());
    },
  };
}

/** The public site must say where to report something, so it will not build without that. */
function needContact(): Plugin {
  return {
    name: 'need-contact',
    apply: 'build',
    configResolved({ env }) {
      const contact = String(env.VITE_CONTACT ?? '');
      if (contact ? !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) : process.env.VERCEL_ENV === 'production') {
        throw new Error('Set VITE_CONTACT to the public email address for reports, in the Vercel project settings.');
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), localApi(), needContact()],
  define: { __LIVE__: JSON.stringify(process.env.VERCEL_ENV === 'production') },
  worker: { format: 'es' },
  test: { include: ['src/**/*.test.ts', 'server/**/*.test.ts'], testTimeout: 60_000 },
});
