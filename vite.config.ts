import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import configHandler from './api/moss/config.ts';
import speechHandler from './api/moss/speech.ts';
import voicesHandler from './api/moss/voices.ts';

type MossHandler = (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;

const MOSS_ROUTES: Record<string, MossHandler> = {
  '/api/moss/config': configHandler,
  '/api/moss/speech': speechHandler,
  '/api/moss/voices': voicesHandler,
};

type Next = () => void;

// Dev and preview run the same handlers Vercel deploys, so `/api/moss/*`
// validates, rate-limits and forwards exactly like production.
function mossApiMiddleware(req: IncomingMessage, res: ServerResponse, next: Next): void {
  const path = (req.url ?? '').split('?')[0]?.replace(/\/+$/, '') ?? '';
  const handler = MOSS_ROUTES[path];
  if (!handler) {
    next();
    return;
  }
  void (async () => {
    await handler(req, res);
  })().catch(() => {
    if (res.headersSent) {
      res.end();
      return;
    }
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        error: {
          code: 'proxy_error',
          message: 'MOSS proxy failed.',
          type: 'proxy_error',
          param: null,
        },
      })
    );
  });
}

function mossApi(): Plugin {
  return {
    name: 'moss-api',
    configureServer(server) {
      server.middlewares.use(mossApiMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(mossApiMiddleware);
    },
  };
}

export default defineConfig({
  plugins: [react(), mossApi()],
});
